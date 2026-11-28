/* 云端仓库出入货系统 Demo —— 前端逻辑（中英双语） */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const t = (k, v) => window.t(k, v);

/* 单位显示：中文单位在英文界面下转成 pcs / box 等 */
const UNIT_EN = { '件': 'pcs', '条': 'pcs', '个': 'pcs', '箱': 'box', '包': 'pack', '套': 'set', '台': 'unit' };
const unitLabel = (u) => (window.WMS_LANG === 'en' ? (UNIT_EN[u] || u) : u);

const state = { user: null, scanner: null };

/* ---------------- 基础工具 ---------------- */
let PROD_CACHE = {};

async function api(path, opts = {}) {
  const cfg = { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts };
  if (cfg.body && typeof cfg.body !== 'string') cfg.body = JSON.stringify(cfg.body);
  const res = await fetch(path, cfg);
  let data = {};
  try { data = await res.json(); } catch (e) { data = { ok: false, error: 'Server error' }; }
  if (res.status === 401) { showLogin(); return { ok: false, error: 'unauthorized' }; }
  return data;
}

let toastTimer = null;
function toast(msg, type = 'ok') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- 登录 ---------------- */
function showLogin() {
  $('#loginScreen').classList.remove('hidden');
  $('#app').classList.add('hidden');
}
function updateWhoami() {
  if (!state.user) return;
  const roleKey = state.user.role === 'admin' ? 'login.admin' : 'login.operator';
  const label = window.WMS_LANG === 'en'
    ? `${state.user.username} · ${t(roleKey)}`
    : `${state.user.name} · ${t(roleKey)}`;
  $('#whoami').textContent = label;
  const m = document.getElementById('whoamiM');
  if (m) m.textContent = state.user.name;
}
function isAdmin() {
  return !!(state.user && state.user.role === 'admin');
}

function showApp(user) {
  if (user && user.role !== 'admin') { location.href = '/w'; return; }
  state.user = user;
  updateWhoami();
  $('#loginScreen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  applyI18n();
  route();
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api('/api/login', { method: 'POST', body: { username: $('#username').value, password: $('#password').value } });
  if (!r.ok) return toast(r.error || t('toast.loginFail'), 'err');
  if (r.user.role !== 'admin') { location.href = '/w'; return; }
  showApp(r.user);
});

$('#logoutBtn').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' });
  state.user = null;
  showLogin();
});

/* ---------------- 路由 ---------------- */
const VIEWS = ['dashboard', 'merchants', 'asn', 'orders', 'reports', 'products', 'inbound', 'outbound', 'movements', 'audit', 'users', 'scan'];
function syncAdminUI() {
  const addBtn = $('#addProductBtn');
  if (addBtn) addBtn.style.display = isAdmin() ? '' : 'none';
  const navUsers = $('#navUsers');
  if (navUsers) navUsers.classList.toggle('hidden', !isAdmin());
  const shipBox = $('#outExpressBox');
  if (shipBox) {
    const on = isAdmin();
    shipBox.classList.toggle('hidden', !on);
    if (!on) {
      if ($('#outCourier')) $('#outCourier').value = '';
      if ($('#outTracking')) $('#outTracking').value = '';
    }
  }
}

function currentView() {
  const v = location.hash.replace('#', '') || 'dashboard';
  return VIEWS.includes(v) ? v : 'dashboard';
}
function route() {
  syncAdminUI();
  const view = currentView();
  VIEWS.forEach(n => $('#view-' + n).classList.toggle('hidden', n !== view));
  $$('.sidebar nav a').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  if (view === 'dashboard') loadDashboard();
  if (view === 'products') loadProducts();
  if (view === 'users') loadUsers();
  if (view === 'inbound') { fillLocations('#inLoc'); loadRecent('inbound'); }
  if (view === 'outbound') { fillLocations('#outLoc'); loadRecent('outbound'); }
  if (view === 'movements') loadMovements();
  if (view === 'merchants') loadMerchants();
  if (view === 'asn') loadAsns();
  if (view === 'orders') loadOrders();
  if (view === 'reports') loadReports();
  if (view === 'audit') loadAudit();
  if (view === 'scan') { $('#scanResult').textContent = t('scan.none'); $('#scanActions').innerHTML = ''; }
}
window.addEventListener('hashchange', route);

/* 语言切换后重画当前页面 */
window.onLangChanged = () => {
  document.querySelectorAll('select[id$="Loc"]').forEach(s => { delete s.dataset.loaded; });
  updateWhoami();
  route();
};

/* ---------------- 库存看板 ---------------- */
async function loadDashboard() {
  const [s, st] = await Promise.all([api('/api/summary'), api('/api/stock?q=' + encodeURIComponent($('#stockSearch').value.trim()))]);
  if (s.ok) {
    $('#kpiProducts').textContent = s.data.products;
    $('#kpiQty').textContent = s.data.total_qty;
    $('#kpiLow').textContent = s.data.low_stock;
    $('#kpiToday').textContent = `${s.data.today_in} / ${s.data.today_out}`;
  }
  const tb = $('#stockTable tbody');
  if (!st.ok) { tb.innerHTML = ''; return; }
  tb.innerHTML = st.data.map(r => `
    <tr>
      <td data-label="SKU"><b>${esc(r.sku)}</b></td>
      <td data-label="${t('th.product')}">${esc(r.name)}</td>
      <td data-label="${t('th.location')}">${esc(r.location)}</td>
      <td class="num" data-label="${t('th.qty')}">${r.qty} ${esc(unitLabel(r.unit))}</td>
      <td class="num" data-label="${t('th.safety')}">${r.safety_stock}</td>
      <td data-label="${t('th.status')}">${r.low ? `<span class="badge low">${t('badge.low')}</span>` : `<span class="badge ok">${t('badge.normal')}</span>`}</td>
      <td data-label="${t('th.updated')}">${esc((r.updated_at || '').slice(0, 16))}</td>
      <td data-label="QR"><img class="qr-thumb" src="/qr/${encodeURIComponent(r.sku)}.png" width="34" height="34" alt="QR" onclick="openQr('${esc(r.sku)}','${esc(r.name)}')"></td>
    </tr>`).join('') || `<tr><td colspan="8" style="color:#6b7a89">${t('empty.stock')}</td></tr>`;
}
$('#stockSearch')?.addEventListener('input', debounce(loadDashboard, 250));

/* ---------------- 商品管理 ---------------- */
let SPU_OPEN = {};

async function loadProducts() {
  const r = await api('/api/spus?q=' + encodeURIComponent(($('#productSearch')?.value || '').trim()));
  const tb = $('#styleTable tbody');
  if (!r.ok) { tb.innerHTML = ''; return; }
  tb.innerHTML = r.data.map(sp => {
    const colors = (sp.colors || '').split(',').filter(Boolean).length;
    const sizes = (sp.sizes || '').split(',').filter(Boolean).length;
    const desc = (colors || sizes)
      ? `${colors ? colors + t('style.colorUnit') : ''}${colors && sizes ? ' · ' : ''}${sizes ? sizes + t('style.sizeUnit') : ''}`
      : t('style.single');
    const low = sp.low_count ? `<span class="badge low">${sp.low_count}</span>` : '<span class="badge ok">0</span>';
    const supplier = sp.supplier_name
      ? `<span title="${esc(sp.supplier_contact || '')}">${esc(sp.supplier_name)}${sp.supplier_contact ? '<br><small style="color:#6b7a89">' + esc(sp.supplier_contact) + '</small>' : ''}</span>`
      : '<span style="color:#98a6b5">-</span>';
    return `
    <tr class="spu-row" data-spu="${sp.id}">
      <td data-label="SPU"><b>${esc(sp.code)}</b></td>
      <td data-label="${t('th.product')}">${esc(sp.name)}${sp.needs_review ? ` <span class="badge review">${t('badge.review')}</span>` : ''}</td>
      <td data-label="${t('th.category')}">${esc(sp.category || '-')}</td>
      <td data-label="${t('th.brand')}">${esc(sp.brand || '-')}</td>
      <td data-label="${t('th.supplier')}">${supplier}</td>
      <td class="num" data-label="${t('th.variants')}">${sp.variant_count}</td>
      <td class="num" data-label="${t('th.total')}">${sp.total_qty}</td>
      <td class="num" data-label="${t('th.low')}">${low}</td>
      <td data-label="${t('th.colorsizes')}">${desc}</td>
      <td data-label="${t('th.actions')}">
        <button class="btn ghost mini" onclick="toggleSpu(${sp.id})">${SPU_OPEN[sp.id] ? t('btn.collapse') : t('btn.variants')}</button>
        ${isAdmin() ? `
        <button class="btn ghost mini" onclick="addVariants(${sp.id},'${esc(sp.name)}')">${t('btn.addVariant')}</button>
        <button class="btn ghost mini" onclick="editStyle(${sp.id})">${t('btn.edit')}</button>
        <button class="btn ghost mini danger" onclick="deleteStyle(${sp.id},'${esc(sp.code)}')">${t('btn.del')}</button>` : ''}
      </td>
    </tr>
    <tr class="var-wrap ${SPU_OPEN[sp.id] ? '' : 'hidden'}" data-wrap="${sp.id}"><td colspan="10"></td></tr>`;
  }).join('') || `<tr><td colspan="10" style="color:#6b7a89">${t('style.empty')}</td></tr>`;

  Object.keys(SPU_OPEN).forEach(id => { if (SPU_OPEN[id]) toggleSpu(Number(id), true); });
}

