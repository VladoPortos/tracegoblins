import { useMemo, useRef, useState, useEffect } from 'react'
import type { TaskLean } from '../api/client'
import { STATUS, isErr, stCls } from '../components/atoms/status'
import { roleLabel } from '../components/atoms/format'
import { HostBar } from '../components/atoms/HostBar'

// Compact per-task duration from job_events: sub-minute -> "1.2s" / "3s", else "2m 5s".
function fmtDur(seconds: number): string {
  if (seconds < 60) {
    const r = Math.round(seconds * 10) / 10
    return (Number.isInteger(r) ? String(r) : r.toFixed(1)) + 's'
  }
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}
export interface Filters { host: string; errorsOnly: boolean; hideSkipped: boolean; query: string }

// Keep explicitly ignored results inspectable, including in the host-filtered map.
export function ignoredFailure(task: TaskLean) {
  if (!isErr(task.status) || !task.ignored_hosts?.length) return false
  const ignored = new Set(task.ignored_hosts)
  return Object.entries(task.hosts).every(([name, status]) => !isErr(status) || ignored.has(name))
}

// Use the selected host's outcome for rows, play bars, minimap and navigation.
export function filterTasks(tasks: TaskLean[], f: Filters): TaskLean[] {
  const query = f.query.trim().toLowerCase()
  const visible: TaskLean[] = []
  for (const task of tasks) {
    if (f.host && !Object.hasOwn(task.hosts, f.host)) continue
    const status = f.host ? task.hosts[f.host] : task.status
    if (f.errorsOnly && !isErr(status)) continue
    if (f.hideSkipped && status === 'skipped') continue
    if (query && ![task.name, task.role, task.play_name].join(' ').toLowerCase().includes(query)) continue
    visible.push(f.host ? { ...task, status, hosts: { [f.host]: status } } : task)
  }
  return visible
}
function statsOf(tasks: TaskLean[]) {
  const c: Record<string, number> = { ok: 0, changed: 0, skipped: 0, unreachable: 0, failed: 0, included: 0 }
  tasks.forEach((t) => { c[t.status] = (c[t.status] || 0) + 1 }); return c
}
type Item = { type: 'task'; task: TaskLean } | { type: 'skip'; tasks: TaskLean[]; count: number }
function collapseSkipped(tasks: TaskLean[], collapse: boolean): Item[] {
  const items: Item[] = []; let run: TaskLean[] = []
  const flush = () => {
    if (run.length >= 3) items.push({ type: 'skip', tasks: run.slice(), count: run.length })
    else run.forEach((t) => items.push({ type: 'task', task: t })); run = []
  }
  tasks.forEach((t) => { if (t.status === 'skipped' && collapse) run.push(t); else { flush(); items.push({ type: 'task', task: t }) } })
  flush(); return items
}
interface Group { key: string; role: string | null; tasks: TaskLean[]; items: Item[]; stats: Record<string, number> }
interface PlayVM { name: string; pi: number; tasks: TaskLean[]; groups: Group[]; stats: Record<string, number> }

function buildPlays(tasks: TaskLean[], collapse: boolean): PlayVM[] {
  const plays: { name: string; tasks: TaskLean[] }[] = []
  let curPlay: { name: string; tasks: TaskLean[] } | null = null
  for (const t of tasks) {
    if (!curPlay || curPlay.name !== t.play_name) { curPlay = { name: t.play_name, tasks: [] }; plays.push(curPlay) }
    curPlay.tasks.push(t)
  }
  return plays.map((play, pi) => {
    const shownTasks = play.tasks
    const groups: Group[] = []; let cur: Group | null = null
    shownTasks.forEach((t) => {
      const key = t.role || '·main'
      if (!cur || cur.key !== key) { cur = { key, role: t.role, tasks: [], items: [], stats: {} }; groups.push(cur) }
      cur.tasks.push(t)
    })
    groups.forEach((g) => { g.items = collapseSkipped(g.tasks, collapse); g.stats = statsOf(g.tasks) })
    return { name: play.name, pi, tasks: shownTasks, groups, stats: statsOf(shownTasks) }
  })
}

