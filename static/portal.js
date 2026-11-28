/* ================= 3PL portal: merchants / ASN / outbound orders / reports / audit =================
   英文优先：界面文案默认英文，切到中文时用 PD.zh
*/
const PD = {
  en: {
    empty: 'Nothing here yet.',
    refresh: 'Refresh',
    save: 'Save', create: 'Create', cancel: 'Cancel', close: 'Close', edit: 'Edit', remove: 'Delete',
    'fld.merchant': 'Merchant', 'fld.remark': 'Remark', 'fld.lines': 'Lines', 'fld.sku': 'SKU / barcode',
    'fld.qty': 'Qty', 'fld.actions': 'Actions', 'fld.status': 'Status', 'fld.total': 'Total',
    'btn.addLine': 'Add line',
    'mch.k1': 'Merchants', 'mch.k2': 'SKUs stored', 'mch.k3': 'Units on hand',
    'mch.code': 'Code', 'mch.company': 'Company', 'mch.contact': 'Contact', 'mch.email': 'Email', 'mch.address': 'Address',
    'mch.name': 'Company name', 'mch.phone': 'Phone', 'mch.new': 'New merchant',
    'asn.k1': 'Open', 'asn.k2': 'Partial / discrepancy', 'asn.k3': 'Expected units', 'asn.k4': 'Received units',
    'asn.no': 'ASN', 'asn.supplier': 'Supplier', 'asn.eta': 'ETA', 'asn.expected': 'Expected', 'asn.received': 'Received',
    'asn.new': 'New ASN', 'asn.receive': 'Receive', 'asn.view': 'View', 'asn.closeDoc': 'Close ASN',
    'asn.needLines': 'Add at least one line.',
    'asn.created': 'ASN created',
    'rcv.title': 'Receive {no}', 'rcv.left': 'Open qty', 'rcv.qty': 'Receive now',
    'rcv.note': 'Puts stock into the selected location',
    'rcv.confirm': 'Receive into stock', 'rcv.done': 'Received into stock',
    'ord.k1': 'Open orders', 'ord.k2': 'Allocated', 'ord.k3': 'Picked / ready', 'ord.k4': 'Shipped',
    'ord.no': 'Order', 'ord.ref': 'PO / ref', 'ord.units': 'Units', 'ord.picked': 'Picked', 'ord.pickedQty': 'Picked',
    'ord.carrier': 'Carrier', 'ord.new': 'New order',
    'ord.allocate': 'Allocate', 'ord.pick': 'Pick', 'ord.ship': 'Ship', 'ord.cancel': 'Cancel order',
    'ord.needLines': 'Add at least one line.',
    'ord.created': 'Order created', 'ord.allocated': 'Stock allocated', 'ord.picked': 'Picked, ready to pack',
    'ord.shipped': 'Shipped, stock deducted', 'ord.cancelled': 'Order cancelled',
    'ord.short': '{n} unit(s) short — order is partial',
    'ship.title': 'Ship {no}', 'ship.carrier': 'Carrier', 'ship.tracking': 'Tracking no.',
    'ship.confirm': 'Ship & deduct stock',
    'rp.tab.sku': 'On hand · SKU', 'rp.tab.loc': 'On hand · location', 'rp.tab.mch': 'On hand · merchant',
    'rp.tab.age': 'Ageing', 'rp.tab.thr': 'Throughput',
    'rp.sku': 'SKU', 'rp.name': 'Product', 'rp.loc': 'Location', 'rp.merchant': 'Merchant',
    'rp.qty': 'Qty', 'rp.locs': 'Locations', 'rp.bucket': 'Bucket', 'rp.lastin': 'Last inbound', 'rp.days': 'Days',
    'rp.b0': '0–30 days', 'rp.b1': '31–60 days', 'rp.b2': '61–90 days', 'rp.b3': '90+ days', 'rp.bu': 'No inbound record',
    'rp.in': 'Inbound', 'rp.out': 'Outbound', 'rp.date': 'Date',
    'aud.who': 'User', 'aud.action': 'Action', 'aud.entity': 'Object', 'aud.detail': 'Detail', 'aud.when': 'When',
    'st.draft': 'Draft', 'st.open': 'Open', 'st.partial': 'Partial', 'st.allocated': 'Allocated',
    'st.picked': 'Picked', 'st.packed': 'Packed', 'st.shipped': 'Shipped', 'st.closed': 'Closed', 'st.cancelled': 'Cancelled',
    delOk: 'Deleted', saved: 'Saved',
  },
  zh: {
    empty: '暂无数据',
    refresh: '刷新',
    save: '保存', create: '创建', cancel: '取消', close: '关闭', edit: '编辑', remove: '删除',
    'fld.merchant': '商家', 'fld.remark': '备注', 'fld.lines': '明细', 'fld.sku': 'SKU / 条码',
    'fld.qty': '数量', 'fld.actions': '操作', 'fld.status': '状态', 'fld.total': '合计',
    'btn.addLine': '加一行',
    'mch.k1': '商家数', 'mch.k2': '在库 SKU', 'mch.k3': '在库件数',
    'mch.code': '编号', 'mch.company': '公司', 'mch.contact': '联系人', 'mch.email': '邮箱', 'mch.address': '地址',
    'mch.name': '公司名称', 'mch.phone': '电话', 'mch.new': '新增商家',
    'asn.k1': '待收货', 'asn.k2': '部分收货 / 有差异', 'asn.k3': '预计件数', 'asn.k4': '已收件数',
    'asn.no': 'ASN 单号', 'asn.supplier': '供应商', 'asn.eta': '预计到货', 'asn.expected': '预计', 'asn.received': '已收',
    'asn.new': '新建 ASN', 'asn.receive': '收货', 'asn.view': '查看', 'asn.closeDoc': '关闭 ASN',
    'asn.needLines': '至少加一行明细',
    'asn.created': 'ASN 已创建',
    'rcv.title': '收货 {no}', 'rcv.left': '待收数量', 'rcv.qty': '本次收货',
    'rcv.note': '收货后进入所选库位',
    'rcv.confirm': '确认收货入库', 'rcv.done': '已收货入库',
    'ord.k1': '未完成订单', 'ord.k2': '已分配', 'ord.k3': '已拣货 / 待发', 'ord.k4': '已发货',
    'ord.no': '订单号', 'ord.ref': '客户单号', 'ord.units': '件数', 'ord.picked': '已拣', 'ord.pickedQty': '已拣',
    'ord.carrier': '快递', 'ord.new': '新建订单',
    'ord.allocate': '分配库存', 'ord.pick': '拣货', 'ord.ship': '发货', 'ord.cancel': '取消订单',
    'ord.needLines': '至少加一行明细',
    'ord.created': '订单已创建', 'ord.allocated': '库存已分配', 'ord.picked': '拣货完成，可打包',
    'ord.shipped': '已发货，库存已扣减', 'ord.cancelled': '订单已取消',
    'ord.short': '缺 {n} 件，订单为部分分配',
    'ship.title': '发货 {no}', 'ship.carrier': '快递公司', 'ship.tracking': '运单号',
    'ship.confirm': '发货并扣减库存',
    'rp.tab.sku': '在手库存 · SKU', 'rp.tab.loc': '在手库存 · 库位', 'rp.tab.mch': '在手库存 · 商家',
    'rp.tab.age': '库龄', 'rp.tab.thr': '吞吐',
    'rp.sku': 'SKU', 'rp.name': '商品', 'rp.loc': '库位', 'rp.merchant': '商家',
    'rp.qty': '数量', 'rp.locs': '库位分布', 'rp.bucket': '区间', 'rp.lastin': '最近入库', 'rp.days': '天数',
    'rp.b0': '0–30 天', 'rp.b1': '31–60 天', 'rp.b2': '61–90 天', 'rp.b3': '90 天以上', 'rp.bu': '无入库记录',
    'rp.in': '入库', 'rp.out': '出库', 'rp.date': '日期',
    'aud.who': '操作人', 'aud.action': '动作', 'aud.entity': '对象', 'aud.detail': '详情', 'aud.when': '时间',
    'st.draft': '草稿', 'st.open': '待收货', 'st.partial': '部分', 'st.allocated': '已分配',
    'st.picked': '已拣货', 'st.packed': '已打包', 'st.shipped': '已发货', 'st.closed': '已关闭', 'st.cancelled': '已取消',
    delOk: '已删除', saved: '已保存',
  }
};
function pt(k, v) {
  const d = PD[window.WMS_LANG] || PD.en;
  let s = d[k] !== undefined ? d[k] : (PD.en[k] !== undefined ? PD.en[k] : k);
  if (v) for (const a in v) s = s.split('{' + a + '}').join(v[a]);
  return s;
}
const ST_COLOR = { draft: 'grey', open: 'grey', partial: 'amber', allocated: 'blue', picked: 'indigo',
  packed: 'indigo', shipped: 'ok', closed: 'ok', cancelled: 'red' };