async function renderVariants(spuId) {
  const wrap = document.querySelector(`.var-wrap[data-wrap="${spuId}"] td`);
  if (!wrap) return;
  wrap.innerHTML = '<div style="padding:10px;color:#6b7a89;font-size:13px">加载中…</div>';
  const r = await api('/api/spus/' + spuId);
  if (!r.ok) { wrap.innerHTML = ''; return; }
  const v = r.data.variants || [];
  wrap.innerHTML = `
    <div class="var-box">
      <table class="var-table">
        <thead><tr><th>SKU</th><th>${t('th.color')}</th><th>${t('th.size')}</th><th>${t('th.barcode')}</th>
          <th class="num">${t('th.stock')}</th><th>${t('th.locs')}</th><th>${t('th.actions')}</th></tr></thead>
        <tbody>${v.map(p => `
          <tr>
            <td data-label="SKU"><b>${esc(p.sku)}</b></td>
            <td data-label="${t('th.color')}">${esc(p.color || '-')}</td>
            <td data-label="${t('th.size')}">${esc(p.size || '-')}</td>
            <td data-label="条码">${p.barcode
              ? `<span class="bc">${esc(p.barcode)}</span>`
              : `<span class="bc miss">${t('bc.missing')}</span>${isAdmin()
                  ? ` <button class="linkbtn mini" onclick="bindBarcode(${p.id},'${esc(p.sku)}')">${t('bc.bind')}</button>` : ''}`}</td>
            <td class="num" data-label="库存">${p.total_qty}</td>
            <td data-label="库位">${(p.locs || []).map(l => esc(l.location) + ':' + l.qty).join(' · ') || '-'}</td>
            <td data-label="操作">
              <button class="btn ghost mini" onclick="openQr('${esc(p.sku)}','${esc(p.name)}')">${t('btn.qr')}</button>
              ${isAdmin() ? `
              <button class="btn ghost mini" onclick="openAdjust(${p.id})">${t('btn.adjust')}</button>
              <button class="btn ghost mini" onclick="editProduct(${p.id})">${t('btn.edit')}</button>
              <button class="btn ghost mini danger" onclick="deleteProduct(${p.id},'${esc(p.sku)}')">${t('btn.del')}</button>` : ''}
            </td>
          </tr>`).join('') || `<tr><td colspan="7" style="color:#6b7a89">${t('style.noVariants')}</td></tr>`}
        </tbody>
      </table>
    </div>`;
  PROD_CACHE = PROD_CACHE || {};
  v.forEach(p => { PROD_CACHE[p.id] = p; });
}

function toggleSpu(id, silent) {
  const wrap = document.querySelector(`.var-wrap[data-wrap="${id}"]`);
  if (!wrap) return;
  const open = wrap.classList.contains('hidden');
  if (!silent) SPU_OPEN[id] = open ? 1 : 0;
  if (open) { wrap.classList.remove('hidden'); renderVariants(id); }
  else wrap.classList.add('hidden');
  const btn = document.querySelector(`.spu-row[data-spu="${id}"] .btn.ghost.mini`);
  if (btn) btn.textContent = open ? t('btn.collapse') : t('btn.variants');
}

/* ---------- 规格清单（一行 = 颜色 + 尺码 + 数量） ---------- */
const STD_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'XXXXL'];

/* 尺码：可手打任意值（28 / 29 / 均码 / 5XL），下拉只是快捷候选 */
const NUM_SIZES = ['26', '27', '28', '29', '30', '31', '32', '33', '34', '36', '38', '40'];

function fillSizeList(extra = []) {
  const box = $('#sizeList');
  if (!box) return;
  const all = [...new Set([...STD_SIZES, ...NUM_SIZES, ...extra.filter(Boolean)])];
  box.innerHTML = all.map(z => `<option value="${esc(z)}"></option>`).join('');
}

function addSpecRow(color = '', size = '', qty = 0) {
  const box = $('#vRows');
  const row = document.createElement('div');
  row.className = 'vrow';
  row.innerHTML = `
    <input class="v-color" list="colorList" value="${esc(color)}" placeholder="${t('form.colorPh1')}">
    <input class="v-size" list="sizeList" value="${esc(size)}" placeholder="${t('form.sizePh1')}">
    <input class="v-qty" type="number" min="0" step="1" value="${Number(qty) || 0}">
    <button type="button" class="v-del" title="${t('btn.del')}">✕</button>`;
  box.appendChild(row);
  row.querySelector('.v-size').oninput = updateMatrixTip;
  row.querySelector('.v-color').oninput = updateMatrixTip;
  row.querySelector('.v-qty').oninput = updateMatrixTip;
  row.querySelector('.v-del').onclick = () => {
    row.remove();
    if (!$('#vRows').children.length) addSpecRow();
    updateMatrixTip();
  };
  updateMatrixTip();
  return row;
}

/** 当前清单里有效的规格（去重） */
function splitMulti(v) {
  return String(v || '')
    .split(/[,，、\/;；]+/)
    .map(x => x.trim())
    .filter(Boolean);
}

/** 一行 = 一组颜色 × 一组尺码 × 每个组合的数量；多个用逗号分隔 */
function specPairs() {
  const out = [];
  const seen = new Set();
  document.querySelectorAll('#vRows .vrow').forEach(row => {
    const c = row.querySelector('.v-color').value.trim();
    const zs = row.querySelector('.v-size').value.trim();
    const qty = Math.max(0, parseInt(row.querySelector('.v-qty').value || '0', 10) || 0);
    if (!c && !zs) return;
    const key = c + '|' + zs;
    if (seen.has(key)) return;      // 同一款里同一个色码只建一次
    seen.add(key);
    out.push({ color: c, size: zs, qty });
  });
  return out;
}

function updateMatrixTip() {
  const pairs = specPairs();
  const n = pairs.length;
  if (!n) { $('#matrixTip').textContent = t('style.willEmpty'); return; }
  const qs = [...new Set(pairs.map(p => p.qty))];
  const label = (p) => [p.color, p.size].filter(Boolean).join('/');
  if (qs.length === 1) {
    const sample = pairs.slice(0, 3).map(label).join('、');
    $('#matrixTip').textContent = t('style.willCreateN', {
      n, qty: qs[0], sample, more: n > 3 ? '…' : '',
    });
  } else {
    const sample = pairs.slice(0, 4).map(p => `${label(p)} ${p.qty}`).join('、');
    $('#matrixTip').textContent = t('style.willCreateMix', { n, sample, more: n > 4 ? '…' : '' });
  }
}
function resetSpecRows() {
  $('#vRows').innerHTML = '';
  addSpecRow();
  updateMatrixTip();
}

