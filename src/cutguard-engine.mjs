// CutGuard DXF core orchestration engine: parse -> Overkill -> close/order -> machine/material quote estimator.
import { parseDxf } from './dxf-parser.mjs';
import { parseSvg } from './svg-parser.mjs';
import { runOverkill } from './overkill.mjs';
import { chainAndClosePaths } from './path-chain.mjs';

export const MACHINE_PRESETS = Object.freeze([
  { id: 'co2_acrylic_3mm', label: 'CO2 80W · Acrylic 3mm', cutSpeedMmS: 18, rapidSpeedMmS: 250, pierceSec: 0.15, hourlyRateUsd: 65, setupFeeUsd: 12 },
  { id: 'co2_plywood_6mm', label: 'CO2 80W · Plywood 6mm', cutSpeedMmS: 10, rapidSpeedMmS: 250, pierceSec: 0.25, hourlyRateUsd: 65, setupFeeUsd: 12 },
  { id: 'fiber_steel_2mm', label: 'Fiber 1.5kW · Mild Steel 2mm', cutSpeedMmS: 45, rapidSpeedMmS: 600, pierceSec: 0.35, hourlyRateUsd: 110, setupFeeUsd: 20 },
  { id: 'plasma_steel_6mm', label: 'Plasma 45A · Mild Steel 6mm', cutSpeedMmS: 28, rapidSpeedMmS: 400, pierceSec: 0.85, hourlyRateUsd: 95, setupFeeUsd: 18 },
  { id: 'cnc_birch_12mm', label: 'CNC Router · Birch Ply 12mm', cutSpeedMmS: 32, rapidSpeedMmS: 300, pierceSec: 1.2, hourlyRateUsd: 85, setupFeeUsd: 25 }
]);

export function parseStrictNumber(raw, { min = 0, max = 1e6, allowZero = false, label = 'Value' } = {}) {
  if (raw === '' || raw === null || raw === undefined) {
    return { ok: false, error: `${label} is required.` };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return { ok: false, error: `${label} must be a finite number.` };
  if (allowZero ? n < min : n <= min) return { ok: false, error: `${label} must be ${allowZero ? '>=' : '>'} ${min}.` };
  if (n > max) return { ok: false, error: `${label} must be <= ${max}.` };
  return { ok: true, value: n };
}

function computeRawStats(polylines) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let rapidMm = 0;
  let cursor = { x: 0, y: 0 };
  for (const pl of polylines) {
    const pts = pl.points;
    if (!pts.length) continue;
    rapidMm += Math.hypot(pts[0].x - cursor.x, pts[0].y - cursor.y);
    cursor = pts[pts.length - 1];
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return {
    pierceCount: polylines.length,
    rapidTravelMm: rapidMm,
    bounds: Number.isFinite(minX)
      ? { minX, minY, maxX, maxY, widthMm: maxX - minX, heightMm: maxY - minY }
      : { minX: 0, minY: 0, maxX: 0, maxY: 0, widthMm: 0, heightMm: 0 }
  };
}

function computePathsBounds(paths) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of paths) {
    for (const pt of p.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  return Number.isFinite(minX)
    ? { minX, minY, maxX, maxY, widthMm: maxX - minX, heightMm: maxY - minY }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0, widthMm: 0, heightMm: 0 };
}

export function estimateQuote(beforeMetrics, afterMetrics, rateConfig) {
  const cutSpeed = rateConfig.cutSpeedMmS;
  const rapidSpeed = rateConfig.rapidSpeedMmS;
  const pierceSec = rateConfig.pierceSec;
  const hourly = rateConfig.hourlyRateUsd;
  const setup = rateConfig.setupFeeUsd;
  const qty = rateConfig.quantity;

  const calc = (cutMm, rapidMm, pierces) => {
    const cutS = cutMm / cutSpeed;
    const rapidS = rapidMm / rapidSpeed;
    const pierceS = pierces * pierceSec;
    const unitSec = cutS + rapidS + pierceS;
    const totalSec = unitSec * qty;
    const machineUsd = (totalSec / 3600) * hourly;
    return {
      cutSec: cutS,
      rapidSec: rapidS,
      pierceSec: pierceS,
      unitSec,
      totalSec,
      machineUsd,
      totalQuoteUsd: setup + machineUsd
    };
  };

  const before = calc(beforeMetrics.cutLengthMm, beforeMetrics.rapidTravelMm, beforeMetrics.pierceCount);
  const after = calc(afterMetrics.cutLengthMm, afterMetrics.rapidTravelMm, afterMetrics.pierceCount);
  return {
    before,
    after,
    savedSecTotal: Math.max(0, before.totalSec - after.totalSec),
    savedUsdTotal: Math.max(0, before.totalQuoteUsd - after.totalQuoteUsd),
    quantity: qty,
    setupFeeUsd: setup,
    hourlyRateUsd: hourly
  };
}

