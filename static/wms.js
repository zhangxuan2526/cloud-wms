/* ================= CloudWMS console (EverOn-style) ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = n => (Number(n) || 0).toLocaleString('en-US');

const S = {
  sid: localStorage.getItem('wms_sid') || '',
  user: null,
  tabs: [],
  cur: null,
  sel: {},      // tableId -> Set(keys)
  tp: {},       // tableId -> {page,size,sort,dir}
  q: {},        // page -> filter values
  cache: {},
  open: new Set(['outbound']),
};

/* ---------------- api ---------------- */
async function api(path, opt = {}) {
  const o = { method: opt.method || 'GET', headers: {} };
  if (S.sid) o.headers['X-Session'] = S.sid;
  if (opt.body) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opt.body); }
  const r = await fetch(path, o);
  let j = {};
  try { j = await r.json(); } catch (e) { j = {}; }
  if (r.status === 401) { logout(true); throw new Error('Session expired'); }
  if (!r.ok || j.ok === false) throw new Error(j.message || j.error || ('HTTP ' + r.status));
  return j;
}
function toast(msg, kind) {
  const d = document.createElement('div');
  d.className = 'toast ' + (kind || '');
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2800);
}

/* ---------------- auth ---------------- */
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const box = $('#loginErr'); box.classList.add('hidden');
  try {
    const j = await api('/api/login', { method: 'POST', body: { username: $('#username').value.trim(), password: $('#password').value } });
    S.sid = j.sid; localStorage.setItem('wms_sid', j.sid);
    await boot();
  } catch (err) {
    box.textContent = err.message; box.classList.remove('hidden');
  }
});

function logout(silent) {
  localStorage.removeItem('wms_sid'); S.sid = ''; S.user = null;
  $('#app').classList.add('hidden'); $('#desk').classList.add('hidden'); $('#login').classList.remove('hidden');
  if (!silent) toast('Signed out');
}
const _lb=$('#logoutBtn'); if(_lb) _lb.addEventListener('click', logout);

async function boot() {
  if (!S.sid) return;
  try {
    const j = await api('/api/me');
    S.user = j.data || j.user || j;
  } catch (e) { return logout(true); }
  $('#login').classList.add('hidden');
  $('#uName').textContent = (S.user.username || 'SAAS').toUpperCase();
  const _ur=$('#uRole'); if(_ur) _ur.textContent = (S.user.role || 'user');
  $('#uAv').textContent = (S.user.name || S.user.username || 'S').slice(0, 1).toUpperCase();
  $('#desk').classList.remove('hidden');
  renderMenu();
}
document.querySelectorAll('.desk-tile,.desk-dual').forEach(el => el.addEventListener('click', () => {
  $('#desk').classList.add('hidden');
  $('#app').classList.remove('hidden');
  go(el.dataset.go);
}));

/* ---------------- menu ---------------- */
const MENU = [
  { key: 'master', label: 'Master Data', icon: '🗂', items: [{ k: 'item', t: 'Item' }, { k: 'location', t: 'Location' }] },
  { key: 'inbound', label: 'Inbound', icon: '📥', items: [{ k: 'asn', t: 'ASN' }] },
  { key: 'quality', label: 'Quality', icon: '🔎', items: [{ k: 'qc', t: 'QC Check' }, { k: 'defect', t: 'Defect Stock' }] },
  { key: 'outbound', label: 'Outbound', icon: '📤', items: [{ k: 'order', t: 'Order' }, { k: 'pool', t: 'Order Pool' }, { k: 'batch', t: 'Batch' }, { k: 'pick', t: 'Pick Confirm' }, { k: 'pack', t: 'Pack' }, { k: 'freight', t: 'Freight Load' }] },
  { key: 'inventory', label: 'Inventory', icon: '📦', items: [{ k: 'invq', t: 'Inventory Query' }, { k: 'invlog', t: 'Inventory Log' }, { k: 'stocktake', t: 'Stocktake' }] },
  { key: 'return', label: 'Return', icon: '↩', items: [{ k: 'ret', t: 'Return Record' }] },
  { key: 'system', label: 'System', icon: '⚙', items: [{ k: 'export', t: 'Export Task' }, { k: 'users', t: 'User' }, { k: 'audit', t: 'Audit Log' }] },
  { key: 'scan', label: 'Scan Station', icon: '📷', items: [{ k: 'scan', t: 'Scan Workstation' }] },
];
const TITLES = { home: 'Home', item: 'Item', qc: 'QC Check', defect: 'Defect Stock', stocktake: 'Stocktake', scan: 'Scan Workstation', location: 'Location', asn: 'ASN', order: 'Order', pool: 'Order Pool', batch: 'Batch', pick: 'Pick Confirm', pack: 'Pack', freight: 'Freight Load', invq: 'Inventory Query', invlog: 'Inventory Log', ret: 'Return Record', export: 'Export Task', users: 'User', audit: 'Audit Log' };

function renderMenu() {
  const q = ($('#menuSearch').value || '').toLowerCase();
  let h = `<div class="mgroup open"><div class="msub" style="display:block;margin:0 0 4px"><a href="#" data-go="home" class="${S.cur === 'home' ? 'active' : ''}"><span style="margin-right:8px">📊</span>Home</a></div></div>`;
  h += MENU.map(g => {
    const items = g.items.filter(i => !q || i.t.toLowerCase().includes(q));
    if (!items.length) return '';
    const open = S.open.has(g.key) || q;
    return `<div class="mgroup ${open ? 'open' : ''}" data-g="${g.key}">
      <div class="mhead"><span class="ic">${g.icon}</span>${g.label}<span class="arw">▶</span></div>
      <div class="msub">${items.map(i => `<a href="#" data-go="${i.k}" class="${S.cur === i.k ? 'active' : ''}">${i.t}</a>`).join('')}</div>
    </div>`;
  }).join('');
  $('#menu').innerHTML = h;
}
$('#menuSearch').addEventListener('input', renderMenu);
$('#collapseBtn').addEventListener('click', () => {
  $('#side').classList.toggle('collapsed');
  const c = $('#side').classList.contains('collapsed');
  $('#collapseBtn').querySelector('.lbl').textContent = c ? '' : 'Collapse';
  $('#menu').style.display = c ? 'none' : '';
  $('#side').querySelector('.side-search').style.display = c ? 'none' : '';
});

/* ---------------- tabs ---------------- */
function paintTabs() {
  $('#tabs').innerHTML = S.tabs.map(t => `<div class="tab ${t === S.cur ? 'active' : ''}" data-tab="${t}">
      ${TITLES[t]}<span class="x" data-close="${t}">✕</span></div>`).join('');
}
function go(k, keep) {
  if (k === 'scan') { window.open('/w', '_blank'); return; }
  if (!TITLES[k]) k = 'home';
  if (!keep) {
    if (!S.tabs.includes(k)) S.tabs.push(k);
    S.cur = k;
    const g = MENU.find(m => m.items.some(i => i.k === k));
    if (g) S.open.add(g.key);
  }
  paintTabs(); renderMenu(); openPage(k);
}

document.addEventListener('click', e => {
  const goEl = e.target.closest('[data-go]');
  if (goEl) {
    e.preventDefault();
    if ($('#app').classList.contains('hidden')) { $('#desk').classList.add('hidden'); $('#app').classList.remove('hidden'); }
    go(goEl.dataset.go); return;
  }
  const tab = e.target.closest('[data-tab]');
  if (tab && !e.target.dataset.close) { S.cur = tab.dataset.tab; paintTabs(); renderMenu(); openPage(S.cur); return; }
  const cl = e.target.closest('[data-close]');
  if (cl) {
    const k = cl.dataset.close;
    S.tabs = S.tabs.filter(x => x !== k);
    if (S.cur === k) { S.cur = S.tabs[S.tabs.length - 1] || 'home'; if (!S.tabs.includes(S.cur)) S.tabs.push(S.cur); }
    paintTabs(); renderMenu(); openPage(S.cur); return;
  }
  const mh = e.target.closest('.mhead');
  if (mh) {
    const g = mh.parentElement.dataset.g;
    if (S.open.has(g)) S.open.delete(g); else S.open.add(g);
    renderMenu(); return;
  }
});

/* ---------------- layout helpers ---------------- */
function head(title, actions) {
  return `<div class="page-head"><h1>${title}</h1><div class="ha">${actions || ''}</div></div>`;
}
function filterBar(rows, page) {
  return `<div class="filters">${rows.join('')}
    <div class="f-actions">
      <button class="btn-ghost" data-act="reset" data-page="${page}">Reset</button>
      <button class="btn-green" data-act="search" data-page="${page}">Search</button>
      <button class="btn-dash" data-act="more" data-page="${page}">More Filters</button>
    </div>
    <div class="more-row hidden" style="width:100%;display:flex;gap:18px;padding-top:12px">
      <div class="f-item"><label>Created From</label><input type="date" data-f="from"></div>
      <div class="f-item"><label>Created To</label><input type="date" data-f="to"></div>
    </div></div>`;
}
function fText(label, name, ph, w) {
  return `<div class="f-item"><label>${label}<span class="sort">⇅</span></label>
    <input data-f="${name}" placeholder="${ph || ''}" style="min-width:${w || 150}px"></div>`;
}
function fSel(label, name, opts) {
  return `<div class="f-item"><label>${label}</label>
    <select data-f="${name}">${opts.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('')}</select></div>`;
}
function selBar(text, tools) {
  const n = (text.match(/\d+/) || [0])[0];
  return `<div class="selbar"><div style="display:flex;align-items:center;gap:10px">
      <span class="circle">${n}</span><span>${text}</span></div>
      <div class="tools">${tools || ''}</div></div>`;
}
function pager(id, total, pages) {
  const st = S.tp[id] || { page: 1, size: 10 };
  let nums = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - st.page) <= 2) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return `<div class="tfoot"><span>Total ${num(total)} Results</span>
    <div class="pg">
      <button data-act="pg" data-t="${id}" data-p="${st.page - 1}" ${st.page <= 1 ? 'disabled' : ''}>‹</button>
      ${nums.map(n => n === '…' ? '<button disabled>…</button>' : `<button data-act="pg" data-t="${id}" data-p="${n}" class="${n === st.page ? 'on' : ''}">${n}</button>`).join('')}
      <button data-act="pg" data-t="${id}" data-p="${st.page + 1}" ${st.page >= pages ? 'disabled' : ''}>›</button>
    </div>
    <select class="psize" data-act="psize" data-t="${id}">
      ${[10, 20, 50, 100].map(s => `<option value="${s}" ${s === st.size ? 'selected' : ''}>${s} / page</option>`).join('')}
    </select></div>`;
}

