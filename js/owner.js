// FILE: js/owner.js

function toLocalDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function setPresetDates(preset) {
  const now = new Date();
  let start = new Date(now);
  const end = new Date(now);

  if (preset === '7days') {
    start.setDate(now.getDate() - 6);
  } else if (preset === 'month') {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
  }

  document.getElementById('date-from').value = toLocalDateStr(start);
  document.getElementById('date-to').value = toLocalDateStr(end);

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    const active = btn.dataset.preset === preset;
    btn.classList.toggle('btn-primary', active);
    btn.classList.toggle('btn-outline', !active);
  });
}

async function verifyAndInit() {
  const user = await requireAuth(['owner']);
  if (!user) return;

  const pinBtn = document.getElementById('btn-change-pin');
  if (pinBtn) {
    pinBtn.textContent = `Logout (${user.username})`;
    pinBtn.onclick = logoutStaff;
  }

  setPresetDates('today');
  const ok = await loadReport();
  if (!ok) return;

  document.getElementById('denied-view').style.display = 'none';
  document.getElementById('owner-view').style.display = 'block';
}

async function loadReport() {
  const from = document.getElementById('date-from').value;
  const to = document.getElementById('date-to').value;

  if (!from || !to || from > to) {
    toast('Rentang tanggal tidak valid.');
    return false;
  }

  const res = await api('owner_dashboard', { from, to });
  if (!res.ok || !res.data) {
    toast(res.msg || 'Gagal memuat laporan owner.');
    return false;
  }

  renderReport(res.data, from, to);
  return true;
}

