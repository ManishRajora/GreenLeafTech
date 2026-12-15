(() => {
  const $ = (id) => document.getElementById(id);

  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const pdfInfo = $('pdfInfo');
  const pdfFileName = $('pdfFileName');
  const pdfFileMeta = $('pdfFileMeta');
  const changePdfBtn = $('changePdfBtn');

  const rangesList = $('rangesList');
  const addRangeBtn = $('addRangeBtn');
  const mergeSelectedChk = $('mergeSelectedChk');
  const selectedSummary = $('selectedSummary');
  const statusMsg = $('statusMsg');
  const warnMsg = $('warnMsg');
  const splitBtn = $('splitBtn');

  const pagesSection = $('pagesSection');
  const pagesGrid = $('pagesGrid');
  const selectionCount = $('selectionCount');
  const selectionBtns = $('selectionBtns');
  const selectAllBtn = $('selectAllBtn');
  const deselectAllBtn = $('deselectAllBtn');
  const previewHint = $('previewHint');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  let pdfBytes = null;
  let pdfBaseName = 'document';
  let totalPages = 0;
  let splitMode = 'range'; // 'range' | 'selected' | 'per-page'
  let ranges = [{ from: 1, to: 1 }];
  let pagePreviews = []; // { pageNum, previewUrl, selected }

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
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const data = entry.data;
      const crc = crc32(data);

      const localHeader = new ArrayBuffer(30);
      const lv = new DataView(localHeader);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);

      localParts.push(new Uint8Array(localHeader), nameBytes, data);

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

  function renderRanges() {
    rangesList.innerHTML = '';
    ranges.forEach((r, idx) => {
      const row = document.createElement('div');
      row.className = 'range-row';
      row.innerHTML = `
        <label>From page
          <input type="number" class="range-from" min="1" max="${Math.max(1, totalPages)}" value="${r.from}" ${totalPages ? '' : 'disabled'}>
        </label>
        <label>To page
          <input type="number" class="range-to" min="1" max="${Math.max(1, totalPages)}" value="${r.to}" ${totalPages ? '' : 'disabled'}>
        </label>
        <button type="button" class="range-del-btn" title="Remove range" ${ranges.length === 1 ? 'disabled' : ''}>✕</button>
      `;

      const fromInp = row.querySelector('.range-from');
      const toInp = row.querySelector('.range-to');
      const delBtn = row.querySelector('.range-del-btn');

      fromInp.addEventListener('input', () => {
        ranges[idx].from = parseInt(fromInp.value, 10) || 1;
        highlightRangeCards();
      });
      toInp.addEventListener('input', () => {
        ranges[idx].to = parseInt(toInp.value, 10) || totalPages;
        highlightRangeCards();
      });
      delBtn.addEventListener('click', () => {
        if (ranges.length > 1) {
          ranges.splice(idx, 1);
          renderRanges();
          highlightRangeCards();
          updateModeUI();
        }
      });

      rangesList.appendChild(row);
    });
  }

  function highlightRangeCards() {
    const cards = pagesGrid.querySelectorAll('.page-card');
    cards.forEach((card) => {
      const p = parseInt(card.dataset.page, 10);
      const inRange = splitMode === 'range' && ranges.some((r) => p >= Math.min(r.from, r.to) && p <= Math.max(r.from, r.to));
      card.classList.toggle('in-range', inRange);
    });
  }

  function updateModeUI() {
    document.querySelectorAll('[data-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.mode === splitMode ? 'true' : 'false');
    });
    document.querySelectorAll('[data-for]').forEach((el) => {
      el.hidden = el.dataset.for !== splitMode;
    });

    const hasPdf = totalPages > 0;
    addRangeBtn.disabled = !hasPdf;
    selectionBtns.hidden = splitMode !== 'selected';

    const selectedCount = pagePreviews.filter((p) => p.selected).length;

    if (!hasPdf) {
      splitBtn.disabled = true;
      splitBtn.textContent = 'Split & Download';
    } else if (splitMode === 'range') {
      splitBtn.disabled = false;
      splitBtn.textContent = ranges.length > 1
        ? `Split ${ranges.length} Ranges (ZIP)`
        : 'Split Range & Download PDF';
      selectionCount.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`;
      previewHint.textContent = 'Pages included in your range(s) are highlighted';
    } else if (splitMode === 'selected') {
      splitBtn.disabled = selectedCount === 0;
      splitBtn.textContent = mergeSelectedChk.checked || selectedCount === 1
        ? `Extract ${selectedCount} Selected ${selectedCount === 1 ? 'Page' : 'Pages'} (PDF)`
        : `Split ${selectedCount} Selected Pages (ZIP)`;
      selectionCount.textContent = `${selectedCount} of ${totalPages} pages selected`;
      selectedSummary.textContent = `${selectedCount} ${selectedCount === 1 ? 'page' : 'pages'} selected from preview.`;
      previewHint.textContent = 'Click any page card to toggle selection';
    } else {
      splitBtn.disabled = false;
      splitBtn.textContent = totalPages === 1
        ? 'Download Page 1 (PDF)'
        : `Split All ${totalPages} Pages (ZIP)`;
      selectionCount.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`;
      previewHint.textContent = 'Every page will be saved as an individual PDF';
    }

    // Update page card checkboxes & selectable state
    pagesGrid.querySelectorAll('.page-card').forEach((card) => {
      const pNum = parseInt(card.dataset.page, 10);
      const pObj = pagePreviews[pNum - 1];
      const checkWrap = card.querySelector('.page-check-box');
      card.classList.toggle('selectable', splitMode === 'selected');
      card.classList.toggle('selected', splitMode === 'selected' && pObj && pObj.selected);
      if (checkWrap) checkWrap.hidden = splitMode !== 'selected';
    });

    highlightRangeCards();
  }

  function renderPageGrid() {
    pagesGrid.innerHTML = '';
    pagePreviews.forEach((pObj) => {
      const card = document.createElement('article');
      card.className = 'page-card';
      card.dataset.page = String(pObj.pageNum);

      card.innerHTML = `
        <div class="page-card-head">
          <span class="page-check">
            <input type="checkbox" class="page-check-box" ${pObj.selected ? 'checked' : ''} hidden>
            <span>Page ${pObj.pageNum}</span>
          </span>
        </div>
        <div class="page-thumb">
          <img src="${pObj.previewUrl}" alt="Page ${pObj.pageNum}">
        </div>
      `;

      const chk = card.querySelector('.page-check-box');
      card.addEventListener('click', (e) => {
        if (splitMode !== 'selected') return;
        if (e.target !== chk) {
          pObj.selected = !pObj.selected;
          chk.checked = pObj.selected;
        } else {
          pObj.selected = chk.checked;
        }
        updateModeUI();
      });

      pagesGrid.appendChild(card);
    });
    updateModeUI();
  }

  async function loadPdfFile(file) {
    if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
      showWarn('Please select a valid PDF file.');
      return;
    }
    if (!window.pdfjsLib || !window.PDFLib) {
      showWarn('PDF libraries failed to load. Please check your internet connection and reload.');
      return;
    }

    showWarn('');
    statusMsg.textContent = 'Loading PDF…';
    pdfBaseName = file.name.replace(/\.pdf$/i, '') || 'document';

    try {
      const buffer = await file.arrayBuffer();
      pdfBytes = buffer.slice(0);
      const pdfDoc = await window.pdfjsLib.getDocument({ data: buffer }).promise;
      totalPages = pdfDoc.numPages;

      dropzone.hidden = true;
      pdfInfo.hidden = false;
      pdfFileName.textContent = file.name;
      pdfFileMeta.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'} · ${formatBytes(file.size)}`;

      ranges = [{ from: 1, to: totalPages }];
      renderRanges();

      pagePreviews = [];
      pagesSection.hidden = false;

      for (let p = 1; p <= totalPages; p++) {
        statusMsg.textContent = `Rendering preview ${p} of ${totalPages}…`;
        const page = await pdfDoc.getPage(p);
        const vp = page.getViewport({ scale: 0.55 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        pagePreviews.push({
          pageNum: p,
          previewUrl: canvas.toDataURL('image/jpeg', 0.8),
          selected: true
        });
      }

      renderPageGrid();
      statusMsg.textContent = `Ready — ${totalPages} ${totalPages === 1 ? 'page' : 'pages'} loaded.`;
    } catch (err) {
      showWarn(`Could not load PDF: ${err.message || 'Invalid or password-protected PDF.'}`);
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

  // Mode tabs & controls
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      splitMode = btn.dataset.mode;
      updateModeUI();
    });
  });

  addRangeBtn.addEventListener('click', () => {
    ranges.push({ from: 1, to: Math.max(1, totalPages) });
    renderRanges();
    highlightRangeCards();
    updateModeUI();
  });

  mergeSelectedChk.addEventListener('change', updateModeUI);

  selectAllBtn.addEventListener('click', () => {
    pagePreviews.forEach((p) => { p.selected = true; });
    pagesGrid.querySelectorAll('.page-check-box').forEach((chk) => { chk.checked = true; });
    updateModeUI();
  });

  deselectAllBtn.addEventListener('click', () => {
    pagePreviews.forEach((p) => { p.selected = false; });
    pagesGrid.querySelectorAll('.page-check-box').forEach((chk) => { chk.checked = false; });
    updateModeUI();
  });

  async function buildPdfFromIndices(srcDoc, indices) {
    const { PDFDocument } = window.PDFLib;
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, indices);
    copied.forEach((pg) => outDoc.addPage(pg));
    return await outDoc.save();
  }

  splitBtn.addEventListener('click', async () => {
    if (!pdfBytes || !totalPages) return;

    showWarn('');
    splitBtn.disabled = true;
    statusMsg.textContent = 'Splitting PDF…';

    try {
      const { PDFDocument } = window.PDFLib;
      const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });

      if (splitMode === 'range') {
        // Validate & normalize ranges
        const cleanRanges = ranges.map((r) => {
          const from = Math.max(1, Math.min(totalPages, parseInt(r.from, 10) || 1));
          const to = Math.max(1, Math.min(totalPages, parseInt(r.to, 10) || totalPages));
          return { from: Math.min(from, to), to: Math.max(from, to) };
        });

        if (cleanRanges.length === 1) {
          const { from, to } = cleanRanges[0];
          const indices = [];
          for (let p = from; p <= to; p++) indices.push(p - 1);
          const bytes = await buildPdfFromIndices(srcDoc, indices);
          const fname = `${pdfBaseName}-pages-${from}-${to}.pdf`;
          triggerDownload(new Blob([bytes], { type: 'application/pdf' }), fname);
          statusMsg.textContent = `Downloaded "${fname}".`;
        } else {
          const entries = [];
          for (let i = 0; i < cleanRanges.length; i++) {
            const { from, to } = cleanRanges[i];
            statusMsg.textContent = `Building range ${i + 1} of ${cleanRanges.length} (pages ${from}-${to})…`;
            const indices = [];
            for (let p = from; p <= to; p++) indices.push(p - 1);
            const bytes = await buildPdfFromIndices(srcDoc, indices);
            entries.push({
              name: `${pdfBaseName}-pages-${from}-${to}.pdf`,
              data: bytes
            });
          }
          const zipBlob = buildZip(entries);
          triggerDownload(zipBlob, `${pdfBaseName}-split-ranges.zip`);
          statusMsg.textContent = `Downloaded ${entries.length} split PDFs as ZIP.`;
        }
      } else if (splitMode === 'selected') {
        const selected = pagePreviews.filter((p) => p.selected);
        if (!selected.length) {
          showWarn('Please select at least one page.');
          return;
        }

        if (mergeSelectedChk.checked || selected.length === 1) {
          const indices = selected.map((p) => p.pageNum - 1);
          const bytes = await buildPdfFromIndices(srcDoc, indices);
          const fname = selected.length === 1
            ? `${pdfBaseName}-page-${selected[0].pageNum}.pdf`
            : `${pdfBaseName}-selected-${selected.length}-pages.pdf`;
          triggerDownload(new Blob([bytes], { type: 'application/pdf' }), fname);
          statusMsg.textContent = `Downloaded "${fname}".`;
        } else {
          const entries = [];
          for (let i = 0; i < selected.length; i++) {
            const p = selected[i];
            statusMsg.textContent = `Extracting page ${p.pageNum} (${i + 1}/${selected.length})…`;
            const bytes = await buildPdfFromIndices(srcDoc, [p.pageNum - 1]);
            const pad = String(p.pageNum).padStart(String(totalPages).length, '0');
            entries.push({ name: `${pdfBaseName}-page-${pad}.pdf`, data: bytes });
          }
          const zipBlob = buildZip(entries);
          triggerDownload(zipBlob, `${pdfBaseName}-selected-pages.zip`);
          statusMsg.textContent = `Downloaded ${entries.length} PDFs as ZIP.`;
        }
      } else {
        // Split Per Page
        if (totalPages === 1) {
          const bytes = await buildPdfFromIndices(srcDoc, [0]);
          const fname = `${pdfBaseName}-page-1.pdf`;
          triggerDownload(new Blob([bytes], { type: 'application/pdf' }), fname);
          statusMsg.textContent = `Downloaded "${fname}".`;
        } else {
          const entries = [];
          for (let p = 1; p <= totalPages; p++) {
            statusMsg.textContent = `Splitting page ${p} of ${totalPages}…`;
            const bytes = await buildPdfFromIndices(srcDoc, [p - 1]);
            const pad = String(p).padStart(String(totalPages).length, '0');
            entries.push({ name: `${pdfBaseName}-page-${pad}.pdf`, data: bytes });
          }
          const zipBlob = buildZip(entries);
          triggerDownload(zipBlob, `${pdfBaseName}-split-pages.zip`);
          statusMsg.textContent = `Downloaded all ${totalPages} pages as separate PDFs in ZIP.`;
        }
      }
    } catch (err) {
      showWarn(`Could not split PDF: ${err.message || 'Invalid or encrypted PDF.'}`);
      statusMsg.textContent = '';
    } finally {
      updateModeUI();
    }
  });

  renderRanges();
  updateModeUI();
})();
