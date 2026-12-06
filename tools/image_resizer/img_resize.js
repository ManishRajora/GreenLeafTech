(() => {
  const $ = (id) => document.getElementById(id);

  // DOM references
  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const dropEmpty = $('dropEmpty');
  const previewBox = $('previewBox');
  const previewImg = $('previewImg');
  const statsBar = $('statsBar');
  const origMeta = $('origMeta');
  const outMeta = $('outMeta');
  const statusMsg = $('statusMsg');
  const warnMsg = $('warnMsg');

  const downloadBtn = $('downloadBtn');
  const changeImgBtn = $('changeImgBtn');
  const resetBtn = $('resetBtn');

  const widthPx = $('widthPx');
  const heightPx = $('heightPx');
  const lockAspect = $('lockAspect');
  const pctRange = $('pctRange');
  const pctInput = $('pctInput');
  const pctLabel = $('pctLabel');
  const pctPreviewDims = $('pctPreviewDims');

  const useTargetKb = $('useTargetKb');
  const targetKbBox = $('targetKbBox');
  const targetKb = $('targetKb');
  const qualityBox = $('qualityBox');
  const qualityRange = $('qualityRange');
  const qualityVal = $('qualityVal');
  const qualityHint = $('qualityHint');
  const bgFillRow = $('bgFillRow');
  const bgFill = $('bgFill');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  // State
  let sourceImg = null;
  let sourceFile = null;
  let origWidth = 0;
  let origHeight = 0;
  let resizeMode = 'px'; // 'px' | 'pct'
  let outputFmt = 'jpg'; // 'png' | 'jpg' | 'jpeg' | 'webp'
  let outputBlob = null;
  let outputW = 0;
  let outputH = 0;
  let previewUrl = null;
  let renderTimer = 0;
  let renderToken = 0;

  const MIME_MAP = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp'
  };

  function formatKb(bytes) {
    const kb = bytes / 1024;
    if (kb >= 1024) {
      return `${kb.toFixed(1)} KB (${(kb / 1024).toFixed(2)} MB)`;
    }
    return `${kb.toFixed(1)} KB`;
  }

  function showWarn(msg) {
    if (!msg) {
      warnMsg.hidden = true;
      warnMsg.textContent = '';
    } else {
      warnMsg.hidden = false;
      warnMsg.textContent = msg;
    }
  }

  function setControlsEnabled(enabled) {
    [
      widthPx, heightPx, pctRange, pctInput,
      targetKb, qualityRange, downloadBtn
    ].forEach((el) => {
      el.disabled = !enabled;
    });
    document.querySelectorAll('#pxPresets button, #pctPresets button, #kbPresets button').forEach((btn) => {
      btn.disabled = !enabled;
    });
    changeImgBtn.hidden = !enabled;
    resetBtn.hidden = !enabled;
    statsBar.hidden = !enabled;
  }

  function updateFormatUI() {
    const isJpeg = outputFmt === 'jpg' || outputFmt === 'jpeg';
    bgFillRow.hidden = !isJpeg;
    qualityHint.textContent = outputFmt === 'png'
      ? 'PNG is lossless; quality slider does not apply unless Target KB scales dimensions.'
      : 'Applies to JPG, JPEG, and WEBP. Lower quality reduces KB size.';
    downloadBtn.textContent = sourceImg
      ? `Download .${outputFmt}`
      : 'Download Image';
  }

  // Load uploaded / dropped / pasted file
  function loadFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showWarn('Please choose a valid image file (PNG, JPG, JPEG, WEBP, GIF, etc.).');
      return;
    }
    showWarn('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        sourceImg = img;
        sourceFile = file;
        origWidth = img.naturalWidth;
        origHeight = img.naturalHeight;

        dropEmpty.hidden = true;
        previewBox.hidden = false;
        dropzone.classList.add('has-image');
        setControlsEnabled(true);

        // Initialize dimensions to original
        widthPx.value = origWidth;
        heightPx.value = origHeight;
        pctRange.value = 100;
        pctInput.value = 100;
        pctLabel.textContent = '100%';
        pctPreviewDims.value = `${origWidth} × ${origHeight} px`;

        origMeta.textContent = `${origWidth} × ${origHeight} px · ${formatKb(file.size)}`;
        updateFormatUI();
        scheduleRender(true);
      };
      img.onerror = () => {
        showWarn('Could not decode this image file. Please try another file.');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // Draw image onto an offscreen canvas at given dimensions
  function drawToCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (outputFmt === 'jpg' || outputFmt === 'jpeg') {
      ctx.fillStyle = bgFill.value || '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(sourceImg, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    });
  }

  // Compute target width & height based on active mode
  function getTargetDimensions() {
    if (resizeMode === 'pct') {
      const pct = Math.max(1, Math.min(400, parseFloat(pctInput.value) || 100));
      return {
        w: Math.max(1, Math.round(origWidth * (pct / 100))),
        h: Math.max(1, Math.round(origHeight * (pct / 100)))
      };
    }
    return {
      w: Math.max(1, Math.min(10000, parseInt(widthPx.value, 10) || origWidth)),
      h: Math.max(1, Math.min(10000, parseInt(heightPx.value, 10) || origHeight))
    };
  }

  // Compress/resize to fit under target KB if enabled
  async function generateOutput(baseW, baseH) {
    const mime = MIME_MAP[outputFmt];
    const targetBytes = useTargetKb.checked
      ? Math.max(1024, (parseFloat(targetKb.value) || 100) * 1024)
      : null;

    if (!targetBytes) {
      const q = outputFmt === 'png' ? undefined : (parseInt(qualityRange.value, 10) || 90) / 100;
      const canvas = drawToCanvas(baseW, baseH);
      const blob = await canvasToBlob(canvas, mime, q);
      return { blob, w: canvas.width, h: canvas.height, note: '' };
    }

    // 1. For lossy formats (jpg/jpeg/webp), try binary search on quality at current dimensions
    if (outputFmt !== 'png') {
      const canvas = drawToCanvas(baseW, baseH);
      const maxBlob = await canvasToBlob(canvas, mime, 0.96);
      if (maxBlob && maxBlob.size <= targetBytes) {
        return { blob: maxBlob, w: canvas.width, h: canvas.height, note: 'Fitted via quality' };
      }

      let low = 0.08;
      let high = 0.95;
      let bestBlob = null;
      for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2;
        const b = await canvasToBlob(canvas, mime, mid);
        if (!b) break;
        if (b.size <= targetBytes) {
          bestBlob = b;
          low = mid;
        } else {
          high = mid;
        }
      }
      if (bestBlob) {
        return {
          blob: bestBlob,
          w: canvas.width,
          h: canvas.height,
          note: `Fitted at ~${Math.round(low * 100)}% quality`
        };
      }
    }

    // 2. If still over target (or PNG), iteratively scale down dimensions
    let scale = 0.85;
    let lastBlob = null;
    let finalW = baseW;
    let finalH = baseH;
    const qFallback = outputFmt === 'png' ? undefined : 0.72;

    for (let step = 0; step < 12; step++) {
      finalW = Math.max(16, Math.round(baseW * scale));
      finalH = Math.max(16, Math.round(baseH * scale));
      const canvas = drawToCanvas(finalW, finalH);
      lastBlob = await canvasToBlob(canvas, mime, qFallback);
      if (lastBlob && lastBlob.size <= targetBytes) {
        return {
          blob: lastBlob,
          w: finalW,
          h: finalH,
          note: `Scaled to ${finalW}×${finalH} to fit under ${targetKb.value} KB`
        };
      }
      scale *= 0.8;
    }

    return {
      blob: lastBlob,
      w: finalW,
      h: finalH,
      note: 'Minimum size reached; closest fit to target KB'
    };
  }

  async function renderPreview() {
    if (!sourceImg) return;
    const token = ++renderToken;
    showWarn('');
    statusMsg.textContent = 'Processing…';

    const { w, h } = getTargetDimensions();
    const result = await generateOutput(w, h);
    if (token !== renderToken || !result.blob) return;

    outputBlob = result.blob;
    outputW = result.w;
    outputH = result.h;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(outputBlob);
    previewImg.src = previewUrl;

    const savedPct = sourceFile && sourceFile.size > 0
      ? Math.round((1 - outputBlob.size / sourceFile.size) * 100)
      : 0;
    const diffStr = savedPct > 0
      ? ` (−${savedPct}%)`
      : savedPct < 0
        ? ` (+${Math.abs(savedPct)}%)`
        : '';

    outMeta.textContent = `${result.w} × ${result.h} px · ${formatKb(outputBlob.size)}${diffStr}`;
    statusMsg.textContent = result.note || `Ready to download as .${outputFmt}`;
    downloadBtn.disabled = false;
  }

  function scheduleRender(immediate = false) {
    clearTimeout(renderTimer);
    if (immediate) {
      renderPreview();
    } else {
      renderTimer = setTimeout(renderPreview, 140);
    }
  }

  // Upload interactions
  dropzone.addEventListener('click', (e) => {
    if (!sourceImg || e.target === dropzone || dropEmpty.contains(e.target)) {
      fileInput.click();
    }
  });
  dropzone.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !sourceImg) {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      loadFile(e.target.files[0]);
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    });
  });
  dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadFile(file);
  });

  document.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) loadFile(file);
        break;
      }
    }
  });

  changeImgBtn.addEventListener('click', () => fileInput.click());

  resetBtn.addEventListener('click', () => {
    if (!sourceImg) return;
    widthPx.value = origWidth;
    heightPx.value = origHeight;
    pctRange.value = 100;
    pctInput.value = 100;
    pctLabel.textContent = '100%';
    pctPreviewDims.value = `${origWidth} × ${origHeight} px`;
    useTargetKb.checked = false;
    targetKbBox.hidden = true;
    qualityBox.hidden = false;
    qualityRange.value = 90;
    qualityVal.textContent = '90%';
    scheduleRender(true);
  });

  // Resize mode tabs
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      resizeMode = btn.dataset.mode;
      document.querySelectorAll('[data-mode]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      document.querySelectorAll('[data-for]').forEach((el) => {
        el.hidden = el.dataset.for !== resizeMode;
      });
      scheduleRender(true);
    });
  });

  // Pixel inputs with aspect ratio lock
  widthPx.addEventListener('input', () => {
    if (!sourceImg) return;
    const w = parseInt(widthPx.value, 10);
    if (lockAspect.checked && w > 0) {
      heightPx.value = Math.max(1, Math.round(w * (origHeight / origWidth)));
    }
    scheduleRender();
  });

  heightPx.addEventListener('input', () => {
    if (!sourceImg) return;
    const h = parseInt(heightPx.value, 10);
    if (lockAspect.checked && h > 0) {
      widthPx.value = Math.max(1, Math.round(h * (origWidth / origHeight)));
    }
    scheduleRender();
  });

  // Pixel presets
  $('pxPresets').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset]');
    if (!btn || !sourceImg) return;
    const val = btn.dataset.preset;
    if (val === 'orig') {
      widthPx.value = origWidth;
      heightPx.value = origHeight;
    } else {
      const [w, h] = val.split('x').map(Number);
      widthPx.value = w;
      heightPx.value = lockAspect.checked
        ? Math.max(1, Math.round(w * (origHeight / origWidth)))
        : h;
    }
    scheduleRender(true);
  });

  // Percentage controls
  function syncPercentage(val) {
    const pct = Math.max(1, Math.min(400, parseInt(val, 10) || 100));
    pctRange.value = Math.min(200, pct);
    pctInput.value = pct;
    pctLabel.textContent = `${pct}%`;
    if (sourceImg) {
      const w = Math.max(1, Math.round(origWidth * (pct / 100)));
      const h = Math.max(1, Math.round(origHeight * (pct / 100)));
      pctPreviewDims.value = `${w} × ${h} px`;
      scheduleRender();
    }
  }

  pctRange.addEventListener('input', () => syncPercentage(pctRange.value));
  pctInput.addEventListener('input', () => syncPercentage(pctInput.value));

  $('pctPresets').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-pct]');
    if (!btn || !sourceImg) return;
    syncPercentage(btn.dataset.pct);
  });

  // Target KB & quality controls
  useTargetKb.addEventListener('change', () => {
    const on = useTargetKb.checked;
    targetKbBox.hidden = !on;
    qualityBox.hidden = on;
    scheduleRender(true);
  });

  targetKb.addEventListener('input', () => scheduleRender());

  $('kbPresets').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-kb]');
    if (!btn || !sourceImg) return;
    targetKb.value = btn.dataset.kb;
    scheduleRender(true);
  });

  qualityRange.addEventListener('input', () => {
    qualityVal.textContent = `${qualityRange.value}%`;
    scheduleRender();
  });

  // Output format tabs
  document.querySelectorAll('[data-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      outputFmt = btn.dataset.fmt;
      document.querySelectorAll('[data-fmt]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      updateFormatUI();
      scheduleRender(true);
    });
  });

  bgFill.addEventListener('input', () => scheduleRender());

  // Download logic
  downloadBtn.addEventListener('click', () => {
    if (!outputBlob || !sourceFile) return;
    const baseName = sourceFile.name.replace(/\.[^.]+$/, '') || 'resized-image';
    const fileName = `${baseName}-${outputW}x${outputH}.${outputFmt}`;

    const url = URL.createObjectURL(outputBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  });

  updateFormatUI();
})();
