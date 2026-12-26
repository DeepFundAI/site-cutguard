// Deterministic Overkill engine: micro-sliver removal + exact/reversed & collinear partial-overlap merging.

const EPS = 1e-7;

export function segLength(s) {
  return Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
}

function canonicalDir(s) {
  let dx = s.x2 - s.x1;
  let dy = s.y2 - s.y1;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  // Normalize direction into [0, PI) so A->B and B->A share identical tangent & normal
  if (dy < -EPS || (Math.abs(dy) <= EPS && dx < 0)) {
    dx = -dx;
    dy = -dy;
  }
  const angle = Math.atan2(dy, dx);
  const nx = -dy;
  const ny = dx;
  const mx = (s.x1 + s.x2) * 0.5;
  const my = (s.y1 + s.y2) * 0.5;
  const rho = mx * nx + my * ny;
  return { ux: dx, uy: dy, nx, ny, angle, rho, len };
}

function angleDiff(a, b) {
  const d = Math.abs(a - b);
  return Math.min(d, Math.PI - d);
}

function perpDist(px, py, originX, originY, nx, ny) {
  return Math.abs((px - originX) * nx + (py - originY) * ny);
}

export function runOverkill(polylines, options = {}) {
  const minSegmentMm = Math.max(0, Number(options.minSegmentMm ?? 0.05));
  const overlapTolMm = Math.max(0.001, Number(options.overlapTolMm ?? 0.05));
  const angleTolRad = ((Number(options.angleTolDeg ?? 0.45) || 0.45) * Math.PI) / 180;

  const rawSegments = [];
  const microSlivers = [];
  let rawTotalLengthMm = 0;
  let removedMicroLengthMm = 0;

  for (const pl of polylines || []) {
    const pts = pl.points || [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      rawTotalLengthMm += len;
      if (len < minSegmentMm || len < 1e-6) {
        removedMicroLengthMm += len;
        microSlivers.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, lenMm: len });
        continue;
      }
      const seg = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, layer: pl.layer || '0' };
      seg._meta = canonicalDir(seg);
      rawSegments.push(seg);
    }
  }

  // Sort longest first so each collinear cluster adopts the most numerically stable line axis
  const sorted = rawSegments.slice().sort((a, b) => b._meta.len - a._meta.len);
  const angleBinSize = Math.max(angleTolRad * 2, 0.015);
  const numAngleBins = Math.max(1, Math.ceil(Math.PI / angleBinSize));
  const buckets = new Map();
  const groups = [];

  const getBucketKey = (aBin) => ((aBin % numAngleBins) + numAngleBins) % numAngleBins;

  for (const seg of sorted) {
    const m = seg._meta;
    const aBin = Math.floor(m.angle / angleBinSize);
    let matchedGroup = null;

    for (let da = -1; da <= 1 && !matchedGroup; da++) {
      const key = getBucketKey(aBin + da);
      const list = buckets.get(key);
      if (!list) continue;
      for (const g of list) {
        if (angleDiff(m.angle, g.angle) > angleTolRad) continue;
        // Check perpendicular distance of both endpoints to group's canonical axis
        const d1 = perpDist(seg.x1, seg.y1, g.ox, g.oy, g.nx, g.ny);
        const d2 = perpDist(seg.x2, seg.y2, g.ox, g.oy, g.nx, g.ny);
        if (d1 <= overlapTolMm && d2 <= overlapTolMm) {
          matchedGroup = g;
          break;
        }
      }
    }

    if (matchedGroup) {
      matchedGroup.segs.push(seg);
    } else {
      const g = {
        ox: seg.x1, oy: seg.y1,
        ux: m.ux, uy: m.uy,
        nx: m.nx, ny: m.ny,
        angle: m.angle,
        layer: seg.layer,
        segs: [seg]
      };
      groups.push(g);
      const key = getBucketKey(aBin);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(g);
    }
  }

  const cleanSegments = [];
  const overlapHighlights = [];
  let exactDuplicateCount = 0;
  let partialOverlapCount = 0;
  let collinearJoinedCount = 0;
  let savedOverlapLengthMm = 0;
  const touchTol = Math.min(overlapTolMm * 0.5, 0.02);

  for (const g of groups) {
    const intervals = g.segs.map((s) => {
      const p1 = (s.x1 - g.ox) * g.ux + (s.y1 - g.oy) * g.uy;
      const p2 = (s.x2 - g.ox) * g.ux + (s.y2 - g.oy) * g.uy;
      return { t0: Math.min(p1, p2), t1: Math.max(p1, p2), layer: s.layer };
    });
    intervals.sort((a, b) => a.t0 - b.t0 || b.t1 - a.t1);

    let cur = { ...intervals[0] };
    for (let i = 1; i < intervals.length; i++) {
      const next = intervals[i];
      if (next.t0 <= cur.t1 + touchTol) {
        const overlapEnd = Math.min(cur.t1, next.t1);
        const overlapLen = overlapEnd - next.t0;
        if (overlapLen > 1e-4) {
          savedOverlapLengthMm += overlapLen;
          const isExact = Math.abs(next.t0 - cur.t0) <= overlapTolMm && Math.abs(next.t1 - cur.t1) <= overlapTolMm;
          if (isExact) exactDuplicateCount++;
          else partialOverlapCount++;
          overlapHighlights.push({
            x1: g.ox + next.t0 * g.ux,
            y1: g.oy + next.t0 * g.uy,
            x2: g.ox + overlapEnd * g.ux,
            y2: g.oy + overlapEnd * g.uy,
            overlapMm: overlapLen,
            kind: isExact ? 'exact_duplicate' : 'partial_overlap'
          });
        } else {
          collinearJoinedCount++;
        }
        if (next.t1 > cur.t1) cur.t1 = next.t1;
      } else {
        cleanSegments.push({
          x1: g.ox + cur.t0 * g.ux, y1: g.oy + cur.t0 * g.uy,
          x2: g.ox + cur.t1 * g.ux, y2: g.oy + cur.t1 * g.uy,
          layer: cur.layer
        });
        cur = { ...next };
      }
    }
    cleanSegments.push({
      x1: g.ox + cur.t0 * g.ux, y1: g.oy + cur.t0 * g.uy,
      x2: g.ox + cur.t1 * g.ux, y2: g.oy + cur.t1 * g.uy,
      layer: cur.layer
    });
  }

  return {
    cleanSegments,
    microSlivers,
    overlapHighlights,
    stats: {
      rawSegmentCount: rawSegments.length + microSlivers.length,
      cleanSegmentCount: cleanSegments.length,
      removedMicroCount: microSlivers.length,
      removedMicroLengthMm,
      exactDuplicateCount,
      partialOverlapCount,
      duplicateOverlapRemovedCount: exactDuplicateCount + partialOverlapCount,
      collinearJoinedCount,
      rawTotalLengthMm,
      savedOverlapLengthMm
    }
  };
}
