import { useMemo, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useRun, useRunTasks, useDeleteRun } from '../api/runs'
import { Glyph } from '../components/atoms/Glyph'
import { Badge } from '../components/atoms/Badge'
import { HostBar } from '../components/atoms/HostBar'
import { EmptyState } from '../components/atoms/EmptyState'
import { FullScreenSpinner } from '../components/atoms/FullScreenSpinner'
import { StatusMap, filterTasks, ignoredFailure, type Filters } from './StatusMap'
import { TaskDrawer } from '../drawer/TaskDrawer'
import { isErr } from '../components/atoms/status'
import { shortTime } from '../components/atoms/format'
import { ShareModal } from '../modals/ShareModal'
import { RunDiffModal } from './RunDiffModal'
import { useMe } from '../api/queries'
import { useDrawerWidth } from './useDrawerWidth'

const initialFilters: Filters = { host: '', errorsOnly: false, hideSkipped: false, query: '' }

export function AnalysisView() {
  const { id = '' } = useParams()
  return <RunAnalysis key={id} id={id} />
}

function RunAnalysis({ id }: { id: string }) {
  const nav = useNavigate()
  const run = useRun(id)
  const tasksQ = useRunTasks(id)
  const del = useDeleteRun()
  const me = useMe()
  const [searchParams, setSearchParams] = useSearchParams()
  const [shareOpen, setShareOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [filters, setFilters] = useState<Filters>(initialFilters)
  const { width: drawerWidth, set: setDrawerWidth } = useDrawerWidth()

  const startDrag = (e: ReactPointerEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = drawerWidth
    const onMove = (ev: PointerEvent) => setDrawerWidth(startW + (startX - ev.clientX))
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const tasks = tasksQ.data ?? []
  const hosts = useMemo(() => Array.from(new Set(tasks.flatMap((t) => Object.keys(t.hosts)))), [tasks])
  const visible = useMemo(() => filterTasks(tasks, filters), [tasks, filters])
  const failures = useMemo(() => {
    const all = visible.filter(t => isErr(t.status))
    const unhandled = all.filter(t => !ignoredFailure(t))
    return unhandled.length ? unhandled : all
  }, [visible])
  const taskParam = searchParams.get('task')
  const selected = taskParam === 'first' ? failures[0]?.seq ?? null
    : taskParam ? Number(taskParam) : null
  const selTask = visible.find(t => t.seq === selected)
  const position = failures.findIndex(t => t.seq === selected)
  const select = (seq: number | null) => {
    const params = new URLSearchParams(searchParams)
    if (seq == null) params.delete('task')
    else params.set('task', String(seq))
    // Keep deep links current without making Back walk through every task.
    setSearchParams(params, { replace: true })
  }
  const set = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch }
    const original = selected == null ? null : tasks.find(t => t.seq === selected)
    if (original && !filterTasks([original], next).length) select(null)
    setFilters(next)
  }
  // Return to wherever the user came from (preserving the dashboard tab/source they were on);
  // fall back to the logs root for deep links / fresh tabs with no in-app history.
  const goBack = () => { if (window.history.state?.idx > 0) nav(-1); else nav('/') }

  if (run.isPending || tasksQ.isPending) return <FullScreenSpinner />
  if (run.isError) return <EmptyState icon="alert" title="Run not found" sub="It may have been deleted or you don't have access." action={<button className="btn" onClick={() => nav('/')}>Back to logs</button>} />
  const d = run.data!
  const isOwner = !!me.data && d.owner_user_id === me.data.id
  // header time prefers AWX launch time, matching JobCard/RunsTable (ANALYSIS2)
  const when = d.launched_at || d.log_time
  const jobOnlyFailure = isErr(d.status) && !tasks.some(t => isErr(t.status))

  return (
    <div className="col" style={{ height: '100%', minWidth: 0 }}>
      <div className="analysis-header">
        <div className="row gap2 wrap run-heading">
          <button className="btn icon btn-ghost" onClick={goBack} aria-label="Back"><Glyph name="chevL" size={18} /></button>
          <Badge status={d.status} />
          <div className="col grow run-title">
            <div className="row gap2"><span className="h2 truncate" title={d.template_name || 'Run'}>{d.template_name || 'Run'}</span>{d.job_id && <span className="mono dim" style={{ fontSize: 13 }}>{'#' + d.job_id}</span>}</div>
            <div className="row gap2 mono wrap muted" style={{ fontSize: 11 }}>
              <span className="row gap1" title={when ? 'Run time' : 'Upload time'}>
                <Glyph name={when ? 'clock' : 'upload'} size={11} />{shortTime(when || d.created_at)}
              </span>
              <span>{d.task_count + (d.task_count === 1 ? ' task' : ' tasks')}</span>
            </div>
          </div>
          <div className="row gap1 run-actions">
          {d.template_name && <button className="btn sm btn-ghost" onClick={() => setDiffOpen(true)}><Glyph name="layers" size={14} />Diff vs last green</button>}
          <button className="btn sm btn-ghost" onClick={() => nav(`/runs/${id}/path`)}><Glyph name="map" size={14} />Path view</button>
          {isOwner && <button className="btn btn-ghost" onClick={() => setShareOpen(true)}><Glyph name="share" size={15} />Share</button>}
          {isOwner && <button className="btn icon btn-ghost" aria-label="Delete" title="Delete run" onClick={() => { if (confirm('Delete this run?')) del.mutate(id, { onSuccess: () => nav('/') }) }}><Glyph name="trash" size={15} /></button>}
          </div>
        </div>
        {d.recap.length > 0 && <div className="row gap3 run-recap">
          <div className="row grow gap3 scroll">
            {d.recap.map((r) => (
              <button key={r.host} className="col recap-host" title={r.host} aria-pressed={filters.host === r.host}
                aria-label={'Filter tasks for ' + r.host} onClick={() => set({ host: filters.host === r.host ? '' : r.host })}>
                <span className="row gap2"><span className="mono truncate" style={{ fontSize: 11.5, fontWeight: 500, color: (r.unreachable || r.failed) ? 'var(--unreachable)' : 'var(--text)' }}>{r.host}</span><span className="grow" /><span className="mono muted tnum" style={{ whiteSpace: 'nowrap', fontSize: 10.5 }}>{(r.unreachable || r.failed) ? (r.unreachable + r.failed) + (r.unreachable + r.failed === 1 ? ' issue' : ' issues') : r.ok + ' ok'}</span></span>
                <HostBar recap={r} height={7} />
              </button>
            ))}
          </div>
          <div className="row gap1 recap-counts">{d.counts.failed > 0 && <Badge status="failed" count={d.counts.failed} />}{d.counts.unreachable > 0 && <Badge status="unreachable" count={d.counts.unreachable} />}{d.counts.changed > 0 && <Badge status="changed" count={d.counts.changed} />}{d.counts.ok > 0 && <Badge status="ok" count={d.counts.ok} />}{d.counts.skipped > 0 && <span className="chip">{d.counts.skipped + ' skipped'}</span>}</div>
        </div>}
        <div className="row gap2 wrap map-toolbar">
          <div className="row gap2" style={{ color: 'var(--text-2)' }}><Glyph name="map" size={15} style={{ color: 'var(--accent)' }} /><span className="h3" style={{ fontSize: 13 }}>Status map</span></div>
          {failures.length > 0 && (
            <div className="row gap1 failure-nav" role="group" aria-label="Failure navigation">
              {position < 0 ? (
                <button className="btn sm btn-danger" onClick={() => select(failures[0].seq)}>
                  <Glyph name="alert" size={14} />First failure
                  {failures.length > 1 && <span className="tnum">({failures.length})</span>}
                </button>
              ) : (
                <>
                  <button className="btn sm icon" aria-label="Previous failure" disabled={position === 0}
                    onClick={() => select(failures[position - 1].seq)}><Glyph name="chevL" size={15} /></button>
                  <span className="tnum" aria-live="polite">Failure {position + 1} of {failures.length}</span>
                  <button className="btn sm icon" aria-label="Next failure" disabled={position === failures.length - 1}
                    onClick={() => select(failures[position + 1].seq)}><Glyph name="chevR" size={15} /></button>
                </>
              )}
            </div>
          )}
          <div className="grow" />
          <div className="row task-search"><span style={{ position: 'absolute', left: 10, color: 'var(--text-3)', display: 'grid', placeItems: 'center', height: '100%' }}><Glyph name="search" size={14} /></span><input className="input" aria-label="Filter tasks" placeholder="Filter tasks…" value={filters.query} onChange={(e) => set({ query: e.target.value })} style={{ paddingLeft: 32, height: 34 }} /></div>
          <select className="select" style={{ width: 150, height: 34 }} value={filters.host} onChange={(e) => set({ host: e.target.value })} aria-label="Filter by host"><option value="">All hosts</option>{hosts.map((h) => <option key={h} value={h}>{h}</option>)}</select>
          <button className={'btn sm' + (filters.errorsOnly ? ' btn-primary' : ' btn-ghost')} aria-pressed={filters.errorsOnly} onClick={() => set({ errorsOnly: !filters.errorsOnly })}><Glyph name="alert" size={14} />Errors only</button>
          <button className={'btn sm' + (filters.hideSkipped ? ' btn-primary' : ' btn-ghost')} aria-pressed={filters.hideSkipped} onClick={() => set({ hideSkipped: !filters.hideSkipped })}><Glyph name="filter" size={14} />Hide skipped</button>
        </div>
      </div>
      {jobOnlyFailure && !tasksQ.isError && <div className="run-warning" role="status">The run failed without a recorded task failure. Check the original job output.</div>}
      <div className="row map-body">
        <div className="grow map-panel">
          {tasksQ.isError ? <EmptyState icon="alert" title="Couldn’t load tasks"
            action={<button className="btn" onClick={() => void tasksQ.refetch()}>Retry tasks</button>} />
            : !tasks.length ? <EmptyState icon="inbox" title="No tasks recorded" />
            : !visible.length ? <EmptyState icon="search" title="No matching tasks"
              action={<button className="btn" onClick={() => set(initialFilters)}>Clear filters</button>} />
            : <StatusMap tasks={visible} searching={!!filters.query.trim()} selected={selected} onSelect={select} />}
        </div>
        {selTask && (
          <>
            <div
              role="separator"
              className="drawer-handle"
              aria-orientation="vertical"
              aria-label="Resize details panel"
              onPointerDown={startDrag}
              style={{ width: 6, cursor: 'col-resize', flex: 'none', background: 'transparent' }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--border-strong)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            />
            <TaskDrawer key={selTask.seq} runId={id} lean={selTask} host={filters.host} width={`${drawerWidth}px`} onClose={() => select(null)} runOwnerId={d.owner_user_id ?? undefined} currentUserId={me.data?.id ?? ''} teams={me.data?.teams ?? []} isAdmin={me.data?.role === 'admin'} />
          </>
        )}
      </div>
      {isOwner && <ShareModal open={shareOpen} onOpenChange={setShareOpen} runId={id} teams={me.data?.teams ?? []} />}
      <RunDiffModal runId={id} open={diffOpen} onOpenChange={setDiffOpen}
        onJump={(seq) => {
          // Clear host/query filters so the jumped task's row is present in the map and the
          // scroll/highlight lands (errorsOnly/hideSkipped are status-based and let failures through).
          setFilters((f) => ({ ...f, host: '', query: '' }))
          select(seq)
          setDiffOpen(false)
        }} />
    </div>
  )
}
