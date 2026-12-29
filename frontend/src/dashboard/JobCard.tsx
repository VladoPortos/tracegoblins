import { useNavigate } from 'react-router'
import type { RunCard } from '../api/client'
import { Glyph } from '../components/atoms/Glyph'
import { Badge } from '../components/atoms/Badge'
import { HostBar } from '../components/atoms/HostBar'
import { stCls } from '../components/atoms/status'
import { fmtDuration, shortTime } from '../components/atoms/format'
import { FailureLink } from './FailureLink'

export function JobCard({ run }: { run: RunCard }) {
  const nav = useNavigate()
  const isAwx = !!run.controller_id

  // Duration from elapsed field if present on the card; otherwise not shown.
  // The plan notes job_events give real durations — surfaced here when available.
  const elapsed = run.elapsed ?? null
  // "When" prefers the AWX launch time, then finish/log time — matching the table view
  // and the server's default sort (coalesce(launched_at, log_time, created_at)).
  const when = run.launched_at || run.log_time

  return (
    <article className={'card job-card ' + stCls(run.status)}>
      <div style={{ padding: '15px 16px 14px', width: '100%' }}>
        <div className="col gap2 job-heading">
          <div className="row gap2">
            <button type="button" className="job-title h2 grow truncate" title={run.template_name || 'Run'}
              aria-label={(run.template_name || 'Run') + (run.job_id ? ' #' + run.job_id : '')}
              onClick={() => nav('/runs/' + run.id)}>{run.template_name || 'Run'}</button>
            {run.job_id && <span className="mono dim" style={{ fontSize: 12 }}>{'#' + run.job_id}</span>}
            <Badge status={run.status} />
          </div>
          <div className="row gap3 wrap mono muted job-meta">
            <span className="row gap1" title={when ? 'Run time' : 'Upload time'}>
              <Glyph name={when ? 'clock' : 'upload'} size={12} />
              {shortTime(when || run.created_at)}
            </span>
            {elapsed != null && <span title="Duration">{fmtDuration(elapsed)}</span>}
            <span className="row gap1">
              <Glyph name="host" size={12} />
              {run.host_count + ' host' + (run.host_count !== 1 ? 's' : '')}
            </span>
            <span>{run.task_count + (run.task_count === 1 ? ' task' : ' tasks')}</span>
          </div>
          {(run.team_name || (isAwx && (run.awx_organization_name || run.awx_launch_type || run.controller_name))) && (
            <div className="row gap1 wrap job-tags">
              {run.team_name && <span className="chip"><Glyph name="users" size={11} />{run.team_name}</span>}
              {isAwx && run.awx_organization_name && <span className="chip">{run.awx_organization_name}</span>}
              {isAwx && run.awx_launch_type && <span className="chip mono">{run.awx_launch_type}</span>}
              {isAwx && run.controller_name && <span className="chip"><Glyph name="server" size={10} />{run.controller_name}</span>}
            </div>
          )}
        </div>
        <div className="col" style={{ gap: 7, marginBottom: 12 }}>
          {run.recap.slice(0, 4).map((r) => (
            <div key={r.host} className="row gap2">
              <div className="mono truncate" style={{ fontSize: 11.5, width: '40%', color: (r.unreachable || r.failed) ? 'var(--unreachable)' : 'var(--text-2)' }}>{r.host}</div>
              <div className="grow"><HostBar recap={r} height={7} /></div>
              <div className="mono tnum dim" style={{ fontSize: 11, width: 34, textAlign: 'right' }}>{r.ok + r.skipped + r.unreachable + r.failed}</div>
            </div>
          ))}
          {run.recap.length > 4 && <span className="muted" style={{ fontSize: 12 }}>+{run.recap.length - 4} more hosts</span>}
        </div>
        <div className="row gap1 wrap">
          {(['failed', 'changed', 'unreachable'] as const).map((k) => run.counts[k] > 0 ? <Badge key={k} status={k} count={run.counts[k]} /> : null)}
          {run.counts.skipped > 0 && <span className="chip">{run.counts.skipped + ' skipped'}</span>}
          <FailureLink run={run} />
        </div>
      </div>
    </article>
  )
}
