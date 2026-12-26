// Industrial dark-mode CAD Canvas viewport with pan/zoom and 4 inspection modes (xray/before/after/order).

export function createCadViewport(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { zoom: 1, panX: 0, panY: 0, mode: 'xray', result: null, drag: null };

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, Math.round(rect.width));
    const h = Math.max(240, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  function fitToPart() {
    if (!view.result) return;
    const { w, h } = resizeCanvas();
    const b = view.result.after.bounds.widthMm > 0 ? view.result.after.bounds : view.result.before.bounds;
    const pad = 42;
    const pw = Math.max(1, b.widthMm);
    const ph = Math.max(1, b.heightMm);
    const scale = Math.min((w - pad * 2) / pw, (h - pad * 2) / ph);
    view.zoom = Math.max(0.2, Math.min(40, scale));
    view.panX = (w - pw * view.zoom) * 0.5 - b.minX * view.zoom;
    view.panY = (h + ph * view.zoom) * 0.5 + b.minY * view.zoom;
    render();
  }

  const toSx = (x) => x * view.zoom + view.panX;
  const toSy = (y) => view.panY - y * view.zoom;

  function drawGrid(w, h) {
    ctx.fillStyle = '#0b111a';
    ctx.fillRect(0, 0, w, h);
    let stepMm = 10;
    if (view.zoom < 1.2) stepMm = 50;
    else if (view.zoom < 3) stepMm = 20;
    else if (view.zoom > 10) stepMm = 5;

    const minX = Math.floor((0 - view.panX) / view.zoom / stepMm) * stepMm;
    const maxX = Math.ceil((w - view.panX) / view.zoom / stepMm) * stepMm;
    const minY = Math.floor((view.panY - h) / view.zoom / stepMm) * stepMm;
    const maxY = Math.ceil((view.panY - 0) / view.zoom / stepMm) * stepMm;

    ctx.lineWidth = 1;
    for (let x = minX; x <= maxX; x += stepMm) {
      const sx = toSx(x);
      ctx.strokeStyle = x % (stepMm * 5) === 0 ? 'rgba(148,163,184,0.18)' : 'rgba(148,163,184,0.07)';
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke();
    }
    for (let y = minY; y <= maxY; y += stepMm) {
      const sy = toSy(y);
      ctx.strokeStyle = y % (stepMm * 5) === 0 ? 'rgba(148,163,184,0.18)' : 'rgba(148,163,184,0.07)';
      ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(w, sy); ctx.stroke();
    }

    // Origin axes
    const ox = toSx(0), oy = toSy(0);
    ctx.strokeStyle = 'rgba(56,189,248,0.28)';
    ctx.beginPath(); ctx.moveTo(ox, 0); ctx.lineTo(ox, h); ctx.moveTo(0, oy); ctx.lineTo(w, oy); ctx.stroke();
  }

  function strokePolyline(pts, color, width, dash = []) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(toSx(pts[0].x), toSy(pts[0].y));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(toSx(pts[i].x), toSy(pts[i].y));
    ctx.stroke();
    ctx.restore();
  }

  function drawCircleMarker(x, y, r, stroke, fill = null) {
    const sx = toSx(x), sy = toSy(y);
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.restore();
  }

  function render() {
    const { w, h } = resizeCanvas();
    drawGrid(w, h);
    const res = view.result;
    if (!res) return;

    if (view.mode === 'before') {
      for (const pl of res.rawPolylines) {
        strokePolyline(pl.points, '#94a3b8', 1.6);
        drawCircleMarker(pl.points[0].x, pl.points[0].y, 3.2, null, '#f97316');
      }
    } else if (view.mode === 'xray') {
      for (const p of res.paths) {
        const col = p.layer === 'CUT_OPEN' ? '#f59e0b' : '#475569';
        strokePolyline(p.points, col, 1.5);
      }
      for (const ov of res.defects.overlapHighlights) {
        strokePolyline([{ x: ov.x1, y: ov.y1 }, { x: ov.x2, y: ov.y2 }], '#ef4444', 4.5);
      }
      for (const g of res.defects.closedGaps) {
        const mx = (g.x1 + g.x2) * 0.5, my = (g.y1 + g.y2) * 0.5;
        drawCircleMarker(mx, my, 7, '#10b981', 'rgba(16,185,129,0.25)');
      }
      for (const op of res.defects.remainingOpenEndpoints) {
        drawCircleMarker(op.start.x, op.start.y, 5.5, '#f59e0b', 'rgba(245,158,11,0.35)');
        drawCircleMarker(op.end.x, op.end.y, 5.5, '#f59e0b', 'rgba(245,158,11,0.35)');
      }
      for (const s of res.defects.microSlivers) {
        drawCircleMarker(s.x1, s.y1, 4.5, '#e879f9', 'rgba(232,121,249,0.35)');
      }
    } else if (view.mode === 'after') {
      for (const p of res.paths) {
        const col = p.layer === 'CUT_INNER' ? '#38bdf8' : (p.layer === 'CUT_OPEN' ? '#fb7185' : '#e2e8f0');
        strokePolyline(p.points, col, 2.0);
        drawCircleMarker(p.points[0].x, p.points[0].y, 3.2, null, '#10b981');
      }
    } else if (view.mode === 'order') {
      for (const p of res.paths) {
        if (p.rapidFrom && p.rapidMm > 0.5) {
          strokePolyline([p.rapidFrom, p.points[0]], 'rgba(250,204,21,0.72)', 1.25, [5, 4]);
        }
        const col = p.layer === 'CUT_INNER' ? '#38bdf8' : (p.layer === 'CUT_OPEN' ? '#fb7185' : '#10b981');
        strokePolyline(p.points, col, 2.0);
        const sx = toSx(p.points[0].x), sy = toSy(p.points[0].y);
        ctx.save();
        ctx.fillStyle = '#0f172a'; ctx.strokeStyle = col; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(sx, sy, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 10px ui-monospace, Consolas, monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(p.cutOrder), sx, sy + 0.5);
        ctx.restore();
      }
    }

    // Scale bar bottom-left
    const barMm = view.zoom > 5 ? 10 : (view.zoom > 1.8 ? 25 : 50);
    const barPx = barMm * view.zoom;
    ctx.save();
    ctx.fillStyle = 'rgba(15,23,42,0.84)';
    ctx.fillRect(10, h - 32, Math.max(82, barPx + 22), 22);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(18, h - 16); ctx.lineTo(18 + barPx, h - 16); ctx.stroke();
    ctx.fillStyle = '#e2e8f0'; ctx.font = '11px ui-monospace, Consolas, monospace';
    ctx.fillText(`${barMm} mm`, 18, h - 20);
    ctx.restore();
  }

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZoom = Math.max(0.2, Math.min(40, view.zoom * factor));
    const ratio = nextZoom / view.zoom;
    view.panX = mx - (mx - view.panX) * ratio;
    view.panY = my - (my - view.panY) * ratio;
    view.zoom = nextZoom;
    render();
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    view.drag = { x: e.clientX, y: e.clientY, panX: view.panX, panY: view.panY };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!view.drag) return;
    view.panX = view.drag.panX + (e.clientX - view.drag.x);
    view.panY = view.drag.panY + (e.clientY - view.drag.y);
    render();
  });
  const endDrag = () => { view.drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', render);

  return {
    setResult(result, shouldFit = false) { view.result = result; if (shouldFit) fitToPart(); else render(); },
    setMode(mode) { view.mode = mode; render(); },
    zoomBy(factor) {
      const { w, h } = resizeCanvas();
      const nextZoom = Math.max(0.2, Math.min(40, view.zoom * factor));
      const ratio = nextZoom / view.zoom;
      view.panX = w * 0.5 - (w * 0.5 - view.panX) * ratio;
      view.panY = h * 0.5 - (h * 0.5 - view.panY) * ratio;
      view.zoom = nextZoom;
      render();
    },
    fit: fitToPart,
    render
  };
}
