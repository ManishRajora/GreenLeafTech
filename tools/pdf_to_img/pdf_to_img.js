(() => {
  const $ = (id) => document.getElementById(id);

  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const pdfInfo = $('pdfInfo');
  const pdfFileName = $('pdfFileName');
  const pdfFileMeta = $('pdfFileMeta');
  const changePdfBtn = $('changePdfBtn');

  const scaleSelect = $('scaleSelect');
  const qualityRange = $('qualityRange');
  const qualityVal = $('qualityVal');
  const statusMsg = $('statusMsg');
  const warnMsg = $('warnMsg');

  const pagesSection = $('pagesSection');
  const pagesGrid = $('pagesGrid');
  const selectionCount = $('selectionCount');
  const selectAllBtn = $('selectAllBtn');
  const deselectAllBtn = $('deselectAllBtn');
  const downloadSingleSelBtn = $('downloadSingleSelBtn');
  const downloadZipBtn = $('downloadZipBtn');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  const MIME_MAP = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp'
  };

  let currentPdfDoc = null;
  let currentFileBase = 'document';
  let currentFileSize = 0;
  let outputFmt = 'png';
  let renderedPages = []; // { pageNum, canvas, previewUrl, width, height, selected }
  let renderToken = 0;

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

  function updateFormatUI() {
    const isPng = outputFmt === 'png';
    qualityRange.disabled = isPng;
    document.querySelectorAll('.page-dl-btn').forEach((btn) => {
      btn.textContent = `Download .${outputFmt}`;
    });
    updateSelectionUI();
  }

  function updateSelectionUI() {
    const total = renderedPages.length;
    const selected = renderedPages.filter((p) => p.selected);
    const count = selected.length;

    selectionCount.textContent = `${count} of ${total} ${total === 1 ? 'page' : 'pages'} selected`;
    downloadZipBtn.disabled = count === 0;
    downloadZipBtn.textContent = count > 0
      ? `Download Selected as ZIP (${count})`
      : 'Download Selected as ZIP';

    downloadSingleSelBtn.disabled = count !== 1;
    downloadSingleSelBtn.textContent = count === 1
      ? `Download Page ${selected[0].pageNum} (.${outputFmt})`
      : `Download Selected (.${outputFmt})`;
  }

  function canvasToBlob(canvas, fmt) {
    const mime = MIME_MAP[fmt];
    const q = fmt === 'png' ? undefined : (parseInt(qualityRange.value, 10) || 92) / 100;
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export page image.'));
      }, mime, q);
    });
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // Minimal zero-dependency ZIP builder (Store method + CRC32)
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZip(entries) {
    // entries: [{ name: string, data: Uint8Array }]
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const data = entry.data;
      const crc = crc32(data);

      // Local file header (30 bytes + name)
      const localHeader = new ArrayBuffer(30);
      const lv = new DataView(localHeader);
      lv.setUint32(0, 0x04034b50, true); // signature
      lv.setUint16(4, 20, true);         // version needed
      lv.setUint16(6, 0x0800, true);     // UTF-8 flag
      lv.setUint16(8, 0, true);          // compression: 0 (store)
      lv.setUint16(10, 0, true);         // mod time
      lv.setUint16(12, 0, true);         // mod date
      lv.setUint32(14, crc, true);       // crc32
      lv.setUint32(18, data.length, true); // compressed size
      lv.setUint32(22, data.length, true); // uncompressed size
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);

      localParts.push(new Uint8Array(localHeader), nameBytes, data);

      // Central directory header (46 bytes + name)
      const centralHeader = new ArrayBuffer(46);
      const cv = new DataView(centralHeader);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);

      centralParts.push(new Uint8Array(centralHeader), nameBytes);
      offset += 30 + nameBytes.length + data.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], {
      type: 'application/zip'
    });
  }

  function createPageCard(pageObj) {
    const card = document.createElement('article');
    card.className = `page-card${pageObj.selected ? ' selected' : ''}`;
    card.dataset.page = String(pageObj.pageNum);

    card.innerHTML = `
      <div class="page-card-head">
        <label class="page-check">
          <input type="checkbox" ${pageObj.selected ? 'checked' : ''}>
          <span>Page ${pageObj.pageNum}</span>
        </label>
        <span class="page-dims">${pageObj.width}×${pageObj.height}</span>
      </div>
      <div class="page-thumb" title="Click to toggle selection">
        <img src="${pageObj.previewUrl}" alt="PDF Page ${pageObj.pageNum}">
      </div>
      <button type="button" class="page-dl-btn">Download .${outputFmt}</button>
    `;

    const checkbox = card.querySelector('input[type="checkbox"]');
    const thumb = card.querySelector('.page-thumb');
    const dlBtn = card.querySelector('.page-dl-btn');

    function setSelected(val) {
      pageObj.selected = val;
      checkbox.checked = val;
      card.classList.toggle('selected', val);
      updateSelectionUI();
    }

    checkbox.addEventListener('change', () => setSelected(checkbox.checked));
    thumb.addEventListener('click', () => setSelected(!pageObj.selected));

    dlBtn.addEventListener('click', async () => {
      dlBtn.disabled = true;
      try {
        const blob = await canvasToBlob(pageObj.canvas, outputFmt);
        triggerDownload(blob, `${currentFileBase}-page-${pageObj.pageNum}.${outputFmt}`);
      } catch (err) {
        showWarn(err.message);
      } finally {
        dlBtn.disabled = false;
      }
    });

    return card;
  }

  async function renderAllPages() {
    if (!currentPdfDoc) return;
    const token = ++renderToken;
    const scale = parseFloat(scaleSelect.value) || 2;

    // Preserve previous selection if re-rendering at new scale
    const prevSelected = new Set(renderedPages.filter((p) => p.selected).map((p) => p.pageNum));
    renderedPages.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    renderedPages = [];
    pagesGrid.innerHTML = '';
    pagesSection.hidden = false;
    showWarn('');

    const total = currentPdfDoc.numPages;
    for (let num = 1; num <= total; num++) {
      if (token !== renderToken) return;
      statusMsg.textContent = `Rendering page ${num} of ${total}…`;

      const page = await currentPdfDoc.getPage(num);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      if (token !== renderToken) return;

      const previewUrl = canvas.toDataURL('image/jpeg', 0.85);
      const isSelected = prevSelected.size > 0 ? prevSelected.has(num) : true;
      const pageObj = {
        pageNum: num,
        canvas,
        previewUrl,
        width: canvas.width,
        height: canvas.height,
        selected: isSelected
      };
      renderedPages.push(pageObj);
      pagesGrid.appendChild(createPageCard(pageObj));
      updateSelectionUI();
    }

    statusMsg.textContent = `Ready — ${total} ${total === 1 ? 'page' : 'pages'} split and ready to download.`;
  }

  async function loadPdfFile(file) {
    if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
      showWarn('Please select a valid PDF file.');
      return;
    }
    if (!window.pdfjsLib) {
      showWarn('PDF engine failed to load. Please check your internet connection and reload.');
      return;
    }

    showWarn('');
    statusMsg.textContent = 'Loading PDF…';
    currentFileBase = file.name.replace(/\.pdf$/i, '') || 'document';
    currentFileSize = file.size || 0;

    try {
      const buffer = await file.arrayBuffer();
      const loadingTask = window.pdfjsLib.getDocument({ data: buffer });
      currentPdfDoc = await loadingTask.promise;

      pdfInfo.hidden = false;
      dropzone.hidden = true;
      pdfFileName.textContent = file.name;
      pdfFileMeta.textContent = `${currentPdfDoc.numPages} ${currentPdfDoc.numPages === 1 ? 'page' : 'pages'} · ${formatBytes(currentFileSize)}`;

      await renderAllPages();
    } catch (err) {
      showWarn(`Could not open PDF: ${err.message || 'Invalid or password-protected PDF.'}`);
      statusMsg.textContent = '';
    }
  }

  // Upload events
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  changePdfBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      loadPdfFile(e.target.files[0]);
      fileInput.value = '';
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
    if (file) loadPdfFile(file);
  });

  // Format & quality controls
  document.querySelectorAll('[data-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      outputFmt = btn.dataset.fmt;
      document.querySelectorAll('[data-fmt]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      updateFormatUI();
    });
  });

  qualityRange.addEventListener('input', () => {
    qualityVal.textContent = `${qualityRange.value}%`;
  });

  scaleSelect.addEventListener('change', () => {
    if (currentPdfDoc) renderAllPages();
  });

  // Selection controls
  selectAllBtn.addEventListener('click', () => {
    renderedPages.forEach((p) => { p.selected = true; });
    pagesGrid.querySelectorAll('.page-card').forEach((card) => {
      card.classList.add('selected');
      card.querySelector('input[type="checkbox"]').checked = true;
    });
    updateSelectionUI();
  });

  deselectAllBtn.addEventListener('click', () => {
    renderedPages.forEach((p) => { p.selected = false; });
    pagesGrid.querySelectorAll('.page-card').forEach((card) => {
      card.classList.remove('selected');
      card.querySelector('input[type="checkbox"]').checked = false;
    });
    updateSelectionUI();
  });

  // Download single selected page
  downloadSingleSelBtn.addEventListener('click', async () => {
    const selected = renderedPages.filter((p) => p.selected);
    if (selected.length !== 1) return;
    downloadSingleSelBtn.disabled = true;
    try {
      const p = selected[0];
      const blob = await canvasToBlob(p.canvas, outputFmt);
      triggerDownload(blob, `${currentFileBase}-page-${p.pageNum}.${outputFmt}`);
    } catch (err) {
      showWarn(err.message);
    } finally {
      updateSelectionUI();
    }
  });

  // Download selected pages as ZIP
  downloadZipBtn.addEventListener('click', async () => {
    const selected = renderedPages.filter((p) => p.selected);
    if (!selected.length) return;

    showWarn('');
    downloadZipBtn.disabled = true;
    const entries = [];

    try {
      for (let i = 0; i < selected.length; i++) {
        const p = selected[i];
        statusMsg.textContent = `Packing page ${p.pageNum} into ZIP (${i + 1}/${selected.length})…`;
        const blob = await canvasToBlob(p.canvas, outputFmt);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const padNum = String(p.pageNum).padStart(String(renderedPages.length).length, '0');
        entries.push({
          name: `${currentFileBase}-page-${padNum}.${outputFmt}`,
          data: bytes
        });
      }

      const zipBlob = buildZip(entries);
      triggerDownload(zipBlob, `${currentFileBase}-pages.zip`);
      statusMsg.textContent = `Downloaded ${entries.length} ${entries.length === 1 ? 'page' : 'pages'} as ZIP (${formatBytes(zipBlob.size)}).`;
    } catch (err) {
      showWarn(err.message || 'Could not create ZIP archive.');
      statusMsg.textContent = '';
    } finally {
      updateSelectionUI();
    }
  });

  updateFormatUI();
})();
