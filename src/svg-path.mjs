// Pure-JS SVG path 'd' cursor parser with adaptive cubic/quad/arc flattening and SVGO compact-flag support.

function flattenCubic(p0, p1, p2, p3, tol, out, depth = 0) {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;
  const d1 = Math.abs((p1.x - p3.x) * dy - (p1.y - p3.y) * dx) / len;
  const d2 = Math.abs((p2.x - p3.x) * dy - (p2.y - p3.y) * dx) / len;
  if ((d1 + d2 <= tol && depth > 0) || depth >= 10) { out.push(p3); return; }
  const mid = (a, b) => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
  const p01 = mid(p0, p1), p12 = mid(p1, p2), p23 = mid(p2, p3);
  const p012 = mid(p01, p12), p123 = mid(p12, p23), p0123 = mid(p012, p123);
  flattenCubic(p0, p01, p012, p0123, tol, out, depth + 1);
  flattenCubic(p0123, p123, p23, p3, tol, out, depth + 1);
}

function flattenQuad(p0, p1, p2, tol, out) {
  const c1 = { x: p0.x + (2 / 3) * (p1.x - p0.x), y: p0.y + (2 / 3) * (p1.y - p0.y) };
  const c2 = { x: p2.x + (2 / 3) * (p1.x - p2.x), y: p2.y + (2 / 3) * (p1.y - p2.y) };
  flattenCubic(p0, c1, c2, p2, tol, out, 0);
}

function flattenArc(p0, rx, ry, rotDeg, largeArc, sweep, p1, tol, out) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (rx < 1e-6 || ry < 1e-6 || Math.hypot(p0.x - p1.x, p0.y - p1.y) < 1e-6) { out.push(p1); return; }
  const phi = (rotDeg * Math.PI) / 180;
  const cPhi = Math.cos(phi), sPhi = Math.sin(phi);
  const dx2 = (p0.x - p1.x) * 0.5, dy2 = (p0.y - p1.y) * 0.5;
  const x1p = cPhi * dx2 + sPhi * dy2, y1p = -sPhi * dx2 + cPhi * dy2;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const sign = largeArc === sweep ? -1 : 1;
  const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p);
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p || 1e-9;
  const coef = sign * Math.sqrt(num / den);
  const cxp = coef * ((rx * y1p) / ry), cyp = coef * (-(ry * x1p) / rx);
  const cx = cPhi * cxp - sPhi * cyp + (p0.x + p1.x) * 0.5;
  const cy = sPhi * cxp + cPhi * cyp + (p0.y + p1.y) * 0.5;
  const ang = (ux, uy, vx, vy) => {
    let a = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1))));
    return ux * vy - uy * vx < 0 ? -a : a;
  };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= Math.PI * 2;
  if (sweep && dt < 0) dt += Math.PI * 2;
  const rMax = Math.max(rx, ry);
  const steps = Math.max(4, Math.min(128, Math.ceil(Math.abs(dt) / Math.max(0.05, Math.acos(Math.max(-1, 1 - tol / Math.max(rMax, tol * 2))) * 2))));
  for (let i = 1; i <= steps; i++) {
    const t = t1 + (dt * i) / steps;
    out.push({ x: cx + cPhi * rx * Math.cos(t) - sPhi * ry * Math.sin(t), y: cy + sPhi * rx * Math.cos(t) + cPhi * ry * Math.sin(t) });
  }
}

