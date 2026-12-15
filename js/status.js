// FILE: js/status.js

let orderCode = '';
let pollTimer = null;
let readyNotified = false;
let currentOrder = null;

function formatMejaLabel(order) {
  if (order.order_type === 'take_away' || Number(order.table_no) <= 0) {
    return 'Take-away';
  }
  const n = Number(order.table_no);
  if (n >= 1 && n <= 12) return `Meja ${n} - Indoor`;
  if (n >= 13 && n <= 20) return `Meja ${n} - Outdoor`;
  return `Meja ${n}`;
}

function playReadyChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.36);
    });
  } catch (e) {
    // Abaikan jika browser memblokir autoplay audio
  }
}

function triggerReadyAlert() {
  if (readyNotified) return;
  readyNotified = true;
  playReadyChime();
  if (navigator.vibrate) {
    navigator.vibrate([200, 100, 250]);
  }
}

function mapItemStatus(status) {
  switch (status) {
    case 'queued':
      return { label: 'Menunggu', cls: 'badge-warn' };
    case 'preparing':
      return { label: 'Diproses', cls: 'badge-info' };
    case 'ready':
    case 'served':
      return { label: 'Siap', cls: 'badge-ok' };
    case 'cancelled':
      return { label: 'Batal', cls: 'badge-err' };
    default:
      return { label: status, cls: 'badge-warn' };
  }
}

function computeCombinedStatus(order, items) {
  if (order.status === 'cancelled') {
    return { label: 'Dibatalkan', cls: 'badge-err', allReady: false };
  }

  const activeItems = items.filter((it) => it.status !== 'cancelled');
  if (!activeItems.length) {
    return { label: 'Dibatalkan', cls: 'badge-err', allReady: false };
  }

  const readyCount = activeItems.filter((it) => it.status === 'ready' || it.status === 'served').length;
  const prepCount = activeItems.filter((it) => it.status === 'preparing').length;

  if (readyCount === activeItems.length) {
    return { label: 'Semua siap', cls: 'badge-ok', allReady: true };
  }
  if (readyCount > 0) {
    return { label: 'Sebagian siap', cls: 'badge-info', allReady: false };
  }
  if (prepCount > 0) {
    return { label: 'Sedang dibuat', cls: 'badge-info', allReady: false };
  }
  return { label: 'Diantre', cls: 'badge-warn', allReady: false };
}

function formatOptionsText(optionsJson) {
  if (!optionsJson) return '';
  let obj = optionsJson;
  if (typeof optionsJson === 'string') {
    try {
      obj = JSON.parse(optionsJson);
    } catch (e) {
      return '';
    }
  }
  const parts = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (Array.isArray(v)) {
      if (v.length) parts.push(`${k}: ${v.join(', ')}`);
    } else if (v !== null && v !== '') {
      parts.push(`${k}: ${v}`);
    }
  }
  return parts.join(' • ');
}

