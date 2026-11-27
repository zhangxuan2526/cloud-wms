/* 云端仓库出入货系统 Demo —— 前端逻辑（中英双语） */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const t = (k) => window.t(k);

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
const VIEWS = ['dashboard', 'products', 'inbound', 'outbound', 'movements', 'scan'];
function currentView() {
  const v = location.hash.replace('#', '') || 'dashboard';
  return VIEWS.includes(v) ? v : 'dashboard';
}
function route() {
  const view = currentView();
  VIEWS.forEach(n => $('#view-' + n).classList.toggle('hidden', n !== view));
  $$('.sidebar nav a').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  if (view === 'dashboard') loadDashboard();
  if (view === 'products') loadProducts();
  if (view === 'inbound') { fillLocations('#inLoc'); loadRecent('inbound'); }
  if (view === 'outbound') { fillLocations('#outLoc'); loadRecent('outbound'); }
  if (view === 'movements') loadMovements();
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
      <td data-label="${t('th.product')}">${esc(sp.name)}</td>
      <td data-label="${t('th.category')}">${esc(sp.category || '-')}</td>
      <td data-label="${t('th.brand')}">${esc(sp.brand || '-')}</td>
      <td data-label="${t('th.supplier')}">${supplier}</td>
      <td class="num" data-label="${t('th.variants')}">${sp.variant_count}</td>
      <td class="num" data-label="${t('th.total')}">${sp.total_qty}</td>
      <td class="num" data-label="${t('th.low')}">${low}</td>
      <td data-label="${t('th.colorsizes')}">${desc}</td>
      <td data-label="${t('th.actions')}">
        <button class="btn ghost mini" onclick="toggleSpu(${sp.id})">${SPU_OPEN[sp.id] ? t('btn.collapse') : t('btn.variants')}</button>
        <button class="btn ghost mini" onclick="addVariants(${sp.id},'${esc(sp.name)}')">${t('btn.addVariant')}</button>
        <button class="btn ghost mini" onclick="editStyle(${sp.id})">${t('btn.edit')}</button>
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
            <td data-label="条码">${esc(p.barcode || '-')}</td>
            <td class="num" data-label="库存">${p.total_qty}</td>
            <td data-label="库位">${(p.locs || []).map(l => esc(l.location) + ':' + l.qty).join(' · ') || '-'}</td>
            <td data-label="操作">
              <button class="btn ghost mini" onclick="openQr('${esc(p.sku)}','${esc(p.name)}')">${t('btn.qr')}</button>
              <button class="btn ghost mini" onclick="editProduct(${p.id})">${t('btn.edit')}</button>
              <button class="btn ghost mini danger" onclick="deleteProduct(${p.id},'${esc(p.sku)}')">${t('btn.delete')}</button>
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
  if (btn) btn.textContent = open ? '收起' : '规格';
}

/* ---------- 标准尺码快捷选择 ---------- */
const STD_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'XXXXL'];
let SIZE_OTHER = false;      // 是否启用了 Other 自定义尺码

