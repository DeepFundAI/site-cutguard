// Clean CAD & Shop Quote exporters: AutoCAD R12 DXF, physical-mm LightBurn SVG, CSV (BOM + formula-safe), JSON.

function f4(n) {
  const v = Number.isFinite(n) ? n : 0;
  return (Math.abs(v) < 1e-6 ? 0 : v).toFixed(4);
}

function f2(n) {
  return (Number.isFinite(n) ? n : 0).toFixed(2);
}

export function sanitizeBaseName(fileName) {
  const stripped = String(fileName || 'cutguard-part').replace(/\.(dxf|svg)$/i, '');
  const safe = stripped.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return safe || 'cutguard-part';
}

export function exportCleanR12Dxf(result) {
  const b = result.after.bounds;
  const out = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1009',
    '9', '$INSUNITS', '70', '4',
    '9', '$MEASUREMENT', '70', '1',
    '9', '$EXTMIN', '10', f4(b.minX), '20', f4(b.minY), '30', '0.0000',
    '9', '$EXTMAX', '10', f4(b.maxX), '20', f4(b.maxY), '30', '0.0000',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '3',
    '0', 'LAYER', '2', 'CUT_INNER', '70', '0', '62', '5', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'CUT_OUTER', '70', '0', '62', '7', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'CUT_OPEN', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES'
  ];

  for (const path of result.paths) {
    const pts = path.points || [];
    if (pts.length < 2) continue;
    const layer = path.layer || 'CUT_OUTER';
    if (!path.closed && pts.length === 2) {
      out.push(
        '0', 'LINE',
        '8', layer,
        '10', f4(pts[0].x), '20', f4(pts[0].y), '30', '0.0000',
        '11', f4(pts[1].x), '21', f4(pts[1].y), '31', '0.0000'
      );
      continue;
    }

    // For closed DXF POLYLINE (70=1), omit repeated final vertex equal to first vertex
    let verts = pts;
    if (path.closed && pts.length >= 3) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) {
        verts = pts.slice(0, -1);
      }
    }
    if (verts.length < 2) continue;

    out.push(
      '0', 'POLYLINE',
      '8', layer,
      '66', '1',
      '10', '0.0000', '20', '0.0000', '30', '0.0000',
      '70', path.closed ? '1' : '0'
    );
    for (const v of verts) {
      out.push(
        '0', 'VERTEX',
        '8', layer,
        '10', f4(v.x), '20', f4(v.y), '30', '0.0000'
      );
    }
    out.push('0', 'SEQEND', '8', layer);
  }

  out.push('0', 'ENDSEC', '0', 'EOF', '');
  return out.join('\r\n');
}

export function exportCleanSvg(result) {
  const b = result.after.bounds;
  const w = Math.max(1, b.widthMm);
  const h = Math.max(1, b.heightMm);
  const groups = { CUT_INNER: [], CUT_OUTER: [], CUT_OPEN: [] };

  for (const path of result.paths) {
    const pts = path.points || [];
    if (pts.length < 2) continue;
    let verts = pts;
    if (path.closed && pts.length >= 3) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) {
        verts = pts.slice(0, -1);
      }
    }
    if (verts.length < 2) continue;
    const coords = verts.map((pt, idx) => {
      const sx = f4(pt.x - b.minX);
      const sy = f4(b.maxY - pt.y);
      return `${idx === 0 ? 'M' : 'L'}${sx} ${sy}`;
    });
    if (path.closed) coords.push('Z');
    const d = coords.join(' ');
    const key = groups[path.layer] ? path.layer : 'CUT_OUTER';
    groups[key].push(`    <path d="${d}" />`);
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<!-- Exported by CutGuard DXF v1.0.1 | Physical mm LightBurn Color-Coded SVG | Inner=#0000FF Outer=#000000 Open=#FF0000 -->`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f4(w)}mm" height="${f4(h)}mm" viewBox="0 0 ${f4(w)} ${f4(h)}">`,
    '  <g id="CUT_INNER" fill="none" stroke="#0000FF" stroke-width="0.1" stroke-linecap="round" stroke-linejoin="round">',
    ...groups.CUT_INNER,
    '  </g>',
    '  <g id="CUT_OPEN" fill="none" stroke="#FF0000" stroke-width="0.1" stroke-linecap="round" stroke-linejoin="round">',
    ...groups.CUT_OPEN,
    '  </g>',
    '  <g id="CUT_OUTER" fill="none" stroke="#000000" stroke-width="0.1" stroke-linecap="round" stroke-linejoin="round">',
    ...groups.CUT_OUTER,
    '  </g>',
    '</svg>',
    ''
  ].join('\n');
}