/* ---------------- generic table ---------------- */
function table(cfg) {
  const id = cfg.id;
  const st = S.tp[id] || (S.tp[id] = { page: 1, size: 10, sort: null, dir: 1 });
  let rows = cfg.rows.slice();
  if (!S.sel[id]) S.sel[id] = new Set();
  if (st.sort != null) {
    const col = cfg.cols[st.sort];
    rows.sort((a, b) => {
      let x = col.raw ? col.raw(a) : a[col.k], y = col.raw ? col.raw(b) : b[col.k];
      if (x == null) x = ''; if (y == null) y = '';
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * st.dir;
      return String(x).localeCompare(String(y)) * st.dir;
    });
  }
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / st.size));
  if (st.page > pages) st.page = pages;
  const view = rows.slice((st.page - 1) * st.size, st.page * st.size);
  S.viewCache = S.viewCache || {}; S.viewCache[id] = view;
  const key = cfg.key || 'id';
  S.keyOf = S.keyOf || {}; S.keyOf[id] = key;
  const selCount = S.sel[id].size;
  let h = '';
  if (cfg.select) {
    const tool = cfg.selTools ? cfg.selTools(selCount) : '';
    h += `<div class="selbar"><div style="display:flex;align-items:center;gap:10px">
        <span class="circle">${selCount}</span><span>${cfg.selLabel || 'selected'}</span></div>
        <div class="tools">${tool}</div></div>`;
  }
  h += `<div class="tablewrap"><table class="wt"><thead><tr>`;
  if (cfg.select) h += `<th style="width:38px"><input type="checkbox" class="check" data-act="chkall" data-t="${id}"></th>`;
  cfg.cols.forEach((c, i) => {
    h += `<th data-act="sort" data-t="${id}" data-i="${i}" style="${c.th || ''}">${c.t}${c.nosort ? '' : '<span class="s">⇅</span>'}</th>`;
  });
  if (cfg.actions) h += `<th style="text-align:right">Action</th>`;
  h += `</tr></thead><tbody>`;
  if (!view.length) {
    h += `<tr><td colspan="${cfg.cols.length + 2}"><div class="empty">No records found</div></td></tr>`;
  }
  view.forEach(r => {
    const k = String(r[key]);
    h += `<tr>`;
    if (cfg.select) h += `<td><input type="checkbox" class="check" data-act="chk" data-t="${id}" data-key="${esc(k)}" ${S.sel[id].has(k) ? 'checked' : ''}></td>`;
    cfg.cols.forEach(c => {
      const v = c.render ? c.render(r) : esc(r[c.k]);
      h += `<td class="${c.cls || ''}">${v}</td>`;
    });
    if (cfg.actions) h += `<td class="act">${cfg.actions(r)}</td>`;
    h += `</tr>`;
  });
  h += `</tbody></table></div>` + pager(id, total, pages);
  return h;
}

/* ---------------- drawer ---------------- */
function openDrawer(title, body, foot) {
  $('#drawer').innerHTML = `<h3>${title}<button class="xbtn" data-act="closeDrawer">✕</button></h3>
    <div class="body">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ''}`;
  $('#drawer').classList.remove('hidden'); $('#mask').classList.remove('hidden');
}
function closeDrawer() { $('#drawer').classList.add('hidden'); $('#mask').classList.add('hidden'); }
$('#mask').addEventListener('click', closeDrawer);

/* ---------------- kebab menu ---------------- */
function kebab(el, items) {
  document.querySelectorAll('.kmenu').forEach(x => x.remove());
  const m = document.createElement('div');
  m.className = 'kmenu';
  m.style.cssText = 'position:absolute;background:#fff;border:1px solid #e5e9f0;border-radius:8px;box-shadow:0 12px 30px rgba(15,23,42,.16);z-index:60;min-width:150px;padding:5px';
  m.innerHTML = items.map(i => `<div data-act="${i.act}" ${Object.entries(i.data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}
      style="padding:8px 10px;font-size:12.5px;border-radius:6px;cursor:pointer" onmouseover="this.style.background='#f1f5f9'" onmouseout="this.style.background=''">${i.label}</div>`).join('');
  document.body.appendChild(m);
  const r = el.getBoundingClientRect();
  m.style.left = Math.min(r.left - 110, window.innerWidth - 180) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  setTimeout(() => document.addEventListener('click', function h(ev) {
    if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', h); }
  }), 0);
}

/* ---------------- filter helpers ---------------- */
function readFilters() {
  const o = {};
  document.querySelectorAll('#page [data-f]').forEach(el => { o[el.dataset.f] = (el.value || '').trim(); });
  return o;
}
function filt(rows, q, spec) {
  let out = rows.filter(r => spec.every(([field, test]) => {
    const v = q[field];
    if (!v || v.startsWith('All') || v === '') return true;
    return test(r, v);
  }));
  if (q.from) out = out.filter(r => (r.created_at || '') >= q.from);
  if (q.to) out = out.filter(r => (r.created_at || '').slice(0, 10) <= q.to);
  return out;
}

/* ================= data ================= */
async function load(k, force) {
  if (S.cache[k] && !force) return S.cache[k];
  let v;
  switch (k) {
    case 'home': v = await api('/api/wms/home'); break;
    case 'item': v = await api('/api/wms/items'); break;
    case 'location': v = await api('/api/wms/locations'); break;
    case 'asn': { const a = await api('/api/wms/asns'); const c = await api('/api/customers'); v = { rows: a.data, cust: c.data }; break; }
    case 'order': { const a = await api('/api/wms/orders'); const c = await api('/api/customers'); v = { rows: a.data, cust: c.data }; break; }
    case 'pool': v = await api('/api/wms/pool'); break;
    case 'batch': v = await api('/api/wms/batches'); break;
    case 'freight': v = await api('/api/wms/loads'); break;
    case 'invq': v = await api('/api/wms/inventory'); break;
    case 'invlog': v = await api('/api/wms/logs'); break;
    case 'ret': { const a = await api('/api/wms/returns'); const c = await api('/api/customers'); v = { rows: a.data, cust: c.data }; break; }
    case 'export': v = await api('/api/wms/exports'); break;
    case 'users': v = await api('/api/users'); break;
    case 'audit': v = await api('/api/audits?limit=300'); break;
  }
  S.cache[k] = v;
  return v;
}
const statusPill = s => {
  const map = { created: 'amber', allocated: 'blue', batched: 'violet', picked: 'blue', packed: 'green', loaded: 'grey',
    pending: 'amber', departed: 'green', open: 'amber', partial: 'blue', closed: 'green', received: 'blue', reviewed: 'green',
    arrived: 'violet', active: 'green', Done: 'green', Empty: 'grey', Receiving: 'blue', 'In Progress': 'blue',
    Restock: 'green', Scrap: 'red', Normal: 'grey', Hot: 'red', Bulk: 'blue', Single: 'grey' };
  return `<span class="pill ${map[s] || 'grey'}">${esc(s || '-')}</span>`;
};
const custName = c => c && c.name ? c.name : '-';
const fmtDate = t => (t || '').replace('T', ' ').slice(0, 16);

