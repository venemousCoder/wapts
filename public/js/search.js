document.addEventListener('DOMContentLoaded', () => {
  // === 1. Global Navbar Command Search ===
  const searchForm = document.getElementById('globalSearchForm');
  const searchInput = document.getElementById('globalSearchInput');
  const searchDropdown = document.getElementById('globalSearchDropdown');

  if (searchForm && searchInput && searchDropdown) {
    let debounceTimer = null;
    let activeController = null;

    const closeDropdown = () => {
      searchDropdown.classList.add('d-none');
      searchDropdown.innerHTML = '';
    };

    const escapeHtml = (value) => String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    const renderResults = (payload) => {
      const { query, groups, totalResults } = payload;
      if (!groups || groups.length === 0) {
        searchDropdown.innerHTML = `
          <div class="search-dropdown-empty">
            <i class="fas fa-search me-2 opacity-50"></i> No matches for &ldquo;${escapeHtml(query)}&rdquo;
          </div>
        `;
        searchDropdown.classList.remove('d-none');
        return;
      }

      const sectionsHtml = groups.map(group => `
        <div class="search-dropdown-group">
          <div class="search-dropdown-label">${escapeHtml(group.category)}</div>
          ${group.items.map(item => `
            <a href="${escapeHtml(item.url)}" class="search-dropdown-item">
              <div class="search-dropdown-item-icon"><i class="fas ${escapeHtml(group.icon)}"></i></div>
              <div class="flex-grow-1 min-w-0">
                <div class="fw-semibold text-dark text-truncate small">${escapeHtml(item.title)}</div>
                <div class="text-muted text-truncate" style="font-size: 0.74rem;">${escapeHtml(item.subtitle)}</div>
              </div>
              ${item.badge ? `<span class="badge bg-primary bg-opacity-10 text-primary" style="font-size: 0.65rem;">${escapeHtml(item.badge)}</span>` : ''}
            </a>
          `).join('')}
        </div>
      `).join('');

      searchDropdown.innerHTML = `
        ${sectionsHtml}
        <a href="/search?q=${encodeURIComponent(query)}" class="search-dropdown-footer">
          View all ${totalResults} result${totalResults === 1 ? '' : 's'} for &ldquo;${escapeHtml(query)}&rdquo; <i class="fas fa-arrow-right ms-1"></i>
        </a>
      `;
      searchDropdown.classList.remove('d-none');
    };

    searchInput.addEventListener('input', () => {
      const query = searchInput.value.trim();
      clearTimeout(debounceTimer);

      if (query.length < 2) {
        if (activeController) activeController.abort();
        closeDropdown();
        return;
      }

      debounceTimer = setTimeout(async () => {
        if (activeController) activeController.abort();
        activeController = new AbortController();

        searchDropdown.innerHTML = '<div class="search-dropdown-empty"><span class="spinner-border spinner-border-sm me-2 text-primary"></span> Searching...</div>';
        searchDropdown.classList.remove('d-none');

        try {
          const res = await fetch(`/search?q=${encodeURIComponent(query)}&format=json`, {
            headers: { Accept: 'application/json' },
            signal: activeController.signal
          });
          if (!res.ok) throw new Error('Search request failed');
          const json = await res.json();
          if (json && json.data) {
            renderResults(json.data);
          }
        } catch (err) {
          if (err.name !== 'AbortError') {
            searchDropdown.innerHTML = '<div class="search-dropdown-empty text-danger">Search unavailable. Press Enter to try again.</div>';
          }
        }
      }, 220);
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeDropdown();
        searchInput.blur();
      }
    });

    document.addEventListener('click', (e) => {
      if (!searchForm.contains(e.target)) {
        closeDropdown();
      }
    });

    // Ctrl+K / Cmd+K shortcut to focus global command search
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    });
  }

  // === 2. Instant Entity Table Search & Filtering ===
  const urlParams = new URLSearchParams(window.location.search);
  const initialQuery = (urlParams.get('q') || '').trim();

  const tables = Array.from(document.querySelectorAll('#main-content-area table'));
  tables.forEach((table, idx) => {
    if (table.dataset.noSearch === 'true') return;

    const tbody = table.querySelector('tbody');
    if (!tbody) return;

    // Collect actual data rows (skip empty-state rows with colspan covering the whole table)
    const headerCells = table.querySelectorAll('thead th').length;
    const dataRows = Array.from(tbody.querySelectorAll(':scope > tr')).filter(row => {
      const td = row.querySelector('td[colspan]');
      if (td && headerCells > 0 && parseInt(td.getAttribute('colspan'), 10) >= headerCells) {
        return false;
      }
      return true;
    });

    // Skip empty tables or tiny modal tables (<= 4 rows inside a modal)
    const isInModal = Boolean(table.closest('.modal'));
    if (dataRows.length === 0) return;
    if (isInModal && dataRows.length < 5) return;

    // Skip compact dashboard log preview tables when fewer than 3 rows
    const isDashboard = window.location.pathname.includes('dashboard');
    if (isDashboard && dataRows.length < 3) return;

    const host = table.closest('.table-responsive') || table;
    if (!host || !host.parentNode) return;

    // Build filter bar
    const bar = document.createElement('div');
    bar.className = 'table-search-bar';
    const inputId = `tableSearch_${idx}`;
    bar.innerHTML = `
      <div class="table-search-input-wrap">
        <i class="fas fa-search"></i>
        <input type="text" id="${inputId}" class="form-control form-control-sm" placeholder="Filter records..." aria-label="Filter table records">
        <button type="button" class="table-search-clear d-none" aria-label="Clear filter" title="Clear"><i class="fas fa-times"></i></button>
      </div>
      <span class="table-search-count font-mono-meta text-muted">${dataRows.length} ${dataRows.length === 1 ? 'record' : 'records'}</span>
    `;
    host.parentNode.insertBefore(bar, host);

    const input = bar.querySelector('input');
    const clearBtn = bar.querySelector('.table-search-clear');
    const countLabel = bar.querySelector('.table-search-count');

    const emptyRow = document.createElement('tr');
    emptyRow.className = 'table-search-empty d-none';
    const spanCols = Math.max(headerCells, 1);
    emptyRow.innerHTML = `<td colspan="${spanCols}" class="text-center py-4 text-muted"><i class="fas fa-search me-2 opacity-50"></i> No matching records found.</td>`;
    tbody.appendChild(emptyRow);

    const applyFilter = () => {
      const term = input.value.trim().toLowerCase();
      let visible = 0;

      dataRows.forEach(row => {
        const text = (row.textContent || '').toLowerCase();
        const match = !term || text.includes(term);
        row.style.display = match ? '' : 'none';
        if (match) visible++;
      });

      emptyRow.classList.toggle('d-none', visible > 0 || !term);
      clearBtn.classList.toggle('d-none', !term);
      countLabel.textContent = term
        ? `${visible} of ${dataRows.length} matching`
        : `${dataRows.length} ${dataRows.length === 1 ? 'record' : 'records'}`;
    };

    input.addEventListener('input', applyFilter);
    clearBtn.addEventListener('click', () => {
      input.value = '';
      applyFilter();
      input.focus();
    });

    // Apply ?q= query parameter automatically on non-modal page tables
    if (initialQuery && !isInModal && !isDashboard) {
      input.value = initialQuery;
      applyFilter();
    }
  });
});
