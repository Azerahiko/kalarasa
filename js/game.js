// FILE: js/game.js

const CARD_DECK = [
  { key: 'kopi', icon: '☕', label: 'Kopi' },
  { key: 'croissant', icon: '🥐', label: 'Croissant' },
  { key: 'matcha', icon: '🍵', label: 'Matcha' },
  { key: 'burger', icon: '🍔', label: 'Burger' },
  { key: 'cake', icon: '🍰', label: 'Kue' },
  { key: 'fries', icon: '🍟', label: 'Kentang' },
  { key: 'tea', icon: '🧋', label: 'Boba Tea' },
  { key: 'nasi', icon: '🍛', label: 'Nasi Goreng' },
];

let orderCode = '';
let cards = [];
let flippedIndices = [];
let matchedCount = 0;
let moves = 0;
let seconds = 0;
let timerInterval = null;
let lockBoard = false;
let gameStarted = false;
let lastComputedScore = 0;

function initParams() {
  const params = new URLSearchParams(window.location.search);
  orderCode = (params.get('code') || '').trim().toUpperCase();
  const nameParam = (params.get('name') || '').trim();

  if (orderCode) {
    document.getElementById('game-order-badge').textContent = `Order: ${orderCode}`;
    const back = document.getElementById('back-link');
    back.href = `status.html?code=${encodeURIComponent(orderCode)}`;
    back.innerHTML = '&larr; Status Pesanan';
  }
  if (nameParam) {
    document.getElementById('player-name').value = nameParam;
  }
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatSec(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function startTimer() {
  if (timerInterval) return;
  timerInterval = setInterval(() => {
    seconds += 1;
    document.getElementById('stat-time').textContent = formatSec(seconds);
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function computeScore(totalMoves, totalSec) {
  const raw = 1000 - totalMoves * 15 - totalSec * 3;
  return Math.max(100, raw);
}

function startNewGame() {
  stopTimer();
  flippedIndices = [];
  matchedCount = 0;
  moves = 0;
  seconds = 0;
  lockBoard = false;
  gameStarted = false;

  document.getElementById('stat-moves').textContent = '0';
  document.getElementById('stat-time').textContent = '00:00';
  document.getElementById('stat-pairs').textContent = `0 / ${CARD_DECK.length}`;
  document.getElementById('win-modal').classList.remove('open');

  cards = shuffle([...CARD_DECK, ...CARD_DECK]).map((item, idx) => ({
    idx,
    key: item.key,
    icon: item.icon,
    label: item.label,
    flipped: false,
    matched: false,
  }));

  renderBoard();
}

function renderBoard() {
  const board = document.getElementById('memory-board');
  board.innerHTML = cards
    .map(
      (c) => `
      <div class="mem-card ${c.flipped ? 'flipped' : ''} ${c.matched ? 'matched' : ''}" data-idx="${c.idx}">
        <div class="card-back">KR</div>
        <div class="card-face">
          <div>${c.icon}</div>
          <small>${c.label}</small>
        </div>
      </div>
    `
    )
    .join('');

  board.querySelectorAll('.mem-card').forEach((el) => {
    el.addEventListener('click', () => onCardClick(Number(el.dataset.idx)));
  });
}

function onCardClick(idx) {
  if (lockBoard) return;
  const card = cards[idx];
  if (!card || card.flipped || card.matched) return;

  if (!gameStarted) {
    gameStarted = true;
    startTimer();
  }

  card.flipped = true;
  flippedIndices.push(idx);
  renderBoard();

  if (flippedIndices.length === 2) {
    moves += 1;
    document.getElementById('stat-moves').textContent = String(moves);
    checkMatch();
  }
}

function checkMatch() {
  const [i1, i2] = flippedIndices;
  const c1 = cards[i1];
  const c2 = cards[i2];

  if (c1.key === c2.key) {
    c1.matched = true;
    c2.matched = true;
    flippedIndices = [];
    matchedCount += 1;
    document.getElementById('stat-pairs').textContent = `${matchedCount} / ${CARD_DECK.length}`;
    renderBoard();

    if (matchedCount === CARD_DECK.length) {
      onGameComplete();
    }
  } else {
    lockBoard = true;
    setTimeout(() => {
      c1.flipped = false;
      c2.flipped = false;
      flippedIndices = [];
      lockBoard = false;
      renderBoard();
    }, 650);
  }
}

function onGameComplete() {
  stopTimer();
  lastComputedScore = computeScore(moves, seconds);
  document.getElementById('win-summary').textContent =
    `Selesai dalam ${moves} langkah & waktu ${formatSec(seconds)}`;
  document.getElementById('win-score-big').textContent = `${lastComputedScore} Poin`;

  const saveBtn = document.getElementById('btn-save-score');
  saveBtn.disabled = false;
  saveBtn.textContent = 'Simpan Skor';

  document.getElementById('win-modal').classList.add('open');
}

async function saveScore(e) {
  e.preventDefault();
  const playerName = document.getElementById('player-name').value.trim();
  if (!playerName) {
    toast('Masukkan nama pemain terlebih dahulu.');
    return;
  }

  const btn = document.getElementById('btn-save-score');
  btn.disabled = true;
  btn.textContent = 'Menyimpan...';

  const res = await api(
    'game_submit',
    {
      order_code: orderCode,
      player_name: playerName,
      moves,
      time_sec: seconds,
    },
    'POST'
  );

  if (!res.ok) {
    btn.disabled = false;
    btn.textContent = 'Simpan Skor';
    toast(res.msg || 'Gagal menyimpan skor.');
    return;
  }

  toast(res.msg || 'Skor tersimpan!');
  document.getElementById('win-modal').classList.remove('open');
  await loadLeaderboard();
}

async function loadLeaderboard() {
  const res = await api('game_leaderboard');
  const tbody = document.getElementById('leaderboard-body');

  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;color:var(--muted);">Belum ada skor tercatat. Jadilah yang pertama!</td></tr>';
    return;
  }

  tbody.innerHTML = res.data
    .map(
      (row, idx) => `
      <tr>
        <td><strong>#${idx + 1}</strong></td>
        <td>
          <strong>${escapeHtml(row.player_name)}</strong>
          ${row.order_code ? `<div style="font-size:0.72rem;color:var(--muted);font-family:monospace;">${escapeHtml(row.order_code)}</div>` : ''}
        </td>
        <td style="text-align:center;">${row.moves}</td>
        <td style="text-align:center;">${formatSec(Number(row.time_sec))}</td>
        <td style="text-align:right;font-weight:800;color:var(--primary);">${row.score}</td>
      </tr>
    `
    )
    .join('');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', () => {
  initParams();
  startNewGame();
  loadLeaderboard();

  document.getElementById('btn-restart').addEventListener('click', startNewGame);
  document.getElementById('btn-play-again').addEventListener('click', startNewGame);
  document.getElementById('form-save-score').addEventListener('submit', saveScore);
});