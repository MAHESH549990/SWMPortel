document.addEventListener('DOMContentLoaded', () => {
  const menuButton = document.querySelector('.nav-toggle');
  const sidebar = document.querySelector('.sidebar');
  if (menuButton && sidebar) {
    menuButton.addEventListener('click', () => {
      const open = sidebar.classList.toggle('nav-open');
      menuButton.setAttribute('aria-expanded', String(open));
    });
  }

  document.querySelectorAll('[data-password-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      button.textContent = reveal ? 'Hide' : 'Show';
      button.setAttribute('aria-pressed', String(reveal));
    });
  });

  const search = document.querySelector('[data-live-search]');
  const tableBody = document.getElementById('client-table-body');
  if (search && tableBody) {
    const rows = Array.from(tableBody.querySelectorAll('[data-client-row]'));
    const count = document.getElementById('visible-client-count');
    const empty = document.querySelector('.no-live-results');
    search.addEventListener('input', () => {
      const term = search.value.trim().toLocaleLowerCase();
      let visible = 0;
      rows.forEach((row) => {
        const matches = row.textContent.toLocaleLowerCase().includes(term);
        row.hidden = !matches;
        if (matches) visible += 1;
      });
      if (count) count.textContent = String(visible);
      if (empty) empty.hidden = visible !== 0;
    });
  }

  const queueSearch = document.querySelector('[data-queue-search]');
  const requestBody = document.getElementById('request-table-body');
  if (queueSearch && requestBody) {
    const rows = Array.from(requestBody.querySelectorAll('[data-request-row]'));
    const empty = document.querySelector('[data-no-request-results]');
    queueSearch.addEventListener('input', () => {
      const term = queueSearch.value.trim().toLocaleLowerCase();
      let visible = 0;
      rows.forEach((row) => {
        const matches = row.textContent.toLocaleLowerCase().includes(term);
        row.hidden = !matches;
        if (matches) visible += 1;
      });
      if (empty) empty.hidden = visible !== 0;
    });
  }

  document.querySelectorAll('[data-sort]').forEach((button) => {
    button.addEventListener('click', () => {
      const body = document.getElementById('client-table-body');
      if (!body) return;
      const col = Number(button.dataset.sort);
      const ascending = button.dataset.direction !== 'asc';
      document.querySelectorAll('[data-sort]').forEach((other) => delete other.dataset.direction);
      button.dataset.direction = ascending ? 'asc' : 'desc';
      const rows = Array.from(body.querySelectorAll('tr'));
      rows.sort((a, b) => {
        const cellA = a.cells[col]; const cellB = b.cells[col];
        const valA = col === 2 ? cellA.dataset.date : cellA.textContent.trim().toLocaleLowerCase();
        const valB = col === 2 ? cellB.dataset.date : cellB.textContent.trim().toLocaleLowerCase();
        const result = valA.localeCompare(valB, undefined, {numeric:true});
        return ascending ? result : -result;
      });
      rows.forEach((row) => body.appendChild(row));
      button.querySelector('span').textContent = ascending ? '↑' : '↓';
    });
  });

  document.querySelectorAll('.flash, .login-flash').forEach((flash) => {
    window.setTimeout(() => {
      if (!flash.isConnected) return;
      flash.classList.add('flash-leaving');
      window.setTimeout(() => flash.remove(), 250);
    }, 6500);
  });
});