export function analyzeCutGuard(sourceText, fileName = 'part.dxf', options = {}) {
  const preset = MACHINE_PRESETS.find((p) => p.id === options.presetId) || MACHINE_PRESETS[0];
  const params = {
    overlapTolMm: options.overlapTolMm ?? 0.05,
    gapToleranceMm: options.gapToleranceMm ?? 0.5,
    minSegmentMm: options.minSegmentMm ?? 0.05,
    curveTolMm: options.curveTolMm ?? 0.15,
    unitOverride: options.unitOverride || 'auto',
    presetId: preset.id,
    cutSpeedMmS: options.cutSpeedMmS ?? preset.cutSpeedMmS,
    rapidSpeedMmS: options.rapidSpeedMmS ?? preset.rapidSpeedMmS,
    pierceSec: options.pierceSec ?? preset.pierceSec,
    hourlyRateUsd: options.hourlyRateUsd ?? preset.hourlyRateUsd,
    setupFeeUsd: options.setupFeeUsd ?? preset.setupFeeUsd,
    quantity: options.quantity ?? 1
  };

  const specs = [
    ['overlapTolMm', { min: 0.001, max: 5, allowZero: true, label: 'Overlap tolerance (mm)' }],
    ['gapToleranceMm', { min: 0, max: 25, allowZero: true, label: 'Gap close tolerance (mm)' }],
    ['minSegmentMm', { min: 0, max: 5, allowZero: true, label: 'Min segment length (mm)' }],
    ['curveTolMm', { min: 0.02, max: 2, allowZero: true, label: 'Curve chord tolerance (mm)' }],
    ['cutSpeedMmS', { min: 0, max: 5000, label: 'Cut speed (mm/s)' }],
    ['rapidSpeedMmS', { min: 0, max: 10000, label: 'Rapid speed (mm/s)' }],
    ['pierceSec', { min: 0, max: 60, allowZero: true, label: 'Pierce time (s)' }],
    ['hourlyRateUsd', { min: 0, max: 5000, allowZero: true, label: 'Machine hourly rate ($/hr)' }],
    ['setupFeeUsd', { min: 0, max: 10000, allowZero: true, label: 'Setup fee ($)' }],
    ['quantity', { min: 1, max: 100000, allowZero: true, label: 'Batch quantity' }]
  ];
  for (const [key, cfg] of specs) {
    const res = parseStrictNumber(params[key], cfg);
    if (!res.ok) {
      const err = new Error(res.error);
      err.code = 'INVALID_PARAM';
      throw err;
    }
    params[key] = res.value;
  }

  const trimmed = String(sourceText || '').trim();
  const isSvg = /\.svg$/i.test(fileName) || /^<\?xml|^<svg/i.test(trimmed);
  const parsed = isSvg ? parseSvg(sourceText, params) : parseDxf(sourceText, params);
  const rawStats = computeRawStats(parsed.polylines);
  const overkill = runOverkill(parsed.polylines, params);
  const chained = chainAndClosePaths(overkill.cleanSegments, params);
  const cleanBounds = computePathsBounds(chained.paths);

  const before = {
    entityCount: Object.values(parsed.entityCounts).reduce((a, b) => a + b, 0),
    segmentCount: overkill.stats.rawSegmentCount,
    pierceCount: rawStats.pierceCount,
    cutLengthMm: overkill.stats.rawTotalLengthMm,
    rapidTravelMm: rawStats.rapidTravelMm,
    bounds: rawStats.bounds
  };
  const after = {
    pathCount: chained.paths.length,
    segmentCount: overkill.stats.cleanSegmentCount,
    pierceCount: chained.paths.length,
    cutLengthMm: chained.totalCutMm,
    rapidTravelMm: chained.totalRapidMm,
    closedContourCount: chained.closedContourCount,
    openContourCount: chained.openContourCount,
    bounds: cleanBounds
  };
  const quote = estimateQuote(before, after, params);

  return {
    fileName,
    format: parsed.format,
    detectedUnit: parsed.detectedUnit,
    entityCounts: parsed.entityCounts,
    warnings: parsed.warnings,
    params,
    presetLabel: preset.label,
    rawPolylines: parsed.polylines,
    paths: chained.paths,
    defects: {
      overlapHighlights: overkill.overlapHighlights,
      microSlivers: overkill.microSlivers,
      closedGaps: chained.closedGaps,
      remainingOpenEndpoints: chained.remainingOpenEndpoints,
      exactDuplicateCount: overkill.stats.exactDuplicateCount,
      partialOverlapCount: overkill.stats.partialOverlapCount,
      duplicateOverlapRemovedCount: overkill.stats.duplicateOverlapRemovedCount,
      collinearJoinedCount: overkill.stats.collinearJoinedCount,
      removedMicroCount: overkill.stats.removedMicroCount,
      savedOverlapLengthMm: overkill.stats.savedOverlapLengthMm,
      removedMicroLengthMm: overkill.stats.removedMicroLengthMm,
      savedCutLengthMm: Math.max(0, before.cutLengthMm - after.cutLengthMm),
      savedRapidMm: Math.max(0, before.rapidTravelMm - after.rapidTravelMm),
      savedPierces: Math.max(0, before.pierceCount - after.pierceCount)
    },
    before,
    after,
    quote
  };
}