/* ================= pages ================= */
const PAGES = {
  /* ---------------- Home ---------------- */
  async home() {
    const d = await load('home');
    const k = d.data;
    const card = (label, val, meta) => `<div class="kpi"><div class="k">${label}</div><div class="v">${num(val)}</div>
        <div class="meta">${meta || ''}</div></div>`;
    let h = head('📊 Home', '');
    h += `<div class="home">
      <div class="hrow"><h2>Priority Orders</h2><span class="cnt">${num(k.in_flight)} orders in flight</span></div>
      <div class="kpi-grid">
        ${card('Awaiting batch', k.awaiting_batch, '<span>Overdue <b>0</b></span><span>Today <b>0</b></span><span>Tomorrow <b>0</b></span>')}
        ${card('Picking', k.picking, '<span>Batches in progress</span>')}
        ${card('Awaiting pack', k.awaiting_pack, '<span>Picked, not packed</span>')}
        ${card('Awaiting load', k.awaiting_load, '<span>Packed, not loaded</span>')}
        ${card('Awaiting pickup', k.awaiting_pickup, '<span>Loads booked</span>')}
        ${card('Today inbound', k.today_in, '<span>Units received</span>')}
        ${card('Today outbound', k.today_out, '<span>Units shipped</span>')}
        ${card('Loads in queue', (d.loads || []).length, '<span>Open freight loads</span>')}
      </div>
      <div class="hrow" style="margin-top:26px"><h2>Freight Loads</h2></div>
      <div style="display:flex;align-items:center;justify-content:space-between">
        <div class="seg" id="homeSeg"><button class="on" data-act="hseg" data-v="load">Freight Load</button><button data-act="hseg" data-v="order">Order Operation</button></div>
        <div class="hsearch"><input id="homeQ" placeholder="Load / Order / Customer"><button class="refresh" data-act="hrefresh">⟳</button></div>
      </div>`;
    const q = (S.q.home && S.q.home.q || '').toLowerCase();
    const mode = (S.q.home && S.q.home.mode) || 'load';
    if (mode === 'load') {
      const rows = (d.loads || []).filter(r => !q || [r.no, r.customer, r.carrier].join(' ').toLowerCase().includes(q));
      h += `<div class="group"><div class="gh">▾ Pending <span class="cnt-pill">${rows.length}</span> Loads</div><div class="gbody">
        ${rows.length ? rows.map(r => `<div class="lrow"><span class="link" data-act="loadDetail" data-id="${r.id}">${esc(r.no)}</span>
          <span><span class="truck">🚚</span> ${esc(r.carrier || '-')} · ${num(r.orders)} orders · ${num(r.qty)} pcs</span>
          <span class="cust">${esc(r.customer || '-')}</span><span class="age">${statusPill(r.status)}</span></div>`).join('')
        : '<div class="empty">No freight loads — create one from Freight Load page</div>'}
      </div></div>`;
    } else {
      const rows = (d.orders || []).filter(r => !q || [r.no, r.customer, r.carrier].join(' ').toLowerCase().includes(q));
      h += `<div class="group"><div class="gh">▾ In-flight <span class="cnt-pill">${rows.length}</span> Orders</div><div class="gbody">
        ${rows.length ? rows.map(r => `<div class="lrow"><span class="link" data-act="orderDetail" data-id="${r.no}">${esc(r.no)}</span>
          <span>${esc(r.customer || '-')} · ${num(r.lines)} lines · ${num(r.qty)} pcs</span>
          <span class="cust">${esc(r.carrier || '-')}</span><span class="age">${statusPill(r.status)}</span></div>`).join('')
        : '<div class="empty">No open orders</div>'}
      </div></div>`;
    }
    h += `</div>`;
    return h;
  },

  /* ---------------- Item ---------------- */
  async item() {
    const d = await load('item');
    const q = S.q.item || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.barcode || '').includes(v) || (r.name || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
    ]);
    let h = head('Item', `<button class="btn-o" data-act="export" data-kind="inventory">⬇ Export</button>`);
    h += filterBar([
      fText('SKU / Barcode', 'sku', 'Fuzzy search', 180),
      fSel('Customer', 'customer', ['- All -', ...Array.from(new Set(d.data.map(r => r.customer).filter(Boolean)))]),
    ], 'item');
    h += table({
      id: 'item', rows, key: 'sku', select: true, selLabel: 'items selected',
      selTools: n => `<button class="btn-ghost" data-act="export" data-kind="inventory">⬇ Export selected (${n})</button>`,
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Item', k: 'name', render: r => `${esc(r.name || '-')}<div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div>` },
        { t: 'Barcode', k: 'barcode', render: r => r.barcode ? esc(r.barcode) : '<span style="color:#94a3b8">-</span>' },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Location', k: 'locations', render: r => `<span class="sub" style="color:#334155;font-size:11.5px">${esc((r.locations || '-').replace(/:([0-9]+)/g, ' ($1)'))}</span>` },
        { t: 'On Hand', k: 'on_hand', cls: 'num', render: r => num(r.on_hand) },
        { t: 'Allocated', k: 'allocated', cls: 'num', render: r => num(r.allocated) },
        { t: 'Available', k: 'available', cls: 'num', render: r => `<b>${num(r.available)}</b>` },
        { t: 'Safety', k: 'safety_stock', cls: 'num', render: r => num(r.safety_stock) },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="item">⋮</button><span class="chev" data-act="itemDetail" data-sku="${esc(r.sku)}">›</span>`,
    });
    return h;
  },

  /* ---------------- Location ---------------- */
  async location() {
    const d = await load('location');
    const q = S.q.location || {};
    const rows = filt(d.data, q, [['code', (r, v) => (r.code || '').toLowerCase().includes(v.toLowerCase())]]);
    let h = head('Location', `<button class="btn-o" data-act="export" data-kind="inventory">⬇ Export</button>`);
    h += filterBar([fText('Location', 'code', 'Fuzzy search', 200)], 'location');
    h += table({
      id: 'location', rows, key: 'code', select: true, selLabel: 'locations selected',
      cols: [
        { t: 'Location', k: 'code', render: r => `<span class="link">${esc(r.code)}</span>` },
        { t: 'Description', k: 'descr', render: r => esc(r.descr || '-') },
        { t: 'SKU Count', k: 'skus', cls: 'num', render: r => num(r.skus) },
        { t: 'On Hand', k: 'qty', cls: 'num', render: r => num(r.qty) },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="location">⋮</button><span class="chev">›</span>`,
    });
    return h;
  },

  /* ---------------- ASN ---------------- */
  async asn() {
    const d = await load('asn');
    const q = S.q.asn || {};
    const rows = filt(d.rows, q, [
      ['number', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.supplier || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => (r.status || '') === v],
    ]);
    let h = head('ASN', `<button class="btn-o" data-act="export" data-kind="asn">⬇ Export</button>
      <button class="btn-solid" data-act="newAsn">＋ Create ASN</button>`);
    h += filterBar([
      fText('Number', 'number', 'Fuzzy search', 170),
      fSel('Customer', 'customer', ['- All -', ...d.cust.map(c => c.name)]),
      fSel('Status', 'status', ['- All -', 'open', 'partial', 'closed']),
    ], 'asn');
    h += table({
      id: 'asn', rows, select: true, selLabel: 'ASNs selected',
      selTools: n => `<button class="btn-ghost">🖨 Print ASN Label (${n})</button>`,
      cols: [
        { t: 'WMS Number', k: 'no', render: r => `<span class="link" data-act="asnDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Supplier', k: 'supplier', render: r => esc(r.supplier || '-') },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Lines · Qty', k: 'lines', render: r => `${num(r.lines)} · ${num(r.expected)}` },
        { t: 'Received', k: 'received', cls: 'num', render: r => num(r.received) },
        { t: 'ETA Date', k: 'eta', render: r => esc(r.eta || '-') },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="asn" data-id="${r.id}">⋮</button><span class="chev" data-act="asnDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Order ---------------- */
  async order() {
    const d = await load('order');
    const q = S.q.order || {};
    const rows = filt(d.rows, q, [
      ['number', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.customer_ref || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => (r.status || '') === v],
      ['carrier', (r, v) => (r.carrier || '') === v],
    ]);
    let h = head('Order', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>
      <button class="btn-solid" data-act="newOrder">＋ Create Order</button>`);
    h += filterBar([
      fText('Number', 'number', 'Fuzzy search', 160),
      fSel('Customer', 'customer', ['- All -', ...d.cust.map(c => c.name)]),
      fSel('Status', 'status', ['- All -', 'created', 'allocated', 'batched', 'picked', 'packed', 'loaded', 'cancelled']),
      fSel('Carrier', 'carrier', ['- All -', ...Array.from(new Set(d.rows.map(r => r.carrier).filter(Boolean)))]),
    ], 'order');
    h += table({
      id: 'order', rows, select: true, selLabel: 'orders selected',
      selTools: n => `<button class="btn-ghost" data-act="mkBatch" data-n="${n}">⚙ Batch selected (${n})</button>`,
      cols: [
        { t: 'Order #', k: 'no', render: r => `<span class="link" data-act="orderDetail" data-no="${esc(r.no)}">${esc(r.no)}</span>
            <div class="sub">WMS: ${esc(r.customer_ref || r.no)}</div>` },
        { t: 'Batch Number', k: 'batch_no', render: r => r.batch_no ? `<span class="link" data-act="batchDetail" data-no="${esc(r.batch_no)}">${esc(r.batch_no)}</span>` : '-' },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'SKU · PCS', k: 'qty', render: r => `${num(r.lines)} · ${num(r.qty)}` },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
      ],
      actions: r => `<button class="kebab" data-act="kebabOrder" data-no="${esc(r.no)}" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="orderDetail" data-no="${esc(r.no)}">›</span>`,
    });
    return h;
  },
};

Object.assign(PAGES, {
  /* ---------------- Order Pool ---------------- */
  async pool() {
    const d = await load('pool');
    const q = S.q.pool || {};
    const rows = d.data;
    const carriers = Array.from(new Set(rows.map(r => r.carrier || 'Default')));
    const selCar = q.carrier || '__all__';
    const shown = selCar === '__all__' ? rows : rows.filter(r => (r.carrier || 'Default') === selCar);
    const tree = [
      `<a href="#" data-act="poolSel" data-v="__all__" class="${selCar === '__all__' ? 'on' : ''}" style="display:block;padding:7px 10px;border-radius:6px;font-size:12.5px;${selCar === '__all__' ? 'background:#ecfdf5;color:#047857;font-weight:600' : ''}">All Orders <span style="float:right;color:#94a3b8">${rows.length}</span></a>`,
      ...carriers.map(c => {
        const n = rows.filter(r => (r.carrier || 'Default') === c).length;
        const on = selCar === c;
        return `<a href="#" data-act="poolSel" data-v="${esc(c)}" style="display:block;padding:7px 10px;border-radius:6px;font-size:12.5px;${on ? 'background:#ecfdf5;color:#047857;font-weight:600' : ''}">${esc(c)} <span style="float:right;color:#94a3b8">${n}</span></a>`;
      }),
    ].join('');
    let h = head('Order Pool', '');
    h += `<div style="display:flex;gap:0;background:#fff">
      <div style="width:250px;border-right:1px solid #e5e9f0;padding:14px">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:8px">
          <a href="#" data-act="poolAll" style="color:#059669">Select All</a>
          <a href="#" data-act="poolNone" style="color:#64748b">Unselect All</a></div>
        ${tree}
      </div>
      <div style="flex:1;min-width:0">`;
    h += table({
      id: 'pool', rows: shown, select: true, selLabel: 'orders selected', key: 'id',
      cols: [
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'WMS #', k: 'no', render: r => `<span class="link" data-act="orderDetail" data-no="${esc(r.no)}">${esc(r.no)}</span>` },
        { t: 'Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'SKU Count', k: 'skus', cls: 'num', render: r => num(r.skus) },
        { t: 'Quantity', k: 'qty', cls: 'num', render: r => num(r.qty) },
        { t: 'CBM', k: 'cbm', cls: 'num', render: r => (Number(r.cbm) || 0).toFixed(2) },
      ],
    });
    h += `</div></div>`;
    const selN = (S.sel.pool || new Set()).size;
    h += `<div style="background:#fff;border-top:1px solid #e5e9f0;padding:14px 22px;display:flex;align-items:flex-end;gap:22px;flex-wrap:wrap">
      <div class="f-item"><label>Allocation Rule</label><select data-b="rule"><option>FIFO</option><option>FEFO</option></select></div>
      <div class="f-item"><label>Batch Limit · Orders ≤</label><input data-b="limit" value="50" style="width:90px"></div>
      <div class="f-item"><label>Batch Limit · CBM ≤</label><input data-b="cbm" value="20.0" style="width:90px"></div>
      <div class="f-item"><label>Batching Mode</label><select data-b="mode"><option>Separate</option><option>Combine</option></select></div>
      <div class="f-item"><label>Priority</label><select data-b="priority"><option>Normal</option><option>Hot</option></select></div>
      <div style="margin-left:auto;display:flex;align-items:center;gap:14px">
        <span style="font-size:12px;color:#64748b">Simulation: <b style="color:#047857">${selN} orders selected</b></span>
        <button class="btn-green" data-act="runBatch" ${selN ? '' : 'disabled style="opacity:.5"'}>Run Batching</button>
      </div></div>`;
    return h;
  },

  /* ---------------- Batch ---------------- */
  async batch() {
    const d = await load('batch');
    const q = S.q.batch || {};
    const rows = filt(d.data, q, [
      ['no', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase())],
      ['status', (r, v) => (r.status || '') === v],
      ['type', (r, v) => (r.type || '') === v],
      ['carrier', (r, v) => (r.carrier || '') === v],
    ]);
    let h = head('Batch', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>`);
    h += filterBar([
      fText('Batch # / Pick Task #', 'no', 'Fuzzy search', 190),
      fSel('Batch Type', 'type', ['- All -', 'Single', 'Bulk', 'Freight']),
      fSel('Carrier', 'carrier', ['- All -', ...Array.from(new Set(d.data.map(r => r.carrier).filter(Boolean)))]),
      fSel('Status', 'status', ['- All -', 'pending', 'picked', 'packed']),
    ], 'batch');
    h += table({
      id: 'batch', rows, select: true, selLabel: 'batches selected', key: 'id',
      selTools: n => `<button class="btn-ghost">🖨 Print Pick Tickets (${n})</button>`,
      cols: [
        { t: 'Batch #', k: 'no', render: r => `<span class="link" data-act="batchDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Description', k: 'descr', render: r => `${esc(r.type || '-')} · ${num(r.orders)} orders<div class="sub">${esc(r.customer || '-')}</div>` },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Priority', k: 'priority', render: r => statusPill(r.priority || 'Normal') },
        { t: 'Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'Orders', k: 'orders', cls: 'num', render: r => num(r.orders) },
        { t: 'SKU · Qty', k: 'qty', render: r => `${num(r.skus)} · ${num(r.qty)}` },
        { t: 'Pick Progress %', k: 'pick', cls: 'num', render: r => r.status === 'picked' || r.status === 'packed' ? '100%' : '0%' },
        { t: 'Pack Progress %', k: 'pack', cls: 'num', render: r => r.status === 'packed' ? '100%' : '0%' },
        { t: 'Created At', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebabBatch" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="batchDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Pick Confirm ---------------- */
  async pick() {
    let h = head('Pick Confirm', '');
    const t = S.pickTask;
    if (!t) {
      h += `<div class="scanwrap"><div class="scan-card"><div class="ico">📦</div>
        <h3>Picking Confirm</h3><p>Scan Pick Task Number to start</p>
        <input id="pickInput" placeholder="e.g. B-000001" autofocus>
        <button class="go" data-act="loadPick">Load Picking Task</button></div></div>`;
      return h;
    }
    h += `<div style="padding:18px 22px">
      <div style="background:#fff;border:1px solid #e5e9f0;border-radius:12px;overflow:hidden">
        <div style="padding:14px 18px;border-bottom:1px solid #e5e9f0;display:flex;justify-content:space-between;align-items:center">
          <div><b style="font-size:15px">${esc(t.data.no)}</b> ${statusPill(t.data.status)}
            <div style="font-size:12px;color:#64748b;margin-top:4px">${esc(t.data.customer || '-')} · ${esc(t.data.carrier || '-')} · ${num(t.items.length)} lines</div></div>
          <div style="display:flex;gap:10px"><button class="btn-ghost" data-act="closeTask">Cancel</button>
            <button class="btn-green" data-act="confirmPick" data-id="${t.data.id}">Confirm Picking</button></div>
        </div>
        <table class="wt"><thead><tr><th>SKU</th><th>Item</th><th>Location</th><th class="num">Qty to pick</th><th>Orders</th></tr></thead><tbody>
        ${t.items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
          <td>${esc((i.orders || '').split(',')[0] || '-')}</td><td class="num"><b style="font-size:14px">${num(i.qty)}</b></td>
          <td class="sub">${esc(i.orders || '')}</td></tr>`).join('')}
        </tbody></table></div></div>`;
    return h;
  },

  /* ---------------- Pack ---------------- */
  async pack() {
    let h = head('Pack', '');
    const t = S.packTask;
    if (!t) {
      h += `<div class="scanwrap"><div class="scan-card"><div class="ico">📦</div>
        <h3>Pack Station</h3><p>Scan a batch to start packing</p>
        <input id="packInput" placeholder="e.g. B-000001" autofocus>
        <button class="go" data-act="loadPack">Load Batch</button></div></div>`;
      return h;
    }
    h += `<div style="padding:18px 22px">
      <div style="background:#fff;border:1px solid #e5e9f0;border-radius:12px;overflow:hidden">
        <div style="padding:14px 18px;border-bottom:1px solid #e5e9f0;display:flex;justify-content:space-between;align-items:center">
          <div><b style="font-size:15px">${esc(t.data.no)}</b> ${statusPill(t.data.status)}
            <div style="font-size:12px;color:#64748b;margin-top:4px">${esc(t.data.customer || '-')} · ${num(t.items.length)} lines</div></div>
          <div style="display:flex;gap:10px"><button class="btn-ghost" data-act="closeTask">Cancel</button>
            <button class="btn-green" data-act="confirmPack" data-id="${t.data.id}">Confirm Packing</button></div>
        </div>
        <table class="wt"><thead><tr><th>SKU</th><th>Item</th><th class="num">Picked</th><th class="num">Pack</th></tr></thead><tbody>
        ${t.items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
          <td class="num">${num(i.picked || i.qty)}</td><td class="num"><b>${num(i.qty)}</b></td></tr>`).join('')}
        </tbody></table></div></div>`;
    return h;
  },

  /* ---------------- Freight Load ---------------- */
  async freight() {
    const d = await load('freight');
    const q = S.q.freight || {};
    const rows = filt(d.data, q, [
      ['no', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.bol_no || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => (r.status || '') === v],
    ]);
    let h = head('Freight Load', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>
      <button class="btn-solid" data-act="newLoad">＋ Create Freight Load</button>`);
    h += filterBar([
      fText('Load # / BOL #', 'no', 'Fuzzy search', 180),
      fSel('Customer', 'customer', ['- All -', ...Array.from(new Set(d.data.map(r => r.customer).filter(Boolean)))]),
      fSel('Status', 'status', ['- All -', 'pending', 'departed']),
    ], 'freight');
    h += table({
      id: 'freight', rows, select: true, selLabel: 'loads selected', key: 'id',
      cols: [
        { t: 'Load #', k: 'no', render: r => `<span class="link" data-act="loadDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Orders', k: 'orders', cls: 'num', render: r => num(r.orders) },
        { t: 'Volume · PCS', k: 'qty', render: r => `${(Number(r.qty || 0) * 0.005).toFixed(2)} CBM · ${num(r.qty)}` },
        { t: 'BOL #', k: 'bol_no', render: r => esc(r.bol_no || '-') },
        { t: 'Trucking Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Scheduled Pickup', k: 'scheduled_pickup', render: r => esc(r.scheduled_pickup || '-') },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebabLoad" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="loadDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Inventory Query ---------------- */
  async invq() {
    const d = await load('invq');
    const q = S.q.invq || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.name || '').toLowerCase().includes(v.toLowerCase())],
      ['location', (r, v) => (r.location || '').toLowerCase().includes(v.toLowerCase())],
    ]);
    let h = head('Inventory Query', `<button class="btn-o" data-act="export" data-kind="inventory">⬇ Export</button>`);
    h += filterBar([fText('SKU', 'sku', 'Fuzzy search', 170), fText('Location', 'location', 'Fuzzy search', 150)], 'invq');
    h += table({
      id: 'invq', rows, key: 'sku', select: true, selLabel: 'rows selected',
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Item', k: 'name', render: r => `${esc(r.name)}<div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div>` },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Location', k: 'location', render: r => esc(r.location) },
        { t: 'Status', k: 'status', render: r => statusPill('Good') },
        { t: 'Total', k: 'total', cls: 'num', render: r => num(r.total) },
        { t: 'Available', k: 'available', cls: 'num', render: r => `<b>${num(r.available)}</b>` },
        { t: 'Allocated', k: 'allocated', cls: 'num', render: r => num(r.allocated) },
        { t: 'Blocked', k: 'blocked', cls: 'num', render: r => '0' },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="invq">⋮</button><span class="chev" data-act="itemDetail" data-sku="${esc(r.sku)}">›</span>`,
    });
    return h;
  },

  /* ---------------- Inventory Log ---------------- */
  async invlog() {
    const d = await load('invlog');
    const q = S.q.invlog || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase())],
      ['location', (r, v) => (r.location || '').toLowerCase().includes(v.toLowerCase())],
      ['type', (r, v) => (r.type || '') === v],
    ]);
    let h = head('Inventory Log', `<button class="btn-o" data-act="export" data-kind="movements">⬇ Export</button>`);
    h += filterBar([
      fText('SKU', 'sku', 'Fuzzy search', 160),
      fText('Location', 'location', 'Fuzzy search', 140),
      fSel('Event Type', 'type', ['- All -', 'inbound', 'outbound', 'adjust']),
    ], 'invlog');
    h += table({
      id: 'invlog', rows, key: 'created_at',
      cols: [
        { t: 'Event Date', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Item', k: 'name', render: r => esc(r.name) },
        { t: 'Location', k: 'location', render: r => esc(r.location) },
        { t: 'Event Type', k: 'type', render: r => `<span class="pill ${r.type === 'inbound' ? 'green' : r.type === 'outbound' ? 'amber' : 'grey'}">${esc(r.type)}</span>` },
        { t: 'Qty', k: 'qty', cls: 'num', render: r => (r.type === 'outbound' ? '-' : '+') + num(r.qty) },
        { t: 'WMS# / OMS#', k: 'reference_no', render: r => esc(r.reference_no || '-') },
        { t: 'Operator', k: 'operator', render: r => esc(r.operator || '-') },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="invlog">⋮</button>`,
    });
    return h;
  },

  /* ---------------- Return Record ---------------- */
  async ret() {
    const d = await load('ret');
    const q = S.q.ret || {};
    const rows = filt(d.rows, q, [
      ['no', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.tracking_no || '').toLowerCase().includes(v.toLowerCase())],
      ['status', (r, v) => (r.status || '') === v],
      ['decision', (r, v) => (r.decision || '') === v],
    ]);
    let h = head('Return Record', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>
      <button class="btn-solid" data-act="newReturn">＋ New Return</button>`);
    h += filterBar([
      fText('Return# / Tracking# / SKU', 'no', 'Fuzzy search', 200),
      fSel('Status', 'status', ['- All -', 'received', 'reviewed']),
      fSel('Decision', 'decision', ['- All -', 'restock', 'scrap']),
    ], 'ret');
    h += table({
      id: 'ret', rows, select: true, selLabel: 'returns selected', key: 'id',
      selTools: n => `<button class="btn-ghost">🖨 Print Returned LPN (${n})</button>`,
      cols: [
        { t: 'Return #', k: 'no', render: r => `<span class="link" data-act="retDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Tracking #', k: 'tracking_no', render: r => esc(r.tracking_no || '-') },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'SKU', k: 'sku', render: r => esc(r.sku) },
        { t: 'Qty', k: 'qty', cls: 'num', render: r => num(r.qty) },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Decision', k: 'decision', render: r => statusPill(r.decision === 'restock' ? 'Restock' : 'Scrap') },
        { t: 'LPN', k: 'lpn', render: r => esc(r.lpn || '-') },
        { t: 'Location', k: 'location', render: r => esc(r.location || '-') },
        { t: 'Note', k: 'note', render: r => esc(r.note || '-') },
        { t: 'Received', k: 'received_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.received_at))}</span>` },
        { t: 'Reviewed', k: 'reviewed_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.reviewed_at) || '-')}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebabRet" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="retDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Export Task ---------------- */
  async export() {
    const d = await load('export');
    let h = head('Export Task', `<button class="btn-solid" data-act="newExport">＋ New Export</button>`);
    h += table({
      id: 'export', rows: d.data, key: 'id',
      cols: [
        { t: 'File', k: 'filename', render: r => `<a class="link" href="/api/wms/exports/${r.id}/file">${esc(r.filename)}</a>` },
        { t: 'Type', k: 'kind', render: r => esc(r.kind) },
        { t: 'Rows', k: 'rows', cls: 'num', render: r => num(r.rows) },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'By', k: 'created_by', render: r => esc(r.created_by || '-') },
      ],
      actions: r => `<a class="btn-ghost" style="padding:4px 10px;font-size:11.5px" href="/api/wms/exports/${r.id}/file">Download</a>`,
    });
    return h;
  },

  /* ---------------- Users ---------------- */
  async users() {
    const d = await load('users');
    let h = head('User', `<button class="btn-solid" data-act="newUser">＋ New User</button>`);
    h += table({
      id: 'users', rows: d.data, key: 'id',
      cols: [
        { t: 'Username', k: 'username', render: r => `<b>${esc(r.username)}</b>` },
        { t: 'Name', k: 'name', render: r => esc(r.name) },
        { t: 'Role', k: 'role', render: r => statusPill(r.role === 'admin' ? 'Admin' : 'Operator') },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
    });
    return h;
  },

  /* ---------------- Audit ---------------- */
  async audit() {
    const d = await load('audit');
    let h = head('Audit Log', '');
    h += table({
      id: 'audit', rows: d.data, key: 'id',
      cols: [
        { t: 'Time', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'User', k: 'username', render: r => esc(r.username) },
        { t: 'Action', k: 'action', render: r => statusPill(r.action) },
        { t: 'Entity', k: 'entity', render: r => `${esc(r.entity)} <span class="sub">#${esc(r.entity_id || '')}</span>` },
        { t: 'Detail', k: 'detail', render: r => esc(r.detail || '-') },
      ],
    });
    return h;
  },
});

/* ================= open page ================= */
async function openPage(k) {
  S.cur = k;
  const page = PAGES[k] || PAGES.home;
  $('#page').innerHTML = `<div class="empty">Loading…</div>`;
  try {
    const html = await page();
    $('#page').innerHTML = html;
    if (k === 'pick' && !S.pickTask) setTimeout(() => { const el = $('#pickInput'); if (el) el.focus(); }, 50);
    if (k === 'pack' && !S.packTask) setTimeout(() => { const el = $('#packInput'); if (el) el.focus(); }, 50);
  } catch (e) {
    $('#page').innerHTML = head(TITLES[k] || 'Error') + `<div class="empty">${esc(e.message)}</div>`;
  }
}

/* ================= actions ================= */
const refresh = async (k) => { S.cache[k || S.cur] = null; await openPage(k || S.cur); };
const clearCache = () => { S.cache = {}; };

async function doExport(kind) {
  try {
    const r = await api('/api/wms/exports', { method: 'POST', body: { kind: kind || 'orders' } });
    toast(`Export ready · ${r.data.filename} (${r.data.rows} rows)`);
    const a = document.createElement('a');
    a.href = '/api/wms/exports/' + r.data.id + '/file';
    a.download = r.data.filename;
    document.body.appendChild(a); a.click(); a.remove();
    S.cache.export = null;
  } catch (e) { toast(e.message, 'err'); }
}

async function itemDrawer(sku) {
  const d = await load('item');
  const r = (d.data || []).find(x => x.sku === sku);
  if (!r) return;
  openDrawer('Item · ' + sku, `
    <div class="kv"><div class="k">SKU</div><div><b>${esc(r.sku)}</b></div>
      <div class="k">Item</div><div>${esc(r.name)}</div>
      <div class="k">Colour / Size</div><div>${esc([r.color, r.size].filter(Boolean).join(' / ') || '-')}</div>
      <div class="k">Barcode</div><div>${esc(r.barcode || '-')}</div>
      <div class="k">Customer</div><div>${esc(r.customer || '-')}</div>
      <div class="k">Locations</div><div>${esc(r.locations || '-')}</div>
      <div class="k">On hand</div><div>${num(r.on_hand)}</div>
      <div class="k">Allocated</div><div>${num(r.allocated)}</div>
      <div class="k">Available</div><div><b>${num(r.available)}</b></div>
      <div class="k">Safety stock</div><div>${num(r.safety_stock)}</div></div>`,
    `<a class="btn-ghost" href="/qr/${encodeURIComponent(r.sku)}.png" target="_blank">QR label</a>
     <button class="btn-green" data-act="closeDrawer">Close</button>`);
}

async function orderDrawer(no) {
  const d = await load('order');
  const o = (d.rows || []).find(x => x.no === no);
  if (!o) return;
  const det = await api('/api/wms/orders/' + o.id);
  const items = det.items || [];
  S.drawerOrder = o;
  openDrawer('Order · ' + esc(o.no), `
    <div class="kv"><div class="k">Order #</div><div><b>${esc(o.no)}</b></div>
      <div class="k">Customer</div><div>${esc(o.customer || '-')}</div>
      <div class="k">Carrier</div><div>${esc(o.carrier || '-')}</div>
      <div class="k">Status</div><div>${statusPill(o.status)}</div>
      <div class="k">Batch</div><div>${esc(o.batch_no || '-')}</div>
      <div class="k">Created</div><div>${esc(fmtDate(o.created_at))}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Lines</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th>Item</th><th class="num">Qty</th><th class="num">Allocated</th><th class="num">Picked</th></tr></thead>
      <tbody>${items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.qty)}</td><td class="num">${num(i.allocated_qty)}</td><td class="num">${num(i.picked_qty)}</td></tr>`).join('')}</tbody></table>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${o.status === 'created' ? `<button class="btn-green" data-act="allocateOrder" data-id="${o.id}">Allocate</button>` : ''}
     ${['created', 'allocated'].includes(o.status) ? `<button class="btn-green" data-act="batchOrder" data-id="${o.id}">Create Batch</button>` : ''}`);
}

async function asnDrawer(id) {
  const r = await api('/api/asns/' + id);
  const a = r.data.asn, items = r.data.items || [];
  S.asnItemsCache = items.filter(i => i.expected_qty > i.received_qty).map(i => ({ sku: i.sku, qty: i.expected_qty - i.received_qty }));
  openDrawer('ASN · ' + esc(a.no), `
    <div class="kv"><div class="k">ASN Number</div><div><b>${esc(a.no)}</b></div>
      <div class="k">Customer</div><div>${esc(a.customer || '-')}</div>
      <div class="k">Supplier</div><div>${esc(a.supplier || '-')}</div>
      <div class="k">ETA</div><div>${esc(a.eta || '-')}</div>
      <div class="k">Status</div><div>${statusPill(a.status)}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Lines</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th>Item</th><th class="num">Expected</th><th class="num">Received</th><th class="num">On hand</th></tr></thead>
      <tbody>${items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.expected_qty)}</td><td class="num">${num(i.received_qty)}</td><td class="num">${num(i.on_hand)}</td></tr>`).join('')}</tbody></table>
    <div class="field" style="margin-top:16px"><span>Put-away location</span><input id="asnLoc" value="A-01-01"></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${a.status !== 'closed' ? `<button class="btn-ghost" data-act="receiveAll" data-id="${id}">Receive All</button>` : ''}
     <button class="btn-green" data-act="qcForAsn" data-id="${id}">QC Check</button>`);
}