function renderReport(data, from, to) {
  const periodText = from === to ? from : `${from} s/d ${to}`;
  document.getElementById('period-badge').textContent = periodText;
  document.getElementById('print-period').textContent = periodText;
  document.getElementById('print-timestamp').textContent = new Date().toLocaleString('id-ID');

  const s = data.summary || {};
  document.getElementById('kpi-revenue').textContent = rupiah(s.net_revenue);
  document.getElementById('kpi-discount-info').textContent = `Total diskon: ${rupiah(s.total_discount)}`;
  document.getElementById('kpi-orders').textContent = Number(s.order_count || 0).toLocaleString('id-ID');
  document.getElementById('kpi-avg').textContent = rupiah(s.avg_order);
  document.getElementById('kpi-void-val').textContent = rupiah(s.void_amount);
  document.getElementById('kpi-void-count').textContent = `${Number(s.void_count || 0)} kejadian void`;

  const daily = data.daily_revenue || [];
  const dailyBody = document.getElementById('daily-revenue-body');
  if (!daily.length) {
    dailyBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--muted);">Belum ada transaksi lunas pada periode ini.</td></tr>';
  } else {
    const maxRev = Math.max(...daily.map((d) => Number(d.revenue) || 0), 1);
    dailyBody.innerHTML = daily
      .map((d) => {
        const rev = Number(d.revenue) || 0;
        const pct = Math.round((rev / maxRev) * 100);
        return `
          <tr>
            <td><strong>${escapeHtml(d.day)}</strong></td>
            <td>${d.orders}</td>
            <td>
              <div class="bar-track">
                <div class="bar-fill" style="width:${pct}%;"></div>
              </div>
            </td>
            <td style="text-align:right;font-weight:700;">${rupiah(rev)}</td>
          </tr>
        `;
      })
      .join('');
  }

  const topMenus = data.top_menus || [];
  const topBody = document.getElementById('top-menus-body');
  if (!topMenus.length) {
    topBody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--muted);">Belum ada data penjualan.</td></tr>';
  } else {
    topBody.innerHTML = topMenus
      .map(
        (m, idx) => `
        <tr>
          <td><strong>#${idx + 1}</strong> ${escapeHtml(m.menu_name)}</td>
          <td style="text-align:center;">${m.total_qty}</td>
          <td style="text-align:right;font-weight:700;">${rupiah(m.total_sales)}</td>
        </tr>
      `
      )
      .join('');
  }

  const ch = data.channels || [];
  const totalChRev = ch.reduce((acc, c) => acc + (Number(c.revenue) || 0), 0);
  const chMap = {
    dine_in: { label: 'Dine-in (Makan di Tempat)', orders: 0, revenue: 0 },
    take_away: { label: 'Take-away (Bawa Pulang)', orders: 0, revenue: 0 },
  };
  ch.forEach((c) => {
    if (chMap[c.order_type]) {
      chMap[c.order_type].orders = Number(c.orders) || 0;
      chMap[c.order_type].revenue = Number(c.revenue) || 0;
    }
  });

  document.getElementById('channel-compare-box').innerHTML = Object.entries(chMap)
    .map(([key, info]) => {
      const pct = totalChRev > 0 ? ((info.revenue / totalChRev) * 100).toFixed(1) : '0.0';
      return `
        <div style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:3px;">
            <span><strong>${info.label}</strong> (${info.orders} order)</span>
            <span><strong>${rupiah(info.revenue)}</strong> (${pct}%)</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill ${key === 'take_away' ? 'accent' : ''}" style="width:${pct}%;"></div>
          </div>
        </div>
      `;
    })
    .join('');

  const payMethods = data.payment_methods || [];
  const pmBody = document.getElementById('payment-methods-body');
  const pmLabel = { cash: 'Tunai', qris: 'QRIS', debit: 'Transfer / Debit' };
  if (!payMethods.length) {
    pmBody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--muted);">Belum ada data pembayaran.</td></tr>';
  } else {
    pmBody.innerHTML = payMethods
      .map(
        (p) => `
        <tr>
          <td><strong>${pmLabel[p.payment_method] || escapeHtml(p.payment_method || '-')}</strong></td>
          <td style="text-align:center;">${p.orders}</td>
          <td style="text-align:right;font-weight:700;">${rupiah(p.revenue)}</td>
        </tr>
      `
      )
      .join('');
  }

  const lowStocks = data.low_stocks || [];
  document.getElementById('low-stock-badge').textContent = `${lowStocks.length} Menu`;
  const stockBody = document.getElementById('low-stock-body');
  if (!lowStocks.length) {
    stockBody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--ok);">Semua stok menu aman.</td></tr>';
  } else {
    stockBody.innerHTML = lowStocks
      .map(
        (st) => `
        <tr>
          <td>
            <strong>${escapeHtml(st.name)}</strong>
            <div style="font-size:0.75rem;color:var(--muted);">${escapeHtml(st.division.toUpperCase())}</div>
          </td>
          <td>
            <span class="badge ${Number(st.stock) <= 0 ? 'badge-err' : 'badge-warn'}">
              ${st.stock} / min ${st.stock_min}
            </span>
          </td>
          <td class="no-print">
            <div class="input-row" style="max-width:150px;">
              <input type="number" min="0" value="${st.stock}" id="stk-inp-${st.id}" class="input" style="padding:5px 8px;font-size:0.85rem;" />
              <button type="button" class="btn btn-sm btn-primary" data-stock-save="${st.id}">Simpan</button>
            </div>
          </td>
        </tr>
      `
      )
      .join('');

    stockBody.querySelectorAll('button[data-stock-save]').forEach((btn) => {
      btn.addEventListener('click', () => updateMenuStock(Number(btn.dataset.stockSave)));
    });
  }

  const ratingInfo = data.ratings || { avg_stars: 0, total_reviews: 0, recent: [] };
  const avgStar = Number(ratingInfo.avg_stars || 0).toFixed(1);
  document.getElementById('rating-avg-badge').textContent = `${avgStar} / 5 (${ratingInfo.total_reviews} ulasan)`;

  const revList = document.getElementById('reviews-list');
  if (!ratingInfo.recent || !ratingInfo.recent.length) {
    revList.innerHTML = '<p style="color:var(--muted);font-size:0.86rem;">Belum ada ulasan pelanggan.</p>';
  } else {
    revList.innerHTML = ratingInfo.recent
      .map((r) => {
        const starStr = '★'.repeat(Number(r.stars) || 0) + '☆'.repeat(Math.max(0, 5 - (Number(r.stars) || 0)));
        return `
          <div class="review-item">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span class="stars">${starStr}</span>
              <small style="color:var(--muted);">${escapeHtml(r.code)} &bull; ${escapeHtml(r.created_at)}</small>
            </div>
            <div style="font-size:0.86rem;margin-top:3px;">
              ${r.comment ? escapeHtml(r.comment) : '<em style="color:var(--muted);">Tanpa komentar</em>'}
            </div>
          </div>
        `;
      })
      .join('');
  }

  const voids = data.voids || [];
  const voidBody = document.getElementById('void-history-body');
  if (!voids.length) {
    voidBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);">Tidak ada data void pada periode ini.</td></tr>';
  } else {
    voidBody.innerHTML = voids
      .map(
        (v) => `
        <tr>
          <td style="white-space:nowrap;font-size:0.8rem;">${escapeHtml(v.created_at)}</td>
          <td style="font-family:monospace;">${escapeHtml(v.order_code)}</td>
          <td>${v.qty}x ${escapeHtml(v.item_name)}</td>
          <td style="text-align:right;color:var(--err);font-weight:700;">${rupiah(v.void_amount)}</td>
          <td>${escapeHtml(v.reason)}</td>
        </tr>
      `
      )
      .join('');
  }
}

async function updateMenuStock(menuId) {
  const inp = document.getElementById(`stk-inp-${menuId}`);
  if (!inp) return;
  const newStock = parseInt(inp.value, 10);
  if (isNaN(newStock) || newStock < 0) {
    toast('Stok harus angka >= 0.');
    return;
  }

  const res = await api(
    'owner_menu_save',
    { mode: 'stock_update', menu_id: menuId, stock: newStock },
    'POST'
  );

  if (!res.ok) {
    toast(res.msg || 'Gagal memperbarui stok.');
    return;
  }

  toast(res.msg || 'Stok berhasil diperbarui.');
  await loadReport();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', () => {
  verifyAndInit();

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPresetDates(btn.dataset.preset);
      loadReport();
    });
  });

  document.getElementById('btn-filter-custom').addEventListener('click', () => {
    document.querySelectorAll('.preset-btn').forEach((b) => {
      b.classList.remove('btn-primary');
      b.classList.add('btn-outline');
    });
    loadReport();
  });
});