type Hover = { seq: number; name: string; status: string; role: string | null; y: number }

export function StatusMap({ tasks, searching, selected, onSelect }:
  { tasks: TaskLean[]; searching: boolean; selected: number | null; onSelect: (seq: number) => void }) {
  const plays = useMemo(() => buildPlays(tasks, !searching), [tasks, searching])
  const scrollRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set())

  useEffect(() => {
    const panel = scrollRef.current
    const el = selected == null ? null : document.getElementById('smrow-' + selected)
    if (!el || !panel) return
    const top = el.getBoundingClientRect().top - panel.getBoundingClientRect().top
    if (top < 38 || top + el.offsetHeight > panel.clientHeight)
      panel.scrollTop += top - panel.clientHeight / 3
  }, [selected, tasks])

  const row = (task: TaskLean, depth: number) => {
    const sel = selected === task.seq; const err = isErr(task.status)
    const hs = Object.entries(task.hosts)
    return (
      <div key={task.seq} id={'smrow-' + task.seq} onClick={() => onSelect(task.seq)} className="row gap2 task-row"
        role="button" tabIndex={0} aria-label={task.name} aria-pressed={sel}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(task.seq) } }}
        style={{ padding: '5px 10px', paddingLeft: 12 + depth * 14, cursor: 'pointer', borderRadius: 7,
          background: sel ? 'var(--accent-weak)' : 'transparent', boxShadow: sel ? 'inset 2px 0 0 var(--accent)' : 'none' }}
        onMouseEnter={(e) => { if (!sel) e.currentTarget.style.background = 'var(--surface-2)' }}
        onMouseLeave={(e) => { if (!sel) e.currentTarget.style.background = 'transparent' }}>
        <span className="mono dim tnum" style={{ fontSize: 10.5, width: 30, textAlign: 'right', flex: 'none' }}>{task.seq}</span>
        <span className="truncate" title={task.name} style={{ fontSize: 13, flex: '1 1 50%', color: task.status === 'skipped' ? 'var(--text-3)' : 'var(--text)', fontWeight: err ? 600 : 400 }}>{task.name}</span>
        {task.duration_s != null && (
          <span className="mono dim tnum" title="Task duration (job_events)"
            style={{ fontSize: 10.5, flex: 'none', minWidth: 38, textAlign: 'right' }}>
            {fmtDur(task.duration_s)}
          </span>
        )}
        {err && <span className="map-error-label">{ignoredFailure(task) ? 'Ignored' : STATUS[task.status as keyof typeof STATUS].label}</span>}
        <div className="row gap1 wrap" style={{ flex: '0 1 34%', justifyContent: 'flex-end' }}>
          {hs.length ? hs.map(([h, s]) => (
            <div key={h} title={h + ': ' + s} className={stCls(s) + (isErr(s) ? ' errpulse-cell' : '')}
              style={{ height: 16, minWidth: hs.length > 2 ? 14 : 46, flex: hs.length > 2 ? 'none' : '0 1 112px', borderRadius: 4,
                background: 'var(--cb)', border: '1px solid var(--cl)', display: 'flex', alignItems: 'center', gap: 5, padding: '0 6px', overflow: 'hidden',
                animation: isErr(s) ? 'errpulse-cell 1.7s ease-in-out infinite' : 'none' }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c)', flex: 'none' }} />
              {hs.length <= 2 && <span className="mono truncate" style={{ fontSize: 9.5, color: 'var(--c)' }}>{h}</span>}
            </div>
          )) : <span className="dim mono" style={{ fontSize: 10 }}>no host</span>}
        </div>
      </div>
    )
  }

  return (
    <div className="row" style={{ height: '100%', gap: 0, alignItems: 'stretch', position: 'relative' }}>
      <div style={{ width: 46, flex: 'none', borderRight: '1px solid var(--border)', padding: '8px 0', overflow: 'auto', background: 'var(--surface-2)' }} onMouseLeave={() => setHover(null)}>
        <div className="eyebrow" style={{ fontSize: 8, textAlign: 'center', marginBottom: 6 }}>Map</div>
        {plays.map((pg, pi) => (
          <div key={pg.pi} className="col" style={{ alignItems: 'center' }}>
            {pi > 0 && <div style={{ width: '60%', height: 1, background: 'var(--border-strong)', margin: '6px 0' }} />}
            <div className="mono dim" style={{ fontSize: 8, marginBottom: 3, letterSpacing: '.04em' }}>{'P' + (pg.pi + 1)}</div>
            <div className="col" style={{ width: 26, gap: 0, borderRadius: 3, overflow: 'hidden' }}>
              {pg.tasks.map((t) => (
                <button key={t.seq} onClick={() => onSelect(t.seq)} aria-label={'Jump to ' + t.name}
                  onMouseEnter={(e) => setHover({ seq: t.seq, name: t.name, status: t.status, role: t.role, y: e.clientY })}
                  className={stCls(t.status) + (isErr(t.status) ? ' errpulse' : '')}
                  style={{ width: '100%', display: 'block', height: isErr(t.status) ? 5 : 3, background: 'var(--c)',
                    opacity: t.status === 'skipped' ? 0.42 : 1, border: 'none', cursor: 'pointer', padding: 0,
                    outline: selected === t.seq ? '2px solid var(--accent)' : (hover && hover.seq === t.seq ? '1px solid var(--text)' : 'none'),
                    outlineOffset: -1, position: 'relative', zIndex: (isErr(t.status) || selected === t.seq) ? 1 : 0,
                    animation: isErr(t.status) ? 'errpulse 1.6s ease-in-out infinite' : 'none' }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      {hover && (
        <div style={{ position: 'fixed', left: 54, top: Math.max(66, Math.min(hover.y - 16, (typeof innerHeight !== 'undefined' ? innerHeight : 700) - 72)),
          zIndex: 60, pointerEvents: 'none', background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 9, boxShadow: 'var(--shadow-2)', padding: '8px 11px', maxWidth: 320 }}>
          <div className="row gap2" style={{ marginBottom: 3 }}>
            <span className={'badge ' + stCls(hover.status)} style={{ fontSize: 9.5 }}>{STATUS[hover.status as keyof typeof STATUS]?.label ?? hover.status}</span>
            <span className="mono dim" style={{ fontSize: 10 }}>{'#' + hover.seq}</span>
            {hover.role && <span className="mono" style={{ fontSize: 9.5, color: 'var(--accent)' }}>{roleLabel(hover.role)}</span>}
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 500, lineHeight: 1.4 }}>{hover.name}</div>
        </div>
      )}
      <div ref={scrollRef} className="grow scroll" style={{ padding: '0 8px 60px' }}>
        {plays.map((play) => (
          <div key={play.pi} className="col" style={{ gap: 1, marginBottom: 6 }}>
            <div className="row gap2" style={{ padding: '8px 10px', position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 2, borderBottom: '1px solid var(--border)' }}>
              <span className="eyebrow" style={{ fontSize: 9 }}>Play</span>
              <span className="h3" style={{ fontSize: 13 }}>{play.name}</span>
              <div className="grow" />
              <div style={{ width: 160 }}><HostBar recap={play.stats} height={8} /></div>
            </div>
            {play.groups.map((g, gi) => (
              <div key={gi} className="col" style={{ gap: 1 }}>
                {g.role && <div className="row gap2" style={{ padding: '4px 10px' }}><span className="mono" style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--accent)', textTransform: 'uppercase' }}>{roleLabel(g.role)}</span></div>}
                {g.items.map((it) => {
                  const depth = g.role ? 1 : 0
                  if (it.type === 'task') return row(it.task, depth)
                  const start = it.tasks[0].seq
                  if (expanded.has(start) || it.tasks.some(t => t.seq === selected))
                    return it.tasks.map(t => row(t, depth))
                  return <button key={'s' + start} className="btn sm btn-ghost muted"
                    style={{ alignSelf: 'flex-start', marginLeft: 26 }}
                    onClick={() => setExpanded(prev => new Set(prev).add(start))}>
                    Show {it.count} skipped tasks
                  </button>
                })}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
