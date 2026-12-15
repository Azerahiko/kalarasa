// FILE: js/kasir.js

let activeOrders = [];
let areaFilter = 'all';
let selectedOrderId = null;
let selectedPayMethod = 'cash';
let draftVoucher = null;
let voidTarget = null;
let pollTimer = null;
let serverOffsetMs = 0;

function parseSqlDate(dateStr) {
  if (!dateStr) return Date.now();
  return new Date(dateStr.replace(' ', 'T')).getTime();
}

function formatWaitMinutes(createdAt) {
  const diffSec = Math.max(0, Math.floor((Date.now() + serverOffsetMs - parseSqlDate(createdAt)) / 1000));
  const mins = Math.floor(diffSec / 60);
  return `${mins} mnt`;
}

function parseMoneyInput(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

function formatMoneyInput(num) {
  const n = Math.max(0, Math.round(Number(num) || 0));
  return n.toLocaleString('id-ID');
}

function setCashInputValue(num) {
  const inp = document.getElementById('cash-received');
  if (!inp) return;
  const n = Math.max(0, Math.round(Number(num) || 0));
  inp.value = n > 0 ? formatMoneyInput(n) : '';
}

async function verifyAndStart() {
  const user = await requireAuth(['kasir', 'owner']);
  if (!user) return;

  const pinBtn = document.getElementById('btn-change-pin');
  if (pinBtn) {
    pinBtn.textContent = `Logout (${user.username})`;
    pinBtn.onclick = logoutStaff;
  }

  document.getElementById('denied-view').style.display = 'none';
  document.getElementById('kasir-view').style.display = 'block';

  await fetchKasirOrders();
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(fetchKasirOrders, 5000);
}

function handleOrdersResponse(res) {
  if (!res.ok || !res.data) return;
  if (res.data.server_time) {
    serverOffsetMs = parseSqlDate(res.data.server_time) - Date.now();
  }
  activeOrders = res.data.orders || [];
  renderTables();
  renderTakeAway();

  if (selectedOrderId !== null) {
    const stillExists = activeOrders.find((o) => Number(o.id) === Number(selectedOrderId));
    if (stillExists) {
      renderOrderDetail(stillExists, false);
    } else {
      document.getElementById('detail-modal').classList.remove('open');
      selectedOrderId = null;
    }
  }
}

async function fetchKasirOrders() {
  const res = await api('kasir_orders');
  if (!res.ok) {
    if (res.msg && res.msg.toLowerCase().includes('sesi')) {
      window.location.href = 'login.html?next=kasir.html';
    }
    return;
  }
  handleOrdersResponse(res);
}

function isOrderAllReady(order) {
  const activeItems = (order.items || []).filter((it) => it.status !== 'cancelled');
  if (!activeItems.length) return false;
  return activeItems.every((it) => it.status === 'ready' || it.status === 'served');
}

function renderTables() {
  const grid = document.getElementById('table-grid');
  const tableMap = {};
  activeOrders.forEach((o) => {
    if (o.order_type === 'dine_in' && Number(o.table_no) >= 1 && Number(o.table_no) <= 20) {
      tableMap[Number(o.table_no)] = o;
    }
  });

  let html = '';
  for (let no = 1; no <= 20; no++) {
    const isIndoor = no <= 12;
    if (areaFilter === 'indoor' && !isIndoor) continue;
    if (areaFilter === 'outdoor' && isIndoor) continue;

    const ord = tableMap[no] || null;
    let cls = 'k-tile';
    let statusText = 'Kosong';
    let totalText = '-';

    if (ord) {
      const waitPay = isOrderAllReady(ord);
      cls += waitPay ? ' wait-pay' : ' occupied';
      statusText = waitPay ? 'Siap Bayar' : 'Terisi';
      totalText = rupiah(ord.total);
    }

    html += `
      <div class="${cls}" data-table="${no}" data-order-id="${ord ? ord.id : ''}">
        <div class="k-tile-num">Meja ${no}</div>
        <div class="k-tile-area">${isIndoor ? 'Indoor' : 'Outdoor'}</div>
        <div class="k-tile-status">${statusText}</div>
        <div class="k-tile-total">${totalText}</div>
      </div>
    `;
  }

  grid.innerHTML = html;
  grid.querySelectorAll('.k-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      const oid = tile.dataset.orderId;
      if (!oid) {
        toast(`Meja ${tile.dataset.table} sedang kosong.`);
        return;
      }
      const ord = activeOrders.find((o) => Number(o.id) === Number(oid));
      if (ord) openOrderDetail(ord);
    });
  });
}

