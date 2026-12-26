// Zero-dependency SVG parser converting shapes, paths, and nested <g transform> groups to mm Y-up polylines.
import { flattenSvgPathD } from './svg-path.mjs';

const UNIT_TO_MM = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96, '': 25.4 / 96 };
const NON_RENDER = new Set(['defs', 'clippath', 'mask', 'symbol', 'style', 'title', 'desc', 'metadata', 'pattern', 'marker', 'filter', 'lineargradient', 'radialgradient']);

function parseLengthMm(raw) {
  if (!raw) return null;
  const m = String(raw).trim().match(/^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*(mm|cm|in|pt|px)?$/i);
  if (!m) return null;
  return parseFloat(m[1]) * (UNIT_TO_MM[(m[2] || '').toLowerCase()] || UNIT_TO_MM.px);
}

function mulMat(a, b) {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]
  ];
}

function parseTransform(str) {
  let m = [1, 0, 0, 1, 0, 0];
  if (!str) return m;
  const re = /(translate|scale|rotate|matrix)\s*\(([^)]*)\)/gi;
  let match;
  while ((match = re.exec(str))) {
    const fn = match[1].toLowerCase();
    const n = match[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (fn === 'translate') m = mulMat(m, [1, 0, 0, 1, n[0] || 0, n[1] || 0]);
    else if (fn === 'scale') m = mulMat(m, [n[0] ?? 1, 0, 0, n.length > 1 ? n[1] : (n[0] ?? 1), 0, 0]);
    else if (fn === 'rotate') {
      const r = ((n[0] || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), cx = n[1] || 0, cy = n[2] || 0;
      m = mulMat(m, [1, 0, 0, 1, cx, cy]); m = mulMat(m, [c, s, -s, c, 0, 0]); m = mulMat(m, [1, 0, 0, 1, -cx, -cy]);
    } else if (fn === 'matrix' && n.length === 6) m = mulMat(m, n);
  }
  return m;
}

function parseAttrs(tagText) {
  const attrs = {};
  const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(tagText))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  return attrs;
}

function isHidden(attrs) {
  const d = String(attrs.display || '').trim().toLowerCase();
  const v = String(attrs.visibility || '').trim().toLowerCase();
  const s = String(attrs.style || '');
  return d === 'none' || v === 'hidden' || v === 'collapse' || /(?:^|;)\s*display\s*:\s*none\b/i.test(s) || /(?:^|;)\s*visibility\s*:\s*(?:hidden|collapse)\b/i.test(s);
}

