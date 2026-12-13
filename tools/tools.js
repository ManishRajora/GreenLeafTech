(() => {
  const yrEl = document.getElementById('yr');
  if (yrEl) yrEl.textContent = new Date().getFullYear();

  const filterBtns = document.querySelectorAll('.filter-btn');
  const searchInput = document.getElementById('toolSearch');
  const cards = Array.from(document.querySelectorAll('#toolsGrid .tool-card'));
  const emptyMsg = document.getElementById('toolsEmpty');

  let activeFilter = 'all';

  function applyFilters() {
    const query = (searchInput ? searchInput.value : '').trim().toLowerCase();
    let visibleCount = 0;

    cards.forEach((card) => {
      const cat = card.dataset.category || '';
      const text = `${card.textContent} ${card.dataset.keywords || ''}`.toLowerCase();
      const matchesCat = activeFilter === 'all' || cat === activeFilter;
      const matchesQuery = !query || text.includes(query);
      const show = matchesCat && matchesQuery;

      card.hidden = !show;
      if (show) visibleCount++;
    });

    if (emptyMsg) {
      emptyMsg.hidden = visibleCount > 0;
    }
  }

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      filterBtns.forEach((b) => b.classList.toggle('active', b === btn));
      applyFilters();
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', applyFilters);
  }

  // Subtle pointer glow tracking on tool cards
  cards.forEach((card) => {
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      card.style.setProperty('--my', `${e.clientY - rect.top}px`);
    });
  });
})();
