import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PayForResearchView } from './PayForResearchView';

vi.stubGlobal('React', React);
vi.mock('@/components/site-header/SiteHeader', () => ({ SiteHeader: () => null }));
vi.mock('@/lib/billing-actions', () => ({
  startDonation: vi.fn(),
  startCreditTopUp: vi.fn(),
}));

describe('PayForResearchView', () => {
  it('renders public-good Pay for your research framing without exposing internal billing multiplier', () => {
    const html = renderToStaticMarkup(
      createElement(PayForResearchView, {
        markupRate: 0.15,
        stripeEnabled: true,
        selfServe: true,
        supportEmail: 'help@microgridme.xyz',
      }),
    );
    expect(html).toContain('Pay for your research');
    expect(html).toContain('Public-good civic tool · Not for profit');
    expect(html).toContain('not a for-profit venture');
    expect(html).toContain('Support this project');
    expect(html).toContain('Donate $25');
    expect(html).toContain('help@microgridme.xyz');
    // Internal operator billing formula is kept in Admin, not exposed publicly
    expect(html).not.toContain('cost × 1.15');
    expect(html).not.toContain('DF_CREDIT_MARKUP');
  });

  it('shows current balance and research funding form for a signed-in organization', () => {
    const html = renderToStaticMarkup(
      createElement(PayForResearchView, {
        markupRate: 0.15,
        stripeEnabled: true,
        selfServe: true,
        supportEmail: null,
        signedInOrgs: [{ slug: 'santa-cruz', name: 'Santa Cruz', balanceCents: 1850 }],
      }),
    );
    expect(html).toContain('Santa Cruz');
    expect(html).toContain('$18.50');
    expect(html).toContain('Pay $15 for your research');
    expect(html).toContain('/o/santa-cruz/billing');
  });
});