async function batchDrawer(id) {
  const r = await api('/api/wms/batches/' + id);
  const b = r.data, items = r.items || [];
  openDrawer('Batch · ' + esc(b.no), `
    <div class="kv"><div class="k">Batch #</div><div><b>${esc(b.no)}</b></div>
      <div class="k">Type</div><div>${esc(b.type || '-')}</div>
      <div class="k">Priority</div><div>${statusPill(b.priority || 'Normal')}</div>
      <div class="k">Carrier</div><div>${esc(b.carrier || '-')}</div>
      <div class="k">Status</div><div>${statusPill(b.status)}</div>
      <div class="k">Created</div><div>${esc(fmtDate(b.created_at))}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Pick list</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th>Item</th><th class="num">Qty</th><th>Orders</th></tr></thead>
      <tbody>${items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.qty)}</td><td class="sub">${esc(i.orders || '')}</td></tr>`).join('')}</tbody></table>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${b.status === 'pending' ? `<button class="btn-green" data-act="pickBatch" data-id="${id}">Pick Done</button>` : ''}
     ${b.status === 'picked' ? `<button class="btn-green" data-act="packBatch" data-id="${id}">Pack Done</button>` : ''}`);
}

async function loadDrawer(id) {
  const d = await load('freight');
  const l = (d.data || []).find(x => x.id === id);
  if (!l) return;
  let orders = [];
  try { const all = await api('/api/wms/orders'); orders = (all.data || []).filter(o => o.load_id === id); } catch (e) { }
  openDrawer('Freight Load · ' + esc(l.no), `
    <div class="kv"><div class="k">Load #</div><div><b>${esc(l.no)}</b></div>
      <div class="k">Customer</div><div>${esc(l.customer || '-')}</div>
      <div class="k">Carrier</div><div>${esc(l.carrier || '-')}</div>
      <div class="k">BOL #</div><div>${esc(l.bol_no || '-')}</div>
      <div class="k">Scheduled pickup</div><div>${esc(l.scheduled_pickup || '-')}</div>
      <div class="k">Status</div><div>${statusPill(l.status)}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Orders on this load</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th class="num">Units</th></tr></thead>
      <tbody>${orders.length ? orders.map(o => `<tr><td>${esc(o.no)}</td><td>${esc(o.customer)}</td><td>${statusPill(o.status)}</td><td class="num">${num(o.qty)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">No orders</td></tr>'}</tbody></table>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${l.status === 'pending' ? `<button class="btn-green" data-act="departLoad" data-id="${id}">Depart / Ship</button>` : ''}`);
}

