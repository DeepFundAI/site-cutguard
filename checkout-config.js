// CutGuard DXF v1.0.0 Free Preview configuration.
// Strictly locked to "free_preview" with checkoutEnabled: false and zero external network calls.
window.CUTGUARD_CHECKOUT_CONFIG = Object.freeze({
  launchPhase: 'free_preview',
  productName: 'CutGuard DXF',
  tagline: 'Client-Side DXF & SVG Overkill Deduplicator, Micro-Gap Closer & Laser Cut Estimator',
  domain: 'https://cutguard.deepfundai.com',
  supportEmail: 'support@deepfundai.com',
  checkoutEnabled: false,
  freeTier: {
    name: 'Free Preview Access',
    priceUsd: 0,
    allowXrayInspection: true,
    allowSampleAndLocalCleanup: true,
    allowR12DxfAndLightBurnSvgExport: true,
    allowShopQuoteCsvJson: true
  },
  plannedPricing: {
    earlyBirdLifetime: {
      name: 'Early Bird Workshop License',
      priceUsd: 19.9,
      billing: 'one_time_lifetime',
      checkoutUrl: '',
      includes: [
        'Unlimited local DXF & SVG Overkill cleanup (zero file upload)',
        'Collinear partial-overlap merging & micro-gap contour closing',
        'Standard AutoCAD R12 DXF & LightBurn color-coded mm SVG export',
        'Custom machine presets, pierce counters & CSV/JSON shop quote sheets',
        'Pay once — no recurring monthly CAD cleanup subscription'
      ]
    },
    standardLifetime: {
      name: 'Standard Workshop License',
      priceUsd: 24.9,
      billing: 'one_time_lifetime',
      checkoutUrl: '',
      includes: [
        'Everything in Early Bird Workshop License',
        'Batch folder workflow & saved shop rate templates (planned)',
        'Lifetime updates for v1.x offline browser engine'
      ]
    },
    competitorAnchorNote:
      'One-time $19.90 early bird ($24.90 standard) license vs. $9-$45/month recurring DXF cleanup subscriptions.'
  },
  legalDisclaimer:
    '100% browser-local geometry processing (CSP connect-src none). Files never leave your computer. Always dry-run and verify kerf, pierce lead-ins, and bed clearances inside your CAM or laser controller before cutting.'
});
