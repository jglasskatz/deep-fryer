'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  actionStatuses, councilItems, evidenceKey, evidenceStatuses, hasGap, needsAttention, overdue,
  type PlanEvidence,
} from '@/lib/city-plan';
import { saveCityAction } from '@/lib/city-plan-actions';
import { CITY_ACTION_LIMITS as limits, CITY_ACTION_STATUSES, type CityAction } from '@/lib/city-plan-types';
import { useAction } from '@/lib/use-action';
import styles from './CityPlan.module.css';

interface PlanProps {
  tenant: string;
  name: string;
  canEdit: boolean;
  showPolicy: boolean;
  today: string;
  sample: boolean;
  evidence: PlanEvidence[];
  actions: CityAction[];
}

const views = { actions: 'Actions', evidence: 'Evidence', brief: 'Council brief' };
const actionFilters = { all: 'All actions', open: 'Open actions', overdue: 'Overdue', ...actionStatuses };
const evidenceFilters = { all: 'All evidence', attention: 'Off track or worsening', gaps: 'Data gaps', social: 'Social foundation', ecological: 'Ecological ceiling' };
const label = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
});
type Draft = { evidence: PlanEvidence; action?: CityAction } | { evidence?: undefined; action: CityAction };

function Evidence({ item, reference }: { item?: PlanEvidence; reference: string }) {
  if (!item) return <p className={styles.warning}>{reference} is no longer in the current portrait. Verify before use.</p>;
  return (
    <div className={styles.evidence}>
      <div className={styles.line}>
        <span className={styles.dimension}>{item.dimension}{item.ring && ' · ' + item.ring}</span>
        <span className={styles.tag} data-tone={needsAttention(item) ? 'urgent' : hasGap(item) ? 'gap' : 'neutral'}>
          {evidenceStatuses[item.status]}
        </span>
      </div>
      <h3>{item.name}</h3>
      {item.observation && <p><strong>{item.observation}</strong>{item.scale && ' · ' + item.scale}</p>}
      {item.goal && <p>Target {item.goal}</p>}
      {item.caveat && <p>{item.caveat}</p>}
      {item.supportingUrl !== undefined && (
        <p>{item.supportingUrl
          ? <a className={styles.source} href={item.supportingUrl} target="_blank" rel="noopener noreferrer">
              Source for edited value <span aria-hidden>↗</span>
            </a>
          : 'Source for edited value unavailable'}</p>
      )}
      {(item.url || item.source) ? (
        <p>
          {item.supportingUrl !== undefined && 'Original source · '}
          {item.url
            ? <a className={styles.source} href={item.url} target="_blank" rel="noopener noreferrer">
                {item.source || 'View source'} <span aria-hidden>↗</span>
              </a>
            : item.source}
        </p>
      ) : item.observation && item.supportingUrl === undefined ? <p>Source unavailable</p> : null}
    </div>
  );
}

function ActionEditor({ tenant, draft, cancel, saved }: {
  tenant: string; draft: Draft; cancel: () => void; saved: (item: CityAction) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { run, pending, error } = useAction();
  const { action, evidence } = draft;
  const ref = action ?? evidence!;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="action-title"
      onCancel={event => { event.preventDefault(); if (!pending) cancel(); }}>
      <h2 id="action-title">{action ? 'Edit action' : 'Add action'}</h2>
      <p>{evidence?.dimension ?? ref.dimensionSlug} · {evidence?.name ?? ref.indicator}</p>
      <form onSubmit={event => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        const field = (key: string) => String(data.get(key) ?? '');
        run(async () => {
          const result = await saveCityAction({
            tenantSlug: tenant, dimensionSlug: ref.dimensionSlug, indicator: ref.indicator,
            ...(action && { id: action.id, version: action.version }),
            title: field('title'), department: field('department'), dueDate: field('dueDate'),
            status: field('status') as CityAction['status'], notes: field('notes'),
          });
          if (result.ok) saved(result.data);
          return result;
        }, { refresh: false });
      }}>
        <label>Action title<input name="title" placeholder="What needs to happen?" required maxLength={limits.title} defaultValue={action?.title} /></label>
        <label>Responsible department<input name="department" required maxLength={limits.department} defaultValue={action?.department} /></label>
        <div className={styles.pair}>
          <label>Due date<input type="date" min="0001-01-01" max="9999-12-31" name="dueDate" required defaultValue={action?.dueDate} /></label>
          <label>Status<select name="status" defaultValue={action?.status ?? 'planned'}>
            {CITY_ACTION_STATUSES.map(s => <option key={s} value={s}>{actionStatuses[s]}</option>)}
          </select></label>
        </div>
        <label>Staff notes (optional)<textarea name="notes" rows={3} maxLength={limits.notes} defaultValue={action?.notes} /></label>
        <p>Everyone on this portrait’s staff can read notes. Council briefs omit them.</p>
        {error && <p role="alert" className={styles.warning}>{error}</p>}
        <div className={styles.line}>
          <button type="button" disabled={pending} onClick={cancel}>Cancel</button>
          <button className={styles.primary} disabled={pending}>{pending ? 'Saving…' : 'Save action'}</button>
        </div>
      </form>
    </dialog>
  );
}

