// Pure-JS DXF curve discretizers: bulge arcs, circles, arcs, ellipses, and B-splines.

export function discretizeBulge(p1, p2, bulge, tolMm = 0.15) {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-6) return [p2];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-7) return [p2];

  const theta = 4 * Math.atan(bulge);
  const sinHalf = Math.sin(Math.abs(theta) / 2);
  if (sinHalf < 1e-7) return [p2];
  const radius = chord / (2 * sinHalf);
  const sagitta = Math.abs(bulge) * (chord / 2);
  const distCenter = radius - sagitta;
  const midX = (p1.x + p2.x) * 0.5;
  const midY = (p1.y + p2.y) * 0.5;
  const ux = -dy / chord;
  const uy = dx / chord;
  const sign = bulge >= 0 ? 1 : -1;
  // distCenter = radius - sagitta is already negative when |bulge| > 1
  const cx = midX + ux * distCenter * sign;
  const cy = midY + uy * distCenter * sign;

  const startAng = Math.atan2(p1.y - cy, p1.x - cx);
  const maxStep = Math.max(0.04, 2 * Math.acos(Math.max(-1, 1 - Math.min(tolMm, radius * 0.5) / Math.max(radius, 1e-4))));
  const steps = Math.max(4, Math.min(180, Math.ceil(Math.abs(theta) / maxStep)));
  const out = [];
  for (let i = 1; i < steps; i++) {
    const a = startAng + (theta * i) / steps;
    out.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  out.push(p2);
  return out;
}

export function discretizeCircle(cx, cy, r, tolMm = 0.15) {
  if (!Number.isFinite(r) || r <= 1e-6) return [];
  const stepAng = Math.max(0.04, 2 * Math.acos(Math.max(-1, 1 - Math.min(tolMm, r * 0.5) / Math.max(r, 1e-4))));
  const steps = Math.max(24, Math.min(180, Math.ceil((Math.PI * 2) / stepAng)));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

export function discretizeArc(cx, cy, r, startDeg, endDeg, tolMm = 0.15) {
  if (!Number.isFinite(r) || r <= 1e-6) return [];
  const sRad = (startDeg * Math.PI) / 180;
  let eRad = (endDeg * Math.PI) / 180;
  while (eRad <= sRad + 1e-7) eRad += Math.PI * 2;
  const sweep = eRad - sRad;
  const stepAng = Math.max(0.04, 2 * Math.acos(Math.max(-1, 1 - Math.min(tolMm, r * 0.5) / Math.max(r, 1e-4))));
  const steps = Math.max(4, Math.min(180, Math.ceil(sweep / stepAng)));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = sRad + (sweep * i) / steps;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

export function discretizeEllipse(cx, cy, mx, my, ratio, startParam = 0, endParam = Math.PI * 2, tolMm = 0.15) {
  const rx = Math.hypot(mx, my);
  if (!Number.isFinite(rx) || rx <= 1e-6) return [];
  const ry = rx * Math.max(1e-4, Math.abs(ratio || 1));
  const rot = Math.atan2(my, mx);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  let eP = endParam;
  while (eP <= startParam + 1e-7) eP += Math.PI * 2;
  const sweep = eP - startParam;
  const rMax = Math.max(rx, ry);
  const stepAng = Math.max(0.04, 2 * Math.acos(Math.max(-1, 1 - Math.min(tolMm, rMax * 0.5) / Math.max(rMax, 1e-4))));
  const steps = Math.max(12, Math.min(180, Math.ceil(sweep / stepAng)));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = startParam + (sweep * i) / steps;
    const lx = rx * Math.cos(t);
    const ly = ry * Math.sin(t);
    pts.push({ x: cx + lx * cosR - ly * sinR, y: cy + lx * sinR + ly * cosR });
  }
  return pts;
}

function bSplineBasis(i, p, t, knots) {
  if (p === 0) {
    const k0 = knots[i];
    const k1 = knots[i + 1];
    if (t >= k0 && t < k1) return 1;
    if (t === knots[knots.length - 1] && t >= k0 && t <= k1 && k1 > k0) return 1;
    return 0;
  }
  const d1 = knots[i + p] - knots[i];
  const d2 = knots[i + p + 1] - knots[i + 1];
  const a = d1 > 1e-12 ? ((t - knots[i]) / d1) * bSplineBasis(i, p - 1, t, knots) : 0;
  const b = d2 > 1e-12 ? ((knots[i + p + 1] - t) / d2) * bSplineBasis(i + 1, p - 1, t, knots) : 0;
  return a + b;
}

function buildUniformClampedKnots(nCtrl, degree) {
  const m = nCtrl + degree + 1;
  const knots = [];
  const interior = Math.max(1, nCtrl - degree);
  for (let i = 0; i < m; i++) {
    if (i <= degree) knots.push(0);
    else if (i >= nCtrl) knots.push(1);
    else knots.push((i - degree) / interior);
  }
  return knots;
}

export function discretizeSpline(controlPts, knotsIn, degreeIn, closed = false, tolMm = 0.15) {
  if (!controlPts || controlPts.length < 2) return [];
  const pts = closed ? [...controlPts, controlPts[0]] : controlPts.slice();
  const n = pts.length;
  const p = Math.max(1, Math.min(degreeIn || 3, n - 1));
  const knots = knotsIn && knotsIn.length === n + p + 1 ? knotsIn : buildUniformClampedKnots(n, p);
  const tMin = knots[p];
  const tMax = knots[n];
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax <= tMin) return pts;

  let approxLen = 0;
  for (let i = 1; i < n; i++) approxLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const samples = Math.max(12, Math.min(240, Math.ceil(approxLen / Math.max(0.25, tolMm * 3))));
  const out = [];
  for (let s = 0; s <= samples; s++) {
    const t = s === samples ? tMax : tMin + ((tMax - tMin) * s) / samples;
    let x = 0;
    let y = 0;
    let wSum = 0;
    for (let i = 0; i < n; i++) {
      const b = bSplineBasis(i, p, t, knots);
      if (b > 0) {
        x += pts[i].x * b;
        y += pts[i].y * b;
        wSum += b;
      }
    }
    if (wSum > 1e-9) out.push({ x: x / wSum, y: y / wSum });
  }
  return out.length >= 2 ? out : pts;
}
