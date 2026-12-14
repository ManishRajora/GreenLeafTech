(() => {
  const $ = (id) => document.getElementById(id);

  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const fileBar = $('fileBar');
  const fileNameEl = $('fileName');
  const fileSizeEl = $('fileSize');
  const changeFileBtn = $('changeFileBtn');
  const statusMsg = $('statusMsg');
  const warnMsg = $('warnMsg');
  const convertBtn = $('convertBtn');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  let selectedFile = null;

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

  function selectFile(file) {
    showWarn('');
    statusMsg.textContent = '';

    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      showWarn('Please choose a valid .pdf file.');
      return;
    }

    selectedFile = file;
    dropzone.hidden = true;
    fileBar.hidden = false;
    fileNameEl.textContent = file.name;
    fileSizeEl.textContent = formatBytes(file.size);
    convertBtn.disabled = false;
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  changeFileBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      selectFile(e.target.files[0]);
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
    if (file) selectFile(file);
  });

  function sanitizeXmlText(str) {
    return (str || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }

  function toHexByte(v) {
    const n = Math.max(0, Math.min(255, Math.round(v)));
    return n.toString(16).padStart(2, '0').toUpperCase();
  }

  function parseRgbArgs(args) {
    if (!args || !args.length) return null;
    if (typeof args[0] === 'string') {
      const m = args[0].match(/^#?([0-9a-f]{6})$/i);
      return m ? m[1].toUpperCase() : null;
    }
    if (args.length >= 3) {
      const maxVal = Math.max(args[0], args[1], args[2]);
      const scale = maxVal <= 1 ? 255 : 1;
      return `${toHexByte(args[0] * scale)}${toHexByte(args[1] * scale)}${toHexByte(args[2] * scale)}`;
    }
    return null;
  }

  function cmykToHex(c, m, y, k) {
    const r = 255 * (1 - c) * (1 - k);
    const g = 255 * (1 - m) * (1 - k);
    const b = 255 * (1 - y) * (1 - k);
    return `${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  }

  // Extract clean real font family name from PDF font descriptor
  function resolveFontName(page, fontId, styleFont) {
    let raw = '';
    try {
      if (page.commonObjs && page.commonObjs.has(fontId)) {
        const fontObj = page.commonObjs.get(fontId);
        raw = (fontObj && fontObj.name) || '';
      }
    } catch (_) {
      raw = '';
    }
    const combined = `${raw} ${styleFont || ''}`.trim();
    const cleaned = raw
      .replace(/^[A-Z]{6}\+/, '')
      .replace(/[-_,](Bold|Italic|Oblique|Regular|Medium|SemiBold|Light|Black|MT|PS|PSMT).*$/i, '')
      .replace(/(PSMT|MT)$/i, '')
      .trim();

    return {
      family: cleaned || mapFallbackFont(combined),
      isBold: /bold|black|heavy|semibold|demi/i.test(combined),
      isItalic: /italic|oblique/i.test(combined)
    };
  }

  function mapFallbackFont(fontTag) {
    if (/courier|mono|consolas|code/i.test(fontTag)) return 'Courier New';
    if (/times|georgia|garamond|cambria|serif/i.test(fontTag) && !/sans/i.test(fontTag)) {
      return 'Times New Roman';
    }
    if (/arial|helvetica/i.test(fontTag)) return 'Arial';
    return 'Calibri';
  }

  // Walk PDF operator list to capture text fill colors and horizontal divider lines
  function extractVisualMetadata(opList, OPS) {
    const stateStack = [];
    let state = { fill: '000000', stroke: '000000', ctm: [1, 0, 0, 1, 0, 0] };
    const textColors = [];
    const hLines = []; // { y, color, minX, maxX }

    function mulMatrix(m1, m2) {
      return [
        m1[0] * m2[0] + m1[2] * m2[1],
        m1[1] * m2[0] + m1[3] * m2[1],
        m1[0] * m2[2] + m1[2] * m2[3],
        m1[1] * m2[2] + m1[3] * m2[3],
        m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
        m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
      ];
    }

    function applyPt(m, x, y) {
      return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    }

    let pathPts = [];
    let lastRect = null;

    const fnArr = opList.fnArray || [];
    const argsArr = opList.argsArray || [];

    for (let i = 0; i < fnArr.length; i++) {
      const fn = fnArr[i];
      const args = argsArr[i];

      if (fn === OPS.save) {
        stateStack.push({ ...state, ctm: [...state.ctm] });
      } else if (fn === OPS.restore) {
        if (stateStack.length) state = stateStack.pop();
      } else if (fn === OPS.transform && args && args.length >= 6) {
        state.ctm = mulMatrix(state.ctm, args);
      } else if (fn === OPS.setFillRGBColor) {
        const hex = parseRgbArgs(args);
        if (hex) state.fill = hex;
      } else if (fn === OPS.setStrokeRGBColor) {
        const hex = parseRgbArgs(args);
        if (hex) state.stroke = hex;
      } else if (fn === OPS.setFillGray && args && args.length) {
        const b = toHexByte(args[0] * 255);
        state.fill = `${b}${b}${b}`;
      } else if (fn === OPS.setStrokeGray && args && args.length) {
        const b = toHexByte(args[0] * 255);
        state.stroke = `${b}${b}${b}`;
      } else if (fn === OPS.setFillCMYKColor && args && args.length >= 4) {
        state.fill = cmykToHex(args[0], args[1], args[2], args[3]);
      } else if (fn === OPS.setStrokeCMYKColor && args && args.length >= 4) {
        state.stroke = cmykToHex(args[0], args[1], args[2], args[3]);
      } else if (
        fn === OPS.showText ||
        fn === OPS.showSpacedText ||
        fn === OPS.nextLineShowText ||
        fn === OPS.nextLineSetSpacingShowText
      ) {
        const glyphs = Array.isArray(args && args[0]) ? args[0] : [];
        let txt = '';
        for (const g of glyphs) {
          if (g && typeof g === 'object' && g.unicode) txt += g.unicode;
        }
        if (txt.trim()) {
          textColors.push({ text: txt.trim(), color: state.fill });
        }
      } else if (fn === OPS.constructPath && args && args.length >= 2) {
        const ops = args[0] || [];
        const coords = args[1] || [];
        let ci = 0;
        pathPts = [];
        lastRect = null;
        for (const op of ops) {
          if (op === OPS.moveTo || op === OPS.lineTo) {
            pathPts.push(applyPt(state.ctm, coords[ci], coords[ci + 1]));
            ci += 2;
          } else if (op === OPS.curveTo) {
            ci += 6;
          } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
            ci += 4;
          } else if (op === OPS.rectangle) {
            const [x, y, w, h] = [coords[ci], coords[ci + 1], coords[ci + 2], coords[ci + 3]];
            const p1 = applyPt(state.ctm, x, y);
            const p2 = applyPt(state.ctm, x + w, y + h);
            lastRect = {
              minX: Math.min(p1[0], p2[0]),
              maxX: Math.max(p1[0], p2[0]),
              minY: Math.min(p1[1], p2[1]),
              maxY: Math.max(p1[1], p2[1])
            };
            ci += 4;
          }
        }
      } else if (fn === OPS.fill || fn === OPS.eoFill || fn === OPS.fillStroke || fn === OPS.eoFillStroke) {
        if (lastRect) {
          const h = lastRect.maxY - lastRect.minY;
          const w = lastRect.maxX - lastRect.minX;
          if (h > 0 && h <= 4 && w >= 40 && state.fill !== 'FFFFFF') {
            hLines.push({
              y: (lastRect.minY + lastRect.maxY) / 2,
              color: state.fill,
              minX: lastRect.minX,
              maxX: lastRect.maxX
            });
          }
        }
        lastRect = null;
        pathPts = [];
      } else if (fn === OPS.stroke || fn === OPS.closeStroke) {
        if (pathPts.length === 2) {
          const [p1, p2] = pathPts;
          const dy = Math.abs(p1[1] - p2[1]);
          const dx = Math.abs(p1[0] - p2[0]);
          if (dy <= 1.5 && dx >= 40 && state.stroke !== 'FFFFFF') {
            hLines.push({
              y: (p1[1] + p2[1]) / 2,
              color: state.stroke,
              minX: Math.min(p1[0], p2[0]),
              maxX: Math.max(p1[0], p2[0])
            });
          }
        }
        lastRect = null;
        pathPts = [];
      }
    }

    return { textColors, hLines };
  }

  function median(nums) {
    if (!nums.length) return 11;
    const sorted = [...nums].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  const LIST_START_RE = /^([•●◦▪▫–—\-*]|\d+[.)]|[a-zA-Z][.)])\s+/;

  // Build Word paragraphs preserving fonts, RGB colors, horizontal rules, indents, tabs & spacing
  function buildPageParagraphs(page, tc, visualMeta, pageWidth, pageHeight, docxLib) {
    const { Paragraph, TextRun, HeadingLevel, AlignmentType, TabStopType, BorderStyle } = docxLib;

    let colorCursor = 0;
    const colorEntries = visualMeta.textColors || [];

    function matchColor(str) {
      const needle = str.trim();
      if (!needle) return '000000';
      for (let probe = colorCursor; probe < Math.min(colorCursor + 8, colorEntries.length); probe++) {
        if (colorEntries[probe].text.includes(needle) || needle.includes(colorEntries[probe].text)) {
          colorCursor = probe;
          return colorEntries[probe].color;
        }
      }
      return colorEntries[colorCursor] ? colorEntries[colorCursor].color : '000000';
    }

    const rawItems = (tc.items || [])
      .map((it) => {
        const cleanStr = sanitizeXmlText(it.str);
        if (!cleanStr || !cleanStr.trim()) return null;
        const fontSize = Math.max(6, Math.min(72, Math.hypot(it.transform[0], it.transform[1]) || 11));
        const style = tc.styles && tc.styles[it.fontName];
        const fontInfo = resolveFontName(page, it.fontName, style && style.fontFamily);
        const color = matchColor(cleanStr);

        return {
          str: cleanStr,
          x: it.transform[4],
          y: it.transform[5],
          width: it.width || 0,
          fontSize,
          fontFamily: fontInfo.family,
          bold: fontInfo.isBold,
          italics: fontInfo.isItalic,
          color
        };
      })
      .filter(Boolean);

    if (!rawItems.length) {
      return { paragraphs: [], leftMarginTwips: 900, topMarginTwips: 720 };
    }

    const bodySize = median(rawItems.map((i) => i.fontSize));
    const pageLeftX = Math.min(...rawItems.map((i) => i.x));
    const pageTopY = Math.max(...rawItems.map((i) => i.y + i.fontSize));

    const leftMarginTwips = Math.max(360, Math.min(2160, Math.round(pageLeftX * 20)));
    const topMarginTwips = Math.max(360, Math.min(2160, Math.round((pageHeight - pageTopY) * 20)));

    rawItems.sort((a, b) => (b.y - a.y) || (a.x - b.x));

    // Cluster items into visual lines
    const lines = [];
    for (const item of rawItems) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(item.y - lastLine.y) <= Math.max(lastLine.fontSize, item.fontSize) * 0.45) {
        lastLine.items.push(item);
        lastLine.fontSize = Math.max(lastLine.fontSize, item.fontSize);
      } else {
        lines.push({ y: item.y, fontSize: item.fontSize, items: [item] });
      }
    }

    lines.forEach((line) => {
      line.items.sort((a, b) => a.x - b.x);
      line.minX = line.items[0].x;
      const last = line.items[line.items.length - 1];
      line.maxX = last.x + last.width;
      line.text = line.items.map((i) => i.str).join(' ').trim();

      // Detect if line has wide horizontal tab gaps (e.g. left title + right date)
      line.hasTabs = false;
      for (let i = 1; i < line.items.length; i++) {
        const prev = line.items[i - 1];
        const curr = line.items[i];
        if (curr.x - (prev.x + prev.width) > line.fontSize * 2.2) {
          line.hasTabs = true;
          break;
        }
      }
    });

    // Attach horizontal divider lines to the line immediately above them
    const hLines = [...(visualMeta.hLines || [])];
    const lineBorderMap = new Map();
    for (const hl of hLines) {
      let bestLineIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < lines.length; i++) {
        const dist = lines[i].y - hl.y;
        if (dist >= -2 && dist <= lines[i].fontSize * 1.4 && dist < bestDist) {
          bestDist = dist;
          bestLineIdx = i;
        }
      }
      if (bestLineIdx >= 0) {
        lineBorderMap.set(bestLineIdx, hl.color);
      }
    }

    // Group lines into editable paragraphs
    const paraGroups = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const prev = lines[i - 1];
      const isHeading = line.fontSize >= bodySize * 1.25;
      const prevIsHeading = prev ? prev.fontSize >= bodySize * 1.25 : false;
      const verticalGap = prev ? prev.y - line.y : 0;
      const maxGap = line.fontSize * 1.55;
      const startsList = LIST_START_RE.test(line.text);
      const fontJump = prev ? Math.abs(line.fontSize - prev.fontSize) > 2 : false;
      const prevHasBorder = prev ? lineBorderMap.has(i - 1) : false;
      const hasBorder = lineBorderMap.has(i);

      if (
        !prev ||
        isHeading !== prevIsHeading ||
        verticalGap > maxGap ||
        startsList ||
        fontJump ||
        line.hasTabs ||
        prev.hasTabs ||
        prevHasBorder ||
        hasBorder
      ) {
        const gapBeforePt = prev ? Math.max(0, verticalGap - line.fontSize * 1.15) : 0;
        paraGroups.push({
          fontSize: line.fontSize,
          isHeading,
          minX: line.minX,
          maxX: line.maxX,
          gapBeforePt,
          borderColor: lineBorderMap.get(i) || null,
          lines: [line]
        });
      } else {
        const g = paraGroups[paraGroups.length - 1];
        g.lines.push(line);
        g.minX = Math.min(g.minX, line.minX);
        g.maxX = Math.max(g.maxX, line.maxX);
      }
    }

    const paragraphs = paraGroups.map((group) => {
      const runs = [];
      const tabStops = [];

      group.lines.forEach((line, lIdx) => {
        if (lIdx > 0) {
          runs.push(new TextRun({ text: ' ', size: Math.round(group.fontSize * 2) }));
        }
        line.items.forEach((item, iIdx) => {
          const prevItem = line.items[iIdx - 1];
          let prefix = '';
          if (prevItem) {
            const gap = item.x - (prevItem.x + prevItem.width);
            if (gap > item.fontSize * 2.2) {
              prefix = '\t';
              const tabPosTwips = Math.max(720, Math.round((item.x - pageLeftX) * 20));
              tabStops.push({ type: TabStopType.LEFT, position: tabPosTwips });
            } else if (
              gap > item.fontSize * 0.15 &&
              !prevItem.str.endsWith(' ') &&
              !item.str.startsWith(' ')
            ) {
              prefix = ' ';
            }
          }

          runs.push(
            new TextRun({
              text: prefix + item.str,
              bold: item.bold,
              italics: item.italics,
              font: item.fontFamily,
              color: item.color || '000000',
              size: Math.round(item.fontSize * 2)
            })
          );
        });
      });

      const indentLeftTwips = Math.max(0, Math.round((group.minX - pageLeftX) * 20));
      const beforeTwips = Math.min(1440, Math.round(group.gapBeforePt * 20));

      const opts = {
        children: runs,
        spacing: {
          before: beforeTwips,
          after: group.borderColor ? 120 : 80,
          line: 264
        }
      };

      if (indentLeftTwips > 40) {
        opts.indent = { left: indentLeftTwips };
      }

      if (tabStops.length) {
        opts.tabStops = tabStops;
      }

      if (group.borderColor) {
        opts.border = {
          bottom: {
            color: group.borderColor,
            space: 4,
            style: BorderStyle.SINGLE,
            size: 6
          }
        };
      }

      const lineCenter = (group.minX + group.maxX) / 2;
      const groupWidth = group.maxX - group.minX;
      if (
        !tabStops.length &&
        pageWidth > 0 &&
        group.lines.length <= 2 &&
        groupWidth < pageWidth * 0.72 &&
        Math.abs(lineCenter - pageWidth / 2) < pageWidth * 0.06
      ) {
        opts.alignment = AlignmentType.CENTER;
      }

      if (group.isHeading) {
        opts.heading = group.fontSize >= bodySize * 1.55
          ? HeadingLevel.HEADING_1
          : HeadingLevel.HEADING_2;
      }

      return new Paragraph(opts);
    });

    return { paragraphs, leftMarginTwips, topMarginTwips };
  }

  // Fallback for scanned PDF pages without selectable text: embed page image
  async function renderScannedPageParagraph(page, docxLib) {
    const { Paragraph, ImageRun } = docxLib;
    const viewport = page.getViewport({ scale: 1.75 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;

    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
    const bytes = new Uint8Array(await blob.arrayBuffer());

    const maxW = 580;
    const scale = Math.min(1, maxW / canvas.width);
    const imgW = Math.round(canvas.width * scale);
    const imgH = Math.round(canvas.height * scale);

    return new Paragraph({
      children: [
        new ImageRun({
          data: bytes,
          transformation: { width: imgW, height: imgH },
          type: 'jpg'
        })
      ]
    });
  }

  convertBtn.addEventListener('click', async () => {
    if (!selectedFile) return;

    if (!window.pdfjsLib || !window.docx) {
      showWarn('Conversion libraries failed to load. Please check your internet connection and reload.');
      return;
    }

    showWarn('');
    convertBtn.disabled = true;
    statusMsg.textContent = 'Reading PDF pages…';

    try {
      const buffer = await selectedFile.arrayBuffer();
      const pdfDoc = await window.pdfjsLib.getDocument({ data: buffer }).promise;
      const total = pdfDoc.numPages;
      const { Document, Packer, Paragraph, PageBreak } = window.docx;

      const docChildren = [];
      let editableParaCount = 0;
      let pageWidthTwips = 11906;
      let pageHeightTwips = 16838;
      let leftMarginTwips = 900;
      let topMarginTwips = 720;

      for (let num = 1; num <= total; num++) {
        statusMsg.textContent = `Extracting colors, fonts & layout from page ${num} of ${total}…`;
        const page = await pdfDoc.getPage(num);
        const vp = page.getViewport({ scale: 1 });

        if (num === 1) {
          pageWidthTwips = Math.round(vp.width * 20);
          pageHeightTwips = Math.round(vp.height * 20);
        } else {
          docChildren.push(new Paragraph({ children: [new PageBreak()] }));
        }

        const opList = await page.getOperatorList();
        const visualMeta = extractVisualMetadata(opList, window.pdfjsLib.OPS);
        const tc = await page.getTextContent();
        const built = buildPageParagraphs(page, tc, visualMeta, vp.width, vp.height, window.docx);

        if (num === 1 && built.paragraphs.length > 0) {
          leftMarginTwips = built.leftMarginTwips;
          topMarginTwips = built.topMarginTwips;
        }

        if (built.paragraphs.length > 0) {
          editableParaCount += built.paragraphs.length;
          docChildren.push(...built.paragraphs);
        } else {
          docChildren.push(await renderScannedPageParagraph(page, window.docx));
        }
      }

      statusMsg.textContent = 'Building editable Word (.docx) file…';
      const doc = new Document({
        sections: [
          {
            properties: {
              page: {
                size: { width: pageWidthTwips, height: pageHeightTwips },
                margin: {
                  top: topMarginTwips,
                  bottom: topMarginTwips,
                  left: leftMarginTwips,
                  right: leftMarginTwips
                }
              }
            },
            children: docChildren
          }
        ]
      });

      const outBlob = await Packer.toBlob(doc);
      const outName = selectedFile.name.replace(/\.pdf$/i, '') + '.docx';

      const url = URL.createObjectURL(outBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      statusMsg.textContent = editableParaCount > 0
        ? `Downloaded "${outName}" (${total} ${total === 1 ? 'page' : 'pages'} · ${editableParaCount} editable paragraphs).`
        : `Downloaded "${outName}" (${total} ${total === 1 ? 'page' : 'pages'} · scanned image fallback).`;
    } catch (err) {
      showWarn(`Could not convert PDF: ${err.message || 'Invalid or password-protected PDF.'}`);
      statusMsg.textContent = '';
    } finally {
      convertBtn.disabled = false;
    }
  });
})();
