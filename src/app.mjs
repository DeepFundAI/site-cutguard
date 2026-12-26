// Main CutGuard DXF workbench controller — zero external calls, zero stale export caches.
import { analyzeCutGuard, MACHINE_PRESETS } from './cutguard-engine.mjs';
import { exportCleanR12Dxf, exportCleanSvg, exportReportCsv, exportReportJson, sanitizeBaseName } from './exporters.mjs';
import { BUILTIN_SAMPLES } from './samples.mjs';
import { createCadViewport } from './canvas-view.mjs';
import { renderAnalysis, renderPricingModal } from './ui-render.mjs';

const state = {
  fileName: BUILTIN_SAMPLES[0].fileName,
  sourceText: BUILTIN_SAMPLES[0].content,
  activeSampleId: BUILTIN_SAMPLES[0].id,
  mode: 'xray',
  result: null
};

const els = {
  canvas: document.getElementById('cadCanvas'),
  fileInput: document.getElementById('fileInput'),
  dropZone: document.getElementById('dropZone'),
  errorBanner: document.getElementById('errorBanner'),
  sampleRow: document.getElementById('sampleRow'),
  viewTabs: document.querySelectorAll('[data-view-mode]'),
  presetSelect: document.getElementById('presetSelect'),
  unitSelect: document.getElementById('unitSelect'),
  overlapTol: document.getElementById('overlapTolMm'),
  gapTol: document.getElementById('gapToleranceMm'),
  minSeg: document.getElementById('minSegmentMm'),
  curveTol: document.getElementById('curveTolMm'),
  cutSpeed: document.getElementById('cutSpeedMmS'),
  rapidSpeed: document.getElementById('rapidSpeedMmS'),
  pierceSec: document.getElementById('pierceSec'),
  hourlyRate: document.getElementById('hourlyRateUsd'),
  setupFee: document.getElementById('setupFeeUsd'),
  quantity: document.getElementById('quantityInput'),
  dlDxf: document.getElementById('downloadDxfBtn'),
  dlSvg: document.getElementById('downloadSvgBtn'),
  dlCsv: document.getElementById('downloadCsvBtn'),
  dlJson: document.getElementById('downloadJsonBtn'),
  zoomIn: document.getElementById('zoomInBtn'),
  zoomOut: document.getElementById('zoomOutBtn'),
  zoomFit: document.getElementById('zoomFitBtn'),
  openPricing: document.getElementById('openPricingBtn'),
  pricingDialog: document.getElementById('pricingDialog'),
  closePricing: document.getElementById('closePricingBtn')
};

const viewport = createCadViewport(els.canvas);

function showError(msg) {
  els.errorBanner.textContent = msg;
  els.errorBanner.hidden = !msg;
}

function setExportsEnabled(enabled) {
  for (const btn of [els.dlDxf, els.dlSvg, els.dlCsv, els.dlJson]) {
    if (btn) btn.disabled = !enabled;
  }
}

function applyPresetInputs(presetId) {
  const preset = MACHINE_PRESETS.find((p) => p.id === presetId) || MACHINE_PRESETS[0];
  els.presetSelect.value = preset.id;
  els.cutSpeed.value = String(preset.cutSpeedMmS);
  els.rapidSpeed.value = String(preset.rapidSpeedMmS);
  els.pierceSec.value = String(preset.pierceSec);
  els.hourlyRate.value = String(preset.hourlyRateUsd);
  els.setupFee.value = String(preset.setupFeeUsd);
}

function collectOptions() {
  return {
    unitOverride: els.unitSelect.value,
    overlapTolMm: els.overlapTol.value,
    gapToleranceMm: els.gapTol.value,
    minSegmentMm: els.minSeg.value,
    curveTolMm: els.curveTol.value,
    presetId: els.presetSelect.value,
    cutSpeedMmS: els.cutSpeed.value,
    rapidSpeedMmS: els.rapidSpeed.value,
    pierceSec: els.pierceSec.value,
    hourlyRateUsd: els.hourlyRate.value,
    setupFeeUsd: els.setupFee.value,
    quantity: els.quantity.value
  };
}

function recompute(shouldFit = false) {
  try {
    const res = analyzeCutGuard(state.sourceText, state.fileName, collectOptions());
    state.result = res;
    showError('');
    setExportsEnabled(true);
    renderAnalysis(res);
    viewport.setResult(res, shouldFit);
  } catch (err) {
    state.result = null;
    setExportsEnabled(false);
    showError(err && err.message ? err.message : 'Unable to parse or analyze geometry.');
  }
}

