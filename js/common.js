// FILE: js/common.js

const TABLE_AREAS = [
  { name: 'Indoor', min: 1, max: 12 },
  { name: 'Outdoor', min: 13, max: 20 },
];

function getTableArea(tableNo) {
  const n = Number(tableNo);
  if (!n || n <= 0) return 'Take-away';
  const area = TABLE_AREAS.find((a) => n >= a.min && n <= a.max);
  return area ? `Meja ${n} (${area.name})` : `Meja ${n}`;
}

function rupiah(n) {
  const val = Math.round(Number(n) || 0);
  return 'Rp ' + val.toLocaleString('id-ID');
}

function toast(msg, duration = 2600) {
  let el = document.getElementById('app-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'app-toast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), duration);
}

async function api(action, params = {}, method = 'GET') {
  const upper = method.toUpperCase();
  let url = `api.php?action=${encodeURIComponent(action)}`;
  const opts = {
    method: upper,
    credentials: 'same-origin',
    headers: {},
  };

  if (upper === 'GET') {
    const qs = new URLSearchParams(params).toString();
    if (qs) url += '&' + qs;
  } else {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(params);
  }

  try {
    const res = await fetch(url, opts);
    const json = await res.json();
    return json;
  } catch (err) {
    return { ok: false, msg: 'Gagal terhubung ke server.', data: null };
  }
}

function poll(fn, ms = 5000) {
  fn();
  return setInterval(fn, ms);
}

async function requireAuth(allowedRoles = []) {
  const res = await api('auth_me');
  if (!res || !res.ok || !res.data) {
    if (res && res.msg && res.msg.includes('Gagal terhubung')) {
      toast(res.msg);
      return null;
    }
    const file = window.location.pathname.split('/').pop() || 'index.html';
    const next = encodeURIComponent(file + window.location.search);
    window.location.href = `login.html?next=${next}`;
    return null;
  }
  if (allowedRoles.length && !allowedRoles.includes(res.data.role)) {
    window.location.href = 'login.html';
    return null;
  }
  return res.data;
}

async function logoutStaff() {
  await api('auth_logout', {}, 'POST');
  window.location.href = 'login.html';
}