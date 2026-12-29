/* =====================================================================
 * CloudWMS V4 — Supplier Cartons, Fulfillment, Value-Added, Reports
 * English-first. All user-visible text is American English.
 * Depends on globals from wms.js: $, $$, esc, num, api, toast, head,
 * openDrawer, closeDrawer, PAGES, MENU, TITLES.
 * ===================================================================== */
(function () {
  'use strict';

  const V4 = {
    suppliers: [],
    products: [],
    users: [],
    cartons: [],
    orders: [],
    detail: null,
    q: {
      carton: { q: '', supplier_id: '', carton_type: '', status: '' },
      fulfill: { q: '', open: '1', fulfill_status: '', po_no: '', pt_no: '', container_no: '' },
      report: { name: 'order_summary', from: '', to: '' }
    }
  };

  const CARTON_TYPES = {
    full: 'Full Carton',
    original: 'Original Carton',
    split: 'Split Carton',
    loose: 'Loose',
    mixed: 'Mixed Carton'
  };
  const VAS_TYPES = ['ADD HANG TAG', 'ADD HANGER', 'REMOVE HANGER', 'ANOTHER'];
  const REPORTS = [
    ['order_summary', 'Order Summary'],
    ['style_detail', 'Style Detail'],
    ['box_detail', 'Box Detail'],
    ['shipment_summary', 'Shipment Summary'],
    ['shipment_detail', 'Shipment Detail'],
    ['inventory_lot', 'Inventory / Lot Report']
  ];

  /* ---------------- small helpers ---------------- */
  function qs(params) {
    const u = new URLSearchParams();
    Object.keys(params || {}).forEach(k => {
      const v = params[k];
      if (v !== undefined && v !== null && String(v).trim() !== '') u.set(k, String(v).trim());
    });
    const s = u.toString();
    return s ? '?' + s : '';
  }
  async function getJSON(path) {
    const r = await api(path);
    return r.data;
  }
  async function postJSON(path, body) {
    return api(path, { method: 'POST', body: body || {} });
  }
  function val(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }
  function numVal(id) { const v = parseFloat(val(id)); return isNaN(v) ? 0 : v; }
  function badge(s) {
    const map = {
      ORDERED: ['#eef2f7', '#475569'], ALLOCATED: ['#e0ecff', '#1d4ed8'],
      PICKED: ['#fef3c7', '#92400e'], SHIPPED: ['#dcfce7', '#166534'],
      SHORT: ['#fee2e2', '#991b1b'], OPEN: ['#e0ecff', '#1d4ed8'],
      DONE: ['#dcfce7', '#166534'], PENDING: ['#fef3c7', '#92400e'],
      CONFIRMED: ['#dcfce7', '#166534'], DRAFT: ['#eef2f7', '#475569']
    };
    const c = map[s] || ['#eef2f7', '#475569'];
    return `<span class="chip" style="background:${c[0]};color:${c[1]}">${esc(s || '-')}</span>`;
  }
  function downloadCSV(filename, columns, rows) {
    const cell = v => {
      v = (v === null || v === undefined) ? '' : String(v);
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    const lines = [columns.map(cell).join(',')];
    (rows || []).forEach(r => lines.push(columns.map(c => cell(r[c])).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 200);
  }
  function fmtDate(s) { return s ? String(s).replace('T', ' ').slice(0, 16) : ''; }

  function injectStyle() {
    if (document.getElementById('v4-style')) return;
    const st = document.createElement('style');
    st.id = 'v4-style';
    st.textContent = `
      .v4-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
      .v4-field{display:flex;flex-direction:column;gap:4px}
      .v4-field label{font-size:11px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:.04em}
      .v4-field input,.v4-field select{padding:8px 10px;border:1px solid #d7dee8;border-radius:8px;font-size:13px;background:#fff}
      .v4-section{margin:18px 0}
      .v4-section h3{font-size:14px;margin:0 0 10px;color:#0f172a;display:flex;align-items:center;gap:8px}
      .v4-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:14px}
      .v4-kpi{background:#f8fafc;border:1px solid #e5e9f0;border-radius:10px;padding:10px 12px}
      .v4-kpi .n{font-size:20px;font-weight:700;color:#0f172a}
      .v4-kpi .l{font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.04em}
      .v4-line{display:grid;grid-template-columns:2fr 1fr 1fr .8fr .8fr .8fr auto;gap:8px;align-items:end;margin-bottom:8px}
      .v4-line input,.v4-line select{padding:7px 9px;border:1px solid #d7dee8;border-radius:8px;font-size:13px;width:100%}
      .v4-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
      .v4-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
      .v4-tab{padding:7px 14px;border-radius:999px;border:1px solid #d7dee8;background:#fff;font-size:13px;cursor:pointer}
      .v4-tab.active{background:#0f172a;color:#fff;border-color:#0f172a}
      .v4-mono{font-variant-numeric:tabular-nums}
      .v4-note{font-size:12px;color:#64748b;margin:6px 0}
      .v4-inline{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .v4-qty{width:84px}
      .v4-del{color:#b91c1c;border:1px solid #fecaca;background:#fff;border-radius:8px;padding:7px 10px;cursor:pointer}
    `;
    document.head.appendChild(st);
  }

  async function loadSuppliers() {
    if (V4.suppliers.length) return;
    try { V4.suppliers = await getJSON('/api/wms/suppliers') || []; } catch (e) { V4.suppliers = []; }
  }
  async function loadProducts() {
    if (V4.products.length) return;
    try { V4.products = await getJSON('/api/wms/items') || []; } catch (e) { V4.products = []; }
  }
  async function loadUsers() {
    try { V4.users = await getJSON('/api/users') || []; } catch (e) { V4.users = []; }
  }

  /* ===================== MENU / ROUTES ===================== */
  function register() {
    const inbound = MENU.find(g => g.key === 'inbound');
    if (inbound && !inbound.items.some(i => i.k === 'v4carton'))
      inbound.items.push({ k: 'v4carton', t: 'Supplier Cartons' });
    const outbound = MENU.find(g => g.key === 'outbound');
    if (outbound && !outbound.items.some(i => i.k === 'v4fulfill'))
      outbound.items.push({ k: 'v4fulfill', t: 'Fulfillment' });
    const inventory = MENU.find(g => g.key === 'inventory');
    if (inventory && !inventory.items.some(i => i.k === 'v4report'))
      inventory.items.push({ k: 'v4report', t: 'V4 Reports' });
    Object.assign(TITLES, {
      v4carton: 'Supplier Cartons',
      v4fulfill: 'Fulfillment',
      v4report: 'V4 Reports'
    });
    PAGES.v4carton = cartonPage;
    PAGES.v4fulfill = fulfillPage;
    PAGES.v4report = reportPage;
  }

  /* ===================== CARTONS ===================== */
  async function cartonPage() {
    injectStyle();
    await loadSuppliers();
    const q = V4.q.carton;
    const data = await getJSON('/api/wms/v4/cartons' + qs(q));
    V4.cartons = data || [];
    const supOpts = '<option value="">All suppliers</option>' +
      V4.suppliers.map(s => `<option value="${esc(s.id)}" ${String(q.supplier_id) === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    const typeOpts = '<option value="">All types</option>' +
      Object.keys(CARTON_TYPES).map(k => `<option value="${k}" ${q.carton_type === k ? 'selected' : ''}>${CARTON_TYPES[k]}</option>`).join('');
    const statusOpts = ['', 'open', 'closed', 'shipped'].map(s =>
      `<option value="${s}" ${q.status === s ? 'selected' : ''}>${s === '' ? 'All statuses' : s.toUpperCase()}</option>`).join('');

    const rows = V4.cartons.map(c => {
      const qty = (c.items || []).reduce((a, i) => a + (Number(i.original_qty) || 0), 0);
      const ship = (c.items || []).reduce((a, i) => a + (Number(i.shipped_qty) || 0), 0);
      const rem = qty - ship;
      const loc = [...new Set((c.items || []).map(i => i.location).filter(Boolean))].join(', ');
      return `<tr>
        <td><strong>${esc(c.supplier_box_no || c.barcode)}</strong>${c.original_box_no ? `<div class="v4-note">Original: ${esc(c.original_box_no)}</div>` : ''}</td>
        <td>${CARTON_TYPES[c.carton_type] || esc(c.carton_type)}</td>
        <td>${esc(c.supplier_name || c.supplier || '')}</td>
        <td>${esc(c.lot_no || '')}</td>
        <td>${esc(c.asn_no || '')}</td>
        <td class="v4-mono">${num(qty)}</td>
        <td class="v4-mono">${num(ship)}</td>
        <td class="v4-mono">${num(rem)}</td>
        <td>${esc(loc)}</td>
        <td>${esc(c.pallet_no || '')}</td>
        <td>${badge(c.status)}</td>
        <td class="v4-actions" style="margin:0">
          <button class="btn-ghost" data-v4act="cartonView" data-id="${c.id}">View</button>
          <button class="btn-o" data-v4act="cartonSplit" data-id="${c.id}">Split</button>
        </td>
      </tr>`;
    }).join('');

    return head('Supplier Cartons',
      `<button class="btn-solid" data-v4act="cartonNew">+ Register Carton</button>`) +
      `<div class="filters">
        <div class="f-item"><label>Box / Barcode</label><input data-f="q" value="${esc(q.q)}" placeholder="Supplier box no. or barcode"></div>
        <div class="f-item"><label>Supplier</label><select data-f="supplier_id">${supOpts}</select></div>
        <div class="f-item"><label>Carton Type</label><select data-f="carton_type">${typeOpts}</select></div>
        <div class="f-item"><label>Status</label><select data-f="status">${statusOpts}</select></div>
        <div class="f-actions">
          <button class="btn-ghost" data-v4act="cartonReset">Clear</button>
          <button class="btn-green" data-v4act="cartonSearch">Search</button>
        </div>
      </div>
      <div class="card"><table class="wt">
        <thead><tr>
          <th>Supplier Box No.</th><th>Type</th><th>Supplier</th><th>Lot</th><th>ASN</th>
          <th>Qty</th><th>Shipped</th><th>Remaining</th><th>Location</th><th>Pallet</th><th>Status</th><th>Actions</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="12" class="empty">No cartons found.</td></tr>`}</tbody>
      </table></div>`;
  }

  function cartonLineRow(i) {
    return `<div class="v4-line" data-cline="${i}">
      <input data-cf="sku" list="v4-sku-list" placeholder="SKU / style" value="">
      <input data-cf="color" placeholder="Color" value="">
      <input data-cf="size" placeholder="Size" value="">
      <input data-cf="qty" type="number" min="1" step="1" placeholder="Qty" value="">
      <input data-cf="units_per_carton" type="number" min="0" step="1" placeholder="Units/ctn" value="">
      <input data-cf="location" placeholder="Location" value="">
      <button type="button" class="v4-del" data-v4act="cartonLineDel">Remove</button>
    </div>`;
  }
  function cartonFormHTML() {
    const supOpts = '<option value="">— select supplier —</option>' +
      V4.suppliers.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    const typeOpts = Object.keys(CARTON_TYPES).map(k =>
      `<option value="${k}">${CARTON_TYPES[k]}</option>`).join('');
    const skuOpts = V4.products.map(p =>
      `<option value="${esc(p.sku)}">${esc(p.name || '')}${p.color ? ' · ' + esc(p.color) : ''}</option>`).join('');
    return `
      <datalist id="v4-sku-list">${skuOpts}</datalist>
      <div class="v4-grid">
        <div class="v4-field"><label>Supplier Box No. *</label><input id="cf-box" placeholder="Unique supplier carton number"></div>
        <div class="v4-field"><label>Carton Type</label><select id="cf-type">${typeOpts}</select></div>
        <div class="v4-field"><label>Supplier</label><select id="cf-supplier">${supOpts}</select></div>
        <div class="v4-field"><label>Lot ID (optional)</label><input id="cf-lot" type="number" placeholder="Lot ID"></div>
        <div class="v4-field"><label>ASN ID (optional)</label><input id="cf-asn" type="number" placeholder="ASN ID"></div>
        <div class="v4-field"><label>Pallet No.</label><input id="cf-pallet" placeholder="Pallet number"></div>
        <div class="v4-field"><label>Gross Weight (kg)</label><input id="cf-gw" type="number" step="0.01" placeholder="0.00"></div>
        <div class="v4-field"><label>Net Weight (kg)</label><input id="cf-nw" type="number" step="0.01" placeholder="0.00"></div>
        <div class="v4-field"><label>Length (cm)</label><input id="cf-l" type="number" step="0.1" placeholder="0"></div>
        <div class="v4-field"><label>Width (cm)</label><input id="cf-w" type="number" step="0.1" placeholder="0"></div>
        <div class="v4-field"><label>Height (cm)</label><input id="cf-h" type="number" step="0.1" placeholder="0"></div>
        <div class="v4-field"><label>Volume (CBM)</label><input id="cf-vol" type="number" step="0.0001" placeholder="0.0000"></div>
      </div>
      <div class="v4-section">
        <h3>Carton Lines <span class="v4-note">Mixed styles, colors and sizes are allowed in one carton.</span></h3>
        <div class="v4-line" style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.04em">
          <span>SKU</span><span>Color</span><span>Size</span><span>Qty</span><span>Units/Ctn</span><span>Location</span><span></span>
        </div>
        <div id="cf-lines">${cartonLineRow(0)}</div>
        <button type="button" class="btn-ghost" data-v4act="cartonLineAdd">+ Add Line</button>
      </div>`;
  }
  async function cartonNew() {
    await loadProducts();
    openDrawer('Register Supplier Carton', cartonFormHTML(),
      `<button class="btn-ghost" data-v4act="closeDrawer">Cancel</button>
       <button class="btn-solid" data-v4act="cartonSave">Register Carton</button>`);
  }
  function readCartonLines() {
    return $$('#cf-lines [data-cline]').map(row => {
      const get = f => { const el = row.querySelector(`[data-cf="${f}"]`); return el ? el.value.trim() : ''; };
      return {
        sku: get('sku'), color: get('color'), size: get('size'),
        qty: parseInt(get('qty') || '0', 10),
        units_per_carton: parseInt(get('units_per_carton') || '0', 10),
        location: get('location')
      };
    }).filter(l => l.sku && l.qty > 0);
  }
  async function cartonSave() {
    const items = readCartonLines();
    if (!val('cf-box')) return toast('Supplier box number is required.', 'err');
    if (!items.length) return toast('Add at least one valid carton line with SKU and qty.', 'err');
    const body = {
      supplier_box_no: val('cf-box'),
      carton_type: val('cf-type'),
      supplier_id: numVal('cf-supplier') || null,
      lot_id: numVal('cf-lot') || null,
      asn_id: numVal('cf-asn') || null,
      pallet_no: val('cf-pallet'),
      gw: numVal('cf-gw'), nw: numVal('cf-nw'),
      length: numVal('cf-l'), width: numVal('cf-w'), height: numVal('cf-h'),
      volume: numVal('cf-vol'),
      items
    };
    try {
      const r = await postJSON('/api/wms/v4/cartons', body);
      closeDrawer();
      toast(`Carton ${r.data.supplier_box_no} registered.`);
      await openPage('v4carton');
    } catch (e) { toast(e.message, 'err'); }
  }
  async function cartonView(id) {
    const c = await getJSON('/api/wms/v4/cartons/' + id);
    const lines = (c.items || []).map(i => {
      const rem = (i.original_qty || 0) - (i.shipped_qty || 0);
      return `<tr>
        <td>${esc(i.color || '')}</td><td>${esc(i.size || '')}</td>
        <td class="v4-mono">${num(i.original_qty)}</td>
        <td class="v4-mono">${num(i.reserved_qty)}</td>
        <td class="v4-mono">${num(i.picked_qty)}</td>
        <td class="v4-mono">${num(i.shipped_qty)}</td>
        <td class="v4-mono">${num(rem)}</td>
        <td>${esc(i.location || '')}</td>
      </tr>`;
    }).join('');
    openDrawer(`Carton ${esc(c.supplier_box_no)}`, `
      <div class="v4-grid">
        <div class="v4-field"><label>Type</label><div>${CARTON_TYPES[c.carton_type] || esc(c.carton_type)}</div></div>
        <div class="v4-field"><label>Supplier</label><div>${esc(c.supplier_name || c.supplier || '')}</div></div>
        <div class="v4-field"><label>Lot</label><div>${esc(c.lot_no || '')}</div></div>
        <div class="v4-field"><label>ASN</label><div>${esc(c.asn_no || '')}</div></div>
        <div class="v4-field"><label>Original Box</label><div>${esc(c.original_box_no || '—')}</div></div>
        <div class="v4-field"><label>Pallet</label><div>${esc(c.pallet_no || '—')}</div></div>
        <div class="v4-field"><label>Gross / Net (kg)</label><div>${num(c.gw)} / ${num(c.nw)}</div></div>
        <div class="v4-field"><label>Dimensions (cm)</label><div>${num(c.length)} × ${num(c.width)} × ${num(c.height)}</div></div>
        <div class="v4-field"><label>Volume (CBM)</label><div>${num(c.volume)}</div></div>
        <div class="v4-field"><label>Status</label><div>${badge(c.status)}</div></div>
      </div>
      <div class="v4-section"><h3>Carton Lines</h3>
        <div class="card"><table class="wt">
          <thead><tr><th>Color</th><th>Size</th><th>Original</th><th>Reserved</th><th>Picked</th><th>Shipped</th><th>Remaining</th><th>Location</th></tr></thead>
          <tbody>${lines || '<tr><td colspan="8" class="empty">No lines.</td></tr>'}</tbody>
        </table></div>
      </div>`,
      `<button class="btn-ghost" data-v4act="closeDrawer">Close</button>
       <button class="btn-o" data-v4act="cartonSplit" data-id="${c.id}">Split Carton</button>`);
  }
  async function cartonSplit(id) {
    const c = await getJSON('/api/wms/v4/cartons/' + id);
    const multi = (c.items || []).length > 1;
    const lineOpts = (c.items || []).map(i => {
      const rem = (i.original_qty || 0) - (i.reserved_qty || 0) - (i.picked_qty || 0) - (i.shipped_qty || 0);
      return `<option value="${i.id}" ${rem <= 0 ? 'disabled' : ''}>${esc(i.color || '')} / ${esc(i.size || '')} — ${num(rem)} available</option>`;
    }).join('');
    openDrawer(`Split Carton ${esc(c.supplier_box_no)}`, `
      <p class="v4-note">The original box number is retained on the parent. The split creates a child carton and reduces the parent quantity.</p>
      <div class="v4-grid">
        ${multi ? `<div class="v4-field"><label>Carton Line *</label><select id="sp-item">${lineOpts}</select></div>` : ''}
        <div class="v4-field"><label>Quantity to Split *</label><input id="sp-qty" type="number" min="1" step="1" placeholder="Qty"></div>
        <div class="v4-field"><label>New Box No. (optional)</label><input id="sp-box" placeholder="Auto-generated if blank"></div>
        <div class="v4-field"><label>Child Location (optional)</label><input id="sp-loc" placeholder="Location"></div>
      </div>`,
      `<button class="btn-ghost" data-v4act="closeDrawer">Cancel</button>
       <button class="btn-solid" data-v4act="cartonSplitSave" data-id="${id}">Create Split</button>`);
  }
  async function cartonSplitSave(id) {
    const body = {
      qty: parseInt(val('sp-qty') || '0', 10),
      new_box_no: val('sp-box'),
      location: val('sp-loc')
    };
    const itemSel = document.getElementById('sp-item');
    if (itemSel) body.item_id = parseInt(itemSel.value, 10);
    if (!body.qty || body.qty <= 0) return toast('Enter a positive split quantity.', 'err');
    try {
      const r = await postJSON(`/api/wms/v4/cartons/${id}/split`, body);
      closeDrawer();
      toast(`Split created: ${r.data.child.supplier_box_no}`);
      await openPage('v4carton');
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ===================== FULFILLMENT ===================== */
  async function fulfillPage() {
    injectStyle();
    const q = V4.q.fulfill;
    const data = await getJSON('/api/wms/v4/orders' + qs(q));
    V4.orders = data || [];
    const statuses = ['', 'ORDERED', 'ALLOCATED', 'PICKED', 'SHIPPED'];
    const rows = V4.orders.map(o => `<tr>
      <td><strong>${esc(o.no)}</strong><div class="v4-note">${fmtDate(o.created_at)}</div></td>
      <td>${esc(o.customer_name || '')}</td>
      <td>${esc(o.po_no || '')}</td>
      <td>${esc(o.pt_no || '')}</td>
      <td>${esc(o.container_no || '')}</td>
      <td>${esc(o.control_by || '')}</td>
      <td>${badge(o.fulfill_status || 'ORDERED')}</td>
      <td class="v4-mono">${num(o.ordered_qty)}</td>
      <td class="v4-mono">${num(o.shipped_qty)}</td>
      <td class="v4-mono" style="color:${Number(o.remaining_qty) > 0 ? '#92400e' : ''}">${num(o.remaining_qty)}</td>
      <td class="v4-mono" style="color:${Number(o.short_qty) > 0 ? '#991b1b' : ''}">${num(o.short_qty)}</td>
      <td><button class="btn-solid" data-v4act="orderOpen" data-id="${o.id}">Open</button></td>
    </tr>`).join('');
    return head('Order Fulfillment', '') +
      `<div class="filters">
        <div class="f-item"><label>Search</label><input data-f="q" value="${esc(q.q)}" placeholder="Order / PO / PT / container"></div>
        <div class="f-item"><label>Status</label><select data-f="fulfill_status">
          ${statuses.map(s => `<option value="${s}" ${q.fulfill_status === s ? 'selected' : ''}>${s === '' ? 'All statuses' : s}</option>`).join('')}
        </select></div>
        <div class="f-item"><label>PO No.</label><input data-f="po_no" value="${esc(q.po_no)}"></div>
        <div class="f-item"><label>PT#</label><input data-f="pt_no" value="${esc(q.pt_no)}"></div>
        <div class="f-item"><label>Container</label><input data-f="container_no" value="${esc(q.container_no)}"></div>
        <div class="f-item"><label>Open only</label><select data-f="open">
          <option value="1" ${q.open === '1' ? 'selected' : ''}>Yes</option>
          <option value="" ${q.open === '' ? 'selected' : ''}>No</option>
        </select></div>
        <div class="f-actions">
          <button class="btn-ghost" data-v4act="fulfillReset">Clear</button>
          <button class="btn-green" data-v4act="fulfillSearch">Search</button>
        </div>
      </div>
      <div class="card"><table class="wt">
        <thead><tr>
          <th>Order</th><th>Customer</th><th>PO</th><th>PT#</th><th>Container</th><th>CONTROL#</th><th>Status</th>
          <th>Ordered</th><th>Shipped</th><th>Remaining</th><th>Short</th><th>Actions</th>
        </tr></thead>
        <tbody>${rows || '<tr><td colspan="12" class="empty">No orders match.</td></tr>'}</tbody>
      </table></div>`;
  }

  async function openOrder(id) {
    const [f, alloc, vas] = await Promise.all([
      getJSON(`/api/wms/v4/orders/${id}/fulfillment`),
      getJSON(`/api/wms/v4/orders/${id}/allocations`),
      getJSON(`/api/wms/v4/vas?order_id=${id}`)
    ]);
    V4.detail = { id, f, alloc: alloc || [], vas: vas || [] };
    renderOrderDrawer();
  }

  function renderOrderDrawer() {
    const { f, alloc, vas } = V4.detail;
    const o = f.order, t = f.totals;
    const controlDatalist = V4.users.length
      ? `<datalist id="v4-users">${V4.users.map(u => `<option value="${esc(u.username)}">${esc(u.name || u.username)}</option>`).join('')}</datalist>` : '';
    const lineRows = f.items.map(oi => {
      const openNeed = Math.max(0, (oi.ordered || 0) - (oi.shipped || 0) - (oi.allocated || 0) - (oi.picked || 0));
      return `<tr>
        <td><strong>${esc(oi.sku || '')}</strong><div class="v4-note">${esc(oi.name || '')}</div></td>
        <td>${esc(oi.want_color || oi.color || '')}</td>
        <td>${esc(oi.want_size || oi.size || '')}</td>
        <td class="v4-mono">${num(oi.ordered)}</td>
        <td class="v4-mono">${num(oi.allocated)}</td>
        <td class="v4-mono">${num(oi.picked)}</td>
        <td class="v4-mono">${num(oi.shipped)}</td>
        <td class="v4-mono" style="color:#92400e">${num(oi.remaining)}</td>
        <td class="v4-mono" style="color:#991b1b">${num(oi.short)}</td>
        <td>${badge(oi.fulfill_status || 'ORDERED')}</td>
        <td class="v4-actions" style="margin:0">
          <button class="btn-ghost" data-v4act="allocLine" data-id="${oi.id}" ${openNeed <= 0 ? 'disabled' : ''}>Allocate</button>
          <button class="btn-o" data-v4act="shortLine" data-id="${oi.id}" ${oi.remaining <= 0 ? 'disabled' : ''}>Short</button>
        </td>
      </tr>`;
    }).join('');

    const allocRows = alloc.map(a => `<tr>
      <td>${esc(a.sku || '')} / ${esc(a.color || '')} / ${esc(a.size || '')}</td>
      <td>${esc(a.supplier_box_no || '')}</td>
      <td>${esc(a.lot_no || '')}</td>
      <td>${esc(a.supplier || '')}</td>
      <td>${esc(a.location || '')}</td>
      <td class="v4-mono">${num(a.qty)}</td>
      <td>${badge(a.status)}</td>
      <td>${a.status === 'allocated' ? `<input type="checkbox" class="v4-pick" value="${a.id}" checked>` : ''}</td>
    </tr>`).join('');

    const vasRows = vas.map(v => `<tr>
      <td>${esc(v.no)}</td><td>${esc(v.service_type)}</td><td>${esc(v.sku || '')}</td>
      <td class="v4-mono">${num(v.qty)}</td><td>${badge(v.status)}</td>
      <td>${esc(v.note || '')}</td>
      <td>${v.status === 'pending' ? `<button class="btn-green" data-v4act="vasComplete" data-id="${v.id}">Complete</button>` : ''}</td>
    </tr>`).join('');

    const lineOpts = f.items.map(oi =>
      `<option value="${oi.id}">${esc(oi.sku || '')} / ${esc(oi.want_color || oi.color || '')} / ${esc(oi.want_size || oi.size || '')} — ${num(oi.remaining)} remaining</option>`).join('');

    openDrawer(`Order ${esc(o.no)} — Fulfillment`, `
      ${controlDatalist}
      <div class="v4-kpis">
        <div class="v4-kpi"><div class="n">${num(t.ordered)}</div><div class="l">Ordered</div></div>
        <div class="v4-kpi"><div class="n">${num(t.allocated)}</div><div class="l">Allocated</div></div>
        <div class="v4-kpi"><div class="n">${num(t.picked)}</div><div class="l">Picked</div></div>
        <div class="v4-kpi"><div class="n">${num(t.shipped)}</div><div class="l">Shipped</div></div>
        <div class="v4-kpi"><div class="n" style="color:#92400e">${num(t.remaining)}</div><div class="l">Remaining</div></div>
        <div class="v4-kpi"><div class="n" style="color:#991b1b">${num(t.short)}</div><div class="l">Short</div></div>
      </div>

      <div class="v4-section">
        <h3>Order Header</h3>
        <div class="v4-grid">
          <div class="v4-field"><label>PO No.</label><input id="oh-po" value="${esc(o.po_no || '')}"></div>
          <div class="v4-field"><label>PT# (customer provided, editable)</label><input id="oh-pt" value="${esc(o.pt_no || '')}"></div>
          <div class="v4-field"><label>Container No.</label><input id="oh-container" value="${esc(o.container_no || '')}"></div>
          <div class="v4-field"><label>CONTROL# (owner)</label><input id="oh-control" list="v4-users" value="${esc(o.control_by || '')}"></div>
          <div class="v4-field"><label>Ship Date</label><input id="oh-shipdate" type="date" value="${esc((o.ship_date || '').slice(0, 10))}"></div>
          <div class="v4-field"><label>Carrier</label><input id="oh-carrier" value="${esc(o.carrier || '')}"></div>
          <div class="v4-field" style="grid-column:1/-1"><label>Remark</label><input id="oh-remark" value="${esc(o.remark || '')}"></div>
        </div>
        <div class="v4-actions"><button class="btn-green" data-v4act="orderHeaderSave" data-id="${o.id}">Save Header</button></div>
      </div>

      <div class="v4-section">
        <h3>Order Lines</h3>
        <div class="card"><table class="wt">
          <thead><tr><th>Style</th><th>Color</th><th>Size</th><th>Ordered</th><th>Allocated</th><th>Picked</th><th>Shipped</th><th>Remaining</th><th>Short</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${lineRows || '<tr><td colspan="11" class="empty">No order lines.</td></tr>'}</tbody>
        </table></div>
      </div>

      <div class="v4-section">
        <h3>Allocation &amp; Picking</h3>
        <div class="v4-actions">
          <button class="btn-solid" data-v4act="allocAuto" data-id="${o.id}">Auto Allocate (FIFO)</button>
          <button class="btn-green" data-v4act="pickSelected" data-id="${o.id}">Pick Selected</button>
          <button class="btn-ghost" data-v4act="pickAll" data-id="${o.id}">Pick All Allocated</button>
        </div>
        <div class="card" style="margin-top:10px"><table class="wt">
          <thead><tr><th>Line</th><th>Box</th><th>Lot</th><th>Supplier</th><th>Location</th><th>Qty</th><th>Status</th><th>Pick</th></tr></thead>
          <tbody>${allocRows || '<tr><td colspan="8" class="empty">No allocations yet.</td></tr>'}</tbody>
        </table></div>
      </div>

      <div class="v4-section">
        <h3>Shipment</h3>
        <p class="v4-note">Enter the quantity to ship for each picked allocation. Partial shipment and reissue are supported. Reuse an existing shipment number by entering it below.</p>
        <div class="v4-grid">
          <div class="v4-field"><label>Shipment ID (optional, reuse)</label><input id="sh-id" type="number" placeholder="Existing shipment ID"></div>
          <div class="v4-field"><label>Ship Date</label><input id="sh-date" type="date" value="${esc((o.ship_date || '').slice(0, 10))}"></div>
          <div class="v4-field"><label>Carrier</label><input id="sh-carrier" value="${esc(o.carrier || '')}"></div>
        </div>
        <div class="v4-actions">
          <button class="btn-solid" data-v4act="shipAll" data-id="${o.id}">Ship All Picked</button>
        </div>
        <div id="sh-picked"></div>
      </div>

      <div class="v4-section">
        <h3>Shortage &amp; Reissue</h3>
        <p class="v4-note">Recording a shortage does not close the line. The remaining quantity stays open and can be allocated and shipped again.</p>
      </div>

      <div class="v4-section">
        <h3>Value-Added Services</h3>
        <div class="v4-grid">
          <div class="v4-field"><label>Service</label>
            <select id="vas-type">${VAS_TYPES.map(x => `<option>${x}</option>`).join('')}</select></div>
          <div class="v4-field"><label>Order Line</label><select id="vas-line"><option value="">Whole order</option>${lineOpts}</select></div>
          <div class="v4-field"><label>Quantity</label><input id="vas-qty" type="number" min="1" value="1"></div>
          <div class="v4-field"><label>Note</label><input id="vas-note" placeholder="Optional"></div>
        </div>
        <div class="v4-actions"><button class="btn-solid" data-v4act="vasAdd" data-id="${o.id}">Add Service</button></div>
        <div class="card" style="margin-top:10px"><table class="wt">
          <thead><tr><th>No.</th><th>Service</th><th>SKU</th><th>Qty</th><th>Status</th><th>Note</th><th>Action</th></tr></thead>
          <tbody>${vasRows || '<tr><td colspan="7" class="empty">No value-added services.</td></tr>'}</tbody>
        </table></div>
      </div>`);
    // render picked allocation ship inputs
    const picked = alloc.filter(a => a.status === 'picked');
    const box = document.getElementById('sh-picked');
    if (box) {
      box.innerHTML = picked.length ? `<div class="card" style="margin-top:10px"><table class="wt">
        <thead><tr><th>Allocation</th><th>Line</th><th>Box</th><th>Location</th><th>Picked Qty</th><th>Ship Qty</th></tr></thead>
        <tbody>${picked.map(a => `<tr>
          <td class="v4-mono">#${a.id}</td>
          <td>${esc(a.sku || '')} / ${esc(a.color || '')} / ${esc(a.size || '')}</td>
          <td>${esc(a.supplier_box_no || '')}</td>
          <td>${esc(a.location || '')}</td>
          <td class="v4-mono">${num(a.qty)}</td>
          <td><input type="number" class="v4-qty v4-ship-qty" data-aid="${a.id}" max="${a.qty}" min="1" value="${a.qty}"></td>
        </tr>`).join('')}</tbody>
      </table></div>
      <div class="v4-actions"><button class="btn-green" data-v4act="shipSelected" data-id="${o.id}">Ship Entered Quantities</button></div>`
        : '<p class="v4-note">No picked allocations ready to ship.</p>';
    }
  }

  async function orderHeaderSave(id) {
    const body = {
      po_no: val('oh-po'), pt_no: val('oh-pt'), container_no: val('oh-container'),
      control_by: val('oh-control'), ship_date: val('oh-shipdate'),
      carrier: val('oh-carrier'), remark: val('oh-remark')
    };
    try {
      await postJSON(`/api/wms/v4/orders/${id}/header`, body);
      toast('Order header saved.');
      await openOrder(id);
    } catch (e) { toast(e.message, 'err'); }
  }

  async function allocAuto(id) {
    try {
      const r = await postJSON(`/api/wms/v4/orders/${id}/allocate`, {});
      toast(`Allocated ${(r.created || []).length} line(s).`);
      await openOrder(id);
    } catch (e) { toast(e.message, 'err'); }
  }

  async function allocLine(oiId) {
    const f = V4.detail.f;
    const oi = f.items.find(x => x.id === oiId);
    if (!oi) return;
    const params = { product_id: oi.product_id };
    if (oi.want_color) params.color = oi.want_color;
    if (oi.want_size) params.size = oi.want_size;
    let rows = [];
    try { rows = await getJSON('/api/wms/v4/availability' + qs(params)) || []; } catch (e) { return toast(e.message, 'err'); }
    rows = rows.filter(r => Number(r.available) > 0);
    const body = rows.length ? `<div class="card"><table class="wt">
      <thead><tr><th>Box</th><th>Supplier</th><th>Lot</th><th>Location</th><th>On Hand</th><th>Allocated</th><th>Available</th><th>Allocate Qty</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td>${esc(r.supplier_box_no || '')}${r.original_box_no ? `<div class="v4-note">Orig: ${esc(r.original_box_no)}</div>` : ''}</td>
        <td>${esc(r.supplier || '')}</td><td>${esc(r.lot_id || '')}</td><td>${esc(r.location || '')}</td>
        <td class="v4-mono">${num(r.on_hand)}</td><td class="v4-mono">${num(r.allocated)}</td>
        <td class="v4-mono"><strong>${num(r.available)}</strong></td>
        <td><input type="number" class="v4-qty v4-alloc-qty" data-ci="${r.carton_item_id}" max="${r.available}" min="0" value="0"></td>
      </tr>`).join('')}</tbody></table></div>`
      : '<p class="v4-note">No available stock matches this line.</p>';
    openDrawer(`Allocate — ${esc(oi.sku || '')} / ${esc(oi.want_color || oi.color || '')} / ${esc(oi.want_size || oi.size || '')}`,
      `<p class="v4-note">Remaining to allocate: <strong>${num(oi.remaining)}</strong>. Select a quantity per carton line.</p>${body}`,
      `<button class="btn-ghost" data-v4act="closeDrawer">Cancel</button>
       <button class="btn-solid" data-v4act="allocLineSave" data-id="${oiId}">Allocate Selected</button>`);
  }
  async function allocLineSave(oiId) {
    const lines = $$('.v4-alloc-qty').map(inp => ({
      carton_item_id: Number(inp.dataset.ci), qty: parseInt(inp.value || '0', 10)
    })).filter(x => x.qty > 0);
    if (!lines.length) return toast('Enter a positive quantity for at least one carton.', 'err');
    const orderId = V4.detail.id;
    try {
      await postJSON(`/api/wms/v4/orders/${orderId}/allocate`, {
        lines: lines.map(x => ({ order_item_id: oiId, carton_item_id: x.carton_item_id, qty: x.qty }))
      });
      toast('Allocation saved.');
      await openOrder(orderId);
    } catch (e) { toast(e.message, 'err'); }
  }

  async function pickSelected(id) {
    const ids = $$('.v4-pick:checked').map(c => Number(c.value));
    if (!ids.length) return toast('Select at least one allocation.', 'err');
    try {
      const r = await postJSON(`/api/wms/v4/orders/${id}/pick`, { allocation_ids: ids });
      toast(`Picked ${r.picked} allocation(s).`);
      await openOrder(id);
    } catch (e) { toast(e.message, 'err'); }
  }
  async function pickAll(id) {
    try {
      const r = await postJSON(`/api/wms/v4/orders/${id}/pick`, {});
      toast(`Picked ${r.picked} allocation(s).`);
      await openOrder(id);
    } catch (e) { toast(e.message, 'err'); }
  }

  async function shipSelected(id) {
    const allocations = $$('.v4-ship-qty').map(inp => ({
      allocation_id: Number(inp.dataset.aid), qty: parseInt(inp.value || '0', 10)
    })).filter(x => x.qty > 0);
    if (!allocations.length) return toast('Enter a positive ship quantity.', 'err');
    const body = { allocations, ship_date: val('sh-date'), carrier: val('sh-carrier') };
    if (val('sh-id')) body.shipment_id = parseInt(val('sh-id'), 10);
    try {
      const r = await postJSON(`/api/wms/v4/orders/${id}/ship`, body);
      toast(`Shipped ${r.shipped_qty} units on shipment #${r.shipment_id}.`);
      await openOrder(id);
    } catch (e) { toast(e.message, 'err'); }
  }
  async function shipAll(id) {
    const body = { ship_date: val('sh-date'), carrier: val('sh-carrier') };
    if (val('sh-id')) body.shipment_id = parseInt(val('sh-id'), 10);
    try {
      const r = await postJSON(`/api/wms/v4/orders/${id}/ship`, body);
      toast(`Shipped ${r.shipped_qty} units on shipment #${r.shipment_id}.`);
      await openOrder(id);
    } catch (e) { toast(e.message, 'err'); }
  }

  async function shortLine(oiId) {
    const oi = V4.detail.f.items.find(x => x.id === oiId);
    if (!oi) return;
    openDrawer(`Record Shortage — ${esc(oi.sku || '')}`, `
      <p class="v4-note">Ordered ${num(oi.ordered)}, shipped ${num(oi.shipped)}, remaining ${num(oi.remaining)}. The line stays open for reissue.</p>
      <div class="v4-grid">
        <div class="v4-field"><label>Short Quantity</label><input id="sh-qty" type="number" min="0" max="${oi.remaining}" value="${oi.remaining}"></div>
        <div class="v4-field" style="grid-column:1/-1"><label>Reason</label><input id="sh-reason" placeholder="e.g. Supplier short pack, damaged carton"></div>
      </div>`,
      `<button class="btn-ghost" data-v4act="closeDrawer">Cancel</button>
       <button class="btn-solid" data-v4act="shortSave" data-id="${oiId}">Record Shortage</button>`);
  }
  async function shortSave(oiId) {
    const qty = parseInt(val('sh-qty') || '0', 10);
    if (qty < 0) return toast('Short quantity cannot be negative.', 'err');
    try {
      await postJSON(`/api/wms/v4/orders/${V4.detail.id}/short`, {
        lines: [{ order_item_id: oiId, qty, reason: val('sh-reason') }]
      });
      toast('Shortage recorded. Remaining quantity stays open.');
      await openOrder(V4.detail.id);
    } catch (e) { toast(e.message, 'err'); }
  }

  async function vasAdd(id) {
    const body = {
      order_id: id,
      service_type: val('vas-type'),
      qty: parseInt(val('vas-qty') || '0', 10),
      note: val('vas-note')
    };
    const line = val('vas-line');
    if (line) body.order_item_id = parseInt(line, 10);
    if (body.qty <= 0) return toast('Quantity must be greater than zero.', 'err');
    try {
      await postJSON('/api/wms/v4/vas', body);
      toast('Value-added service added.');
      await openOrder(id);
    } catch (e) { toast(e.message, 'err'); }
  }
  async function vasComplete(vid) {
    try {
      await postJSON(`/api/wms/v4/vas/${vid}/complete`, {});
      toast('Service marked complete.');
      await openOrder(V4.detail.id);
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ===================== REPORTS ===================== */
  async function reportPage() {
    injectStyle();
    const r = V4.q.report;
    const tabs = REPORTS.map(([k, label]) =>
      `<button class="v4-tab ${r.name === k ? 'active' : ''}" data-v4act="repTab" data-name="${k}">${label}</button>`).join('');
    let table = '<div class="empty">Select a report.</div>';
    try {
      const data = await getJSON(`/api/wms/v4/reports/${r.name}` + qs({ from: r.from, to: r.to }));
      const cols = data.columns || [];
      const rows = data.data || [];
      table = `<div class="v4-actions" style="margin-bottom:10px">
          <button class="btn-green" data-v4act="repExport">Export CSV (${rows.length} rows)</button>
          <span class="v4-note" style="margin:0">${rows.length} rows · ${cols.length} columns</span>
        </div>
        <div class="card" style="overflow:auto"><table class="wt">
          <thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map(row => `<tr>${cols.map(c => `<td class="v4-mono">${esc(row[c] === null || row[c] === undefined ? '' : row[c])}</td>`).join('')}</tr>`).join('')
            || '<tr><td colspan="' + cols.length + '" class="empty">No data in this date range.</td></tr>'}</tbody>
        </table></div>`;
      V4.reportData = { columns: cols, rows };
    } catch (e) {
      table = `<div class="empty">${esc(e.message)}</div>`;
    }
    return head('V4 Reports', '') +
      `<div class="v4-tabs">${tabs}</div>
       <div class="filters">
         <div class="f-item"><label>From</label><input type="date" data-f="from" value="${esc(r.from)}"></div>
         <div class="f-item"><label>To</label><input type="date" data-f="to" value="${esc(r.to)}"></div>
         <div class="f-actions">
           <button class="btn-ghost" data-v4act="repClear">Clear Dates</button>
           <button class="btn-green" data-v4act="repSearch">Apply</button>
         </div>
       </div>${table}`;
  }

  /* ===================== EVENTS ===================== */
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-v4act]');
    if (!b) return;
    const act = b.dataset.v4act;
    const id = b.dataset.id ? Number(b.dataset.id) : null;
    try {
      switch (act) {
        case 'closeDrawer': closeDrawer(); break;
        case 'cartonSearch': {
          V4.q.carton = readFilter('carton'); await openPage('v4carton'); break;
        }
        case 'cartonReset':
          V4.q.carton = { q: '', supplier_id: '', carton_type: '', status: '' };
          await openPage('v4carton'); break;
        case 'cartonNew': await cartonNew(); break;
        case 'cartonLineAdd': {
          const wrap = document.getElementById('cf-lines');
          const n = wrap.querySelectorAll('[data-cline]').length;
          wrap.insertAdjacentHTML('beforeend', cartonLineRow(n)); break;
        }
        case 'cartonLineDel': {
          const row = b.closest('[data-cline]');
          if (row) row.remove(); break;
        }
        case 'cartonSave': await cartonSave(); break;
        case 'cartonView': await cartonView(id); break;
        case 'cartonSplit': await cartonSplit(id); break;
        case 'cartonSplitSave': await cartonSplitSave(id); break;

        case 'fulfillSearch': {
          V4.q.fulfill = readFilter('fulfill'); await openPage('v4fulfill'); break;
        }
        case 'fulfillReset':
          V4.q.fulfill = { q: '', open: '1', fulfill_status: '', po_no: '', pt_no: '', container_no: '' };
          await openPage('v4fulfill'); break;
        case 'orderOpen': await loadUsers().then(() => openOrder(id)); break;
        case 'orderHeaderSave': await orderHeaderSave(id); break;
        case 'allocAuto': await allocAuto(id); break;
        case 'allocLine': await allocLine(id); break;
        case 'allocLineSave': await allocLineSave(id); break;
        case 'pickSelected': await pickSelected(id); break;
        case 'pickAll': await pickAll(id); break;
        case 'shipSelected': await shipSelected(id); break;
        case 'shipAll': await shipAll(id); break;
        case 'shortLine': await shortLine(id); break;
        case 'shortSave': await shortSave(id); break;
        case 'vasAdd': await vasAdd(id); break;
        case 'vasComplete': await vasComplete(id); break;

        case 'repTab':
          V4.q.report.name = b.dataset.name; await openPage('v4report'); break;
        case 'repSearch': {
          V4.q.report.from = val('from'); V4.q.report.to = val('to');
          await openPage('v4report'); break;
        }
        case 'repClear':
          V4.q.report.from = ''; V4.q.report.to = ''; await openPage('v4report'); break;
        case 'repExport': {
          const d = V4.reportData;
          if (!d || !d.rows.length) return toast('No rows to export.', 'err');
          downloadCSV(`${V4.q.report.name}.csv`, d.columns, d.rows);
          toast('CSV exported.'); break;
        }
      }
    } catch (err) {
      toast(err.message || 'Action failed.', 'err');
    }
  });

  function readFilter(scope) {
    const out = {};
    document.querySelectorAll('#page [data-f]').forEach(el => {
      out[el.dataset.f] = (el.value || '').trim();
    });
    return Object.assign({}, V4.q[scope], out);
  }

  register();
})();
