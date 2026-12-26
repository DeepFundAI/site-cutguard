// Pure DOM renderer for CutGuard DXF metrics, defect log, before/after table, and Pricing modal.

const f2 = (n) => (Number.isFinite(n) ? n : 0).toFixed(2);
const f1 = (n) => (Number.isFinite(n) ? n : 0).toFixed(1);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setText(id, val) {
  const node = document.getElementById(id);
  if (node) node.textContent = val;
}

export function renderAnalysis(res) {
  const d = res.defects;
  const b = res.after.bounds;

  setText('activeFileLabel', `${res.fileName} (${res.detectedUnit})`);
  setText('partDimensions', `${f1(b.widthMm)} × ${f1(b.heightMm)} mm`);

  setText('kpiOverlaps', String(d.duplicateOverlapRemovedCount));
  setText('kpiOverlapsSub', `${d.exactDuplicateCount} exact · ${d.partialOverlapCount} partial · -${f1(d.savedOverlapLengthMm)} mm`);

  setText('kpiGapsClosed', String(d.closedGaps.length));
  setText('kpiGapsSub', `${res.after.openContourCount} open > ${res.params.gapToleranceMm} mm`);

  setText('kpiPierces', `${res.before.pierceCount} -> ${res.after.pierceCount}`);
  setText('kpiPiercesSub', d.savedPierces > 0 ? `-${d.savedPierces} pierces · -${f1(d.savedRapidMm)} mm rapid` : `Inner-first cut order active`);

  setText('kpiQuote', `$${f2(res.quote.after.totalQuoteUsd)}`);
  setText('kpiQuoteSub', `${f1(res.quote.after.totalSec)}s total (saved ${f1(res.quote.savedSecTotal)}s)`);

  // Before vs After comparison rows
  const tbody = document.getElementById('compareTableBody');
  if (tbody) {
    tbody.replaceChildren();
    const rows = [
      ['Cut Length (mm)', f2(res.before.cutLengthMm), f2(res.after.cutLengthMm), `-${f2(d.savedCutLengthMm)} mm`],
      ['Rapid Travel (mm)', f2(res.before.rapidTravelMm), f2(res.after.rapidTravelMm), `-${f2(d.savedRapidMm)} mm`],
      ['Pierces / Starts', String(res.before.pierceCount), String(res.after.pierceCount), `-${d.savedPierces}`],
      ['Micro-Slivers', String(d.removedMicroCount), '0', `Removed < ${res.params.minSegmentMm} mm`],
      ['Closed Contours', '-', String(res.after.closedContourCount), `${res.after.openContourCount} open flagged`],
      ['Est. Runtime', `${f1(res.quote.before.totalSec)} s`, `${f1(res.quote.after.totalSec)} s`, `-${f1(res.quote.savedSecTotal)} s`],
      ['Est. Job Quote', `$${f2(res.quote.before.totalQuoteUsd)}`, `$${f2(res.quote.after.totalQuoteUsd)}`, `Saved $${f2(res.quote.savedUsdTotal)}`]
    ];
    for (const [metric, bef, aft, delta] of rows) {
      const tr = document.createElement('tr');
      const cells = [
        ['Metric', metric],
        ['Before', bef],
        ['After', aft],
        ['Impact', delta]
      ];
      for (const [label, val] of cells) {
        const td = document.createElement('td');
        td.dataset.label = label;
        td.textContent = val;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }

  // Defect & Warning List
  const logEl = document.getElementById('defectList');
  if (logEl) {
    logEl.replaceChildren();
    const items = [];
    if (d.duplicateOverlapRemovedCount > 0) {
      items.push({
        cls: 'sev-red',
        title: `Removed ${d.duplicateOverlapRemovedCount} overlap/duplicate segment(s) (-${f2(d.savedOverlapLengthMm)} mm)`,
        detail: `${d.exactDuplicateCount} exact/reversed duplicates + ${d.partialOverlapCount} collinear partial overlaps merged into single continuous cuts.`
      });
    }
    if (d.closedGaps.length > 0) {
      const coords = d.closedGaps.slice(0, 4).map((g) => `(${f1(g.x1)}, ${f1(g.y1)}) ${f2(g.gapMm)}mm`).join(' · ');
      items.push({
        cls: 'sev-green',
        title: `Auto-closed ${d.closedGaps.length} micro-gap(s) within <= ${res.params.gapToleranceMm} mm`,
        detail: coords
      });
    }
    if (d.remainingOpenEndpoints.length > 0) {
      for (const op of d.remainingOpenEndpoints.slice(0, 5)) {
        items.push({
          cls: 'sev-amber',
          title: `Open path #${op.pathOrder} remains unclosed (endpoint span ${f2(op.endpointGapMm)} mm > ${res.params.gapToleranceMm} mm)`,
          detail: `Start (${f1(op.start.x)}, ${f1(op.start.y)}) -> End (${f1(op.end.x)}, ${f1(op.end.y)}) — preserved on CUT_OPEN layer.`
        });
      }
    }
    if (d.removedMicroCount > 0) {
      items.push({
        cls: 'sev-purple',
        title: `Cleaned ${d.removedMicroCount} micro-sliver noise segment(s) (< ${res.params.minSegmentMm} mm)`,
        detail: `Prevents laser dwell burn marks and tiny CAM chatter moves.`
      });
    }
    for (const w of res.warnings) {
      items.push({ cls: 'sev-amber', title: 'Parser Notice', detail: w });
    }
    if (!items.length) {
      items.push({ cls: 'sev-green', title: 'Geometry Clean — 0 Overlaps, 0 Micro-Slivers, 0 Open Contours', detail: 'Ready for R12 DXF or LightBurn SVG export.' });
    }
    for (const it of items) {
      const li = el('li', `defect-item ${it.cls}`);
      li.appendChild(el('strong', 'defect-title', it.title));
      li.appendChild(el('span', 'defect-detail', it.detail));
      logEl.appendChild(li);
    }
  }
}

export function renderPricingModal(config) {
  const box = document.getElementById('pricingBody');
  if (!box || !config) return;
  box.replaceChildren();
  const eb = config.plannedPricing.earlyBirdLifetime;
  const std = config.plannedPricing.standardLifetime;

  box.appendChild(el('p', 'modal-lead', config.plannedPricing.competitorAnchorNote));
  const grid = el('div', 'pricing-grid');
  for (const plan of [eb, std]) {
    const card = el('div', 'price-card');
    card.appendChild(el('h3', '', plan.name));
    card.appendChild(el('div', 'price-tag', `$${plan.priceUsd.toFixed(2)} one-time`));
    const ul = el('ul', 'price-list');
    for (const feat of plan.includes) ul.appendChild(el('li', '', feat));
    card.appendChild(ul);
    const btn = el('button', 'btn btn-muted full-width', 'Free Preview — Checkout Soon');
    btn.type = 'button';
    btn.disabled = true;
    card.appendChild(btn);
    grid.appendChild(card);
  }
  box.appendChild(grid);
  box.appendChild(el('p', 'modal-footnote', `Questions or shop feature requests? Email ${config.supportEmail}. ${config.legalDisclaimer}`));
}
