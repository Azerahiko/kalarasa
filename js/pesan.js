// FILE: js/pesan.js

let orderType = 'dine_in';
let tableNo = 1;
let menus = [];
let optionsConfig = {};
let activeCategory = 'minuman';
let cart = [];
let selectedMenu = null;
let modalQty = 1;
let appliedVoucher = null;

function formatMejaLabel(no) {
  if (no >= 1 && no <= 12) return `Meja ${no} - Indoor`;
  if (no >= 13 && no <= 20) return `Meja ${no} - Outdoor`;
  return `Meja ${no}`;
}

function syncModeUI() {
  const isTakeAway = orderType === 'take_away';
  document.getElementById('mode-dinein').className = `btn btn-sm ${!isTakeAway ? 'btn-accent' : 'btn-outline'}`;
  document.getElementById('mode-takeaway').className = `btn btn-sm ${isTakeAway ? 'btn-accent' : 'btn-outline'}`;
  document.getElementById('meja-picker-row').style.display = isTakeAway ? 'none' : 'flex';

  const locText = isTakeAway ? 'Take-away' : formatMejaLabel(tableNo);
  document.getElementById('order-context-label').textContent = locText;
  document.getElementById('location-badge').textContent = locText;

  const nameInput = document.getElementById('customer-name');
  const reqMark = document.getElementById('name-req-mark');
  if (isTakeAway) {
    reqMark.style.display = 'inline';
    nameInput.placeholder = 'Wajib isi nama pelanggan untuk Take-away';
  } else {
    reqMark.style.display = 'none';
    nameInput.placeholder = 'Nama pemesan (opsional)';
  }
}

function initContext() {
  const params = new URLSearchParams(window.location.search);
  const typeParam = params.get('type');
  const mejaParam = params.get('meja');

  if (typeParam === 'take_away' || mejaParam === '0') {
    orderType = 'take_away';
    tableNo = 0;
  } else if (mejaParam !== null && mejaParam !== '') {
    const n = Number(mejaParam);
    if (!Number.isInteger(n) || n < 1 || n > 20) {
      document.getElementById('invalid-box').style.display = 'block';
      document.getElementById('order-app').style.display = 'none';
      document.getElementById('invalid-msg').textContent =
        `Nomor meja "${mejaParam}" tidak valid. Pilih nomor meja 1 sampai 20.`;
      document.getElementById('order-context-label').textContent = 'Meja tidak valid';
      return false;
    }
    orderType = 'dine_in';
    tableNo = n;
    document.getElementById('meja-select').value = String(n);
  } else {
    orderType = 'dine_in';
    tableNo = 1;
    document.getElementById('meja-select').value = '1';
  }

  document.getElementById('invalid-box').style.display = 'none';
  document.getElementById('order-app').style.display = 'block';
  syncModeUI();
  return true;
}

async function loadInitialData() {
  const [cfgRes, menuRes] = await Promise.all([api('config'), api('menu_list')]);

  if (cfgRes.ok && cfgRes.data && cfgRes.data.options) {
    optionsConfig = cfgRes.data.options;
  } else {
    toast(cfgRes.msg || 'Gagal memuat konfigurasi opsi.');
  }

  if (menuRes.ok && Array.isArray(menuRes.data)) {
    menus = menuRes.data;
    renderMenus();
  } else {
    toast(menuRes.msg || 'Gagal memuat daftar menu.');
  }
}

function renderMenus() {
  const grid = document.getElementById('menu-grid');
  const filtered = menus.filter((m) => m.category === activeCategory);

  if (!filtered.length) {
    grid.innerHTML = '<div class="card">Belum ada menu di kategori ini.</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((m) => {
      const habis = Number(m.stock) <= 0 || Number(m.is_active) === 0;
      return `
        <div class="menu-card ${habis ? 'sold-out' : ''}" data-id="${m.id}" data-habis="${habis ? '1' : '0'}">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:6px;">
              <span class="badge ${m.division === 'bar' ? 'badge-info' : 'badge-warn'}">${m.division.toUpperCase()}</span>
              ${habis ? '<span class="badge badge-err">Habis</span>' : `<small style="color:var(--muted);font-size:0.75rem;font-weight:700;">Stok: ${m.stock}</small>`}
            </div>
            <div class="menu-name">${escapeHtml(m.name)}</div>
          </div>
          <div class="menu-price">${rupiah(m.price)}</div>
        </div>
      `;
    })
    .join('');

  grid.querySelectorAll('.menu-card').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.dataset.habis === '1') {
        toast('Menu ini sedang habis.');
        return;
      }
      const menu = menus.find((x) => Number(x.id) === Number(card.dataset.id));
      if (menu) openOptionModal(menu);
    });
  });
}

