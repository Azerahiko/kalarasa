// FILE: js/kds.js

let division = 'bar';
let tickets = [];
let divisionMenus = [];
let knownOrderIds = null;
let serverOffsetMs = 0;

function playNewTicketBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const freqs = [880, 1108.73];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.18, ctx.currentTime + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.12 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.12);
      osc.stop(ctx.currentTime + idx * 0.12 + 0.3);
    });
  } catch (e) {}
}

function initDivision() {
  const params = new URLSearchParams(window.location.search);
  const divParam = (params.get('div') || 'bar').toLowerCase();
  division = divParam === 'dapur' ? 'dapur' : 'bar';

  const label = division === 'bar' ? 'Layar Bar (Minuman)' : 'Layar Dapur (Makanan)';
  document.title = `${label} - KDS Kala Rasa`;
  document.getElementById('kds-heading').textContent = label;
  document.getElementById('modal-div-name').textContent = division.toUpperCase();

  document.getElementById('link-bar').style.fontWeight = division === 'bar' ? '800' : '400';
  document.getElementById('link-dapur').style.fontWeight = division === 'dapur' ? '800' : '400';
}

function parseSqlDate(dateStr) {
  if (!dateStr) return Date.now();
  return new Date(dateStr.replace(' ', 'T')).getTime();
}