/* ---------- 删除款式 ---------- */
async function deleteStyle(spuId, code) {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnly'), 'err');
  if (!confirm(t('confirm.delStyle').replace('{code}', code))) return;
  const r = await api('/api/spus/' + spuId, { method: 'DELETE' });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message || t('style.deleted'));
  loadProducts();
  loadDashboard();
}

/* ---------- 编辑款式（名称/分类/品牌/供应商） ---------- */
async function editStyle(spuId) {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnlyEdit'), 'err');
  const r = await api('/api/spus/' + spuId);
  if (!r.ok) return toast(r.error || t('toast.loading'), 'err');
  const sp = r.data.spu || r.data;
  const f = $('#editStyleForm');
  f.reset();
  f.elements.id.value = spuId;
  f.elements.name.value = sp.name || '';
  f.elements.category.value = sp.category || '';
  f.elements.brand.value = sp.brand || '';
  f.elements.supplier_name.value = sp.supplier_name || '';
  f.elements.supplier_contact.value = sp.supplier_contact || '';
  f.elements.unit.value = sp.unit || '件';
  $('#editStyleTitle').textContent = t('modal.editStyle') + ' · ' + sp.code;
  $('#editStyleModal').classList.remove('hidden');
}
$('#editStyleCancel').addEventListener('click', () => $('#editStyleModal').classList.add('hidden'));
$('#editStyleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const r = await api('/api/spus/' + f.elements.id.value, { method: 'PUT', body: {
    name: f.elements.name.value.trim(),
    category: f.elements.category.value.trim(),
    brand: f.elements.brand.value.trim(),
    supplier_name: f.elements.supplier_name.value.trim(),
    supplier_contact: f.elements.supplier_contact.value.trim(),
    unit: f.elements.unit.value.trim(),
  } });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message || t('toast.saved'));
  $('#editStyleModal').classList.add('hidden');
  loadProducts();
});

/* ---------- 新增/追加规格 ---------- */
async function openStyleModal(spuId, spuName) {
  const f = $('#styleForm');
  f.reset();
  f.elements.spu_id.value = spuId || '';
  f.elements.name.value = spuName || '';
  f.elements.name.readOnly = !!spuId;
  $('#styleModalTitle').textContent = spuId ? `${spuName} · ${t('btn.addVariant')}` : t('modal.newStyle');
  fillLocations('#styleForm select[name="location"]');
  $('#vChips').innerHTML = '';
  resetSpecRows();
  $('#styleModal').classList.remove('hidden');
  if (!spuId) { $('#colorList').innerHTML = ''; fillSizeList(); return; }

  const r = await api('/api/spus/' + spuId);
  if (!r.ok) return;
  const v = r.data.variants || [];
  const colors = [...new Set(v.map(x => x.color).filter(Boolean))];
  fillSizeList(v.map(x => x.size));
  $('#colorList').innerHTML = colors.map(c => `<option value="${esc(c)}"></option>`).join('');
  $('#vChips').innerHTML =
    `<span class="chip-label">${t('style.haveColors')}</span>` +
    (colors.map(c => `<button type="button" class="chip" data-color="${esc(c)}">${esc(c)}</button>`).join('') || '<span class="chip-label">-</span>') +
    `<span class="chip-label" style="width:100%;margin-top:6px">${t('style.chipHint2').replace('{n}', v.length)}</span>`;
  $('#vChips').onclick = (e) => {
    const el = e.target.closest('.chip[data-color]');
    if (!el) return;
    // 点已有颜色 → 往当前最后一行填色（没有就新开一行）
    const rows = document.querySelectorAll('#vRows .vrow');
    const last = rows[rows.length - 1];
    const box = last ? last.querySelector('.v-color') : null;
    if (box) {
      const cur = box.value.trim();
      const has = splitMulti(cur).includes(el.dataset.color);
      if (!has) box.value = cur ? cur + ', ' + el.dataset.color : el.dataset.color;
      box.dispatchEvent(new Event('input'));
    } else {
      addSpecRow(el.dataset.color);
    }
  };
}

function addVariants(spuId, name) {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnly'), 'err');
  openStyleModal(spuId, name);
}
$('#productSearch')?.addEventListener('input', debounce(loadProducts, 250));

$('#addProductBtn').addEventListener('click', () => {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnly'), 'err');
  openStyleModal(null, '');
});
$('#styleCancel').addEventListener('click', () => $('#styleModal').classList.add('hidden'));
$('#addRowBtn').addEventListener('click', () => addSpecRow());
$('#styleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const pairs = specPairs();
  if (!pairs.length) return toast(t('style.needOneSpec'), 'err');
  const location = f.elements.location.value;
  const safety = Number(f.elements.safety_stock.value || 0);
  let spuId = f.elements.spu_id.value;

  if (!spuId) {
    const r1 = await api('/api/spus', { method: 'POST', body: {
      name: f.elements.name.value.trim(),
      category: f.elements.category.value.trim(),
      brand: f.elements.brand.value.trim(),
      supplier_name: f.elements.supplier_name.value.trim(),
      supplier_contact: f.elements.supplier_contact.value.trim(),
      unit: f.elements.unit.value.trim() || '件',
    } });
    if (!r1.ok) return toast(r1.error, 'err');
    spuId = r1.data.id;
  }

  const r2 = await api(`/api/spus/${spuId}/variants`, { method: 'POST', body: {
    pairs: pairs.map(p => ({ color: p.color, size: p.size, qty: p.qty,
                             safety_stock: safety, location })),
  } });
  if (!r2.ok) return toast(r2.error, 'err');
  toast(r2.message || t('toast.saved'));
  $('#styleModal').classList.add('hidden');
  f.reset();
  loadProducts();
  loadDashboard();
});


function editProduct(id) {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnlyEdit'), 'err');
  const p = PROD_CACHE[id];
  if (!p) return toast(t('toast.loading'), 'err');
  const f = $('#editProductForm');
  f.reset();
  f.elements.id.value = id;
  f.elements.name.value = p.name || '';
  f.elements.category.value = p.category || '';
  f.elements.unit.value = p.unit || '';
  f.elements.safety_stock.value = p.safety_stock;
  f.elements.barcode.value = p.barcode || '';
  f.elements.color.value = p.color || '';
  f.elements.size.value = p.size || '';
  $('#editProductTitle').textContent = t('modal.edit') + ' · ' + p.sku;
  $('#editProductModal').classList.remove('hidden');
}

$('#cancelEditProduct').addEventListener('click', () => $('#editProductModal').classList.add('hidden'));
$('#editProductForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const id = f.elements.id.value;
  const r = await api('/api/products/' + id, { method: 'PUT', body: {
    name: f.elements.name.value.trim(),
    category: f.elements.category.value.trim(),
    unit: f.elements.unit.value.trim(),
    safety_stock: f.elements.safety_stock.value,
    barcode: f.elements.barcode.value.trim(),
    color: f.elements.color.value.trim(),
    size: f.elements.size.value.trim()
  } });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message || t('toast.saved'));
  $('#editProductModal').classList.add('hidden');
  loadProducts();
  loadDashboard();
});

async function deleteProduct(id, sku) {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnly'), 'err');
  if (!confirm(t('confirm.del').replace('{sku}', sku))) return;
  const r = await api('/api/products/' + id, { method: 'DELETE' });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message);
  loadProducts();
  loadDashboard();
}

