(() => {
  const $ = (id) => document.getElementById(id);
  let mode = 'play';
  let unit = 'px';
  let fmt = 'png';
  let logo = null;
  let current = '';
  let q = null;
  let scanTimer = 0;

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  /* ---------- remember settings ---------- */
  const store = {
    get(k) { try { return localStorage.getItem('glt-qr3.' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('glt-qr3.' + k, v); } catch (e) {} }
  };

  const fields = [
    'pkg', 'upiId', 'upiName', 'upiAmt', 'upiNote', 'url', 'waNum', 'waMsg', 'txt',
    'dot', 'eye', 'fg', 'eyeCol', 'bgc', 'ecl', 'lsize', 'lbg',
    'frame', 'frameCol', 'frameTxt', 'px', 'pw', 'pu', 'dpi', 'margin'
  ];

  fields.forEach((f) => {
    const el = $(f);
    const def = el.value;
    const v = store.get(f);
    if (v !== null) el.value = v;
    if (el.tagName === 'SELECT' && el.value === '') el.value = def;
  });

  mode = store.get('mode') || mode;
  unit = store.get('unit') || unit;
  fmt = store.get('fmt') || fmt;

  /* ---------- validation & payload ---------- */
  function validateAndBuildPayload() {
    if (mode === 'play') {
      let p = $('pkg').value.trim();
      const m = p.match(/[?&]id=([\w.]+)/);
      if (m) p = m[1];
      if (!p) return { value: '', error: '' };
      if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(p)) {
        return { value: '', error: 'Enter a valid Play Store package name (e.g. com.company.app) or Play Store URL.' };
      }
      return { value: 'https://play.google.com/store/apps/details?id=' + p, error: '' };
    }

    if (mode === 'upi') {
      const id = $('upiId').value.trim();
      if (!id) return { value: '', error: '' };
      if (!/^[\w.\-]+@[a-zA-Z0-9.\-]{2,}$/.test(id)) {
        return { value: '', error: 'UPI ID looks invalid — it should be like name@bank.' };
      }
      const amtRaw = $('upiAmt').value.trim();
      if (amtRaw && (isNaN(parseFloat(amtRaw)) || parseFloat(amtRaw) <= 0)) {
        return { value: '', error: 'UPI amount must be greater than 0.' };
      }
      const enc = (s) => encodeURIComponent(s).replace(/%40/g, '@');
      let s = 'upi://pay?pa=' + enc(id);
      const n = $('upiName').value.trim();
      if (n) s += '&pn=' + enc(n);
      const a = parseFloat(amtRaw);
      if (a > 0) s += '&am=' + a.toFixed(2);
      s += '&cu=INR';
      const t = $('upiNote').value.trim();
      if (t) s += '&tn=' + enc(t);
      return { value: s, error: '' };
    }

    if (mode === 'url') {
      let u = $('url').value.trim();
      if (!u) return { value: '', error: '' };
      if (/\s/.test(u)) {
        return { value: '', error: 'Website URL cannot contain spaces.' };
      }
      if (!/^[a-z][\w+.-]*:\/\//i.test(u)) {
        u = 'https://' + u;
      }
      try {
        const parsed = new URL(u);
        const host = parsed.hostname;
        // Must have a valid domain with a TLD (at least 2 chars)
        if (!host || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(host)) {
          return { value: '', error: 'Enter a valid website domain (e.g. https://example.com).' };
        }
        return { value: parsed.href, error: '' };
      } catch (e) {
        return { value: '', error: 'Enter a valid website URL (e.g. https://example.com).' };
      }
    }

    if (mode === 'wa') {
      const n = $('waNum').value.replace(/\D/g, '');
      if (!n) return { value: '', error: '' };
      if (n.length < 7 || n.length > 15) {
        return { value: '', error: 'Enter a valid phone number with country code (7–15 digits).' };
      }
      const msg = $('waMsg').value.trim();
      return { value: 'https://wa.me/' + n + (msg ? '?text=' + encodeURIComponent(msg) : ''), error: '' };
    }

    const txt = $('txt').value;
    if (!txt.trim()) return { value: '', error: '' };
    return { value: txt, error: '' };
  }

  /* ---------- layout ---------- */
  const FONT = 'Arial, Helvetica, sans-serif';
  const measureCtx = document.createElement('canvas').getContext('2d');

  function layout() {
    const n = q.getModuleCount();
    const m = +$('margin').value;
    const T = n + 2 * m;
    const fg = $('fg').value;
    const eyeCol = $('eyeCol').value;
    const bg = $('bgc').value;
    const frame = $('frame').value;
    const ftxt = $('frameTxt').value.trim();
    const fcol = $('frameCol').value;
    const items = [];
    let W = T, H = T, ox = 0, oy = 0;
    const useFrame = frame !== 'none' && ftxt;
    const F = Math.max(5, T * 0.17), b = 1.2;

    if (useFrame && frame === 'label') { H = T + F * 0.85; }
    if (useFrame && frame === 'box') { W = T + 2 * b; H = T + 2 * b + F; ox = b; oy = b; }

    if (useFrame && frame === 'box') {
      items.push({ k: 'rect', x: 0, y: 0, w: W, h: H, r: 1.6, fill: fcol });
      items.push({ k: 'rect', x: ox, y: oy, w: T, h: T, r: 0.8, fill: bg });
    } else {
      items.push({ k: 'rect', x: 0, y: 0, w: W, h: H, r: 0, fill: bg });
    }

    const cx0 = ox + m, cy0 = oy + m;
    let hole = null;
    if (logo) {
      const ls = n * (+$('lsize').value) / 100, pad = 0.8, shape = $('lbg').value;
      const s = Math.min(ls / logo.width, ls / logo.height), lw = logo.width * s, lh = logo.height * s;
      const hx = (n - lw) / 2, hy = (n - lh) / 2;
      hole = { shape, x: hx - pad, y: hy - pad, w: lw + 2 * pad, h: lh + 2 * pad, lx: hx, ly: hy, lw, lh };
      if (shape === 'circle') {
        const d = Math.hypot(lw, lh) + 2 * pad * 0.6;
        hole.x = (n - d) / 2;
        hole.y = (n - d) / 2;
        hole.w = hole.h = d;
      }
    }

    const inHole = (r, c) => {
      if (!hole || hole.shape === 'none') return false;
      const px = c + 0.5, py = r + 0.5;
      if (hole.shape === 'circle') {
        const R = hole.w / 2;
        return Math.hypot(px - (hole.x + R), py - (hole.y + R)) < R;
      }
      return px > hole.x && px < hole.x + hole.w && py > hole.y && py < hole.y + hole.h;
    };

    const isEye = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

    const dot = $('dot').value;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!q.isDark(r, c) || isEye(r, c) || inHole(r, c)) continue;
        const x = cx0 + c, y = cy0 + r;
        if (dot === 'dots') items.push({ k: 'rect', x: x + 0.08, y: y + 0.08, w: 0.84, h: 0.84, r: 0.42, fill: fg });
        else if (dot === 'rounded') items.push({ k: 'rect', x: x + 0.04, y: y + 0.04, w: 0.92, h: 0.92, r: 0.3, fill: fg });
        else items.push({ k: 'rect', x, y, w: 1, h: 1, r: 0, fill: fg, sq: 1 });
      }
    }

    const eye = $('eye').value;
    const R = { square: [0, 0, 0], rounded: [2, 1.3, 0.8], circle: [3.5, 2.5, 1.5] }[eye];
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r, c]) => {
      const x = cx0 + c, y = cy0 + r;
      items.push({ k: 'rect', x, y, w: 7, h: 7, r: R[0], fill: eyeCol });
      items.push({ k: 'rect', x: x + 1, y: y + 1, w: 5, h: 5, r: R[1], fill: bg });
      items.push({ k: 'rect', x: x + 2, y: y + 2, w: 3, h: 3, r: R[2], fill: eyeCol });
    });

    if (hole) {
      if (hole.shape !== 'none') {
        const rr = hole.shape === 'circle' ? hole.w / 2 : hole.shape === 'rounded' ? 1 : 0;
        items.push({ k: 'rect', x: cx0 + hole.x, y: cy0 + hole.y, w: hole.w, h: hole.h, r: rr, fill: bg });
      }
      items.push({ k: 'img', x: cx0 + hole.lx, y: cy0 + hole.ly, w: hole.lw, h: hole.lh });
    }

    if (useFrame) {
      measureCtx.font = '700 100px ' + FONT;
      const w100 = measureCtx.measureText(ftxt).width / 100;
      const size = Math.min(F * 0.5, (W * 0.88) / w100);
      const ty = frame === 'box' ? oy + T + F / 2 + b / 2 : T + F * 0.32;
      items.push({ k: 'text', x: W / 2, y: ty, size, text: ftxt, fill: frame === 'box' ? bg : fcol });
    }

    return { W, H, items, n };
  }

  /* ---------- canvas & SVG renderers ---------- */
  function rrPath(x, y, w, h, r, ctx) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function toCanvas(L, pxW) {
    const s = pxW / L.W;
    const cw = Math.round(L.W * s);
    const ch = Math.round(L.H * s);
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const x = c.getContext('2d');
    for (const it of L.items) {
      if (it.k === 'rect') {
        x.fillStyle = it.fill;
        if (it.r === 0) {
          const x0 = Math.round(it.x * s), y0 = Math.round(it.y * s);
          x.fillRect(x0, y0, Math.round((it.x + it.w) * s) - x0, Math.round((it.y + it.h) * s) - y0);
        } else {
          rrPath(it.x * s, it.y * s, it.w * s, it.h * s, it.r * s, x);
          x.fill();
        }
      } else if (it.k === 'img') {
        x.drawImage(logo.img, it.x * s, it.y * s, it.w * s, it.h * s);
      } else if (it.k === 'text') {
        x.fillStyle = it.fill;
        x.font = '700 ' + (it.size * s) + 'px ' + FONT;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(it.text, it.x * s, it.y * s);
      }
    }
    return c;
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const col = (s) => s.replace(/[^#0-9a-f]/gi, '');

  function toSVG(L, pxW) {
    const f = (v) => +v.toFixed(3);
    const sq = {};
    const out = [];
    let at = -1;
    for (const it of L.items) {
      if (it.k === 'rect' && it.sq) {
        if (at < 0) { at = out.length; out.push(''); }
        (sq[it.fill] = sq[it.fill] || []).push('M' + f(it.x) + ' ' + f(it.y) + 'h1v1h-1z');
        continue;
      }
      if (it.k === 'rect') {
        out.push('<rect x="' + f(it.x) + '" y="' + f(it.y) + '" width="' + f(it.w) + '" height="' + f(it.h) + '"' + (it.r ? ' rx="' + f(Math.min(it.r, it.w / 2)) + '"' : '') + ' fill="' + col(it.fill) + '"/>');
      } else if (it.k === 'img') {
        out.push('<image x="' + f(it.x) + '" y="' + f(it.y) + '" width="' + f(it.w) + '" height="' + f(it.h) + '" href="' + logo.url + '"/>');
      } else if (it.k === 'text') {
        out.push('<text x="' + f(it.x) + '" y="' + f(it.y) + '" font-family="' + FONT + '" font-weight="700" font-size="' + f(it.size) + '" text-anchor="middle" dominant-baseline="central" fill="' + col(it.fill) + '">' + esc(it.text) + '</text>');
      }
    }
    if (at >= 0) out[at] = Object.keys(sq).map((c) => '<path fill="' + col(c) + '" d="' + sq[c].join('') + '"/>').join('');
    const pxH = Math.round(pxW * L.H / L.W);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + pxW + '" height="' + pxH + '" viewBox="0 0 ' + f(L.W) + ' ' + f(L.H) + '" shape-rendering="' + (Object.keys(sq).length ? 'crispEdges' : 'auto') + '">' + out.join('') + '</svg>';
  }

  function makePDF(jpegBytes, imgW, imgH, ptW, ptH) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let len = 0;
    const push = (p) => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); len += b.length; };
    const obj = (i, body) => { offsets[i] = len; push(i + ' 0 obj\n'); body(); push('\nendobj\n'); };
    push('%PDF-1.4\n');
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + ptW.toFixed(2) + ' ' + ptH.toFixed(2) + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'));
    obj(4, () => {
      push('<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.length + ' >>\nstream\n');
      push(jpegBytes);
      push('\nendstream');
    });
    const cs = 'q ' + ptW.toFixed(2) + ' 0 0 ' + ptH.toFixed(2) + ' 0 0 cm /Im0 Do Q';
    obj(5, () => push('<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream'));
    const xref = len;
    let x = 'xref\n0 6\n0000000000 65535 f \n';
    for (let i = 1; i <= 5; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    push(x + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }

  function outWidth() {
    if (unit === 'px') return Math.min(6000, Math.max(100, Math.round(+$('px').value || 1080)));
    const inch = (+$('pw').value || 5) / ($('pu').value === 'cm' ? 2.54 : 1);
    return Math.min(8000, Math.max(100, Math.round(inch * +$('dpi').value)));
  }

  function printPoints(L) {
    const wPx = outWidth(), dpi = unit === 'px' ? 300 : +$('dpi').value;
    const wPt = wPx / dpi * 72;
    return [wPt, wPt * L.H / L.W];
  }

  /* ---------- fixed scan test ---------- */
  function scanTest(L) {
    const el = $('scan');
    if (typeof window.jsQR !== 'function') {
      el.className = 'scan';
      el.textContent = 'Scan check unavailable';
      return;
    }
    try {
      const big = toCanvas(L, 720);
      let good = 0;
      let wrong = 0;
      for (const w of [260, 380, 540]) {
        const h = Math.round(w * big.height / big.width);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(big, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h);
        const res = window.jsQR(d.data, w, h, { inversionAttempts: 'attemptBoth' });
        if (res && res.data === current) good++;
        else if (res) wrong++;
      }

      if (wrong) {
        el.className = 'scan bad';
        el.textContent = '✗ Reads wrong text — change the design';
      } else if (good >= 2) {
        el.className = 'scan ok';
        el.textContent = '✓ Scans OK';
      } else if (good === 1) {
        el.className = 'scan bad';
        el.textContent = '⚠ Scans only sometimes — use more contrast or a smaller logo';
      } else {
        el.className = 'scan bad';
        el.textContent = '✗ Could not scan — use more contrast, a smaller logo or square dots';
      }
    } catch (e) {
      el.className = 'scan';
      el.textContent = 'Scan check unavailable';
    }
  }

  /* ---------- main render ---------- */
  let L = null;

  function clearPreview(statusText, isBad = false) {
    $('qrImg').removeAttribute('src');
    q = L = null;
    $('scan').className = isBad ? 'scan bad' : 'scan';
    $('scan').textContent = statusText;
    $('meta').textContent = '';
    $('downloadBtn').disabled = true;
    $('copyLink').disabled = true;
  }

  function render() {
    const { value, error } = validateAndBuildPayload();
    current = value;
    const warn = $('warn');
    $('lsizeV').textContent = $('lsize').value + '%';

    if (error) {
      warn.textContent = error;
      warn.hidden = false;
      $('cap').textContent = 'Fix the highlighted input to generate QR code';
      clearPreview('✗ Invalid input', true);
      return;
    }

    warn.hidden = true;
    $('cap').textContent = current || 'Fill in the details to make a QR code';

    if (!current) {
      clearPreview('Enter details to generate QR', false);
      return;
    }

    if (typeof window.qrcode !== 'function') {
      warn.textContent = 'QR library failed to load. Please reload.';
      warn.hidden = false;
      clearPreview('Unavailable', true);
      return;
    }

    try {
      window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
      q = window.qrcode(0, logo ? 'H' : $('ecl').value);
      q.addData(current, 'Byte');
      q.make();
    } catch (e) {
      warn.textContent = 'This is too long for one QR code. Please shorten it.';
      warn.hidden = false;
      clearPreview('✗ Too long', true);
      return;
    }

    L = layout();
    $('qrImg').src = toCanvas(L, 760).toDataURL('image/png');
    const w = outWidth(), h = Math.round(w * L.H / L.W);
    const lvl = logo ? 'H' : $('ecl').value;
    $('meta').textContent =
      'Output: ' + w + ' × ' + h + ' px · ' + L.n + '×' + L.n + ' modules · error correction ' + lvl +
      (unit === 'print' ? ' · ' + $('pw').value + ' ' + $('pu').value + ' wide at ' + $('dpi').value + ' DPI' : '');

    $('downloadBtn').disabled = false;
    $('copyLink').disabled = false;

    clearTimeout(scanTimer);
    $('scan').className = 'scan';
    $('scan').textContent = 'Checking…';
    scanTimer = setTimeout(() => scanTest(L), 120);
  }

  /* ---------- controls ---------- */
  function setMode(m) {
    mode = m;
    store.set('mode', m);
    document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === m));
    document.querySelectorAll('[data-for]').forEach((d) => { d.hidden = d.dataset.for !== m; });
    render();
  }

  function setUnit(u) {
    unit = u;
    store.set('unit', u);
    document.querySelectorAll('[data-unit]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.unit === u));
    document.querySelectorAll('[data-unitfor]').forEach((d) => { d.hidden = d.dataset.unitfor !== u; });
    render();
  }

  function setFormat(f) {
    fmt = f;
    store.set('fmt', f);
    document.querySelectorAll('[data-fmt]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.fmt === f));
    $('downloadBtn').textContent = 'Download ' + f.toUpperCase();
  }

  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  document.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => setUnit(b.dataset.unit)));
  document.querySelectorAll('[data-fmt]').forEach((b) => b.addEventListener('click', () => setFormat(b.dataset.fmt)));

  fields.forEach((f) => $(f).addEventListener('input', () => {
    store.set(f, $(f).value);
    render();
  }));

  $('frameChips').addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON') {
      $('frameTxt').value = e.target.textContent;
      store.set('frameTxt', e.target.textContent);
      if ($('frame').value === 'none') $('frame').value = 'box';
      render();
    }
  });

  $('pxChips').addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON') {
      $('px').value = e.target.textContent;
      store.set('px', e.target.textContent);
      render();
    }
  });

  $('logo').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        logo = { img, url: rd.result, width: img.naturalWidth, height: img.naturalHeight };
        $('noLogo').hidden = false;
        render();
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  });

  $('noLogo').addEventListener('click', () => {
    logo = null;
    $('logo').value = '';
    $('noLogo').hidden = true;
    render();
  });

  /* ---------- downloads ---------- */
  function fname(ext) {
    let base = 'qr-code';
    if (mode === 'play') {
      const m = current.match(/id=([\w.]+)/);
      if (m) base = 'playstore-' + m[1];
    }
    if (mode === 'wa') base = 'whatsapp-' + $('waNum').value.replace(/\D/g, '');
    if (mode === 'upi') base = 'upi-' + $('upiId').value.trim().replace(/[^\w.-]/g, '_');
    return base + '.' + ext;
  }

  function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  $('downloadBtn').addEventListener('click', () => {
    if (!L) return;
    if (fmt === 'png') {
      toCanvas(L, outWidth()).toBlob((b) => save(b, fname('png')), 'image/png');
    } else if (fmt === 'jpg') {
      toCanvas(L, outWidth()).toBlob((b) => save(b, fname('jpg')), 'image/jpeg', 0.95);
    } else if (fmt === 'svg') {
      save(new Blob([toSVG(L, outWidth())], { type: 'image/svg+xml' }), fname('svg'));
    } else if (fmt === 'pdf') {
      const c = toCanvas(L, outWidth());
      const [wPt, hPt] = printPoints(L);
      c.toBlob(async (b) => {
        const bytes = new Uint8Array(await b.arrayBuffer());
        save(makePDF(bytes, c.width, c.height, wPt, hPt), fname('pdf'));
      }, 'image/jpeg', 0.95);
    }
  });

  $('copyLink').addEventListener('click', async () => {
    if (!current) return;
    const b = $('copyLink');
    try {
      await navigator.clipboard.writeText(current);
      b.textContent = 'Copied';
    } catch (e) {
      b.textContent = 'Copy failed';
    }
    setTimeout(() => { b.textContent = 'Copy link'; }, 1500);
  });

  setFormat(fmt);
  setUnit(unit);
  setMode(mode);
})();