export function parseSvg(svgText, options = {}) {
  const tol = Math.max(0.02, Number(options.curveTolMm) || 0.15);
  const cleaned = String(svgText || '').trim().replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  if (!cleaned || !/<svg[\s>]/i.test(cleaned)) {
    const err = new Error('Input does not contain a valid <svg> root element.');
    err.code = 'INVALID_SVG';
    throw err;
  }

  const rootAttrs = parseAttrs((cleaned.match(/<svg\b([^>]*)>/i) || [])[1] || '');
  const vb = (rootAttrs.viewbox || '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
  const wMm = parseLengthMm(rootAttrs.width);
  const hMm = parseLengthMm(rootAttrs.height);
  let scaleX = UNIT_TO_MM.px, scaleY = UNIT_TO_MM.px, detectedUnit = 'px (96 DPI -> mm)';
  if (options.unitOverride === 'in') { scaleX = scaleY = 25.4; detectedUnit = 'inches (manual)'; }
  else if (options.unitOverride === 'mm') { scaleX = scaleY = 1; detectedUnit = 'mm (manual)'; }
  else if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    scaleX = wMm ? wMm / vb[2] : (hMm ? hMm / vb[3] : 1);
    scaleY = hMm ? hMm / vb[3] : scaleX;
    detectedUnit = wMm || hMm ? 'SVG physical mm/in' : 'SVG viewBox (1u = 1mm)';
  }

  const stack = [];
  const rawPolys = [];
  const entityCounts = {};
  const pathStats = { truncated: 0 };
  let textCount = 0;
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let tm;

  while ((tm = tagRe.exec(cleaned))) {
    const closing = tm[1] === '/', tag = tm[2].toLowerCase(), selfClose = tm[4] === '/';
    if (closing) {
      for (let k = stack.length - 1; k >= 0; k--) if (stack[k].tag === tag) { stack.length = k; break; }
      continue;
    }
    const parent = stack.length ? stack[stack.length - 1] : { mat: [1, 0, 0, 1, 0, 0], hidden: false, layer: '0' };
    const attrs = parseAttrs(tm[3]);
    const localM = mulMat(parent.mat, parseTransform(attrs.transform));
    const hidden = parent.hidden || NON_RENDER.has(tag) || isHidden(attrs);
    const layer = attrs.id && tag === 'g' ? attrs.id : parent.layer;
    if (!selfClose) stack.push({ tag, mat: localM, hidden, layer });
    if (hidden) continue;
    if (tag === 'text') { textCount++; continue; }

    const localTol = tol / Math.max(0.05, Math.hypot(localM[0] * scaleX, localM[1] * scaleY));
    const local = [];
    if (tag === 'path' && attrs.d) {
      entityCounts.SVG_PATH = (entityCounts.SVG_PATH || 0) + 1;
      local.push(...flattenSvgPathD(attrs.d, localTol, pathStats));
    } else if (tag === 'rect') {
      const rx = attrs.x ? parseFloat(attrs.x) : 0, ry = attrs.y ? parseFloat(attrs.y) : 0;
      const rw = parseFloat(attrs.width), rh = parseFloat(attrs.height);
      if ([rx, ry, rw, rh].every(Number.isFinite) && rw > 0 && rh > 0) {
        entityCounts.SVG_RECT = (entityCounts.SVG_RECT || 0) + 1;
        local.push({ points: [{ x: rx, y: ry }, { x: rx + rw, y: ry }, { x: rx + rw, y: ry + rh }, { x: rx, y: ry + rh }, { x: rx, y: ry }], closedHint: true });
      }
    } else if (tag === 'line') {
      const x1 = attrs.x1 ? parseFloat(attrs.x1) : 0, y1 = attrs.y1 ? parseFloat(attrs.y1) : 0;
      const x2 = attrs.x2 ? parseFloat(attrs.x2) : 0, y2 = attrs.y2 ? parseFloat(attrs.y2) : 0;
      if ([x1, y1, x2, y2].every(Number.isFinite) && Math.hypot(x2 - x1, y2 - y1) > 1e-6) {
        entityCounts.SVG_LINE = (entityCounts.SVG_LINE || 0) + 1;
        local.push({ points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], closedHint: false });
      }
    } else if (tag === 'circle' || tag === 'ellipse') {
      const cx = attrs.cx ? parseFloat(attrs.cx) : 0, cy = attrs.cy ? parseFloat(attrs.cy) : 0;
      const rx = tag === 'circle' ? parseFloat(attrs.r) : parseFloat(attrs.rx);
      const ry = tag === 'circle' ? rx : parseFloat(attrs.ry);
      if ([cx, cy, rx, ry].every(Number.isFinite) && rx > 0 && ry > 0) {
        entityCounts[`SVG_${tag.toUpperCase()}`] = (entityCounts[`SVG_${tag.toUpperCase()}`] || 0) + 1;
        const n = Math.max(24, Math.min(180, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / Math.max(localTol * 2, 0.2))));
        const pts = [];
        for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI * 2; pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry }); }
        local.push({ points: pts, closedHint: true });
      }
    } else if ((tag === 'polyline' || tag === 'polygon') && attrs.points) {
      const nums = attrs.points.trim().split(/[\s,]+/).filter(Boolean).map(Number);
      const pts = [];
      for (let k = 0; k + 1 < nums.length; k += 2) if (Number.isFinite(nums[k]) && Number.isFinite(nums[k + 1])) pts.push({ x: nums[k], y: nums[k + 1] });
      if (tag === 'polygon' && pts.length >= 2) pts.push({ ...pts[0] });
      if (pts.length >= 2) {
        entityCounts[`SVG_${tag.toUpperCase()}`] = (entityCounts[`SVG_${tag.toUpperCase()}`] || 0) + 1;
        local.push({ points: pts, closedHint: tag === 'polygon' });
      }
    }
    for (const item of local) {
      const pts = item.points.map((pt) => ({
        x: (localM[0] * pt.x + localM[2] * pt.y + localM[4]) * scaleX,
        y: (localM[1] * pt.x + localM[3] * pt.y + localM[5]) * scaleY
      })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      if (pts.length >= 2) rawPolys.push({ points: pts, layer, closedHint: item.closedHint });
    }
  }

  const warnings = [];
  if (textCount > 0) warnings.push(`Skipped ${textCount} unconverted <text> element(s) — convert text to outlines/paths in your vector editor.`);
  if (pathStats.truncated > 0) warnings.push(`Dropped ${pathStats.truncated} truncated/malformed SVG path command(s) to prevent NaN coordinates.`);
  if (!rawPolys.length) {
    const err = new Error(textCount > 0 ? 'SVG has only unconverted <text> elements and no cuttable paths.' : 'No cuttable vector paths found in SVG.');
    err.code = 'EMPTY_SVG';
    throw err;
  }

  let maxY = -Infinity;
  for (const pl of rawPolys) for (const pt of pl.points) if (pt.y > maxY) maxY = pt.y;
  const polylines = rawPolys.map((pl) => ({
    layer: pl.layer,
    closedHint: pl.closedHint,
    points: pl.points.map((pt) => ({ x: pt.x, y: maxY - pt.y }))
  }));
  return { format: 'svg', polylines, detectedUnit, scaleToMm: scaleX, entityCounts, warnings };
}
