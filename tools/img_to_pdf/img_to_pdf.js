(() => {
  const $ = (id) => document.getElementById(id);

  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const queueHeader = $('queueHeader');
  const queueCount = $('queueCount');
  const imageList = $('imageList');
  const emptyHint = $('emptyHint');

  const addMoreBtn = $('addMoreBtn');
  const shuffleBtn = $('shuffleBtn');
  const reverseBtn = $('reverseBtn');
  const clearAllBtn = $('clearAllBtn');

  const pdfNameInput = $('pdfName');
  const compDesc = $('compDesc');
  const pageSizeSelect = $('pageSize');
  const pageMarginSelect = $('pageMargin');

  const inputSizeText = $('inputSizeText');
  const resultSizeRow = $('resultSizeRow');
  const outputSizeText = $('outputSizeText');
  const statusMsg = $('statusMsg');
  const warnMsg = $('warnMsg');
  const convertBtn = $('convertBtn');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  // Compression presets: quality (JPEG) and max pixel edge
  const COMP_PRESETS = {
    none: {
      quality: 0.98,
      maxDim: Infinity,
      desc: 'No downscaling (~98% quality). Keeps maximum clarity and largest PDF size.'
    },
    low: {
      quality: 0.85,
      maxDim: 2400,
      desc: 'High visual quality (~85% quality, max 2400px) with light file reduction.'
    },
    mid: {
      quality: 0.65,
      maxDim: 1600,
      desc: 'Balanced quality & size (~65% quality, max 1600px). Ideal for sharing.'
    },
    high: {
      quality: 0.38,
      maxDim: 1100,
      desc: 'Strong compression (~38% quality, max 1100px) for smallest PDF file size.'
    }
  };

  let images = []; // { id, file, name, size, width, height, dataUrl, img }
  let nextId = 1;
  let compression = 'mid';
  let dragIndex = null;

  function formatBytes(bytes) {
    const kb = bytes / 1024;
    if (kb >= 1024) return `${(kb / 1024).toFixed(2)} MB`;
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

  function updateSummary() {
    const count = images.length;
    queueHeader.hidden = count === 0;
    emptyHint.hidden = count > 0;
    convertBtn.disabled = count === 0;
    shuffleBtn.disabled = count < 2;
    reverseBtn.disabled = count < 2;

    queueCount.textContent = `${count} ${count === 1 ? 'image' : 'images'} ready`;
    const totalBytes = images.reduce((sum, item) => sum + item.size, 0);
    inputSizeText.textContent = formatBytes(totalBytes);
  }

  function renderQueue() {
    imageList.innerHTML = '';

    images.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'image-item';
      li.draggable = true;
      li.dataset.index = String(idx);

      li.innerHTML = `
        <div class="thumb-wrap">
          <img src="${item.dataUrl}" alt="Page ${idx + 1}">
          <span class="page-badge">Page ${idx + 1}</span>
        </div>
        <div class="item-meta" title="${item.name}">${item.name}</div>
        <div class="item-meta">${item.width}×${item.height} · ${formatBytes(item.size)}</div>
        <div class="item-controls">
          <button type="button" data-act="prev" title="Move earlier" ${idx === 0 ? 'disabled' : ''}>←</button>
          <button type="button" data-act="next" title="Move later" ${idx === images.length - 1 ? 'disabled' : ''}>→</button>
          <button type="button" data-act="del" class="btn-danger" title="Remove">✕</button>
        </div>
      `;

      // Drag and drop reordering
      li.addEventListener('dragstart', (e) => {
        dragIndex = idx;
        li.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      li.addEventListener('dragend', () => {
        dragIndex = null;
        li.classList.remove('dragging');
        document.querySelectorAll('.image-item.drag-target').forEach((el) => el.classList.remove('drag-target'));
      });
      li.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (dragIndex !== null && dragIndex !== idx) {
          li.classList.add('drag-target');
        }
      });
      li.addEventListener('dragleave', () => {
        li.classList.remove('drag-target');
      });
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('drag-target');
        if (dragIndex === null || dragIndex === idx) return;
        const [moved] = images.splice(dragIndex, 1);
        images.splice(idx, 0, moved);
        resultSizeRow.hidden = true;
        renderQueue();
      });

      imageList.appendChild(li);
    });

    updateSummary();
  }

  // Handle button clicks inside image cards
  imageList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const li = btn.closest('.image-item');
    const idx = parseInt(li.dataset.index, 10);
    const act = btn.dataset.act;

    if (act === 'prev' && idx > 0) {
      [images[idx - 1], images[idx]] = [images[idx], images[idx - 1]];
    } else if (act === 'next' && idx < images.length - 1) {
      [images[idx + 1], images[idx]] = [images[idx], images[idx + 1]];
    } else if (act === 'del') {
      images.splice(idx, 1);
    }
    resultSizeRow.hidden = true;
    renderQueue();
  });

  function readFileAsImage(file) {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) {
        reject(new Error(`Skipped "${file.name}" (not an image).`));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          resolve({
            id: nextId++,
            file,
            name: file.name || `image-${nextId}.png`,
            size: file.size || 0,
            width: img.naturalWidth,
            height: img.naturalHeight,
            dataUrl: reader.result,
            img
          });
        };
        img.onerror = () => reject(new Error(`Could not decode "${file.name}".`));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
      reader.readAsDataURL(file);
    });
  }

  async function addFiles(fileList) {
    showWarn('');
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const errors = [];
    for (const file of files) {
      try {
        const item = await readFileAsImage(file);
        images.push(item);
      } catch (err) {
        errors.push(err.message);
      }
    }
    if (errors.length) {
      showWarn(errors[0]);
    }
    resultSizeRow.hidden = true;
    statusMsg.textContent = '';
    renderQueue();
  }

  // Upload events
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  addMoreBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    addFiles(e.target.files);
    fileInput.value = '';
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
    if (e.dataTransfer && e.dataTransfer.files) {
      addFiles(e.dataTransfer.files);
    }
  });

  document.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    const pasted = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) pasted.push(f);
      }
    }
    if (pasted.length) addFiles(pasted);
  });

  // Shuffle, Reverse, Clear
  shuffleBtn.addEventListener('click', () => {
    for (let i = images.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [images[i], images[j]] = [images[j], images[i]];
    }
    resultSizeRow.hidden = true;
    renderQueue();
  });

  reverseBtn.addEventListener('click', () => {
    images.reverse();
    resultSizeRow.hidden = true;
    renderQueue();
  });

  clearAllBtn.addEventListener('click', () => {
    images = [];
    resultSizeRow.hidden = true;
    statusMsg.textContent = '';
    showWarn('');
    renderQueue();
  });

  // Compression selection
  document.querySelectorAll('[data-comp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      compression = btn.dataset.comp;
      document.querySelectorAll('[data-comp]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      compDesc.textContent = COMP_PRESETS[compression].desc;
      resultSizeRow.hidden = true;
    });
  });

  // Encode image to JPEG bytes with selected compression
  function encodeImageToJpeg(img, preset) {
    return new Promise((resolve, reject) => {
      let w = img.naturalWidth;
      let h = img.naturalHeight;
      if (Number.isFinite(preset.maxDim) && Math.max(w, h) > preset.maxDim) {
        const scale = preset.maxDim / Math.max(w, h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
      }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);

      canvas.toBlob(async (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode image.'));
          return;
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        resolve({ bytes, width: w, height: h });
      }, 'image/jpeg', preset.quality);
    });
  }

  // Build multi-page PDF binary in pure JS
  function buildMultiPagePDF(pages, layoutMode, marginPt) {
    const enc = new TextEncoder();
    const parts = [];
    const offsets = [];
    let len = 0;

    const push = (chunk) => {
      const b = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
      parts.push(b);
      len += b.length;
    };

    const obj = (id, bodyFn) => {
      offsets[id] = len;
      push(`${id} 0 obj\n`);
      bodyFn();
      push('\nendobj\n');
    };

    push('%PDF-1.4\n');

    // Object 1: Catalog, Object 2: Pages
    const pageObjIds = pages.map((_, idx) => 3 + idx * 3);
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`));

    pages.forEach((p, idx) => {
      const pageId = 3 + idx * 3;
      const imgId = pageId + 1;
      const contentId = pageId + 2;

      let pageW;
      let pageH;
      if (layoutMode === 'a4-portrait') {
        pageW = 595.28;
        pageH = 841.89;
      } else if (layoutMode === 'a4-landscape') {
        pageW = 841.89;
        pageH = 595.28;
      } else {
        // Fit to each image (convert px to points at 96 DPI -> 72/96 = 0.75)
        pageW = p.width * 0.75 + marginPt * 2;
        pageH = p.height * 0.75 + marginPt * 2;
      }

      const availW = Math.max(10, pageW - marginPt * 2);
      const availH = Math.max(10, pageH - marginPt * 2);
      const scale = Math.min(availW / p.width, availH / p.height);
      const drawW = p.width * scale;
      const drawH = p.height * scale;
      const drawX = (pageW - drawW) / 2;
      const drawY = (pageH - drawH) / 2;

      obj(pageId, () => {
        push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`);
      });

      obj(imgId, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
        push(p.bytes);
        push('\nendstream');
      });

      const streamStr = `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Im0 Do Q`;
      obj(contentId, () => {
        push(`<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream`);
      });
    });

    const totalObjs = 2 + pages.length * 3;
    const xrefOffset = len;
    let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= totalObjs; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    push(`${xref}trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

    return new Blob(parts, { type: 'application/pdf' });
  }

  function sanitizeFilename(raw) {
    const cleaned = (raw || '')
      .trim()
      .replace(/\.pdf$/i, '')
      .replace(/[\\/:*?"<>|]+/g, '-');
    return (cleaned || 'greenleaftech-images') + '.pdf';
  }

  convertBtn.addEventListener('click', async () => {
    if (!images.length) return;
    showWarn('');
    convertBtn.disabled = true;
    statusMsg.textContent = 'Compressing images & building PDF…';

    try {
      const preset = COMP_PRESETS[compression];
      const encodedPages = [];
      for (let i = 0; i < images.length; i++) {
        statusMsg.textContent = `Processing image ${i + 1} of ${images.length}…`;
        encodedPages.push(await encodeImageToJpeg(images[i].img, preset));
      }

      const layoutMode = pageSizeSelect.value;
      const marginPt = parseFloat(pageMarginSelect.value) || 0;
      const pdfBlob = buildMultiPagePDF(encodedPages, layoutMode, marginPt);

      const fileName = sanitizeFilename(pdfNameInput.value);
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      resultSizeRow.hidden = false;
      outputSizeText.textContent = `${formatBytes(pdfBlob.size)} (${encodedPages.length} ${encodedPages.length === 1 ? 'page' : 'pages'})`;
      statusMsg.textContent = `Downloaded "${fileName}".`;
    } catch (err) {
      showWarn(err.message || 'Could not generate PDF. Please try again.');
      statusMsg.textContent = '';
    } finally {
      convertBtn.disabled = images.length === 0;
    }
  });

  updateSummary();
})();
