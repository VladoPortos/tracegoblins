import { Link } from 'react-router'
import type { RunCard } from '../api/client'
import { Glyph } from '../components/atoms/Glyph'
import { isErr } from '../components/atoms/status'

export function FailureLink({ run }: { run: RunCard }) {
  if (!isErr(run.status)) return null
  const label = run.template_name || (run.job_id ? 'job ' + run.job_id : 'this run')
  return (
    <Link to={`/runs/${run.id}?task=first`} className="failure-link"
      aria-label={'Open first failure for ' + label} onClick={(event) => event.stopPropagation()}>
      First failure <Glyph name="arrowR" size={14} />
    </Link>
  )
}