export function CityPlan({ tenant, name, canEdit, showPolicy, today, sample, evidence, actions }: PlanProps) {
  const [view, setView] = useState<keyof typeof views>(actions.length ? 'actions' : 'evidence');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState(new Set<string>());
  const [draft, setDraft] = useState<Draft>();
  const [notice, setNotice] = useState('');
  const byKey = new Map(evidence.map(e => [evidenceKey(e), e]));
  const items = councilItems(actions, selection, byKey);
  const counts = new Map<string, number>();
  for (const a of actions) {
    if (a.status !== 'done') counts.set(evidenceKey(a), (counts.get(evidenceKey(a)) ?? 0) + 1);
  }
  const metrics = [
    ['actions', 'open', 'Open actions', actions.filter(a => a.status !== 'done').length],
    ['actions', 'overdue', 'Overdue', actions.filter(a => overdue(a, today)).length],
    ['evidence', 'attention', 'Off track or worsening', evidence.filter(needsAttention).length],
    ['evidence', 'gaps', 'Data gaps', evidence.filter(hasGap).length],
  ] as const;
  const matches = (...values: (string | undefined)[]) => values.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const visibleActions = actions.filter(a => {
    const e = byKey.get(evidenceKey(a));
    return (filter === 'all' || filter === a.status || (filter === 'open' && a.status !== 'done') ||
      (filter === 'overdue' && overdue(a, today))) && matches(a.title, a.department, e?.dimension, e?.name, a.indicator);
  });
  const visibleEvidence = evidence.filter(e =>
    (filter === 'all' || filter === e.ring || (filter === 'attention' && needsAttention(e)) ||
      (filter === 'gaps' && hasGap(e))) && matches(e.name, e.dimension, e.source, e.indicator));
  function show(tab: keyof typeof views, status = 'all') {
    setView(tab);
    setFilter(status);
    setQuery('');
    setNotice('');
  }
  return (
    <main id="main" className={styles.plan} lang="en">
      <div className={styles.screen}>
        <nav className={styles.line} aria-label="City planning">
          <Link href={`/${tenant}/admin`}>← Admin</Link>
          <Link href={`/${tenant}/progress`}>Progress</Link>
          {canEdit && <Link href={`/${tenant}/admin/research/evaluation`}>Research evaluation</Link>}
          {showPolicy && <Link href={`/${tenant}/admin/policy`}>Policy analysis</Link>}
        </nav>
        <div className={styles.heading}>
          <div>
            <div className={styles.kicker}>{name} · Staff only</div>
            <h1>City action plan</h1>
            <p>Assign follow-ups to departments and track deadlines against published evidence.</p>
          </div>
          {canEdit && view !== 'evidence' && <button className={styles.primary} onClick={() => show('evidence')}>+ Add from evidence</button>}
        </div>
        {sample && <p className={styles.warning}>Sample data · For demonstration only. These figures are synthetic.</p>}
        {!canEdit && <p>Read only. An editor can create or change actions.</p>}
        <div className={styles.metrics}>
          {metrics.map(([tab, status, title, count]) =>
            <button key={status} aria-pressed={view === tab && filter === status} onClick={() => show(tab, status)}>
              <strong>{count}</strong>{title}
            </button>)}
        </div>
        <div className={styles.tabs} role="group" aria-label="Plan view">
          {(Object.keys(views) as (keyof typeof views)[]).map(tab =>
            <button key={tab} aria-pressed={tab === view} onClick={() => show(tab)}>
              {views[tab]}{tab === 'brief' && ' (' + items.length + ')'}
            </button>)}
        </div>
        <div role="status">{notice}</div>
        {view !== 'brief' && (
          <div className={styles.tools}>
            <input type="search" aria-label="Search plan" value={query} onChange={e => setQuery(e.target.value)}
              placeholder={view === 'actions' ? 'Search actions or departments' : 'Search dimensions, measures or sources'} />
            <select aria-label="Filter plan" value={filter} onChange={e => setFilter(e.target.value)}>
              {Object.entries(view === 'actions' ? actionFilters : evidenceFilters).map(([key, value]) =>
                <option key={key} value={key}>{value}</option>)}
            </select>
            <span aria-live="polite">{view === 'actions' ? visibleActions.length : visibleEvidence.length} results</span>
          </div>
        )}
        {view === 'evidence' && (
          <>
            {!evidence.length ? <p>No published evidence yet. {canEdit && <Link href={`/${tenant}/admin/review`}>Review findings</Link>}</p>
              : !visibleEvidence.length ? <p>No matching evidence. <button onClick={() => show('evidence')}>Clear filters</button></p> : null}
            <div className={styles.grid}>
              {visibleEvidence.map(e => (
                <article key={evidenceKey(e)} className={styles.card}>
                  <Evidence item={e} reference={e.indicator} />
                  <div className={styles.line}>
                    <span>{counts.get(evidenceKey(e)) ?? 0} open</span>
                    {canEdit && e.status !== 'ambiguous' && <button onClick={() => setDraft({ evidence: e })}>+ Add action</button>}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
        {view === 'actions' && (
          <>
            {!actions.length ? <p>No actions yet. <button onClick={() => show('evidence')}>Browse evidence</button></p>
              : !visibleActions.length ? <p>No matching actions. <button onClick={() => show('actions')}>Clear filters</button></p> : null}
            {visibleActions.map(a => {
              const e = byKey.get(evidenceKey(a));
              return (
                <article className={styles.record} key={a.id}>
                  <div>
                    <div className={styles.line}>
                      <span className={styles.tag}>{actionStatuses[a.status]}</span>
                      <span className={overdue(a, today) ? styles.late : ''}>{overdue(a, today) ? 'Overdue' : 'Due'} · {label(a.dueDate)}</span>
                    </div>
                    <h2>{a.title}</h2>
                    <p>{a.department}</p>
                    {a.notes && <details><summary>Staff notes</summary><p>{a.notes}</p></details>}
                  </div>
                  <Evidence item={e} reference={a.dimensionSlug + ' / ' + a.indicator} />
                  <div className={styles.line}>
                    <label><input type="checkbox" checked={selection.has(a.id)} onChange={() => {
                      const next = new Set(selection);
                      if (next.has(a.id)) next.delete(a.id); else next.add(a.id);
                      setSelection(next);
                    }} /> Include in brief<span className="sr-only"> · {a.title}</span></label>
                    {canEdit && <button onClick={() => setDraft({ action: a, evidence: e })}>Edit action</button>}
                  </div>
                </article>
              );
            })}
            <p>Deadlines use {label(today)} (UTC). Completing an action leaves the measured outcome unchanged.</p>
          </>
        )}
        {view === 'brief' && (
          <div className={styles.tools}>
            <button onClick={() => show('actions')}>Choose actions</button>
            <button disabled={!items.length} onClick={() => setSelection(new Set())}>Clear selection</button>
            <button className={styles.primary} disabled={!items.length} onClick={() => window.print()}>Print or save PDF</button>
          </div>
        )}
        {draft && canEdit && <ActionEditor tenant={tenant} draft={draft} cancel={() => setDraft(undefined)} saved={a => {
          setDraft(undefined);
          show('actions');
          setNotice('Saved “' + a.title + '”.');
        }} />}
      </div>
      <section className={styles.brief} data-active={view === 'brief'} aria-label="Council brief preview">
        <div className={styles.kicker}>{name} · {label(today)}</div>
        <h2>Council brief</h2>
        {sample && <p className={styles.warning}>Sample data · Synthetic figures for demonstration only.</p>}
        {!items.length ? <p>Choose “Include in brief” on the actions you want to discuss.</p> : (
          <>
            <p>Staff proposals and follow-ups. Published indicators provide context. They do not establish the impact of an action.</p>
            <p className={styles.prompt}>Who benefits, who bears the costs, and could the action move an ecological burden elsewhere? Which measurement would show a change?</p>
            {items.map((item, i) => (
              <article key={i}>
                <h3>{i + 1}. {item.title}</h3>
                <p>{item.department} · Due {label(item.dueDate)} · {item.status}</p>
                <Evidence item={item.evidence} reference={item.reference} />
              </article>
            ))}
          </>
        )}
      </section>
    </main>
  );
}
