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
    if (!file.name.toLowerCase().endsWith('.docx')) {
      showWarn('Please choose a valid .docx Word file.');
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

  convertBtn.addEventListener('click', async () => {
    if (!selectedFile) return;

    const jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!window.docx || !window.html2canvas || !jsPDF) {
      showWarn('Conversion libraries failed to load. Please check your internet connection and reload.');
      return;
    }

    showWarn('');
    convertBtn.disabled = true;
    statusMsg.textContent = 'Rendering Word layout, fonts & styles…';

    // Offscreen host with opacity:1 so html2canvas captures every font, color & page cleanly
    const renderHost = document.createElement('div');
    renderHost.style.cssText = [
      'position: fixed',
      'left: -20000px',
      'top: 0',
      'background: #ffffff',
      'z-index: -1',
      'pointer-events: none'
    ].join(';');
    document.body.appendChild(renderHost);

    try {
      const arrayBuffer = await selectedFile.arrayBuffer();

      await window.docx.renderAsync(arrayBuffer, renderHost, null, {
        className: 'docx',
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        ignoreLastRenderedPageBreak: false,
        experimental: true,
        trimXmlValue: true,
        useBase64URL: true,
        renderHeaders: true,
        renderFooters: true,
        renderFootnotes: true,
        renderEndnotes: true
      });

      // Wait for fonts & embedded images to finish loading before capture
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const imgs = Array.from(renderHost.querySelectorAll('img'));
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((res) => {
                img.onload = res;
                img.onerror = res;
              })
        )
      );

      // Remove wrapper padding/shadow so each section.docx is captured at exact page bounds
      const wrapper = renderHost.querySelector('.docx-wrapper');
      if (wrapper) {
        wrapper.style.background = '#ffffff';
        wrapper.style.padding = '0';
        wrapper.style.margin = '0';
      }

      let pages = Array.from(renderHost.querySelectorAll('section.docx'));
      if (!pages.length) {
        pages = [renderHost];
      }

      let pdf = null;
      for (let i = 0; i < pages.length; i++) {
        const pageEl = pages[i];
        pageEl.style.boxShadow = 'none';
        pageEl.style.margin = '0';

        statusMsg.textContent = `Converting page ${i + 1} of ${pages.length}…`;

        const canvas = await window.html2canvas(pageEl, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false
        });

        // Convert CSS px (96 DPI) to PDF points (72 DPI) so page size matches Word
        const pageW = (pageEl.offsetWidth || canvas.width / 2) * 0.75;
        const pageH = (pageEl.offsetHeight || canvas.height / 2) * 0.75;
        const orientation = pageW > pageH ? 'landscape' : 'portrait';

        if (i === 0) {
          pdf = new jsPDF({
            unit: 'pt',
            format: [pageW, pageH],
            orientation,
            compress: true
          });
        } else {
          pdf.addPage([pageW, pageH], orientation);
        }

        const imgData = canvas.toDataURL('image/jpeg', 0.96);
        pdf.addImage(imgData, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
      }

      const outName = selectedFile.name.replace(/\.docx$/i, '') + '.pdf';
      pdf.save(outName);
      statusMsg.textContent = `Downloaded "${outName}" (${pages.length} ${pages.length === 1 ? 'page' : 'pages'}).`;
    } catch (err) {
      showWarn(`Could not convert file: ${err.message || 'Unsupported or corrupted DOCX file.'}`);
      statusMsg.textContent = '';
    } finally {
      renderHost.remove();
      convertBtn.disabled = false;
    }
  });
})();