/* ---------------- SKU 搜索建议（按款号 / 款式名 / 颜色 / 尺码） ---------------- */
let sugTimer = null;
function bindSkuSuggest(inputSel, sugSel, hideEmpty) {
  const input = $(inputSel), box = $(sugSel);
  if (!input || !box) return;
  const run = () => {
    const q = input.value.trim();
    if (!q) { box.hidden = true; box.innerHTML = ''; return; }
    api('/api/products?q=' + encodeURIComponent(q)).then(r => {
      if (!r.ok) return;
      if (!r.data.length) {
        if (hideEmpty) { box.innerHTML = ''; box.hidden = true; return; }
        box.innerHTML = `<div class="sug-empty">${t('sug.none')}</div>`;
        box.hidden = false;
        return;
      }
      box.innerHTML = r.data.slice(0, 8).map(p => {
        const spec = [p.color, p.size].filter(Boolean).join(' / ');
        return `<div class="sug-item" data-sku="${esc(p.sku)}">
          <b>${esc(p.sku)}</b><span>${esc(p.name)}${spec ? ' · ' + esc(spec) : ''}</span>
          <span class="sug-qty">${p.total_qty}</span></div>`;
      }).join('');
      box.hidden = false;
      box.querySelectorAll('.sug-item').forEach(el => {
        el.addEventListener('mousedown', ev => {
          ev.preventDefault();
          input.value = el.dataset.sku;
          box.hidden = true;
          input.dispatchEvent(new Event('input'));
        });
      });
    });
  };
  input.addEventListener('input', () => { clearTimeout(sugTimer); sugTimer = setTimeout(run, 260); });
  input.addEventListener('focus', () => { if (input.value.trim()) run(); });
  document.addEventListener('click', ev => {
    if (ev.target !== input && !box.contains(ev.target)) box.hidden = true;
  });
}
bindSkuSuggest('#inSku', '#inSug', true);
bindSkuSuggest('#outSku', '#outSug');

/* ---------------- 库位 / 商品信息 ---------------- */
async function fillLocations(sel) {
  const el = $(sel);
  if (!el) return;
  if (!el.dataset.loaded) {
    const r = await api('/api/locations');
    if (r.ok) {
      el.innerHTML = r.data.map(l => {
        const desc = window.WMS_LANG === 'en' ? (l.description_en || l.description) : l.description;
        return `<option value="${esc(l.code)}">${esc(l.code)}${desc ? ' · ' + esc(desc) : ''}</option>`;
      }).join('');
      el.dataset.loaded = '1';
    }
  }
}

let lookupTimer = null;
function bindSkuLookup(inputSel, infoSel, locSel, type) {
  const input = $(inputSel);
  input.addEventListener('input', () => {
    clearTimeout(lookupTimer);
    lookupTimer = setTimeout(() => lookupProduct(input.value.trim(), infoSel, locSel, inputSel), 300);
  });
}
async function lookupProduct(sku, infoSel, locSel, inputSel) {
  const info = $(infoSel);
  if (!sku) { info.innerHTML = ''; info.hidden = true; return null; }
  const r = await api('/api/product?sku=' + encodeURIComponent(sku));
  if (!r.ok) {
    const isBarcode = /^\d{8,14}$/.test(sku);
    info.hidden = false;
    info.innerHTML = `<span style="color:#b91c1c">${esc(r.error)}</span>` +
      (isBarcode
        ? `<div style="color:#6b7a89;margin-top:6px">${esc(t('msg.barcodeHint', { code: sku }))}</div>
           <div style="margin-top:8px"><button type="button" class="btn ghost mini" onclick="openQuickCreate('${esc(sku)}')">${t('quick.open')}</button></div>`
        : '');
    return null;
  }
  const p = r.data;
  const inp = inputSel ? $(inputSel) : null;
  if (inp && inp.value.trim() !== p.sku) inp.value = p.sku;
  info.hidden = false;
  if (p.locs.length) {
    $(locSel).innerHTML = p.locs.map(l => `<option value="${esc(l.location)}">${esc(l.location)} (${l.qty})</option>`).join('');
  }
  info.innerHTML = `
    <div class="checkline"><span>${t('check.product')}</span><b>${esc(p.name)}</b></div>
    <div class="checkline"><span>SKU</span><b>${esc(p.sku)}</b></div>
    <div class="checkline"><span>${t('check.total')}</span><b>${p.total_qty} ${esc(unitLabel(p.unit))}</b>${p.low ? ` <span class="badge low">${t('badge.low')}</span>` : ''}</div>
    <div class="checkline"><span>${t('check.locs')}</span><b>${p.locs.map(l => esc(l.location) + ':' + l.qty).join(' · ') || t('check.none')}</b></div>`;
  return p;
}

/* ---------------- 入库 / 出库 ---------------- */
function loadRecent(type) {
  const tbody = $(type === 'inbound' ? '#recentInbound tbody' : '#recentOutbound tbody');
  api('/api/movements?type=' + type + '&limit=8').then(r => {
    if (!r.ok) return;
    tbody.innerHTML = r.data.map(m => `
      <tr><td data-label="${t('th.time')}">${esc(m.created_at.slice(5, 16))}</td><td data-label="SKU"><b>${esc(m.sku)}</b> ${esc(m.name)}</td>
      <td class="num" data-label="${t('th.qty')}">${m.type === 'inbound' ? '+' : (m.type === 'adjust' ? '' : '-')}${m.type === 'adjust' && m.qty > 0 ? '+' : ''}${m.qty}</td><td data-label="${t('th.location')}">${esc(m.location)}</td></tr>`).join('')
      || `<tr><td colspan="4" style="color:#6b7a89">${t('empty.recent')}</td></tr>`;
  });
}

async function submitMove(form, type) {
  const sku = form.querySelector('[name=sku]').value.trim();
  const location = form.querySelector('[name=location]').value;
  const qty = form.querySelector('[name=qty]').value;
  const batchEl = form.querySelector('[name=batch]');
  const remarkEl = form.querySelector('[name=remark]');
  const extra = {};
  if (type === 'outbound' && isAdmin()) {
    extra.courier = ($('#outCourier') || {}).value || '';
    extra.tracking_no = ($('#outTracking') || {}).value || '';
  }
  const r = await api('/api/movements', {
    method: 'POST',
    body: Object.assign({ type, sku, location, qty, batch: batchEl ? batchEl.value : '', remark: remarkEl ? remarkEl.value : '' }, extra)
  });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message);
  form.querySelector('[name=qty]').value = type === 'inbound' ? 10 : 1;
  if (remarkEl) remarkEl.value = '';
  if (type === 'outbound' && $('#outTracking')) $('#outTracking').value = '';
  if (type === 'inbound') inLookup(sku);
  else lookupProduct(sku, '#outProductInfo', '#outLoc', '#outSku');
  loadRecent(type);
  loadDashboard();
}

$('#inboundForm').addEventListener('submit', e => { e.preventDefault(); submitMove(e.target, 'inbound'); });
$('#outboundForm').addEventListener('submit', e => { e.preventDefault(); submitMove(e.target, 'outbound'); });

bindSkuLookup('#outSku', '#outProductInfo', '#outLoc', 'outbound');

/* ---------------- 流水 ---------------- */
async function loadMovements() {
  const params = new URLSearchParams({
    type: $('#mvType').value,
    date: $('#mvDate').value,
    q: $('#mvSearch').value.trim(),
    limit: 200
  });
  const r = await api('/api/movements?' + params.toString());
  const tb = $('#mvTable tbody');
  if (!r.ok) { tb.innerHTML = ''; return; }
  tb.innerHTML = r.data.map(m => `
    <tr>
      <td data-label="${t('th.time')}">${esc(m.created_at)}</td>
      <td data-label="${t('th.type')}">${m.type === 'inbound'
        ? `<span class="badge in">${t('mv.in')}</span>`
        : (m.type === 'outbound'
           ? `<span class="badge out">${t('mv.out')}</span>`
           : `<span class="badge">${t('mv.adj')}</span>`)}</td>
      <td data-label="SKU"><b>${esc(m.sku)}</b></td>
      <td data-label="${t('th.product')}">${esc(m.name)}</td>
      <td data-label="${t('th.location')}">${esc(m.location)}</td>
      <td class="num" data-label="${t('th.qty')}">${m.type === 'inbound' ? '+' : '-'}${m.qty}</td>
      <td data-label="${t('th.batch')}">${esc(m.batch || '-')}</td>
      <td data-label="${t('th.operator')}">${esc(m.operator || '-')}</td>
      <td data-label="${t('th.ship')}">${m.tracking_no
        ? esc((m.courier || '') + ' ' + m.tracking_no)
        : '-'}</td>
      <td data-label="${t('th.remark')}" title="${esc(m.remark || '')}">${esc(m.remark || '-')}</td>
    </tr>`).join('') || `<tr><td colspan="10" style="color:#6b7a89">${t('empty.mv')}</td></tr>`;
}
$('#mvType').addEventListener('change', loadMovements);
$('#mvDate').addEventListener('change', loadMovements);
$('#mvSearch').addEventListener('input', debounce(loadMovements, 300));