function sizeList() {
  return String($('#styleForm').elements.sizes.value || '')
    .split(/[,，]/).map(x => x.trim()).filter(Boolean);
}
function setSizes(list) {
  $('#styleForm').elements.sizes.value = [...new Set(list.filter(Boolean))].join(',');
  paintSizeChips();
  updateMatrixTip();
}
function paintSizeChips() {
  const cur = sizeList();
  document.querySelectorAll('#sizeChips .chip[data-size]').forEach(el => {
    if (el.dataset.size === '__other') el.classList.toggle('on', SIZE_OTHER);
    else el.classList.toggle('on', cur.includes(el.dataset.size));
  });
  $('#sizeOtherWrap').classList.toggle('hidden', !SIZE_OTHER);
}
function renderSizeChips() {
  SIZE_OTHER = false;
  const box = $('#sizeChips');
  box.innerHTML = STD_SIZES.map(z => `<button type="button" class="chip" data-size="${z}">${z}</button>`).join('')
    + `<button type="button" class="chip" data-size="__other">${t('size.other')}</button>`
    + `<span class="chip-label" style="margin-left:6px">${t('size.pickHint')}</span>`;
  box.onclick = (e) => {
    const el = e.target.closest('.chip[data-size]');
    if (!el) return;
    const v = el.dataset.size;
    const cur = sizeList();
    if (v === '__other') {
      SIZE_OTHER = !SIZE_OTHER;
      if (!SIZE_OTHER) {
        // 关掉 Other：把它之前填的自定义尺码一起清掉
        $('#styleForm').elements.size_other.value = '';
        setSizes(cur.filter(x => STD_SIZES.includes(x)));
        return;
      }
      paintSizeChips();
      $('#styleForm').elements.size_other.focus();
      return;
    }
    setSizes(cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v]);
  };
  $('#styleForm').elements.size_other.oninput = () => {
    const custom = String($('#styleForm').elements.size_other.value || '')
      .split(/[,，]/).map(x => x.trim()).filter(Boolean);
    setSizes([...sizeList().filter(x => STD_SIZES.includes(x)), ...custom]);
  };
  paintSizeChips();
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
  renderSizeChips();
  const chips = $('#vChips');
  chips.innerHTML = '';
  updateMatrixTip();
  $('#styleModal').classList.remove('hidden');
  if (!spuId) return;

  const r = await api('/api/spus/' + spuId);
  if (!r.ok) return;
  const v = r.data.variants || [];
  const colors = [...new Set(v.map(x => x.color).filter(Boolean))];
  const sizes = [...new Set(v.map(x => x.size).filter(Boolean))];
  const has = new Set(v.map(x => (x.color || '') + '|' + (x.size || '')));
  chips.innerHTML =
    `<span class="chip-label">${t('style.haveColors')}</span>` +
    (colors.map(c => `<button type="button" class="chip" data-kind="color" data-val="${esc(c)}">${esc(c)}</button>`).join('') || '<span class="chip-label">无</span>') +
    `<span class="chip-label" style="margin-left:10px">${t('style.haveSizes')}</span>` +
    (sizes.map(z => `<button type="button" class="chip" data-kind="size" data-val="${esc(z)}">${esc(z)}</button>`).join('') || '<span class="chip-label">无</span>') +
    `<span class="chip-label" style="width:100%;margin-top:6px">${t('style.chipHint').replace('{n}', v.length)}</span>`;
  chips.onclick = (e) => {
    const el = e.target.closest('.chip[data-kind]');
    if (!el) return;
    const field = el.dataset.kind === 'color' ? f.elements.colors : f.elements.sizes;
    const cur = String(field.value || '').split(/[,，]/).map(x => x.trim()).filter(Boolean);
    if (!cur.includes(el.dataset.val)) cur.push(el.dataset.val);
    field.value = cur.join(',');
    el.classList.add('on');
    updateMatrixTip();
  };
  window.__existingSpecs = has;
}
function addVariants(spuId, name) {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnly'), 'err');
  openStyleModal(spuId, name);
}
function updateMatrixTip() {
  const f = $('#styleForm');
  const split = (v) => String(v || '').split(/[,，]/).map(x => x.trim()).filter(Boolean);
  const c = Math.max(1, split(f.elements.colors.value).length);
  const z = Math.max(1, split(f.elements.sizes.value).length);
  $('#matrixTip').textContent = t('style.willCreate').replace('{n}', c * z).replace('{c}', c).replace('{z}', z);
}
$('#productSearch')?.addEventListener('input', debounce(loadProducts, 250));

