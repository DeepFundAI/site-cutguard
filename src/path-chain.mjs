// Contour chaining, micro-gap snapping/closing, inner-before-outer classification, and rapid travel optimization.

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function triangleArea(a, b, c) {
  return Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) * 0.5;
}

function polylineLength(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  return total;
}

function polyBounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildInitialChains(segments, joinTol = 0.015) {
  const used = new Uint8Array(segments.length);
  const chains = [];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts = [{ x: segments[i].x1, y: segments[i].y1 }, { x: segments[i].x2, y: segments[i].y2 }];

    let extended = true;
    while (extended) {
      extended = false;
      const head = pts[0];
      const tail = pts[pts.length - 1];
      let bestIdx = -1, bestDist = joinTol, bestEnd = 'tail', bestRev = false;
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        const s = segments[j];
        const dTailStart = dist(tail, { x: s.x1, y: s.y1 });
        if (dTailStart < bestDist || (bestIdx === -1 && dTailStart <= bestDist)) {
          bestDist = dTailStart; bestIdx = j; bestEnd = 'tail'; bestRev = false;
        }
        const dTailEnd = dist(tail, { x: s.x2, y: s.y2 });
        if (dTailEnd < bestDist || (bestIdx === -1 && dTailEnd <= bestDist)) {
          bestDist = dTailEnd; bestIdx = j; bestEnd = 'tail'; bestRev = true;
        }
        const dHeadEnd = dist(head, { x: s.x2, y: s.y2 });
        if (dHeadEnd < bestDist || (bestIdx === -1 && dHeadEnd <= bestDist)) {
          bestDist = dHeadEnd; bestIdx = j; bestEnd = 'head'; bestRev = false;
        }
        const dHeadStart = dist(head, { x: s.x1, y: s.y1 });
        if (dHeadStart < bestDist || (bestIdx === -1 && dHeadStart <= bestDist)) {
          bestDist = dHeadStart; bestIdx = j; bestEnd = 'head'; bestRev = true;
        }
      }
      if (bestIdx !== -1) {
        used[bestIdx] = 1;
        const s = segments[bestIdx];
        if (bestEnd === 'tail') pts.push(bestRev ? { x: s.x1, y: s.y1 } : { x: s.x2, y: s.y2 });
        else pts.unshift(bestRev ? { x: s.x2, y: s.y2 } : { x: s.x1, y: s.y1 });
        extended = true;
      }
    }

    const closeD = dist(pts[0], pts[pts.length - 1]);
    const isClosed = pts.length >= 4 && closeD <= joinTol;
    if (isClosed) pts[pts.length - 1] = { x: pts[0].x, y: pts[0].y };
    chains.push({ points: pts, closed: isClosed });
  }
  return chains;
}