export function flattenSvgPathD(d, tol = 0.15, statsOut = null) {
  const str = String(d || '');
  const len = str.length;
  const polys = [];
  let cur = null, cmd = '', pos = 0;
  let x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, lqx = 0, lqy = 0;

  const skipSep = () => { while (pos < len && (str[pos] === ',' || /\s/.test(str[pos]))) pos++; };
  const isCmd = (ch) => /[a-zA-Z]/.test(ch);
  const hasArg = () => { skipSep(); return pos < len && !isCmd(str[pos]); };
  const readNum = () => {
    skipSep();
    const m = str.slice(pos).match(/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i);
    if (!m) return NaN;
    pos += m[0].length;
    const v = parseFloat(m[0]);
    return Number.isFinite(v) ? v : NaN;
  };
  const readFlag = () => {
    skipSep();
    if (pos < len && (str[pos] === '0' || str[pos] === '1')) return str[pos++] === '1' ? 1 : 0;
    return NaN;
  };
  const noteTrunc = () => { if (statsOut) statsOut.truncated = (statsOut.truncated || 0) + 1; };
  const flush = (closed = false) => {
    const clean = (cur || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    if (clean.length >= 2) polys.push({ points: clean, closedHint: closed });
    cur = null;
  };

  while (pos < len) {
    skipSep();
    if (pos >= len) break;
    const prevPos = pos;
    if (isCmd(str[pos])) cmd = str[pos++];
    else if (!cmd) { pos++; continue; }
    const rel = cmd === cmd.toLowerCase();
    const u = cmd.toUpperCase();

    if (u === 'M') {
      flush(false);
      const a = readNum(), b = readNum();
      if (!Number.isFinite(a) || !Number.isFinite(b)) { noteTrunc(); break; }
      x = sx = a + (rel ? x : 0); y = sy = b + (rel ? y : 0);
      cur = [{ x, y }]; cmd = rel ? 'l' : 'L';
      while (hasArg()) {
        const lx = readNum(), ly = readNum();
        if (!Number.isFinite(lx) || !Number.isFinite(ly)) { noteTrunc(); break; }
        x = lx + (rel ? x : 0); y = ly + (rel ? y : 0); cur.push({ x, y });
      }
    } else if (u === 'L') {
      while (hasArg()) {
        const lx = readNum(), ly = readNum();
        if (!Number.isFinite(lx) || !Number.isFinite(ly)) { noteTrunc(); break; }
        x = lx + (rel ? x : 0); y = ly + (rel ? y : 0);
        if (!cur) cur = [{ x, y }]; else cur.push({ x, y });
      }
    } else if (u === 'H') {
      while (hasArg()) {
        const lx = readNum(); if (!Number.isFinite(lx)) { noteTrunc(); break; }
        x = lx + (rel ? x : 0); if (cur) cur.push({ x, y });
      }
    } else if (u === 'V') {
      while (hasArg()) {
        const ly = readNum(); if (!Number.isFinite(ly)) { noteTrunc(); break; }
        y = ly + (rel ? y : 0); if (cur) cur.push({ x, y });
      }
    } else if (u === 'C') {
      while (hasArg()) {
        const vals = [readNum(), readNum(), readNum(), readNum(), readNum(), readNum()];
        if (!vals.every(Number.isFinite)) { noteTrunc(); break; }
        const [a1, b1, a2, b2, a3, b3] = vals;
        const x1 = a1 + (rel ? x : 0), y1 = b1 + (rel ? y : 0);
        const x2 = a2 + (rel ? x : 0), y2 = b2 + (rel ? y : 0);
        const x3 = a3 + (rel ? x : 0), y3 = b3 + (rel ? y : 0);
        if (!cur) cur = [{ x, y }];
        flattenCubic({ x, y }, { x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 }, tol, cur);
        lcx = x2; lcy = y2; x = x3; y = y3;
      }
    } else if (u === 'S') {
      while (hasArg()) {
        const vals = [readNum(), readNum(), readNum(), readNum()];
        if (!vals.every(Number.isFinite)) { noteTrunc(); break; }
        const x1 = 2 * x - lcx, y1 = 2 * y - lcy;
        const x2 = vals[0] + (rel ? x : 0), y2 = vals[1] + (rel ? y : 0);
        const x3 = vals[2] + (rel ? x : 0), y3 = vals[3] + (rel ? y : 0);
        if (!cur) cur = [{ x, y }];
        flattenCubic({ x, y }, { x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 }, tol, cur);
        lcx = x2; lcy = y2; x = x3; y = y3;
      }
    } else if (u === 'Q') {
      while (hasArg()) {
        const vals = [readNum(), readNum(), readNum(), readNum()];
        if (!vals.every(Number.isFinite)) { noteTrunc(); break; }
        const x1 = vals[0] + (rel ? x : 0), y1 = vals[1] + (rel ? y : 0);
        const x2 = vals[2] + (rel ? x : 0), y2 = vals[3] + (rel ? y : 0);
        if (!cur) cur = [{ x, y }];
        flattenQuad({ x, y }, { x: x1, y: y1 }, { x: x2, y: y2 }, tol, cur);
        lqx = x1; lqy = y1; x = x2; y = y2;
      }
    } else if (u === 'T') {
      while (hasArg()) {
        const a2 = readNum(), b2 = readNum();
        if (!Number.isFinite(a2) || !Number.isFinite(b2)) { noteTrunc(); break; }
        const x1 = 2 * x - lqx, y1 = 2 * y - lqy;
        const x2 = a2 + (rel ? x : 0), y2 = b2 + (rel ? y : 0);
        if (!cur) cur = [{ x, y }];
        flattenQuad({ x, y }, { x: x1, y: y1 }, { x: x2, y: y2 }, tol, cur);
        lqx = x1; lqy = y1; x = x2; y = y2;
      }
    } else if (u === 'A') {
      while (hasArg()) {
        const vals = [readNum(), readNum(), readNum(), readFlag(), readFlag(), readNum(), readNum()];
        if (!vals.every(Number.isFinite)) { noteTrunc(); break; }
        const nx = vals[5] + (rel ? x : 0), ny = vals[6] + (rel ? y : 0);
        if (!cur) cur = [{ x, y }];
        flattenArc({ x, y }, vals[0], vals[1], vals[2], Boolean(vals[3]), Boolean(vals[4]), { x: nx, y: ny }, tol, cur);
        x = nx; y = ny;
      }
    } else if (u === 'Z') {
      if (cur && Math.hypot(x - sx, y - sy) > 1e-4) cur.push({ x: sx, y: sy });
      x = sx; y = sy; flush(true);
    }
    if (u !== 'C' && u !== 'S') { lcx = x; lcy = y; }
    if (u !== 'Q' && u !== 'T') { lqx = x; lqy = y; }
    if (pos === prevPos) pos++;
  }
  flush(false);
  return polys;
}
