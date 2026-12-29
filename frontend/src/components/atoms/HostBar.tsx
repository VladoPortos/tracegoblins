// HostBar.tsx — recap may be a HostRecap-ish or a {ok,changed,skipped,unreachable,failed} stats object
import type { HostRecap } from '../../api/client'

const order = ['ok', 'changed', 'skipped', 'included', 'unreachable', 'failed'] as const
type Totals = Partial<Record<typeof order[number], number>>

export function HostBar({ recap: source, height = 8, rounded = true }:
  { recap: HostRecap | Totals; height?: number; rounded?: boolean }) {
  // Ansible includes changed in ok. The Status Map already counts exclusive statuses.
  const recap: Totals = 'host' in source ? { ...source, ok: Math.max(0, source.ok - source.changed) } : source
  const total = order.reduce((a, k) => a + (recap[k] || 0), 0) || 1
  return (
    <div className="row" style={{ height, width: '100%', borderRadius: rounded ? 999 : 3, overflow: 'hidden', background: 'var(--surface-3)' }}>
      {order.map((k) => (recap[k] || 0) > 0 ? (
        <div key={k} className={'st-' + k} title={`${k}: ${recap[k]}`}
          style={{ width: ((recap[k] || 0) / total * 100) + '%', height: '100%', background: 'var(--c)' }} />
      ) : null)}
    </div>
  )
}