function retDrawer(id) {
  const d = S.cache.ret; const r = (d.rows || []).find(x => x.id === id);
  if (!r) return;
  openDrawer('Return · ' + esc(r.no), `
    <div class="kv"><div class="k">Return #</div><div><b>${esc(r.no)}</b></div>
      <div class="k">Tracking #</div><div>${esc(r.tracking_no || '-')}</div>
      <div class="k">Customer</div><div>${esc(r.customer || '-')}</div>
      <div class="k">SKU</div><div>${esc(r.sku)}</div>
      <div class="k">Qty</div><div>${num(r.qty)}</div>
      <div class="k">Decision</div><div>${statusPill(r.decision === 'restock' ? 'Restock' : 'Scrap')}</div>
      <div class="k">LPN</div><div>${esc(r.lpn || '-')}</div>
      <div class="k">Location</div><div>${esc(r.location || '-')}</div>
      <div class="k">Received / Reviewed</div><div>${esc(fmtDate(r.received_at))} / ${esc(fmtDate(r.reviewed_at) || '-')}</div>
      <div class="k">Note</div><div>${esc(r.note || '-')}</div></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${r.status !== 'reviewed' ? `<button class="btn-green" data-act="reviewReturn" data-id="${id}">Mark Reviewed</button>` : ''}`);
}

/* ---------- create forms ---------- */
async function newOrderDrawer() {
  const c = await load('order');
  openDrawer('Create Order', `
    <div class="field"><span>Customer</span><select id="o_cust">${c.cust.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div class="field"><span>Carrier</span><select id="o_carrier"><option>Fedex</option><option>UPS</option><option>Amazon</option><option>Freight</option><option>Default</option></select></div>
    <div class="field"><span>Customer reference</span><input id="o_ref" placeholder="OMS order #"></div>
    <div style="font-weight:600;margin:16px 0 8px">Lines</div>
    <div class="lines" id="oLines">${orderLine()}</div>
    <button class="btn-dash" style="margin-top:10px" data-act="addOrderLine">＋ Add line</button>
    <div class="field" style="margin-top:14px"><span>Remark</span><input id="o_remark"></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitOrder">Create Order</button>`);
}
const orderLine = () => `<div class="line"><input placeholder="SKU e.g. SPU-1006-01" class="l-sku"><input type="number" min="0" value="1" class="l-qty"><button data-act="delLine">✕</button></div>`;

async function newAsnDrawer() {
  const c = await load('asn');
  openDrawer('Create ASN', `
    <div class="field"><span>Customer</span><select id="a_cust">${c.cust.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div class="field"><span>Supplier</span><input id="a_supplier" placeholder="Supplier name"></div>
    <div class="field"><span>ETA date</span><input id="a_eta" type="date"></div>
    <div style="font-weight:600;margin:16px 0 8px">Lines</div>
    <div class="lines" id="aLines">${orderLine()}</div>
    <button class="btn-dash" style="margin-top:10px" data-act="addAsnLine">＋ Add line</button>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitAsn">Create ASN</button>`);
}