function openOptionModal(menu) {
  selectedMenu = menu;
  modalQty = 1;
  document.getElementById('opt-menu-name').textContent = menu.name;
  document.getElementById('opt-base-price').textContent = `Harga dasar: ${rupiah(menu.price)}`;
  document.getElementById('opt-note').value = '';
  document.getElementById('opt-qty-val').textContent = '1';

  const container = document.getElementById('opt-groups-container');
  const catOpts = optionsConfig[menu.category] || {};
  let html = '';

  for (const [groupName, spec] of Object.entries(catOpts)) {
    const isSingle = spec.type === 'single';
    const reqBadge = spec.required
      ? '<span class="badge badge-warn">Wajib</span>'
      : '<span style="font-size:0.75rem;color:var(--muted);font-weight:700;">Opsional</span>';

    html += `<div class="opt-group" data-group="${escapeHtml(groupName)}" data-type="${spec.type}" data-required="${spec.required ? '1' : '0'}">
      <div class="opt-title"><span>${escapeHtml(groupName)}</span>${reqBadge}</div>`;

    const entries = Object.entries(spec.choices || {});
    entries.forEach(([choiceName, extraPrice], idx) => {
      const checked = isSingle && idx === 0 ? 'checked' : '';
      const inputType = isSingle ? 'radio' : 'checkbox';
      const inputName = 'opt_' + groupName.replace(/\s+/g, '_');
      const priceLabel = Number(extraPrice) > 0 ? `+${rupiah(extraPrice)}` : 'Gratis';

      html += `
        <label class="opt-choice">
          <span>
            <input type="${inputType}" name="${escapeHtml(inputName)}" value="${escapeHtml(choiceName)}" data-price="${Number(extraPrice)}" ${checked} />
            ${escapeHtml(choiceName)}
          </span>
          <span style="font-size:0.82rem;color:var(--muted);">${priceLabel}</span>
        </label>
      `;
    });

    html += '</div>';
  }

  container.innerHTML = html;
  container.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('change', updateModalTotal);
  });

  updateModalTotal();
  document.getElementById('opt-modal').classList.add('open');
}

function readModalSelections() {
  const container = document.getElementById('opt-groups-container');
  const groups = container.querySelectorAll('.opt-group');
  const chosen = {};
  let extraPerUnit = 0;

  for (const g of groups) {
    const groupName = g.dataset.group;
    const type = g.dataset.type;
    const required = g.dataset.required === '1';
    const checkedInputs = Array.from(g.querySelectorAll('input:checked'));

    if (required && checkedInputs.length === 0) {
      return { valid: false, missing: groupName };
    }

    if (type === 'single') {
      if (checkedInputs[0]) {
        chosen[groupName] = checkedInputs[0].value;
        extraPerUnit += Number(checkedInputs[0].dataset.price || 0);
      }
    } else {
      const list = checkedInputs.map((i) => {
        extraPerUnit += Number(i.dataset.price || 0);
        return i.value;
      });
      if (list.length > 0) {
        chosen[groupName] = list;
      }
    }
  }

  return { valid: true, options: chosen, extraPerUnit };
}

function updateModalTotal() {
  if (!selectedMenu) return;
  const parsed = readModalSelections();
  const extra = parsed.valid ? parsed.extraPerUnit : 0;
  const total = (Number(selectedMenu.price) + extra) * modalQty;
  document.getElementById('opt-add-btn').textContent = `Tambah ke Keranjang - ${rupiah(total)}`;
}

function formatOptionsSummary(optionsObj) {
  const parts = [];
  for (const [k, v] of Object.entries(optionsObj || {})) {
    if (Array.isArray(v)) {
      if (v.length) parts.push(`${k}: ${v.join(', ')}`);
    } else if (v !== null && v !== '') {
      parts.push(`${k}: ${v}`);
    }
  }
  return parts.join(' • ');
}

