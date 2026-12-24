// Short, hand-normalized evidence records, not quotations. One upstream can
// supply multiple rows or appear at several URLs. No production findings here.
import { framework, thresholds } from '@deep-fryer/contract';

const food = 'https://www.nyc.gov/assets/foodpolicy/downloads/pdf/NYC-Food-by-the-Numbers-2024.pdf';
const air = 'https://data.cityofnewyork.us/resource/c3uy-2p5r.json?unique_id=';
const water = 'https://www2.santacruzcountyca.gov/BDS/Govstream2/Bdsvdata/non_legacy_2.0/Minutes/2015/20150127-648/PDF/024.pdf';
const housing = 'https://www2.santacruzcountyca.gov/planning/plnmeetings/PLNSupMaterial/PC/agendas/2025/20250226/006.pdf';

export const slices = ['food', 'air-pollution', 'housing', 'freshwater-withdrawals'] as const;
export type Slice = typeof slices[number];

export function frame(slice: string) {
  const dimension = framework.dimensions.find(d => d.slug === slice);
  if (!dimension) throw new Error('Missing framework dimension ' + slice);
  return {
    slice, ring: dimension.ring, definition: dimension.description,
    indicators: dimension.indicators.map(({ name, unit, threshold_ref }) => {
      const threshold = thresholds.thresholds[threshold_ref];
      if (!threshold) throw new Error('Missing threshold ' + threshold_ref);
      return { name, unit, defaultTarget: threshold.target, direction: threshold.function };
    }),
  };
}

function record(upstream: string, url: string, locator: string, place: string, year: number,
  text: string, kind: 'table' | 'summary' | 'study' = 'table') {
  return { upstream, url, locator, place, year, text, kind };
}

export const corpus = {
  p01: record('feeding-america-2022', food, 'PDF p4, Bronx County', 'Bronx', 2022,
    'The 2024 edition reports food insecurity among 20.2% of all Bronx residents in 2022 (290,990 people).'),
  p02: record('feeding-america-2022', food, 'PDF p4, citywide', 'NYC', 2022,
    'The 2024 edition reports a citywide food insecurity rate of 14.6% for all NYC residents in 2022.'),
  p03: record('feeding-america-2022', food, 'PDF p4, Bronx County children', 'Bronx', 2022,
    'The 2024 edition reports a 2022 Bronx food insecurity rate of 33.2% among children.'),
  p04: record('nyc-air-survey', air + '979167', 'Indicator 1425, row 979167', 'NYC', 2024,
    'The NYC citywide annual mean PM2.5 concentration for 2024 was 6.255051193 µg/m³.'),
  p05: record('nyc-air-survey', air + '979280', 'Indicator 1425, row 979280', 'Bronx', 2024,
    'The Bronx borough annual mean PM2.5 concentration for 2024 was 6.394098127 µg/m³.'),
  p06: record('hsa-2014', water, 'PDF p2, Drought response', 'Santa Cruz water service area', 2014,
    'The 2014 drought report describes a 28% reduction in Santa Cruz water service area use. The letter gives no monthly comparison window.', 'summary'),
  p07: record('hsa-2014', water, 'PDF p13, Attachment 2, City Water row', 'Santa Cruz water service area', 2014,
    'June to November 2014 vs the same months of 2013, Santa Cruz water service area average monthly savings were 26%. The mandate was 25%. Residential use averaged 47 gallons per person per day.'),
  p08: record('hsa-2014', water, 'PDF p13, Attachment 2, Soquel Creek row', 'Soquel Creek', 2014,
    'June to November 2014 vs 2013, Soquel Creek Water District average monthly savings were 22%. Residential use averaged 62 gallons per person per day.'),
  p09: record('county-apr-2024', housing, 'PDF p13, Table 1', 'Unincorporated Santa Cruz County', 2024,
    'Unincorporated Santa Cruz County issued 103 accessory dwelling unit (ADU) permits in 2024, up from 85 in 2023.'),
  p10: record('county-apr-2024', housing, 'PDF p21, Units by structure type, ADU', 'Unincorporated Santa Cruz County', 2024,
    'The 2024 unincorporated Santa Cruz County ADU counts by stage were 8 entitled, 103 permitted and 76 completed.'),
  p11: record('fraser-2025', 'https://www.nature.com/articles/s44407-025-00037-2', 'Results, Fig 1', 'Manhattan CRZ', 2025,
    'For January through June 2025, Fraser et al. estimate congestion pricing reduced average daily maximum PM2.5 in the Manhattan CRZ by 3.05 µg/m³ (22%) relative to a modeled no-toll scenario.', 'study'),
  p12: record('fraser-2025', 'https://news.cornell.edu/stories/2025/12/congestion-pricing-improved-air-quality-nyc-and-suburbs',
    'Cornell Chronicle, first six months', 'Manhattan CRZ', 2025,
    'Cornell reports a 22% drop in PM2.5 daily peaks in the Manhattan CRZ during the first six months of congestion pricing in 2025, citing the Fraser study.', 'summary'),
  p13: record('nyc-health-2026', 'https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/congestion-pricing-report/',
    'Key findings and Conclusions', 'Manhattan CRZ', 2025,
    'NYC Health compared 2025 with 2024. Its controlled analysis found no significant neighborhood pollution difference attributable to congestion pricing within the Manhattan CRZ, including PM2.5.', 'study'),
};

export type PassageId = keyof typeof corpus;
export const ids = Object.keys(corpus) as PassageId[];
export const exhibit = (id: PassageId) => ({ id, ...corpus[id] });