$('#addProductBtn').addEventListener('click', () => {
  if (state.user.role !== 'admin') return toast(t('toast.adminOnly'), 'err');
  openStyleModal(null, '');
});
$('#styleCancel').addEventListener('click', () => $('#styleModal').classList.add('hidden'));
['colors', 'sizes'].forEach(n => {
  document.querySelector(`#styleForm [name="${n}"]`).addEventListener('input', updateMatrixTip);
});
$('#styleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const split = (v) => String(v || '').split(/[,，]/).map(x => x.trim()).filter(Boolean);
  const colors = split(f.elements.colors.value);
  const sizes = split(f.elements.sizes.value);
  if (!colors.length && !sizes.length) { /* 单规格款式：允许都留空 */ }
  const payload = {
    colors, sizes,
    safety_stock: Number(f.elements.safety_stock.value || 0),
    qty: Number(f.elements.qty.value || 0),
    location: f.elements.location.value,
  };
  let spuId = f.elements.spu_id.value;
  if (!spuId) {
    // 先建款式，再生成规格
    const r1 = await api('/api/spus', { method: 'POST', body: {
      name: f.elements.name.value.trim(),
      category: f.elements.category.value.trim(),
      brand: f.elements.brand.value.trim(),
      unit: f.elements.unit.value.trim() || '件',
    }});
    if (!r1.ok) return toast(r1.error, 'err');
    spuId = r1.data.id;
  }
  const r2 = await api(`/api/spus/${spuId}/variants`, { method: 'POST', body: payload });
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
      (isBarcode ? `<div style="color:#6b7a89;margin-top:6px">${esc(t('msg.barcodeHint', { code: sku }))}</div>` : '');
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
      <td class="num" data-label="${t('th.qty')}">${m.type === 'inbound' ? '+' : '-'}${m.qty}</td><td data-label="${t('th.location')}">${esc(m.location)}</td></tr>`).join('')
      || `<tr><td colspan="4" style="color:#6b7a89">${t('empty.recent')}</td></tr>`;
  });
}

async function submitMove(form, type) {
  const sku = form.querySelector('[name=sku]').value.trim();
  const location = form.querySelector('[name=location]').value;
  const qty = form.querySelector('[name=qty]').value;
  const batchEl = form.querySelector('[name=batch]');
  const remarkEl = form.querySelector('[name=remark]');
  const r = await api('/api/movements', {
    method: 'POST',
    body: { type, sku, location, qty, batch: batchEl ? batchEl.value : '', remark: remarkEl ? remarkEl.value : '' }
  });
  if (!r.ok) return toast(r.error, 'err');
  toast(r.message);
  form.querySelector('[name=qty]').value = type === 'inbound' ? 10 : 1;
  if (remarkEl) remarkEl.value = '';
  lookupProduct(sku, type === 'inbound' ? '#inProductInfo' : '#outProductInfo',
    type === 'inbound' ? '#inLoc' : '#outLoc',
    type === 'inbound' ? '#inSku' : '#outSku');
  loadRecent(type);
  loadDashboard();
}

$('#inboundForm').addEventListener('submit', e => { e.preventDefault(); submitMove(e.target, 'inbound'); });
$('#outboundForm').addEventListener('submit', e => { e.preventDefault(); submitMove(e.target, 'outbound'); });

bindSkuLookup('#inSku', '#inProductInfo', '#inLoc', 'inbound');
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
        : `<span class="badge out">${t('mv.out')}</span>`}</td>
      <td data-label="SKU"><b>${esc(m.sku)}</b></td>
      <td data-label="${t('th.product')}">${esc(m.name)}</td>
      <td data-label="${t('th.location')}">${esc(m.location)}</td>
      <td class="num" data-label="${t('th.qty')}">${m.type === 'inbound' ? '+' : '-'}${m.qty}</td>
      <td data-label="${t('th.batch')}">${esc(m.batch || '-')}</td>
      <td data-label="${t('th.operator')}">${esc(m.operator || '-')}</td>
      <td data-label="${t('th.remark')}">${esc(m.remark || '-')}</td>
    </tr>`).join('') || `<tr><td colspan="9" style="color:#6b7a89">${t('empty.mv')}</td></tr>`;
}
$('#mvType').addEventListener('change', loadMovements);
$('#mvDate').addEventListener('change', loadMovements);
$('#mvSearch').addEventListener('input', debounce(loadMovements, 300));

/* ---------------- 扫码 ---------------- */
function secureCtxOk() {
  return window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
}

async function startInlineScanner(elId, onText) {
  const scanner = new Html5Qrcode(elId, { verbose: false });
  await scanner.start(
    { facingMode: 'environment' },
    { fps: 10, qrbox: { width: 220, height: 220 } },
    (text) => { onText(text, scanner); },
    () => {}
  );
  return scanner;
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
        <div class="row"><button class="btn ghost" id="ovClose">${t('btn.close')}</button></div>
      </div>`;
    document.body.appendChild(overlay);
    let scanner = null;
    const close = async () => { await stopScanner(scanner); overlay.remove(); };
    $('#ovClose', overlay).addEventListener('click', close);
    startInlineScanner('ovReader', async (text) => {
      await close();
      const input = $('#' + btn.dataset.scan);
      input.value = text.trim();
      toast(t('toast.scanned') + text);
      const type = btn.dataset.scan === 'inSku' ? 'inbound' : 'outbound';
      lookupProduct(text.trim(), type === 'inbound' ? '#inProductInfo' : '#outProductInfo',
        type === 'inbound' ? '#inLoc' : '#outLoc',
        type === 'inbound' ? '#inSku' : '#outSku');
    }).then(s => { scanner = s; }).catch(err => {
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
    $('#scanResult').innerHTML = `<b>${t('check.content')}：</b>${esc(text)}<br><span style="color:#b91c1c">${esc(r.error)}</span>`;
    $('#scanActions').innerHTML = '';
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
    lookupProduct(sku, '#inProductInfo', '#inLoc', '#inSku');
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
  const me = await api('/api/me');
  if (me.ok) showApp(me.user); else showLogin();
})();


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
