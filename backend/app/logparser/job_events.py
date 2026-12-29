from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime

from app.core import statuses
from app.core.clock import parse_iso
from app.logparser.failures import task_error
from app.logparser.models import HostRecap, ParsedRun, ParsedTask, Play
from app.logparser.stdout import RE_COLOR, RE_INCLUDED, include_hosts

_TERMINAL = {
    "runner_on_ok": "ok",  # -> 'changed' if res.changed
    "runner_on_failed": "failed",
    "runner_on_unreachable": "unreachable",
    "runner_on_skipped": "skipped",
}
_ITEM = {"runner_item_on_ok": "ok", "runner_item_on_failed": "failed", "runner_item_on_skipped": "skipped"}

# Cap a single task's serialized result blob (output/error). A hostile or pathological AWX
# result dict could otherwise store unbounded JSON per task; 64k is far above any real message.
_MAX_BLOB_CHARS = 64_000


def _norm(s: str) -> str:
    s = s or ""
    return s[3:] if s.startswith("v2_") else s


def _host(ev: dict) -> str | None:
    # Real AWX: top-level "host" is an integer DB record ID, not a hostname.
    # The actual hostname lives in event_data.host / event_data.remote_addr.
    # We only fall back to top-level "host" when it is already a string (synthetic
    # fixtures and future-proofing if AWX ever changes the field type).
    ed = ev.get("event_data") or {}
    h = ed.get("host") or ed.get("remote_addr")
    if h:
        return h
    top = ev.get("host")
    return top if isinstance(top, str) else None


def _ts(ev: dict) -> datetime | None:
    # the shared parser also normalizes tz (the old local copy didn't) — XMOD4
    return parse_iso(ev.get("created"))


def _res_blob(res: dict | None) -> str:
    if not res:
        return ""
    s = json.dumps(res, ensure_ascii=False)
    if len(s) > _MAX_BLOB_CHARS:
        s = s[:_MAX_BLOB_CHARS] + "…[truncated]"
    return s


@dataclass
class _EventTask:
    task: ParsedTask
    started: datetime | None
    errors: dict[str, str] = field(default_factory=dict)


def parse_job_events(events: list[dict]) -> ParsedRun:
    run = ParsedRun()
    plays: list[Play] = []
    cur_play: Play | None = None
    current: _EventTask | None = None
    by_uuid: dict[str, _EventTask] = {}
    tasks: list[_EventTask] = []

    def _open_task(ed: dict, ev: dict, included: bool) -> None:
        nonlocal current, cur_play
        if cur_play is None:
            cur_play = Play(name=ed.get("play") or "")
            plays.append(cur_play)
        name = ed.get("task") or ed.get("name") or ""
        role = ed.get("role") or None
        full = f"{role} : {name}" if role else name
        cur_task = ParsedTask(name=name, role=role, full=full, line=None)
        if included:
            cur_task.included_path = ed.get("included_file") or None
            match = RE_INCLUDED.match(RE_COLOR.sub("", ev.get("stdout") or "").strip())
            hosts = include_hosts(match.group("host")) if match else [_host(ev) or "localhost"]
            cur_task.statuses = dict.fromkeys(hosts, "included")
        cur_play.tasks.append(cur_task)
        current = _EventTask(cur_task, _ts(ev))
        tasks.append(current)
        if not included and ed.get("task_uuid"):
            by_uuid[ed["task_uuid"]] = current

    for ev in events:
        et = _norm(ev.get("event", ""))
        ed = ev.get("event_data") or {}
        if et in ("warning", "system_warning"):
            run.warnings += 1
            continue
        if et == "playbook_on_play_start":
            cur_play = Play(name=ed.get("play") or ed.get("name") or "")
            plays.append(cur_play)
            current = None
            continue
        if et in ("playbook_on_task_start", "playbook_on_handler_task_start"):
            _open_task(ed, ev, included=False)
            continue
        if et == "playbook_on_include":
            _open_task(ed, ev, included=True)
            continue
        if et in _TERMINAL or et in _ITEM:
            # With strategy=free a slower host may finish after the next task
            # starts. Only fall back to sequence for streams without UUIDs.
            key = ed.get("task_uuid")
            state = by_uuid.get(key) if key and by_uuid else current
            if state is None:
                continue
            task = state.task
            host = _host(ev) or "localhost"
            res = ed.get("res") or {}
            status = _ITEM[et] if et in _ITEM else _TERMINAL[et]
            if status == "ok" and res.get("changed"):
                status = "changed"
            task.statuses[host] = statuses.worst(task.statuses.get(host, "skipped"), status)
            if (status in statuses.FAIL_STATUSES and ed.get("ignore_errors") is True
                    and host not in task.ignored_hosts):
                task.ignored_hosts.append(host)
            if et in _ITEM:
                task.items += 1
            else:
                run.warnings += len(res.get("warnings", []) or [])
            if status in statuses.FAIL_STATUSES and res:
                # Prefer the actual item failure over a generic loop summary.
                state.errors.setdefault(host, _res_blob(res))
            elif et in _TERMINAL and res:
                task.output = _res_blob(res)
            ended = _ts(ev)
            if state.started and ended and ended >= state.started:
                task.duration_s = max(task.duration_s or 0, (ended - state.started).total_seconds())
            continue
        if et == "playbook_on_stats":
            run.recap = _build_recap(ed)
            continue

    for state in tasks:
        state.task.error = task_error(state.errors)
    run.plays = plays
    run.task_count = sum(len(p.tasks) for p in plays)
    return run


def _build_recap(ed: dict) -> list[HostRecap]:
    ok = ed.get("ok", {}) or {}
    changed = ed.get("changed", {}) or {}
    dark = ed.get("dark", {}) or {}        # AWX names unreachable 'dark'
    failures = ed.get("failures", {}) or {}  # AWX names failed 'failures'
    skipped = ed.get("skipped", {}) or {}
    rescued = ed.get("rescued", {}) or {}
    ignored = ed.get("ignored", {}) or {}
    processed = ed.get("processed", {}) or {}
    hosts: list[str] = []
    seen: set[str] = set()
    for src in (processed, ok, changed, dark, failures, skipped, rescued, ignored):
        for h in src:
            if h not in seen:
                seen.add(h)
                hosts.append(h)
    return [
        HostRecap(host=h, ok=int(ok.get(h, 0)), changed=int(changed.get(h, 0)),
                  unreachable=int(dark.get(h, 0)), failed=int(failures.get(h, 0)),
                  skipped=int(skipped.get(h, 0)), rescued=int(rescued.get(h, 0)),
                  ignored=int(ignored.get(h, 0)))
        for h in hosts
    ]