export function chainAndClosePaths(segments, options = {}) {
  const gapTol = Math.max(0, Number(options.gapToleranceMm ?? 0.5));
  const overlapTol = Math.max(0.001, Number(options.overlapTolMm ?? 0.05));
  const minSegMm = Math.max(0, Number(options.minSegmentMm ?? 0.05));
  const snapDist = Math.max(0.04, minSegMm * 1.25);
  // Weld tiny numerical offsets (<= overlapTol) silently before counting true CAD micro-gaps
  const joinTol = Math.min(gapTol > 0 ? gapTol : overlapTol * 1.2, Math.max(0.015, overlapTol * 1.2));
  const chains = buildInitialChains(segments, joinTol);
  const closedGaps = [];

  // Iteratively snap/close the closest open endpoint pair within gapToleranceMm
  let progress = true;
  while (progress && gapTol > 0) {
    progress = false;
    let best = null;

    for (let i = 0; i < chains.length; i++) {
      if (chains[i].closed) continue;
      const pi = chains[i].points;
      const lenI = polylineLength(pi);
      // Option A: self-close open loop only when >= 4 vertices, or 3 non-collinear vertices wider than snapDist
      if (pi.length >= 3 && lenI > Math.max(gapTol * 2.2, 0.5)) {
        const dSelf = dist(pi[0], pi[pi.length - 1]);
        const canSelfClose =
          pi.length >= 4 || (pi.length === 3 && dSelf > snapDist && triangleArea(pi[0], pi[1], pi[2]) > 1e-4);
        if (canSelfClose && dSelf <= gapTol && (!best || dSelf < best.dist)) {
          best = { kind: 'self', i, dist: dSelf, a: pi[pi.length - 1], b: pi[0] };
        }
      }
      // Option B: join two open chains at closest ends
      for (let j = i + 1; j < chains.length; j++) {
        if (chains[j].closed) continue;
        const pj = chains[j].points;
        const pairs = [
          ['tail-head', pi[pi.length - 1], pj[0]],
          ['tail-tail', pi[pi.length - 1], pj[pj.length - 1]],
          ['head-head', pi[0], pj[0]],
          ['head-tail', pi[0], pj[pj.length - 1]]
        ];
        for (const [mode, pa, pb] of pairs) {
          const d = dist(pa, pb);
          if (d <= gapTol && (!best || d < best.dist)) {
            best = { kind: 'join', i, j, mode, dist: d, a: pa, b: pb };
          }
        }
      }
    }

    if (!best) break;
    progress = true;
    closedGaps.push({
      x1: best.a.x, y1: best.a.y, x2: best.b.x, y2: best.b.y,
      gapMm: best.dist, kind: best.kind === 'self' ? 'loop_closed' : 'chains_joined'
    });

    if (best.kind === 'self') {
      const pi = chains[best.i].points;
      if (pi.length >= 4 && best.dist <= snapDist) pi[pi.length - 1] = { x: pi[0].x, y: pi[0].y };
      else pi.push({ x: pi[0].x, y: pi[0].y });
      chains[best.i].closed = true;
    } else {
      const aPts = chains[best.i].points.slice();
      const bPts = chains[best.j].points.slice();
      const snap = best.dist <= snapDist;
      let merged;
      if (best.mode === 'tail-head') merged = snap ? [...aPts, ...bPts.slice(1)] : [...aPts, ...bPts];
      else if (best.mode === 'tail-tail') merged = snap ? [...aPts, ...bPts.reverse().slice(1)] : [...aPts, ...bPts.reverse()];
      else if (best.mode === 'head-head') merged = snap ? [...aPts.reverse(), ...bPts.slice(1)] : [...aPts.reverse(), ...bPts];
      else merged = snap ? [...bPts, ...aPts.slice(1)] : [...bPts, ...aPts];
      const selfD = dist(merged[0], merged[merged.length - 1]);
      const nowClosed = merged.length >= 4 && selfD <= joinTol;
      if (nowClosed) merged[merged.length - 1] = { x: merged[0].x, y: merged[0].y };
      chains[best.i] = { points: merged, closed: nowClosed };
      chains.splice(best.j, 1);
    }
  }

  // Classify closed contours into CUT_INNER vs CUT_OUTER via nesting depth
  const enriched = chains.map((c, idx) => ({
    id: idx + 1,
    points: c.points,
    closed: c.closed,
    bounds: polyBounds(c.points),
    lengthMm: polylineLength(c.points),
    nestingDepth: 0,
    layer: c.closed ? 'CUT_OUTER' : 'CUT_OPEN'
  }));

  const closedList = enriched.filter((c) => c.closed);
  for (const c of closedList) {
    const probe = c.points[0];
    let depth = 0;
    for (const other of closedList) {
      if (other === c) continue;
      const b = other.bounds;
      if (probe.x < b.minX - 1e-4 || probe.x > b.maxX + 1e-4 || probe.y < b.minY - 1e-4 || probe.y > b.maxY + 1e-4) continue;
      if (c.bounds.width * c.bounds.height >= b.width * b.height) continue;
      if (pointInPolygon(probe, other.points)) depth++;
    }
    c.nestingDepth = depth;
    c.layer = depth % 2 === 1 ? 'CUT_INNER' : 'CUT_OUTER';
  }

  // Nearest-neighbor cut ordering: CUT_INNER (deepest first) -> CUT_OPEN -> CUT_OUTER
  const orderGroup = (items, cursor) => {
    const rem = items.slice();
    const out = [];
    while (rem.length) {
      let bestIdx = 0, bestD = Infinity, bestRev = false;
      for (let i = 0; i < rem.length; i++) {
        const pts = rem[i].points;
        const dStart = dist(cursor, pts[0]);
        if (dStart < bestD) { bestD = dStart; bestIdx = i; bestRev = false; }
        if (!rem[i].closed) {
          const dEnd = dist(cursor, pts[pts.length - 1]);
          if (dEnd < bestD) { bestD = dEnd; bestIdx = i; bestRev = true; }
        }
      }
      const picked = rem.splice(bestIdx, 1)[0];
      if (bestRev) picked.points = picked.points.slice().reverse();
      picked.rapidFrom = { ...cursor };
      picked.rapidMm = bestD;
      cursor = picked.points[picked.points.length - 1];
      out.push(picked);
    }
    return { ordered: out, cursor };
  };

  // Strict nesting-depth bucketed cut order: maxDepth -> ... -> 1 -> CUT_OPEN -> depth 0 (outermost)
  let cursor = { x: 0, y: 0 };
  const ordered = [];
  const depthBuckets = new Map();
  for (const c of enriched) {
    if (!c.closed) continue;
    const d = c.nestingDepth || 0;
    if (!depthBuckets.has(d)) depthBuckets.set(d, []);
    depthBuckets.get(d).push(c);
  }
  const positiveDepths = [...depthBuckets.keys()].filter((d) => d >= 1).sort((a, b) => b - a);
  for (const d of positiveDepths) {
    const g = orderGroup(depthBuckets.get(d), cursor);
    ordered.push(...g.ordered);
    cursor = g.cursor;
  }
  const open = enriched.filter((c) => !c.closed);
  if (open.length) {
    const gOpen = orderGroup(open, cursor);
    ordered.push(...gOpen.ordered);
    cursor = gOpen.cursor;
  }
  const outerZero = depthBuckets.get(0) || [];
  if (outerZero.length) {
    const gOuter = orderGroup(outerZero, cursor);
    ordered.push(...gOuter.ordered);
    cursor = gOuter.cursor;
  }
  const orderedPaths = ordered.map((p, idx) => ({ ...p, cutOrder: idx + 1 }));

  const remainingOpenEndpoints = orderedPaths
    .filter((p) => !p.closed)
    .map((p) => ({
      pathOrder: p.cutOrder,
      start: p.points[0],
      end: p.points[p.points.length - 1],
      endpointGapMm: dist(p.points[0], p.points[p.points.length - 1])
    }));

  return {
    paths: orderedPaths,
    closedGaps,
    remainingOpenEndpoints,
    closedContourCount: orderedPaths.filter((p) => p.closed).length,
    openContourCount: remainingOpenEndpoints.length,
    totalRapidMm: orderedPaths.reduce((s, p) => s + p.rapidMm, 0),
    totalCutMm: orderedPaths.reduce((s, p) => s + p.lengthMm, 0)
  };
}
