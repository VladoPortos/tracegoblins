import { Link, useNavigate } from 'react-router'
import type { RunCard } from '../api/client'
import type { SortKey, SortDir } from './useLogsState'
import { Badge } from '../components/atoms/Badge'
import { isErr } from '../components/atoms/status'
import { FailureLink } from './FailureLink'
import { fmtDuration, shortTime } from '../components/atoms/format'

interface Col { key: string; label: string; sort?: SortKey; align?: 'right' }

function columns(scope: string): Col[] {
  const cols: Col[] = [
    { key: 'status', label: 'Status', sort: 'status' },
    { key: 'job', label: 'Job' },
    { key: 'id', label: '#ID', sort: 'job_id' },
    { key: 'source', label: 'Source' },
    { key: 'hosts', label: 'Hosts', sort: 'hosts', align: 'right' },
    { key: 'issues', label: 'Issues' },
    { key: 'duration', label: 'Duration', sort: 'duration', align: 'right' },
    { key: 'when', label: 'When', sort: 'when' },
  ]
  if (scope === 'team') cols.push({ key: 'team', label: 'Team' })
  return cols
}

const th: React.CSSProperties = {
  padding: '9px 12px', fontSize: 12, color: 'var(--text-3)', fontWeight: 600,
  borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', userSelect: 'none',
}
const td: React.CSSProperties = {
  padding: '8px 12px', fontSize: 13, borderBottom: '1px solid var(--border)',
  whiteSpace: 'nowrap',
}

export function RunsTable({ items, scope, sort, dir, onSort }: {
  items: RunCard[]; scope: string; sort: SortKey; dir: SortDir; onSort: (k: SortKey) => void
}) {
  const nav = useNavigate()
  const cols = columns(scope)
  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {cols.map((c) => {
              const active = c.sort && sort === c.sort
              return (
                <th
                  key={c.key}
                  role="columnheader"
                  aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  style={{ ...th, textAlign: c.align === 'right' ? 'right' : 'left' }}
                >
                  {c.sort ? (
                    <button
                      type="button"
                      className="table-sort"
                      onClick={() => onSort(c.sort!)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0,
                        border: 0, background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer',
                      }}
                    >
                      {c.label}
                      {active && <span aria-hidden="true">{dir === 'asc' ? '▲' : '▼'}</span>}
                    </button>
                  ) : c.label}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {items.map((r) => {
            const isAwx = !!r.controller_id
            const when = r.launched_at || r.log_time || r.created_at
            const clean = !isErr(r.status) && r.counts.failed === 0 && r.counts.unreachable === 0 && r.counts.changed === 0
            return (
              <tr
                key={r.id}
                onClick={() => nav('/runs/' + r.id)}
                style={{ cursor: 'pointer' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2)' }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
              >
                <td style={td}>
                  <Badge status={r.status} />
                </td>
                <td style={{ ...td, maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <Link
                    to={`/runs/${r.id}`}
                    className="table-run-link"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {r.template_name || 'Run'}
                  </Link>
                </td>
                <td className="mono dim" style={{ ...td }}>{r.job_id ? '#' + r.job_id : '—'}</td>
                <td style={{ ...td }}>{isAwx ? (r.controller_name || 'AWX') : 'Uploaded'}</td>
                <td className="mono tnum" style={{ ...td, textAlign: 'right' }}>{r.host_count}</td>
                <td style={{ ...td }}>
                  {clean ? <span className="dim">ok</span> : (
                    <span className="row gap1" style={{ flexWrap: 'wrap' }}>
                      {r.counts.failed > 0 && <Badge status="failed" count={r.counts.failed} withLabel={false} />}
                      {r.counts.unreachable > 0 && <Badge status="unreachable" count={r.counts.unreachable} withLabel={false} />}
                      {r.counts.changed > 0 && <Badge status="changed" count={r.counts.changed} withLabel={false} />}
                      <FailureLink run={r} />
                    </span>
                  )}
                </td>
                <td className="mono tnum dim" style={{ ...td, textAlign: 'right' }}>{fmtDuration(r.elapsed)}</td>
                <td className="mono dim" style={{ ...td }} title={when ?? undefined}>{shortTime(when)}</td>
                {scope === 'team' && <td style={{ ...td }}>{r.team_name || '—'}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