function renderOrder(data) {
  const { order, items } = data;
  currentOrder = data;

  document.getElementById('status-app').style.display = 'block';
  document.getElementById('ord-code').textContent = order.code;
  document.getElementById('ord-location').textContent = formatMejaLabel(order);
  document.getElementById('ord-customer').textContent = order.customer_name;

  const isPaid = order.payment_status === 'paid';
  document.getElementById('ord-payment').innerHTML = isPaid
    ? `<span class="badge badge-ok">Lunas (${(order.payment_method || '').toUpperCase()})</span>`
    : '<span class="badge badge-warn">Belum Bayar</span>';

  const combined = computeCombinedStatus(order, items);
  const combBadge = document.getElementById('combined-status-badge');
  combBadge.textContent = combined.label;
  combBadge.className = `badge ${combined.cls}`;

  // Banner Semua Siap
  const banner = document.getElementById('ready-banner');
  if (combined.allReady && order.status !== 'cancelled') {
    banner.style.display = 'block';
    document.getElementById('ready-subtext').textContent =
      order.order_type === 'take_away'
        ? 'Silakan ambil di konter'
        : 'Sedang diantar ke meja Anda';
    triggerReadyAlert();
  } else {
    banner.style.display = 'none';
  }

  // Render daftar item
  const listEl = document.getElementById('items-list');
  listEl.innerHTML = items
    .map((it) => {
      const isCancelled = order.status === 'cancelled' || it.status === 'cancelled';
      const st = isCancelled ? { label: 'Batal', cls: 'badge-err' } : mapItemStatus(it.status);
      const optStr = formatOptionsText(it.options_json);

      return `
        <div class="item-row">
          <div class="${isCancelled ? 'item-cancelled' : ''}">
            <div><strong>${it.qty}x ${escapeHtml(it.menu_name)}</strong></div>
            ${optStr ? `<div style="font-size:0.8rem;color:var(--muted);">${escapeHtml(optStr)}</div>` : ''}
            ${it.note ? `<div style="font-size:0.8rem;color:var(--warn);">Catatan: ${escapeHtml(it.note)}</div>` : ''}
            <div style="font-size:0.84rem;color:var(--muted);margin-top:2px;">${rupiah(it.subtotal)}</div>
          </div>
          <span class="badge ${st.cls}">${st.label}</span>
        </div>
      `;
    })
    .join('');

  // Ringkasan harga
  document.getElementById('ord-subtotal').textContent = rupiah(order.subtotal);
  const discRow = document.getElementById('ord-discount-row');
  if (Number(order.discount) > 0) {
    discRow.style.display = 'flex';
    document.getElementById('ord-discount').textContent = '- ' + rupiah(order.discount);
  } else {
    discRow.style.display = 'none';
  }
  document.getElementById('ord-total').textContent = rupiah(order.total);

  // Tombol struk jika lunas
  const receiptWrap = document.getElementById('receipt-action-wrap');
  if (isPaid) {
    receiptWrap.style.display = 'block';
    populateReceipt(order, items);
  } else {
    receiptWrap.style.display = 'none';
  }

  // Render slot Main Game & Rating
  renderSlots(data);

  // Hentikan polling saat order selesai (completed / cancelled)
  if (order.status === 'completed' || order.status === 'cancelled') {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }
}

function renderSlots(data) {
  const { order, rating } = data;

  // 1. Slot Main Game Memory Card (selama pesanan belum dibatalkan)
  const gameSlot = document.getElementById('slot-game');
  if (gameSlot) {
    if (order.status !== 'cancelled') {
      const gameUrl = `game.html?code=${encodeURIComponent(order.code)}&name=${encodeURIComponent(order.customer_name || '')}`;
      gameSlot.innerHTML = `
        <section class="card" style="margin-bottom:14px;background:#fdf8f4;border-color:var(--accent);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              <div class="card-title" style="margin-bottom:2px;">Bosan Menunggu?</div>
              <p style="font-size:0.84rem;color:var(--muted);">Mainkan Memory Card Kala Rasa dan raih skor tertinggi!</p>
            </div>
            <a href="${gameUrl}" class="btn btn-accent" style="white-space:nowrap;">Main Game</a>
          </div>
        </section>
      `;
    } else {
      gameSlot.innerHTML = '';
    }
  }

  // 2. Slot Rating & Ulasan (muncul setelah pembayaran lunas)
  const ratingSlot = document.getElementById('slot-rating');
  if (ratingSlot) {
    if (order.payment_status !== 'paid') {
      ratingSlot.innerHTML = '';
      return;
    }

    if (rating) {
      const starIcons = '★'.repeat(Number(rating.stars)) + '☆'.repeat(5 - Number(rating.stars));
      ratingSlot.innerHTML = `
        <section class="card" style="margin-bottom:14px;">
          <div class="card-title">Ulasan Anda</div>
          <div style="font-size:1.3rem;color:#d97706;letter-spacing:2px;">${starIcons}</div>
          <p style="font-size:0.88rem;color:var(--text);margin-top:4px;">
            ${rating.comment ? escapeHtml(rating.comment) : '<em>Terima kasih atas penilaian Anda!</em>'}
          </p>
        </section>
      `;
      return;
    }

    ratingSlot.innerHTML = `
      <section class="card" style="margin-bottom:14px;">
        <div class="card-title">Beri Rating &amp; Ulasan</div>
        <p class="card-desc">Bagaimana pengalaman pesanan Anda di Kala Rasa?</p>
        <div id="star-picker" style="display:flex;gap:8px;margin-bottom:10px;">
          ${[1, 2, 3, 4, 5]
            .map(
              (n) =>
                `<button type="button" class="btn btn-outline star-btn" data-star="${n}" style="flex:1;font-size:1.1rem;padding:8px 0;">${n} ★</button>`
            )
            .join('')}
        </div>
        <input type="text" id="rating-comment" class="input" maxlength="255" placeholder="Tulis komentar singkat (opsional)" style="margin-bottom:10px;" />
        <button type="button" id="btn-submit-rating" class="btn btn-primary btn-block">Kirim Ulasan</button>
      </section>
    `;

    let chosenStars = 5;
    const updateStarBtns = () => {
      ratingSlot.querySelectorAll('.star-btn').forEach((b) => {
        const active = Number(b.dataset.star) <= chosenStars;
        b.classList.toggle('btn-accent', active);
        b.classList.toggle('btn-outline', !active);
      });
    };
    updateStarBtns();

    ratingSlot.querySelectorAll('.star-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenStars = Number(btn.dataset.star);
        updateStarBtns();
      });
    });

    document.getElementById('btn-submit-rating').addEventListener('click', async () => {
      const comment = document.getElementById('rating-comment').value.trim();
      const submitBtn = document.getElementById('btn-submit-rating');
      submitBtn.disabled = true;

      const res = await api(
        'order_rating',
        { code: order.code, stars: chosenStars, comment },
        'POST'
      );

      if (!res.ok) {
        submitBtn.disabled = false;
        toast(res.msg || 'Gagal mengirim ulasan.');
        return;
      }

      toast(res.msg || 'Ulasan terkirim!');
      fetchStatus();
    });
  }
}

