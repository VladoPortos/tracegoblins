"""Keep task error text readable and compatible with existing KB signatures."""
from __future__ import annotations

import json


def result_text(result: dict) -> str | None:
    """Include the command diagnostic even when Ansible supplies a generic msg."""
    parts = []
    for key in ("msg", "stderr", "module_stderr", "stdout"):
        value = result.get(key)
        if value:
            text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
            if text not in parts:
                parts.append(text)
    return "\n".join(parts) or (json.dumps(result, ensure_ascii=False) if result else None)


def task_error(errors: dict[str, str], *, limit: int = 64_000) -> str | None:
    if not errors:
        return None
    first = next(iter(errors.values()))
    if len(errors) == 1:
        return first
    # Keep one representative message for the existing KB matcher. The drawer
    # can show the individual errors without assigning one host's result to all.
    try:
        data = json.loads(first)
    except ValueError:
        data = None
    msg = data.get("msg") if isinstance(data, dict) else first
    lines = {"msg": msg, "host_errors": errors}
    encoded = json.dumps(lines, ensure_ascii=False)
    if len(encoded) <= limit:
        return encoded
    # A truncated JSON envelope would lose all the host labels.
    return "\n".join(f"{host}: {err}" for host, err in errors.items())[:limit] + "…[truncated]"
