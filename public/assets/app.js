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

  const password = document.getElementById('password');
  const confirmation = document.getElementById('password_confirmation');
  const strengthLabel = document.getElementById('password-strength-label');
  const strengthBars = Array.from(document.querySelectorAll('.strength-bars i'));
  const matchLabel = document.getElementById('password-match');
  const updatePasswordFeedback = () => {
    if (password && strengthLabel && strengthBars.length) {
      const value = password.value;
      const score = value.length === 0 ? 0 : Math.min(4, (value.length >= 12 ? 1 : 0) + (/[A-Z]/.test(value) ? 1 : 0) + (/\d/.test(value) ? 1 : 0) + (/[^A-Za-z0-9]/.test(value) ? 1 : 0));
      const labels = ['Use at least 12 characters', 'Needs more variety', 'Fair password', 'Good password', 'Strong password'];
      strengthLabel.textContent = labels[score];
      strengthBars.forEach((bar, index) => bar.classList.toggle('filled', index < score));
    }
    if (password && confirmation && matchLabel) {
      const hasConfirmation = confirmation.value.length > 0;
      const matches = hasConfirmation && password.value === confirmation.value;
      matchLabel.textContent = !hasConfirmation ? '' : (matches ? 'Passwords match' : 'Passwords do not match');
      matchLabel.classList.toggle('match-ok', matches);
      matchLabel.classList.toggle('match-error', hasConfirmation && !matches);
    }
  };
  password?.addEventListener('input', updatePasswordFeedback);
  confirmation?.addEventListener('input', updatePasswordFeedback);

  document.querySelectorAll('form[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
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

/* Optional local-only tools; existing form handlers and routes remain intact. */
document.addEventListener('DOMContentLoaded', () => {
  const content = document.querySelector('.main-area .content');
  if (!content || typeof HTMLDialogElement === 'undefined') return;
  const make = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const tools = make('div', '', 'eco-tools');
  content.prepend(tools);
  const dialog = make('dialog', '', 'eco-dialog');
  dialog.setAttribute('aria-labelledby', 'eco-dialog-title');
  document.body.append(dialog);
  const button = (label, action, parent = tools) => {
    const el = make('button', label, 'eco-tool');
    el.type = 'button';
    el.addEventListener('click', action);
    parent.append(el);
    return el;
  };
  const open = (title) => {
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    const heading = make('h2', title);
    heading.id = 'eco-dialog-title';
    dialog.append(heading);
    button('Close', () => dialog.close(), dialog);
  };
  const navigate = () => {
    open('Find a page');
    const input = make('input');
    input.type = 'search';
    input.placeholder = 'Search your available pages';
    input.setAttribute('aria-label', 'Search available pages');
    const list = make('div', '', 'eco-links');
    const links = Array.from(document.querySelectorAll('.sidebar nav a[href]')).filter(a => {
      const url = new URL(a.href, location.href);
      return url.origin === location.origin && !/logout|signout|delete/i.test(url.pathname);
    });
    const render = () => {
      list.replaceChildren();
      const term = input.value.trim().toLowerCase();
      links.filter(a => a.textContent.toLowerCase().includes(term)).forEach(a => {
        const link = make('a', a.textContent.trim());
        link.href = a.href;
        list.append(link);
      });
      if (!list.children.length) list.append(make('p', 'No matching pages.'));
    };
    input.addEventListener('input', render);
    dialog.append(input, list);
    render();
    dialog.showModal();
    input.focus();
  };
  button('Find a page · Ctrl K', navigate);
  button('Waste sorting guide', () => {
    open('Sort waste at the source');
    const topics = [
      ['Wet / organic', 'Separate food scraps and garden waste for composting or local organic collection.'],
      ['Dry recyclables', 'Keep clean paper, cardboard, metal and accepted plastics dry and separate.'],
      ['Sanitary waste', 'Wrap used sanitary products securely and follow municipal collection instructions.'],
      ['E-waste and batteries', 'Keep electronics and batteries out of ordinary bins; use authorised collection points.']
    ];
    topics.forEach(([title, description]) => {
      const item = make('details');
      item.append(make('summary', title), make('p', description));
      dialog.append(item);
    });
    dialog.append(make('p', 'Follow your local collection rules; accepted materials may vary.'));
    dialog.showModal();
  });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.repeat) {
      event.preventDefault();
      navigate();
    }
  });
});