function csvCell(val) {
  let s = String(val ?? '');
  // Prevent spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportReportCsv(result) {
  const rows = [
    ['Section', 'Metric', 'Before Cleanup', 'After Cleanup', 'Delta / Notes'],
    ['File', 'Source File', result.fileName, `${sanitizeBaseName(result.fileName)}-clean.dxf`, `Units: ${result.detectedUnit}`],
    ['Geometry', 'Bounding Box (mm)', `${f2(result.before.bounds.widthMm)} x ${f2(result.before.bounds.heightMm)}`, `${f2(result.after.bounds.widthMm)} x ${f2(result.after.bounds.heightMm)}`, 'Physical mm'],
    ['Geometry', 'Total Cut Length (mm)', f2(result.before.cutLengthMm), f2(result.after.cutLengthMm), `Saved ${f2(result.defects.savedCutLengthMm)} mm`],
    ['Geometry', 'Rapid Travel (mm)', f2(result.before.rapidTravelMm), f2(result.after.rapidTravelMm), `Saved ${f2(result.defects.savedRapidMm)} mm`],
    ['Geometry', 'Pierce Count', String(result.before.pierceCount), String(result.after.pierceCount), `Saved ${result.defects.savedPierces} pierces`],
    ['Defects', 'Exact Duplicates Removed', String(result.defects.exactDuplicateCount), '0', 'Double-cut burn removed'],
    ['Defects', 'Collinear Partial Overlaps Merged', String(result.defects.partialOverlapCount), '0', `Saved ${f2(result.defects.savedOverlapLengthMm)} mm`],
    ['Defects', 'Micro-Slivers Removed', String(result.defects.removedMicroCount), '0', `< ${result.params.minSegmentMm} mm`],
    ['Defects', 'Micro-Gaps Auto-Closed', String(result.defects.closedGaps.length), '0', `<= ${result.params.gapToleranceMm} mm`],
    ['Defects', 'Remaining Open Contours', String(result.after.openContourCount), String(result.after.openContourCount), `> ${result.params.gapToleranceMm} mm flagged`],
    ['Quote', 'Machine / Material Preset', result.presetLabel, `Qty ${result.quote.quantity}`, `Cut ${result.params.cutSpeedMmS} mm/s · Pierce ${result.params.pierceSec} s`],
    ['Quote', 'Estimated Runtime (sec)', f2(result.quote.before.totalSec), f2(result.quote.after.totalSec), `Saved ${f2(result.quote.savedSecTotal)} s`],
    ['Quote', 'Estimated Job Quote (USD)', `$${f2(result.quote.before.totalQuoteUsd)}`, `$${f2(result.quote.after.totalQuoteUsd)}`, `Setup $${f2(result.quote.setupFeeUsd)} + $${f2(result.quote.hourlyRateUsd)}/hr`]
  ];
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function exportReportJson(result) {
  return JSON.stringify({
    tool: 'CutGuard DXF v1.0.1',
    fileName: result.fileName,
    format: result.format,
    detectedUnit: result.detectedUnit,
    params: result.params,
    presetLabel: result.presetLabel,
    before: result.before,
    after: result.after,
    defects: {
      exactDuplicateCount: result.defects.exactDuplicateCount,
      partialOverlapCount: result.defects.partialOverlapCount,
      duplicateOverlapRemovedCount: result.defects.duplicateOverlapRemovedCount,
      collinearJoinedCount: result.defects.collinearJoinedCount,
      removedMicroCount: result.defects.removedMicroCount,
      closedGapCount: result.defects.closedGaps.length,
      remainingOpenEndpoints: result.defects.remainingOpenEndpoints,
      savedOverlapLengthMm: Number(f4(result.defects.savedOverlapLengthMm)),
      savedCutLengthMm: Number(f4(result.defects.savedCutLengthMm)),
      savedRapidMm: Number(f4(result.defects.savedRapidMm)),
      savedPierces: result.defects.savedPierces
    },
    quote: result.quote,
    warnings: result.warnings
  }, null, 2);
}