/* ---------------- 用户管理 ---------------- */
const ROLE_LABEL = (r) => (r === 'admin' ? t('users.roleAdmin') : t('users.roleOperator'));

async function loadUsers() {
  if (!isAdmin()) return;
  const tb = document.querySelector('#userTable tbody');
  if (!tb) return;
  const r = await api('/api/users');
  if (!r.ok) { tb.innerHTML = ''; return; }
  tb.innerHTML = r.data.map(u => {
    const on = (u.status || 'active') === 'active';
    return `<tr>
      <td data-label="${t('users.colAccount')}"><b>${esc(u.username)}</b></td>
      <td data-label="${t('users.colName')}">${esc(u.name || '-')}</td>
      <td data-label="${t('users.colRole')}">${esc(ROLE_LABEL(u.role))}</td>
      <td data-label="${t('users.colStatus')}">${on
        ? `<span class="badge in">${t('users.statusActive')}</span>`
        : `<span class="badge out">${t('users.statusDisabled')}</span>`}</td>
      <td data-label="${t('users.colCreated')}">${esc(u.created_at || '-')}</td>
      <td data-label="${t('th.actions')}">
        <button class="btn ghost mini" onclick="openUserModal(${u.id})">${t('btn.edit')}</button>
        <button class="btn ghost mini" onclick="resetUserPw(${u.id},'${esc(u.username)}')">${t('users.resetPw')}</button>
        <button class="btn ghost mini ${on ? 'danger' : ''}" onclick="toggleUser(${u.id},'${on ? 'disabled' : 'active'}')">
          ${on ? t('users.disable') : t('users.enable')}</button>
      </td></tr>`;
  }).join('') || `<tr><td colspan="6" style="color:#6b7a89">-</td></tr>`;
}

let USERS_CACHE = [];
async function ensureUsers() {
  const r = await api('/api/users');
  USERS_CACHE = r.ok ? r.data : [];
  return USERS_CACHE;
}

window.openUserModal = async function (id) {
  await ensureUsers();
  const u = id ? USERS_CACHE.find(x => x.id === id) : null;
  $('#userEditId').value = u ? u.id : '';
  $('#userModalTitle').textContent = u ? `${t('btn.edit')} · ${u.username}` : t('users.add');
  $('#uUsername').value = u ? u.username : '';
  $('#uUsername').disabled = !!u;
  $('#uName').value = u ? (u.name || '') : '';
  $('#uRole').value = u ? u.role : 'operator';
  $('#uPassword').value = '';
  $('#uPwLabel').textContent = u ? t('users.initPw') : t('users.initPw');
  $('#userModal').classList.remove('hidden');
};

$('#addUserBtn')?.addEventListener('click', () => openUserModal(null));

$('#userSave')?.addEventListener('click', async () => {
  const id = $('#userEditId').value;
  const body = {
    username: $('#uUsername').value.trim(),
    name: $('#uName').value.trim(),
    role: $('#uRole').value,
    password: $('#uPassword').value,
  };
  let r;
  if (id) {
    if (!body.password) delete body.password;
    r = await api('/api/users/' + id, { method: 'PUT', body });
  } else {
    r = await api('/api/users', { method: 'POST', body });
  }
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message);
  $('#userModal').classList.add('hidden');
  loadUsers();
});

window.toggleUser = async function (id, status) {
  const r = await api('/api/users/' + id, { method: 'PUT', body: { status } });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message);
  loadUsers();
};

window.resetUserPw = async function (id, username) {
  const pw = window.prompt(`${username} 的新密码（至少 6 位）`);
  if (!pw) return;
  const r = await api('/api/users/' + id, { method: 'PUT', body: { password: pw } });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message);
};

$('#myPwdBtn')?.addEventListener('click', () => {
  $('#pwdOld').value = ''; $('#pwdNew').value = ''; $('#pwdNew2').value = '';
  $('#myPwdModal').classList.remove('hidden');
});

$('#pwdSave')?.addEventListener('click', async () => {
  const oldPw = $('#pwdOld').value, n1 = $('#pwdNew').value, n2 = $('#pwdNew2').value;
  if (n1 !== n2) return toast(t('users.pwDiff'), 'err');
  const r = await api('/api/me/password', { method: 'POST', body: { old: oldPw, new: n1 } });
  if (!r.ok) return toast(r.error, 'err');
  $('#myPwdModal').classList.add('hidden');
  toast(r.message);
});

/* ---------------- 扫码 ---------------- */
function secureCtxOk() {
  return window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
}

function scanFormats() {
  const F = window.Html5QrcodeSupportedFormats;
  if (!F) return undefined;
  return [F.QR_CODE, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E,
          F.CODE_128, F.CODE_39, F.ITF, F.CODE_93].filter(v => v !== undefined);
}

async function startInlineScanner(elId, onText) {
  const scanner = new Html5Qrcode(elId, {
    verbose: false,
    formatsToSupport: scanFormats(),
    // 一维码必须交给 ZXing：浏览器原生 BarcodeDetector 在多数手机上只认二维码，
    // 打开它会让 EAN-13 / UPC 永远解不出来
    experimentalFeatures: { useBarCodeDetectorIfSupported: false },
  });
  await scanner.start(
    { facingMode: 'environment' },
    {
      fps: 15,
      // 宽扁取景框：宽度留 92%，高度只留中间一条 → 解码面小、速度快，一维码就是横条
      qrbox: (w, h) => ({ width: Math.round(w * 0.92), height: Math.round(Math.min(h * 0.32, 220)) }),
      videoConstraints: {
        facingMode: 'environment',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        advanced: [{ focusMode: 'continuous' }],
      },
      disableFlip: true,
    },
    (text) => { onText(text, scanner); },
    () => {}
  );
  // 手机能开就开一点变焦：条码在画面里更大，一维码更好认
  try {
    const video = document.querySelector('#' + elId + ' video');
    const track = video && video.srcObject && video.srcObject.getVideoTracks()[0];
    const caps = track && track.getCapabilities ? track.getCapabilities() : null;
    if (caps && caps.zoom && caps.zoom.max > caps.zoom.min) {
      const z = Math.min(caps.zoom.max, Math.max(caps.zoom.min + 0.5, 2));
      await track.applyConstraints({ advanced: [{ zoom: z }] });
    }
  } catch (e) { /* 不支持就算了 */ }
  return scanner;
}

/** 相机认不出时：拍一张 / 从相册选一张，用 ZXing 认图（一维码最常用这招） */
async function scanFromImageFile(file, onText) {
  let box = document.getElementById('fileScanBox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'fileScanBox';
    box.style.cssText = 'position:fixed;left:-9999px;top:0;width:360px;height:240px;overflow:hidden';
    document.body.appendChild(box);
  }
  const sc = new Html5Qrcode('fileScanBox', { verbose: false, formatsToSupport: scanFormats() });
  const r = await sc.scanFileV2(file, false);
  return r.decodedText;
}

/** 条码 / SKU 兜底输入框（相机认不出来时用） */
function scanManualRow(onDone) {
  return `<div class="row" style="margin-top:10px">
      <input id="ovManual" autocomplete="off" placeholder="${t('scan.manual')}">
      <button type="button" class="btn ghost" id="ovManualGo">确定</button>
    </div>`;
}
function bindManualRow(overlay, onDone) {
  const inp = $('#ovManual', overlay), go = $('#ovManualGo', overlay);
  if (!inp || !go) return;
  const fire = () => {
    const v = inp.value.trim();
    if (!v) return;
    onDone(v);
  };
  go.addEventListener('click', fire);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fire(); } });
}

