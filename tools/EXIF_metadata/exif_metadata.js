(() => {
  const $ = (id) => document.getElementById(id);

  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  const dropEmpty = $('dropEmpty');
  const previewBox = $('previewBox');
  const previewImg = $('previewImg');
  const fileMetaBar = $('fileMetaBar');
  const fileNameEl = $('fileName');
  const fileDimsEl = $('fileDims');
  const changeImgBtn = $('changeImgBtn');
  const exportRow = $('exportRow');
  const outFmtSelect = $('outFmt');
  const stripBtn = $('stripBtn');
  const statusMsg = $('statusMsg');
  const warnMsg = $('warnMsg');

  const metaBadge = $('metaBadge');
  const gpsAlert = $('gpsAlert');
  const gpsCoords = $('gpsCoords');
  const metaEmpty = $('metaEmpty');
  const tableWrap = $('tableWrap');
  const metaBody = $('metaBody');

  const yrEl = $('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  let sourceImg = null;
  let sourceFile = null;

  const MIME_MAP = {
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp'
  };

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

  function formatMetaValue(val) {
    if (val === null || val === undefined) return '';
    if (val instanceof Date) return val.toLocaleString();
    if (Array.isArray(val)) return val.join(', ');
    if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
      return `[Binary ${val.byteLength} bytes]`;
    }
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }

  function renderMetadataTable(tags) {
    metaBody.innerHTML = '';
    gpsAlert.hidden = true;

    if (!tags || Object.keys(tags).length === 0) {
      metaBadge.textContent = '0 tags (Clean)';
      metaBadge.className = 'meta-badge clean';
      tableWrap.hidden = true;
      metaEmpty.hidden = false;
      metaEmpty.querySelector('p').textContent = 'No EXIF, GPS, or camera metadata found in this image.';
      return;
    }

    const entries = Object.entries(tags).filter(([, v]) => v !== undefined && v !== null && v !== '');
    if (entries.length === 0) {
      metaBadge.textContent = '0 tags (Clean)';
      metaBadge.className = 'meta-badge clean';
      tableWrap.hidden = true;
      metaEmpty.hidden = false;
      metaEmpty.querySelector('p').textContent = 'No EXIF, GPS, or camera metadata found in this image.';
      return;
    }

    if (typeof tags.latitude === 'number' && typeof tags.longitude === 'number') {
      gpsAlert.hidden = false;
      gpsCoords.textContent = `${tags.latitude.toFixed(6)}, ${tags.longitude.toFixed(6)}`;
    }

    metaBadge.textContent = `${entries.length} tags found`;
    metaBadge.className = 'meta-badge has-data';
    metaEmpty.hidden = true;
    tableWrap.hidden = false;

    entries.forEach(([key, val]) => {
      const tr = document.createElement('tr');
      const tdKey = document.createElement('td');
      const tdVal = document.createElement('td');
      tdKey.textContent = key;
      tdVal.textContent = formatMetaValue(val);
      tr.appendChild(tdKey);
      tr.appendChild(tdVal);
      metaBody.appendChild(tr);
    });
  }

  async function loadImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showWarn('Please choose a valid image file.');
      return;
    }

    showWarn('');
    statusMsg.textContent = 'Reading EXIF metadata…';
    sourceFile = file;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        sourceImg = img;
        dropEmpty.hidden = true;
        previewBox.hidden = false;
        dropzone.classList.add('has-image');
        previewImg.src = reader.result;

        fileMetaBar.hidden = false;
        exportRow.hidden = false;
        fileNameEl.textContent = file.name;
        fileDimsEl.textContent = `${img.naturalWidth} × ${img.naturalHeight} px · ${formatBytes(file.size)}`;

        try {
          if (window.exifr) {
            const parsed = await window.exifr.parse(file, true);
            renderMetadataTable(parsed);
          } else {
            showWarn('EXIF parser library failed to load. You can still strip metadata below.');
          }
        } catch (err) {
          renderMetadataTable(null);
        }
        statusMsg.textContent = '';
      };
      img.onerror = () => {
        showWarn('Could not decode this image file.');
        statusMsg.textContent = '';
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // Upload events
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
  changeImgBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      loadImageFile(e.target.files[0]);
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
    if (file) loadImageFile(file);
  });

  document.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) loadImageFile(f);
        break;
      }
    }
  });

  // Strip all EXIF metadata via Canvas re-encoding & download
  stripBtn.addEventListener('click', () => {
    if (!sourceImg || !sourceFile) return;

    const fmt = outFmtSelect.value || 'jpg';
    const mime = MIME_MAP[fmt];
    const quality = fmt === 'png' ? undefined : 0.94;

    const canvas = document.createElement('canvas');
    canvas.width = sourceImg.naturalWidth;
    canvas.height = sourceImg.naturalHeight;
    const ctx = canvas.getContext('2d');

    if (fmt === 'jpg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(sourceImg, 0, 0);

    canvas.toBlob((blob) => {
      if (!blob) {
        showWarn('Failed to export clean image.');
        return;
      }
      const base = sourceFile.name.replace(/\.[^.]+$/, '') || 'image';
      const outName = `${base}-no-exif.${fmt}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      statusMsg.textContent = `Downloaded "${outName}" (${formatBytes(blob.size)}) with all EXIF metadata removed.`;
    }, mime, quality);
  });
})();
