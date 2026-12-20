(() => {
  const $ = (id) => document.getElementById(id);

  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const previewStage = $('previewStage');
  const pdfCanvas = $('pdfCanvas');
  const overlayCanvas = $('overlayCanvas');
  const prevPageBtn = $('prevPageBtn');
  const nextPageBtn = $('nextPageBtn');
  const pageIndicator = $('pageIndicator');
  const changePdfBtn = $('changePdfBtn');
  const previewHint = $('previewHint');

  const addPanel = $('addPanel');
  const removePanel = $('removePanel');

  // Add Watermark controls
  const wmText = $('wmText');
  const wmFont = $('wmFont');
  const wmStyle = $('wmStyle');
  const wmSize = $('wmSize');
  const wmSizeVal = $('wmSizeVal');
  const wmOpacity = $('wmOpacity');
  const wmOpacityVal = $('wmOpacityVal');
  const wmColor = $('wmColor');
  const wmColorHex = $('wmColorHex');
  const shapeGroup = $('shapeGroup');
  const posGroup = $('posGroup');
  const posReadout = $('posReadout');
  const centerPosBtn = $('centerPosBtn');
  const addStatusMsg = $('addStatusMsg');
  const addWarnMsg = $('addWarnMsg');
  const applyAddBtn = $('applyAddBtn');

  // Remove Watermark controls
  const removeTargetText = $('removeTargetText');
  const removeAnnotationsChk = $('removeAnnotationsChk');
  const removeTranslucentChk = $('removeTranslucentChk');
  const removeStatusMsg = $('removeStatusMsg');
  const removeWarnMsg = $('removeWarnMsg');
  const applyRemoveBtn = $('applyRemoveBtn');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  let pdfBytes = null;
  let pdfJsDoc = null;
  let pdfBaseName = 'document';
  let currentPage = 1;
  let totalPages = 0;
  let pagePtWidth = 595;
  let pagePtHeight = 842;

  let mainAction = 'add'; // 'add' | 'remove'
  let layoutMode = 'single'; // 'single' | 'tiled'
  let shapeMode = 'diagonal'; // 'diagonal' | 'horizontal' | 'vertical'
  let posX = 0.5; // normalized 0..1 from left
  let posY = 0.5; // normalized 0..1 from top
  let isDragging = false;

  const CSS_FONT_MAP = {
    Helvetica: 'Arial, Helvetica, sans-serif',
    TimesRoman: '"Times New Roman", Times, serif',
    Courier: '"Courier New", Courier, monospace'
  };

  function showWarn(el, msg) {
    if (!msg) {
      el.hidden = true;
      el.textContent = '';
    } else {
      el.hidden = false;
      el.textContent = msg;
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

  function getRotationDeg() {
    if (layoutMode === 'tiled') return -38;
    if (shapeMode === 'diagonal') return -40;
    if (shapeMode === 'vertical') return -90;
    return 0;
  }

  function drawOverlayPreview() {
    const w = pdfCanvas.width;
    const h = pdfCanvas.height;
    if (!w || !h) return;

    overlayCanvas.width = w;
    overlayCanvas.height = h;
    const ctx = overlayCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    if (mainAction !== 'add') {
      overlayCanvas.classList.remove('draggable');
      return;
    }

    const text = wmText.value || '';
    if (!text) return;

    const ptToPx = w / Math.max(1, pagePtWidth);
    const fontSizePx = (parseInt(wmSize.value, 10) || 48) * ptToPx;
    const style = wmStyle.value;
    const fontWeight = style.includes('bold') ? 'bold ' : '';
    const fontItalic = style.includes('italic') ? 'italic ' : '';
    const fontFam = CSS_FONT_MAP[wmFont.value] || 'Arial, sans-serif';

    ctx.save();
    ctx.globalAlpha = (parseInt(wmOpacity.value, 10) || 30) / 100;
    ctx.fillStyle = wmColor.value || '#888888';
    ctx.font = `${fontItalic}${fontWeight}${fontSizePx}px ${fontFam}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const rad = (getRotationDeg() * Math.PI) / 180;

    if (layoutMode === 'tiled') {
      overlayCanvas.classList.remove('draggable');
      const stepX = Math.max(fontSizePx * 3.2, w / 3);
      const stepY = Math.max(fontSizePx * 2.6, h / 4);
      for (let y = -h * 0.2; y <= h * 1.2; y += stepY) {
        for (let x = -w * 0.2; x <= w * 1.2; x += stepX) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(rad);
          ctx.fillText(text, 0, 0);
          ctx.restore();
        }
      }
    } else {
      overlayCanvas.classList.add('draggable');
      const cx = posX * w;
      const cy = posY * h;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.fillText(text, 0, 0);
      ctx.restore();

      // Subtle crosshair indicator around single watermark center
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = '#1ae678';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  async function renderPreviewPage(pageNum) {
    if (!pdfJsDoc) return;
    currentPage = Math.max(1, Math.min(totalPages, pageNum));
    pageIndicator.textContent = `Page ${currentPage} of ${totalPages}`;
    prevPageBtn.disabled = currentPage <= 1;
    nextPageBtn.disabled = currentPage >= totalPages;

    const page = await pdfJsDoc.getPage(currentPage);
    const vp1 = page.getViewport({ scale: 1 });
    pagePtWidth = vp1.width;
    pagePtHeight = vp1.height;

    const targetW = 680;
    const scale = targetW / vp1.width;
    const vp = page.getViewport({ scale });

    pdfCanvas.width = Math.round(vp.width);
    pdfCanvas.height = Math.round(vp.height);

    const ctx = pdfCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pdfCanvas.width, pdfCanvas.height);

    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    drawOverlayPreview();
  }

  async function loadPdfFile(file) {
    if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
      showWarn(mainAction === 'add' ? addWarnMsg : removeWarnMsg, 'Please select a valid PDF file.');
      return;
    }
    if (!window.pdfjsLib || !window.PDFLib) {
      showWarn(mainAction === 'add' ? addWarnMsg : removeWarnMsg, 'PDF libraries failed to load. Please reload.');
      return;
    }

    showWarn(addWarnMsg, '');
    showWarn(removeWarnMsg, '');
    pdfBaseName = file.name.replace(/\.pdf$/i, '') || 'document';

    try {
      const buffer = await file.arrayBuffer();
      pdfBytes = buffer.slice(0);
      pdfJsDoc = await window.pdfjsLib.getDocument({ data: buffer }).promise;
      totalPages = pdfJsDoc.numPages;

      dropzone.hidden = true;
      previewStage.hidden = false;
      applyAddBtn.disabled = false;
      applyRemoveBtn.disabled = false;

      await renderPreviewPage(1);
    } catch (err) {
      showWarn(mainAction === 'add' ? addWarnMsg : removeWarnMsg, `Could not load PDF: ${err.message || 'Invalid PDF.'}`);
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

  prevPageBtn.addEventListener('click', () => renderPreviewPage(currentPage - 1));
  nextPageBtn.addEventListener('click', () => renderPreviewPage(currentPage + 1));

  // Drag-to-move single watermark on preview canvas
  function updatePositionFromEvent(clientX, clientY) {
    const rect = overlayCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    posX = Math.max(0.05, Math.min(0.95, (clientX - rect.left) / rect.width));
    posY = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height));
    posReadout.textContent = `${Math.round(posX * 100)}%, ${Math.round(posY * 100)}%`;
    drawOverlayPreview();
  }

  overlayCanvas.addEventListener('pointerdown', (e) => {
    if (mainAction !== 'add' || layoutMode !== 'single' || !pdfJsDoc) return;
    isDragging = true;
    overlayCanvas.setPointerCapture(e.pointerId);
    updatePositionFromEvent(e.clientX, e.clientY);
  });
  overlayCanvas.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    updatePositionFromEvent(e.clientX, e.clientY);
  });
  overlayCanvas.addEventListener('pointerup', () => { isDragging = false; });
  overlayCanvas.addEventListener('pointercancel', () => { isDragging = false; });

  centerPosBtn.addEventListener('click', () => {
    posX = 0.5;
    posY = 0.5;
    posReadout.textContent = '50%, 50%';
    drawOverlayPreview();
  });

  // Main action tabs (Add vs Remove)
  document.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mainAction = btn.dataset.action;
      document.querySelectorAll('[data-action]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      addPanel.hidden = mainAction !== 'add';
      removePanel.hidden = mainAction !== 'remove';
      previewHint.textContent = mainAction === 'add'
        ? (layoutMode === 'single' ? 'Drag anywhere on the preview to position your single watermark.' : 'Tiled diagonal watermark preview.')
        : 'Preview of the uploaded PDF.';
      drawOverlayPreview();
    });
  });

  // Layout tabs (Single vs Many Diagonally)
  document.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      layoutMode = btn.dataset.layout;
      document.querySelectorAll('[data-layout]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      shapeGroup.hidden = layoutMode !== 'single';
      posGroup.hidden = layoutMode !== 'single';
      previewHint.textContent = layoutMode === 'single'
        ? 'Drag anywhere on the preview to position your single watermark.'
        : 'Many watermarks will be tiled diagonally across every page.';
      drawOverlayPreview();
    });
  });

  // Shape tabs (Diagonal, Horizontal, Vertical)
  document.querySelectorAll('[data-shape]').forEach((btn) => {
    btn.addEventListener('click', () => {
      shapeMode = btn.dataset.shape;
      document.querySelectorAll('[data-shape]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      drawOverlayPreview();
    });
  });

  [wmText, wmFont, wmStyle].forEach((el) => el.addEventListener('input', drawOverlayPreview));
  wmSize.addEventListener('input', () => {
    wmSizeVal.textContent = `${wmSize.value} pt`;
    drawOverlayPreview();
  });
  wmOpacity.addEventListener('input', () => {
    wmOpacityVal.textContent = `${wmOpacity.value}%`;
    drawOverlayPreview();
  });
  wmColor.addEventListener('input', () => {
    wmColorHex.textContent = wmColor.value.toUpperCase();
    drawOverlayPreview();
  });

  function hexToRgbNorm(hex) {
    const clean = (hex || '#888888').replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return { r, g, b };
  }

  function pickStandardFont(StandardFonts) {
    const fam = wmFont.value;
    const st = wmStyle.value;
    if (fam === 'TimesRoman') {
      if (st === 'bold') return StandardFonts.TimesRomanBold;
      if (st === 'italic') return StandardFonts.TimesRomanItalic;
      if (st === 'bolditalic') return StandardFonts.TimesRomanBoldItalic;
      return StandardFonts.TimesRoman;
    }
    if (fam === 'Courier') {
      if (st === 'bold') return StandardFonts.CourierBold;
      if (st === 'italic') return StandardFonts.CourierOblique;
      if (st === 'bolditalic') return StandardFonts.CourierBoldOblique;
      return StandardFonts.Courier;
    }
    if (st === 'bold') return StandardFonts.HelveticaBold;
    if (st === 'italic') return StandardFonts.HelveticaOblique;
    if (st === 'bolditalic') return StandardFonts.HelveticaBoldOblique;
    return StandardFonts.Helvetica;
  }

  // ADD WATERMARK & DOWNLOAD
  applyAddBtn.addEventListener('click', async () => {
    if (!pdfBytes) return;
    const text = wmText.value.trim();
    if (!text) {
      showWarn(addWarnMsg, 'Please enter watermark text.');
      return;
    }

    showWarn(addWarnMsg, '');
    applyAddBtn.disabled = true;
    addStatusMsg.textContent = 'Applying watermark to all pages…';

    try {
      const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
      const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const font = await pdfDoc.embedFont(pickStandardFont(StandardFonts));
      const size = parseInt(wmSize.value, 10) || 48;
      const opacity = (parseInt(wmOpacity.value, 10) || 30) / 100;
      const { r, g, b } = hexToRgbNorm(wmColor.value);
      const color = rgb(r, g, b);

      // PDF-lib rotates counter-clockwise for positive degrees, whereas Canvas rotates clockwise
      const pdfAngleDeg = -getRotationDeg();
      const rad = (pdfAngleDeg * Math.PI) / 180;
      const textW = font.widthOfTextAtSize(text, size);
      const textH = font.heightAtSize(size);

      const pages = pdfDoc.getPages();
      for (const page of pages) {
        const { width, height } = page.getSize();

        if (layoutMode === 'tiled') {
          const stepX = Math.max(size * 3.2, width / 3);
          const stepY = Math.max(size * 2.6, height / 4);
          for (let y = -height * 0.15; y <= height * 1.15; y += stepY) {
            for (let x = -width * 0.15; x <= width * 1.15; x += stepX) {
              const dx = (textW / 2) * Math.cos(rad) - (textH / 3) * Math.sin(rad);
              const dy = (textW / 2) * Math.sin(rad) + (textH / 3) * Math.cos(rad);
              page.drawText(text, {
                x: x - dx,
                y: y - dy,
                size,
                font,
                color,
                opacity,
                rotate: degrees(pdfAngleDeg)
              });
            }
          }
        } else {
          const cx = posX * width;
          const cy = (1 - posY) * height; // PDF Y starts from bottom
          const dx = (textW / 2) * Math.cos(rad) - (textH / 3) * Math.sin(rad);
          const dy = (textW / 2) * Math.sin(rad) + (textH / 3) * Math.cos(rad);
          page.drawText(text, {
            x: cx - dx,
            y: cy - dy,
            size,
            font,
            color,
            opacity,
            rotate: degrees(pdfAngleDeg)
          });
        }
      }

      const outBytes = await pdfDoc.save();
      const outName = `${pdfBaseName}-watermarked.pdf`;
      triggerDownload(new Blob([outBytes], { type: 'application/pdf' }), outName);
      addStatusMsg.textContent = `Downloaded "${outName}" (${pages.length} ${pages.length === 1 ? 'page' : 'pages'}).`;
    } catch (err) {
      showWarn(addWarnMsg, `Failed to add watermark: ${err.message || 'Error processing PDF.'}`);
      addStatusMsg.textContent = '';
    } finally {
      applyAddBtn.disabled = false;
    }
  });

  // REMOVE WATERMARK & DOWNLOAD
  function getTranslucentGsNames(page, PDFName, PDFDict, PDFNumber) {
    const names = new Set();
    try {
      const resources = page.node.Resources();
      if (!resources) return names;
      const extGs = resources.lookup(PDFName.of('ExtGState'));
      if (!(extGs instanceof PDFDict)) return names;
      for (const [key, val] of extGs.entries()) {
        const gs = page.node.context.lookup(val);
        if (gs instanceof PDFDict) {
          const ca = gs.get(PDFName.of('ca'));
          const CA = gs.get(PDFName.of('CA'));
          const caNum = ca instanceof PDFNumber ? ca.asNumber() : 1;
          const CANum = CA instanceof PDFNumber ? CA.asNumber() : 1;
          if (caNum < 0.85 || CANum < 0.85) {
            names.add(key.asString().replace(/^\//, ''));
          }
        }
      }
    } catch (_) {
      // Ignore malformed ExtGState
    }
    return names;
  }

  function stripWatermarkFromStreamText(streamStr, translucentGsNames, targetText) {
    let cleaned = streamStr;
    const escapedTarget = targetText
      ? targetText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      : '';

    // 1. Remove explicit /Artifact << /Subtype /Watermark >> ... EMC blocks
    cleaned = cleaned.replace(/\/Artifact\s*<<[\s\S]*?\/Subtype\s*\/Watermark[\s\S]*?>>\s*BDC[\s\S]*?EMC/gi, '');

    // 2. Remove q ... Q blocks that set a translucent ExtGState (/GSx gs) or contain target text
    cleaned = cleaned.replace(/q\b[\s\S]*?\bQ\b/g, (block) => {
      if (escapedTarget && new RegExp(escapedTarget, 'i').test(block)) {
        return '';
      }
      for (const gsName of translucentGsNames) {
        if (new RegExp(`\\/${gsName}\\s+gs\\b`).test(block) && /\b(Tj|TJ|Do)\b/.test(block)) {
          return '';
        }
      }
      return block;
    });

    // 3. Remove BT ... ET text blocks that are rotated (non-zero b/c in Tm) or match target text
    cleaned = cleaned.replace(/BT\b[\s\S]*?\bET\b/g, (block) => {
      if (escapedTarget && new RegExp(escapedTarget, 'i').test(block)) {
        return '';
      }
      if (!escapedTarget) {
        const tmMatch = block.match(/([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s+[-+]?\d*\.?\d+\s+[-+]?\d*\.?\d+\s+Tm/);
        if (tmMatch) {
          const bVal = Math.abs(parseFloat(tmMatch[2]));
          const cVal = Math.abs(parseFloat(tmMatch[3]));
          if (bVal > 0.05 || cVal > 0.05) {
            return '';
          }
        }
      }
      return block;
    });

    return cleaned;
  }

  applyRemoveBtn.addEventListener('click', async () => {
    if (!pdfBytes) return;
    showWarn(removeWarnMsg, '');
    applyRemoveBtn.disabled = true;
    removeStatusMsg.textContent = 'Scanning & removing watermarks…';

    try {
      const {
        PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber,
        PDFRawStream, decodePDFRawStream
      } = window.PDFLib;

      const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const targetText = removeTargetText.value.trim();
      const stripAnnots = removeAnnotationsChk.checked;
      const stripStream = removeTranslucentChk.checked;

      let removedCount = 0;

      // Remove Watermark Optional Content Groups (OCGs) if enabled
      if (stripAnnots) {
        try {
          const ocProps = pdfDoc.catalog.lookup(PDFName.of('OCProperties'));
          if (ocProps instanceof PDFDict) {
            const ocgs = ocProps.lookup(PDFName.of('OCGs'));
            if (ocgs instanceof PDFArray) {
              for (let i = ocgs.size() - 1; i >= 0; i--) {
                const ocg = pdfDoc.context.lookup(ocgs.get(i));
                if (ocg instanceof PDFDict) {
                  const nameObj = ocg.get(PDFName.of('Name'));
                  const nameStr = nameObj ? nameObj.toString() : '';
                  if (/watermark/i.test(nameStr)) {
                    ocgs.remove(i);
                    removedCount++;
                  }
                }
              }
            }
          }
        } catch (_) {
          // Ignore OCProperties errors
        }
      }

      const pages = pdfDoc.getPages();
      for (const page of pages) {
        // 1. Remove Watermark / Stamp annotations
        if (stripAnnots) {
          const annots = page.node.Annots();
          if (annots instanceof PDFArray) {
            for (let i = annots.size() - 1; i >= 0; i--) {
              const annot = pdfDoc.context.lookup(annots.get(i));
              if (annot instanceof PDFDict) {
                const sub = annot.get(PDFName.of('Subtype'));
                const nm = annot.get(PDFName.of('NM'));
                const subStr = sub ? sub.toString() : '';
                const nmStr = nm ? nm.toString() : '';
                if (/\/(Watermark|Stamp)\b/i.test(subStr) || /watermark/i.test(nmStr)) {
                  annots.remove(i);
                  removedCount++;
                }
              }
            }
          }
        }

        // 2. Clean translucent / rotated / target watermark operators from page content streams
        if (stripStream || targetText) {
          const translucentGs = stripStream
            ? getTranslucentGsNames(page, PDFName, PDFDict, PDFNumber)
            : new Set();

          const contentsRef = page.node.get(PDFName.of('Contents'));
          const streamRefs = contentsRef instanceof PDFArray
            ? contentsRef.asArray()
            : contentsRef ? [contentsRef] : [];

          for (const ref of streamRefs) {
            const stream = pdfDoc.context.lookup(ref);
            if (!(stream instanceof PDFRawStream)) continue;
            const decodedBytes = decodePDFRawStream(stream).decode();
            const originalStr = new TextDecoder('latin1').decode(decodedBytes);
            const cleanedStr = stripWatermarkFromStreamText(originalStr, translucentGs, targetText);

            if (cleanedStr !== originalStr) {
              removedCount++;
              const newStream = pdfDoc.context.flateStream(cleanedStr);
              pdfDoc.context.assign(ref, newStream);
            }
          }
        }
      }

      const outBytes = await pdfDoc.save();
      const outName = `${pdfBaseName}-no-watermark.pdf`;
      triggerDownload(new Blob([outBytes], { type: 'application/pdf' }), outName);

      // Refresh preview with cleaned PDF
      pdfBytes = outBytes.slice(0);
      pdfJsDoc = await window.pdfjsLib.getDocument({ data: outBytes }).promise;
      await renderPreviewPage(currentPage);

      removeStatusMsg.textContent = removedCount > 0
        ? `Cleaned watermark elements & downloaded "${outName}".`
        : `Downloaded "${outName}" (no matching watermark operators found; try entering the exact watermark text above).`;
    } catch (err) {
      showWarn(removeWarnMsg, `Failed to remove watermark: ${err.message || 'Error processing PDF.'}`);
      removeStatusMsg.textContent = '';
    } finally {
      applyRemoveBtn.disabled = false;
    }
  });
})();
