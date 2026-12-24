import Link from 'next/link';
import { REVIEW_CAUSES, reviewCauseLabel } from '@deep-fryer/core';
import type { Evaluation } from '@/lib/research-evaluation';

const field = 'mt-1 block w-full rounded-md border border-field-border bg-white px-3 py-2 text-sm font-normal';
const muted = 'text-sm text-[color:var(--color-muted)]';
const decisions = { approve: 'Approved', edit: 'Edited', re_research: 'Research again', reject: 'Rejected' };

function display(slug: string) {
  return slug.charAt(0).toUpperCase() + slug.slice(1).replace(/[-_]/g, ' ');
}

function ratio(numerator: number, denominator: number) {
  if (!denominator) return 'No passes';
  return `${Math.round(100 * numerator / denominator)}% (${numerator}/${denominator})`;
}

function ComparisonTable({ model }: { model: Evaluation }) {
  const { baselineStats: a, candidateStats: b } = model;
  return (
    <table className="w-full text-left text-sm tabular-nums">
      <caption className="mb-3 text-left text-base font-semibold">Matched findings</caption>
      <thead>
        <tr className={muted}>
          <th scope="col" className="pb-2">Measure</th>
          <th scope="col" className="pb-2 text-right">Baseline</th>
          <th scope="col" className="pb-2 text-right">Candidate</th>
        </tr>
      </thead>
      <tbody>
        {[
          ['Approved as cited', ratio(a.approved, a.total), ratio(b.approved, b.total)],
          ['Corrections', a.corrections, b.corrections],
          ['Staff changes after a verifier pass', ratio(a.missed, a.passed), ratio(b.missed, b.passed)],
          ...model.causes.map(c => [c.label, c.baseline, c.candidate]),
        ].map(([name, baseline, candidate], index) => (
          <tr key={name} className="border-t border-black/10">
            <th scope="row" className={index >= 3 ? 'py-2 pr-2 font-normal' : 'py-2 pr-2 font-semibold'}>{name}</th>
            <td className="py-2 pl-2 text-right">{baseline}</td>
            <td className="py-2 pl-2 text-right font-semibold">{candidate}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Decision({ item, run, tenant, side }: {
  item: Evaluation['rows'][number]['before'];
  run: string;
  tenant: string;
  side: string;
}) {
  return (
    <div className="min-w-0 break-words text-sm">
      <span className="block font-semibold sm:sr-only">{side}</span>
      {item ? (
        <>
          <Link className="font-semibold underline" href={`/${tenant}/admin/review?run=${run}#review-${item.dimensionId}`}
            aria-label={`Review ${side} · ${display(item.indicator)} · ${decisions[item.decision]}`}>
            {decisions[item.decision]}
          </Link>
          {item.decision !== 'approve' && <p>{reviewCauseLabel(item.cause)}</p>}
          {!item.grouped && item.passed && item.decision !== 'approve' && <p className="font-medium text-red-900">Verifier passed</p>}
          <p className={muted}>{item.scale} · {item.unit}</p>
        </>
      ) : <span className={muted}>No eligible decision</span>}
    </div>
  );
}

export function ResearchEvaluation({ tenant, model }: { tenant: string; model: Evaluation }) {
  const { baseline, candidate, choices, rows, candidateStats, sameRun, truncated } = model;
  const path = `/${tenant}/admin/research/evaluation`;
  const n = candidateStats.total;
  const blocked = !baseline || !candidate || sameRun || truncated || model.stale;
  return (
    <>
      <h1 className="mt-3 text-2xl font-bold">Research evaluation</h1>
      <p className="mt-1 max-w-3xl">Compare staff decisions on the same indicators. Open a decision to inspect the evidence in the review queue.</p>
      {choices.length > 1 && (
        <form method="get" action={path} className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-black/10 bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-6">
          {(['baseline', 'candidate'] as const).map(side => (
            <label key={side} className="min-w-0 font-semibold lg:col-span-3">
              {display(side)} run
              <select className={field} name={side} defaultValue={model[side]?.id}>
                {choices.map(run => <option key={run.id} value={run.id}>{run.title}</option>)}
              </select>
            </label>
          ))}
          <label className="min-w-0 font-semibold lg:col-span-2">
            Dimension
            <select className={field} name="dimension" defaultValue={model.dimension ?? ''}>
              <option value="">All dimensions</option>
              {model.dimensions.map(d => <option key={d} value={d}>{display(d)}</option>)}
            </select>
          </label>
          <label className="min-w-0 font-semibold lg:col-span-2">
            Correction in either run
            <select className={field} name="cause" defaultValue={model.cause ?? ''}>
              <option value="">All causes</option>
              {REVIEW_CAUSES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <div className="flex items-end gap-4 lg:col-span-2">
            <button className="rounded-md bg-black px-5 py-2.5 font-semibold text-white" type="submit">Compare</button>
            <Link className="py-2.5 underline" href={path}>Reset</Link>
          </div>
        </form>
      )}
      {blocked ? (
        <div className="mt-5 rounded-lg bg-amber-50 p-4 text-amber-900">
          {choices.length < 2 ? 'Two finished runs with reviewed findings are needed. Review findings as they arrive.'
            : sameRun ? 'Choose two different runs to compare their results.'
            : truncated ? 'These runs reached the 5,000 decision limit. Choose a smaller pair to avoid partial results.'
            : 'A run or filter is unavailable for this comparison. Check the selections and compare again.'}
        </div>
      ) : (
        <>
          {(baseline.failed || candidate.failed) && (
            <p className="mt-4 rounded-md bg-amber-50 p-3 text-amber-900">A selected run failed. Its reviewed findings may cover only part of the planned work.</p>
          )}
          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Matched indicators', n, 'bg-white'],
              ['Now approved', model.newlyApproved, 'bg-green-50 text-green-900'],
              ['New corrections', model.newlyCorrected, 'bg-red-50 text-red-900'],
              ['Outside comparison', rows.length - n, 'bg-white'],
            ].map(([name, value, tone]) => (
              <div className={`rounded-xl border border-black/10 p-4 ${tone}`} key={name}>
                <dt className="text-sm font-semibold">{name}</dt>
                <dd className="mt-1 text-3xl font-bold tabular-nums">{!n && (name === 'Now approved' || name === 'New corrections') ? '—' : value}</dd>
              </div>
            ))}
          </dl>
          <p className={`mt-3 ${muted}`}>
            Eligible decisions after filters · Baseline {model.baselineSample} · Candidate {model.candidateSample}
          </p>
          {rows.some(row => row.outcome === 'Group decision') && (
            <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              One staff decision covered several findings. Review the dimension to see which measures changed.
              These rows are outside the paired comparison and correction rates.
            </p>
          )}
          {n > 0 ? (
            <section className="mt-5 grid items-start gap-6 rounded-xl border border-black/10 bg-white p-4 sm:p-5 lg:grid-cols-2">
              <ComparisonTable model={model} />
              <div className="space-y-3 text-sm">
                <h2 className="text-base font-semibold">What to check next</h2>
                <p>{candidateStats.missed
                  ? 'Start with corrections the verifier passed. Check that the cited figure covers the requested place, year and population.'
                  : candidateStats.corrections
                    ? 'Inspect the candidate corrections below. Compare the cited measure and geography with the baseline before changing the research instructions.'
                    : 'Spot-check the approved findings against their sources. Look for omitted populations or a changed definition.'}</p>
                <details>
                  <summary className="cursor-pointer font-semibold">Make this a repeatable test</summary>
                  <p className="mt-2">Recheck the source with a second reader. Save a de-identified question, claim and dated evidence alongside a sound comparison case. Keep both verdicts private. Have fresh readers review each claim independently, then check for missed errors and challenges to sound answers.</p>
                </details>
                <p className={muted}>Corrections include edits, rejections and requests for more research. The last rate counts staff changes among findings that passed content verification. A change alone does not prove the verifier was wrong.</p>
                <p className={muted}>The sample may include bulk approvals and staff decisions that follow machine recommendations. Small or selective samples cannot establish overall accuracy.</p>
              </div>
            </section>
          ) : (
            <p className="mt-5 rounded-md bg-amber-50 p-4 text-amber-900">
              No matched indicators. {model.cause || model.dimension ? 'Clear the filters or select other runs.' : 'Review the same indicator in both runs before drawing conclusions.'}
            </p>
          )}
          <p className={`mt-4 ${muted}`}>Matches require the same dimension, indicator, unit and geographic scale. Only the latest decision for each finding counts. Before filters, we skipped {model.superseded} older decisions and excluded {model.excluded} for gaps, proxies, missing or ambiguous findings.</p>
          {rows.length > 0 && (
            <section aria-labelledby="evaluation-rows" className="mt-7">
              <h2 id="evaluation-rows" className="text-lg font-semibold">Indicator decisions</h2>
              <div className="mt-3 hidden grid-cols-3 gap-4 px-4 pb-2 text-sm font-semibold sm:grid">
                <span>Indicator</span><span>Baseline</span><span>Candidate</span>
              </div>
              <ul className="rounded-xl border border-black/10 bg-white">
                {rows.map(row => (
                  <li key={row.key} className="grid grid-cols-2 gap-4 border-b border-black/10 p-4 last:border-0 sm:grid-cols-3">
                    <div className="col-span-2 min-w-0 break-words sm:col-span-1">
                      <p className={muted}>{display(row.dimension)}</p>
                      <h3 className="font-semibold">{display(row.indicator)}</h3>
                      <p className={`mt-1 text-sm font-semibold ${row.outcome === 'New correction' ? 'text-red-900' : row.outcome === 'Now approved' ? 'text-green-900' : ''}`}>{row.outcome}</p>
                    </div>
                    <Decision item={row.before} run={baseline.id} tenant={tenant} side="Baseline" />
                    <Decision item={row.after} run={candidate.id} tenant={tenant} side="Candidate" />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <div className="mt-5 flex flex-wrap gap-5 text-sm font-semibold">
        {baseline && !sameRun && <Link className="underline" href={`/${tenant}/admin/review?run=${baseline.id}`}>Review baseline →</Link>}
        {candidate && <Link className="underline" href={`/${tenant}/admin/review?run=${candidate.id}`}>Review candidate →</Link>}
      </div>
    </>
  );
}