function stopScanner(scanner) {
  if (!scanner) return Promise.resolve();
  return scanner.stop().then(() => scanner.clear()).catch(() => {});
}

/* 表单里的「扫码」按钮：弹出浮层相机 */
$$('[data-scan]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!secureCtxOk()) return toast(t('toast.secure'), 'err');
    const overlay = document.createElement('div');
    overlay.className = 'modal';
    overlay.innerHTML = `
      <div class="modal-card" style="max-width:460px">
        <h3>${t('scan.modalTitle')}</h3>
        <div id="ovReader" style="width:100%;min-height:240px;border-radius:12px;overflow:hidden;background:#000"></div>
        <p class="hint">${t('scan.modalTip')}</p>
        ${scanManualRow()}
        <div class="row" style="margin-top:8px">
          <label class="btn ghost" style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">
            ${t('scan.pick')}<input type="file" id="ovPick" accept="image/*" capture="environment" hidden>
          </label>
          <button class="btn ghost" id="ovClose">${t('btn.close')}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    let scanner = null;
    const close = async () => { await stopScanner(scanner); overlay.remove(); };
    $('#ovClose', overlay).addEventListener('click', close);
    const accept = async (text) => {
      await close();
      const input = $('#' + btn.dataset.scan);
      input.value = text.trim();
      toast(t('toast.scanned') + text);
      if (btn.dataset.scan === 'inSku') inLookup(text.trim());
      else lookupProduct(text.trim(), '#outProductInfo', '#outLoc', '#outSku');
    };
    bindManualRow(overlay, accept);
    const pick = $('#ovPick', overlay);
    if (pick) pick.addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const text = await scanFromImageFile(f);
        await accept(text);
      } catch (err) {
        toast(t('scan.noCode'), 'err');
      }
    });
    startInlineScanner('ovReader', accept).then(s => { scanner = s; }).catch(err => {
      overlay.remove();
      toast(t('toast.camFail') + (err && err.message ? err.message : err), 'err');
    });
  });
});

/* 扫码作业页 */
let pageScanner = null;
$('#startScan').addEventListener('click', async () => {
  if (!secureCtxOk()) return toast(t('toast.secure'), 'err');
  const box = $('#reader');
  box.innerHTML = '';
  $('#startScan').disabled = true;
  $('#stopScan').disabled = false;
  try {
    pageScanner = await startInlineScanner('reader', async (text) => {
      $('#stopScan').disabled = true;
      $('#startScan').disabled = false;
      await stopScanner(pageScanner);
      pageScanner = null;
      handleScanResult(text.trim());
    });
  } catch (err) {
    $('#startScan').disabled = false;
    $('#stopScan').disabled = true;
    toast(t('toast.camFail') + (err && err.message ? err.message : err), 'err');
  }
});
$('#stopScan').addEventListener('click', async () => {
  await stopScanner(pageScanner);
  pageScanner = null;
  $('#startScan').disabled = false;
  $('#stopScan').disabled = true;
});
window.addEventListener('hashchange', () => { if (pageScanner) { stopScanner(pageScanner); pageScanner = null; } });

async function handleScanResult(text) {
  const r = await api('/api/product?sku=' + encodeURIComponent(text));
  if (!r.ok) {
    const isBarcode = /^\d{8,14}$/.test(text);
    $('#scanResult').innerHTML = `<b>${t('check.content')}：</b>${esc(text)}<br><span style="color:#b91c1c">${esc(r.error)}</span>` +
      (isBarcode ? `<div style="color:#6b7a89;margin-top:8px">${esc(t('quick.scanTip'))}</div>` : '');
    $('#scanActions').innerHTML = isBarcode
      ? `<button class="btn primary" onclick="openQuickCreate('${esc(text)}')">${t('quick.open')}</button>`
      : '';
    return;
  }
  const p = r.data;
  $('#scanResult').innerHTML = `
    <div class="checkline"><span>${t('check.content')}</span><b>${esc(text)}</b></div>
    <div class="checkline"><span>${t('check.product')}</span><b>${esc(p.name)}</b></div>
    <div class="checkline"><span>${t('check.total')}</span><b>${p.total_qty} ${esc(unitLabel(p.unit))}</b>${p.low ? ` <span class="badge low">${t('badge.low')}</span>` : ''}</div>
    <div class="checkline"><span>${t('check.locs')}</span><b>${p.locs.map(l => esc(l.location) + ':' + l.qty).join(' · ') || t('check.none')}</b></div>`;
  $('#scanActions').innerHTML = `
    <button class="btn primary" onclick="goMove('inbound','${esc(p.sku)}')">${t('scan.toIn')}</button>
    <button class="btn ghost" onclick="goMove('outbound','${esc(p.sku)}')">${t('scan.toOut')}</button>`;
}

function goMove(type, sku) {
  if (type === 'inbound') {
    location.hash = '#inbound';
    $('#inSku').value = sku;
    inLookup(sku);
  } else {
    location.hash = '#outbound';
    $('#outSku').value = sku;
    lookupProduct(sku, '#outProductInfo', '#outLoc', '#outSku');
  }
}

/* ---------------- 启动 ---------------- */
function debounce(fn, ms) { let t2; return (...a) => { clearTimeout(t2); t2 = setTimeout(() => fn(...a), ms); }; }

(async function boot() {
  document.cookie = 'lang=' + window.WMS_LANG + ';path=/;max-age=31536000';
  applyI18n();
  api('/api/setup').then(r => {
    const box = document.getElementById('demoHint');
    if (box && r.ok && !r.demo) box.classList.add('hidden');
    if (box && r.ok && r.demo) box.classList.remove('hidden');
  });
  const me = await api('/api/me');
  if (me.ok) showApp(me.user); else showLogin();
})();


/* ---------------- 入库：一个输入框 → 外箱清单 / 单品填数量 / 现场建档 ---------------- */
let IN_MODE = 'none';       // none | stock | carton | new
let IN_STYLES = [];
let IN_LOCK_SPU = null;
let inLookupTimer = null;
let IN_ROWS = [];          // 建档明细：[{color,size,qty}]

function inRowHtml(r, i) {
  return `<div class="vrow" data-i="${i}">
    <input class="r-color" list="colorList" value="${esc(r.color)}" placeholder="${t('form.colorPh1')}">
    <input class="r-size" list="sizeList" value="${esc(r.size)}" placeholder="${t('form.sizePh1')}">
    <input class="r-qty" type="number" min="0" step="1" value="${Number(r.qty) || 0}">
    <button type="button" class="v-del" title="${t('btn.del')}">✕</button>
  </div>`;
}

function renderInRows() {
  const box = $('#inRows');
  box.innerHTML = IN_ROWS.map((r, i) => inRowHtml(r, i)).join('');
  box.querySelectorAll('.vrow').forEach((el, i) => {
    el.querySelector('.r-color').addEventListener('input', e => { IN_ROWS[i].color = e.target.value; inNewTip(); });
    el.querySelector('.r-size').addEventListener('input', e => { IN_ROWS[i].size = e.target.value; inNewTip(); });
    el.querySelector('.r-qty').addEventListener('input', e => { IN_ROWS[i].qty = parseInt(e.target.value || '0', 10) || 0; inNewTip(); });
    el.querySelector('.v-del').addEventListener('click', () => {
      IN_ROWS.splice(i, 1);
      if (!IN_ROWS.length) IN_ROWS.push({ color: '', size: '', qty: 0 });
      renderInRows();
      inNewTip();
    });
  });
  inNewTip();
}

function inPairs() {
  const seen = new Set();
  return IN_ROWS.map(r => ({
    color: (r.color || '').trim(), size: (r.size || '').trim(), qty: Math.max(0, Number(r.qty) || 0),
  })).filter(p => {
    if (!p.color && !p.size) return false;
    const k = p.color + '|' + p.size;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function inNewTip() {
  const pairs = inPairs().filter(p => p.qty > 0);
  const tip = $('#inNewTip');
  if (!pairs.length) { tip.textContent = t('style.willEmpty'); return; }
  const n = pairs.length;
  const total = pairs.reduce((a, p) => a + p.qty, 0);
  const sample = pairs.slice(0, 4).map(p => [p.color, p.size].filter(Boolean).join('/') + ' ' + p.qty).join('、');
  tip.textContent = t('ias.preview', { n, qty: total }) + '：' + sample + (n > 4 ? '…' : '');
}

function inShow(mode) {
  IN_MODE = mode;
  $('#inStockBox').classList.toggle('hidden', mode !== 'stock');
  $('#inCartonBox').classList.toggle('hidden', mode !== 'carton');
  $('#inNewBox').classList.toggle('hidden', mode !== 'new');
}

async function loadStyleOptions() {
  if (!IN_STYLES.length) {
    const r = await api('/api/spus');
    IN_STYLES = r.ok ? r.data : [];
  }
  const sel = $('#inStyleSel');
  if (IN_LOCK_SPU) {
    const x = IN_STYLES.find(v => v.id === IN_LOCK_SPU);
    sel.innerHTML = `<option value="${IN_LOCK_SPU}">${esc(x ? x.code + ' · ' + x.name : IN_LOCK_SPU)}</option>`;
    sel.disabled = true;
    $('#inStyleNameWrap').classList.add('hidden');
  } else {
    sel.disabled = false;
    sel.innerHTML = `<option value="">${t('ias.newStyle')}</option>` +
      IN_STYLES.map(x => `<option value="${x.id}">${esc(x.code)} · ${esc(x.name)}</option>`).join('');
    $('#inStyleNameWrap').classList.remove('hidden');
  }
}

async function openInNew(code, lockedSpu) {
  IN_LOCK_SPU = lockedSpu || null;
  await fillLocations('#inNewLoc');
  await loadStyleOptions();
  fillSizeList();
  IN_ROWS = [{ color: '', size: '', qty: 10 }];
  renderInRows();
  // 原样留住用户输入的码（6 位短码也要留），只有明显是 SKU/款号时才留空
  $('#inNewBarcode').value = code && !/^(SPU|SKU)/i.test(code) ? code : '';
  $('#inNewBarcode').closest('label').classList.toggle('hidden', !!IN_LOCK_SPU);
  $('#inNewTitle').textContent = IN_LOCK_SPU ? t('new.titleAdd') : t('new.title', { code: code || '-' });
  inShow('new');
}

/* 外箱清单：一箱多色码，数量各自不同 */
async function openInCarton(d) {
  $('#inCartonInfo').dataset.barcode = d.barcode;
  $('#inCartonInfo').innerHTML = `
    <div class="checkline"><span>${t('in.carton')}</span><b>${esc(d.barcode)}</b></div>
    <div class="checkline"><span>${t('th.product')}</span><b>${esc(d.spu_name || d.name || '-')}</b></div>
    <div class="checkline"><span>${t('in.cartonTotal')}</span><b>${d.total_qty} ${t('in.pcs')}</b></div>`;
  await fillLocations('#inCartonLoc');
  $('#inCartonRows').innerHTML = d.items.map((it, i) => `
    <div class="crow" data-i="${i}" data-sku="${esc(it.sku)}">
      <span>${esc(it.color || '-')}</span>
      <span>${esc(it.size || '-')}</span>
      <input class="c-qty" type="number" min="0" step="1" value="${it.carton_qty || 0}">
      <span class="muted">${it.total_qty}</span>
    </div>`).join('');
  inShow('carton');
}

$('#inCartonSave')?.addEventListener('click', async () => {
  const items = [...document.querySelectorAll('#inCartonRows .crow')].map(el => ({
    sku: el.dataset.sku, qty: parseInt(el.querySelector('.c-qty').value || '0', 10) || 0,
  })).filter(x => x.qty > 0);
  if (!items.length) return toast(t('ias.needAny'), 'err');
  const btn = $('#inCartonSave');
  btn.disabled = true;
  try {
    const r = await api('/api/carton/inbound', {
      method: 'POST',
      body: { barcode: $('#inCartonInfo').dataset.barcode || '', location: $('#inCartonLoc').value, items },
    });
    if (!r.ok) return toast(r.error, 'err');
    toast(r.message);
    $('#inSku').value = '';
    inShow('none');
    loadRecent('inbound');
    loadDashboard();
    loadProducts();
  } finally { btn.disabled = false; }
});

async function inLookup(sku) {
  sku = (sku || '').trim();
  if (!sku) { inShow('none'); IN_LOCK_SPU = null; return; }
  // 先当外箱条码查（一个码对应一箱多个色码）
  const c = await api('/api/carton?barcode=' + encodeURIComponent(sku));
  if (c.ok && c.data.items.length) { IN_LOCK_SPU = null; openInCarton(c.data); return; }
  const r = await api('/api/product?sku=' + encodeURIComponent(sku));
  if (!r.ok) { openInNew(sku, null); return; }
  const p = r.data;
  IN_LOCK_SPU = null;
  $('#inProductInfo').innerHTML = `
    <div class="checkline"><span>${t('check.product')}</span><b>${esc(p.name)}${p.color || p.size ? ' · ' + esc([p.color, p.size].filter(Boolean).join(' / ')) : ''}</b></div>
    <div class="checkline"><span>SKU</span><b>${esc(p.sku)}</b></div>
    <div class="checkline"><span>${t('check.total')}</span><b>${p.total_qty} ${esc(unitLabel(p.unit))}</b>${p.low ? ` <span class="badge low">${t('badge.low')}</span>` : ''}</div>
    <div class="checkline"><span>${t('check.locs')}</span><b>${p.locs.map(l => esc(l.location) + ':' + l.qty).join(' · ') || t('check.none')}</b></div>`;
  if (p.locs.length) {
    $('#inLoc').innerHTML = p.locs.map(l => `<option value="${esc(l.location)}">${esc(l.location)} (${l.qty})</option>`).join('');
  } else {
    await fillLocations('#inLoc');
  }
  $('#inSku').value = p.sku;
  if ($('#inSug')) { $('#inSug').hidden = true; $('#inSug').innerHTML = ''; }
  inShow('stock');
}

// 打字时只出候选（下方建议条），不自动展开建档，免得还没输完就跳走
$('#inQueryBtn')?.addEventListener('click', () => {
  const v = $('#inSku').value.trim();
  if (!v) return toast(t('toast.needCode'), 'err');
  inLookup(v);
});
$('#inSku')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); clearTimeout(inLookupTimer); inLookup(e.target.value); }
});
$('#inAddRow')?.addEventListener('click', () => {
  IN_ROWS.push({ color: '', size: '', qty: 0 });
  renderInRows();
  const rows = document.querySelectorAll('#inRows .r-color');
  if (rows.length) rows[rows.length - 1].focus();
});
$('#inAddVariantBtn')?.addEventListener('click', async () => {
  const r = await api('/api/product?sku=' + encodeURIComponent($('#inSku').value.trim()));
  if (!r.ok) return toast(r.error, 'err');
  if (!r.data.spu_id) return toast(t('toast.noStyle'), 'err');
  openInNew('', r.data.spu_id);
});
$('#inStyleSel')?.addEventListener('change', () => {
  $('#inStyleNameWrap').classList.toggle('hidden', !!$('#inStyleSel').value);
});
$('#inNewCancel')?.addEventListener('click', () => { inShow('none'); IN_LOCK_SPU = null; });

$('#inNewSave')?.addEventListener('click', async () => {
  const pairs = inPairs().filter(p => p.qty > 0);
  const selVal = $('#inStyleSel').value;
  const name = $('#inStyleName').value.trim();
  const barcode = $('#inNewBarcode').value.trim();
  if (!selVal && !name) return toast(t('ias.needStyle'), 'err');
  if (!pairs.length) return toast(t('ias.needAny'), 'err');
  const btn = $('#inNewSave');
  btn.disabled = true;
  try {
    let sid = selVal ? Number(selVal) : null;
    if (!sid) {
      const cr = await api('/api/spus', { method: 'POST', body: { name, unit: '件' } });
      if (!cr.ok) return toast(cr.error, 'err');
      sid = cr.data.id;
    }
    // 多个色码 + 外箱条码 = 箱规；单个色码时条码直接绑在商品上
    const isCarton = !IN_LOCK_SPU && barcode && pairs.length > 1;
    const r = await api('/api/spus/' + sid + '/variants', {
      method: 'POST',
      body: { pairs, location: $('#inNewLoc').value, safety_stock: 0,
              barcode: isCarton ? '' : barcode },
    });
    if (!r.ok) return toast(r.error, 'err');
    if (isCarton) {
      const made = (r.data || []).filter(x => x.qty > 0);
      if (made.length) {
        await api('/api/carton', { method: 'POST', body: {
          barcode, spu_id: sid, name,
          items: made.map(x => ({ sku: x.sku, qty: x.qty })),
        }});
      }
    }
    toast(r.message);
    IN_STYLES = [];
    IN_LOCK_SPU = null;
    $('#inSku').value = '';
    $('#inStyleName').value = '';
    inShow('none');
    loadRecent('inbound');
    loadDashboard();
    loadProducts();
  } finally {
    btn.disabled = false;
  }
});

/* ---------------- 扫到未知条码：现场建档 ---------------- */
window.openQuickCreate = async function (barcode) {
  if (!barcode) return;
  $('#quickBarcode').textContent = barcode;
  $('#quickName').value = '';
  $('#quickColor').value = '';
  $('#quickSize').value = '';
  $('#quickQty').value = 1;
  fillSizeList();
  await fillLocations('#quickLoc');
  const spus = await api('/api/spus');
  const sel = $('#quickSpu');
  sel.innerHTML = `<option value="">${t('quick.newStyle')}</option>` +
    ((spus.ok ? spus.data : []).map(s => `<option value="${s.id}">${esc(s.code)} · ${esc(s.name)}</option>`).join(''));
  $('#quickModal').classList.remove('hidden');
  setTimeout(() => $('#quickName').focus(), 50);
};

$('#quickSpu')?.addEventListener('change', () => {
  const on = !!$('#quickSpu').value;
  $('#quickName').disabled = on;
  if (on) $('#quickName').value = '';
});

$('#quickSave')?.addEventListener('click', async () => {
  const spuId = $('#quickSpu').value;
  const name = $('#quickName').value.trim();
  if (!spuId && !name) return toast(t('toast.needName'), 'err');
  const body = {
    barcode: $('#quickBarcode').textContent,
    spu_id: spuId ? Number(spuId) : null,
    name,
    color: $('#quickColor').value.trim(),
    size: $('#quickSize').value.trim(),
    qty: Number($('#quickQty').value || 0),
    location: $('#quickLoc').value,
  };
  const r = await api('/api/products/quick', { method: 'POST', body });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message || 'ok');
  $('#quickModal').classList.add('hidden');
  if ($('#inSku')) {
    $('#inSku').value = r.data.sku;
    inLookup(r.data.sku);
  }
  loadProducts();
  loadDashboard();
});

/* ---------------- 单个规格绑定 / 改条码 ---------------- */
let BC_TARGET = null;
window.bindBarcode = function (pid, sku) {
  if (!isAdmin()) return toast(t('toast.adminOnly'), 'err');
  BC_TARGET = pid;
  const p = (PROD_CACHE || {})[pid] || {};
  $('#bcSku').textContent = sku || p.sku || '';
  $('#bcInput').value = p.barcode || '';
  $('#bcTip').textContent = '';
  $('#bcModal').classList.remove('hidden');
  setTimeout(() => $('#bcInput').focus(), 60);
};
$('#bcSave')?.addEventListener('click', async () => {
  const code = $('#bcInput').value.trim();
  if (!code) return toast(t('bc.need'), 'err');
  const r = await api('/api/products/' + BC_TARGET, { method: 'PUT', body: { barcode: code } });
  if (!r.ok) { $('#bcTip').textContent = r.error || ''; return; }
  toast(t('bc.saved'));
  $('#bcModal').classList.add('hidden');
  const hit = Object.values(PROD_CACHE || {}).find(p => p.id === BC_TARGET);
  const spuId = hit ? hit.spu_id : null;
  if (spuId) SPU_OPEN[spuId] = 1;
  await loadProducts();
  if (spuId) {
    const wrap = document.querySelector(`.var-wrap[data-wrap="${spuId}"]`);
    if (wrap && wrap.classList.contains('hidden')) toggleSpu(spuId);   // 展开并重渲染
    else if (wrap) renderVariants(spuId);
  }
});
$('#bcClose')?.addEventListener('click', () => $('#bcModal').classList.add('hidden'));

/* ---------------- 库存调整（盘点） ---------------- */
let adjTarget = null;
window.openAdjust = async function (productId) {
  const p = (PROD_CACHE || {})[productId];
  if (!p) return;
  if (!isAdmin()) return toast(t('toast.adminOnly'), 'err');
  adjTarget = p;
  await fillLocations('#adjLoc');
  const locSel = $('#adjLoc');
  const first = (p.locs && p.locs[0]) || null;
  if (first) locSel.value = first.location;
  const cur = first ? first.qty : 0;
  $('#adjQty').value = cur;
  $('#adjSku').value = p.sku;
  const spec = [p.color, p.size].filter(Boolean).join(' / ');
  $('#adjInfo').textContent = `${p.sku} · ${p.name}${spec ? ' · ' + spec : ''}` +
    (p.locs && p.locs.length ? `（${p.locs.map(l => l.location + ':' + l.qty).join(' · ')}）` : '');
  $('#adjustModal').classList.remove('hidden');
};

$('#adjLoc')?.addEventListener('change', () => {
  if (!adjTarget) return;
  const loc = $('#adjLoc').value;
  const hit = (adjTarget.locs || []).find(l => l.location === loc);
  $('#adjQty').value = hit ? hit.qty : 0;
});

$('#adjSave')?.addEventListener('click', async () => {
  if (!adjTarget) return;
  const body = {
    sku: $('#adjSku').value,
    location: $('#adjLoc').value,
    qty: Number($('#adjQty').value),
    reason: $('#adjReason').value,
  };
  if (!Number.isInteger(body.qty) || body.qty < 0) return toast(t('adjust_qty_bad') || '0 或正整数', 'err');
  const r = await api('/api/stock/adjust', { method: 'POST', body });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message);
  $('#adjustModal').classList.add('hidden');
  adjTarget = null;
  loadProducts();
  loadDashboard();
});

document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => $('#' + btn.dataset.close)?.classList.add('hidden'));
});
document.querySelectorAll('.modal').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m) m.classList.add('hidden'); });
});

/* ---------------- 二维码：原页放大 ---------------- */
window.openQr = function (sku, name) {
  const m = document.getElementById('qrModal');
  if (!m) return;
  const src = '/qr/' + encodeURIComponent(sku) + '.png';
  document.getElementById('qrImg').src = src;
  document.getElementById('qrSku').textContent = sku + (name ? ' · ' + name : '');
  const d = document.getElementById('qrDown');
  d.setAttribute('href', src + '?download=1');
  d.setAttribute('download', sku + '.png');
  m.classList.remove('hidden');
};
document.getElementById('qrClose')?.addEventListener('click', () => {
  document.getElementById('qrModal').classList.add('hidden');
});
document.getElementById('qrModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'qrModal') e.target.classList.add('hidden');
});

/* 点整行也能展开规格 */
document.querySelector('#styleTable')?.addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  const row = e.target.closest('tr.spu-row');
  if (row) toggleSpu(Number(row.dataset.spu));
});
