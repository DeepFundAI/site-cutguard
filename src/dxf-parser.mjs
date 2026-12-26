// Real ASCII DXF group-code parser supporting HEADER units, LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC, ELLIPSE, SPLINE.
import { discretizeArc, discretizeBulge, discretizeCircle, discretizeEllipse, discretizeSpline } from './dxf-curves.mjs';

const INSUNITS_TO_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const INSUNITS_NAME = { 0: 'unitless (mm)', 1: 'inches', 2: 'feet', 4: 'mm', 5: 'cm', 6: 'm' };

function buildPolylineWithBulge(verts, closed, tolMm) {
  if (verts.length < 2) return [];
  const out = [{ x: verts[0].x, y: verts[0].y }];
  for (let i = 0; i < verts.length - 1; i++) {
    out.push(...discretizeBulge(verts[i], verts[i + 1], verts[i].bulge || 0, tolMm));
  }
  if (closed && verts.length >= 2) {
    const last = verts[verts.length - 1];
    const first = verts[0];
    if (Math.hypot(last.x - first.x, last.y - first.y) > 1e-6 || Math.abs(last.bulge || 0) > 1e-6) {
      out.push(...discretizeBulge(last, first, last.bulge || 0, tolMm));
    }
  }
  return out;
}

function parsePairs(text) {
  const cleaned = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.split('\n');
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start++;
  const pairs = [];
  for (let i = start; i + 1 < lines.length; i += 2) {
    const codeStr = lines[i].trim();
    if (!codeStr) continue;
    const code = Number.parseInt(codeStr, 10);
    if (!Number.isFinite(code)) continue;
    pairs.push([code, lines[i + 1].trim()]);
  }
  return pairs;
}

