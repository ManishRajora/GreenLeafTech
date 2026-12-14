(() => {
  const $ = (id) => document.getElementById(id);

  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const queueHeader = $('queueHeader');
  const queueCount = $('queueCount');
  const pageList = $('pageList');
  const emptyHint = $('emptyHint');

  const addMoreBtn = $('addMoreBtn');
  const shuffleBtn = $('shuffleBtn');
  const reverseBtn = $('reverseBtn');
  const clearAllBtn = $('clearAllBtn');

  const pdfNameInput = $('pdfName');
  const fileCountText = $('fileCountText');
  const pageCountText = $('pageCountText');
  const resultSizeRow = $('resultSizeRow');
  const outputSizeText = $('outputSizeText');
  const statusMsg = $('statusMsg');
  const warnMsg = $('warnMsg');
  const mergeBtn = $('mergeBtn');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // sourceFiles: Map<fileId, { id, name, bytes: ArrayBuffer }>
  const sourceFiles = new Map();
  let nextFileId = 1;
  let pages = []; // { fileId, fileName, origPageIndex, previewUrl }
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
    const pCount = pages.length;
    const activeFileIds = new Set(pages.map((p) => p.fileId));
    const fCount = activeFileIds.size;

    queueHeader.hidden = pCount === 0;
    emptyHint.hidden = pCount > 0;
    mergeBtn.disabled = pCount === 0;
    shuffleBtn.disabled = pCount < 2;
    reverseBtn.disabled = pCount < 2;

    queueCount.textContent = `${pCount} ${pCount === 1 ? 'page' : 'pages'} ready`;
    fileCountText.textContent = `${fCount} ${fCount === 1 ? 'file' : 'files'}`;
    pageCountText.textContent = `${pCount} ${pCount === 1 ? 'page' : 'pages'}`;
  }

  function renderQueue() {
    pageList.innerHTML = '';

    pages.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'page-item';
      li.draggable = true;
      li.dataset.index = String(idx);

      li.innerHTML = `
        <div class="thumb-wrap">
          <img src="${item.previewUrl}" alt="Page ${idx + 1}">
          <span class="page-badge">Page ${idx + 1}</span>
        </div>
        <div class="item-meta" title="${item.fileName}">${item.fileName}</div>
        <div class="item-meta">Orig p.${item.origPageIndex + 1}</div>
        <div class="item-controls">
          <button type="button" data-act="prev" title="Move earlier" ${idx === 0 ? 'disabled' : ''}>←</button>
          <button type="button" data-act="next" title="Move later" ${idx === pages.length - 1 ? 'disabled' : ''}>→</button>
          <button type="button" data-act="del" class="btn-danger" title="Remove page">✕</button>
        </div>
      `;

      li.addEventListener('dragstart', (e) => {
        dragIndex = idx;
        li.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      li.addEventListener('dragend', () => {
        dragIndex = null;
        li.classList.remove('dragging');
        document.querySelectorAll('.page-item.drag-target').forEach((el) => el.classList.remove('drag-target'));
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
        const [moved] = pages.splice(dragIndex, 1);
        pages.splice(idx, 0, moved);
        resultSizeRow.hidden = true;
        renderQueue();
      });

      pageList.appendChild(li);
    });

    updateSummary();
  }

  pageList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const li = btn.closest('.page-item');
    const idx = parseInt(li.dataset.index, 10);
    const act = btn.dataset.act;

    if (act === 'prev' && idx > 0) {
      [pages[idx - 1], pages[idx]] = [pages[idx], pages[idx - 1]];
    } else if (act === 'next' && idx < pages.length - 1) {
      [pages[idx + 1], pages[idx]] = [pages[idx], pages[idx + 1]];
    } else if (act === 'del') {
      pages.splice(idx, 1);
    }
    resultSizeRow.hidden = true;
    renderQueue();
  });

  async function addPdfFiles(fileList) {
    if (!window.pdfjsLib) {
      showWarn('PDF preview engine failed to load. Please check your internet connection and reload.');
      return;
    }

    showWarn('');
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const errors = [];
    for (const file of files) {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        errors.push(`Skipped "${file.name}" (not a PDF).`);
        continue;
      }

      try {
        statusMsg.textContent = `Loading "${file.name}"…`;
        const buffer = await file.arrayBuffer();
        // Keep a clean copy for pdf-lib since PDF.js may transfer/detach its buffer
        const libBytes = buffer.slice(0);
        const pdfDoc = await window.pdfjsLib.getDocument({ data: buffer }).promise;

        const fileId = nextFileId++;
        sourceFiles.set(fileId, { id: fileId, name: file.name, bytes: libBytes });

        for (let p = 1; p <= pdfDoc.numPages; p++) {
          statusMsg.textContent = `Rendering "${file.name}" page ${p} of ${pdfDoc.numPages}…`;
          const page = await pdfDoc.getPage(p);
          const vp = page.getViewport({ scale: 0.55 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(vp.width));
          canvas.height = Math.max(1, Math.round(vp.height));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          pages.push({
            fileId,
            fileName: file.name,
            origPageIndex: p - 1,
            previewUrl: canvas.toDataURL('image/jpeg', 0.8)
          });
        }
      } catch (err) {
        errors.push(`Could not load "${file.name}" (invalid or encrypted PDF).`);
      }
    }

    if (errors.length) showWarn(errors[0]);
    statusMsg.textContent = pages.length ? 'Drag or shuffle pages below, then click Merge & Download PDF.' : '';
    resultSizeRow.hidden = true;
    renderQueue();
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  addMoreBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    addPdfFiles(e.target.files);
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
      addPdfFiles(e.dataTransfer.files);
    }
  });

  shuffleBtn.addEventListener('click', () => {
    for (let i = pages.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pages[i], pages[j]] = [pages[j], pages[i]];
    }
    resultSizeRow.hidden = true;
    renderQueue();
  });

  reverseBtn.addEventListener('click', () => {
    pages.reverse();
    resultSizeRow.hidden = true;
    renderQueue();
  });

  clearAllBtn.addEventListener('click', () => {
    pages = [];
    sourceFiles.clear();
    resultSizeRow.hidden = true;
    statusMsg.textContent = '';
    showWarn('');
    renderQueue();
  });

  function sanitizeFilename(raw) {
    const cleaned = (raw || '')
      .trim()
      .replace(/\.pdf$/i, '')
      .replace(/[\\/:*?"<>|]+/g, '-');
    return (cleaned || 'merged-document') + '.pdf';
  }

  mergeBtn.addEventListener('click', async () => {
    if (!pages.length) return;
    if (!window.PDFLib) {
      showWarn('PDF merge library failed to load. Please check your internet connection and reload.');
      return;
    }

    showWarn('');
    mergeBtn.disabled = true;
    statusMsg.textContent = 'Merging PDF pages…';

    try {
      const { PDFDocument } = window.PDFLib;
      const mergedPdf = await PDFDocument.create();
      const loadedCache = new Map();

      for (let i = 0; i < pages.length; i++) {
        const item = pages[i];
        statusMsg.textContent = `Copying page ${i + 1} of ${pages.length}…`;

        let srcDoc = loadedCache.get(item.fileId);
        if (!srcDoc) {
          const srcEntry = sourceFiles.get(item.fileId);
          srcDoc = await PDFDocument.load(srcEntry.bytes, { ignoreEncryption: true });
          loadedCache.set(item.fileId, srcDoc);
        }

        const [copiedPage] = await mergedPdf.copyPages(srcDoc, [item.origPageIndex]);
        mergedPdf.addPage(copiedPage);
      }

      const mergedBytes = await mergedPdf.save();
      const blob = new Blob([mergedBytes], { type: 'application/pdf' });
      const fileName = sanitizeFilename(pdfNameInput.value);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      resultSizeRow.hidden = false;
      outputSizeText.textContent = `${formatBytes(blob.size)} (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})`;
      statusMsg.textContent = `Downloaded "${fileName}".`;
    } catch (err) {
      showWarn(`Could not merge PDFs: ${err.message || 'One of the PDFs may be encrypted or corrupted.'}`);
      statusMsg.textContent = '';
    } finally {
      mergeBtn.disabled = pages.length === 0;
    }
  });

  updateSummary();
})();