function addCurrentToCart() {
  if (!selectedMenu) return;
  const parsed = readModalSelections();
  if (!parsed.valid) {
    toast(`Pilih opsi wajib: ${parsed.missing}`);
    return;
  }

  const note = document.getElementById('opt-note').value.trim();
  const unitPrice = Number(selectedMenu.price) + parsed.extraPerUnit;
  const key = JSON.stringify({ id: selectedMenu.id, options: parsed.options, note });

  const existing = cart.find((c) => c.key === key);
  if (existing) {
    existing.qty += modalQty;
  } else {
    cart.push({
      key,
      menu_id: Number(selectedMenu.id),
      name: selectedMenu.name,
      base_price: Number(selectedMenu.price),
      options: parsed.options,
      options_price: parsed.extraPerUnit,
      unit_price: unitPrice,
      qty: modalQty,
      note,
    });
  }

  document.getElementById('opt-modal').classList.remove('open');
  toast('Ditambahkan ke keranjang');
  renderCart();
}

function getCartSubtotal() {
  return cart.reduce((sum, item) => sum + item.unit_price * item.qty, 0);
}

function renderCart() {
  const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = getCartSubtotal();
  const bar = document.getElementById('cart-bar');

  if (totalQty === 0) {
    bar.style.display = 'none';
    document.getElementById('cart-modal').classList.remove('open');
    appliedVoucher = null;
    return;
  }

  bar.style.display = 'flex';
  document.getElementById('cart-bar-count').textContent = `${totalQty} Item di Keranjang`;
  document.getElementById('cart-bar-total').textContent = rupiah(subtotal);

  const listEl = document.getElementById('cart-items-list');
  listEl.innerHTML = cart
    .map((item, idx) => {
      const optStr = formatOptionsSummary(item.options);
      return `
        <div class="cart-item">
          <div style="flex:1;">
            <div style="font-weight:800;">${escapeHtml(item.name)}</div>
            ${optStr ? `<div style="font-size:0.78rem;color:var(--muted);">${escapeHtml(optStr)}</div>` : ''}
            ${item.note ? `<div style="font-size:0.78rem;color:var(--warn);font-weight:700;">Catatan: ${escapeHtml(item.note)}</div>` : ''}
            <div style="font-size:0.86rem;font-weight:700;margin-top:4px;">${rupiah(item.unit_price * item.qty)}</div>
          </div>
          <div class="qty-ctrl">
            <button type="button" class="qty-btn" data-act="dec" data-idx="${idx}">-</button>
            <strong>${item.qty}</strong>
            <button type="button" class="qty-btn" data-act="inc" data-idx="${idx}">+</button>
            <button type="button" class="btn btn-sm btn-err" data-act="del" data-idx="${idx}" title="Hapus">&times;</button>
          </div>
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll('button[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      const act = btn.dataset.act;
      if (act === 'inc') cart[idx].qty += 1;
      else if (act === 'dec') {
        cart[idx].qty -= 1;
        if (cart[idx].qty <= 0) cart.splice(idx, 1);
      } else if (act === 'del') {
        cart.splice(idx, 1);
      }
      if (appliedVoucher) revalidateVoucherSilent();
      renderCart();
    });
  });

  let discount = 0;
  const discRow = document.getElementById('cart-discount-row');
  if (appliedVoucher && subtotal >= appliedVoucher.min_spend) {
    discount = appliedVoucher.discount;
    discRow.style.display = 'flex';
    document.getElementById('cart-discount').textContent = '- ' + rupiah(discount);
  } else {
    discRow.style.display = 'none';
  }

  document.getElementById('cart-subtotal').textContent = rupiah(subtotal);
  document.getElementById('cart-grand-total').textContent = rupiah(Math.max(0, subtotal - discount));
}

async function revalidateVoucherSilent() {
  const code = document.getElementById('voucher-input').value.trim().toUpperCase();
  if (!code) return;
  const res = await api('voucher_check', { code, subtotal: getCartSubtotal() }, 'POST');
  if (res.ok && res.data) {
    appliedVoucher = res.data;
    document.getElementById('voucher-msg').textContent = res.msg;
    document.getElementById('voucher-msg').style.color = 'var(--ok)';
  } else {
    appliedVoucher = null;
    document.getElementById('voucher-msg').textContent = res.msg || '';
    document.getElementById('voucher-msg').style.color = 'var(--err)';
  }
}

async function applyVoucher() {
  const code = document.getElementById('voucher-input').value.trim().toUpperCase();
  const msgEl = document.getElementById('voucher-msg');
  if (!code) {
    appliedVoucher = null;
    msgEl.textContent = '';
    renderCart();
    return;
  }
  const res = await api('voucher_check', { code, subtotal: getCartSubtotal() }, 'POST');
  if (res.ok && res.data) {
    appliedVoucher = res.data;
    msgEl.textContent = res.msg;
    msgEl.style.color = 'var(--ok)';
  } else {
    appliedVoucher = null;
    msgEl.textContent = res.msg || 'Voucher tidak valid.';
    msgEl.style.color = 'var(--err)';
  }
  renderCart();
}

async function submitOrder() {
  if (!cart.length) {
    toast('Keranjang masih kosong.');
    return;
  }

  if (orderType === 'dine_in') {
    const n = parseInt(document.getElementById('meja-select').value, 10);
    if (isNaN(n) || n < 1 || n > 20) {
      toast('Nomor meja harus antara 1 sampai 20.');
      return;
    }
    tableNo = n;
  }

  const customerName = document.getElementById('customer-name').value.trim();
  if (orderType === 'take_away' && !customerName) {
    toast('Nama pemesan wajib diisi untuk Take-away.');
    document.getElementById('cart-modal').classList.remove('open');
    document.getElementById('customer-name').focus();
    return;
  }

  const btn = document.getElementById('btn-submit-order');
  btn.disabled = true;
  btn.textContent = 'Mengirim pesanan...';

  const payload = {
    order_type: orderType,
    table_no: orderType === 'dine_in' ? tableNo : 0,
    customer_name: customerName || 'Pelanggan',
    voucher_code: appliedVoucher ? appliedVoucher.code : '',
    items: cart.map((c) => ({
      menu_id: c.menu_id,
      qty: c.qty,
      options: c.options,
      note: c.note,
    })),
  };

  const res = await api('order_create', payload, 'POST');
  btn.disabled = false;
  btn.textContent = 'Kirim Pesanan Sekarang';

  if (!res.ok) {
    toast(res.msg || 'Gagal membuat pesanan.', 3800);
    await loadInitialData();
    return;
  }

  const code = res.data && res.data.code;
  if (code) {
    window.location.href = `status.html?code=${encodeURIComponent(code)}`;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', () => {
  initContext();
  loadInitialData();

  document.getElementById('mode-dinein').addEventListener('click', () => {
    orderType = 'dine_in';
    const n = parseInt(document.getElementById('meja-select').value, 10);
    tableNo = (!isNaN(n) && n >= 1 && n <= 20) ? n : 1;
    document.getElementById('meja-select').value = String(tableNo);
    syncModeUI();
  });

  document.getElementById('mode-takeaway').addEventListener('click', () => {
    orderType = 'take_away';
    tableNo = 0;
    syncModeUI();
  });

  document.getElementById('meja-select').addEventListener('change', () => {
    const n = parseInt(document.getElementById('meja-select').value, 10);
    if (isNaN(n) || n < 1 || n > 20) {
      toast('Nomor meja harus 1 sampai 20.');
      tableNo = 1;
      document.getElementById('meja-select').value = '1';
    } else {
      tableNo = n;
    }
    syncModeUI();
  });

  const resetBtn = document.getElementById('btn-reset-meja');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      window.location.href = 'index.html?meja=1';
    });
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeCategory = btn.dataset.cat;
      renderMenus();
    });
  });

  document.getElementById('opt-close').addEventListener('click', () => {
    document.getElementById('opt-modal').classList.remove('open');
  });
  document.getElementById('opt-qty-minus').addEventListener('click', () => {
    if (modalQty > 1) {
      modalQty -= 1;
      document.getElementById('opt-qty-val').textContent = String(modalQty);
      updateModalTotal();
    }
  });
  document.getElementById('opt-qty-plus').addEventListener('click', () => {
    if (selectedMenu && modalQty < Number(selectedMenu.stock)) {
      modalQty += 1;
      document.getElementById('opt-qty-val').textContent = String(modalQty);
      updateModalTotal();
    } else {
      toast('Jumlah melebihi stok tersedia.');
    }
  });
  document.getElementById('opt-add-btn').addEventListener('click', addCurrentToCart);

  document.getElementById('cart-bar').addEventListener('click', () => {
    renderCart();
    document.getElementById('cart-modal').classList.add('open');
  });
  document.getElementById('cart-close').addEventListener('click', () => {
    document.getElementById('cart-modal').classList.remove('open');
  });
  document.getElementById('voucher-apply-btn').addEventListener('click', applyVoucher);
  document.getElementById('btn-submit-order').addEventListener('click', submitOrder);
});