function populateReceipt(order, items) {
  document.getElementById('receipt-meta').innerHTML = `
    <div>Kode: <strong>${escapeHtml(order.code)}</strong></div>
    <div>Waktu: ${escapeHtml(order.created_at)}</div>
    <div>Layanan: ${escapeHtml(formatMejaLabel(order))}</div>
    <div>Pelanggan: ${escapeHtml(order.customer_name)}</div>
    <div>Metode Bayar: ${(order.payment_method || '-').toUpperCase()}</div>
  `;

  const activeItems = items.filter((it) => it.status !== 'cancelled');
  document.getElementById('receipt-items').innerHTML = activeItems
    .map((it) => {
      const optStr = formatOptionsText(it.options_json);
      return `
        <div style="margin-bottom:6px;">
          <div style="display:flex;justify-content:space-between;">
            <span>${it.qty}x ${escapeHtml(it.menu_name)}</span>
            <span>${rupiah(it.subtotal)}</span>
          </div>
          ${optStr ? `<div style="font-size:0.76rem;color:#555;">  ${escapeHtml(optStr)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  document.getElementById('receipt-totals').innerHTML = `
    <div style="display:flex;justify-content:space-between;">
      <span>Subtotal</span><span>${rupiah(order.subtotal)}</span>
    </div>
    ${Number(order.discount) > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Diskon (${escapeHtml(order.voucher_code || '')})</span><span>- ${rupiah(order.discount)}</span></div>` : ''}
    <div style="display:flex;justify-content:space-between;font-weight:700;margin-top:4px;">
      <span>TOTAL LUNAS</span><span>${rupiah(order.total)}</span>
    </div>
  `;
}

async function fetchStatus() {
  const res = await api('order_status', { code: orderCode });
  if (!res.ok || !res.data) {
    document.getElementById('error-box').style.display = 'block';
    document.getElementById('error-msg').textContent = res.msg || 'Pesanan tidak ditemukan.';
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    return;
  }
  renderOrder(res.data);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  orderCode = (params.get('code') || '').trim().toUpperCase();

  if (!orderCode) {
    document.getElementById('error-box').style.display = 'block';
    document.getElementById('error-msg').textContent = 'Parameter ?code= tidak ditemukan di URL.';
    return;
  }

  document.getElementById('btn-toggle-receipt').addEventListener('click', () => {
    const sec = document.getElementById('receipt-section');
    const isHidden = sec.style.display === 'none';
    sec.style.display = isHidden ? 'block' : 'none';
    document.getElementById('btn-toggle-receipt').textContent = isHidden ? 'Sembunyikan Struk' : 'Lihat Struk';
    if (isHidden) sec.scrollIntoView({ behavior: 'smooth' });
  });

  pollTimer = poll(fetchStatus, 5000);
});