const AdminUI = (() => {
  const svg = (paths) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${paths}</svg>`;

  const icon = {
    dashboard: svg('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
    trophy: svg('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4z"/><path d="M7 6H4a4 4 0 004 4M17 6h3a4 4 0 01-4 4"/>'),
    users: svg('<path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/>'),
    user: svg('<path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
    userCheck: svg('<path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M16 11l2 2 4-4"/>'),
    pay: svg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>'),
    wallet: svg('<path d="M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/><path d="M3 7l2-3h12l2 3"/><circle cx="16" cy="13" r="1.5"/>'),
    banknote: svg('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>'),
    arrows: svg('<path d="M7 16l-4-4 4-4M17 8l4 4-4 4M3 12h18"/>'),
    ops: svg('<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l3 3"/><path d="M19.5 14.5L21 13"/>'),
    swords: svg('<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M9.5 6.5L18 3l3 3-3.5 8.5"/>'),
    report: svg('<path d="M4 19V5M4 19h16"/><path d="M8 15v-3M12 15V8M16 15v-6"/>'),
    chart: svg('<path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-6"/>'),
    settings: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3-3"/></svg>',
    menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    logout: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    eye: svg('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>'),
    edit: svg('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/>'),
    trash: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'),
    power: svg('<path d="M12 2v10"/><path d="M18.4 6.6a8 8 0 11-12.8 0"/>'),
    calendar: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    calendarClock: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v3l2 1"/>'),
    play: svg('<circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4V8z"/>'),
    checkCircle: svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 5-5"/>'),
    grid: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
    door: svg('<path d="M5 21V5a2 2 0 012-2h8a2 2 0 012 2v16"/><path d="M3 21h18"/><path d="M14 11h.01"/>'),
    crown: svg('<path d="M3 18h18l-2-10-4 4-3-6-3 6-4-4-2 10z"/><path d="M5 18h14v2H5z"/>'),
    crosshair: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
    gamepad: svg('<rect x="2" y="7" width="20" height="11" rx="4"/><path d="M8 12h.01M10 12h.01M14 11h.01M16 13h.01"/>'),
    map: svg('<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3V6z"/><path d="M9 3v15M15 6v15"/>'),
    layers: svg('<path d="M12 2l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 17l9 5 9-5"/>'),
    image: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>'),
    headset: svg('<path d="M4 14v-2a8 8 0 0116 0v2"/><path d="M4 14a2 2 0 002 2h1v-5H6a2 2 0 00-2 2zM18 11h1a2 2 0 012 2 2 2 0 01-2 2h-1v-5z"/>'),
    megaphone: svg('<path d="M3 11v2a2 2 0 002 2h2l6 4V5L7 9H5a2 2 0 00-2 2z"/><path d="M16 9.5a4 4 0 010 5"/>'),
    parachute: svg('<path d="M12 4a8 8 0 018 8H4a8 8 0 018-8z"/><path d="M12 12v8M4 12l8 8 8-8"/>'),
    shield: svg('<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/>'),
    wolf: svg('<path d="M4 14l3-7 3 3 2-5 2 5 3-3 3 7"/><path d="M8 18h8"/>'),
    panelLeft: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>'),
    check: svg('<path d="M5 12l5 5L20 7"/>'),
    users2: svg('<circle cx="9" cy="8" r="3.2"/><path d="M2.5 19a6.5 6.5 0 0113 0"/><circle cx="17" cy="8.5" r="2.6"/><path d="M15 19a5 5 0 014.5-4.8"/>'),
    users4: svg('<circle cx="8" cy="8" r="2.4"/><circle cx="16" cy="8" r="2.4"/><circle cx="6" cy="15.5" r="2.2"/><circle cx="18" cy="15.5" r="2.2"/><path d="M10.5 19a5 5 0 013 0"/>'),
  };

  const NAV = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: 'dashboard',
      href: '#/dashboard',
      match: ['dashboard'],
      children: [],
    },
    {
      id: 'tournament',
      label: 'Tournament',
      icon: 'trophy',
      href: '#/tournaments',
      match: ['tournaments', 'tournaments-live', 'tournaments-upcoming', 'tournaments-completed', 'tournaments-new', 'daily-auto'],
      children: [
        { id: 'tournaments', label: 'All Tournaments', icon: 'trophy', href: '#/tournaments' },
        { id: 'daily-auto', label: 'Daily Auto Matches', icon: 'calendarClock', href: '#/daily-auto' },
        { id: 'tournaments-live', label: 'Active', icon: 'play', href: '#/tournaments?status=live' },
        { id: 'tournaments-upcoming', label: 'Upcoming', icon: 'calendar', href: '#/tournaments?status=upcoming' },
        { id: 'tournaments-completed', label: 'Completed', icon: 'checkCircle', href: '#/tournaments?status=completed' },
        { id: 'tournaments-new', label: 'Create Tournament', icon: 'plus', href: '#/tournaments/new' },
      ],
    },
    {
      id: 'players',
      label: 'Players',
      icon: 'users',
      href: '#/players',
      match: ['players', 'teams', 'participants'],
      children: [
        { id: 'players', label: 'Players', icon: 'user', href: '#/players' },
        { id: 'teams', label: 'Teams', icon: 'users', href: '#/teams' },
        { id: 'participants', label: 'Participants', icon: 'userCheck', href: '#/participants' },
      ],
    },
    {
      id: 'payments',
      label: 'Payments',
      icon: 'wallet',
      href: '#/payments',
      match: ['payments', 'wallet', 'withdrawals'],
      children: [
        { id: 'payments', label: 'Transactions', icon: 'arrows', href: '#/payments' },
        { id: 'wallet', label: 'Wallet', icon: 'wallet', href: '#/wallet' },
        { id: 'withdrawals', label: 'Withdrawals', icon: 'banknote', href: '#/withdrawals' },
      ],
    },
    {
      id: 'ops',
      label: 'Tournament Operations',
      icon: 'swords',
      href: '#/ops/slots',
      match: ['ops-slots', 'ops-rooms', 'ops-results', 'ops-winners', 'ops-kills'],
      children: [
        { id: 'ops-slots', label: 'Slots', icon: 'grid', href: '#/ops/slots' },
        { id: 'ops-rooms', label: 'Rooms', icon: 'door', href: '#/ops/rooms' },
        { id: 'ops-results', label: 'Results', icon: 'chart', href: '#/ops/results' },
        { id: 'ops-winners', label: 'Winners', icon: 'crown', href: '#/ops/winners' },
        { id: 'ops-kills', label: 'Kill Rewards', icon: 'crosshair', href: '#/ops/kills' },
      ],
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: 'report',
      href: '#/history',
      match: ['history', 'payment-history', 'activity'],
      children: [
        { id: 'history', label: 'Tournament History', icon: 'trophy', href: '#/history' },
        { id: 'payment-history', label: 'Payment History', icon: 'pay', href: '#/payment-history' },
        { id: 'activity', label: 'Activity', icon: 'chart', href: '#/activity' },
      ],
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: 'settings',
      href: '#/games',
      match: ['games', 'maps', 'match-types', 'sliders', 'support', 'announcements'],
      children: [
        { id: 'games', label: 'Games & Modes', icon: 'gamepad', href: '#/games' },
        { id: 'maps', label: 'Maps', icon: 'map', href: '#/maps' },
        { id: 'match-types', label: 'Match Types', icon: 'layers', href: '#/match-types' },
        { id: 'sliders', label: 'Home Banners', icon: 'image', href: '#/sliders' },
        { id: 'support', label: 'Support', icon: 'headset', href: '#/support' },
        { id: 'announcements', label: 'Announcements', icon: 'megaphone', href: '#/announcements' },
      ],
    },
  ];

  const ACT_ICONS = {
    view: 'eye',
    edit: 'edit',
    'edit-mode': 'edit',
    delete: 'trash',
    'delete-mode': 'trash',
    activate: 'power',
    deactivate: 'power',
    publish: 'play',
    start: 'play',
    complete: 'checkCircle',
    slots: 'grid',
    room: 'door',
    winners: 'crown',
    results: 'chart',
    lock: 'power',
    cancel: 'trash',
  };

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function mediaUrl(url) {
    if (!url) return '';
    const s = String(url).trim();
    const upload = s.match(/\/uploads\/[^/?#]+/i);
    if (upload) return upload[0];
    if (s.startsWith('uploads/')) return `/${s}`;
    return s;
  }

  function img(url, className = '') {
    const src = mediaUrl(url);
    if (!src) return '';
    return `<img class="${className}" src="${esc(src)}" alt="" />`;
  }

  function toast(message, type = 'ok') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    document.getElementById('toast-root').appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }

  function closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  }

  function modal(title, description, bodyHtml, footerHtml = '') {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" data-close="1">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h2>${esc(title)}</h2>
              ${description ? `<p>${esc(description)}</p>` : ''}
            </div>
            <button class="btn btn-icon" data-close="1" aria-label="Close">✕</button>
          </div>
          <div>${bodyHtml}</div>
          ${footerHtml ? `<div class="modal-foot">${footerHtml}</div>` : ''}
        </div>
      </div>`;
    root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
      if (e.target.dataset.close) closeModal();
    });
    return root.querySelector('.modal');
  }

  function confirm(title, message) {
    return new Promise((resolve) => {
      modal(
        title,
        message,
        '',
        `<button class="btn btn-ghost" id="c-no">Cancel</button><button class="btn btn-danger" id="c-yes">Confirm</button>`
      );
      document.getElementById('c-no').onclick = () => { closeModal(); resolve(false); };
      document.getElementById('c-yes').onclick = () => { closeModal(); resolve(true); };
    });
  }

  function badgeClass(status) {
    const s = String(status || '').toLowerCase();
    if (['upcoming', 'incoming', 'active', 'paid', 'success', 'completed', 'verified', 'published', 'available', 'joined', 'confirmed'].includes(s)) return 'b-success';
    if (['ongoing', 'live', 'info'].includes(s)) return 'b-info';
    if (['draft', 'reserved', 'unpaid', 'reversed', 'refunded'].includes(s)) return 'b-muted';
    if (['pending', 'processing', 'locked'].includes(s)) return 'b-warning';
    if (['cancelled', 'banned', 'failed', 'suspended', 'error'].includes(s)) return 'b-danger';
    return 'b-primary';
  }

  function statusLabel(status) {
    const map = {
      upcoming: 'Upcoming', incoming: 'Upcoming', ongoing: 'Ongoing', live: 'Ongoing',
      completed: 'Completed', result_published: 'Results published', draft: 'Draft',
      cancelled: 'Cancelled', paid: 'Paid', pending: 'Pending', available: 'Available',
      joined: 'Joined', active: 'Active', banned: 'Banned', suspended: 'Suspended',
      success: 'Success', failed: 'Failed', refunded: 'Refunded', reversed: 'Refunded',
      reserved: 'Reserved', confirmed: 'Confirmed', locked: 'Locked',
    };
    return map[String(status || '').toLowerCase()] || status || '—';
  }

  function money(n) {
    return `₹${Number(n || 0).toLocaleString('en-IN')}`;
  }

  function dt(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function dateOnly(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function pager(meta) {
    if (!meta) return '';
    const { page = 1, pages = 1, total = 0 } = meta;
    return `
      <div class="pager">
        <span>${total} records · page ${page} of ${pages || 1}</span>
        <div style="display:flex;gap:8px">
          <button class="btn btn-ghost" ${page <= 1 ? 'disabled' : ''} data-page="${page - 1}">Previous</button>
          <button class="btn btn-ghost" ${page >= pages ? 'disabled' : ''} data-page="${page + 1}">Next</button>
        </div>
      </div>`;
  }

  function bindPager(root, handler) {
    root.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => handler(Number(btn.dataset.page)));
    });
  }

  function closeMenus() {
    document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
    document.querySelectorAll('.menu-portal').forEach((m) => m.remove());
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.actions') && !e.target.closest('.menu-portal') && !e.target.closest('.row-actions')) closeMenus();
  });
  window.addEventListener('scroll', closeMenus, true);
  window.addEventListener('resize', closeMenus);

  function actButton(id, item) {
    const key = ACT_ICONS[item.act] || null;
    const ico = key ? icon[key] : null;
    const danger = item.danger ? ' danger' : '';
    const success = item.act === 'activate' ? ' success' : '';
    if (ico) {
      return `<button type="button" class="act-btn${danger}${success}" data-act="${esc(item.act)}" data-id="${esc(id)}" title="${esc(item.label)}" aria-label="${esc(item.label)}">${ico}</button>`;
    }
    return `<button type="button" class="btn btn-sm ${item.danger ? 'btn-danger' : 'btn-secondary'}" data-act="${esc(item.act)}" data-id="${esc(id)}">${esc(item.label)}</button>`;
  }

  function iconActions(id, items) {
    const list = (items || []).filter(Boolean);
    return `<div class="row-actions actions" data-id="${esc(id)}">${list.map((item) => actButton(id, item)).join('')}</div>`;
  }

  /** Dense menus: first icons + overflow sheet for remaining acts */
  function actionsMenu(id, items) {
    const list = (items || []).filter(Boolean);
    if (list.length <= 4) return iconActions(id, list);
    const primary = list.slice(0, 3);
    const rest = list.slice(3);
    const restBtns = rest
      .map((item) => `<button type="button" data-act="${esc(item.act)}" class="${item.danger ? 'danger' : ''}">${esc(item.label)}</button>`)
      .join('');
    return `
      <div class="actions" data-id="${esc(id)}">
        ${primary.map((item) => actButton(id, item)).join('')}
        <button type="button" class="more act-btn" data-menu="1" aria-label="More actions" title="More">${icon.layers}</button>
        <div class="menu">${restBtns}</div>
      </div>`;
  }

  function placePortalMenu(btn, menuEl) {
    const rect = btn.getBoundingClientRect();
    const gap = 6;
    const maxH = Math.min(360, window.innerHeight - 16);
    menuEl.style.maxHeight = `${maxH}px`;
    const menuH = Math.min(menuEl.scrollHeight || 280, maxH);
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const openUp = spaceBelow < Math.min(menuH, 240) && rect.top > spaceBelow;
    menuEl.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
    menuEl.style.left = 'auto';
    if (openUp) {
      menuEl.style.top = 'auto';
      menuEl.style.bottom = `${window.innerHeight - rect.top + gap}px`;
    } else {
      menuEl.style.bottom = 'auto';
      menuEl.style.top = `${rect.bottom + gap}px`;
    }
  }

  function bindActions(root, handler) {
    const run = (act, id) => {
      Promise.resolve(handler(act, id)).catch((err) => {
        toast(err?.message || 'Action failed', 'err');
      });
    };

    root.querySelectorAll('[data-menu]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const actions = btn.closest('.actions');
        const source = actions?.querySelector('.menu');
        if (!actions || !source) return;

        const existingPortal = document.querySelector('.menu-portal');
        const wasOpenForThis =
          existingPortal && String(existingPortal.dataset.id) === String(actions.dataset.id);
        closeMenus();
        if (wasOpenForThis) return;

        const clone = source.cloneNode(true);
        clone.classList.add('open', 'menu-portal');
        clone.dataset.id = actions.dataset.id;
        document.body.appendChild(clone);
        placePortalMenu(btn, clone);
        clone.querySelectorAll('[data-act]').forEach((item) => {
          item.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const id = clone.dataset.id;
            const act = item.dataset.act;
            closeMenus();
            run(act, id);
          });
        });
      });
    });
    root.querySelectorAll('[data-act]').forEach((btn) => {
      if (btn.closest('.menu')) return;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeMenus();
        const id = btn.closest('[data-id]')?.dataset.id || btn.dataset.id;
        run(btn.dataset.act, id);
      });
    });
  }

  function skeletonRows(cols = 6, rows = 6) {
    return `<tr>${Array.from({ length: cols }, () => '<td><div class="skel"></div></td>').join('')}</tr>`.repeat(rows);
  }

  function empty(title, hint) {
    return `<div class="empty"><strong>${esc(title)}</strong><div>${esc(hint || 'Nothing to show yet.')}</div></div>`;
  }

  function debounce(fn, ms = 350) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  function resolveGroup(active) {
    return NAV.find((g) => g.match.includes(active) || g.id === active) || NAV[0];
  }

  function breadcrumb(active) {
    const group = resolveGroup(active);
    const child = (group.children || []).find((c) => c.id === active);
    if (!child || group.id === 'dashboard') return `<span class="breadcrumb"><b>${esc(group.label)}</b></span>`;
    return `<span class="breadcrumb">${esc(group.label)} / <b>${esc(child.label)}</b></span>`;
  }

  function subnavHtml(active) {
    const group = resolveGroup(active);
    if (!group.children || !group.children.length) return '';
    return `
      <div class="subnav" role="navigation" aria-label="${esc(group.label)} sections">
        ${group.children.map((c) => `
          <button type="button" class="subnav-item ${c.id === active ? 'active' : ''}" data-nav="${esc(c.href)}">
            <span class="ico-3d">${icon[c.icon] || icon.grid}</span>
            <span>${esc(c.label)}</span>
          </button>`).join('')}
      </div>`;
  }

  function layout(active, body) {
    const u = AdminAPI.user() || {};
    const initial = String(u.name || u.username || 'A').slice(0, 1).toUpperCase();
    const group = resolveGroup(active);
    const collapsed = localStorage.getItem('arena_sidebar_collapsed') === '1';
    return `
      <div class="shell ${collapsed ? 'sidebar-collapsed' : ''}">
        <div class="scrim" id="nav-overlay"></div>
        <aside class="sidebar" id="sidebar">
          <div class="brand">
            <div class="brand-mark">
              <img src="/brand/logo.png" alt="" />
              <div class="brand-copy">
                <div class="brand-name">Arena Control</div>
                <div class="brand-sub">Esports operations</div>
              </div>
            </div>
          </div>
          <nav class="nav" aria-label="Primary">
            ${NAV.map((g) => `
              <button type="button" class="nav-link ${g.id === group.id ? 'active' : ''}" data-nav="${esc(g.href)}" title="${esc(g.label)}">
                <span class="ico-3d">${icon[g.icon]}</span>
                <span class="nav-label">${esc(g.label)}</span>
              </button>`).join('')}
          </nav>
          <div class="side-user">
            <div class="avatar">${esc(initial)}</div>
            <div class="side-user-meta" style="flex:1;min-width:0">
              <strong>${esc(u.name || u.username || 'Admin')}</strong>
              <span>${esc(u.email || '')}</span>
            </div>
            <button class="btn btn-icon" id="logout-btn" title="Logout" aria-label="Logout">${icon.logout}</button>
          </div>
        </aside>
        <section class="workspace">
          <header class="topbar">
            <button class="collapse-btn" id="collapse-toggle" type="button" aria-label="Collapse sidebar">${icon.panelLeft}</button>
            <button class="menu-btn btn btn-icon" id="menu-toggle" aria-label="Open menu">${icon.menu}</button>
            ${breadcrumb(active)}
            <div class="search">${icon.search}<input id="global-search" placeholder="Search tournaments, players, payments..." /></div>
            <div class="top-right">
              <div class="avatar" title="${esc(u.email || 'Admin')}">${esc(initial)}</div>
            </div>
          </header>
          <div class="page">
            ${subnavHtml(active)}
            ${body}
          </div>
        </section>
      </div>`;
  }

  function bindShell() {
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.onclick = () => { location.hash = btn.dataset.nav; };
    });
    const logout = document.getElementById('logout-btn');
    if (logout) logout.onclick = () => { AdminAPI.clearSession(); location.hash = '#/login'; };
    const toggle = document.getElementById('menu-toggle');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('nav-overlay');
    const shell = document.querySelector('.shell');
    const close = () => { sidebar?.classList.remove('open'); overlay?.classList.remove('show'); };
    if (toggle) toggle.onclick = () => { sidebar.classList.add('open'); overlay.classList.add('show'); };
    if (overlay) overlay.onclick = close;
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', close);
    });
    const collapse = document.getElementById('collapse-toggle');
    if (collapse && shell) {
      collapse.onclick = () => {
        shell.classList.toggle('sidebar-collapsed');
        localStorage.setItem('arena_sidebar_collapsed', shell.classList.contains('sidebar-collapsed') ? '1' : '0');
      };
    }
    const gs = document.getElementById('global-search');
    if (gs) gs.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') location.hash = `#/tournaments?search=${encodeURIComponent(gs.value)}`;
    });
  }

  function pageHead(title, subtitle, actions = '', opts = {}) {
    const ico = opts.icon ? icon[opts.icon] : null;
    return `
      <div class="page-head">
        <div>
          ${ico ? `<div class="page-head-icon">${ico}</div>` : ''}
          <h1>${esc(title)}</h1>
          <p>${subtitle || ''}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${actions}</div>
      </div>`;
  }

  function kpiCard({ label, value, hint, tone = '', iconName = 'dashboard' }) {
    return `
      <div class="kpi ${tone ? `tone-${tone}` : ''}">
        <div class="kpi-top">
          <div class="ico-3d">${icon[iconName] || icon.dashboard}</div>
          <div class="lbl">${esc(label)}</div>
        </div>
        <div class="val">${value}</div>
        ${hint != null ? `<div class="hint">${esc(hint)}</div>` : ''}
      </div>`;
  }

  function mtTone(name) {
    const n = String(name || '').toLowerCase();
    if (n.includes('clash') || n.includes('squad') || /\bcs\b/.test(n)) return { tone: 'tone-blue', ico: 'swords' };
    if (n.includes('lone') || n.includes('wolf')) return { tone: 'tone-cyan', ico: 'wolf' };
    if (n.includes('one') && n.includes('tap')) return { tone: 'tone-blue', ico: 'crosshair' };
    if (n.includes('battle') || n.includes('royale')) return { tone: 'tone-purple', ico: 'parachute' };
    return { tone: 'tone-purple', ico: 'layers' };
  }

  function modeVisual(name) {
    const n = String(name || '').toLowerCase();
    if (n.includes('one') && n.includes('tap')) return { ico: 'crosshair', tone: 'sel-tone-blue' };
    if (n.includes('clash') || /\bcs\b/.test(n) || n.includes('1v1') || n.includes('2v2')) return { ico: 'swords', tone: 'sel-tone-blue' };
    if (n.includes('lone') || n.includes('wolf')) return { ico: 'wolf', tone: 'sel-tone-cyan' };
    if (n.includes('battle') || n.includes('royale') || n.includes('br')) return { ico: 'parachute', tone: 'sel-tone-purple' };
    return { ico: 'gamepad', tone: 'sel-tone-purple' };
  }

  /**
   * Reusable visual selector. Keeps a real <select> (sr-only) for FormData + existing handlers.
   * options: [{ value, title, subtitle, image, icon, tone, selected, attrs }]
   */
  function selectionField({
    label,
    required = false,
    help = '',
    name,
    selectId,
    options = [],
    variant = 'compact', // game | compact | map | format | publish
    allowEmpty = false,
    emptyLabel = 'None',
  }) {
    const opts = Array.isArray(options) ? options.slice() : [];
    if (allowEmpty) {
      opts.unshift({
        value: '',
        title: emptyLabel,
        subtitle: 'Optional',
        icon: 'map',
        tone: 'sel-tone-muted',
        selected: opts.every((o) => !o.selected),
      });
    }
    const selectedVal = String((opts.find((o) => o.selected) || opts[0] || {}).value ?? '');
    const selectHtml = `
      <select class="sel-native" name="${esc(name)}" id="${esc(selectId)}" ${required ? 'required' : ''} tabindex="-1" aria-hidden="true">
        ${opts.map((o) => {
          const attrs = o.attrs || {};
          const data = Object.keys(attrs).map((k) => `data-${esc(k)}="${esc(attrs[k])}"`).join(' ');
          return `<option value="${esc(o.value)}" ${String(o.value) === selectedVal ? 'selected' : ''} ${data}>${esc(o.title || o.value)}</option>`;
        }).join('')}
      </select>`;
    const cards = opts.map((o) => {
      const selected = String(o.value) === selectedVal;
      const imgSrc = o.image ? mediaUrl(o.image) : '';
      const ico = o.iconHtml || (o.icon ? icon[o.icon] : '') || icon.gamepad;
      const tone = o.tone || '';
      const media = imgSrc
        ? `<div class="sel-media"><img src="${esc(imgSrc)}" alt="" /><div class="sel-media-shade"></div></div>`
        : `<div class="sel-icon">${ico}</div>`;
      return `
        <button type="button" class="sel-card ${variant} ${tone} ${selected ? 'selected' : ''}"
          data-sel-for="${esc(selectId)}" data-value="${esc(o.value)}"
          aria-pressed="${selected ? 'true' : 'false'}" role="option">
          <span class="sel-check" aria-hidden="true">${icon.check}</span>
          ${media}
          <span class="sel-copy">
            <span class="sel-title">${esc(o.title || '')}</span>
            ${o.subtitle ? `<span class="sel-sub">${esc(o.subtitle)}</span>` : ''}
          </span>
        </button>`;
    }).join('');
    return `
      <div class="field full sel-field" data-sel-root="${esc(selectId)}">
        <label>${esc(label)}${required ? ' <span class="req">*</span>' : ''}</label>
        ${selectHtml}
        <div class="sel-grid ${variant}" role="listbox" aria-label="${esc(label)}">${cards || `<div class="sel-empty">No options available</div>`}</div>
        ${help ? `<span class="help">${help}</span>` : ''}
      </div>`;
  }

  function refreshSelectionCards(selectId) {
    const select = document.getElementById(selectId);
    const root = document.querySelector(`[data-sel-root="${selectId}"]`);
    if (!select || !root) return;
    const val = String(select.value ?? '');
    root.querySelectorAll('.sel-card').forEach((card) => {
      const on = String(card.dataset.value) === val;
      card.classList.toggle('selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderModeCards(selectId, modes, selectedId) {
    const select = document.getElementById(selectId);
    const grid = document.querySelector(`[data-sel-root="${selectId}"] .sel-grid`);
    if (!select || !grid) return;
    const list = modes || [];
    const current = String(selectedId || select.value || (list[0] && list[0]._id) || '');
    select.innerHTML = list.map((m) =>
      `<option value="${esc(m._id)}" ${String(m._id) === current ? 'selected' : ''}>${esc(m.name)}</option>`
    ).join('') || '<option value="">No modes</option>';
    if (!list.length) {
      grid.innerHTML = '<div class="sel-empty">No modes for this game</div>';
      return;
    }
    if (!list.some((m) => String(m._id) === String(select.value))) {
      select.value = String(list[0]._id);
    }
    grid.innerHTML = list.map((m) => {
      const look = modeVisual(m.name);
      const selected = String(m._id) === String(select.value);
      const imgSrc = m.image ? mediaUrl(m.image) : '';
      const media = imgSrc
        ? `<div class="sel-media"><img src="${esc(imgSrc)}" alt="" /><div class="sel-media-shade"></div></div>`
        : `<div class="sel-icon">${icon[look.ico] || icon.gamepad}</div>`;
      return `
        <button type="button" class="sel-card compact ${look.tone} ${selected ? 'selected' : ''}"
          data-sel-for="${esc(selectId)}" data-value="${esc(m._id)}"
          aria-pressed="${selected ? 'true' : 'false'}" role="option">
          <span class="sel-check" aria-hidden="true">${icon.check}</span>
          ${media}
          <span class="sel-copy">
            <span class="sel-title">${esc(m.name)}</span>
            <span class="sel-sub">${selected ? 'Selected' : 'Select'}</span>
          </span>
        </button>`;
    }).join('');
  }

  function bindSelection(rootEl = document) {
    rootEl.querySelectorAll('.sel-card[data-sel-for]').forEach((card) => {
      if (card.dataset.bound === '1') return;
      card.dataset.bound = '1';
      card.addEventListener('click', () => {
        const id = card.dataset.selFor;
        const select = document.getElementById(id);
        if (!select || select.disabled) return;
        select.value = card.dataset.value;
        refreshSelectionCards(id);
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          card.click();
        }
      });
    });
  }

  function imageField(name, current = '', label = 'Image', required = false) {
    const src = current || '';
    return `
      <div class="field full">
        <label>${esc(label)} ${required ? '<span class="req">*</span>' : ''}</label>
        <div class="uploader">
          <input type="hidden" name="${esc(name)}" id="img-${esc(name)}" value="${esc(src)}" />
          <div class="uploader-preview" id="prev-${esc(name)}">${src ? `<img src="${esc(mediaUrl(src))}" alt="" />` : '<span>Choose a JPG, PNG or WEBP</span>'}</div>
          <div class="uploader-actions">
            <label class="btn btn-ghost">Upload image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden data-upload="${esc(name)}" /></label>
          </div>
          <span class="help">JPG, PNG or WEBP. Large photos are compressed before upload.</span>
        </div>
      </div>`;
  }

  function bindImageUploads(root = document) {
    root.querySelectorAll('[data-upload]').forEach((input) => {
      input.onchange = async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const name = input.dataset.upload;
        const prev = document.getElementById(`prev-${name}`);
        if (prev) prev.innerHTML = '<span>Uploading…</span>';
        try {
          const data = await AdminAPI.upload(file);
          const stored = data.path || data.url;
          const shown = mediaUrl(data.path || data.url);
          const hidden = document.getElementById(`img-${name}`);
          if (hidden) hidden.value = stored;
          if (prev) prev.innerHTML = `<img src="${esc(shown)}" alt="" />`;
          toast('Image uploaded');
        } catch (err) {
          toast(err.message || 'Upload failed', 'err');
          if (prev) prev.innerHTML = '<span>Upload failed. Try another image.</span>';
        } finally {
          input.value = '';
        }
      };
    });
  }

  return {
    icon, esc, mediaUrl, img, toast, modal, closeModal, confirm, badgeClass, statusLabel, money, dt, dateOnly,
    pager, bindPager, actionsMenu, iconActions, bindActions, skeletonRows, empty, debounce, layout, bindShell, pageHead,
    imageField, bindImageUploads, kpiCard, mtTone, modeVisual, selectionField, refreshSelectionCards,
    renderModeCards, bindSelection,
  };
})();
