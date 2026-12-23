/** Two runs for local staff training. Never queue research, invoke models or update an existing run. */
import { getDb } from '@deep-fryer/db';
import { framework, thresholds } from '@deep-fryer/contract';
import { computeScoring } from '@deep-fryer/core';

if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL for the local city_cycle_test database.');
const url = new URL(process.env.DATABASE_URL);
if (process.env.ALLOW_MUTATING_UI_FIXTURES !== '1' || process.env.NODE_ENV === 'production'
    || !['postgres:', 'postgresql:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.search || url.pathname !== '/city_cycle_test') {
  throw Error('Requires explicit opt-in and a disposable local city_cycle_test database.');
}
const sql = getDb().$client;
const marker = 'coastview-qa-research-eval-v1';
const ids = ['ca1ea001-a000-4000-8000-000000000001', 'ca1ea002-a000-4000-8000-000000000002'];
const ok = ['approve','correct_as_cited','pass','Cited table agrees.'];
const year = ['edit','wrong_year','pass','The table is from 2023.'];
const flagged = ['edit','wrong_year','fail','Graduation survey year differs from publication year.'];
const county = ['reject','wrong_geography','pass','The source reports the whole county.'];
const wrong = ['reject','wrong_measure','pass','Daily peak cannot stand in for annual mean.'];
// Unambiguous rows, one scope change and one unmatched row.
const samples = [
  ['food', [11, 9], county, ok],
  ['housing', [47, 45], year, ok],
  ['air-pollution', [8, 15], ok, wrong],
  ['education', [90, 89], flagged, flagged],
  ['energy', [8, 8], ok, ok],
  ['water-sanitation', [99, 99], ok, ok],
  ['health', [7, 6], ok, ok],
  ['networks', [83], ok, null],
];
async function seed(tx) {
  const [tenant] = await tx`select id, organization_id from tenants where slug = 'coastview' and archived_at is null for update`;
  if (!tenant) throw Error('Missing coastview');
  const [sample] = await tx`select value from tenant_config where tenant_id = ${tenant.id} and key = 'sample_data'`;
  if (sample?.value !== true) throw Error('Requires a synthetic Coastview portrait.');
  const [reviewer] = await tx`select user_id from (
    select user_id, 1 as priority from tenant_members where tenant_id = ${tenant.id} and role in ('owner','editor')
    union all select user_id, 2 from organization_members where organization_id = ${tenant.organization_id} and role = 'owner'
  ) as choices order by priority,user_id limit 1`;
  if (!reviewer) throw Error('Coastview needs an existing owner or editor.');
  const existing = await tx`select id,tenant_id,plan from research_runs where id in ${tx(ids)}`;
  if (existing.length) {
    if (existing.length === 2 && existing.every(r => r.tenant_id === tenant.id && r.plan.plugin_version === marker)) {
      return 'Fixture already exists.';
    }
    throw Error('Partial fixture or ID conflict. Nothing changed.');
  }
  const dims = await tx`select id,slug from dimensions where tenant_id = ${tenant.id} and archived_at is null`;
  const config = { sample_data: true };
  for (const [i, strategy] of ['standard','hybrid'].entries()) {
    const rows = samples.filter(r => r[2+i]);
    const run = ids[i];
    const timestamp = new Date(Date.now() - (i ? 3600000 : 90000000)).toISOString();
    const plan = {
      config_hash:marker, plugin_version:marker, strategy, strategy_version:1,
      sessions:rows.map(([slug]) => ({
        kind:'dimension', dimension_slug:slug, prompt:'Synthetic evaluation fixture', tool_allowlist:[],
        output_schema_ref:'finding.schema.json', config_hash:marker,
      })),
    };
    await tx`insert into research_runs (id,tenant_id,status,plan,config_snapshot,requested_by,created_at,completed_at)
             values (${run},${tenant.id},'complete',${JSON.stringify(plan)},${JSON.stringify(config)},${reviewer.user_id},${timestamp},${timestamp})`;
    for (const [index, row] of rows.entries()) {
      const [slug, values] = row;
      const [decision, cause, supported, note] = row[2+i];
      const dim = dims.find(d => d.slug === slug);
      if (!dim) throw Error('Missing Coastview dimension ' + slug);
      const indicator = framework.dimensions.find(d => d.slug === slug).indicators[0];
      const value = values[i];
      const ref = indicator.threshold_ref;
      const threshold = thresholds.thresholds[ref];
      const payload = {
        kind:'indicator', indicator_slug:indicator.slug, name:indicator.name, value, unit:indicator.unit, year:2024,
        target: threshold.target, ...computeScoring(value, ref, threshold),
        source:'Coastview synthetic QA data', source_url:'https://example.invalid/qa/'+slug, source_tier:1,
        evidence:{snapshot_path:`evidence/qa-${slug}.png`, captured_at:timestamp},
        confidence:'medium', geographic_scale:slug === 'health' && i ? 'county' : 'city',
        notes:'Synthetic QA only. No source document exists.',
      };
      const verification = {url_ok:true,schema_ok:true,recency_ok:true,scale_ok:true,content_supported:supported,
        verifier_note:'Synthetic QA. Simulated verification.'};
      const [session] = await tx`insert into research_sessions (run_id,dimension_id,kind,status,plan_session_index,started_at,completed_at)
        values (${run},${dim.id},'dimension','complete',${index},${timestamp},${timestamp}) returning id`;
      const [finding] = await tx`insert into findings (session_id,dimension_id,indicator_slug,payload,verification,created_at)
        values (${session.id},${dim.id},${indicator.slug},${JSON.stringify(payload)},${JSON.stringify(verification)},${timestamp}) returning id`;
      await tx`insert into review_labels (tenant_id,finding_id,run_id,dimension_id,decision,cause,note,strategy,strategy_version,reviewer_id,created_at)
        values (${tenant.id},${finding.id},${run},${dim.id},${decision},${cause},${'Synthetic QA. '+note},${strategy},1,${reviewer.user_id},${timestamp})`;
    }
  }
  return 'Seeded two completed runs and 15 synthetic decisions.';
}
sql.begin(seed).then(result => {
  console.log(result);
  console.log('/coastview/admin/plan');
  console.log('/coastview/admin/research/evaluation?baseline='+ids[0]+'&candidate='+ids[1]);
}).catch(e=>{console.error(e.message); process.exitCode=1;}).finally(()=>sql.end());