export function parseDxf(dxfText, options = {}) {
  const raw = String(dxfText || '');
  if (/^AutoCAD Binary DXF/i.test(raw)) {
    const err = new Error('Binary DXF is not supported. Save as ASCII DXF (R12/R2000+) in your CAD software.');
    err.code = 'BINARY_DXF_UNSUPPORTED';
    throw err;
  }
  const pairs = parsePairs(raw);
  if (pairs.length < 4) {
    const err = new Error('Input file does not contain valid ASCII DXF group-code pairs.');
    err.code = 'INVALID_DXF';
    throw err;
  }

  let section = '';
  let headerVar = '';
  let insunits = null;
  let measurement = null;
  const entities = [];
  let curEnt = null;
  let polyParent = null;

  const flushEnt = () => {
    if (!curEnt) return;
    entities.push(curEnt);
    curEnt = null;
  };

  for (let idx = 0; idx < pairs.length; idx++) {
    const [code, val] = pairs[idx];
    if (code === 0 && val === 'SECTION') {
      const next = pairs[idx + 1];
      if (next && next[0] === 2) { section = next[1].toUpperCase(); idx++; }
      continue;
    }
    if (code === 0 && val === 'ENDSEC') {
      flushEnt();
      polyParent = null;
      section = '';
      continue;
    }
    if (section === 'HEADER') {
      if (code === 9) headerVar = val.toUpperCase();
      else if (headerVar === '$INSUNITS' && code === 70) insunits = parseInt(val, 10);
      else if (headerVar === '$MEASUREMENT' && code === 70) measurement = parseInt(val, 10);
      continue;
    }
    if (section !== 'ENTITIES') continue;

    if (code === 0) {
      const type = val.toUpperCase();
      if (type === 'VERTEX' && polyParent) {
        const v = { x: 0, y: 0, bulge: 0, flags: 0 };
        polyParent.vertices.push(v);
        curEnt = { type: 'VERTEX', ref: v };
      } else if (type === 'SEQEND' && polyParent) {
        entities.push(polyParent);
        polyParent = null;
        curEnt = null;
      } else {
        flushEnt();
        if (type === 'POLYLINE') {
          polyParent = { type: 'POLYLINE', layer: '0', flags: 0, vertices: [] };
          curEnt = { type: 'POLYLINE_HEAD', ref: polyParent };
        } else if (type !== 'EOF') {
          curEnt = { type, layer: '0', data: [], lwVerts: [], ctrlPts: [], fitPts: [], knots: [] };
        }
      }
      continue;
    }
    if (!curEnt) continue;
    const num = parseFloat(val);
    if (curEnt.type === 'VERTEX') {
      if (code === 10 && Number.isFinite(num)) curEnt.ref.x = num;
      else if (code === 20 && Number.isFinite(num)) curEnt.ref.y = num;
      else if (code === 42 && Number.isFinite(num)) curEnt.ref.bulge = num;
      else if (code === 70) curEnt.ref.flags = parseInt(val, 10) || 0;
    } else if (curEnt.type === 'POLYLINE_HEAD') {
      if (code === 8) curEnt.ref.layer = val || '0';
      else if (code === 70) curEnt.ref.flags = parseInt(val, 10) || 0;
    } else {
      if (code === 8) curEnt.layer = val || '0';
      else if (curEnt.type === 'LWPOLYLINE' && code === 10 && Number.isFinite(num)) {
        curEnt.lwVerts.push({ x: num, y: 0, bulge: 0 });
      } else if (curEnt.type === 'LWPOLYLINE' && code === 20 && Number.isFinite(num) && curEnt.lwVerts.length) {
        curEnt.lwVerts[curEnt.lwVerts.length - 1].y = num;
      } else if (curEnt.type === 'LWPOLYLINE' && code === 42 && Number.isFinite(num) && curEnt.lwVerts.length) {
        curEnt.lwVerts[curEnt.lwVerts.length - 1].bulge = num;
      } else if (curEnt.type === 'SPLINE' && code === 10 && Number.isFinite(num)) {
        curEnt.ctrlPts.push({ x: num, y: 0 });
      } else if (curEnt.type === 'SPLINE' && code === 20 && Number.isFinite(num) && curEnt.ctrlPts.length) {
        curEnt.ctrlPts[curEnt.ctrlPts.length - 1].y = num;
      } else if (curEnt.type === 'SPLINE' && code === 11 && Number.isFinite(num)) {
        curEnt.fitPts.push({ x: num, y: 0 });
      } else if (curEnt.type === 'SPLINE' && code === 21 && Number.isFinite(num) && curEnt.fitPts.length) {
        curEnt.fitPts[curEnt.fitPts.length - 1].y = num;
      } else if (curEnt.type === 'SPLINE' && code === 40 && Number.isFinite(num)) {
        curEnt.knots.push(num);
      } else {
        curEnt.data.push([code, val]);
      }
    }
  }
  flushEnt();

  const unitOverride = options.unitOverride || 'auto';
  let scale = 1;
  let detectedUnit = 'mm (assumed)';
  if (unitOverride === 'mm') { scale = 1; detectedUnit = 'mm (manual)'; }
  else if (unitOverride === 'in') { scale = 25.4; detectedUnit = 'inches (manual)'; }
  else if (insunits && INSUNITS_TO_MM[insunits]) {
    scale = INSUNITS_TO_MM[insunits];
    detectedUnit = `${INSUNITS_NAME[insunits]} ($INSUNITS=${insunits})`;
  } else if (measurement === 0 && (insunits === null || insunits === 0)) {
    scale = 25.4;
    detectedUnit = 'inches ($MEASUREMENT=0)';
  }

  const tolMm = Math.max(0.02, Number(options.curveTolMm) || 0.15);
  const tolLocal = tolMm / scale;
  const polylines = [];
  const entityCounts = {};
  const unsupported = {};

  const getNum = (ent, code, fallback = 0) => {
    const pair = ent.data.find((p) => p[0] === code);
    const n = pair ? parseFloat(pair[1]) : NaN;
    return Number.isFinite(n) ? n : fallback;
  };
  const pushPoly = (pts, layer, closedHint) => {
    const scaled = pts
      .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => ({ x: p.x * scale, y: p.y * scale }));
    if (scaled.length >= 2) polylines.push({ points: scaled, layer: layer || '0', closedHint: Boolean(closedHint) });
  };

  for (const ent of entities) {
    if (ent.type === 'VERTEX' || ent.type === 'POLYLINE_HEAD') continue;
    entityCounts[ent.type] = (entityCounts[ent.type] || 0) + 1;
    if (ent.type === 'LINE') {
      pushPoly([{ x: getNum(ent, 10), y: getNum(ent, 20) }, { x: getNum(ent, 11), y: getNum(ent, 21) }], ent.layer, false);
    } else if (ent.type === 'LWPOLYLINE') {
      const closed = (getNum(ent, 70, 0) & 1) === 1;
      pushPoly(buildPolylineWithBulge(ent.lwVerts, closed, tolLocal), ent.layer, closed);
    } else if (ent.type === 'POLYLINE') {
      const closed = ((ent.flags || 0) & 1) === 1;
      const verts = ent.vertices.filter((v) => ((v.flags || 0) & 128) === 0);
      pushPoly(buildPolylineWithBulge(verts, closed, tolLocal), ent.layer, closed);
    } else if (ent.type === 'CIRCLE') {
      pushPoly(discretizeCircle(getNum(ent, 10), getNum(ent, 20), getNum(ent, 40), tolLocal), ent.layer, true);
    } else if (ent.type === 'ARC') {
      pushPoly(discretizeArc(getNum(ent, 10), getNum(ent, 20), getNum(ent, 40), getNum(ent, 50), getNum(ent, 51), tolLocal), ent.layer, false);
    } else if (ent.type === 'ELLIPSE') {
      const pts = discretizeEllipse(getNum(ent, 10), getNum(ent, 20), getNum(ent, 11), getNum(ent, 21), getNum(ent, 40, 1), getNum(ent, 41, 0), getNum(ent, 42, Math.PI * 2), tolLocal);
      pushPoly(pts, ent.layer, Math.abs(getNum(ent, 42, Math.PI * 2) - getNum(ent, 41, 0)) >= Math.PI * 2 - 1e-4);
    } else if (ent.type === 'SPLINE') {
      const closed = (getNum(ent, 70, 0) & 1) === 1;
      const deg = getNum(ent, 71, 3);
      const srcPts = ent.ctrlPts.length >= 2 ? ent.ctrlPts : ent.fitPts;
      pushPoly(discretizeSpline(srcPts, ent.knots, deg, closed, tolLocal), ent.layer, closed);
    } else {
      unsupported[ent.type] = (unsupported[ent.type] || 0) + 1;
    }
  }

  const warnings = [];
  for (const [k, count] of Object.entries(unsupported)) {
    warnings.push(`Skipped ${count} unsupported DXF ${k} entit${count === 1 ? 'y' : 'ies'} (explode blocks/text to paths in CAD if needed).`);
  }
  if (!polylines.length) {
    const err = new Error('No cuttable 2D geometry (LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC, ELLIPSE, SPLINE) found in DXF.');
    err.code = 'EMPTY_DXF';
    throw err;
  }
  return { format: 'dxf', polylines, detectedUnit, scaleToMm: scale, entityCounts, warnings };
}