function formatElapsed(createdAt) {
  const now = Date.now() + serverOffsetMs;
  const diffSec = Math.max(0, Math.floor((now - parseSqlDate(createdAt)) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    mins,
    text: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
  };
}

function renderVariantBadges(optionsJson) {
  if (!optionsJson) return '';
  let obj = optionsJson;
  if (typeof optionsJson === 'string') {
    try {
      obj = JSON.parse(optionsJson);
    } catch (e) {
      return '';
    }
  }
  const badges = [];
  for (const [key, val] of Object.entries(obj || {})) {
    if (Array.isArray(val)) {
      val.forEach((v) => {
        badges.push(`<span class="var-badge highlight">+${escapeHtml(v)}</span>`);
      });
    } else if (val !== null && val !== '') {
      const text = key === 'Level pedas' ? `Pedas Lv.${val}` : `${val}`;
      const isHighlight = val !== 'Normal' && val !== 'Regular' && val !== '0';
      badges.push(`<span class="var-badge ${isHighlight ? 'highlight' : ''}">${escapeHtml(text)}</span>`);
    }
  }
  return badges.length ? `<div class="variant-badges">${badges.join('')}</div>` : '';
}

function renderTickets() {
  const grid = document.getElementById('kds-grid');
  const emptyBox = document.getElementById('kds-empty');
  const countBadge = document.getElementById('ticket-count-badge');

  countBadge.textContent = `${tickets.length} Tiket`;

  if (!tickets.length) {
    grid.innerHTML = '';
    emptyBox.style.display = 'block';
    return;
  }

  emptyBox.style.display = 'none';

  grid.innerHTML = tickets
    .map((t) => {
      const elapsed = formatElapsed(t.created_at);
      let urgencyCls = '';
      if (elapsed.mins >= 15) urgencyCls = 'danger-15';
      else if (elapsed.mins >= 10) urgencyCls = 'warn-10';

      const headerTitle =
        t.order_type === 'take_away' || Number(t.table_no) <= 0
          ? `Take-away &bull; ${escapeHtml(t.customer_name)}`
          : `Meja ${t.table_no}`;

      const otherProgress = t.other_division
        ? `${t.other_division.label}: ${t.other_division.ready}/${t.other_division.total} siap`
        : 'Tidak ada item divisi lain';

      const hasUnready = t.items.some((it) => it.status !== 'ready' && it.status !== 'served');

      const itemsHtml = t.items
        .map((it) => {
          const isReady = it.status === 'ready' || it.status === 'served';
          const isPrep = it.status === 'preparing';

          let actionBtn = '';
          if (it.status === 'queued') {
            actionBtn = `<button type="button" class="btn btn-sm btn-accent" data-act="start" data-id="${it.id}">Mulai</button>`;
          } else if (isPrep) {
            actionBtn = `<button type="button" class="btn btn-sm btn-ok" data-act="ready" data-id="${it.id}">Siap</button>`;
          } else {
            actionBtn = `<span class="badge badge-ok">Siap</span>`;
          }

          return `
            <div class="kds-item ${isReady ? 'is-ready' : ''}">
              <div class="kds-item-top">
                <div class="kds-item-name">
                  ${it.qty}x ${escapeHtml(it.menu_name)}
                  ${it.is_addon ? '<span class="badge-addon">TAMBAHAN</span>' : ''}
                </div>
                ${actionBtn}
              </div>
              ${renderVariantBadges(it.options_json)}
              ${
                it.note
                  ? `<div class="allergy-note"><span>&#9888;&#65039;</span><span>${escapeHtml(it.note)}</span></div>`
                  : ''
              }
              <div class="item-actions">
                <span style="font-size:0.75rem;color:var(--muted);">
                  ${isReady ? 'Selesai dibuat' : isPrep ? 'Sedang dikerjakan...' : 'Menunggu antrean'}
                </span>
                <button type="button" class="btn btn-sm btn-outline" style="font-size:0.72rem;padding:3px 7px;color:var(--err);" data-act="soldout" data-menu-id="${it.menu_id}" data-menu-name="${escapeHtml(it.menu_name)}">
                  Tandai Habis
                </button>
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <article class="ticket ${urgencyCls}" data-order-id="${t.order_id}" data-created="${escapeHtml(t.created_at)}">
          <div class="ticket-head">
            <div>
              <div class="ticket-title">${headerTitle}</div>
              <div class="ticket-code">${escapeHtml(t.code)}</div>
            </div>
            <div class="timer-pill" data-timer="${escapeHtml(t.created_at)}">${elapsed.text}</div>
          </div>

          <div class="other-div-bar">
            <span>Progres Lain:</span>
            <span>${escapeHtml(otherProgress)}</span>
          </div>

          <div class="ticket-body">
            ${itemsHtml}
          </div>

          <div class="ticket-foot">
            <button type="button" class="btn btn-ok btn-block" data-act="all-ready" data-order-id="${t.order_id}" ${hasUnready ? '' : 'disabled'}>
              Semua Siap
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  bindTicketEvents();
}

function bindTicketEvents() {
  const grid = document.getElementById('kds-grid');

  grid.querySelectorAll('button[data-act="start"]').forEach((btn) => {
    btn.addEventListener('click', () => updateItemStatus(Number(btn.dataset.id), 'preparing'));
  });

  grid.querySelectorAll('button[data-act="ready"]').forEach((btn) => {
    btn.addEventListener('click', () => updateItemStatus(Number(btn.dataset.id), 'ready'));
  });

  grid.querySelectorAll('button[data-act="all-ready"]').forEach((btn) => {
    btn.addEventListener('click', () => markTicketAllReady(Number(btn.dataset.orderId)));
  });

  grid.querySelectorAll('button[data-act="soldout"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const menuId = Number(btn.dataset.menuId);
      const menuName = btn.dataset.menuName;
      if (confirm(`Tandai menu "${menuName}" HABIS (stok = 0)?`)) {
        toggleMenuSoldOut(menuId);
      }
    });
  });
}

async function updateItemStatus(itemId, status) {
  const res = await api('kds_update', { mode: 'item_update', item_id: itemId, status, division }, 'POST');
  if (!res.ok) {
    toast(res.msg || 'Gagal memperbarui item.');
    return;
  }
  await fetchKds();
}

async function markTicketAllReady(orderId) {
  const res = await api('kds_update', { mode: 'all_ready', order_id: orderId, division }, 'POST');
  if (!res.ok) {
    toast(res.msg || 'Gagal menyelesaikan tiket.');
    return;
  }
  toast('Semua item divisi ini ditandai Siap');
  await fetchKds();
}

async function toggleMenuSoldOut(menuId) {
  const res = await api('kds_update', { mode: 'stock_toggle', menu_id: menuId }, 'POST');
  if (!res.ok) {
    toast(res.msg || 'Gagal mengubah stok menu.');
    return;
  }
  toast(res.msg || 'Stok menu diperbarui.');
  await fetchKds();
  renderDivisionMenuModal();
}

function renderDivisionMenuModal() {
  const box = document.getElementById('div-menu-list');
  if (!divisionMenus.length) {
    box.innerHTML = '<p style="color:var(--muted);">Tidak ada menu.</p>';
    return;
  }

  box.innerHTML = divisionMenus
    .map((m) => {
      const habis = Number(m.stock) <= 0;
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);gap:8px;">
          <div>
            <strong>${escapeHtml(m.name)}</strong>
            <div style="font-size:0.8rem;color:${habis ? 'var(--err)' : 'var(--muted)'};">
              ${habis ? 'HABIS (Stok: 0)' : `Sisa stok: ${m.stock}`}
            </div>
          </div>
          <button type="button" class="btn btn-sm ${habis ? 'btn-outline' : 'btn-err'}" data-menu-id="${m.id}" ${habis ? 'disabled' : ''}>
            ${habis ? 'Habis' : 'Tandai Habis'}
          </button>
        </div>
      `;
    })
    .join('');

  box.querySelectorAll('button[data-menu-id]').forEach((btn) => {
    btn.addEventListener('click', () => toggleMenuSoldOut(Number(btn.dataset.menuId)));
  });
}

async function fetchKds() {
  const res = await api('kds_list', { div: division });
  if (!res.ok || !res.data) return;

  if (res.data.server_time) {
    serverOffsetMs = parseSqlDate(res.data.server_time) - Date.now();
  }

  const newTickets = res.data.tickets || [];
  divisionMenus = res.data.menus || [];

  const currentIds = new Set(newTickets.map((t) => Number(t.order_id)));
  if (knownOrderIds !== null) {
    let hasNew = false;
    for (const id of currentIds) {
      if (!knownOrderIds.has(id)) {
        hasNew = true;
        break;
      }
    }
    if (hasNew) {
      playNewTicketBeep();
      toast('Pesanan baru masuk!');
    }
  }
  knownOrderIds = currentIds;

  tickets = newTickets;
  renderTickets();
}

function updateLiveTimers() {
  document.querySelectorAll('.ticket[data-created]').forEach((card) => {
    const created = card.dataset.created;
    const elapsed = formatElapsed(created);
    const pill = card.querySelector('.timer-pill');
    if (pill) pill.textContent = elapsed.text;

    card.classList.remove('warn-10', 'danger-15');
    if (elapsed.mins >= 15) card.classList.add('danger-15');
    else if (elapsed.mins >= 10) card.classList.add('warn-10');
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', async () => {
  initDivision();
  const user = await requireAuth([division, 'owner']);
  if (!user) return;

  const topLinks = document.querySelector('.topbar div:last-child');
  if (topLinks) {
    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-sm btn-outline';
    logoutBtn.style.cssText = 'color:#fff;border-color:rgba(255,255,255,0.4);background:transparent;';
    logoutBtn.textContent = `Logout (${user.username})`;
    logoutBtn.addEventListener('click', logoutStaff);
    topLinks.appendChild(logoutBtn);
  }

  document.getElementById('btn-sound-test').addEventListener('click', () => {
    playNewTicketBeep();
    toast('Notifikasi suara aktif');
  });

  document.getElementById('btn-menu-stock').addEventListener('click', () => {
    renderDivisionMenuModal();
    document.getElementById('stock-modal').classList.add('open');
  });

  document.getElementById('stock-modal-close').addEventListener('click', () => {
    document.getElementById('stock-modal').classList.remove('open');
  });

  poll(fetchKds, 4000);
  setInterval(updateLiveTimers, 1000);
});