function loadSample(sampleId) {
  const sample = BUILTIN_SAMPLES.find((s) => s.id === sampleId) || BUILTIN_SAMPLES[0];
  state.activeSampleId = sample.id;
  state.fileName = sample.fileName;
  state.sourceText = sample.content;
  els.unitSelect.value = 'auto';
  applyPresetInputs(sample.presetId);
  for (const btn of els.sampleRow.querySelectorAll('[data-sample-id]')) {
    btn.classList.toggle('is-active', btn.dataset.sampleId === sample.id);
  }
  recompute(true);
}

function triggerDownload(content, mime, fileName) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function handleFile(file) {
  if (!file) return;
  if (file.size > 15 * 1024 * 1024) { showError('File exceeds 15 MB browser safety limit.'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    state.activeSampleId = '';
    state.fileName = file.name || 'uploaded.dxf';
    state.sourceText = String(reader.result || '');
    for (const btn of els.sampleRow.querySelectorAll('[data-sample-id]')) btn.classList.remove('is-active');
    recompute(true);
  };
  reader.onerror = () => showError('Could not read local file.');
  reader.readAsText(file);
}

function init() {
  for (const p of MACHINE_PRESETS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    els.presetSelect.appendChild(opt);
  }
  for (const s of BUILTIN_SAMPLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sample-btn';
    btn.dataset.sampleId = s.id;
    btn.textContent = s.label;
    btn.addEventListener('click', () => loadSample(s.id));
    els.sampleRow.appendChild(btn);
  }

  for (const tab of els.viewTabs) {
    tab.addEventListener('click', () => {
      state.mode = tab.dataset.viewMode;
      for (const t of els.viewTabs) t.classList.toggle('is-active', t === tab);
      viewport.setMode(state.mode);
    });
  }

  els.presetSelect.addEventListener('change', () => { applyPresetInputs(els.presetSelect.value); recompute(false); });
  for (const inp of [els.unitSelect, els.overlapTol, els.gapTol, els.minSeg, els.curveTol, els.cutSpeed, els.rapidSpeed, els.pierceSec, els.hourlyRate, els.setupFee, els.quantity]) {
    inp.addEventListener('input', () => recompute(false));
    inp.addEventListener('change', () => recompute(false));
  }

  els.fileInput.addEventListener('change', (e) => handleFile(e.target.files && e.target.files[0]));
  els.dropZone.addEventListener('dragover', (e) => { e.preventDefault(); els.dropZone.classList.add('is-dragover'); });
  els.dropZone.addEventListener('dragleave', () => els.dropZone.classList.remove('is-dragover'));
  els.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('is-dragover');
    handleFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
  });

  // Always compute exports live from current state.result (zero stale cache)
  els.dlDxf.addEventListener('click', () => {
    recompute(false);
    if (!state.result) return;
    triggerDownload(exportCleanR12Dxf(state.result), 'application/dxf', `${sanitizeBaseName(state.result.fileName)}-clean-r12.dxf`);
  });
  els.dlSvg.addEventListener('click', () => {
    recompute(false);
    if (!state.result) return;
    triggerDownload(exportCleanSvg(state.result), 'image/svg+xml;charset=utf-8', `${sanitizeBaseName(state.result.fileName)}-lightburn.svg`);
  });
  els.dlCsv.addEventListener('click', () => {
    recompute(false);
    if (!state.result) return;
    triggerDownload(exportReportCsv(state.result), 'text/csv;charset=utf-8', `${sanitizeBaseName(state.result.fileName)}-quote.csv`);
  });
  els.dlJson.addEventListener('click', () => {
    recompute(false);
    if (!state.result) return;
    triggerDownload(exportReportJson(state.result), 'application/json;charset=utf-8', `${sanitizeBaseName(state.result.fileName)}-preflight.json`);
  });

  els.zoomIn.addEventListener('click', () => viewport.zoomBy(1.25));
  els.zoomOut.addEventListener('click', () => viewport.zoomBy(0.8));
  els.zoomFit.addEventListener('click', () => viewport.fit());

  renderPricingModal(window.CUTGUARD_CHECKOUT_CONFIG);
  els.openPricing.addEventListener('click', () => {
    if (typeof els.pricingDialog.showModal === 'function') els.pricingDialog.showModal();
    else els.pricingDialog.setAttribute('open', 'open');
  });
  els.closePricing.addEventListener('click', () => {
    if (typeof els.pricingDialog.close === 'function') els.pricingDialog.close();
    else els.pricingDialog.removeAttribute('open');
  });

  const urlParams = new URLSearchParams(window.location.search);
  const initialSample = urlParams.get('sample');
  if (initialSample && BUILTIN_SAMPLES.some((s) => s.id === initialSample)) {
    loadSample(initialSample);
    window.history.replaceState({}, '', window.location.pathname);
  } else {
    loadSample('bracket');
  }
}

init();