async function newLoadDrawer() {
  const all = await api('/api/wms/orders');
  const packed = (all.data || []).filter(o => o.status === 'packed');
  openDrawer('Create Freight Load', `
    <div class="field"><span>Carrier</span><select id="l_carrier"><option>Fedex</option><option>UPS</option><option>Amazon</option><option>Freight</option><option>Default</option></select></div>
    <div class="field"><span>BOL #</span><input id="l_bol" placeholder="BOL number"></div>
    <div class="field"><span>Scheduled pickup</span><input id="l_pickup" type="date"></div>
    <div style="font-weight:600;margin:16px 0 8px">Packed orders (${packed.length})</div>
    ${packed.length ? packed.map(o => `<label style="display:flex;gap:9px;align-items:center;padding:7px 0;font-size:12.5px;border-bottom:1px solid #f1f5f9">
        <input type="checkbox" class="check l-order" value="${o.id}" checked>
        <span style="flex:1">${esc(o.no)} · ${esc(o.customer || '-')}</span><span style="color:#64748b">${num(o.qty)} pcs</span></label>`).join('')
      : '<div class="empty">No packed orders. Pack a batch first.</div>'}`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitLoad">Create Load</button>`);
}

async function newReturnDrawer() {
  const c = await load('ret');
  openDrawer('New Return', `
    <div class="field"><span>SKU</span><input id="r_sku" placeholder="Scan or type SKU"></div>
    <div class="field"><span>Qty</span><input id="r_qty" type="number" min="1" value="1"></div>
    <div class="field"><span>Customer</span><select id="r_cust">${c.cust.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div class="field"><span>Tracking #</span><input id="r_track"></div>
    <div class="field"><span>Decision</span><select id="r_decision"><option value="restock">Restock</option><option value="scrap">Scrap</option></select></div>
    <div class="field"><span>Location (restock)</span><input id="r_loc" value="A-01-01"></div>
    <div class="field"><span>Note</span><input id="r_note"></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitReturn">Create Return</button>`);
}

function newExportDrawer() {
  openDrawer('New Export', `<div class="field"><span>Data set</span>
    <select id="e_kind"><option value="orders">Orders</option><option value="asn">ASN</option>
      <option value="inventory">Inventory on hand</option><option value="movements">Inventory log</option></select></div>
    <div style="font-size:12px;color:#64748b">A CSV file is generated immediately and listed under Export Task.</div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitExport">Generate</button>`);
}

function newUserDrawer() {
  openDrawer('New User', `
    <div class="field"><span>Username</span><input id="u_username"></div>
    <div class="field"><span>Full name</span><input id="u_full"></div>
    <div class="field"><span>Password (min 6)</span><input id="u_pw" type="password"></div>
    <div class="field"><span>Role</span><select id="u_role"><option value="operator">Operator</option><option value="admin">Admin</option></select></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitUser">Create</button>`);
}

/* ---------- delegation ---------- */
const ACT = {
  closeDrawer: () => closeDrawer(),
  reset: (el) => { const p = el.dataset.page; S.q[p] = {}; document.querySelectorAll('#page [data-f]').forEach(i => i.value = ''); openPage(p); },
  search: (el) => { const p = el.dataset.page; S.q[p] = readFilters(); if (S.tp[p]) S.tp[p].page = 1; openPage(p); },
  more: () => { const m = $('#page .more-row'); if (m) m.classList.toggle('hidden'); else toast('No additional filters'); },
  export: (el) => doExport(el.dataset.kind),
  pg: (el) => { const t = el.dataset.t; S.tp[t].page = Number(el.dataset.p); openPage(S.cur); },
  psize: (el) => { const t = el.dataset.t; S.tp[t].size = Number(el.value); S.tp[t].page = 1; openPage(S.cur); },
  sort: (el) => {
    const t = el.dataset.t, i = Number(el.dataset.i), st = S.tp[t] || (S.tp[t] = { page: 1, size: 10, sort: null, dir: 1 });
    if (st.sort === i) st.dir = -st.dir; else { st.sort = i; st.dir = 1; }
    openPage(S.cur);
  },
  chk: (el) => {
    const t = el.dataset.t, k = el.dataset.key, set = S.sel[t] || (S.sel[t] = new Set());
    el.checked ? set.add(k) : set.delete(k);
    openPage(S.cur);
  },
  chkall: (el) => {
    const t = el.dataset.t; const rows = S.viewCache[t] || [];
    const cfgKey = S.keyOf[t] || 'id';
    const set = S.sel[t] || (S.sel[t] = new Set());
    rows.forEach(r => el.checked ? set.add(String(r[cfgKey])) : set.delete(String(r[cfgKey])));
    openPage(S.cur);
  },
  kebab: (el) => kebab(el, [{ label: 'Export', act: 'export', data: { kind: 'inventory' } }, { label: 'View details', act: 'noop' }]),
  kebabOrder: (el) => kebab(el, [
    { label: 'View order', act: 'orderDetail', data: { no: el.dataset.no } },
    ...(el.dataset.status === 'created' ? [{ label: 'Allocate', act: 'allocateOrder', data: { id: el.dataset.id } }] : []),
    ...(['created', 'allocated'].includes(el.dataset.status) ? [{ label: 'Create batch', act: 'batchOrder', data: { id: el.dataset.id } }] : []),
  ]),
  kebabBatch: (el) => kebab(el, [
    { label: 'View batch', act: 'batchDetail', data: { id: el.dataset.id } },
    ...(el.dataset.status === 'pending' ? [{ label: 'Pick done', act: 'pickBatch', data: { id: el.dataset.id } }] : []),
    ...(el.dataset.status === 'picked' ? [{ label: 'Pack done', act: 'packBatch', data: { id: el.dataset.id } }] : []),
  ]),
  kebabLoad: (el) => kebab(el, [
    { label: 'View load', act: 'loadDetail', data: { id: el.dataset.id } },
    ...(el.dataset.status === 'pending' ? [{ label: 'Depart / Ship', act: 'departLoad', data: { id: el.dataset.id } }] : []),
  ]),
  kebabRet: (el) => kebab(el, [
    { label: 'View return', act: 'retDetail', data: { id: el.dataset.id } },
    ...(el.dataset.status !== 'reviewed' ? [{ label: 'Mark reviewed', act: 'reviewReturn', data: { id: el.dataset.id } }] : []),
  ]),
  noop: () => { },
  itemDetail: (el) => itemDrawer(el.dataset.sku),
  orderDetail: (el) => orderDrawer(el.dataset.no),
  asnDetail: (el) => asnDrawer(el.dataset.id),
  batchDetail: (el) => batchDrawer(el.dataset.id),
  loadDetail: (el) => loadDrawer(Number(el.dataset.id)),
  retDetail: (el) => retDrawer(Number(el.dataset.id)),
  newAsn: () => newAsnDrawer(),
  newOrder: () => newOrderDrawer(),
  newReturn: () => newReturnDrawer(),
  newLoad: () => newLoadDrawer(),
  newExport: () => newExportDrawer(),
  newUser: () => newUserDrawer(),

  addOrderLine: () => $('#oLines').insertAdjacentHTML('beforeend', orderLine()),
  addAsnLine: () => $('#aLines').insertAdjacentHTML('beforeend', orderLine()),
  delLine: (el) => { const p = el.closest('.line'); if (p.parentElement.children.length > 1) p.remove(); },

  submitOrder: async () => {
    const items = Array.from(document.querySelectorAll('#oLines .line')).map(l => ({
      sku: l.querySelector('.l-sku').value.trim(), qty: Number(l.querySelector('.l-qty').value || 0)
    })).filter(x => x.sku && x.qty > 0);
    try {
      const r = await api('/api/wms/orders', { method: 'POST', body: { customer_id: Number($('#o_cust').value), carrier: $('#o_carrier').value, customer_ref: $('#o_ref').value, remark: $('#o_remark').value, items } });
      closeDrawer(); clearCache(); toast('Order ' + r.data.no + ' created'); S.cur = 'order'; go('order');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitAsn: async () => {
    const items = Array.from(document.querySelectorAll('#aLines .line')).map(l => ({
      sku: l.querySelector('.l-sku').value.trim(), qty: Number(l.querySelector('.l-qty').value || 0)
    })).filter(x => x.sku && x.qty > 0);
    try {
      const r = await api('/api/asns', { method: 'POST', body: { customer_id: Number($('#a_cust').value), supplier: $('#a_supplier').value, eta: $('#a_eta').value, items } });
      closeDrawer(); clearCache(); toast('ASN ' + r.data.no + ' created'); go('asn');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitLoad: async () => {
    const ids = Array.from(document.querySelectorAll('.l-order:checked')).map(x => Number(x.value));
    try {
      const r = await api('/api/wms/loads', { method: 'POST', body: { carrier: $('#l_carrier').value, bol_no: $('#l_bol').value, scheduled_pickup: $('#l_pickup').value, order_ids: ids } });
      closeDrawer(); clearCache(); toast('Load ' + r.data.no + ' created'); go('freight');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitReturn: async () => {
    try {
      const r = await api('/api/wms/returns', { method: 'POST', body: { sku: $('#r_sku').value, qty: Number($('#r_qty').value), customer_id: Number($('#r_cust').value), tracking_no: $('#r_track').value, decision: $('#r_decision').value, location: $('#r_loc').value, note: $('#r_note').value } });
      closeDrawer(); clearCache(); toast('Return ' + r.data.no + ' created'); go('ret');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitExport: async () => { const kind = $('#e_kind').value; closeDrawer(); await doExport(kind); go('export'); },
  submitUser: async () => {
    try {
      await api('/api/users', { method: 'POST', body: { username: $('#u_username').value, name: $('#u_full').value, password: $('#u_pw').value, role: $('#u_role').value } });
      closeDrawer(); refresh('users'); toast('User created');
    } catch (e) { toast(e.message, 'err'); }
  },

  allocateOrder: async (el) => {
    try { const r = await api('/api/wms/orders/' + el.dataset.id + '/allocate', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Allocated' + (r.data.short ? ' · short ' + r.data.short + ' pcs' : '')); openPage(S.cur); }
    catch (e) { toast(e.message, 'err'); }
  },
  batchOrder: async (el) => {
    try {
      const r = await api('/api/wms/batches', { method: 'POST', body: { order_ids: [Number(el.dataset.id)], type: 'Single', priority: 'Normal' } });
      closeDrawer(); clearCache(); toast('Batch ' + r.data.no + ' created'); go('batch');
    } catch (e) { toast(e.message, 'err'); }
  },
  mkBatch: async () => {
    const ids = Array.from(S.sel.order || []).map(Number).filter(Boolean);
    if (!ids.length) return toast('Select orders first', 'warn');
    try {
      const r = await api('/api/wms/batches', { method: 'POST', body: { order_ids: ids, type: 'Single', priority: 'Normal' } });
      S.sel.order.clear(); clearCache(); toast('Batch ' + r.data.no + ' created'); go('batch');
    } catch (e) { toast(e.message, 'err'); }
  },
  runBatch: async () => {
    const ids = Array.from(S.sel.pool || []).map(Number).filter(Boolean);
    if (!ids.length) return toast('Select orders in the pool first', 'warn');
    const priority = document.querySelector('[data-b="priority"]').value;
    try {
      const r = await api('/api/wms/batches', { method: 'POST', body: { order_ids: ids, type: ids.length > 5 ? 'Bulk' : 'Single', priority } });
      S.sel.pool.clear(); clearCache(); toast('Batching complete · ' + r.data.no); go('batch');
    } catch (e) { toast(e.message, 'err'); }
  },
  pickBatch: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pick', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Picking confirmed'); openPage(S.cur); } catch (e) { toast(e.message, 'err'); } },
  packBatch: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pack', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Packing confirmed'); openPage(S.cur); } catch (e) { toast(e.message, 'err'); } },
  departLoad: async (el) => {
    try { const r = await api('/api/wms/loads/' + el.dataset.id + '/depart', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Load shipped · ' + r.data.units + ' pcs'); openPage(S.cur); }
    catch (e) { toast(e.message, 'err'); }
  },
  reviewReturn: async (el) => { try { await api('/api/wms/returns/' + el.dataset.id + '/review', { method: 'POST', body: {} }); closeDrawer(); refresh('ret'); toast('Return reviewed'); } catch (e) { toast(e.message, 'err'); } },
  receiveAll: async (el) => {
    const loc = ($('#asnLoc') || {}).value || 'A-01-01';
    const items = (S.asnItemsCache || []);
    try {
      await api('/api/asns/' + el.dataset.id + '/receive', { method: 'POST', body: { location: loc, items } });
      closeDrawer(); clearCache(); toast('ASN received into ' + loc); openPage(S.cur);
    } catch (e) { toast(e.message, 'err'); }
  },

  poolSel: (el) => { S.q.pool = { carrier: el.dataset.v }; openPage('pool'); },
  poolAll: () => { S.sel.pool = new Set((S.viewCache.pool || []).map(r => String(r.id))); openPage('pool'); },
  poolNone: () => { S.sel.pool = new Set(); openPage('pool'); },
  hseg: (el) => { S.q.home = Object.assign({}, S.q.home, { mode: el.dataset.v }); openPage('home'); },
  hrefresh: () => { S.cache.home = null; openPage('home'); },
  loadPick: async () => {
    const v = ($('#pickInput') || {}).value || '';
    try {
      const all = await api('/api/wms/batches');
      const b = (all.data || []).find(x => (x.no || '').toLowerCase() === v.trim().toLowerCase() || String(x.id) === v.trim());
      if (!b) return toast('Batch not found: ' + v, 'err');
      const d = await api('/api/wms/batches/' + b.id);
      S.pickTask = { data: d.data, items: d.items || [] };
      openPage('pick');
    } catch (e) { toast(e.message, 'err'); }
  },
  confirmPick: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pick', { method: 'POST', body: {} }); S.pickTask = null; clearCache(); toast('Picking confirmed'); go('batch'); } catch (e) { toast(e.message, 'err'); } },
  loadPack: async () => {
    const v = ($('#packInput') || {}).value || '';
    try {
      const all = await api('/api/wms/batches');
      const b = (all.data || []).find(x => (x.no || '').toLowerCase() === v.trim().toLowerCase() || String(x.id) === v.trim());
      if (!b) return toast('Batch not found: ' + v, 'err');
      const d = await api('/api/wms/batches/' + b.id);
      S.packTask = { data: d.data, items: d.items || [] };
      openPage('pack');
    } catch (e) { toast(e.message, 'err'); }
  },
  confirmPack: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pack', { method: 'POST', body: {} }); S.packTask = null; clearCache(); toast('Packing confirmed'); go('batch'); } catch (e) { toast(e.message, 'err'); } },
  closeTask: () => { S.pickTask = null; S.packTask = null; openPage(S.cur); },

  /* topbar */
  userMenu: (el) => {
    const m = document.createElement('div');
    m.className = 'kmenu usermenu';
    m.innerHTML = `
      <div class="umi" data-act="umUsers"><span>👤</span>用户中心<span class="um-en">User center</span></div>
      <div class="umi" data-act="umAnn"><span>📢</span>我的公告<span class="um-en">My requests</span></div>
      <div class="umi" data-act="umExport"><span>⭳</span>导出中心<span class="um-en">Export center</span></div>
      <div class="umi has-sub" data-act="umLang"><span>🌐</span>语言<span class="um-en">Language</span><span class="ar">›</span></div>
      <div class="usub hidden">
        <div class="umi" data-act="setLang" data-v="zh">✓ 中文</div>
        <div class="umi" data-act="setLang" data-v="en">English</div>
      </div>
      <div class="umi" data-act="umOut"><span>⏻</span>退出<span class="um-en">Sign out</span></div>`;
    document.body.appendChild(m);
    const r = el.getBoundingClientRect();
    m.style.top = (r.bottom + 8) + 'px';
    m.style.right = Math.max(10, window.innerWidth - r.right) + 'px';
    setTimeout(() => document.addEventListener('click', function h(ev) {
      if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', h); }
    }), 0);
  },
  umUsers: () => { document.querySelector('.usermenu')?.remove(); go('users'); },
  umExport: () => { document.querySelector('.usermenu')?.remove(); go('export'); },
  umAnn: () => { document.querySelector('.usermenu')?.remove(); showAnn(); },
  umLang: (el) => { el.parentElement.querySelector('.usub').classList.toggle('hidden'); },
  setLang: (el) => { document.querySelector('.usermenu')?.remove(); toast(el.dataset.v === 'zh' ? '中文界面将在下一版接入' : 'English UI'); },
  umOut: () => { document.querySelector('.usermenu')?.remove(); logout(); },
  bell: () => showAnn(),
};

function showAnn() {
  document.querySelectorAll('.annpop').forEach(x => x.remove());
  const d = document.createElement('div');
  d.className = 'annpop';
  d.innerHTML = `<div class="anh">我的需求</div><div class="anb"><div style="font-size:34px;opacity:.35">📮</div>
    <div style="color:#94a3b8;font-size:13px;margin-top:8px">暂无需求</div></div>`;
  document.body.appendChild(d);
  setTimeout(() => document.addEventListener('click', function h(ev) {
    if (!d.contains(ev.target)) { d.remove(); document.removeEventListener('click', h); }
  }), 0);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  e.preventDefault(); e.stopPropagation();
  fn(el);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'pickInput') { e.preventDefault(); ACT.loadPick(); }
  if (e.target.id === 'packInput') { e.preventDefault(); ACT.loadPack(); }
  if (e.target.id === 'stSku') { e.preventDefault(); ACT.stPrefill(); }
  if (e.target.id === 'stQty') { e.preventDefault(); ACT.stCount({ dataset: { id: (S.takeTask && S.takeTask.data.id) || '' } }); }
  if (e.target.closest('#page .filters')) { e.preventDefault(); ACT.search({ dataset: { page: S.cur } }); }
});

/* boot */
boot();

/* ================= QC · Defect · Stocktake pages ================= */
Object.assign(PAGES, {
  async qc() {
    const d = await api('/api/wms/qc');
    const q = S.q.qc || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.no || '').toLowerCase().includes(v.toLowerCase())],
      ['defect', (r, v) => (r.defect_type || '') === v],
    ]);
    let h = head('QC Check', `<button class="btn-o" data-act="export" data-kind="qc">⬇ Export</button>
      <button class="btn-solid" data-act="newQc">＋ New QC Check</button>`);
    h += filterBar([
      fText('QC # / SKU', 'sku', 'Fuzzy search', 170),
      fSel('Defect Type', 'defect', ['- All -', 'colour', 'stain', 'hole', 'size', 'trim', 'unspecified']),
    ], 'qc');
    h += table({
      id: 'qc', rows, key: 'id', select: true, selLabel: 'QC records selected',
      cols: [
        { t: 'QC #', k: 'no', render: r => `<b>${esc(r.no)}</b>` },
        { t: 'ASN', k: 'asn_no', render: r => r.asn_no ? `<span class="link" data-act="asnDetail" data-id="${r.asn_id}">${esc(r.asn_no)}</span>` : '-' },
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Checked', k: 'qty_checked', cls: 'num', render: r => num(r.qty_checked) },
        { t: 'Pass', k: 'qty_pass', cls: 'num', render: r => `<b style="color:#047857">${num(r.qty_pass)}</b>` },
        { t: 'Fail', k: 'qty_fail', cls: 'num', render: r => `<b style="color:#b91c1c">${num(r.qty_fail)}</b>` },
        { t: 'Defect', k: 'defect_type', render: r => r.qty_fail ? `<span class="pill red">${esc(r.defect_type || 'unspecified')}</span>` : '-' },
        { t: 'Location', k: 'location', render: r => esc(r.location || '-') },
        { t: 'Inspector', k: 'inspector', render: r => esc(r.inspector || '-') },
        { t: 'Date', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="qc">⋮</button>`,
    });
    return h;
  },

  async defect() {
    const d = await api('/api/wms/defects');
    const q = S.q.defect || {};
    const rows = filt(d.data, q, [['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase())]]);
    let h = head('Defect Stock', `<button class="btn-o" data-act="export" data-kind="defect">⬇ Export</button>`);
    h += filterBar([fText('SKU', 'sku', 'Fuzzy search', 180)], 'defect');
    h += table({
      id: 'defect', rows, key: 'id', select: true, selLabel: 'defect lines selected',
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Item', k: 'name', render: r => `${esc(r.name)}<div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div>` },
        { t: 'Qty', k: 'qty', cls: 'num', render: r => `<b>${num(r.qty)}</b>` },
        { t: 'Defect Type', k: 'defect_type', render: r => `<span class="pill red">${esc(r.defect_type || 'unspecified')}</span>` },
        { t: 'Source', k: 'source_no', render: r => esc(r.source_no || '-') },
        { t: 'Status', k: 'status', render: r => statusPill(r.status === 'open' ? 'Open' : r.status) },
        { t: 'Received', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebabDefect" data-id="${r.id}">⋮</button>`,
    });
    return h;
  },

  async stocktake() {
    if (S.takeTask) return stocktakeCountView();
    const d = await api('/api/wms/stocktakes');
    let h = head('Stocktake', `<button class="btn-o" data-act="export" data-kind="inventory">⬇ Export</button>
      <button class="btn-solid" data-act="newTake">＋ New Stocktake</button>`);
    h += filterBar([fSel('Type', 'type', ['- All -', 'cycle', 'full']), fSel('Status', 'status', ['- All -', 'counting', 'review', 'closed', 'cancelled'])], 'stocktake');
    const q = S.q.stocktake || {};
    const rows = filt(d.data, q, [['type', (r, v) => r.type === v], ['status', (r, v) => r.status === v]]);
    h += table({
      id: 'stocktake', rows, key: 'id', select: true, selLabel: 'stocktakes selected',
      cols: [
        { t: 'Stocktake #', k: 'no', render: r => `<span class="link" data-act="takeOpen" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Type', k: 'type', render: r => `<span class="pill ${r.type === 'full' ? 'violet' : 'blue'}">${esc(r.type)}</span>` },
        { t: 'Scope', k: 'scope_location', render: r => r.type === 'full' ? 'Whole warehouse' : esc(r.scope_location || '-') },
        { t: 'Lines', k: 'lines', cls: 'num', render: r => num(r.lines) },
        { t: 'Counted', k: 'counted', cls: 'num', render: r => `${num(r.counted)} / ${num(r.lines)}` },
        { t: 'Variance', k: 'diff_qty', cls: 'num', render: r => Number(r.diff_qty) ? `<b style="color:#b45309">${num(r.diff_qty)}</b>` : '0' },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebabTake" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="takeOpen" data-id="${r.id}">›</span>`,
    });
    return h;
  },
});

async function stocktakeCountView() {
  const t = S.takeTask;
  const st = t.data;
  const lines = t.items || [];
  const counted = lines.filter(i => i.counted_qty !== null && i.counted_qty !== undefined).length;
  const variance = lines.reduce((a, i) => a + (i.diff ? Math.abs(i.diff) : 0), 0);
  const editable = st.status === 'counting';
  let h = head('Stocktake · ' + esc(st.no), `
    <button class="btn-o" data-act="takeClose">Back</button>
    ${st.status === 'review' ? `<button class="btn-solid" data-act="takeApprove" data-id="${st.id}">Approve & Post</button>` : ''}
    ${st.status === 'counting' ? `<button class="btn-solid" data-act="takeSubmit" data-id="${st.id}">Submit for Review</button>` : ''}
    ${['counting', 'review'].includes(st.status) ? `<button class="btn-o" data-act="takeCancel" data-id="${st.id}">Cancel</button>` : ''}`);
  h += `<div style="padding:16px 22px">
    <div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;display:flex;gap:34px;align-items:center;flex-wrap:wrap">
      <div><div style="font-size:11.5px;color:#64748b">Type</div><b>${esc(st.type)}</b></div>
      <div><div style="font-size:11.5px;color:#64748b">Scope</div><b>${st.type === 'full' ? 'Whole warehouse' : esc(st.scope_location || '-')}</b></div>
      <div><div style="font-size:11.5px;color:#64748b">Progress</div><b>${counted} / ${lines.length}</b></div>
      <div><div style="font-size:11.5px;color:#64748b">Variance</div><b style="color:${variance ? '#b45309' : '#047857'}">${variance}</b></div>
      <div style="margin-left:auto">${statusPill(st.status)}</div>
    </div>`;
  if (editable) {
    h += `<div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin-top:12px;display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
      <div class="f-item"><label>Scan / Type SKU</label><input id="stSku" placeholder="SPU-1001-01" style="min-width:220px"></div>
      <div class="f-item"><label>Counted qty</label><input id="stQty" type="number" min="0" value="0" style="width:120px"></div>
      <button class="btn-green" data-act="stCount" data-id="${st.id}">Save Count</button>
      <span style="font-size:12px;color:#64748b">Scan with a PDA / phone camera on the Scan Workstation, or type the SKU.</span>
    </div>`;
  }
  h += `<div style="background:#fff;border:1px solid var(--line);border-radius:12px;margin-top:12px;overflow:hidden">
    <table class="wt"><thead><tr><th>SKU</th><th>Item</th><th>Location</th><th class="num">System</th><th class="num">Counted</th><th class="num">Variance</th><th>Counted At</th></tr></thead><tbody>
    ${lines.length ? lines.map(i => {
      const has = i.counted_qty !== null && i.counted_qty !== undefined;
      const diff = has ? (i.diff || 0) : null;
      return `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td>${esc(i.location)}</td><td class="num">${num(i.system_qty)}</td>
        <td class="num">${has ? `<b>${num(i.counted_qty)}</b>` : '<span style="color:#94a3b8">-</span>'}</td>
        <td class="num">${has ? (diff === 0 ? '<span style="color:#047857">0</span>' : `<b style="color:${diff > 0 ? '#047857' : '#b91c1c'}">${diff > 0 ? '+' : ''}${num(diff)}</b>`) : '<span style="color:#94a3b8">-</span>'}</td>
        <td class="sub" style="font-size:11.5px">${esc(fmtDate(i.counted_at) || '-')}</td></tr>`;
    }).join('') : '<tr><td colspan="7" class="empty">No lines in scope</td></tr>'}
    </tbody></table></div></div>`;
  return h;
}

async function openTake(id) {
  const r = await api('/api/wms/stocktakes/' + id);
  S.takeTask = { data: r.data, items: r.items || [] };
  if (S.cur !== 'stocktake') { S.cur = 'stocktake'; if (!S.tabs.includes('stocktake')) S.tabs.push('stocktake'); paintTabs(); renderMenu(); }
  await openPage('stocktake');
}

/* ---------- QC drawer ---------- */
async function newQcDrawer(preselect) {
  const a = await api('/api/wms/asns');
  const list = (a.data || []);
  const opts = list.map(x => `<option value="${x.id}">${esc(x.no)} · ${esc(x.customer || '-')} · ${esc(x.status)}</option>`).join('');
  openDrawer('New QC Check', `
    <div class="field"><span>ASN</span><select id="qcAsn">${opts || '<option value="">No ASN</option>'}</select></div>
    <div class="field"><span>Inspection location</span><input id="qcLoc" value="A-01-01"></div>
    <div style="font-weight:600;margin:14px 0 8px">Inspection lines</div>
    <div id="qcLines"><div class="empty">Select an ASN</div></div>
    <div style="font-size:11.5px;color:#64748b;margin-top:10px">Pass qty stays in stock. Fail qty is moved out of stock into Defect Stock automatically.</div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitQc">Post QC Result</button>`);
  const sel = $('#qcAsn');
  if (sel) {
    if (preselect) sel.value = String(preselect);
    if (sel.value) loadQcLines(sel.value);
    sel.addEventListener('change', () => loadQcLines(sel.value));
  }
}

async function loadQcLines(asnId) {
  const box = $('#qcLines');
  if (!box) return;
  try {
    const r = await api('/api/asns/' + asnId);
    const items = (r.data.items || []).filter(i => i.received_qty > 0 || i.expected_qty > 0);
    if (!items.length) { box.innerHTML = '<div class="empty">This ASN has no lines</div>'; return; }
    box.innerHTML = `<table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th class="num">Recv</th><th class="num">Pass</th><th class="num">Fail</th><th>Defect</th></tr></thead><tbody>
      ${items.map(i => `<tr data-sku="${esc(i.sku)}">
        <td>${esc(i.sku)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.received_qty || i.expected_qty)}</td>
        <td class="num"><input class="q-pass" type="number" min="0" value="${i.received_qty || i.expected_qty}" style="width:70px;border:1px solid #e2e8f0;border-radius:6px;padding:5px"></td>
        <td class="num"><input class="q-fail" type="number" min="0" value="0" style="width:70px;border:1px solid #e2e8f0;border-radius:6px;padding:5px"></td>
        <td><select class="q-type" style="border:1px solid #e2e8f0;border-radius:6px;padding:5px">
          <option value="colour">colour</option><option value="stain">stain</option><option value="hole">hole</option>
          <option value="size">size</option><option value="trim">trim</option><option value="unspecified">unspecified</option></select></td>
      </tr>`).join('')}</tbody></table>`;
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function newTakeDrawer() {
  const locs = await api('/api/wms/locations');
  openDrawer('New Stocktake', `
    <div class="field"><span>Type</span><select id="stType"><option value="cycle">Cycle count (by location)</option><option value="full">Full stocktake (whole warehouse)</option></select></div>
    <div class="field"><span>Location (cycle only)</span><select id="stLoc">${(locs.data || []).map(l => `<option value="${esc(l.code)}">${esc(l.code)} · ${esc(l.descr || '')}</option>`).join('')}</select></div>
    <div class="field"><span>Note</span><input id="stNote" placeholder="Reason / shift"></div>
    <div style="font-size:12px;color:#64748b">While a stocktake is open the location is frozen: inbound and outbound movements are blocked until it is approved or cancelled.</div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitTake">Create & Start</button>`);
}

Object.assign(ACT, {
  newQc: () => newQcDrawer(),
  submitQc: async () => {
    const asnId = Number($('#qcAsn').value) || null;
    const lines = Array.from(document.querySelectorAll('#qcLines tbody tr[data-sku]')).map(tr => ({
      sku: tr.dataset.sku,
      pass: Number(tr.querySelector('.q-pass').value || 0),
      fail: Number(tr.querySelector('.q-fail').value || 0),
      defect_type: tr.querySelector('.q-type').value,
    })).filter(x => x.pass + x.fail > 0);
    try {
      const r = await api('/api/wms/qc', { method: 'POST', body: { asn_id: asnId, location: $('#qcLoc').value.trim(), lines } });
      closeDrawer(); clearCache(); toast('QC ' + r.data.no + ' posted · ' + r.data.fail + ' pcs to defect stock'); go('qc');
    } catch (e) { toast(e.message, 'err'); }
  },
  kebabDefect: (el) => kebab(el, [
    { label: 'Restock to good', act: 'defectRestock', data: { id: el.dataset.id } },
    { label: 'Scrap', act: 'defectScrap', data: { id: el.dataset.id } },
  ]),
  defectRestock: (el) => {
    openDrawer('Restock defect', `<div class="field"><span>Put-away location</span><input id="drLoc" value="A-01-01"></div>
      <div style="font-size:12px;color:#64748b">Only do this after re-inspection: the units go back into sellable stock.</div>`,
      `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
       <button class="btn-green" data-act="doRestock" data-id="${el.dataset.id}">Restock</button>`);
  },
  doRestock: async (el) => {
    try {
      await api('/api/wms/defects/' + el.dataset.id + '/restock', { method: 'POST', body: { location: $('#drLoc').value.trim() } });
      closeDrawer(); clearCache(); toast('Restocked'); go('defect');
    } catch (e) { toast(e.message, 'err'); }
  },
  defectScrap: async (el) => {
    if (!confirm('Scrap these units? This cannot be undone.')) return;
    try { await api('/api/wms/defects/' + el.dataset.id + '/scrap', { method: 'POST', body: {} }); clearCache(); toast('Scrapped'); go('defect'); }
    catch (e) { toast(e.message, 'err'); }
  },

  newTake: () => newTakeDrawer(),
  submitTake: async () => {
    try {
      const r = await api('/api/wms/stocktakes', { method: 'POST', body: { type: $('#stType').value, location: $('#stLoc').value, note: $('#stNote').value } });
      closeDrawer(); clearCache(); toast('Stocktake ' + r.data.no + ' started · ' + r.data.lines + ' lines'); await openTake(r.data.id);
    } catch (e) { toast(e.message, 'err'); }
  },
  takeOpen: (el) => openTake(el.dataset.id),
  takeClose: () => { S.takeTask = null; go('stocktake'); },
  qcForAsn: (el) => { closeDrawer(); newQcDrawer(Number(el.dataset.id)); },
  stPrefill: () => {
    const sku = ($('#stSku').value || '').trim().toUpperCase();
    if (!sku) return;
    const line = ((S.takeTask && S.takeTask.items) || []).find(i => (i.sku || '').toUpperCase() === sku);
    if (!line) { toast('SKU not in this stocktake scope: ' + sku, 'err'); return; }
    $('#stQty').value = line.system_qty;
    $('#stQty').focus(); $('#stQty').select();
    toast(`${line.sku} · system ${line.system_qty} · location ${line.location}`);
  },
  stCount: async (el) => {
    const sku = $('#stSku').value.trim(); const qty = Number($('#stQty').value);
    if (!sku) return toast('Scan or type a SKU', 'warn');
    try {
      const r = await api('/api/wms/stocktakes/' + el.dataset.id + '/count', { method: 'POST', body: { sku, qty } });
      toast(`${sku} · system ${r.data.system} · counted ${r.data.counted} · diff ${r.data.diff > 0 ? '+' : ''}${r.data.diff}`, r.data.diff ? 'warn' : '');
      await openTake(el.dataset.id);
      setTimeout(() => { const i = $('#stSku'); if (i) { i.value = ''; i.focus(); } }, 60);
    } catch (e) { toast(e.message, 'err'); }
  },
  takeSubmit: async (el) => {
    try { await api('/api/wms/stocktakes/' + el.dataset.id + '/submit', { method: 'POST', body: {} }); toast('Submitted for review'); await openTake(el.dataset.id); clearCache(); }
    catch (e) { toast(e.message, 'err'); }
  },
  takeApprove: async (el) => {
    if (!confirm('Approve and post all variances to stock?')) return;
    try { const r = await api('/api/wms/stocktakes/' + el.dataset.id + '/approve', { method: 'POST', body: {} }); toast('Approved · ' + r.data.fixed + ' lines adjusted'); S.takeTask = null; clearCache(); go('stocktake'); }
    catch (e) { toast(e.message, 'err'); }
  },
  takeCancel: async (el) => {
    if (!confirm('Cancel this stocktake? The location will be unfrozen.')) return;
    try { await api('/api/wms/stocktakes/' + el.dataset.id + '/cancel', { method: 'POST', body: {} }); toast('Cancelled'); S.takeTask = null; clearCache(); go('stocktake'); }
    catch (e) { toast(e.message, 'err'); }
  },
  kebabTake: (el) => kebab(el, [
    { label: 'Open', act: 'takeOpen', data: { id: el.dataset.id } },
    ...(el.dataset.status === 'counting' ? [{ label: 'Submit for review', act: 'takeSubmit', data: { id: el.dataset.id } }] : []),
    ...(el.dataset.status === 'review' ? [{ label: 'Approve & post', act: 'takeApprove', data: { id: el.dataset.id } }] : []),
  ]),
});