function renderTakeAway() {
  const listEl = document.getElementById('takeaway-list');
  const taOrders = activeOrders.filter((o) => o.order_type === 'take_away' || Number(o.table_no) <= 0);
  document.getElementById('ta-count').textContent = `${taOrders.length} Aktif`;

  if (!taOrders.length) {
    listEl.innerHTML = '<p style="color:var(--muted);font-size:0.88rem;">Tidak ada antrean take-away aktif.</p>';
    return;
  }

  listEl.innerHTML = taOrders
    .map((o) => {
      const waitPay = isOrderAllReady(o);
      const badgeCls = waitPay ? 'badge-ok' : 'badge-info';
      const badgeText = waitPay ? 'Siap Bayar' : 'Diproses';
      return `
        <div class="ta-card ${waitPay ? 'wait-pay' : ''}" data-order-id="${o.id}">
          <div>
            <div style="font-weight:800;">${escapeHtml(o.customer_name)}</div>
            <div style="font-size:0.78rem;color:var(--muted);">${escapeHtml(o.code)} &bull; Tunggu ${formatWaitMinutes(o.created_at)}</div>
            <div style="font-size:0.86rem;font-weight:700;color:var(--primary);margin-top:2px;">${rupiah(o.total)}</div>
          </div>
          <span class="badge ${badgeCls}">${badgeText}</span>
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll('.ta-card').forEach((card) => {
    card.addEventListener('click', () => {
      const ord = activeOrders.find((o) => Number(o.id) === Number(card.dataset.orderId));
      if (ord) openOrderDetail(ord);
    });
  });
}

function openOrderDetail(order) {
  selectedOrderId = Number(order.id);
  draftVoucher = order.voucher_code
    ? { code: order.voucher_code, discount: Number(order.discount) }
    : null;

  document.getElementById('det-voucher-code').value = order.voucher_code || '';
  document.getElementById('det-voucher-msg').textContent = order.voucher_code
    ? `Voucher ${order.voucher_code} aktif`
    : '';
  document.getElementById('det-voucher-msg').style.color = 'var(--ok)';

  selectedPayMethod = 'cash';
  document.querySelectorAll('.pay-opt').forEach((b) => {
    b.classList.toggle('active', b.dataset.method === 'cash');
  });
  document.getElementById('cash-panel').style.display = 'block';
  document.getElementById('cash-received').value = '';

  renderOrderDetail(order, true);
  document.getElementById('detail-modal').classList.add('open');
}

function formatOptionsInline(optionsJson) {
  if (!optionsJson) return '';
  let obj = optionsJson;
  if (typeof optionsJson === 'string') {
    try {
      obj = JSON.parse(optionsJson);
    } catch (e) {
      return '';
    }
  }
  const arr = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (Array.isArray(v) && v.length) arr.push(`${k}: ${v.join(', ')}`);
    else if (v !== null && v !== '') arr.push(`${k}: ${v}`);
  }
  return arr.join(' • ');
}

function getEffectiveTotals(order) {
  const subtotal = Number(order.subtotal) || 0;
  let discount = Number(order.discount) || 0;
  if (draftVoucher) {
    discount = Number(draftVoucher.discount) || 0;
  }
  if (discount > subtotal) discount = subtotal;
  const total = Math.max(0, subtotal - discount);
  return { subtotal, discount, total };
}

function renderOrderDetail(order, resetCash = false) {
  const loc =
    order.order_type === 'take_away' || Number(order.table_no) <= 0
      ? `Take-away (${order.customer_name})`
      : `Meja ${order.table_no} (${order.table_no <= 12 ? 'Indoor' : 'Outdoor'})`;

  document.getElementById('det-title').textContent = loc;
  document.getElementById('det-sub').textContent = `${order.code} • ${order.customer_name}`;

  const itemsEl = document.getElementById('det-items');
  itemsEl.innerHTML = (order.items || [])
    .map((it) => {
      const isCancelled = it.status === 'cancelled';
      const optStr = formatOptionsInline(it.options_json);
      return `
        <div class="detail-item ${isCancelled ? 'cancelled' : ''}">
          <div style="flex:1;">
            <div><strong>${it.qty}x ${escapeHtml(it.menu_name)}</strong></div>
            ${optStr ? `<div style="font-size:0.76rem;color:var(--muted);">${escapeHtml(optStr)}</div>` : ''}
            ${it.note ? `<div style="font-size:0.76rem;color:var(--warn);">Catatan: ${escapeHtml(it.note)}</div>` : ''}
            <div style="font-size:0.82rem;font-weight:600;">${rupiah(it.subtotal)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="badge ${isCancelled ? 'badge-err' : it.status === 'ready' ? 'badge-ok' : 'badge-info'}">
              ${isCancelled ? 'Batal' : it.status === 'ready' ? 'Siap' : it.status === 'preparing' ? 'Proses' : 'Antre'}
            </span>
            ${
              !isCancelled
                ? `<button type="button" class="btn btn-sm btn-outline" style="color:var(--err);padding:3px 7px;font-size:0.74rem;" data-void-item="${it.id}" data-void-label="${it.qty}x ${escapeHtml(it.menu_name)}">Void</button>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');

  itemsEl.querySelectorAll('button[data-void-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openVoidModal({
        mode: 'item',
        orderId: Number(order.id),
        itemId: Number(btn.dataset.voidItem),
        label: btn.dataset.voidLabel,
      });
    });
  });

  const totals = getEffectiveTotals(order);
  document.getElementById('det-subtotal').textContent = rupiah(totals.subtotal);
  document.getElementById('det-discount').textContent = '- ' + rupiah(totals.discount);
  document.getElementById('det-total').textContent = rupiah(totals.total);

  renderQuickCashButtons(totals.total);
  if (resetCash) {
    setCashInputValue(totals.total);
  }
  updateCashChange(totals.total);
}

function renderQuickCashButtons(total) {
  const wrap = document.getElementById('quick-cash-btns');
  const candidates = [total, 20000, 50000, 100000, 150000, 200000].filter(
    (v, i, arr) => v >= total && arr.indexOf(v) === i
  );
  wrap.innerHTML = candidates
    .slice(0, 4)
    .map(
      (amt) =>
        `<button type="button" class="btn btn-sm btn-outline" data-cash="${amt}">${amt === total ? 'Uang Pas' : rupiah(amt)}</button>`
    )
    .join('');

  wrap.querySelectorAll('button[data-cash]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setCashInputValue(Number(btn.dataset.cash));
      updateCashChange(total);
    });
  });
}

function updateCashChange(total) {
  const received = parseMoneyInput(document.getElementById('cash-received').value);
  const change = Math.max(0, received - total);
  document.getElementById('cash-change').textContent = rupiah(change);
}

async function applyKasirVoucher() {
  const ord = activeOrders.find((o) => Number(o.id) === Number(selectedOrderId));
  if (!ord) return;

  const code = document.getElementById('det-voucher-code').value.trim().toUpperCase();
  const msgEl = document.getElementById('det-voucher-msg');

  if (!code) {
    draftVoucher = { code: '', discount: 0 };
    msgEl.textContent = 'Voucher dihapus.';
    msgEl.style.color = 'var(--muted)';
    renderOrderDetail(ord, true);
    return;
  }

  const res = await api('voucher_check', { code, subtotal: Number(ord.subtotal) }, 'POST');
  if (!res.ok || !res.data) {
    msgEl.textContent = res.msg || 'Voucher tidak valid.';
    msgEl.style.color = 'var(--err)';
    return;
  }

  draftVoucher = res.data;
  msgEl.textContent = res.msg;
  msgEl.style.color = 'var(--ok)';
  renderOrderDetail(ord, true);
}

async function confirmPayment() {
  const ord = activeOrders.find((o) => Number(o.id) === Number(selectedOrderId));
  if (!ord) return;

  const totals = getEffectiveTotals(ord);
  let cashReceived = totals.total;

  if (selectedPayMethod === 'cash') {
    cashReceived = parseMoneyInput(document.getElementById('cash-received').value);
    if (cashReceived < totals.total) {
      toast('Uang tunai diterima kurang dari total akhir.');
      return;
    }
  }

  const btn = document.getElementById('btn-confirm-pay');
  btn.disabled = true;
  btn.textContent = 'Memproses...';

  const payload = {
    order_id: Number(ord.id),
    payment_method: selectedPayMethod,
    cash_received: cashReceived,
    voucher_code: draftVoucher ? draftVoucher.code : ord.voucher_code || '',
  };

  const res = await api('kasir_pay', payload, 'POST');
  btn.disabled = false;
  btn.textContent = 'Konfirmasi Lunas & Cetak Struk';

  if (!res.ok || !res.data) {
    toast(res.msg || 'Gagal memproses pembayaran.');
    await fetchKasirOrders();
    return;
  }

  document.getElementById('detail-modal').classList.remove('open');
  selectedOrderId = null;
  toast('Pembayaran berhasil!');
  showReceiptModal(res.data);
  await fetchKasirOrders();
}

function showReceiptModal(receiptData) {
  const { order, items, cash_received, change_amount } = receiptData;
  const loc =
    order.order_type === 'take_away' || Number(order.table_no) <= 0
      ? 'Take-away'
      : `Meja ${order.table_no}`;

  const methodMap = { cash: 'TUNAI', qris: 'QRIS', debit: 'TRANSFER/DEBIT' };
  const activeItems = (items || []).filter((it) => it.status !== 'cancelled');

  const itemsHtml = activeItems
    .map((it) => {
      const optStr = formatOptionsInline(it.options_json);
      return `
        <div style="margin-bottom:5px;">
          <div>${escapeHtml(it.menu_name)}</div>
          ${optStr ? `<div style="font-size:10px;">  (${escapeHtml(optStr)})</div>` : ''}
          <div style="display:flex;justify-content:space-between;">
            <span>${it.qty} x ${rupiah(it.unit_price)}</span>
            <span>${rupiah(it.subtotal)}</span>
          </div>
        </div>
      `;
    })
    .join('');

  document.getElementById('receipt-58-content').innerHTML = `
    <div style="text-align:center;font-weight:700;">
      SMART F&amp;B KALA RASA<br/>
      Kedai Kopi &amp; Bistro
    </div>
    <div style="border-top:1px dashed #000;margin:6px 0;"></div>
    <div>Kode   : ${escapeHtml(order.code)}</div>
    <div>Tgl    : ${escapeHtml(order.created_at)}</div>
    <div>Layanan: ${escapeHtml(loc)}</div>
    <div>Nama   : ${escapeHtml(order.customer_name)}</div>
    <div style="border-top:1px dashed #000;margin:6px 0;"></div>
    ${itemsHtml}
    <div style="border-top:1px dashed #000;margin:6px 0;"></div>
    <div style="display:flex;justify-content:space-between;">
      <span>Subtotal</span><span>${rupiah(order.subtotal)}</span>
    </div>
    ${
      Number(order.discount) > 0
        ? `<div style="display:flex;justify-content:space-between;"><span>Diskon</span><span>-${rupiah(order.discount)}</span></div>`
        : ''
    }
    <div style="display:flex;justify-content:space-between;font-weight:700;margin-top:3px;">
      <span>TOTAL</span><span>${rupiah(order.total)}</span>
    </div>
    <div style="display:flex;justify-content:space-between;margin-top:3px;">
      <span>Bayar (${methodMap[order.payment_method] || order.payment_method})</span>
      <span>${rupiah(cash_received)}</span>
    </div>
    <div style="display:flex;justify-content:space-between;">
      <span>Kembali</span><span>${rupiah(change_amount)}</span>
    </div>
    <div style="border-top:1px dashed #000;margin:6px 0;"></div>
    <div style="text-align:center;">
      Terima kasih!<br/>Selamat menikmati
    </div>
  `;

  document.getElementById('receipt-modal').classList.add('open');
}

function openVoidModal(target) {
  voidTarget = target;
  document.getElementById('void-title').textContent =
    target.mode === 'order' ? 'Void Seluruh Order' : 'Void Item Pesanan';
  document.getElementById('void-target-desc').textContent = `Target: ${target.label}`;
  document.getElementById('void-reason-select').value = '';
  document.getElementById('void-reason-text').value = '';
  document.getElementById('void-modal').classList.add('open');
}

async function submitVoid() {
  if (!voidTarget) return;
  const reasonSel = document.getElementById('void-reason-select').value.trim();
  const reasonTxt = document.getElementById('void-reason-text').value.trim();

  if (!reasonSel || !reasonTxt) {
    toast('Wajib memilih alasan dan mengisi keterangan pembatalan.');
    return;
  }

  const fullReason = `${reasonSel}: ${reasonTxt}`;
  const btn = document.getElementById('btn-submit-void');
  btn.disabled = true;

  const res = await api(
    'kasir_cancel',
    {
      mode: voidTarget.mode,
      order_id: voidTarget.orderId,
      item_id: voidTarget.itemId || 0,
      reason: fullReason,
    },
    'POST'
  );

  btn.disabled = false;

  if (!res.ok) {
    toast(res.msg || 'Gagal memproses void.');
    return;
  }

  document.getElementById('void-modal').classList.remove('open');
  if (voidTarget.mode === 'order') {
    document.getElementById('detail-modal').classList.remove('open');
    selectedOrderId = null;
  }
  toast(res.msg || 'Void berhasil dicatat.');
  await fetchKasirOrders();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', () => {
  verifyAndStart();

  document.querySelectorAll('.area-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.area-filter').forEach((b) => {
        b.classList.remove('btn-primary');
        b.classList.add('btn-outline');
      });
      btn.classList.remove('btn-outline');
      btn.classList.add('btn-primary');
      areaFilter = btn.dataset.area;
      renderTables();
    });
  });

  document.getElementById('detail-close').addEventListener('click', () => {
    document.getElementById('detail-modal').classList.remove('open');
    selectedOrderId = null;
  });

  document.querySelectorAll('.pay-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pay-opt').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedPayMethod = btn.dataset.method;
      document.getElementById('cash-panel').style.display =
        selectedPayMethod === 'cash' ? 'block' : 'none';
    });
  });

  const cashInp = document.getElementById('cash-received');
  cashInp.addEventListener('input', () => {
    const rawNum = parseMoneyInput(cashInp.value);
    cashInp.value = rawNum > 0 ? formatMoneyInput(rawNum) : '';
    const ord = activeOrders.find((o) => Number(o.id) === Number(selectedOrderId));
    if (ord) updateCashChange(getEffectiveTotals(ord).total);
  });

  document.getElementById('btn-apply-voucher').addEventListener('click', applyKasirVoucher);
  document.getElementById('btn-confirm-pay').addEventListener('click', confirmPayment);

  document.getElementById('btn-void-order').addEventListener('click', () => {
    const ord = activeOrders.find((o) => Number(o.id) === Number(selectedOrderId));
    if (ord) {
      openVoidModal({
        mode: 'order',
        orderId: Number(ord.id),
        label: `Seluruh Order ${ord.code} (${ord.customer_name})`,
      });
    }
  });

  document.getElementById('void-close').addEventListener('click', () => {
    document.getElementById('void-modal').classList.remove('open');
  });
  document.getElementById('btn-submit-void').addEventListener('click', submitVoid);

  document.getElementById('receipt-close').addEventListener('click', () => {
    document.getElementById('receipt-modal').classList.remove('open');
  });
});