const pill = (s) => `<span class="pill ${ST_COLOR[s] || 'grey'}">${pt('st.' + s) === 'st.' + s ? s : pt('st.' + s)}</span>`;
const kpi = (label, val) => `<div class="kpi"><span>${esc(label)}</span><b>${esc(val)}</b></div>`;
const num = (n) => Number(n || 0).toLocaleString();

function pTable(head, rows, empty) {
  if (!rows || !rows.length) return `<div class="empty">${esc(empty || pt('empty'))}</div>`;
  return `<div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
async function ensureSkus(force) {
  if (window.__skuLoaded && !force) return;
  const r = await api('/api/products?q=');
  const dl = $('#skuDL');
  if (dl && r.ok) {
    dl.innerHTML = (r.data || []).map(p =>
      `<option value="${esc(p.sku)}">${esc(p.name)}${p.color ? ' · ' + esc(p.color) : ''}${p.size ? '/' + esc(p.size) : ''} · ${p.total_qty || 0} on hand</option>`).join('');
    window.__skuLoaded = true;
  }
}
async function mchOptions(sel, keepFirst) {
  const el = $(sel);
  const r = await api('/api/customers');
  const opts = (r.data || []).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  el.innerHTML = (keepFirst === false ? '' : `<option value="">—</option>`) + opts;
}
function lineRow(box, sku = '', qty = '') {
  const div = document.createElement('div');
  div.className = 'lrow';
  div.innerHTML = `<input class="lsku" list="skuDL" placeholder="${pt('fld.sku')}" value="${esc(sku)}">
    <input class="lqty" type="number" min="0" step="1" placeholder="${pt('fld.qty')}" value="${esc(qty)}">
    <button type="button" class="btn ghost sm ldel">×</button>`;
  div.querySelector('.ldel').onclick = () => div.remove();
  box.appendChild(div);
}
function collectLines(box) {
  return [...box.querySelectorAll('.lrow')].map(r => ({
    sku: r.querySelector('.lsku').value.trim(),
    qty: parseInt(r.querySelector('.lqty').value || '0', 10) || 0
  })).filter(x => x.sku && x.qty > 0);
}

/* ---------------- Merchants ---------------- */
async function loadMerchants() {
  const r = await api('/api/customers');
  const list = r.data || [];
  $('#mchKpis').innerHTML =
    kpi(pt('mch.k1'), list.length) +
    kpi(pt('mch.k2'), num(list.reduce((a, x) => a + (x.skus || 0), 0))) +
    kpi(pt('mch.k3'), num(list.reduce((a, x) => a + (x.units || 0), 0)));
  const rows = list.map(c => [
    `<b>${esc(c.code)}</b>`, esc(c.name), esc(c.contact_name || '-'),
    `${esc(c.email || '-')}<div class="muted small">${esc(c.phone || '')}</div>`,
    num(c.skus), num(c.units),
    `<div class="row"><button class="btn ghost sm" onclick="openMerchantModal(${c.id})">${pt('edit')}</button>
     <button class="btn ghost sm danger" onclick="delMerchant(${c.id})">${pt('remove')}</button></div>`
  ]);
  $('#mchTable').innerHTML = pTable([pt('mch.code'), pt('mch.company'), pt('mch.contact'), pt('mch.email'),
    'SKUs', pt('mch.k3'), pt('fld.actions')], rows);
}
async function openMerchantModal(id) {
  $('#mchId').value = id || '';
  $('#mchModalTitle').textContent = id ? pt('edit') : pt('mch.new');
  ['mchName', 'mchContact', 'mchPhone', 'mchEmail', 'mchAddress'].forEach(k => $('#' + k).value = '');
  if (id) {
    const r = await api('/api/customers/' + id);
    if (r.ok) {
      const c = r.data.customer;
      $('#mchName').value = c.name || ''; $('#mchContact').value = c.contact_name || '';
      $('#mchPhone').value = c.phone || ''; $('#mchEmail').value = c.email || ''; $('#mchAddress').value = c.address || '';
    }
  }
  $('#mchModal').classList.remove('hidden');
}
async function saveMerchant() {
  const id = $('#mchId').value;
  const body = {
    name: $('#mchName').value.trim(), contact_name: $('#mchContact').value.trim(),
    phone: $('#mchPhone').value.trim(), email: $('#mchEmail').value.trim(), address: $('#mchAddress').value.trim()
  };
  if (!body.name) { toast('Company name required', 'err'); return; }
  const r = id ? await api('/api/customers/' + id, { method: 'PUT', body })
               : await api('/api/customers', { method: 'POST', body });
  if (!r.ok) { toast(r.error, 'err'); return; }
  $('#mchModal').classList.add('hidden'); toast(pt('saved')); loadMerchants();
}
async function delMerchant(id) {
  if (!confirm(pt('remove') + '?')) return;
  const r = await api('/api/customers/' + id, { method: 'DELETE' });
  if (!r.ok) { toast(r.error, 'err'); return; }
  toast(pt('delOk')); loadMerchants();
}

/* ---------------- Inbound ASN ---------------- */
let ASN_CACHE = {};
async function loadAsns() {
  const r = await api('/api/asns');
  const list = r.data || [];
  $('#asnKpis').innerHTML =
    kpi(pt('asn.k1'), list.filter(a => a.status === 'open').length) +
    kpi(pt('asn.k2'), list.filter(a => a.status === 'partial').length) +
    kpi(pt('asn.k3'), num(list.reduce((a, x) => a + x.expected, 0))) +
    kpi(pt('asn.k4'), num(list.reduce((a, x) => a + x.received, 0)));
  const rows = list.map(a => {
    const acts = [];
    if (a.status !== 'closed') acts.push(`<button class="btn primary sm" onclick="openReceive(${a.id})">${pt('asn.receive')}</button>`);
    acts.push(`<button class="btn ghost sm" onclick="showAsn(${a.id})">${pt('asn.view')}</button>`);
    if (a.status !== 'closed') acts.push(`<button class="btn ghost sm" onclick="closeAsn(${a.id})">${pt('asn.closeDoc')}</button>`);
    return [`<b>${esc(a.no)}</b>`, esc(a.customer || '-'), esc(a.supplier || '-'), esc(a.eta || '-'),
      a.lines, num(a.expected), num(a.received), pill(a.status), `<div class="row">${acts.join('')}</div>`];
  });
  $('#asnTable').innerHTML = pTable([pt('asn.no'), pt('fld.merchant'), pt('asn.supplier'), pt('asn.eta'),
    'Lines', pt('asn.expected'), pt('asn.received'), pt('fld.status'), pt('fld.actions')], rows);
  list.forEach(a => ASN_CACHE[a.id] = a);
}
async function openAsnModal() {
  await ensureSkus(); await mchOptions('#asnMch');
  $('#asnSupplier').value = ''; $('#asnRemark').value = '';
  const d = new Date(Date.now() + 3 * 864e5);
  $('#asnEta').value = d.toISOString().slice(0, 10);
  $('#asnLines').innerHTML = ''; lineRow($('#asnLines'));
  $('#asnModal').classList.remove('hidden');
}
async function saveAsn() {
  const items = collectLines($('#asnLines'));
  if (!items.length) { toast(pt('asn.needLines'), 'err'); return; }
  const r = await api('/api/asns', { method: 'POST', body: {
    customer_id: +$('#asnMch').value || null, supplier: $('#asnSupplier').value.trim(),
    eta: $('#asnEta').value, remark: $('#asnRemark').value.trim(), items } });
  if (!r.ok) { toast(r.error, 'err'); return; }
  $('#asnModal').classList.add('hidden'); toast(pt('asn.created') + ' · ' + r.data.no); loadAsns();
}
async function openReceive(id) {
  const r = await api('/api/asns/' + id);
  if (!r.ok) { toast(r.error, 'err'); return; }
  const a = r.data.asn;
  $('#rcvTitle').textContent = pt('rcv.title', { no: a.no });
  await fillLocations('#rcvLoc');
  $('#rcvLines').innerHTML = r.data.items.map(it => {
    const left = Math.max(0, it.expected_qty - it.received_qty);
    return `<div class="lrow rrow" data-sku="${esc(it.sku)}">
      <div class="linfo"><b>${esc(it.sku)}</b> · ${esc(it.name)}${it.color ? ' · ' + esc(it.color) : ''}${it.size ? '/' + esc(it.size) : ''}
        <div class="muted small">${pt('asn.expected')} ${it.expected_qty} · ${pt('asn.received')} ${it.received_qty} · ${pt('rcv.left')} ${left} · on hand ${it.on_hand}</div></div>
      <input class="lqty" type="number" min="0" step="1" max="${left}" value="${left}">
    </div>`;
  }).join('');
  $('#rcvLines').dataset.asn = id;
  $('#rcvModal').classList.remove('hidden');
}
async function saveReceive() {
  const id = $('#rcvLines').dataset.asn;
  const items = [...$('#rcvLines').querySelectorAll('.rrow')].map(r => ({
    sku: r.dataset.sku, qty: parseInt(r.querySelector('.lqty').value || '0', 10) || 0
  })).filter(x => x.qty > 0);
  if (!items.length) { toast(pt('asn.needLines'), 'err'); return; }
  const r = await api('/api/asns/' + id + '/receive', { method: 'POST', body: { location: $('#rcvLoc').value, items } });
  if (!r.ok) { toast(r.error, 'err'); return; }
  $('#rcvModal').classList.add('hidden');
  toast(pt('rcv.done') + ` · ${r.data.received}/${r.data.expected}`); loadAsns();
}
async function closeAsn(id) {
  if (!confirm(pt('asn.closeDoc') + '?')) return;
  const r = await api('/api/asns/' + id + '/close', { method: 'POST', body: {} });
  if (r.ok) { toast(pt('saved')); loadAsns(); }
}
async function showAsn(id) {
  const r = await api('/api/asns/' + id);
  if (!r.ok) return;
  const a = r.data.asn;
  $('#docTitle').textContent = `${a.no} · ${a.customer || ''} ${pill(a.status)}`;
  const rows = r.data.items.map(it => [`<b>${esc(it.sku)}</b>`, esc(it.name), esc((it.color || '') + (it.size ? '/' + it.size : '')),
    it.expected_qty, it.received_qty, it.expected_qty - it.received_qty, it.on_hand]);
  $('#docBody').innerHTML = `<p class="muted">${esc(a.supplier || '')} · ETA ${esc(a.eta || '-')} · ${esc(a.remark || '')}</p>` +
    pTable([pt('fld.sku'), pt('rp.name'), 'Colour / size', pt('asn.expected'), pt('asn.received'), pt('rcv.left'), 'On hand'], rows);
  $('#docModal').classList.remove('hidden');
}

/* ---------------- Outbound orders ---------------- */
async function loadOrders() {
  const r = await api('/api/orders');
  const list = r.data || [];
  $('#ordKpis').innerHTML =
    kpi(pt('ord.k1'), list.filter(o => !['shipped', 'cancelled'].includes(o.status)).length) +
    kpi(pt('ord.k2'), list.filter(o => o.status === 'allocated').length) +
    kpi(pt('ord.k3'), list.filter(o => ['picked', 'packed'].includes(o.status)).length) +
    kpi(pt('ord.k4'), list.filter(o => o.status === 'shipped').length);
  const rows = list.map(o => {
    const acts = [];
    if (['draft', 'allocated', 'partial'].includes(o.status)) acts.push(`<button class="btn ghost sm" onclick="orderAct(${o.id},'allocate')">${pt('ord.allocate')}</button>`);
    if (['allocated', 'partial'].includes(o.status)) acts.push(`<button class="btn ghost sm" onclick="orderAct(${o.id},'pick')">${pt('ord.pick')}</button>`);
    if (['picked', 'packed'].includes(o.status)) acts.push(`<button class="btn primary sm" onclick="openShip(${o.id},'${esc(o.no)}')">${pt('ord.ship')}</button>`);
    acts.push(`<button class="btn ghost sm" onclick="showOrder(${o.id})">${pt('asn.view')}</button>`);
    if (!['shipped', 'cancelled'].includes(o.status)) acts.push(`<button class="btn ghost sm danger" onclick="orderAct(${o.id},'cancel')">${pt('ord.cancel')}</button>`);
    return [`<b>${esc(o.no)}</b>`, esc(o.customer || '-'), esc(o.customer_ref || '-'), o.lines,
      num(o.units), num(o.picked), pill(o.status),
      `${esc(o.carrier || '-')}<div class="muted small">${esc(o.tracking_no || '')}</div>`,
      `<div class="row">${acts.join('')}</div>`];
  });
  $('#ordTable').innerHTML = pTable([pt('ord.no'), pt('fld.merchant'), pt('ord.ref'), 'Lines',
    pt('ord.units'), pt('ord.pickedQty'), pt('fld.status'), pt('ord.carrier'), pt('fld.actions')], rows);
}
async function openOrderModal() {
  await ensureSkus(); await mchOptions('#ordMch');
  $('#ordRef').value = ''; $('#ordRemark').value = '';
  $('#ordLines').innerHTML = ''; lineRow($('#ordLines'));
  $('#ordModal').classList.remove('hidden');
}
async function saveOrder() {
  const items = collectLines($('#ordLines'));
  if (!items.length) { toast(pt('ord.needLines'), 'err'); return; }
  const r = await api('/api/orders', { method: 'POST', body: {
    customer_id: +$('#ordMch').value || null, customer_ref: $('#ordRef').value.trim(),
    remark: $('#ordRemark').value.trim(), items } });
  if (!r.ok) { toast(r.error, 'err'); return; }
  $('#ordModal').classList.add('hidden'); toast(pt('ord.created') + ' · ' + r.data.no); loadOrders();
}
async function orderAct(id, act) {
  if (act === 'cancel' && !confirm(pt('ord.cancel') + '?')) return;
  const r = await api(`/api/orders/${id}/${act}`, { method: 'POST', body: {} });
  if (!r.ok) { toast(r.error, 'err'); return; }
  if (act === 'allocate') toast(r.data.short > 0 ? pt('ord.short', { n: r.data.short }) : pt('ord.allocated'), r.data.short > 0 ? 'warn' : 'ok');
  if (act === 'pick') toast(pt('ord.picked'));
  if (act === 'cancel') toast(pt('ord.cancelled'));
  loadOrders();
}
function openShip(id, no) {
  $('#shipOrderId').value = id;
  $('#shipTitle').textContent = pt('ship.title', { no });
  $('#shipCarrier').value = ''; $('#shipTracking').value = '';
  $('#shipModal').classList.remove('hidden');
}
async function saveShip() {
  const id = $('#shipOrderId').value;
  const r = await api(`/api/orders/${id}/ship`, { method: 'POST', body: {
    carrier: $('#shipCarrier').value.trim(), tracking_no: $('#shipTracking').value.trim() } });
  if (!r.ok) { toast(r.error, 'err'); return; }
  $('#shipModal').classList.add('hidden'); toast(pt('ord.shipped')); loadOrders();
}
async function showOrder(id) {
  const r = await api('/api/orders/' + id);
  if (!r.ok) return;
  const o = r.data.order;
  $('#docTitle').textContent = `${o.no} · ${o.customer || ''} ${pill(o.status)}`;
  const rows = r.data.items.map(it => [`<b>${esc(it.sku)}</b>`, esc(it.name),
    esc((it.color || '') + (it.size ? '/' + it.size : '')), it.qty, it.allocated_qty, it.picked_qty, it.shipped_qty, it.available]);
  $('#docBody').innerHTML = `<p class="muted">${esc(o.customer_ref || '')} · ${esc(o.remark || '')} · ${esc(o.carrier || '')} ${esc(o.tracking_no || '')}</p>` +
    pTable([pt('fld.sku'), pt('rp.name'), 'Colour / size', pt('fld.qty'), 'Allocated', pt('ord.picked'), 'Shipped', 'On hand'], rows);
  $('#docModal').classList.remove('hidden');
}

/* ---------------- Reports ---------------- */
let RP_TAB = 'sku', RP_MCH = '';
async function loadReports(tab) {
  if (tab) RP_TAB = tab;
  const tabs = [['sku', pt('rp.tab.sku')], ['loc', pt('rp.tab.loc')], ['mch', pt('rp.tab.mch')],
                ['age', pt('rp.tab.age')], ['thr', pt('rp.tab.thr')]];
  $('#rpTabs').innerHTML = tabs.map(([k, label]) =>
    `<button class="btn ${RP_TAB === k ? 'primary' : 'ghost'} sm" onclick="loadReports('${k}')">${esc(label)}</button>`).join('');

  if (RP_TAB === 'age') {
    const r = await api('/api/reports/aging');
    const b = r.buckets || {};
    $('#rpBody').innerHTML = `<div class="kpis">
        ${kpi(pt('rp.b0'), num(b['0-30']))}${kpi(pt('rp.b1'), num(b['31-60']))}
        ${kpi(pt('rp.b2'), num(b['61-90']))}${kpi(pt('rp.b3'), num(b['90+']))}</div>` +
      pTable([pt('rp.sku'), pt('rp.name'), 'Colour / size', pt('rp.qty'), pt('rp.lastin'), pt('rp.days'), pt('rp.bucket')],
        (r.data || []).map(x => [`<b>${esc(x.sku)}</b>`, esc(x.name), esc((x.color || '') + (x.size ? '/' + x.size : '')),
          num(x.qty), esc(x.last_in || '-'), x.days === null ? '-' : x.days,
          `<span class="pill ${x.bucket === '90+' ? 'red' : x.bucket === '61-90' ? 'amber' : 'grey'}">${esc(x.bucket)}</span>`]));
    return;
  }
  if (RP_TAB === 'thr') {
    const r = await api('/api/reports/throughput?days=14');
    const data = r.data || [];
    const max = Math.max(1, ...data.map(d => Math.max(d.inbound, d.outbound)));
    $('#rpBody').innerHTML = `<div class="bars">${data.map(d => `
      <div class="bar-row"><span class="bar-date">${esc(d.date.slice(5))}</span>
        <div class="bar-track"><i class="bar-in" style="width:${(d.inbound / max * 100).toFixed(1)}%"></i></div>
        <b>${d.inbound}</b>
        <div class="bar-track"><i class="bar-out" style="width:${(d.outbound / max * 100).toFixed(1)}%"></i></div>
        <b>${d.outbound}</b></div>`).join('')}</div>
      <div class="muted small" style="margin-top:8px">■ ${pt('rp.in')} &nbsp; ■ ${pt('rp.out')}</div>`;
    return;
  }

  const group = RP_TAB === 'loc' ? 'location' : RP_TAB === 'mch' ? 'merchant' : 'sku';
  const cr = await api('/api/customers');
  const opts = '<option value="">All merchants</option>' +
    (cr.data || []).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  const url = `/api/reports/onhand?group=${group}` + (RP_MCH ? `&customer_id=${RP_MCH}` : '');
  const r = await api(url);
  const head = RP_TAB === 'loc'
    ? [pt('rp.loc'), 'SKUs', pt('rp.qty')]
    : RP_TAB === 'mch'
      ? [pt('rp.merchant'), 'SKUs', pt('rp.qty')]
      : [pt('rp.sku'), pt('rp.name'), 'Colour / size', pt('rp.merchant'), pt('rp.qty'), pt('rp.locs')];
  const rows = (r.data || []).map(x => RP_TAB === 'sku'
    ? [`<b>${esc(x.k)}</b>`, esc(x.name), esc((x.color || '') + (x.size ? '/' + x.size : '')), esc(x.merchant || '-'), num(x.qty), esc(x.locations || '')]
    : [`<b>${esc(x.k)}</b>`, x.skus, num(x.qty)]);
  $('#rpBody').innerHTML = `<div class="row" style="margin-bottom:10px">
      <select id="rpMch" style="max-width:240px">${opts}</select></div>` + pTable(head, rows);
  $('#rpMch').value = RP_MCH;
  $('#rpMch').onchange = () => { RP_MCH = $('#rpMch').value; loadReports(); };
}

/* ---------------- Audit ---------------- */
async function loadAudit() {
  const r = await api('/api/audits?limit=200');
  const rows = (r.data || []).map(a => [esc(a.username), `<b>${esc(a.action)}</b>`, esc(a.entity + ' #' + a.entity_id),
    esc(a.detail || ''), esc(a.created_at)]);
  $('#audTable').innerHTML = pTable([pt('aud.who'), pt('aud.action'), pt('aud.entity'), pt('aud.detail'), pt('aud.when')], rows);
}

/* ---------------- wiring ---------------- */
document.addEventListener('DOMContentLoaded', () => {
  const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  bind('mchSave', saveMerchant);
  bind('asnAddLine', () => lineRow($('#asnLines')));
  bind('asnSave', saveAsn);
  bind('rcvSave', saveReceive);
  bind('ordAddLine', () => lineRow($('#ordLines')));
  bind('ordSave', saveOrder);
  bind('shipSave', saveShip);
});
