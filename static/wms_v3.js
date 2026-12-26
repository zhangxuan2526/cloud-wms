/* ===================================================================
   CloudWMS · V3「办公室版」前端
   -------------------------------------------------------------------
   这一版的前提变了：仓库现场不再操作任何东西，全部由办公室在电脑上录。
   所以界面围绕「一张单一次录完」来排：
     · 入库 = 建单即入库（款 × 色 × 码矩阵填数），不再有「收货」按钮
     · 出库 = 零校验建单，缺货只挂未发，不挡人
     · 发运 = 一次装车发运一张发运单，可以分批、可以只发一部分
     · 仓储费 = 一次收柜一个批次，一次性总价 USD，全部出清才停计费
   本文件在 wms.js 之后加载，直接覆盖 PAGES / ACT 里对应的旧实现。
   =================================================================== */
(function () {
  const D = document;
  const $v = (s, root) => (root || D).querySelector(s);
  const $$v = (s, root) => Array.from((root || D).querySelectorAll(s));
  const gv = id => { const e = D.getElementById(id); return e ? String(e.value == null ? '' : e.value).trim() : ''; };
  const nv = id => { const e = D.getElementById(id); return e ? (Number(e.value) || 0) : 0; };
  const pad = n => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', 'FREE'];
  const sizeRank = s => { const i = SIZE_ORDER.indexOf(String(s || '').toUpperCase()); return i < 0 ? 99 : i; };
  const money = v => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const MODES = [['sea', '海运整柜 FCL'], ['lcl', '海运拼箱 LCL'], ['air', '空运 Air'],
                 ['road', '卡车整车 FTL'], ['ltl', '卡车零担 LTL'], ['rail', '铁路 Rail'], ['courier', '快递 Courier']];
  const MODE_CN = { sea: '海运整柜 FCL', lcl: '海运拼箱 LCL', air: '空运 Air',
                    road: '卡车整车 FTL', ltl: '卡车零担 LTL', rail: '铁路 Rail', courier: '快递 Courier' };
  const DIFFS = [['none', '正常'], ['short', '短装'], ['over', '多装'], ['damaged', '破箱'], ['wrong_color', '颜色不符'], ['wrong_size', '尺码不符'], ['other', '其他']];
  const DIFF_CN = { none: '正常', short: '短装', over: '多装', damaged: '破箱', wrong_color: '颜色不符', wrong_size: '尺码不符', other: '其他' };
  const TRADE_CN = { general: '一般贸易', bonded: '保税', reexport: '复出口', transit: '中转' };
  const LINE_IN = { ok: ['已入库', 'green'], pending: ['待客户确认', 'amber'], rejected: ['已拒收', 'red'] };
  const VAS_CN = { retag: '换吊牌 Re-tag', repack: '换包装 Re-pack', relabel: '重贴标 Re-label',
                   inspect: '开箱检验 Inspect', defect: '不良品处理 Defect' };
  const VAS_ST = { pending: ['待认领', 'amber'], working: ['作业中', 'violet'],
                   done: ['已完成', 'green'], cancelled: ['已取消', 'grey'] };
  const vasPill = st => { const m = VAS_ST[st] || [st || '-', 'grey'];
    return `<span class="pill ${m[1]}">${m[0]}</span>`; };
  const STATE_CN = { ok: ['可发', 'green'], short: ['库存不足', 'amber'], empty: ['缺货', 'red'], done: ['已发完', 'grey'], unmatched: ['未匹配', 'violet'] };

  /* ---------- 数据 ---------- */
  const V3 = { cache: {}, b: null };
  async function v3get(k, fn, force) {
    if (V3.cache[k] && !force) return V3.cache[k];
    const v = await fn();
    V3.cache[k] = v;
    return v;
  }
  const drop = k => { if (k) V3.cache[k] = null; else V3.cache = {}; };

  async function customers() { return v3get('cust', async () => (await api('/api/customers')).data || []); }
  async function locations() { return v3get('loc', async () => (await api('/api/wms/locations')).data || []); }
  async function items() { return v3get('items', async () => (await api('/api/wms/items')).data || []); }
  async function suppliers() { return v3get('sup', async () => (await api('/api/wms/suppliers')).data || []); }
  const supOpts = (list, selId) => ['<option value="">— 不指定 / 未建档 —</option>'].concat((list || []).map(c =>
    `<option value="${c.id}" ${String(c.id) === String(selId) ? 'selected' : ''}>${esc(c.name)}${c.code ? ' · ' + esc(c.code) : ''}</option>`)).join('');
  async function spuOf(code) {
    const s = String(code || '').trim().toUpperCase();
    if (!s) return null;
    return v3get('spu:' + s, async () => {
      try { return (await api('/api/spus/' + encodeURIComponent(s))).data; } catch (e) { return null; }
    });
  }
  const custName = (list, id) => { const c = (list || []).find(x => String(x.id) === String(id)); return c ? c.name : ''; };
  const custOpts = (list, selId) => (list || []).map(c =>
    `<option value="${c.id}" ${String(c.id) === String(selId) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const locOpts = (list, sel) => (list || []).map(l =>
    `<option value="${esc(l.code)}" ${String(l.code) === String(sel) ? 'selected' : ''}>${esc(l.code)}</option>`).join('');

  const inPill = s => { const x = LINE_IN[s || 'ok'] || [s, 'grey']; return `<span class="pill ${x[1]}">${x[0]}</span>`; };
  const stPill = s => { const x = STATE_CN[s || 'ok'] || [s, 'grey']; return `<span class="pill ${x[1]}">${x[0]}</span>`; };
  const STATUS_CN = {
    draft: ['草稿', 'grey'], created: ['待发运', 'amber'], partial: ['部分发运', 'blue'],
    shipped: ['已发运', 'green'], confirmed: ['已确认', 'green'], cancelled: ['已取消', 'grey'],
    open: ['待入库', 'amber'], closed: ['已完成', 'green'], voided: ['已作废', 'red']
  };
  const v3Status = s => { const x = STATUS_CN[s] || [s, 'grey']; return `<span class="pill ${x[1]}">${x[0]}</span>`; };
  const PRIO_CN = { normal: ['普通', 'grey'], urgent: ['加急', 'amber'], critical: ['特急', 'red'] };
  const v3Prio = v => { const x = PRIO_CN[v || 'normal'] || [v, 'grey']; return `<span class="pill ${x[1]}">${x[0]}</span>`; };
  const dueCell = (due, status) => {
    if (!due) return '-';
    const late = (status === 'created' || status === 'partial') && due < today();
    return `<span class="${late ? 'due-late' : ''}">${esc(due)}${late ? ' ⚠' : ''}</span>`;
  };

  /* ================================================================
     矩阵录入：款号 → 颜色 × 尺码 → 填数
     ================================================================ */
  function paintMatrix(mode) {
    const box = D.getElementById('v3mx');
    if (!box) return;
    const st = V3.b;
    if (!st.spu) { box.innerHTML = '<div class="mx-hint">请先输入款号，再载入款式</div>'; return; }
    const vars = st.spu.variants || [];
    const colors = [];
    vars.forEach(v => { const c = v.color || '-'; if (!colors.includes(c)) colors.push(c); });
    colors.sort((a, b) => String(a).localeCompare(String(b)));
    const sizes = Array.from(new Set(vars.map(v => v.size || '-'))).sort((a, b) => sizeRank(a) - sizeRank(b) || String(a).localeCompare(String(b)));
    const find = (c, s) => vars.find(v => (v.color || '-') === c && (v.size || '-') === s);
    let h = `<div class="mx-title">${esc(st.spu.code)} · ${esc(st.spu.name)}
        <button class="mx-ren-txt" data-v3="rnspu" data-id="${st.spu.id}" data-name="${esc(st.spu.name)}">✎ 改款名</button>
        <span class="mx-sub">${colors.length} 色 × ${sizes.length} 码 · 在库合计 ${num(st.spu.total_qty || 0)}</span></div>`;
    h += `<div class="mx-scroll"><table class="mx"><thead><tr><th class="mx-corner">颜色 \\ 尺码</th>`;
    sizes.forEach(s => { h += `<th>${esc(s)}</th>`; });
    h += `<th class="mx-tot">行合计</th></tr></thead><tbody>`;
    colors.forEach(c => {
      h += `<tr><th class="mx-color">${esc(c)}<span class="mx-ren" data-v3="rncolor" data-id="${st.spu.id}" data-from="${esc(c)}" title="改颜色名">✎</span></th>`;
      sizes.forEach(s => {
        const v = find(c, s);
        if (!v) { h += `<td class="mx-na">·</td>`; return; }
        const oh = Number(v.total_qty || 0);
        const locTxt = (v.locs && v.locs.length)
          ? v.locs.map(l => l.location + (mode === 'out' ? ' (' + num(l.qty) + ')' : '')).join(' / ') : '';
        h += `<td class="mx-cell" data-color="${esc(c)}" data-size="${esc(s)}" data-sku="${esc(v.sku)}" data-oh="${oh}" data-loc="${esc(locTxt)}">
            <input type="number" min="0" step="1" class="mx-in" data-sku="${esc(v.sku)}" data-color="${esc(c)}" data-size="${esc(s)}">
            <div class="mx-oh">${mode === 'out' ? '在库 ' + num(oh) + (locTxt ? ' · ' + esc(locTxt) : '') : esc(v.sku)}</div></td>`;
      });
      h += `<td class="mx-tot" data-rowtot="${esc(c)}">0</td></tr>`;
    });
    h += `</tbody></table></div>`;
    h += `<div class="mx-foot"><span>键盘也能用：Tab 换格、↑↓ 改数量</span>
        <span id="mxsum" class="mx-sub" style="margin-left:auto"></span>
        <button class="btn-dash mini" data-v3="mxclear">清空</button></div>`;
    box.innerHTML = h;
    $$v('#v3mx .mx-in').forEach(inp => {
      inp.addEventListener('input', () => {
        const cell = inp.closest('.mx-cell');
        const c = cell.dataset.color;
        let t = 0;
        $$v(`#v3mx .mx-in[data-color="${c}"]`).forEach(x => { t += Number(x.value) || 0; });
        const td = $v(`#v3mx td[data-rowtot="${c}"]`);
        if (td) td.textContent = t ? num(t) : 0;
        mxSum();
      });
      inp.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const all = $$v('#v3mx .mx-in');
        const i = all.indexOf(inp);
        if (i >= 0 && all[i + 1]) all[i + 1].focus();
      });
    });
  }

  /* 矩阵里的数量就是这个单子的明细，不再单独「加入明细」 */
  function mxPicks() {
    const st = V3.b;
    if (!st || !st.spu) return [];
    const vars = st.spu.variants || [];
    const locEl = D.getElementById('v3_loc');
    const defLoc = locEl ? locEl.value : '';
    const out = [];
    $$v('#v3mx .mx-in').forEach(inp => {
      const q = Number(inp.value) || 0;
      if (q <= 0) return;
      const v = vars.find(x => x.sku === inp.dataset.sku);
      if (!v) return;
      const loc = (st.mode === 'in' && defLoc) ? defLoc : ((v.locs && v.locs.length) ? v.locs[0].location : defLoc);
      out.push({ sku: v.sku, name: st.spu.name, color: v.color, size: v.size,
                 qty: q, on_hand: v.total_qty || 0, location: loc,
                 diff_type: 'none', line_status: 'ok', remark: '' });
    });
    return out;
  }

  /* ---- 托盘板数：40×48 英寸，按箱规排布 ---- */
  const PLATE = [121.92, 101.6];
  function perLayer(cw, ch) {
    let best = 0;
    [[cw, ch], [ch, cw]].forEach(([w, h]) => {
      if (!(w > 0) || !(h > 0)) return;
      const a = Math.floor(PLATE[0] / w), b = Math.floor(PLATE[1] / h);
      best = Math.max(best, a * b);
    });
    return best;
  }
  function skuOf(it, sku) { return (it || []).find(x => x.sku === sku) || {}; }

  function palletMix(picks, heightIn, group) {
    const its = (V3.b && V3.b.items) || [];
    const H = Number(heightIn || 80) * 2.54;
    const buckets = {};
    let cartons = 0, nw = 0, gw = 0, m3 = 0;
    picks.forEach(p => {
      const it = skuOf(its, p.sku);
      const pcs = Number(it.pcs_per_ctn || 0);
      const n = pcs ? Math.ceil(p.qty / pcs) : Number(it.ctn_count || 0);
      if (!n) return;
      cartons += n;
      nw += n * Number(it.ctn_nw || 0);
      gw += n * Number(it.ctn_gw || 0);
      if (it.ctn_l && it.ctn_w && it.ctn_h) m3 += n * it.ctn_l * it.ctn_w * it.ctn_h / 1e6;
      const key = group === 'color' ? (it.spu || '') + '|' + (it.color || '') : (it.spu || 'x');
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push({ n: n, l: Number(it.ctn_l || 0), w: Number(it.ctn_w || 0), h: Number(it.ctn_h || 0) });
    });
    let pallets = 0;
    Object.keys(buckets).forEach(k => {
      const dims = {};
      buckets[k].forEach(c => {
        if (!(c.l > 0 && c.w > 0 && c.h > 0)) return;
        const dk = [c.l, c.w, c.h].join('x');
        dims[dk] = dims[dk] || { l: c.l, w: c.w, h: c.h, n: 0 };
        dims[dk].n += c.n;
      });
      Object.keys(dims).forEach(dk => {
        const d = dims[dk];
        const pl = perLayer(d.l, d.w), layers = Math.floor(H / d.h), per = pl * layers;
        pallets += per ? Math.ceil(d.n / per) : 0;
      });
    });
    return { pallets: pallets, cartons: cartons, nw: nw, gw: gw, m3: m3 };
  }

  /* 建议板数：只有填了实收数据才给建议，且只是实际板数下面的一行灰字 */
  function palHint(mix) {
    const el = D.getElementById('v3_pala');
    if (!el) return;
    const H = Number((D.getElementById('v3_palh') || {}).value) || 80;
    const g = i => Number((D.getElementById(i) || {}).value) || 0;
    const ctn = g('v3_rc_ctn'), L = g('v3_rc_l'), W = g('v3_rc_w'), CH = g('v3_rc_h');
    if (ctn && L && W && CH) {
      const per = Math.max(1, Math.floor(48 * 40 * H / (L * W * CH)));
      el.textContent = '系统建议 ' + Math.ceil(ctn / per) + ' 板：' + ctn + ' 箱，' +
        L + ' × ' + W + ' × ' + CH + '″，每板约 ' + per + ' 箱（48 × 40 × ' + H + '″）';
    } else if (mix && mix.pallets) {
      el.textContent = '系统建议 ' + mix.pallets + ' 板：按商品主数据的箱规估算，共 ' + mix.cartons + ' 箱';
    } else {
      el.textContent = '';
    }
  }

  function mxSum() {
    const ps = mxPicks();
    const el = D.getElementById('mxsum');
    if (el) el.textContent = ps.length ? '已填 ' + ps.length + ' 行 · 共 ' + num(ps.reduce((a, x) => a + x.qty, 0)) + ' 件' : '';
    const hEl = D.getElementById('v3_palh'), gEl = D.getElementById('v3_palg');
    if (!hEl) return;
    const st = palletMix(ps, hEl.value, gEl.value);
    palHint(st);
    const c = D.getElementById('v3_calcout');
    if (c) c.value = st.cartons ? (st.cartons + ' 箱 · 毛重 ' + num(Math.round(st.gw * 10) / 10) + ' kg · ' + (Math.round(st.m3 * 1000) / 1000) + ' m³') : '';
  }

  function paintLines() {
    const box = D.getElementById('v3lines');
    if (!box) return;
    const st = V3.b;
    const rows = st.rows;
    if (!rows.length) {
      box.innerHTML = '<div class="mx-hint">尚未添加明细：在矩阵中填写数量后加入明细，或使用粘贴导入。</div>';
      return;
    }
    const mode = st.mode;
    let tq = 0;
    rows.forEach(r => { tq += Number(r.qty) || 0; });
    let h = `<table class="lines"><thead><tr><th>SKU</th><th>品名</th><th>颜色 / 尺码</th>
      <th class="num">数量</th>`;
    if (mode === 'out') h += `<th class="num">在库</th>`;
    if (mode === 'in') h += `<th>差异</th><th>库位</th><th>处理</th>`;
    h += `<th>备注</th><th></th></tr></thead><tbody>`;
    rows.forEach((r, i) => {
      h += `<tr data-i="${i}">
        <td class="mono">${r.sku ? esc(r.sku) : `<span class="pill red">无此货</span>`}</td>
        <td>${esc(r.raw_text || r.name || '-')}</td>
        <td>${esc([r.color, r.size].filter(Boolean).join(' / ') || '-')}</td>
        <td class="num"><input type="number" min="0" class="li-qty" data-i="${i}" value="${r.qty || 0}" style="width:70px"></td>`;
      if (mode === 'out') {
        const oh = Number(r.on_hand || 0);
        h += `<td class="num ${oh < (r.qty || 0) ? 'warn' : ''}">${num(oh)}</td>`;
      }
      if (mode === 'in') {
        h += `<td><select class="li-diff" data-i="${i}">${DIFFS.map(([k, t]) =>
          `<option value="${k}" ${r.diff_type === k ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
          <td><input class="li-loc" data-i="${i}" value="${esc(r.location || '')}" placeholder="默认" style="width:78px"></td>
          <td><select class="li-ls" data-i="${i}">${Object.entries(LINE_IN).map(([k, v]) =>
            `<option value="${k}" ${r.line_status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></td>`;
      }
      h += `<td><input class="li-rm" data-i="${i}" value="${esc(r.remark || '')}" placeholder="备注" style="width:100%"></td>
        <td><button class="xmini" data-v3="del" data-i="${i}">✕</button></td></tr>`;
    });
    h += `</tbody><tfoot><tr><td colspan="3">合计 ${rows.length} 行</td><td class="num">${num(tq)}</td>
      <td colspan="${mode === 'in' ? 6 : 5}"></td></tr></tfoot></table>`;
    box.innerHTML = h;
    $$v('#v3lines .li-qty').forEach(x => x.addEventListener('input', () => {
      st.rows[Number(x.dataset.i)].qty = Math.max(0, Number(x.value) || 0);
    }));
    $$v('#v3lines .li-diff').forEach(x => x.addEventListener('change', () => { st.rows[Number(x.dataset.i)].diff_type = x.value; }));
    $$v('#v3lines .li-ls').forEach(x => x.addEventListener('change', () => { st.rows[Number(x.dataset.i)].line_status = x.value; }));
    $$v('#v3lines .li-loc').forEach(x => x.addEventListener('input', () => { st.rows[Number(x.dataset.i)].location = x.value.trim(); }));
    $$v('#v3lines .li-rm').forEach(x => x.addEventListener('input', () => { st.rows[Number(x.dataset.i)].remark = x.value; }));
  }

  function addRows(list) {
    const st = V3.b;
    (list || []).forEach(r => {
      const q = Math.max(0, Number(r.qty) || 0);
      if ((!r.sku && !r.raw_text) || !q) return;   // 无款号但带客户原文=缺口行，也要留下
      const hit = r.sku ? st.rows.find(x => x.sku === r.sku) : null;
      if (hit) {
        hit.qty = (Number(hit.qty) || 0) + q;
        if (r.remark) hit.remark = [hit.remark, r.remark].filter(Boolean).join('; ');
      } else {
        st.rows.push(Object.assign({ diff_type: 'none', line_status: 'ok', remark: '', location: '' }, r, { qty: q }));
      }
    });
    paintLines();
  }

  /* ---------- 三张单的抽屉 ---------- */
  async function openBuilder(mode, keepHdr) {
    const hdr = keepHdr || {};
    V3.b = { mode, rows: (keepHdr && keepHdr.__rows) || [], spu: null, hdr };
    if (V3.b.hdr.__rows) delete V3.b.hdr.__rows;
    return drawBuilder();
  }

  function snapHdr() {
    const h = {};
    ['v3_cust', 'v3_arrived', 'v3_loc', 'v3_ctr', 'v3_bl', 'v3_tm', 'v3_charge', 'v3_chargenote',
      'v3_ref', 'v3_due', 'v3_dest', 'v3_inc', 'v3_rm',
      'v3_rc_ctn', 'v3_rc_gw', 'v3_rc_l', 'v3_rc_w', 'v3_rc_h', 'v3_rc_cbm'].forEach(k => {
      const e = D.getElementById(k);
      if (e) h[k] = e.value;
    });
    return h;
  }

  async function drawBuilder() {
    const [cs, locs, its, sups] = await Promise.all([customers(), locations(), items(), suppliers()]);
    const mode = V3.b.mode;
    const V = V3.b.hdr || {};
    const sel = (k, dflt) => (V[k] == null ? dflt : V[k]);
    const spuCodes = Array.from(new Set((its || []).map(i => i.spu).filter(Boolean)));
    V3.b.items = its || [];
    const headIn = `<div class="f2">
           <div class="field"><span>客户 <i class="u no-i18n">Bill To</i> *</span>
             <div class="pick-inline">
               <select id="v3_cust">${custOpts(cs, sel('v3_cust', ''))}</select>
               <button class="btn-dash mini" data-v3="newcust">＋ 新建</button>
             </div></div>
           <div class="field"><span>到货日 <i class="u no-i18n">Arrived</i> *</span><input id="v3_arrived" type="date" value="${esc(sel('v3_arrived', today()))}"></div>
           <div class="field"><span>柜号 <i class="u no-i18n">Container</i></span><input id="v3_ctr" placeholder="MSKU 4712 883" value="${esc(sel('v3_ctr', ''))}"></div>
           <div class="field"><span>提单号 <i class="u no-i18n">B/L</i></span><input id="v3_bl" placeholder="BL-SHA-2026-0118" value="${esc(sel('v3_bl', ''))}"></div>
           <div class="field"><span>贸易方式 <i class="u no-i18n">Trade mode</i></span><select id="v3_tm">
             <option value="general">一般贸易</option><option value="bonded">保税</option>
             <option value="reexport">复出口</option><option value="transit">中转</option></select></div>
           <div class="field"><span>仓储费 <i class="u no-i18n">Storage fee · USD</i></span><input id="v3_charge" type="number" min="0" step="0.01" placeholder="0.00" value="${esc(sel('v3_charge', ''))}"></div>
           <div class="field"><span>费用备注 <i class="u no-i18n">Fee note</i></span><input id="v3_chargenote" placeholder="这笔仓储费的说明，例如 1 个 40HQ 一次性预收" value="${esc(sel('v3_chargenote', ''))}"></div>
           <div class="field"><span>发票号 <i class="u no-i18n">Invoice</i></span><input id="v3_inv" placeholder="ESSF26137" value="${esc(sel('v3_inv', ''))}"></div>
           <div class="field"><span>船名 <i class="u no-i18n">Vessel</i></span><input id="v3_vessel" placeholder="MATSON WAIKIKI" value="${esc(sel('v3_vessel', ''))}"></div>
           <div class="field"><span>航次 <i class="u no-i18n">Voyage</i></span><input id="v3_voyage" placeholder="026E" value="${esc(sel('v3_voyage', ''))}"></div>
           <div class="field"><span>ETD</span><input id="v3_etd" type="date" value="${esc(sel('v3_etd', ''))}"></div>
           <div class="field"><span>供应商 <i class="u no-i18n">Vendor</i> *</span>
             <div class="pick-inline">
               <select id="v3_sup">${supOpts(sups, sel('v3_sup', ''))}</select>
               <button class="btn-dash mini" data-v3="newsup">＋ 新建</button>
             </div></div>
           <div class="field"><span>来货批次号 <i class="u no-i18n">Lot</i> *</span>
             <input id="v3_lotno" placeholder="默认取发票号，可按客户习惯改" value="${esc(sel('v3_lotno', ''))}"></div>
         </div>`;
    const headOut = `<div class="f2">
           <div class="field"><span>客户 <i class="u no-i18n">Bill To</i> *</span>
             <div class="pick-inline">
               <select id="v3_cust">${custOpts(cs, sel('v3_cust', ''))}</select>
               <button class="btn-dash mini" data-v3="newcust">＋ 新建</button>
             </div></div>
           <div class="field"><span>客户单号 <i class="u no-i18n">Customer ref</i></span><input id="v3_ref" placeholder="客户 PO 号" value="${esc(sel('v3_ref', ''))}"></div>
           <div class="field"><span>要求交期 <i class="u no-i18n">Due date</i></span><input id="v3_due" type="date" value="${esc(sel('v3_due', ''))}"></div>
           <div class="field"><span>优先级 <i class="u no-i18n">Priority</i></span><select id="v3_prio">
             <option value="normal">普通</option><option value="urgent">加急</option>
             <option value="critical">特急</option></select></div>
           <div class="field"><span>目的地 <i class="u no-i18n">Destination</i></span><input id="v3_dest" placeholder="Los Angeles" value="${esc(sel('v3_dest', ''))}"></div>
           <div class="field"><span>SF PO#</span><input id="v3_sfpo" placeholder="01261236" value="${esc(sel('v3_sfpo', ''))}"></div>
           <div class="field"><span>发票号 <i class="u no-i18n">Invoice</i></span><input id="v3_inv" placeholder="ESSF26137" value="${esc(sel('v3_inv', ''))}"></div>
           <div class="field"><span>船名 <i class="u no-i18n">Vessel</i></span><input id="v3_vessel" placeholder="MATSON WAIKIKI" value="${esc(sel('v3_vessel', ''))}"></div>
           <div class="field"><span>航次 <i class="u no-i18n">Voyage</i></span><input id="v3_voyage" placeholder="026E" value="${esc(sel('v3_voyage', ''))}"></div>
           <div class="field"><span>ETD</span><input id="v3_etd" type="date" value="${esc(sel('v3_etd', ''))}"></div>
           <div class="field"><span>柜号 <i class="u no-i18n">Container</i></span><input id="v3_ctr" placeholder="MATU4608437" value="${esc(sel('v3_ctr', ''))}"></div>
           <div class="field"><span>AWB 空运单号</span><input id="v3_awb" placeholder="JXU62671458" value="${esc(sel('v3_awb', ''))}"></div>
           <div class="field"><span>PRO #</span><input id="v3_pro" placeholder="4890" value="${esc(sel('v3_pro', ''))}"></div>
           <div class="field"><span>Via</span><input id="v3_via" placeholder="CUSTOM LOCAL PICKUP" value="${esc(sel('v3_via', ''))}"></div>
         </div>`;
    const locField = mode === 'in'
      ? `<div class="field"><span>入库库位 <i class="u no-i18n">Location</i></span><select id="v3_loc">${locOpts(locs, sel('v3_loc', ''))}</select></div>` : '';
    const nsLocField = `<div class="field"><span>入库库位 <i class="u no-i18n">Location</i></span><select id="ns_loc">${locOpts(locs, '')}</select></div>`;
    openDrawer(mode === 'in' ? '新建入库单' : '新建出库单', `
      ${mode === 'in' ? headIn : headOut}
      <div class="sec-t">① 选款 <i class="u no-i18n">Select style</i> <span class="mx-sub">输入款号或品名检索${mode === 'out' ? '库存' : ''}，也可就地新建款号</span></div>
      <div class="pick-row">
        <input id="v3_spu" placeholder="款号 / 品名 / SKU，例如 SPU-1001 或 卫衣" autocomplete="off" style="flex:1">
        <button class="btn-solid mini" data-v3="loadspu">载入款式</button>
        <button class="btn-dash mini" data-v3="toggleNewSpu">＋ 新建款号</button>
        <button class="btn-dash mini" data-v3="paste">📋 粘贴导入</button>
      </div>
      <div id="v3_hits" class="hits"></div>
      <div id="v3_newspu" class="newspu hidden">
        <div class="f2">
          <div class="field"><span>款号</span><input id="ns_code" placeholder="留空自动生成，例如 SPU-2001"></div>
          <div class="field"><span>款名 *</span><input id="ns_name" placeholder="例如：加绒连帽卫衣"></div>
          <div class="field"><span>颜色（逗号分隔）</span><input id="ns_colors" placeholder="黑 Black,灰 Grey"></div>
          <div class="field"><span>尺码（逗号分隔）</span><input id="ns_sizes" placeholder="S,M,L,XL"></div>
          ${mode === 'in' ? nsLocField : ''}
        </div>
        <div class="ns-foot"><button class="btn-green mini" data-v3="savespu">保存并载入</button>
          <span class="mx-sub">保存后即生成颜色 × 尺码矩阵</span></div>
      </div>
      ${mode === 'in' ? `<div class="note-line">${locField}</div>` : ''}
      <div class="sec-t">② 数量明细 <i class="u no-i18n">Qty by color × size</i> <span class="mx-sub">填写数量的格子计入本单明细</span></div>
      <div id="v3mx"></div>
      ${mode === 'in' ? `
      <div class="sec-t">③ 实收到货 <span class="mx-sub">按现场实测填写：箱数、外箱尺寸（英寸）、毛重（磅）</span></div>
      <div class="f2">
        <div class="field"><span>实收箱数 <i class="u no-i18n">Cartons</i></span>
          <input id="v3_rc_ctn" type="number" min="0" placeholder="例如 116"></div>
        <div class="field"><span>毛重 <i class="u no-i18n">Gross wt · lbs</i></span>
          <input id="v3_rc_gw" type="number" min="0" step="0.1" placeholder="整票实称，例如 2860"></div>
        <div class="field"><span>外箱长 <i class="u no-i18n">L · in</i></span>
          <input id="v3_rc_l" type="number" min="0" step="0.1" placeholder="例如 23.6"></div>
        <div class="field"><span>外箱宽 <i class="u no-i18n">W · in</i></span>
          <input id="v3_rc_w" type="number" min="0" step="0.1" placeholder="例如 15.7"></div>
        <div class="field"><span>外箱高 <i class="u no-i18n">H · in</i></span>
          <input id="v3_rc_h" type="number" min="0" step="0.1" placeholder="例如 11.8"></div>
        <div class="field"><span>体积 <i class="u no-i18n">Volume · CBM</i></span>
          <input id="v3_rc_cbm" type="number" min="0" step="0.001" placeholder="按箱数 × 长 × 宽 × 高自动算">
          <div class="mx-sub">自动计算，可手改</div></div>
        <div class="field" style="grid-column:1/-1"><span>系统估算 <i class="u no-i18n">Estimate</i></span>
          <input id="v3_calcout" disabled placeholder="按商品主数据推算 · 仅供参考"></div>
      </div>
      <div class="sec-t">④ 托盘与板数 <span class="mx-sub">板规 48 × 40 英寸，装载高度可改；按款合并打板</span></div>
      <div class="f2">
        <div class="field"><span>装载高度 <i class="u no-i18n">Height</i></span><select id="v3_palh">
          <option value="80">80 英寸（常用）</option><option value="64">64 英寸</option></select></div>
        <div class="field"><span>合并口径 <i class="u no-i18n">Grouping</i></span><select id="v3_palg">
          <option value="style">按款合并打板</option><option value="color">按颜色分开打板</option></select></div>
        <div class="field"><span>实际板数 <i class="u no-i18n">Pallets</i></span>
          <input id="v3_pal" type="number" min="0" placeholder="按实际打板数填，可不用系统建议"></div>
      </div>
      <div class="mx-sub" id="v3_pala" style="margin-top:6px"></div>` : `
      <div class="sec-t">③ 托盘与板数 <span class="mx-sub">板规 48 × 40 英寸，装载高度可改；按款合并打板</span></div>
      <div class="f2">
        <div class="field"><span>装载高度 <i class="u no-i18n">Height</i></span><select id="v3_palh">
          <option value="80">80 英寸（常用）</option><option value="64">64 英寸</option></select></div>
        <div class="field"><span>合并口径 <i class="u no-i18n">Grouping</i></span><select id="v3_palg">
          <option value="style">按款合并打板</option><option value="color">按颜色分开打板</option></select></div>
        <div class="field"><span>实际板数 <i class="u no-i18n">Pallets</i></span>
          <input id="v3_pal" type="number" min="0" placeholder="按实际打板数填，可不用系统建议"></div>
        <div class="field"><span>箱数 · 毛重 · 体积 <i class="u no-i18n">Cartons / GW / Volume</i></span>
          <input id="v3_calcout" disabled placeholder="按商品主数据汇总"></div>
      </div>
      <div class="mx-sub" id="v3_pala" style="margin-top:6px"></div>`}
      <div class="note-row"><span>整单备注 <i class="u no-i18n">Remarks</i></span>
        <input id="v3_rm" placeholder="例如：缺箱 2 件待下次补发；外箱受潮已拍照" value="${esc(sel('v3_rm', ''))}"></div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="submit">${mode === 'in' ? '建单并入库' : '建出库单'}</button>`);
    paintMatrix(mode);
    // 批次号默认跟着发票号走（一张 Invoice = 一个批次），人改过就不再覆盖
    const invEl = D.getElementById('v3_inv'), lotEl = D.getElementById('v3_lotno');
    if (mode === 'in' && invEl && lotEl) {
      invEl.addEventListener('change', () => {
        if (!lotEl.value.trim() || lotEl.dataset.auto === '1') {
          lotEl.value = invEl.value.trim();
          lotEl.dataset.auto = '1';
        }
      });
      lotEl.addEventListener('input', () => { lotEl.dataset.auto = '0'; });
    }
    ['v3_palh', 'v3_palg'].forEach(id => {
      const el = D.getElementById(id);
      if (el) el.addEventListener('change', mxSum);
    });
    // 现场量的箱数与长宽高 → 体积自动算（1 CBM = 61023.7441 立方英寸）
    const rcCbm = D.getElementById('v3_rc_cbm');
    if (rcCbm) {
      rcCbm.addEventListener('input', () => { rcCbm.dataset.auto = '0'; });
      ['v3_rc_ctn', 'v3_rc_l', 'v3_rc_w', 'v3_rc_h'].forEach(id => {
        const el = D.getElementById(id);
        if (!el) return;
        el.addEventListener('input', () => {
          if (rcCbm.dataset.auto === '0') return;
          const g = i => Number((D.getElementById(i) || {}).value) || 0;
          const ctn = g('v3_rc_ctn'), L = g('v3_rc_l'), W = g('v3_rc_w'), H = g('v3_rc_h');
          if (ctn && L && W && H) {
            rcCbm.value = (ctn * L * W * H / 61023.7441).toFixed(3);
            rcCbm.dataset.auto = '1';
          }
          palHint(palletMix(mxPicks(), (D.getElementById('v3_palh') || {}).value || 80,
                            (D.getElementById('v3_palg') || {}).value || 'style'));
        });
      });
    }
    const inp = D.getElementById('v3_spu');
    if (inp) {
      const hits = D.getElementById('v3_hits');
      const renderHits = () => {
        const kw = inp.value.trim().toLowerCase();
        if (!kw) { hits.innerHTML = ''; return; }
        const seen = new Set(); const out = [];
        (its || []).forEach(i => {
          if (i.status === 'inactive') return;
          const hay = [i.spu, i.sku, i.name].join(' ').toLowerCase();
          if (!hay.includes(kw)) return;
          const k = i.spu || i.sku;
          if (seen.has(k)) return; seen.add(k);
          out.push({ spu: i.spu || i.sku, name: i.name, on_hand: i.on_hand, loc: i.locations || '' });
        });
        hits.innerHTML = out.slice(0, 6).map(h => `<div class="hit" data-v3="pickhit" data-code="${esc(h.spu)}">
            <b class="mono">${esc(h.spu)}</b> <span>${esc(h.name || '')}</span>
            <span class="sub">${mode === 'out' ? '在库 ' + num(h.on_hand || 0) + (h.loc ? ' · ' + esc(h.loc) : '') : ''}</span></div>`).join('')
          || `<div class="hit muted">没有匹配的款，可点「＋ 新建款号」直接建一个</div>`;
      };
      inp.addEventListener('input', renderHits);
      inp.addEventListener('focus', renderHits);
    }
  }

  /* ================================================================
     页面：首页（办公室口径）
     ================================================================ */
  async function pageHome() {
    const d = await v3get('home', async () => (await api('/api/wms/home')), true);
    const k = d.data || {};
    const card = (label, val, meta, cls) => `<div class="kpi ${cls || ''}"><div class="k">${label}</div>
        <div class="v">${typeof val === 'number' ? num(val) : esc(String(val))}</div><div class="meta">${meta || ''}</div></div>`;
    const ro = isRO();
    let h = head('📊 工作台 <span class="mx-sub">今日作业总览：加急单 → 待发运 → 待确认差异</span>', `<button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>
      ${ro ? '' : `<button class="btn-solid" data-v3="newin">＋ 入库</button>
      <button class="btn-o" data-v3="newout">＋ 出库</button>`}`);
    h += `<div class="kpi-grid">
      ${card('今日到货批次', k.today_batches, '按到货日期统计')}
      ${card('在库计费批次', k.earning_batches, '尚未出清批次')}
      ${card('计费中金额 USD', money(k.earning_usd), '全部出清后停止计费')}
      ${card('加急未完结', k.urgent_orders, '加急 + 特急订单', k.urgent_orders ? 'red' : '')}
      ${card('待发运出库单', k.to_ship_orders, '含部分发运订单', 'amber')}
      ${card('待确认差异行', k.pending_diff, k.diff_lines ? `另有 ${k.diff_lines} 行有差异` : '无差异行', k.pending_diff ? 'amber' : '')}
      ${card('今日入库件数', k.today_in, '按流水统计')}
      ${card('今日出库件数', k.today_out, '按流水统计')}
      ${card('在库总件数', k.in_stock_pcs, '全仓合计')}
    </div>`;
    const orders = d.orders || [];
    h += `<div class="sec-t" style="margin-top:26px">待发运出库单 <span class="mx-sub">按优先级排序，逾期交期标红</span></div>`;
    if (!orders.length) h += '<div class="mx-hint">暂无待发运出库单。</div>';
    else {
      h += `<div class="tablewrap"><table class="wt"><thead><tr><th>单号</th><th>客户</th><th>下单日</th>
        <th>要求交期</th><th class="num">订购</th><th class="num">已发</th><th class="num">未发</th>
        <th>优先级</th><th>状态</th><th></th></tr></thead><tbody>`;
      orders.forEach(o => {
        const remain = Math.max(0, (o.qty || 0) - (o.shipped || 0));
        const pr = o.priority || 'normal';
        h += `<tr class="${pr === 'critical' ? 'row-critical' : pr === 'urgent' ? 'row-urgent' : ''}">
          <td class="mono">${esc(o.no)}</td><td>${esc(o.customer || '-')}</td>
          <td>${esc((o.created_at || '').slice(0, 10))}</td>
          <td>${dueCell(o.due_date, o.status)}</td>
          <td class="num">${num(o.qty)}</td><td class="num">${num(o.shipped)}</td>
          <td class="num ${remain ? 'warn' : ''}">${num(remain)}</td>
          <td>${v3Prio(pr)}</td><td>${v3Status(o.status)}</td>
          <td class="act">${isRO() ? '' : `<button class="btn-dash mini" data-v3="shipfrom" data-id="${o.id}">去发运</button>`}</td></tr>`;
      });
      h += '</tbody></table></div>';
    }
    const loads = d.loads || [];
    h += `<div class="sec-t" style="margin-top:26px">发运单 <span class="mx-sub">草稿确认后扣减库存</span></div>`;
    if (!loads.length) h += '<div class="mx-hint">暂无发运单。</div>';
    else {
      h += `<div class="tablewrap"><table class="wt"><thead><tr><th>发运单</th><th>发运日</th><th>客户</th>
        <th>运输方式</th><th>承运商</th><th class="num">订单</th><th class="num">件数</th><th>状态</th><th></th></tr></thead><tbody>`;
      loads.forEach(s => {
        h += `<tr><td class="mono">${esc(s.no)}</td><td>${esc(s.ship_date || '-')}</td>
          <td>${esc(s.customer || '-')}</td><td>${esc(MODE_CN[s.mode] || s.mode || '-')}</td>
          <td>${esc(s.carrier || '-')}</td><td class="num">${num(s.orders)}</td><td class="num">${num(s.qty)}</td>
          <td>${v3Status(s.status)}</td>
          <td class="act">${s.status === 'draft' && !isRO()
            ? `<button class="btn-green mini" data-v3="shipconfirm" data-id="${s.id}">确认发运</button>`
            : `<button class="btn-dash mini" data-v3="printship" data-id="${s.id}">打印</button>`}</td></tr>`;
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  /* 快捷日期区间：点一下就把「从 / 到」填好并重新筛，不用算日期 */
  function quickBar(page) {
    const b = (r, t) => `<button class="btn-dash mini" data-v3="quickdate" data-p="${page}" data-r="${r}">${t}</button>`;
    return `<div class="pick-row" style="margin:-6px 0 10px">
      <span class="mx-sub">快捷区间</span>${b('today', '今天')}${b('y1', '昨天')}${b('d7', '近 7 天')}
      ${b('d30', '近 30 天')}${b('m', '本月')}${b('lm', '上月')}${b('y', '本年')}${b('clear', '不限')}</div>`;
  }

  /* ================================================================
     页面：入库单
     ================================================================ */
  async function pageAsn() {
    const [d, cs] = await Promise.all([
      v3get('asns', async () => (await api('/api/wms/asns')), true), customers()]);
    const rows0 = d.data || [];
    const q = S.q.asn || {};
    const rows = filt(rows0, q, [
      ['number', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.container_no || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => ((r.voided_at ? 'void' : r.status) || '') === v],
      // 日期区间按「业务日期」算：入库看看到货日，不是建单日
      ['df', (r, v) => String(r.arrived_date || r.created_at || '').slice(0, 10) >= v],
      ['dt', (r, v) => String(r.arrived_date || r.created_at || '').slice(0, 10) <= v],
    ]);
    let h = head('📥 入库单 <span class="mx-sub">一张 Invoice 对应一个批次；确认入库即计入库存并生成来货批次</span>',
      `${isRO() ? '' : `<button class="btn-dash" data-v3="impxls">⇪ Excel 导单</button>
        <button class="btn-solid" data-v3="newin">＋ 新建入库单</button>`}`);
    h += filterBar([
      fText('单号 / 柜号', 'number', '模糊搜索', 180),
      fSel('客户', 'customer', ['- 全部 -', ...cs.map(c => c.name)]),
      fSel('状态', 'status', ['- 全部 -', 'open|待入库', 'closed|已完成', 'void|已作废']),
      fDate('到货日 从', 'df'), fDate('到', 'dt'),
    ], 'asn');
    h += quickBar('asn');
    h += table({
      id: 'asn', rows, key: 'id',
      cols: [
        { t: '入库单', k: 'no', render: r => `<span class="link" data-v3="asndetail" data-id="${r.id}">${esc(r.no)}</span>
            ${r.voided_at ? '<span class="pill red" style="margin-left:6px">入库单已作废</span>' : ''}
            <div class="sub">${esc(r.container_no || '')}${r.bl_no ? ' · ' + esc(r.bl_no) : ''}</div>` },
        { t: '客户', k: 'customer', render: r => esc(r.customer || '-') },
        { t: '到货日', k: 'arrived_date', render: r => esc((r.arrived_date || r.created_at || '').slice(0, 10)) },
        { t: '行 · 实收 / 入账', k: 'lines', render: r => `${num(r.lines)} 行 · 实收 ${num(r.received)}
            ${Number(r.posted) !== Number(r.received)
              ? `<span class="sub">入账 ${num(r.posted)}（其余待确认）</span>` : '件'}` },
        { t: '批次余量', k: 'remaining', cls: 'num', render: r => `<b>${num(r.remaining)}</b>` },
        { t: '差异 / 待确认', k: 'diff_lines', render: r => `${r.diff_lines ? `<span class="pill amber">差异 ${num(r.diff_lines)}</span>` : '<span class="sub">无</span>'}
            ${r.pending_lines ? `<span class="pill violet">待确认 ${num(r.pending_lines)}</span>` : ''}` },
        { t: '仓储费 USD', k: 'charge_usd', cls: 'num', render: r => r.charge_usd ? money(r.charge_usd) : '<span class="sub">-</span>' },
        { t: '计费', k: 'charge_closed_at', render: r => r.voided_at ? '<span class="sub">作废</span>'
            : r.charge_closed_at ? `<span class="pill grey">已停 ${esc(String(r.charge_closed_at).slice(0, 10))}</span>`
            : (!Number(r.charge_usd) ? '<span class="pill amber">未填费用</span>'
              : '<span class="pill green">计费中</span>') },
      ],
      actions: r => `<button class="btn-dash mini" data-v3="printput" data-id="${r.id}">上架单</button>
        <button class="chev" data-v3="asndetail" data-id="${r.id}">›</button>`,
    });
    return h;
  }

  async function asnDetail(id) {
    const r = await api('/api/wms/asns/' + id);
    const a = r.data || {};
    const its = r.items || [];
    const days = (() => {
      const s = String(a.arrived_date || a.created_at || '').slice(0, 10);
      if (!s) return '-';
      const d0 = new Date(s + 'T00:00:00'); const d1 = new Date(today() + 'T00:00:00');
      return Math.max(0, Math.round((d1 - d0) / 86400000));
    })();
    const rcDim = (a.rc_l && a.rc_w && a.rc_h)
      ? `${a.rc_l} × ${a.rc_w} × ${a.rc_h} in` : '-';
    let h = `<div class="kv2">
      <div><span>客户</span><b>${esc(a.customer || '-')}</b></div>
      <div><span>供应商</span><b>${esc(a.supplier_name || a.supplier || '-')}</b></div>
      <div><span>到货日</span><b>${esc((a.arrived_date || '').slice(0, 10) || '-')}</b></div>
      <div><span>实收箱数</span><b>${a.rc_cartons ? num(a.rc_cartons) + ' 箱' : '-'}</b></div>
      <div><span>每箱尺寸</span><b>${esc(rcDim)}</b></div>
      <div><span>毛重</span><b>${a.rc_gw_lbs ? num(a.rc_gw_lbs) + ' lbs' : '-'}</b></div>
      <div><span>体积</span><b>${a.rc_cbm ? Number(a.rc_cbm).toFixed(3) + ' CBM' : '-'}</b></div>
      <div><span>已停留</span><b>${a.charge_closed_at ? '已出清' : days + ' 天'}</b></div>
      <div><span>清零日</span><b>${esc(String(a.charge_closed_at || '').slice(0, 10) || '未出清')}</b></div>
      <div><span>柜号 / B/L</span><b>${esc(a.container_no || '-')} ${a.bl_no ? '/ ' + esc(a.bl_no) : ''}</b></div>
      <div><span>贸易方式 <i class="u no-i18n">Trade mode</i></span><b>${esc(TRADE_CN[a.trade_mode] || a.trade_mode || '-')}</b></div>
      <div><span>实收件数</span><b>${num(a.received_pcs)}</b></div>
      <div><span>批次余量</span><b>${num(a.remaining)}</b></div>
      <div><span>仓储费</span><b>${a.charge_usd ? money(a.charge_usd) + ' USD' : '未填'}</b></div>
      <div><span>费用备注 <i class="u no-i18n">Fee note</i></span><b>${esc(a.charge_note || '-')}</b></div>
    </div>`;
    const timeline = `<div class="tl">
      <span class="on">到货 ${esc((a.arrived_date || '').slice(0, 10) || '-')}</span>
      <span class="${a.remaining === 0 ? 'on' : ''}">出清 ${esc(String(a.charge_closed_at || '').slice(0, 10) || '—')}</span>
      <span>停留 ${a.charge_closed_at ? '结束' : days + ' 天'}</span></div>`;
    h += timeline;
    if (its.length) {
      h += `<table class="lines"><thead><tr><th>SKU</th><th>颜色 / 尺码</th><th class="num">应收</th>
        <th class="num">实收</th><th class="num">已发</th><th class="num">余量</th><th>差异</th><th>库位</th>
        <th>处理</th><th>备注</th><th></th></tr></thead><tbody>`;
      its.forEach(i => {
        h += `<tr><td class="mono">${esc(i.sku)}</td>
          <td>${esc([i.color, i.size].filter(Boolean).join(' / ') || '-')}</td>
          <td class="num">${num(i.expected_qty)}</td><td class="num">${num(i.received_qty)}</td>
          <td class="num">${num(i.shipped_qty)}</td><td class="num"><b>${num(i.received_qty - (i.shipped_qty || 0))}</b></td>
          <td>${i.diff_type && i.diff_type !== 'none' ? `<span class="pill amber">${esc(DIFF_CN[i.diff_type] || i.diff_type)}</span>` : '<span class="sub">-</span>'}</td>
          <td>${esc(i.location || '-')}</td>
          <td>${inPill(i.line_status)}</td>
          <td class="rm">${esc(i.remark || '')}${i.diff_note ? '<div class="sub">' + esc(i.diff_note) + '</div>' : ''}
            ${i.want_color || i.want_size ? `<div class="sub">客户要求：${esc(i.want_color || '')} ${esc(i.want_size || '')}</div>` : ''}</td>
          <td>${i.line_status === 'pending' ? `
            <button class="btn-green mini" data-v3="release" data-id="${a.id}" data-iid="${i.id}">放行</button>
            <button class="btn-ghost mini" data-v3="reject" data-id="${a.id}" data-iid="${i.id}">拒收</button>` : ''}</td></tr>`;
      });
      h += '</tbody></table>';
    }
    openDrawer(`入库单 ${esc(a.no)}`, h, `
      <button class="btn-ghost" data-act="closeDrawer">关闭</button>
      <button class="btn-dash" data-v3="printput" data-id="${a.id}">🖨 上架单</button>
      <button class="btn-dash" data-v3="printasn" data-id="${a.id}">🖨 入库标签</button>
      ${a.voided_at || isRO() ? '' : `<button class="btn-o danger" data-v3="voidasn" data-id="${a.id}">撤销入库</button>`}`);
  }

  /* ================================================================
     页面：出库单
     ================================================================ */
  async function pageOrder() {
    const [d, cs] = await Promise.all([
      v3get('orders', async () => (await api('/api/wms/orders')), true), customers()]);
    const rows0 = d.data || [];
    const q = S.q.order || {};
    const rows = filt(rows0, q, [
      ['number', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.customer_ref || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => (r.status || '') === v],
      ['df', (r, v) => String(r.created_at || '').slice(0, 10) >= v],
      ['dt', (r, v) => String(r.created_at || '').slice(0, 10) <= v],
    ]);
    let h = head('📤 出库单 <span class="mx-sub">库存不足的行记入缺口，不阻断建单；发运在行尾登记柜号、封条与运输方式</span>',
      `<button class="btn-ghost" data-v3="shiplog">🚚 发运记录</button>
       ${isRO() ? '' : `<button class="btn-solid" data-v3="newout">＋ 新建出库单</button>`}`);
    h += filterBar([
      fText('单号 / 客户单号', 'number', '模糊搜索', 180),
      fSel('客户', 'customer', ['- 全部 -', ...cs.map(c => c.name)]),
      fSel('状态', 'status', ['- 全部 -', 'created|待发运', 'partial|部分发出', 'shipped|已发完', 'cancelled|已作废']),
      fDate('下单日 从', 'df'), fDate('到', 'dt'),
    ], 'order');
    h += quickBar('order');
    h += table({
      id: 'order', rows, key: 'id',
      rowClass: r => (r.priority === 'critical' ? 'row-critical' : r.priority === 'urgent' ? 'row-urgent' : ''),
      cols: [
        { t: '单号', k: 'no', render: r => `<span class="link" data-v3="orderdetail" data-id="${r.id}">${esc(r.no)}</span>
            ${r.customer_ref ? `<div class="sub">客户 ${esc(r.customer_ref)}</div>` : ''}` },
        { t: '客户', k: 'customer', render: r => esc(r.customer || '-') },
        { t: '下单日', k: 'created_at', render: r => esc((r.created_at || '').slice(0, 10)) },
        { t: '要求交期', k: 'due_date', render: r => dueCell(r.due_date, r.status) },
        { t: '订购 · 未发', k: 'qty', render: r => `${num(r.qty)} · <b class="${r.remaining ? 'warn' : ''}">${num(r.remaining)}</b>` },
        { t: '优先级', k: 'priority', render: r => v3Prio(r.priority) },
        { t: '行状态', k: 'lines', render: r => r.unmatched ? `<span class="pill violet">未匹配 ${num(r.unmatched)}</span>` : '<span class="sub">全部匹配</span>' },
        { t: '状态', k: 'status', render: r => v3Status(r.status) },
      ],
      actions: r => `<button class="btn-dash mini" data-v3="printorder" data-id="${r.id}">出库单</button>
        ${!isRO() && (r.status === 'created' || r.status === 'partial')
          ? `<button class="btn-solid mini" data-v3="shipfrom" data-id="${r.id}">发运</button>` : ''}
        <button class="chev" data-v3="orderdetail" data-id="${r.id}">›</button>`,
    });
    return h;
  }

  async function orderDetail(id) {
    const [r, vr] = await Promise.all([
      api('/api/wms/orders/' + id),
      api('/api/wms/vas?order_id=' + id).catch(() => ({ data: [] }))]);
    const o = r.data || {};
    const its = r.items || [];
    const ships = r.shipments || [];
    const vas = vr.data || [];
    const overdue = (o.status === 'created' || o.status === 'partial') && o.due_date && o.due_date < today();
    let h = `<div class="kv2">
      <div><span>客户</span><b>${esc(o.customer || '-')}</b></div>
      <div><span>客户单号 <i class="u no-i18n">Customer ref</i></span><b>${esc(o.customer_ref || '-')}</b></div>
      <div><span>下单日</span><b>${esc((o.created_at || '').slice(0, 10))}</b></div>
      <div><span>要求交期 <i class="u no-i18n">Due date</i></span><b class="${overdue ? 'due-late' : ''}">${esc(o.due_date || '-')}${overdue ? ' ⚠ 已超期' : ''}</b></div>
      <div><span>目的地 <i class="u no-i18n">Destination</i></span><b>${esc(o.dest_country || '-')}</b></div>
      <div><span>状态</span><b>${v3Status(o.status)}</b></div>
      <div><span>优先级 <i class="u no-i18n">Priority</i></span><b>${v3Prio(o.priority || 'normal')}</b></div>
      <div><span>首次发运日</span><b>${esc((o.ship_date && o.ship_date !== '.') ? o.ship_date : '-')}</b></div>
    </div>`;
    if (!isRO() && o.status !== 'shipped' && o.status !== 'cancelled') {
      const cp = o.priority || 'normal';
      h += `<div class="prio-row"><span>调整优先级</span>
        ${[['normal', '普通'], ['urgent', '加急'], ['critical', '特急']].map(([k, t]) =>
          `<button class="btn-ghost mini ${cp === k ? 'on' : ''}" data-v3="setprio" data-id="${o.id}" data-p="${k}">${t}</button>`).join('')}
        <span class="sub">加急 / 特急订单在列表与工作台置顶</span></div>`;
    }
    let trRows = [];
    if (o.sf_po || o.invoice_no) trRows.push(['SF PO# / 发票号', (o.sf_po || '-') + ' / ' + (o.invoice_no || '-')]);
    if (o.vessel || o.voyage) trRows.push(['船名 / 航次', (o.vessel || '-') + ' / ' + (o.voyage || '-')]);
    if (o.etd) trRows.push(['ETD', o.etd]);
    if (o.container_no) trRows.push(['柜号', o.container_no]);
    if (o.awb) trRows.push(['AWB', o.awb]);
    if (o.pro_no) trRows.push(['PRO #', o.pro_no]);
    try {
      const t = (await api('/api/wms/orders/' + id + '/totals')).data || {};
      const p = (await api('/api/wms/orders/' + id + '/pallet?height=' + (o.pallet_height || 80)
        + '&group=' + (o.pallet_group || 'style'))).data || {};
      if (t.cartons) {
        trRows.push(['箱数 / 板数', t.cartons + ' 箱 / ' + (o.pallet_count || p.pallets || 0) + ' 板（建议 ' + (p.pallets || 0) + '，' + (o.pallet_height || 80) + '″）']);
        trRows.push(['净重 / 毛重 / 体积', (t.nw || 0) + ' / ' + (t.gw || 0) + ' kg · ' + (t.m3 || 0) + ' m³']);
      } else {
        trRows.push(['箱数 / 板数', '箱规待补 · 本单仅有件数，无箱数与重量']);
      }
      if (t.amount) trRows.push(['金额', (o.currency || 'USD') + ' ' + num(t.amount)]);
    } catch (e) {}
    if (trRows.length) {
      h += '<div class="kv2 trade">' + trRows.map(([k, v]) =>
        `<div><span>${esc(k)}</span><b>${esc(String(v))}</b></div>`).join('') + '</div>';
    }
    if (its.length) {
      h += `<table class="lines"><thead><tr><th>SKU / 客户原文</th><th>品名</th><th>颜色 / 尺码</th>
        <th class="num">订购</th><th class="num">已发</th><th class="num">未发</th><th class="num">在库</th>
        <th>状态</th><th class="num">已收</th><th>备注</th><th></th></tr></thead><tbody>`;
      its.forEach(i => {
        const label = i.sku || ('<span class="pill violet">未匹配</span> ' + esc(i.raw_text || ''));
        h += `<tr><td class="mono">${label}</td><td>${esc(i.name || '-')}</td>
          <td>${esc([i.color, i.size].filter(Boolean).join(' / ') || '-')}</td>
          <td class="num">${num(i.qty)}</td><td class="num">${num(i.shipped_qty)}</td>
          <td class="num ${i.remain ? 'warn' : ''}"><b>${num(i.remain)}</b></td>
          <td class="num">${num(i.on_hand)}</td>
          <td>${stPill(i.line_state)}</td>
          <td class="num">${num(i.rec_qty || 0)}</td>
          <td class="rm">${esc(i.remark || '')}${i.short_reason ? '<div class="sub">缺口原因：' + esc(i.short_reason) + '</div>' : ''}
            ${i.want_color || i.want_size ? `<div class="sub">客户要求：${esc(i.want_color || '')} ${esc(i.want_size || '')}</div>` : ''}</td>
          <td>${isRO() ? '' : `<button class="btn-dash mini" data-v3="receive" data-id="${o.id}" data-item="${i.id}" data-max="${i.qty || 0}">收货</button>`}</td></tr>`;
      });
      h += '</tbody></table>';
    }
    if (vas.length) {
      const open = vas.filter(v => v.status === 'pending' || v.status === 'working');
      h += `<div class="sec-t">增值服务 <span class="mx-sub">客户出库前的作业要求；未完成工单随本批发运前完成</span></div>
        <table class="lines"><thead><tr><th>工单</th><th>服务</th><th>SKU</th>
        <th class="num">数量</th><th>状态</th><th>完成</th><th>作业人</th><th></th></tr></thead><tbody>`;
      vas.forEach(v => {
        h += `<tr><td class="mono">${esc(v.no || '')}</td>
          <td>${esc(VAS_CN[v.service_type] || v.service_type || '-')}</td>
          <td class="mono">${esc(v.sku || '-')}</td>
          <td class="num">${num(v.qty)}</td>
          <td>${vasPill(v.status)}</td>
          <td class="sub">${esc(String(v.done_at || v.finished_at || '').slice(0, 16) || '-')}</td>
          <td class="sub">${esc(v.assignee || v.done_by || '-')}</td>
          <td>${(v.status === 'pending' || v.status === 'working') && !isRO()
            ? `<button class="btn-dash mini" data-v3="vasdetail" data-id="${v.id}">处理</button>` : ''}</td></tr>`;
      });
      h += '</tbody></table>';
      if (open.length) {
        h += `<div class="note-warn">这张单还有 ${open.length} 项增值服务没完成，发运前先确认做完，否则客户收到的不是他要的样子。</div>`;
      }
    }
    if (ships.length) {
      h += `<div class="sec-t">已发运 <span class="mx-sub">一张发运单对应一次装车发运</span></div>
        <table class="lines"><thead><tr><th>发运单</th><th>发运日</th><th>方式</th><th>承运商</th>
        <th class="num">件数</th><th>状态</th><th></th></tr></thead><tbody>`;
      ships.forEach(s => {
        h += `<tr><td class="mono">${esc(s.no)}</td><td>${esc(s.ship_date || '-')}</td>
          <td>${esc(MODE_CN[s.mode] || s.mode || '-')}</td><td>${esc(s.carrier || '-')}</td>
          <td class="num">${num(s.qty)}</td><td>${v3Status(s.status)}</td>
          <td><button class="btn-dash mini" data-v3="printship" data-id="${s.id}">打印</button></td></tr>`;
      });
      h += '</tbody></table>';
    }
    openDrawer(`出库单 ${esc(o.no)}`, h, `
      <button class="btn-ghost" data-act="closeDrawer">关闭</button>
      <button class="btn-dash" data-v3="printorder" data-id="${o.id}">🖨 出库单</button>
      <button class="btn-dash" data-v3="printdoc" data-id="${o.id}" data-doc="invoice">Invoice</button>
      <button class="btn-dash" data-v3="printdoc" data-id="${o.id}" data-doc="packing">Packing List</button>
      <button class="btn-dash" data-v3="printdoc" data-id="${o.id}" data-doc="pick">Pick Ticket</button>
      ${(o.status === 'created' || o.status === 'partial') && !isRO()
        ? `<button class="btn-green" data-v3="shipfrom" data-id="${o.id}">🚚 去发运</button>` : ''}
      ${(o.status === 'created' || o.status === 'partial')
        && !isRO() ? `<button class="btn-o danger" data-v3="voidorder" data-id="${o.id}">作废</button>` : ''}`);
  }

  /* ================================================================
     发运单：建草稿 → 核对 → 确认（确认才扣库存）
     ================================================================ */
  async function openShipDrawer(presetOrderId) {
    const [cs, orders] = await Promise.all([
      customers(), (await api('/api/wms/orders')).data || []]);
    const open = orders.filter(o => o.status === 'created' || o.status === 'partial');
    V3.sh = { picks: [] };
    let h = `<div class="f2">
        <div class="field"><span>发运日 *</span><input id="s_date" type="date" value="${today()}"></div>
        <div class="field"><span>运输方式 *</span><select id="s_mode">${MODES.map(([k, t]) =>
          `<option value="${k}">${t}</option>`).join('')}</select></div>
        <div class="field"><span>承运商</span><input id="s_carrier" placeholder="Old Dominion / XPO / FedEx Freight"></div>
        <div class="field"><span>主运单号 B/L·AWB</span><input id="s_doc" placeholder="OOCL-HK-88921"></div>
        <div class="field"><span>柜号 <i class="u no-i18n">Container</i></span><input id="s_ctr" placeholder="MSKU 4712 883"></div>
        <div class="field"><span>封条号</span><input id="s_seal" placeholder="HK998877"></div>
        <div class="field"><span>船名航次</span><input id="s_vessel" placeholder="EVER GIVEN 052W"></div>
        <div class="field"><span>航班号</span><input id="s_flight" placeholder="CX880"></div>
        <div class="field"><span>卡车 / 挂车号 · 司机</span><input id="s_plate" placeholder="例如：TX 8842 / Trailer 5517 · J. Smith"></div>
        <div class="field"><span>目的地 <i class="u no-i18n">Destination</i></span><input id="s_dest" placeholder="Los Angeles"></div>
        <div class="field" style="grid-column:1/-1"><span>备注</span><input id="s_rm" placeholder="首批发运"></div>
      </div>
      <div class="sec-t">选择待发运出库单 <span class="mx-sub">支持分批发运，未发数量保留在原订单</span></div>
      <div class="pick-row">
        <select id="s_order" style="flex:1">${open.map(o =>
          `<option value="${o.id}" ${String(o.id) === String(presetOrderId) ? 'selected' : ''}>${esc(o.no)} · ${esc(o.customer || '-')} · 未发 ${num(o.remaining)}</option>`).join('')}</select>
        <button class="btn-solid mini" data-v3="addorder">＋ 加这张单的行</button>
      </div>
      <div id="s_lines"></div>`;
    openDrawer('新建发运单（一次装车）', h, `
      <button class="btn-ghost" data-act="closeDrawer">取消</button>
      <button class="btn-green" data-v3="submitship">确认发运（扣减库存）</button>`);
    if (presetOrderId) addOrderLines(presetOrderId);
    else paintShipLines();
  }

  async function addOrderLines(oid) {
    const r = await api('/api/wms/orders/' + oid);
    const o = r.data || {};
    for (const i of (r.items || [])) {
      if (!(i.remain > 0)) continue;
      const k = (i.sku || '') + '#' + i.id;
      if (V3.sh.picks.some(p => p.k === k)) continue;
      V3.sh.picks.push({ k, order_id: o.id, order_no: o.no, item_id: i.id, product_id: i.product_id, sku: i.sku || i.raw_text,
        name: i.name, color: i.color, size: i.size, remain: i.remain, lot_id: 0, lot_no: '',
        lots: await lotOptions(i.product_id, i.sku),
        // 默认按「未发」填，但不能超过在库；系统里没有的款（在库 0）先填 0，避免白扣一次缺口
        qty: i.product_id ? Math.min(i.remain, i.on_hand || 0) : 0,
        on_hand: i.on_hand });
    }
    paintShipLines();
  }

  function paintShipLines() {
    const box = D.getElementById('s_lines');
    if (!box) return;
    const ps = V3.sh.picks;
    if (!ps.length) { box.innerHTML = '<div class="mx-hint">尚未添加明细。</div>'; return; }
    let tot = 0;
    ps.forEach(p => { tot += Number(p.qty) || 0; });
    let h = `<table class="lines"><thead><tr><th>出库单</th><th>SKU</th><th>品名</th><th>色 / 码</th>
      <th>批次 Lot</th><th class="num">未发</th><th class="num">在库</th><th class="num">本次发</th><th></th></tr></thead><tbody>`;
    ps.forEach((p, i) => {
      const lotSel = (p.lots && p.lots.length)
        ? `<select class="sh-lot" data-i="${i}" style="min-width:150px">` +
          `<option value="0">最早的批次（系统按到货日先扣）</option>` +
          p.lots.map(l => `<option value="${l.lot_id}" ${String(l.lot_id) === String(p.lot_id) ? 'selected' : ''}>` +
            `${esc(l.lot_no || '未分批次')} · ${esc(l.location)} · ${num(l.qty)} 件${l.supplier ? ' · ' + esc(l.supplier) : ''}` +
            `</option>`).join('') + `</select>`
        : '<span class="sub">无批次</span>';
      h += `<tr><td class="mono">${esc(p.order_no)}</td><td class="mono">${esc(p.sku)}</td>
        <td>${esc(p.name || '-')}</td><td>${esc([p.color, p.size].filter(Boolean).join(' / ') || '-')}</td>
        <td>${lotSel}</td>
        <td class="num">${num(p.remain)}</td><td class="num ${p.on_hand < p.qty ? 'warn' : ''}">${num(p.on_hand)}</td>
        <td class="num"><input type="number" min="0" class="sh-qty" data-i="${i}" value="${p.qty}" style="width:74px"></td>
        <td><button class="xmini" data-v3="delpick" data-i="${i}">✕</button></td></tr>`;
    });
    h += `</tbody><tfoot><tr><td colspan="7">合计 ${ps.length} 行</td><td class="num">${num(tot)}</td><td></td></tr></tfoot></table>
      <div class="mx-hint">批次由人工指定，默认取最早到货批次；客户指定厂号等情形在此改选。库存不足部分计入未发，不影响本张发运单确认。</div>`;
    box.innerHTML = h;
    $$v('#s_lines .sh-qty').forEach(x => x.addEventListener('input', () => {
      V3.sh.picks[Number(x.dataset.i)].qty = Math.max(0, Number(x.value) || 0);
    }));
    $$v('#s_lines .sh-lot').forEach(x => x.addEventListener('change', () => {
      const p = V3.sh.picks[Number(x.dataset.i)];
      p.lot_id = Number(x.value) || 0;
      const l = (p.lots || []).find(y => String(y.lot_id) === String(p.lot_id));
      p.lot_no = l ? l.lot_no : '';
      if (l) p.on_hand = Number(l.qty) || 0;
      paintShipLines();
    }));
  }

  async function lotOptions(product_id, sku) {
    try {
      const q = product_id ? ('product_id=' + product_id) : ('sku=' + encodeURIComponent(sku || ''));
      return (await api('/api/wms/stock/lots?' + q)).data || [];
    } catch (e) { return []; }
  }

  /* 暴露给 ACT 用 */
  window.V3UI = {
    openDrawer, closeDrawer,
    openBuilder, drawBuilder, snapHdr, openShipDrawer, addOrderLines, paintShipLines, addRows,
    paintMatrix, paintLines, asnDetail, orderDetail, pageHome, pageAsn, pageOrder,
    drop, V3, spuOf, customers, locations, items, money, TRADE_CN, mxPicks, mxSum, palletMix, DIFFS, DIFF_CN, MODES, MODE_CN,
    stPill, inPill, v3Status, v3Prio, dueCell, custOpts, locOpts, today, sizeRank, SIZE_ORDER,
    supOpts, suppliers, lotOptions,
  };
})();

/* ===================================================================
   第二块：结算页、粘贴导入向导、以及把上面的页面接进 PAGES / ACT
   =================================================================== */
(function () {
  const U = window.V3UI;
  const V3 = U.V3;
  const D = document;
  const $v = (s, root) => (root || D).querySelector(s);
  const $$v = (s, root) => Array.from((root || D).querySelectorAll(s));
  const gv = id => { const e = D.getElementById(id); return e ? String(e.value == null ? '' : e.value).trim() : ''; };
  const num = (x, d) => d ? Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : Number(x || 0).toLocaleString('en-US');
  const money = v => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const v3Status = U.v3Status;
  const v3Prio = U.v3Prio;
  const locOpts = U.locOpts;

  /* ---------------- 结算：批次一次性总价 ---------------- */
  async function pageSettle() {
    const m = S.settleMonth || U.today().slice(0, 7);
    const r = await api('/api/wms/settlement?month=' + encodeURIComponent(m));
    const b = r.billing || { rows: [], due: [], open: [], totals: {} };
    const t = b.totals || {};
    const card = (label, val, meta, cls) => `<div class="kpi ${cls || ''}"><div class="k">${label}</div>
      <div class="v">${val}</div><div class="meta">${meta || ''}</div></div>`;
    let h = head('💰 仓储费结算 <span class="mx-sub">按到货批次一次性计收仓储费，批次全部出清后停止计费</span>',
      `<input type="month" id="stMonth" value="${esc(m)}" data-v3="month" style="height:32px;border:1px solid #d9e0ea;border-radius:7px;padding:0 8px">
       <button class="btn-o" data-v3="exportbilling">⬇ 导出 CSV</button>
       <button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>`);
    h += `<div class="kpi-grid">
      ${card('本月应收 USD', money(t.due_usd), num(t.due_batches) + ' 个批次本月清零', 'green')}
      ${card('在库未结 USD', money(t.open_usd), num(t.open_batches) + ' 个批次还在库')}
      ${card('在库件数', num(t.open_pcs), '这些货还在计费中')}
      ${card('币种', 'USD', '金额由操作人员填写')}
    </div>`;
    h += `<div class="sec-t" style="margin-top:24px">本月应收 <span class="mx-sub">本月已全部出清的批次，按一次性总价结算</span></div>`;
    h += billingTable(b.due, '本月无已出清批次。');
    h += `<div class="sec-t" style="margin-top:24px">在库未结 · 预告 <span class="mx-sub">尚未出清的批次不计入本月应收，避免重复计费</span></div>`;
    h += billingTable(b.open, '暂无在库计费批次。');
    h += `<div class="mx-hint" style="margin-top:16px">
      计费口径：自到货日起算，无免租期；仓储费按入库时填写的批次一次性总价计收，与件数、货值及存放时长无关；
      批次全部出清之日为计费终止日；结算归属月为出清日所在月份。</div>`;
    return h;
  }

  function billingTable(rows, empty) {
    if (!rows || !rows.length) return '<div class="mx-hint">' + empty + '</div>';
    let h = `<div class="tablewrap"><table class="wt"><thead><tr><th>批次</th><th>客户</th><th>到货日</th>
      <th>出清日</th><th class="num">停留天</th><th class="num">实收</th><th class="num">余量</th>
      <th class="num">仓储费 USD</th><th>状态</th><th>费用备注</th></tr></thead><tbody>`;
    rows.forEach(r => {
      h += `<tr><td class="mono">${esc(r.no)}</td><td>${esc(r.customer || '-')}</td>
        <td>${esc(String(r.arrived || '').slice(0, 10))}</td>
        <td>${esc(String(r.charge_closed_at || '').slice(0, 10) || '—')}</td>
        <td class="num">${r.days == null ? '-' : num(r.days)}</td>
        <td class="num">${num(r.received_pcs || r.received)}${
          Number(r.pending_pcs) ? `<div class="sub">另有 ${num(r.pending_pcs)} 件待确认</div>` : ''}</td>
        <td class="num">${num(r.remaining_pcs || r.remaining)}</td>
        <td class="num"><b>${money(r.charge_usd)}</b></td>
        <td>${r.state === 'closed' ? '<span class="pill grey">已出清</span>' : '<span class="pill green">计费中</span>'}</td>
        <td class="rm">${esc(r.charge_note || '')}</td></tr>`;
    });
    h += '</tbody></table></div>';
    return h;
  }

  /* ---------------- 粘贴导入向导 ---------------- */
  async function openImport() {
    const cs = await U.customers();
    openDrawer('粘贴导入客户订单', `
      <div class="field"><span>客户</span><select id="im_cust">${U.custOpts(cs)}</select></div>
      <div class="sec-t">第 1 步：粘贴 Excel 明细 <span class="mx-sub">支持自定义表头，可识别 Item、品名、Color、Size、Qty 等字段</span></div>
      <textarea id="im_text" class="ta" rows="8" placeholder="Item	Color	Size	Qty
SPU-1001-01	Black	M	10
Cotton Tee	Navy	L	5"></textarea>
      <div class="pick-row" style="margin-top:10px">
        <button class="btn-solid mini" data-v3="imread">读取并匹配</button>
        <span class="mx-hint">颜色按填报原样保留，系统不作推断</span>
      </div>
      <div id="im_map"></div>
      <div id="im_rows"></div>`,
      `<button class="btn-ghost" data-v3="imback">返回明细</button>
       <button class="btn-green" data-v3="imapply">把识别结果加进明细</button>`);
    V3.im = { rows: [], mapping: {}, headers: [] };
  }

  async function previewImport(reuseText) {
    const text = reuseText || gv('im_text');
    if (!text) throw new Error('先粘贴内容');
    const r = await api('/api/wms/import/preview', {
      method: 'POST',
      body: { customer_id: Number(gv('im_cust')) || null, text: text, mapping: V3.im.mapping || {} },
    });
    const d = r.data || {};
    V3.im = { rows: d.rows || [], mapping: d.mapping || {}, headers: d.headers || [], stats: d.stats || {}, text };
    paintImport();
  }

  function paintImport() {
    const box = D.getElementById('im_rows');
    const mapBox = D.getElementById('im_map');
    if (!box) return;
    const st = V3.im.stats || {};
    const cols = ['sku', 'name', 'color', 'size', 'qty'];
    const cn = { sku: '款号/SKU', name: '品名', color: '颜色', size: '尺码', qty: '数量' };
    mapBox.innerHTML = `<div class="sec-t">第 2 步：确认列对应关系 <span class="mx-sub">如识别有误可手动调整，系统将保存该客户的列映射</span></div>
      <div class="maprow">${cols.map(k => `<label>${cn[k]}
        <select data-map="${k}"><option value="-1">（不用）</option>${V3.im.headers.map((h, i) =>
          `<option value="${i}" ${String(V3.im.mapping[k]) === String(i) ? 'selected' : ''}>${esc(h || ('第' + (i + 1) + '列'))}</option>`).join('')}
        </select></label>`).join('')}</div>
      <div class="pick-row" style="margin-top:8px">
        <button class="btn-dash mini" data-v3="imremap">按这个对应关系重新匹配</button>
        <label class="mx-hint"><input type="checkbox" id="im_save"> 记住这个客户的表头</label>
      </div>`;
    const rows = V3.im.rows || [];
    if (!rows.length) { box.innerHTML = '<div class="mx-hint">未识别到有效数据行。</div>'; return; }
    let h = `<div class="sec-t">第 3 步：核对匹配结果
        <span class="mx-sub">绿色：精确匹配；黄色：模糊匹配，需人工确认；红色：系统中暂无对应商品</span></div>
      <div class="impstat"><span class="pill green">精准 ${num(st.ok || 0)}</span>
        <span class="pill amber">模糊 ${num(st.fuzzy || 0)}</span>
        <span class="pill red">未匹配 ${num(st.none || 0)}</span>
        <span class="mx-sub">合计 ${num(st.qty || 0)} 件</span></div>
      <table class="lines"><thead><tr><th>客户原文</th><th>数量</th><th>匹配到</th><th>处理</th></tr></thead><tbody>`;
    rows.forEach((r, i) => {
      const cls = r.match === 'ok' || r.match === 'alias' ? 'ok' : (r.match === 'fuzzy' ? 'fuzzy' : 'none');
      h += `<tr class="imp-${cls}"><td>${esc(r.raw_text || '')}
          <div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num"><input type="number" min="0" class="im-qty" data-i="${i}" value="${r.qty || 0}" style="width:70px"></td>
        <td>${r.sku ? `<b class="mono">${esc(r.sku)}</b> <span class="sub">${esc(r.name || '')}</span>
            <div class="sub">依据：${esc({ sku: '款号直接命中', alias: '客户别名记忆', 'style+color+size': '款号+色+码',
              'name+color+size': '品名+色+码' }[r.how] || (r.match === 'ok' ? '精确' : '模糊候选'))}</div>`
          : ((r.candidates || []).length ? '<span class="pill amber">模糊候选</span>'
            : '<span class="pill red">未匹配</span>')}</td>
        <td>${r.candidates && r.candidates.length
          ? `<select class="im-pick" data-i="${i}"><option value="">（跳过）</option>${r.candidates.map(c =>
            `<option value="${esc(c.sku)}">${esc(c.sku)} · ${esc(c.name)} ${esc(c.color || '')} ${esc(c.size || '')}</option>`).join('')}</select>`
          : (r.sku ? '<span class="sub">已对上</span>'
            : `<select class="im-none" data-i="${i}">
                 <option value="keep" selected>保留为缺口行（计入未发并备注）</option>
                 <option value="skip">跳过这行</option>
               </select>`)}${
            r.sku && r.match !== 'ok' ? '' : ''}</td></tr>`;
    });
    h += '</tbody></table>';
    box.innerHTML = h;
    $$v('#im_rows .im-qty').forEach(x => x.addEventListener('input', () => { V3.im.rows[Number(x.dataset.i)].qty = Number(x.value) || 0; }));
    $$v('#im_rows .im-none').forEach(x => x.addEventListener('change', () => {
      V3.im.rows[Number(x.dataset.i)].keep_none = x.value === 'keep';
    }));
    $$v('#im_rows .im-pick').forEach(x => x.addEventListener('change', () => {
      const r = V3.im.rows[Number(x.dataset.i)];
      const c = (r.candidates || []).find(c2 => c2.sku === x.value);
      if (c) { r.sku = c.sku; r.name = c.name; r.color = c.color; r.size = c.size; r.match = 'ok'; }
    }));
  }

  /* ================================================================
     页面：商品（SKU）——可改、可增、可停用、可移库
     ================================================================ */
  async function pageItem() {
    const its = await U.items();
    const q = S.q.item || {};
    const kw = (q.kw || '').toLowerCase();
    const rows = (its || []).filter(r => {
      if (r.status === 'inactive' && !q.all) return false;
      if (kw) {
        const hay = [r.sku, r.name, r.barcode, r.hs_code, r.spu, r.color, r.size].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      if (q.customer && (r.customer || '') !== q.customer) return false;
      return true;
    });
    const cs = Array.from(new Set((its || []).map(r => r.customer).filter(Boolean))).sort();
    let h = head('📦 商品 <span class="mx-sub">SKU 主数据维护：品名、颜色、尺码、条码、报关信息、安全库存与库位</span>',
      `${isRO() ? '' : `<button class="btn-solid" data-v3="itemnew">＋ 新增 SKU</button>`}`);
    h += filterBar([
      fText('SKU / 品名 / 条码 / HS', 'kw', '模糊搜索', 240),
      fSel('客户', 'customer', ['- 全部 -', ...cs]),
      fSel('包含停用', 'all', ['- 只看在售 -', '1|含停用']),
    ], 'item');
    h += table({
      id: 'item', rows, key: 'sku',
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<span class="mono">${esc(r.sku)}</span>` },
        { t: '品名', k: 'name', render: r => `${esc(r.name || '')}${r.status === 'inactive' ? ' <span class="pill grey">已停用</span>' : ''}` },
        { t: '颜色 / 尺码', k: 'color', render: r => esc([r.color, r.size].filter(Boolean).join(' / ') || '-') },
        { t: '客户', k: 'customer', render: r => esc(r.customer || '-') },
        { t: '库位', k: 'locations', render: r => `<span class="sub">${esc(r.locations || '-')}</span>` },
        { t: '在库', k: 'on_hand', cls: 'num', render: r => num(r.on_hand) },
        { t: '可用', k: 'available', cls: 'num', render: r => `<b>${num(r.available)}</b>` },
        { t: '安全库存', k: 'safety_stock', cls: 'num', render: r => num(r.safety_stock) },
      ],
      actions: r => `${isRO() ? '' : `<button class="btn-dash mini" data-v3="itemedit" data-sku="${esc(r.sku)}">编辑</button>
        <button class="btn-dash mini" data-v3="itemtoggle" data-sku="${esc(r.sku)}" data-status="${r.status || 'active'}">${r.status === 'inactive' ? '启用' : '停用'}</button>`}
        <button class="chev" data-v3="itemopen" data-sku="${esc(r.sku)}">›</button>`,
    });
    return h;
  }

  async function itemOf(sku) {
    const its = await U.items();
    return (its || []).find(x => x.sku === sku) || null;
  }

  async function openItemEdit(sku) {
    const it = await itemOf(sku);
    if (!it) return toast('找不到这个 SKU', 'err');
    const spu = it.spu ? await U.spuOf(it.spu) : null;
    const v = spu ? (spu.variants || []).find(x => x.sku === sku) : null;
    const locs = v && v.locs && v.locs.length ? v.locs : [];
    const locOne = locs[0] || {};
    const cs = await U.customers();
    const allLocs = await U.locations();
    openDrawer('编辑商品 · ' + sku, `
      <div class="sec-t">款式级（同款号下全部 SKU 一并修改）</div>
      <div class="f2">
        <div class="field"><span>款名</span><input id="ie_spu_name" value="${esc(spu ? spu.name : it.name || '')}"></div>
        <div class="field"><span>所属客户</span><select id="ie_cust">${U.custOpts(cs, spu ? spu.customer_id : '')}</select></div>
        <div class="field"><span>客户 PO#</span><input id="ie_cpo" value="${esc((spu && spu.customer_po) || '')}"></div>
        <div class="field"><span>客户款号 / SKU#</span><input id="ie_cstyle" value="${esc((spu && spu.customer_style) || '')}"></div>
        <div class="field"><span>单价</span><input id="ie_price" type="number" step="0.01" value="${(spu && spu.unit_price) || ''}"></div>
        <div class="field"><span>币种</span><input id="ie_cur" value="${esc((spu && spu.currency) || 'USD')}"></div>
      </div>
      <div class="sec-t">本 SKU</div>
      <div class="f2">
        <div class="field"><span>品名</span><input id="ie_name" value="${esc(it.name || '')}"></div>
        <div class="field"><span>颜色</span><input id="ie_color" value="${esc(it.color || '')}"></div>
        <div class="field"><span>尺码</span><input id="ie_size" value="${esc(it.size || '')}"></div>
        <div class="field"><span>条码</span><input id="ie_barcode" value="${esc(it.barcode || '')}"></div>
        <div class="field"><span>HS 编码</span><input id="ie_hs" value="${esc(it.hs_code || '')}"></div>
        <div class="field"><span>原产地</span><input id="ie_origin" value="${esc(it.origin_country || '')}" placeholder="CN"></div>
        <div class="field"><span>申报名称</span><input id="ie_decl" value="${esc(it.declared_name || '')}"></div>
        <div class="field"><span>净重 kg</span><input id="ie_nw" type="number" step="0.001" value="${it.net_weight == null ? '' : it.net_weight}"></div>
        <div class="field"><span>体积 CBM</span><input id="ie_cbm" type="number" step="0.0001" value="${it.cbm == null ? '' : it.cbm}"></div>
        <div class="field"><span>安全库存</span><input id="ie_safety" type="number" min="0" value="${it.safety_stock || 0}"></div>
      </div>
      <div class="sec-t">装箱规格 <i class="u no-i18n">Carton spec</i></div>
      <div class="f2">
        <div class="field"><span>每箱件数 PCS/CTN</span><input id="ie_pcs" type="number" min="0" value="${it.pcs_per_ctn || ''}"></div>
        <div class="field"><span>箱数</span><input id="ie_ctn" type="number" min="0" value="${it.ctn_count || ''}"></div>
        <div class="field"><span>箱号从</span><input id="ie_no1" type="number" min="0" value="${it.ctn_no_from || ''}"></div>
        <div class="field"><span>箱号到</span><input id="ie_no2" type="number" min="0" value="${it.ctn_no_to || ''}"></div>
        <div class="field"><span>箱规 L (cm)</span><input id="ie_cl" type="number" step="0.1" value="${it.ctn_l || ''}"></div>
        <div class="field"><span>箱规 W (cm)</span><input id="ie_cw" type="number" step="0.1" value="${it.ctn_w || ''}"></div>
        <div class="field"><span>箱规 H (cm)</span><input id="ie_ch" type="number" step="0.1" value="${it.ctn_h || ''}"></div>
        <div class="field"><span>单箱净重 (kg)</span><input id="ie_cnw" type="number" step="0.01" value="${it.ctn_nw || ''}"></div>
        <div class="field"><span>单箱毛重 (kg)</span><input id="ie_cgw" type="number" step="0.01" value="${it.ctn_gw || ''}"></div>
      </div>
      <div class="sec-t">库位（在库 ${num(it.on_hand)} 件 · 当前 ${esc(it.locations || '-')}）</div>
      <div class="f2">
        <div class="field"><span>从库位</span><select id="ie_from">${locOpts(allLocs, locOne.location || '')}</select></div>
        <div class="field"><span>移到库位</span><select id="ie_to">${locOpts(allLocs, locOne.location || '')}</select></div>
        <div class="field"><span>移库数量</span><input id="ie_moveqty" type="number" min="0" value="${locOne.qty || 0}"></div>
        <div class="field"><span>不改库位就留 0</span><input id="ie_movenone" value="移库只在「从」「到」不同且数量>0 时执行" disabled></div>
      </div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="itemsave" data-sku="${esc(sku)}" data-pid="${v ? v.id : ''}" data-spu="${spu ? spu.id : ''}">保存</button>`);
  }

  async function openItemNew() {
    const its = await U.items();
    const spus = [];
    (its || []).forEach(i => { if (i.spu && !spus.some(x => x.code === i.spu)) spus.push({ code: i.spu, name: i.name }); });
    const cs = await U.customers();
    const locs = await U.locations();
    openDrawer('新增 SKU', `
      <div class="f2">
        <div class="field"><span>款号</span>
          <select id="in_spu">${spus.map(s => `<option value="${esc(s.code)}">${esc(s.code)} · ${esc(s.name)}</option>`).join('')}
            <option value="__new">＋ 新建一个款</option></select></div>
        <div class="field"><span>新款名（选新建时填）</span><input id="in_spuname" placeholder="例如：加绒连帽卫衣"></div>
        <div class="field"><span>客户</span><select id="in_cust">${U.custOpts(cs, '')}</select></div>
        <div class="field"><span>颜色</span><input id="in_color" placeholder="黑 Black"></div>
        <div class="field"><span>尺码</span><input id="in_size" placeholder="M"></div>
        <div class="field"><span>初始数量</span><input id="in_qty" type="number" min="0" value="0"></div>
        <div class="field"><span>入库库位 <i class="u no-i18n">Location</i></span><select id="in_loc">${locOpts(locs, '')}</select></div>
        <div class="field"><span>安全库存</span><input id="in_safety" type="number" min="0" value="0"></div>
      </div>
      <div class="mx-hint">初始数量大于 0 时按一次入库处理，计入所选库位并写入库存流水。</div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="itemcreate">保存</button>`);
  }

  /* ================================================================
     页面：客户（主数据）
     ================================================================ */
  async function pageCust() {
    const list = await U.customers();
    const q = S.q.cust || {};
    const kw = (q.kw || '').toLowerCase();
    const rows = (list || []).filter(c => {
      if (kw) {
        const hay = [c.code, c.name, c.contact_name, c.phone, c.email].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      if (q.status && (c.status || 'active') !== q.status) return false;
      return true;
    }).sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));

    let h = head('👥 客户 <span class="mx-sub">客户档案主数据；入库、出库的客户下拉取自此处</span>',
      `${isRO() ? '' : `<button class="btn-solid" data-v3="custnew">＋ 新建客户</button>`}`);
    h += filterBar([
      fText('名称 / 编号 / 联系人 / 电话', 'kw', '模糊搜索', 240),
      fSel('状态', 'status', ['- 全部 -', 'active|合作中', 'inactive|已停用']),
    ], 'cust');
    h += table({
      id: 'cust', rows, key: 'id',
      cols: [
        { t: '编号', k: 'code', render: r => `<span class="mono">${esc(r.code || '')}</span>` },
        { t: '客户名称', k: 'name', render: r => `<b>${esc(r.name || '')}</b>` },
        { t: '联系人', k: 'contact_name', render: r => esc(r.contact_name || '-') },
        { t: '电话', k: 'phone', render: r => esc(r.phone || '-') },
        { t: '邮箱', k: 'email', render: r => esc(r.email || '-') },
        { t: '地址', k: 'address', render: r => `<span class="sub">${esc(r.address || '-')}</span>` },
        { t: '状态', k: 'status', render: r => (r.status === 'inactive'
            ? '<span class="pill grey">已停用</span>' : '<span class="pill green">合作中</span>') },
      ],
      actions: r => `${isRO() ? '' : `<button class="btn-dash mini" data-v3="custedit" data-id="${r.id}">编辑</button>`}
        <button class="chev" data-v3="custopen" data-id="${r.id}">›</button>`,
    });
    return h;
  }

  async function openCust(row) {
    const c = row || {};
    const v = k => esc(c[k] || '');
    openDrawer(row ? '编辑客户' : '新建客户', `
      <div class="f2">
        <div class="field"><span>客户名称 *</span><input id="c_name" placeholder="例如：小明贸易 / North Peak Apparel" value="${v('name')}"></div>
        <div class="field"><span>联系人</span><input id="c_contact" placeholder="张三" value="${v('contact_name')}"></div>
        <div class="field"><span>电话</span><input id="c_phone" placeholder="+852 0000 0000" value="${v('phone')}"></div>
        <div class="field"><span>邮箱</span><input id="c_email" placeholder="name@company.com" value="${v('email')}"></div>
        <div class="field" style="grid-column:1/-1"><span>地址</span><input id="c_addr" placeholder="香港九龙…" value="${v('address')}"></div>
        <div class="field"><span>状态</span><select id="c_status">
          <option value="active"${!row || c.status !== 'inactive' ? ' selected' : ''}>合作中</option>
          <option value="inactive"${row && c.status === 'inactive' ? ' selected' : ''}>已停用</option></select></div>
      </div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="custsave" data-id="${row ? row.id : ''}">保存</button>`);
  }

  async function custDetail(id) {
    const list = await U.customers();
    const c = (list || []).find(x => String(x.id) === String(id));
    if (!c) return;
    const its = await U.items();
    const mine = (its || []).filter(x => String(x.customer_id) === String(id));
    const skus = new Set(mine.map(x => x.sku));
    const onhand = mine.reduce((a, x) => a + (Number(x.on_hand) || 0), 0);
    openDrawer('客户资料 · ' + (c.name || ''), `
      <div class="f2">
        <div class="field"><span>编号</span><div class="ro-val">${esc(c.code || '-')}</div></div>
        <div class="field"><span>联系人</span><div class="ro-val">${esc(c.contact_name || '-')}</div></div>
        <div class="field"><span>电话</span><div class="ro-val">${esc(c.phone || '-')}</div></div>
        <div class="field"><span>邮箱</span><div class="ro-val">${esc(c.email || '-')}</div></div>
        <div class="field" style="grid-column:1/-1"><span>地址</span><div class="ro-val">${esc(c.address || '-')}</div></div>
      </div>
      <div class="sec-t">该客户在库（按 SKU 汇总）</div>
      <div class="kv-row"><span>SKU 数</span><b>${skus.size}</b><span>在库件数</span><b>${onhand}</b></div>
      ${mine.slice(0, 12).map(x => `<div class="stock-line"><span class="mono">${esc(x.sku)}</span>
         <span>${esc(x.name || '')}</span><b>${x.on_hand || 0}</b></div>`).join('') || '<div class="mx-hint">该客户当前无在库商品</div>'}
      `,
      `<button class="btn-ghost" data-act="closeDrawer">关闭</button>
       ${isRO() ? '' : `<button class="btn-solid" data-v3="custedit" data-id="${c.id}">编辑资料</button>`}`);
  }

  /* ================================================================
     供应商档案 / 来货批次 / 批次库存（办公室版 A 组）
     ================================================================ */
  async function pageSup() {
    const list = (await api('/api/wms/suppliers')).data || [];
    const q = S.q.sup || {};
    const kw = (q.kw || '').toLowerCase();
    const rows = (list || []).filter(c => {
      if (q.status && (c.status || 'active') !== q.status) return false;
      if (!kw) return true;
      return [c.code, c.name, c.alias, c.contact, c.phone, c.country].join(' ').toLowerCase().includes(kw);
    });
    let h = head('🏭 供应商 <span class="mx-sub">供货方档案；单据保存建档时的名称与联系方式，改档不影响历史单据</span>',
      `${isRO() ? '' : `<button class="btn-solid" data-v3="supnew">＋ 新建供应商</button>`}`);
    h += filterBar([
      fText('名称 / 编号 / 联系人 / 电话', 'kw', '模糊搜索', 260),
      fSel('状态', 'status', ['- 全部 -', 'active|合作中', 'inactive|已停用']),
    ], 'sup');
    h += table({
      id: 'sup', rows, key: 'id',
      cols: [
        { t: '编号', k: 'code', render: r => `<span class="mono">${esc(r.code || '')}</span>` },
        { t: '供应商名称', k: 'name', render: r => `<b>${esc(r.name || '')}</b>` },
        { t: '联系人', k: 'contact', render: r => esc(r.contact || '-') },
        { t: '电话', k: 'phone', render: r => esc(r.phone || '-') },
        { t: '国家 / 地区', k: 'country', render: r => esc(r.country || '-') },
        { t: '批次', k: 'lot_count', render: r => num(r.lot_count || 0) + ' 批' },
        { t: '在库件数', k: 'in_stock', render: r => num(r.in_stock || 0) },
        { t: '状态', k: 'status', render: r => (r.status === 'inactive'
            ? '<span class="pill grey">已停用</span>' : '<span class="pill green">合作中</span>') },
      ],
      actions: r => `${isRO() ? '' : `<button class="btn-dash mini" data-v3="supedit" data-id="${r.id}">编辑</button>`}
        <button class="chev" data-v3="supopen" data-id="${r.id}">›</button>`,
    });
    return h;
  }

  function openSup(row) {
    const c = row || {};
    const v = k => esc(c[k] || '');
    U.openDrawer(row ? '编辑供应商' : '新建供应商', `
      <div class="f2">
        <div class="field"><span>供应商名称 *</span><input id="sp_name" placeholder="例如：North Peak Garment Factory" value="${v('name')}"></div>
        <div class="field"><span>编号</span><input id="sp_code" placeholder="留空自动生成" value="${v('code')}"></div>
        <div class="field"><span>简称 / 别名</span><input id="sp_alias" placeholder="客户习惯叫法" value="${v('alias')}"></div>
        <div class="field"><span>联系人</span><input id="sp_contact" placeholder="张三 / Mr. Wong" value="${v('contact')}"></div>
        <div class="field"><span>电话</span><input id="sp_phone" placeholder="+86 000 0000 0000" value="${v('phone')}"></div>
        <div class="field"><span>邮箱</span><input id="sp_email" placeholder="name@factory.com" value="${v('email')}"></div>
        <div class="field"><span>国家 / 地区</span><input id="sp_country" placeholder="CN / VN / HK" value="${v('country')}"></div>
        <div class="field"><span>付款条件</span><input id="sp_pay" placeholder="T/T 30 天" value="${v('payment_term')}"></div>
        <div class="field" style="grid-column:1/-1"><span>地址</span><input id="sp_addr" placeholder="工厂地址" value="${v('address')}"></div>
        <div class="field"><span>状态</span><select id="sp_status">
          <option value="active"${!row || c.status !== 'inactive' ? ' selected' : ''}>合作中</option>
          <option value="inactive"${row && c.status === 'inactive' ? ' selected' : ''}>已停用（不影响历史单据）</option></select></div>
        <div class="field" style="grid-column:1/-1"><span>备注</span><input id="sp_remark" placeholder="擅长品类 / 交期习惯" value="${v('remark')}"></div>
      </div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="supsave" data-id="${row ? row.id : ''}">保存</button>`);
  }

  async function pageLot() {
    const d = (await api('/api/wms/lots')).data || [];
    const q = S.q.lot || {};
    const kw = (q.kw || '').toLowerCase();
    const rows = d.filter(r => !kw || [r.no, r.invoice_no, r.container_no, r.supplier, r.customer]
      .join(' ').toLowerCase().includes(kw));
    let h = head('🎫 来货批次 <span class="mx-sub">一张供应商 Invoice 对应一个批次；可追溯该批的库位分布、出库与库存动作</span>',
      `<button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>`);
    h += filterBar([fText('批次号 / 发票号 / 柜号 / 供应商', 'kw', '模糊搜索', 280)], 'lot');
    h += table({
      id: 'lot', rows, key: 'id',
      cols: [
        { t: '批次号', k: 'no', render: r => `<b class="mono">${esc(r.no || '')}</b>` },
        { t: '供应商', k: 'supplier', render: r => esc(r.supplier || '未建档') },
        { t: '客户', k: 'customer', render: r => esc(r.customer || '-') },
        { t: '发票号', k: 'invoice_no', render: r => `<span class="mono">${esc(r.invoice_no || '-')}</span>` },
        { t: '到货日', k: 'arrived_date', render: r => esc(r.arrived_date || '-') },
        { t: '柜号', k: 'container_no', render: r => esc(r.container_no || '-') },
        { t: '入库单', k: 'asn_no', render: r => esc(r.asn_no || '-') },
        { t: '已出', k: 'out_qty', render: r => num(r.out_qty || 0) },
        { t: '在库', k: 'in_stock', render: r => `<b>${num(r.in_stock || 0)}</b>` },
      ],
      actions: r => `<button class="chev" data-v3="lotopen" data-id="${r.id}">›</button>`,
    });
    return h;
  }

  async function lotDetail(id) {
    const r = await api('/api/wms/lots/' + id);
    const d = r.data || {};
    const cell = (k, v) => `<div class="field"><span>${k}</span><div class="ro-val">${esc(String(v == null || v === '' ? '-' : v))}</div></div>`;
    let h = `<div class="f2">
      ${cell('批次号', d.no)}${cell('供应商', d.supplier)}${cell('客户', d.customer)}
      ${cell('发票号', d.invoice_no)}${cell('到货日', d.arrived_date)}${cell('柜号', d.container_no)}
      ${cell('原产国', d.origin_country)}${cell('入库单', d.asn_no)}${cell('当前在库', num(d.in_stock))}
    </div>`;
    h += `<div class="sec-t">在库分布 <span class="mx-sub">同款可跨库位、跨批次存放，此处仅列本批次</span></div>`;
    h += (d.stock || []).length ? `<table class="mini-tb"><thead><tr><th>SKU</th><th>品名</th><th>颜色 / 尺码</th><th>库位</th><th class="r">件数</th></tr></thead><tbody>
      ${d.stock.map(x => `<tr><td class="mono">${esc(x.sku)}</td><td>${esc(x.name || '')}</td>
        <td>${esc([x.color, x.size].filter(Boolean).join(' / '))}</td><td>${esc(x.location)}</td>
        <td class="r">${num(x.qty)}</td></tr>`).join('')}</tbody></table>`
      : '<div class="mx-hint">本批次已全部出清。</div>';
    h += `<div class="sec-t">出库去向</div>`;
    h += (d.outbound || []).length ? `<table class="mini-tb"><thead><tr><th>发运单</th><th>出库单</th><th>客户</th><th>发运日</th><th class="r">件数</th><th>状态</th></tr></thead><tbody>
      ${d.outbound.map(x => `<tr><td class="mono">${esc(x.no)}</td><td class="mono">${esc(x.order_no || '-')}</td>
        <td>${esc(x.customer || '-')}</td><td>${esc(x.ship_date || '-')}</td><td class="r">${num(x.qty)}</td>
        <td>${esc(x.status || '')}</td></tr>`).join('')}</tbody></table>`
      : '<div class="mx-hint">暂无出库记录。</div>';
    h += `<div class="sec-t">库存动作记录</div>`;
    h += (d.moves || []).length ? `<table class="mini-tb"><thead><tr><th>时间</th><th>方向</th><th>SKU</th><th>库位</th><th class="r">件数</th><th>单据</th><th>经手</th></tr></thead><tbody>
      ${d.moves.slice(0, 80).map(x => `<tr><td class="sub">${esc(String(x.created_at || '').slice(0, 16))}</td>
        <td>${x.type === 'inbound' ? '入库' : '出库'}</td><td class="mono">${esc(x.sku)}</td>
        <td>${esc(x.location || '')}</td><td class="r">${num(x.qty)}</td>
        <td class="mono">${esc(x.reference_no || '-')}</td><td>${esc(x.operator || '-')}</td></tr>`).join('')}</tbody></table>`
      : '<div class="mx-hint">暂无库存动作记录。</div>';
    U.openDrawer('批次追溯 · ' + (d.no || ''), h,
      `<button class="btn-ghost" data-act="closeDrawer">关闭</button>
       ${d.asn_no ? `<a class="btn-o" href="/print/putaway?no=${encodeURIComponent(d.asn_no)}" target="_blank">🖨 打上架单</a>` : ''}`);
  }

  async function pageInvLot() {
    const kw = (S.q.invlot || {}).kw || '';
    const rows = (await api('/api/wms/inventory/by-lot?q=' + encodeURIComponent(kw))).data || [];
    let h = head('📦 批次库存 <span class="mx-sub">同一款不同批次分列；出库按批次指定发货</span>',
      `<button class="btn-o" data-v3="opening">⬆ 期初库存导入</button>
       <button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>`);
    h += filterBar([fText('款号 / 批次号 / 库位', 'kw', '模糊搜索', 280)], 'invlot');
    h += table({
      id: 'invlot', rows, key: 'lot_id',
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<b class="mono">${esc(r.sku || '')}</b>` },
        { t: '品名', k: 'name', render: r => esc(r.name || '') },
        { t: '颜色 / 尺码', k: 'color', render: r => esc([r.color, r.size].filter(Boolean).join(' / ') || '-') },
        { t: '批次号', k: 'lot_no', render: r => (r.lot_no ? `<span class="mono">${esc(r.lot_no)}</span>` : '<span class="sub">历史/未分批次</span>') },
        { t: '供应商', k: 'supplier', render: r => esc(r.supplier || '-') },
        { t: '到货日', k: 'arrived_date', render: r => esc(r.arrived_date || '-') },
        { t: '库位', k: 'location', render: r => `<span class="mono">${esc(r.location || '')}</span>` },
        { t: '件数', k: 'qty', render: r => `<b>${num(r.qty || 0)}</b>` },
      ],
      actions: r => (r.lot_id ? `<button class="chev" data-v3="lotopen" data-id="${r.lot_id}">›</button>` : ''),
    });
    return h;
  }

  function openOpening() {
    U.openDrawer('期初库存导入（老系统余额转进来）', `
      <div class="mx-hint">一行一件货：<b>款号、批次号（原 Invoice 号）、库位、数量</b>；库位留空则入默认库位。
        同一批次号会归到同一个批次，重复导入会再叠加一次，导之前先核对。</div>
      <div class="field" style="margin-top:10px"><span>客户（可选，便于按客户查批次）</span>
        <select id="op_cust">${U.custOpts(U.V3.cache.cust || [], '')}</select></div>
      <div class="field"><span>默认库位</span><select id="op_loc">${locOpts(U.V3.cache.loc || [], '')}</select></div>
      <div class="field" style="margin-top:8px"><span>粘贴区</span>
        <textarea id="op_txt" rows="10" placeholder="J1D0484J-BLK-M, ESSF26166, TBD-01, 102
J1D0484J-BLK-L, ESSF26166, TBD-01, 102
J1D0459J-NVY-S, ESSF26137, , 60" style="width:100%;font-family:ui-monospace,Menlo,monospace"></textarea></div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="openingsave">开始导入</button>`);
  }

  async function doOpening() {
    const txt = gv('op_txt');
    if (!txt) return toast('请先粘贴数据', 'err');
    const lines = [];
    txt.split(/\r?\n/).forEach(ln => {
      if (!ln.trim()) return;
      const p = ln.split(/[\t,]+/).map(x => x.trim());
      if (p.length < 4) return;
      lines.push({ sku: p[0], lot_no: p[1], location: p[2] || gv('op_loc'), qty: Number(p[3]) || 0 });
    });
    if (!lines.length) return toast('没有解析到有效行，格式是：款号, 批次号, 库位, 数量', 'err');
    try {
      const r = await api('/api/wms/stock/opening', { method: 'POST', body: {
        customer_id: Number(gv('op_cust')) || null, location: gv('op_loc'), lines } });
      toast(r.msg || ('已导入 ' + lines.length + ' 行'));
      U.drop(); closeDrawer(); openPage(S.cur);
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ---------------- 覆盖 PAGES ---------------- */
  PAGES.home = () => U.pageHome();

  /* ================================================================
     页面：使用指南（办公室版）
     写的是这套系统真实要做的事，不是功能列表堆砌
     ================================================================ */
  function pageGuide() {
    const step = (n, t, d) => `<div class="step"><b>${n}</b><div><b>${t}</b><br><i>${d}</i></div></div>`;
    const qa = (q, a) => `<div class="qa"><b>${q}</b><br>${a}</div>`;
    let h = head('📖 Operations Manual <span class="mx-sub">使用指南 · Standard operating procedure</span>',
      `<button class="btn-o" onclick="window.print()">🖨 Print · 打印</button>`);
    const row = (no, en, zh, out_en, out_zh) => `<tr>
        <td class="gd-no">${no}</td>
        <td class="gd-act">${en}<div class="gd-zh">${zh}</div></td>
        <td class="gd-out">${out_en}<div class="gd-zh">${out_zh}</div></td></tr>`;
    const mrow = (menu, en, zh) => `<tr><td class="gd-menu">${menu}</td>
        <td class="gd-act">${en}<div class="gd-zh">${zh}</div></td></tr>`;
    const qrow = (q_en, q_zh, a_en, a_zh) => `<tr><td class="gd-act">${q_en}<div class="gd-zh">${q_zh}</div></td>
        <td class="gd-out">${a_en}<div class="gd-zh">${a_zh}</div></td></tr>`;

    h += `<div class="guide">
      <div class="gd-lead">
        <p class="en">Operating procedure for a 3PL apparel transload warehouse. Scope: office users only (up to 8 concurrent), one screen, no scanner role, no customer portal.</p>
        <p class="zh">服装外贸中转仓办公室作业规程。适用范围：仅办公室账号（最多 8 人同时操作），单一后台，无仓管扫码端、无客户自助端。</p>
      </div>

      <h3 class="gd-h">1 &nbsp;End-to-end flow <span>全流程</span></h3>
      <table class="gd-tb">
        <thead><tr><th>#</th><th>What you do<span class="gd-zh">操作</span></th><th>What the system does<span class="gd-zh">系统结果</span></th></tr></thead>
        <tbody>
        ${row('01', 'Set up master data: create the customer (billing address, contact, default destination) and the style, with colors and sizes built as one matrix. Done once per new customer or style.',
               '建立主数据：客户档案（地址、联系人、默认收货地）与款号（款 → 颜色 → 尺码一次建成矩阵）。每新增客户或款号各做一次。',
               'The customer and style become selectable on every receipt and order form.',
               '此后所有入库单、出库单可直接调用该客户与款号。')}
        ${row('02', 'Receive: Inbound → ASNs → New. Record customer, vendor, lot no (defaults to the invoice no), container no, B/L, arrival date. Enter the physical receipt: cartons, carton L×W×H in inches, gross weight in lbs. Enter quantities by style × color × size.',
               '收货入库：入库 → 入库单 → 新建。填写客户、供应商、批次号（默认取 Invoice 号）、柜号、B/L、到货日；录入实收箱数、外箱长宽高（英寸）与毛重（磅）；按款 × 颜色 × 尺码录入数量。',
               'Stock posts on submit. Shortage, carton damage or color deviation is flagged on the line; the amount not yet agreed stays pending confirmation and is not posted until released.',
               '提交即入账。短装、破箱、颜色不符在对应行标注；未经确认的部分挂「待确认」，放行后方入账。')}
        ${row('03', 'Putaway: print the putaway list, place the goods, then correct the line location to the bin actually used. Locations may be renamed, added or retired; renaming does not break history.',
               '上架：打印上架单，实物上架后把行上的库位改为实际货位。库位可改名、可新增、可停用，改名不影响历史记录。',
               'Bin labels print the bin code and a QR code only; scanning a label shows what is stored in that bin.',
               '库位标签只印库位码与二维码；扫码即显示该货位的在库内容。')}
        ${row('04', 'Order: Outbound → Orders → New. Paste the customer Excel when one exists — style, color and size are matched automatically, including alias spellings previously confirmed for that customer.',
               '出库建单：出库 → 出库单 → 新建。客户提供 Excel 时可直接粘贴导入，系统按款号、颜色、尺码自动匹配，并优先采用该客户此前确认过的写法。',
               'Orders are never blocked by stock. Available quantity ships first; the remainder is carried as a shortage on the same order.',
               '库存不足不阻断建单。可发数量先行发运，余量作为缺口留在本单。')}
        ${row('05', 'Value-added: open a ticket before the work — retag, repack, relabel, inspection — tied to the order and SKU.',
               '增值服务：作业前先开工单（换吊牌、换包装、重贴标、开箱检验），绑定对应出库单与 SKU。',
               'Open tickets are listed on the order detail and counted again at shipping confirmation, so finished work cannot leave without a record.',
               '未完成工单显示在出库单明细，并在发运确认时计数提示，避免作业完成但无单据记录。')}
        ${row('06', 'Ship: on the order line choose Ship. Enter ship date, mode (FCL / LCL / Air / FTL / LTL / Rail / Courier), carrier, container, seal.',
               '发运：在出库单行尾选择「发运」，填写发运日、运输方式（FCL / LCL / Air / FTL / LTL / Rail / Courier）、承运商、柜号、封条。',
               'Stock is deducted at confirmation only. Quantity that cannot be shipped stays open on the order for a later shipment; nothing is rolled back.',
               '仅在确认发运时扣减库存。无法发出的数量留在原单再建补发，不做整单回滚。')}
        ${row('07', 'Bill: Settlement → Storage. Charge once per lot in USD, amount entered manually. No free period.',
               '计费：结算 → 仓储费。按批次一次性预收，USD 手工填列，无免租期。',
               'A lot stays billable until fully shipped; if one carton remains, the original amount still applies. Lot balance is visible on the ASN list and in lot stock.',
               '批次未出清持续计费；仅剩一件仍按原金额计。批次余量可在入库单列表与批次库存查看。')}
        </tbody>
      </table>

      <h3 class="gd-h">2 &nbsp;Menu reference <span>菜单说明</span></h3>
      <table class="gd-tb">
        <thead><tr><th>Menu<span class="gd-zh">菜单</span></th><th>Purpose<span class="gd-zh">用途</span></th></tr></thead>
        <tbody>
        ${mrow('Master data → Vendors', 'Vendor master. One vendor invoice equals one lot. Documents keep the name and contact captured at creation, so later edits never alter posted records.', '供应商档案。一张供应商 Invoice 对应一个批次。单据保留建档时的名称与联系方式，后续改档不影响已发生单据。')}
        ${mrow('Master data → Locations', 'Bin and shelf master. Renamable, expandable; renaming migrates stock, ledger and count records with the code.', '库位档案。可改名、可扩展；改名时在库、流水与盘点记录随库位码一并迁移。')}
        ${mrow('Inbound → ASNs', 'Receipts with lot, vendor, cartons, gross weight, received balance and billing status.', '入库单。含批次、供应商、箱数、毛重、批次余量与计费状态。')}
        ${mrow('Inbound → Lots', 'Trace one lot end to end: source invoice, quantity received, shipped, on hand, and every shipment it went out on.', '来货批次。可完整追溯单一批次：来源 Invoice、收货量、已发量、在库量及全部出库去向。')}
        ${mrow('Inbound → Lot stock', 'The same style held in two lots is listed separately; dispatch is always lot-specific.', '批次库存。同款多批次分列显示；出库始终按批次指定发货。')}
        ${mrow('Outbound → Orders', 'Customer orders with priority (normal / urgent / critical), shortage and shipment history.', '出库单。含优先级（普通 / 加急 / 特急）、缺口与发运记录。')}
        ${mrow('Outbound → Shipments', 'One record per truck load or container, with seal, mode and carrier.', '发运单。一次装车或一个柜一条记录，含封条、运输方式与承运商。')}
        ${mrow('Value-added', 'Retag, repack, relabel and inspection tickets attached to orders.', '增值服务工单：换吊牌、换包装、重贴标与开箱检验，挂靠出库单。')}
        ${mrow('Settlement', 'Per-lot storage billing and export archive; every export keeps its filter snapshot and can be downloaded again.', '结算：按批次计收仓储费，并保存导出档案；每次导出保留筛选条件快照，可重复下载。')}
        </tbody>
      </table>

      <h3 class="gd-h">3 &nbsp;Operating rules <span>作业口径</span></h3>
      <table class="gd-tb">
        <thead><tr><th>Rule<span class="gd-zh">口径</span></th><th>Answer<span class="gd-zh">说明</span></th></tr></thead>
        <tbody>
        ${qrow('Is an order blocked when stock is short?', '库存不足会拦建单吗？',
               'No. Entry is unvalidated by design. At shipping, only the quantity physically available is deducted; the rest stays open on the order.', '不会。建单不做库存校验；发运时仅扣实际可发数量，其余留在本单未发。')}
        ${qrow('Are lots allocated automatically (FIFO)?', '会按先进先出自动配批吗？',
               'No. The lot is selected manually; only that lot is deducted. If it is short, the line records a shortage — no substitution from another lot.', '不会。批次由人工指定，仅扣指定批次；该批不足即记短装，不挪用其他批次。')}
        ${qrow('Does a customer email trigger anything?', '客户邮件通知发货是否触发系统动作？',
               'No. The process starts at container receiving. Customer emails are not an input to the system.', '不触发。流程自「收柜入库」开始，客户邮件不作为系统输入。')}
        ${qrow('Carton marks, whole-carton scanning, in-transit tracking?', '箱唛、扫箱整箱入库、在途运输？',
               'Out of scope for this office edition. These modules are not included and no entry exists for them.', '本办公室版本不含此三项，系统内无对应入口。')}
        ${qrow('Which units are used?', '系统采用何单位？',
               'Cartons for count, inches for carton dimensions, pounds for gross weight, CBM for volume. Pallet footprint 48 × 40 in; load height 80 in by default, 64 in optional.', '件数以箱计，外箱尺寸以英寸计，毛重以磅计，体积以 CBM 计。托盘底面 48 × 40 英寸，装载高度默认 80 英寸，可选 64 英寸。')}
        ${qrow('Where are exported files kept?', '导出文件在哪里？',
               'Settlement → Export records: re-download any export with the original filters. A copy remains in the server exports folder.', '结算 → 导出记录：可按原筛选条件重新下载；服务器 exports 目录同时留底。')}
        </tbody>
      </table>

      <div class="gd-foot">
        <p class="en">Retention: documents kept 3 – 5 years. Volume assumption: approximately 300,000 rows per quarter, up to 8 concurrent office users.</p>
        <p class="zh">资料保存 3–5 年。数据规模假设：每季度约 30 万行，办公室最多 8 人同时操作。</p>
      </div>
    </div>`;
    return h;
  }

  PAGES.asn = () => U.pageAsn();
  PAGES.order = () => U.pageOrder();
  PAGES.cust = () => pageCust();
  PAGES.item = () => pageItem();
  PAGES.ship = () => pageShipList();
  PAGES.settle = () => pageSettle();
  PAGES.guide = () => pageGuide();
  PAGES.sup = () => pageSup();
  PAGES.lot = () => pageLot();
  PAGES.invlot = () => pageInvLot();

  /* 出库单上的「发运记录」抽屉：把已发生的发运集中看，不必再开一个菜单 */
  async function shipLog() {
    const d = await api('/api/wms/shipments');
    const rows = (d.data || []).slice(0, 80);
    const h = rows.length ? `<table class="mini-tb"><thead><tr><th>发运单</th><th>发运日</th><th>客户</th>
        <th>运输方式</th><th>柜号 / 封条</th><th class="r">件数</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="mono">${esc(r.no)}</td><td>${esc(r.ship_date || '-')}</td>
        <td>${esc(r.customer || '-')}</td><td>${esc(U.MODE_CN[r.mode] || r.mode || '-')}</td>
        <td>${esc(r.container_no || '-')}<div class="sub">${esc(r.seal_no || '')}</div></td>
        <td class="r">${num(r.qty)}</td>
        <td><span class="link" data-v3="shipdetail" data-id="${r.id}">明细 ›</span></td></tr>`).join('')}
      </tbody></table>` : '<div class="mx-hint">暂无发运记录。出库单行尾点「发运」就会生成一条。</div>';
    openDrawer('发运记录 <span class="mx-sub">一次装车一条，含柜号、封条、运输方式</span>', h,
      `${isRO() ? '' : '<button class="btn-solid" data-v3="newship">＋ 新建发运单</button>'}
       <button class="btn-ghost" data-act="closeDrawer">关闭</button>`);
  }

  async function pageShipList() {
    const d = await api('/api/wms/shipments');
    const q = S.q.ship || {};
    const rows = filt(d.data || [], q, [
      ['df', (r, v) => String(r.ship_date || r.created_at || '').slice(0, 10) >= v],
      ['dt', (r, v) => String(r.ship_date || r.created_at || '').slice(0, 10) <= v],
    ]);
    let h = head('🚚 发运单 <span class="mx-sub">一张发运单对应一次装车；支持订单分批发运</span>',
      `<button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>
       ${isRO() ? '' : `<button class="btn-solid" data-v3="newship">＋ 新建发运单</button>`}`);
    h += filterBar([fDate('发运日 从', 'df'), fDate('到', 'dt')], 'ship');
    h += quickBar('ship');
    h += table({
      id: 'ship', rows, key: 'id',
      cols: [
        { t: '发运单', k: 'no', render: r => `<span class="link" data-v3="shipdetail" data-id="${r.id}">${esc(r.no)}</span>
            <div class="sub">${esc(r.doc_no || '')}</div>` },
        { t: '发运日', k: 'ship_date', render: r => esc(r.ship_date || '-') },
        { t: '客户', k: 'customer', render: r => esc(r.customer || '-') },
        { t: '运输方式', k: 'mode', render: r => esc(U.MODE_CN[r.mode] || r.mode || '-') },
        { t: '承运商', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: '柜号 / 封条', k: 'container_no', render: r => `${esc(r.container_no || '-')}<div class="sub">${esc(r.seal_no || '')}</div>` },
        { t: '订单 · 件数', k: 'qty', render: r => `${num(r.orders)} 单 · <b>${num(r.qty)}</b> 件` },
        { t: '状态', k: 'status', render: r => v3Status(r.status) },
      ],
      actions: r => `${r.status === 'draft' && !isRO()
        ? `<button class="btn-green mini" data-v3="shipconfirm" data-id="${r.id}">确认发运</button>
           <button class="btn-ghost mini" data-v3="shipcancel" data-id="${r.id}">取消</button>`
        : `<button class="btn-dash mini" data-v3="printship" data-id="${r.id}">打印</button>`}`,
    });
    return h;
  }

  async function shipDetail(id) {
    const r = await api('/api/wms/shipments/' + id);
    const s = r.data || {};
    const its = r.items || [];
    let h = `<div class="kv2">
      <div><span>发运日</span><b>${esc(s.ship_date || '-')}</b></div>
      <div><span>运输方式</span><b>${esc(U.MODE_CN[s.mode] || s.mode || '-')}</b></div>
      <div><span>承运商</span><b>${esc(s.carrier || '-')}</b></div>
      <div><span>主运单号</span><b>${esc(s.doc_no || '-')}</b></div>
      <div><span>柜号 <i class="u no-i18n">Container</i></span><b>${esc(s.container_no || '-')}</b></div>
      <div><span>封条</span><b>${esc(s.seal_no || '-')}</b></div>
      <div><span>船名航次</span><b>${esc(s.vessel_voyage || '-')}</b></div>
      <div><span>航班</span><b>${esc(s.flight_no || '-')}</b></div>
      <div><span>卡车 / 挂车号 · 司机</span><b>${esc(s.plate_no || '-')} ${esc(s.driver || '')}</b></div>
      <div><span>状态</span><b>${v3Status(s.status)}</b></div>
      ${Number(s.short_qty || 0) > 0 ? `<div><span>短装（挂未发）</span><b style="color:#c0392b">${num(s.short_qty)} 件</b></div>` : ''}
    </div>`;
    h += `<table class="lines"><thead><tr><th>出库单</th><th>SKU</th><th>品名</th><th>色 / 码</th>
      <th class="num">${s.status === 'draft' ? '计划件数' : '实发件数'}</th></tr></thead><tbody>`;
    const done = (s.status === 'confirmed' || s.status === 'partial');
    its.forEach(i => {
      const q = done ? (i.shipped_qty || 0) : i.qty;
      h += `<tr><td class="mono">${esc(i.order_no || '-')}</td><td class="mono">${esc(i.sku)}</td>
        <td>${esc(i.name || '-')}</td><td>${esc([i.color, i.size].filter(Boolean).join(' / ') || '-')}</td>
        <td class="num"><b>${num(q)}</b></td></tr>`;
    });
    h += '</tbody></table>';
    openDrawer(`发运单 ${esc(s.no)}`, h, `
      <button class="btn-ghost" data-act="closeDrawer">关闭</button>
      <button class="btn-dash" data-v3="printship" data-id="${s.id}">🖨 打印发运单</button>
      ${s.status === 'draft' && !isRO() ? `<button class="btn-green" data-v3="shipconfirm" data-id="${s.id}">确认发运</button>` : ''}`);
  }

  /* ---------------- ACT 覆盖 ---------------- */
  const A = {
    newin: () => { if (S.cur !== 'asn') openPage('asn'); U.openBuilder('in'); },
    newout: () => { if (S.cur !== 'order') openPage('order'); U.openBuilder('out'); },
    newship: () => U.openShipDrawer(),
    refresh: () => { U.drop(); clearCache(); openPage(S.cur); },
    month: (el) => { S.settleMonth = el.value; S.cache.settle = null; openPage('settle'); },
    exportbilling: () => doExport('billing', S.settleMonth || U.today().slice(0, 7)),

    /* ---- 就地改款名 / 改颜色名 ---- */
    rnspu: async (el) => {
      const id = el.dataset.id, cur = el.dataset.name || '';
      const name = prompt('改款名：当前「' + cur + '」', cur);
      if (name == null) return;
      const v = String(name).trim();
      if (!v || v === cur) return;
      try {
        await api('/api/spus/' + id, { method: 'PUT', body: { name: v } });
        U.drop('items'); U.drop('spu:' + String(V3.b.spu ? V3.b.spu.code : '').toUpperCase());
        const sp = await U.spuOf(V3.b.spu.code, true);
        if (sp) { V3.b.spu = sp; U.paintMatrix(V3.b.mode); }
        toast('款名已改为：' + v);
      } catch (e) { toast(e.message || '改名失败', 'err'); }
    },
    rncolor: async (el) => {
      const id = el.dataset.id, from = el.dataset.from || '';
      const name = prompt('改颜色：当前「' + from + '」', from);
      if (name == null) return;
      const v = String(name).trim();
      if (!v || v === from) return;
      try {
        await api('/api/spus/' + id + '/color', { method: 'PUT', body: { from: from, to: v } });
        U.drop('items'); U.drop('spu:' + String(V3.b.spu ? V3.b.spu.code : '').toUpperCase());
        const sp = await U.spuOf(V3.b.spu.code, true);
        if (sp) { V3.b.spu = sp; U.paintMatrix(V3.b.mode); }
        toast('颜色已改为：' + v);
      } catch (e) { toast(e.message || '改名失败', 'err'); }
    },

    shiplog: () => window.V3SHIP.shipLog(),

    /* ---- 供应商 Excel（Invoice + Packing List）一键导单 ---- */
    impxls: () => {
      openDrawer('从供应商 Excel 导单', `
        <div class="f2">
          <div class="field" style="grid-column:1/-1"><span>选择 Invoice + Packing List 的 xlsx</span>
            <input id="ix_file" type="file" accept=".xlsx"></div>
          <div class="field"><span>入账库位</span><input id="ix_loc" value="TBD-01"></div>
        </div>
        <div class="mx-hint">解析结果先行预览（发票号、船名航次、柜号、各款箱数与重量尺码），确认后建单并入账。</div>
        <div id="ix_prev"></div>`,
        `<button class="btn-ghost" data-act="closeDrawer">取消</button>
         <button class="btn-dash" data-v3="impParse">解析预览</button>
         <button class="btn-green" data-v3="impCommit" disabled id="ix_go">建单入账</button>`);
      V3.imp = null;
    },
    impParse: async () => {
      const f = document.getElementById('ix_file');
      const box = document.getElementById('ix_prev');
      if (!f || !f.files || !f.files[0]) { toast('请先选择 xlsx 文件'); return; }
      const b64 = await new Promise((ok, bad) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1] || '');
        r.onerror = bad;
        r.readAsDataURL(f.files[0]);
      });
      try {
        const r = await api('/api/wms/import/invoice/preview', { method: 'POST', body: { b64: b64 } });
        const d = r.data || {};
        V3.imp = d;
        const hd = d.header || {};
        let h = `<div class="kv2" style="margin-top:12px">
          <div><span>发票号 <i class="u no-i18n">Invoice</i></span><b>${esc(hd.invoice_no || '-')}</b></div>
          <div><span>ETD</span><b>${esc(hd.etd || '-')}</b></div>
          <div><span>船名 / 航次</span><b>${esc((hd.vessel || '-') + ' / ' + (hd.voyage || '-'))}</b></div>
          <div><span>柜号 <i class="u no-i18n">Container</i></span><b>${esc(hd.container || '-')}</b></div>
        </div><table class="lines"><thead><tr><th>SF PO#</th><th>款号</th><th>颜色</th><th class="num">件数</th>
          <th class="num">箱数</th><th class="num">PCS/CTN</th><th class="num">单箱毛重</th><th>箱规</th></tr></thead><tbody>`;
        (d.lines || []).forEach(l => {
          h += `<tr><td class="mono">${esc(l.sf_po)}</td><td class="mono">${esc(l.style)}</td>
            <td>${esc(l.color)}</td><td class="num">${num(l.qty)}</td><td class="num">${num(l.ctn)}</td>
            <td class="num">${num(l.pcs_ctn)}</td><td class="num">${l.gw_ctn || '-'}</td>
            <td>${esc([l.l, l.w, l.h].join(' × '))}</td></tr>`;
        });
        h += `</tbody></table>`;
        box.innerHTML = h;
        const go = document.getElementById('ix_go');
        if (go) go.disabled = false;
      } catch (e) { toast(e.message || '解析失败', 'err'); }
    },
    impCommit: async () => {
      if (!V3.imp) { toast('请先解析'); return; }
      const loc = (document.getElementById('ix_loc') || {}).value || 'TBD-01';
      const hd = Object.assign({}, V3.imp.header, { currency: 'USD' });
      delete hd.customer;
      hd.customer = 'STITCH FUSION APPAREL GROUP';
      hd.supplier = "IT'S FASHION";
      try {
        const r = await api('/api/wms/import/invoice/commit', { method: 'POST',
          body: { header: hd, lines: V3.imp.lines, location: loc } });
        closeDrawer();
        toast('已建入库单 ' + ((r.data || {}).no || '') + '，共 ' + ((r.data || {}).qty || 0) + ' 件');
        S.reload = {}; openPage('asn');
      } catch (e) { toast(e.message || '建单失败', 'err'); }
    },

    /* ---- 外部单据打印 & 收货登记 ---- */
    printdoc: (el) => {
      const id = el.dataset.id, doc = el.dataset.doc;
      window.open('/api/wms/orders/' + id + '/print/' + doc, '_blank');
    },
    receive: (el) => {
      const oid = el.dataset.id, item = el.dataset.item, max = Number(el.dataset.max || 0);
      openDrawer('收货登记', `
        <div class="f2">
          <div class="field"><span>本次收货数量</span><input id="rc_qty" type="number" min="0" value="${max}"></div>
          <div class="field"><span>收货日</span><input id="rc_date" type="date" value="${new Date().toISOString().slice(0,10)}"></div>
          <div class="field"><span>Index</span><input id="rc_index" placeholder="525"></div>
          <div class="field"><span>Log No.</span><input id="rc_log" placeholder="477"></div>
          <div class="field"><span>AWB</span><input id="rc_awb" placeholder="JXU62671458"></div>
          <div class="field"><span>备注</span><input id="rc_rm" placeholder="部分收货 / 短少待补"></div>
        </div>
        <div class="mx-hint">逐行登记客户实收数量，余量自动计为待收。</div>`,
        `<button class="btn-ghost" data-act="closeDrawer">取消</button>
         <button class="btn-green" data-v3="receiveSave" data-id="${oid}" data-item="${item}">保存</button>`);
    },
    receiveSave: async (el) => {
      const oid = el.dataset.id, item = el.dataset.item;
      const g = id => { const x = document.getElementById(id); return x ? String(x.value || '').trim() : ''; };
      try {
        await api('/api/wms/orders/' + oid + '/receipt', { method: 'POST', body: {
          item_id: Number(item), qty: Number(g('rc_qty') || 0), rec_date: g('rc_date'),
          index_no: g('rc_index'), log_no: g('rc_log'), awb: g('rc_awb'), remark: g('rc_rm') } });
        closeDrawer(); toast('收货已登记');
        orderDetail(Number(oid));
      } catch (e) { toast(e.message || '登记失败', 'err'); }
    },

    /* ---- 商品编辑 / 新增 / 停用 ---- */
    itemedit: (el) => openItemEdit(el.dataset.sku),
    itemnew: () => openItemNew(),
    itemsave: async (el) => {
      const g = id => { const x = document.getElementById(id); return x ? String(x.value == null ? '' : x.value).trim() : ''; };
      const sku = el.dataset.sku, pid = el.dataset.pid, spuId = el.dataset.spu;
      try {
        if (spuId) {
          await api('/api/spus/' + spuId, { method: 'PUT', body: {
            name: g('ie_spu_name') || undefined, customer_id: Number(g('ie_cust')) || null,
            hs_code: g('ie_hs'), origin_country: g('ie_origin'), declared_name: g('ie_decl'),
            net_weight: g('ie_nw') === '' ? null : Number(g('ie_nw')),
            cbm: g('ie_cbm') === '' ? null : Number(g('ie_cbm')),
            customer_po: g('ie_cpo'), customer_style: g('ie_cstyle'),
            unit_price: g('ie_price') === '' ? null : Number(g('ie_price')),
            currency: g('ie_cur') || 'USD' } });
        }
        await api('/api/products/' + pid, { method: 'PUT', body: {
          name: g('ie_name'), color: g('ie_color'), size: g('ie_size'),
          barcode: g('ie_barcode'), safety_stock: Number(g('ie_safety')) || 0,
          pcs_per_ctn: g('ie_pcs') === '' ? null : Number(g('ie_pcs')),
          ctn_count: g('ie_ctn') === '' ? null : Number(g('ie_ctn')),
          ctn_no_from: g('ie_no1') === '' ? null : Number(g('ie_no1')),
          ctn_no_to: g('ie_no2') === '' ? null : Number(g('ie_no2')),
          ctn_l: g('ie_cl') === '' ? null : Number(g('ie_cl')),
          ctn_w: g('ie_cw') === '' ? null : Number(g('ie_cw')),
          ctn_h: g('ie_ch') === '' ? null : Number(g('ie_ch')),
          ctn_nw: g('ie_cnw') === '' ? null : Number(g('ie_cnw')),
          ctn_gw: g('ie_cgw') === '' ? null : Number(g('ie_cgw')) } });
        const from = g('ie_from'), to = g('ie_to'), mq = Number(g('ie_moveqty')) || 0;
        if (from && to && from !== to && mq > 0) {
          await api('/api/wms/stock/move', { method: 'POST', body: { sku: sku, from: from, to: to, qty: mq } });
        }
        U.drop('items'); U.drop('spu:' + String(sku.split('-').slice(0, 2).join('-')).toUpperCase());
        closeDrawer();
        toast('已保存：' + sku);
        if (S.cur === 'item') openPage('item', true);
      } catch (e) { toast(e.message || '保存失败', 'err'); }
    },
    itemcreate: async () => {
      const g = id => { const x = document.getElementById(id); return x ? String(x.value == null ? '' : x.value).trim() : ''; };
      const color = g('in_color') || '-';
      const size = g('in_size') || '-';
      const qty = Number(g('in_qty')) || 0;
      const safety = Number(g('in_safety')) || 0;
      const loc = g('in_loc');
      if (qty > 0 && !loc) return toast('要放货就得选库位', 'err');
      try {
        let code = g('in_spu');
        if (code === '__new') {
          const nm = g('in_spuname');
          if (!nm) return toast('新建款要填款名', 'err');
          const r = await api('/api/spus', { method: 'POST', body: { name: nm, customer_id: Number(g('in_cust')) || null } });
          code = r.data.code;
        }
        const sp = await api('/api/spus/' + encodeURIComponent(code));
        const spuId = sp.data.id;
        await api('/api/spus/' + spuId + '/variants', { method: 'POST', body: { pairs: [
          { color: color, size: size, qty: qty, safety_stock: safety, location: loc || undefined }] } });
        U.drop('items'); U.drop('spu:' + String(code).toUpperCase());
        closeDrawer();
        toast('已新增 SKU：' + code + ' · ' + color + ' / ' + size);
        if (S.cur === 'item') openPage('item', true);
      } catch (e) { toast(e.message || '新增失败', 'err'); }
    },
    itemtoggle: async (el) => {
      const sku = el.dataset.sku, st = el.dataset.status === 'inactive' ? 'active' : 'inactive';
      const it = await itemOf(sku);
      const spu = it && it.spu ? await U.spuOf(it.spu) : null;
      const v = spu ? (spu.variants || []).find(x => x.sku === sku) : null;
      if (!v) return toast('找不到这个 SKU', 'err');
      try {
        await api('/api/products/' + v.id, { method: 'PUT', body: { status: st } });
        U.drop('items');
        openPage('item', true);
        toast(st === 'inactive' ? '已停用：' + sku : '已启用：' + sku);
      } catch (e) { toast(e.message || '操作失败', 'err'); }
    },

    /* ---- 客户主数据 ---- */
    quickdate: (el) => {
      const r = el.dataset.r, page = el.dataset.p;
      const iso = d => { const x = new Date(d); return x.getFullYear() + '-' +
        String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
      const now = new Date();
      let df = '', dt = '';
      if (r === 'today') { df = dt = iso(now); }
      else if (r === 'y1') { const d = new Date(now); d.setDate(d.getDate() - 1); df = dt = iso(d); }
      else if (r === 'd7') { const d = new Date(now); d.setDate(d.getDate() - 6); df = iso(d); dt = iso(now); }
      else if (r === 'd30') { const d = new Date(now); d.setDate(d.getDate() - 29); df = iso(d); dt = iso(now); }
      else if (r === 'm') { df = iso(new Date(now.getFullYear(), now.getMonth(), 1));
        dt = iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)); }
      else if (r === 'lm') { df = iso(new Date(now.getFullYear(), now.getMonth() - 1, 1));
        dt = iso(new Date(now.getFullYear(), now.getMonth(), 0)); }
      else if (r === 'y') { df = now.getFullYear() + '-01-01'; dt = now.getFullYear() + '-12-31'; }
      const set = (name, v) => { const x = document.querySelector('#page [data-f="' + name + '"]'); if (x) x.value = v; };
      set('df', df); set('dt', dt);
      S.q[page] = (typeof readFilters === 'function') ? readFilters() : (S.q[page] || {});
      openPage(page);
    },
    supnew: () => openSup(null),
    supopen: async (el) => {
      const list = (await api('/api/wms/suppliers')).data || [];
      const c = (list || []).find(x => String(x.id) === String(el.dataset.id));
      if (c) openSup(c);
    },
    supedit: async (el) => {
      const list = (await api('/api/wms/suppliers')).data || [];
      openSup((list || []).find(x => String(x.id) === String(el.dataset.id)) || null);
    },
    supsave: async (el) => {
      const name = gv('sp_name');
      if (!name) return toast('供应商名称必填', 'err');
      const body = { id: Number(el.dataset.id) || null, name, code: gv('sp_code'), alias: gv('sp_alias'),
                     contact: gv('sp_contact'), phone: gv('sp_phone'), email: gv('sp_email'),
                     country: gv('sp_country'), payment_term: gv('sp_pay'), address: gv('sp_addr'),
                     status: gv('sp_status') || 'active', remark: gv('sp_remark') };
      try {
        await api('/api/wms/suppliers', { method: 'POST', body });
        U.drop('sup'); closeDrawer();
        toast(body.id ? '供应商已更新' : ('已新建供应商：' + name));
        if (S.cur === 'sup') openPage('sup', true);
      } catch (e) { toast(e.message || '保存失败', 'err'); }
    },
    // 入库建单里就地新建供应商：建完立刻选中它，不用退出当前单
    newsup: async () => {
      const name = (prompt('新供应商名称（来货的厂）', '') || '').trim();
      if (!name) return;
      try {
        const r = await api('/api/wms/suppliers', { method: 'POST', body: { name: name } });
        U.drop('sup');
        const list = (await api('/api/wms/suppliers')).data || [];
        const sel = document.getElementById('v3_sup');
        if (sel) sel.innerHTML = U.supOpts ? U.supOpts(list, r.data.id) : sel.innerHTML;
        toast('档案已创建并选中：' + name);
      } catch (e) { toast(e.message || '新建失败', 'err'); }
    },
    lotopen: (el) => lotDetail(el.dataset.id),
    opening: () => openOpening(),
    openingsave: () => doOpening(),

    custnew: () => openCust(null),
    custopen: (el) => custDetail(el.dataset.id),
    custedit: async (el) => {
      const list = await U.customers();
      const c = (list || []).find(x => String(x.id) === String(el.dataset.id));
      openCust(c || null);
    },
    custsave: async (el) => {
      const g = id => { const x = document.getElementById(id); return x ? x.value.trim() : ''; };
      const name = g('c_name');
      if (!name) return toast('客户名称必填', 'err');
      const body = { name: name, contact_name: g('c_contact'), phone: g('c_phone'),
                     email: g('c_email'), address: g('c_addr'), status: g('c_status') || 'active' };
      const id = el.dataset.id;
      try {
        if (id) await api('/api/customers/' + id, { method: 'PUT', body: body });
        else await api('/api/customers', { method: 'POST', body: body });
        U.drop('cust');
        closeDrawer();
        toast(id ? '客户资料已更新' : '已新建客户：' + name);
        if (S.cur === 'cust') openPage('cust', true);
      } catch (e) { toast(e.message || '保存失败', 'err'); }
    },

    loadspu: async () => {
      const code = gv('v3_spu');
      if (!code) return toast('请填写款号', 'err');
      let spu = await U.spuOf(code);
      if (!spu) {
        // 手输的款号系统里还没有：按名称搜一次，还没有就引导就地新建
        const its = await U.items();
        const kw = code.toLowerCase();
        const hit = (its || []).find(i => [i.spu, i.sku, i.name].join(' ').toLowerCase().includes(kw));
        if (hit && hit.spu) { spu = await U.spuOf(hit.spu); }
        if (!spu) {
          const box = document.getElementById('v3_newspu');
          const nm = document.getElementById('ns_name');
          if (box) { box.classList.remove('hidden'); if (nm && !nm.value) nm.value = code; }
          return toast('系统里没有「' + code + '」，已打开新建款号，填好点保存即可', 'err');
        }
      }
      V3.b.spu = spu;
      U.paintMatrix(V3.b.mode);
      const h = document.getElementById('v3_hits'); if (h) h.innerHTML = '';
    },

    toggleNewSpu: () => {
      const box = document.getElementById('v3_newspu');
      if (!box) return;
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        const c = document.getElementById('ns_code');
        if (c && !c.value) c.value = gv('v3_spu');
      }
    },

    /* 内联新建款号：款号可自填，颜色尺码自由填，保存后直接载入矩阵 */
    savespu: async () => {
      const code = gv('ns_code');
      const name = gv('ns_name');
      if (!name) return toast('款名必填', 'err');
      const colors = gv('ns_colors').split(/[,，]/).map(x => x.trim()).filter(Boolean);
      const sizes = gv('ns_sizes').split(/[,，]/).map(x => x.trim()).filter(Boolean);
      const custEl = document.getElementById('v3_cust');
      try {
        const r = await api('/api/spus', { method: 'POST', body: {
          name: name, code: code || undefined,
          customer_id: custEl && custEl.value ? Number(custEl.value) : null } });
        const sp = r.data || {};
        const pairs = [];
        (colors.length ? colors : ['-']).forEach(c => {
          (sizes.length ? sizes : ['-']).forEach(sz => pairs.push({ color: c, size: sz }));
        });
        await api('/api/spus/' + sp.id + '/variants', { method: 'POST', body: { pairs: pairs } });
        U.drop('items'); U.drop('spu:' + String(sp.code || '').toUpperCase());
        const spu = await U.spuOf(sp.code);
        V3.b.spu = spu;
        const inp = document.getElementById('v3_spu'); if (inp) inp.value = sp.code;
        const box = document.getElementById('v3_newspu'); if (box) box.classList.add('hidden');
        U.paintMatrix(V3.b.mode);
        toast('已新建款号 ' + sp.code + '，在矩阵里填数量即可');
      } catch (e) { toast(e.message || '新建失败', 'err'); }
    },

    pickhit: async (el) => {
      const code = el.dataset.code;
      const inp = document.getElementById('v3_spu');
      if (inp) inp.value = code;
      const h = document.getElementById('v3_hits'); if (h) h.innerHTML = '';
      A.loadspu();
    },

    /* 客户不在列表里：就地新建，建完自动选中 */
    newcust: async () => {
      const name = (prompt('新建客户：请输入客户名称（必填）', '') || '').trim();
      if (!name) return;
      const extra = (prompt('联系人／电话（可留空，用逗号分隔）', '') || '').trim();
      const parts = extra.split(/[,，]/).map(x => x.trim());
      try {
        const r = await api('/api/customers', { method: 'POST',
          body: { name: name, contact_name: parts[0] || '', phone: parts[1] || '' } });
        U.drop('cust');
        const list = await U.customers();
        const selEl = document.getElementById('v3_cust');
        const newId = r.data && r.data.id;
        if (selEl) {
          selEl.innerHTML = U.custOpts(list, newId);
          selEl.value = String(newId);
        }
        toast('已新建客户：' + name);
      } catch (e) { toast(e.message || '新建失败', 'err'); }
    },

    /* 新来一款货：就地建款号 + 颜色 + 尺码（自动生成 SKU 并可入库） */
    newspu: async () => {
      const name = (prompt('新建款号：款名，例如「加绒连帽卫衣」', '') || '').trim();
      if (!name) return;
      const colors = (prompt('颜色，多个用逗号分隔，例如：黑 Black,灰 Grey', '黑 Black') || '').trim();
      const sizes = (prompt('尺码，多个用逗号分隔', 'S,M,L,XL') || '').trim();
      try {
        const sp = await api('/api/spus', { method: 'POST', body: { name: name } });
        const spuId = sp.data.id, code = sp.data.code;
        if (colors || sizes) {
          await api('/api/spus/' + spuId + '/variants', { method: 'POST', body: {
            colors: colors ? colors.split(/[,，]/).map(x => x.trim()).filter(Boolean) : [],
            sizes: sizes ? sizes.split(/[,，]/).map(x => x.trim()).filter(Boolean) : [] } });
        }
        U.drop('spu:' + String(code).toUpperCase());
        U.drop('items');
        const inp = document.getElementById('v3_spu');
        if (inp) inp.value = code;
        const spu = await U.spuOf(code);
        V3.b.spu = spu;
        U.paintMatrix(V3.b.mode);
        toast('已新建款号 ' + code + '，填数量即可入库');
      } catch (e) { toast(e.message || '新建失败', 'err'); }
    },

    /* 老款号增加一个颜色（比如客户这季多一个颜色） */
    addcolor: async () => {
      const st = V3.b;
      if (!st || !st.spu) return toast('请先载入款式', 'err');
      const color = (prompt('新增颜色名称，例如：藏青 Navy', '') || '').trim();
      if (!color) return;
      const sizes = [...new Set((st.spu.variants || []).map(v => v.size).filter(Boolean))];
      try {
        await api('/api/spus/' + st.spu.id + '/variants', { method: 'POST',
          body: { colors: [color], sizes: sizes.length ? sizes : ['S', 'M', 'L', 'XL'] } });
        U.drop('spu:' + String(st.spu.code || '').toUpperCase());
        st.spu = await U.spuOf(st.spu.code);
        U.paintMatrix(st.mode);
        toast('已新增颜色：' + color);
      } catch (e) { toast(e.message || '新增失败', 'err'); }
    },
    mxclear: () => { $$v('#v3mx .mx-in').forEach(i => { i.value = ''; }); $$v('#v3mx td[data-rowtot]').forEach(t => { t.textContent = 0; }); },
    mxadd: () => {
      const st = V3.b;
      if (!st.spu) return toast('请先载入款式', 'err');
      const vars = st.spu.variants || [];
      const add = [];
      $$v('#v3mx .mx-in').forEach(inp => {
        const q = Number(inp.value) || 0;
        if (q <= 0) return;
        const v = vars.find(x => x.sku === inp.dataset.sku);
        if (!v) return;
        add.push({ sku: v.sku, name: st.spu.name, color: v.color, size: v.size, qty: q, on_hand: v.total_qty || 0 });
      });
      if (!add.length) return toast('请在矩阵中填写数量', 'err');
      U.addRows(add);
      A.mxclear();
      toast('已加入 ' + add.length + ' 行明细');
    },
    del: (el) => { V3.b.rows.splice(Number(el.dataset.i), 1); U.paintLines(); },

    submit: () => {
      const st = V3.b;
      const items = U.mxPicks();
      if (!items.length) return toast('请先在矩阵里填数量', 'err');
      const custEl = $v('#v3_cust');
      if (custEl && !custEl.value) return toast('请选择客户', 'err');
      let body;
      if (st.mode === 'in') {
        body = {
          customer_id: Number(gv('v3_cust')) || null, arrived_date: gv('v3_arrived') || U.today(),
          supplier_id: Number(gv('v3_sup')) || null, lot_no: (gv('v3_lotno') || '').trim(),
          invoice_no: (gv('v3_inv') || '').trim(),
          location: gv('v3_loc'), container_no: gv('v3_ctr'), bl_no: gv('v3_bl'),
          trade_mode: gv('v3_tm'), charge_usd: gv('v3_charge'), charge_note: gv('v3_chargenote'),
          remark: gv('v3_rm'),
          rc_cartons: gv('v3_rc_ctn'), rc_gw_lbs: gv('v3_rc_gw'),
          rc_l: gv('v3_rc_l'), rc_w: gv('v3_rc_w'), rc_h: gv('v3_rc_h'),
          rc_cbm: gv('v3_rc_cbm'),
          items: items.map(r => ({ sku: r.sku, qty: Number(r.qty), expected_qty: Number(r.qty),
            diff_type: r.diff_type || 'none', remark: r.remark || '', line_status: 'ok',
            location: r.location || gv('v3_loc') || '' })),
        };
      } else {
        body = {
          customer_id: Number(gv('v3_cust')) || null, customer_ref: gv('v3_ref'),
          due_date: gv('v3_due'), dest_country: gv('v3_dest'), remark: gv('v3_rm'),
          priority: gv('v3_prio') || 'normal',
          items: items.map(r => ({ sku: r.sku, raw_text: r.sku, qty: Number(r.qty),
            remark: r.remark || '', line_status: 'ok', location: r.location || '' })),
        };
      }
      const trade = {
        sf_po: gv('v3_sfpo'), invoice_no: gv('v3_inv'), vessel: gv('v3_vessel'),
        voyage: gv('v3_voyage'), etd: gv('v3_etd'), awb: gv('v3_awb'), pro_no: gv('v3_pro'),
        via: gv('v3_via'), container_no: gv('v3_ctr'), price_term: 'DDP', payment_term: 'T/T',
      };
      const mix = U.palletMix(items, gv('v3_palh') || 80, gv('v3_palg') || 'style');
      const pal = Number(gv('v3_pal') || 0) || mix.pallets;
      trade.pallet_height = Number(gv('v3_palh') || 80);
      trade.pallet_group = gv('v3_palg') || 'style';
      trade.pallet_count = pal;
      V3.pending = { mode: st.mode, body: body, hdr: U.snapHdr(), spu: st.spu, mx: readMx(),
                     trade: trade };
      const total = items.reduce((a, r) => a + Number(r.qty || 0), 0);
      const custName = (custEl && custEl.selectedOptions[0]) ? custEl.selectedOptions[0].textContent : '-';
      const rcDim = (body.rc_l && body.rc_w && body.rc_h)
        ? body.rc_l + ' × ' + body.rc_w + ' × ' + body.rc_h + ' in' : '-';
      const sumRow = st.mode === 'in'
        ? ['实收箱数 / 毛重', (body.rc_cartons || '-') + ' 箱 · ' + (body.rc_gw_lbs ? body.rc_gw_lbs + ' lbs' : '-'),
           '每箱尺寸 / 体积', rcDim + ' · ' + (body.rc_cbm ? body.rc_cbm + ' CBM' : '-'),
           '板数', pal + ' 板（' + (gv('v3_pal') ? '手填' : '系统建议 ' + mix.pallets) + '，' + trade.pallet_height + '″）',
           '系统估算（仅供参考）', mix.cartons + ' 箱 · ' + (Math.round(mix.gw * 10) / 10) + ' kg · ' + (Math.round(mix.m3 * 1000) / 1000) + ' m³']
        : ['箱数 / 毛重 / 体积', mix.cartons + ' 箱 · ' + (Math.round(mix.gw * 10) / 10) + ' kg · ' + (Math.round(mix.m3 * 1000) / 1000) + ' m³',
           '板数', pal + ' 板（' + (gv('v3_pal') ? '手填' : '系统建议 ' + mix.pallets) + '，' + trade.pallet_height + '″）'];
      const head2 = (st.mode === 'in'
        ? [['客户', custName],
           ['供应商', (D.getElementById('v3_sup') || {}).selectedOptions ? D.getElementById('v3_sup').selectedOptions[0].textContent : '-'],
           ['来货批次', body.lot_no || body.invoice_no || '（自动用单号）'],
           ['到货日', body.arrived_date], ['柜号', body.container_no || '-'],
           ['B/L', body.bl_no || '-'], ['贸易方式', (U.TRADE_CN && U.TRADE_CN[body.trade_mode]) || body.trade_mode || '-'],
           ['仓储费 USD', body.charge_usd || '0'],
           ['发票号', trade.invoice_no || '-'], ['船名 / 航次', (trade.vessel || '-') + ' / ' + (trade.voyage || '-')],
           ['ETD', trade.etd || '-']]
        : [['客户', custName], ['SF PO#', trade.sf_po || '-'], ['客户参考号', body.customer_ref || '-'],
           ['要求交期', body.due_date || '-'], ['目的地', body.dest_country || '-'],
           ['优先级', ({normal: '普通', urgent: '加急', critical: '特急'})[body.priority] || '普通'],
           ['发票号', trade.invoice_no || '-'], ['柜号', trade.container_no || '-'],
           ['AWB', trade.awb || '-'], ['PRO #', trade.pro_no || '-'],
           ['船名 / 航次', (trade.vessel || '-') + ' / ' + (trade.voyage || '-')], ['ETD', trade.etd || '-']])
        .concat([sumRow]);
      const h = `<div class="kv-row">${head2.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(String(v))}</b>`).join('')}</div>
        <div class="sec-t">本单明细（${items.length} 行 · 共 ${num(total)} 件）</div>
        <table class="mini-tb"><thead><tr><th>SKU</th><th>品名</th><th>颜色 / 尺码</th>
          <th class="r">数量</th><th>库位</th></tr></thead><tbody>
        ${items.map(r => `<tr><td class="mono">${esc(r.sku || '')}</td><td>${esc(r.name || '')}</td>
          <td>${esc([r.color, r.size].filter(Boolean).join(' / '))}</td>
          <td class="r">${num(r.qty)}</td><td>${esc(r.location || '-')}</td></tr>`).join('')}
        </tbody></table>
        <div class="mx-hint">${st.mode === 'in'
          ? '确认后本批货计入上述库位。'
          : '确认后按上述库位扣减库存并生成出库单。'}</div>`;
      openDrawer(st.mode === 'in' ? '本单明细 · 确认入库' : '本单明细 · 确认出库', h, `
        <button class="btn-ghost" data-v3="backedit">取消</button>
        <button class="btn-green" data-v3="submitnow">${st.mode === 'in' ? '确认入库' : '确认出库'}</button>`);
    },
    backedit: async () => {
      const p = V3.pending;
      if (!p) return closeDrawer();
      await U.openBuilder(p.mode, p.hdr);
      V3.b.spu = p.spu;
      U.paintMatrix(p.mode);
      const sp = document.getElementById('v3_spu');
      if (sp && p.spu) sp.value = p.spu.code || sp.value;
      if (p.mx) restoreMx(p.mx);
    },
    submitnow: async () => {
      const p = V3.pending;
      if (!p) return;
      try {
        const r = await api(p.mode === 'in' ? '/api/wms/asns' : '/api/wms/orders', { method: 'POST', body: p.body });
        const nid = (r && r.data && r.data.id) || 0;
        if (nid && p.trade) {
          const base = p.mode === 'in' ? '/api/wms/asns/' : '/api/wms/orders/';
          try { await api(base + nid + '/fields', { method: 'POST', body: p.trade }); } catch (e) {}
        }
        V3.pending = null;
        toast(r.msg || (p.mode === 'in' ? '入库单已建' : '出库单已建'));
        closeDrawer();
        U.drop();
        openPage(p.mode === 'in' ? 'asn' : 'order');
      } catch (e) { toast(e.message || '提交失败', 'err'); }
    },
    setprio: async (el) => {
      try {
        await api('/api/wms/orders/' + el.dataset.id + '/priority',
          { method: 'POST', body: { priority: el.dataset.p } });
        toast('优先级已更新');
        U.drop(); closeDrawer(); await U.orderDetail(el.dataset.id);
      } catch (e) { toast(e.message || '更新失败', 'err'); }
    },
    asndetail: (el) => U.asnDetail(el.dataset.id),
    orderdetail: (el) => U.orderDetail(el.dataset.id),
    shipdetail: (el) => shipDetail(el.dataset.id),

    release: async (el) => {
      try {
        const loc = prompt('请选择入账库位（留空使用默认库位）', '');
        await api('/api/wms/asns/' + el.dataset.id + '/item/' + el.dataset.iid + '/release',
          { method: 'POST', body: { location: loc || '' } });
        toast('已放行并完成入账');
        U.drop(); closeDrawer(); openPage(S.cur);
      } catch (e) { toast(e.message, 'err'); }
    },
    reject: async (el) => {
      try {
        const why = prompt('请填写拒收原因', '外箱破损/客户拒收');
        await api('/api/wms/asns/' + el.dataset.id + '/item/' + el.dataset.iid + '/reject',
          { method: 'POST', body: { reason: why || '' } });
        toast('已标记拒收，未入账');
        U.drop(); closeDrawer(); openPage(S.cur);
      } catch (e) { toast(e.message, 'err'); }
    },
    voidasn: async (el) => {
      if (!confirm('撤销后将冲回该批次已入账库存，是否继续？')) return;
      try {
        const why = prompt('请填写撤销原因', '录入有误');
        const r = await api('/api/wms/asns/' + el.dataset.id + '/void', { method: 'POST', body: { reason: why || '' } });
        toast(r.msg || '入库单已撤销');
        U.drop(); closeDrawer(); openPage(S.cur);
      } catch (e) { toast(e.message, 'err'); }
    },
    voidorder: async (el) => {
      if (!confirm('确认作废该出库单？')) return;
      try {
        const why = prompt('请填写作废原因', '客户取消');
        const r = await api('/api/wms/orders/' + el.dataset.id + '/void', { method: 'POST', body: { reason: why || '' } });
        toast(r.msg || '出库单已作废');
        U.drop(); closeDrawer(); openPage(S.cur);
      } catch (e) { toast(e.message, 'err'); }
    },

    shipfrom: async (el) => { closeDrawer(); await U.openShipDrawer(el.dataset.id); },
    addorder: async () => {
      const oid = gv('s_order');
      if (!oid) return toast('暂无可选订单', 'err');
      await U.addOrderLines(oid);
    },
    delpick: (el) => { V3.sh.picks.splice(Number(el.dataset.i), 1); U.paintShipLines(); },
    submitship: async () => {
      const ps = (V3.sh.picks || []).filter(p => Number(p.qty) > 0);
      if (!ps.length) return toast('请选择需要发运的明细', 'err');
      const byOrder = {};
      ps.forEach(p => {
        byOrder[p.order_id] = byOrder[p.order_id] || { order_id: p.order_id, items: [] };
        byOrder[p.order_id].items.push({ item_id: p.item_id, sku: p.sku, product_id: p.product_id,
                                          qty: Number(p.qty), lot_id: Number(p.lot_id) || 0 });
      });
      try {
        const r = await api('/api/wms/shipments', { method: 'POST', body: {
          ship_date: gv('s_date'), mode: gv('s_mode'), carrier: gv('s_carrier'), doc_no: gv('s_doc'),
          container_no: gv('s_ctr'), seal_no: gv('s_seal'), vessel_voyage: gv('s_vessel'),
          flight_no: gv('s_flight'), plate_no: gv('s_plate'), dest: gv('s_dest'), remark: gv('s_rm'),
          orders: Object.values(byOrder),
        } });
        const sid = (r.data && r.data.id) || r.id;
        if (sid) await api('/api/wms/shipments/' + sid + '/confirm', { method: 'POST', body: {} });
        toast('已发运：' + ((r.data && r.data.no) || ''));
        closeDrawer(); U.drop(); openPage('order');
      } catch (e) { toast(e.message, 'err'); }
    },
    vasdetail: (el) => (typeof vasDrawer === 'function' ? vasDrawer(el.dataset.id) : openPage('vas')),
    shipconfirm: async (el) => {
      if (!confirm('确认发运后将扣减库存，且不可撤销，是否继续？')) return;
      try {
        const r = await api('/api/wms/shipments/' + el.dataset.id + '/confirm', { method: 'POST', body: {} });
        toast(r.msg || '发运单已确认');
        const vo = (r.data || {}).vas_open;
        if (vo) setTimeout(() => toast('注意：这批货还有 ' + vo + ' 项增值服务没做完', 'err'), 400);
        U.drop(); closeDrawer(); openPage(S.cur);
      } catch (e) { toast(e.message, 'err'); }
    },
    shipcancel: async (el) => {
      if (!confirm('确认取消该发运草稿？')) return;
      try {
        await api('/api/wms/shipments/' + el.dataset.id + '/cancel', { method: 'POST', body: {} });
        toast('已取消'); U.drop(); openPage(S.cur);
      } catch (e) { toast(e.message, 'err'); }
    },

    printorder: (el) => window.open('/print/order?id=' + el.dataset.id, '_blank'),
    printship: (el) => window.open('/print/shipment?id=' + el.dataset.id, '_blank'),
    printput: (el) => window.open('/print/putaway?id=' + el.dataset.id, '_blank'),
    printasn: (el) => window.open('/print/asnlabel?id=' + el.dataset.id, '_blank'),

    paste: () => { if (V3.b) V3.b.hdr = U.snapHdr(); openImport(); },
    imback: () => { closeDrawer(); U.drawBuilder(); },
    imread: async () => { try { await previewImport(); } catch (e) { toast(e.message, 'err'); } },
    imremap: async () => {
      V3.im.mapping = {};
      $$v('#im_map select[data-map]').forEach(s => { V3.im.mapping[s.dataset.map] = Number(s.value); });
      try { await previewImport(V3.im.text); } catch (e) { toast(e.message, 'err'); }
    },
    imapply: async () => {
      const src = V3.im.rows || [];
      const rows = src.filter(r => (Number(r.qty) || 0) > 0
        && (r.sku || (r.keep_none !== false && r.match === 'none')));
      if (!rows.length) return toast('没有可加入的有效明细', 'err');
      if (D.getElementById('im_save') && D.getElementById('im_save').checked) {
        try {
          await api('/api/wms/import/profiles', { method: 'POST', body: {
            customer_id: Number(gv('im_cust')) || null, name: 'default', header_map: V3.im.mapping } });
        } catch (e) { /* 存模板失败不影响导入 */ }
      }
      U.addRows(rows.map(r => r.sku
        ? { sku: r.sku, name: r.name, color: r.color, size: r.size, qty: Number(r.qty) || 0, on_hand: r.on_hand || 0 }
        : { sku: '', name: '⚠ 系统中暂无该颜色/尺码', color: r.color, size: r.size, qty: Number(r.qty) || 0,
            raw_text: r.raw_text || '', remark: '客户要求的颜色/尺码尚未建档，建档后安排发运',
            short_reason: '客户要求的颜色/尺码尚未建档',
            line_status: 'unmatched' }));
      U.drawBuilder();          // 回到建单抽屉，之前填的表头和明细都还在
      toast('已加入 ' + rows.length + ' 行明细');
    },
  };
  /* 矩阵数量的存取：让「取消」回到表单时填过的数量都在 */
  function readMx() {
    const o = {};
    D.querySelectorAll('#v3mx .mx-in').forEach(i => { if (Number(i.value) > 0) o[i.dataset.sku] = i.value; });
    return o;
  }
  function restoreMx(mx) {
    D.querySelectorAll('#v3mx .mx-in').forEach(i => {
      if (mx && mx[i.dataset.sku]) {
        i.value = mx[i.dataset.sku];
        i.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  }

  Object.assign(ACT, A);

  /* data-v3 统一分发（wms.js 只认 data-act，V3 的按钮统一走这里） */
  D.addEventListener('click', e => {
    const el = e.target.closest('[data-v3]');
    if (!el) return;
    const fn = ACT[el.dataset.v3];
    if (!fn) return;
    e.preventDefault(); e.stopPropagation();
    fn(el);
  });
  D.addEventListener('change', e => {
    const el = e.target.closest('[data-v3]');
    if (!el || el.tagName === 'BUTTON') return;
    const fn = ACT[el.dataset.v3];
    if (fn) fn(el);
  });

  /* ---------------- 菜单：办公室版精简 ---------------- */
  MENU.length = 0;
  MENU.push(
    { key: 'master', label: '主数据', ge: 'Master Data', icon: '🗂', items: [{ k: 'item', t: '商品', te: 'Items' }, { k: 'cust', t: '客户', te: 'Customers' }, { k: 'sup', t: '供应商', te: 'Suppliers' }, { k: 'location', t: '库位', te: 'Locations' }] },
    { key: 'inbound', label: '入库', ge: 'Inbound', icon: '📥', items: [{ k: 'asn', t: '入库单', te: 'Inbound Orders' }, { k: 'lot', t: '来货批次', te: 'Lots' }] },
    { key: 'outbound', label: '出库', ge: 'Outbound', icon: '📤', items: [{ k: 'order', t: '出库单', te: 'Outbound Orders' }] },
    { key: 'inventory', label: '库存', ge: 'Inventory', icon: '📦', items: [{ k: 'invq', t: '库存查询', te: 'Inventory Query' }, { k: 'invlot', t: '批次库存', te: 'Stock by Lot' }, { k: 'invlog', t: '库存流水', te: 'Inventory Log' }, { k: 'stocktake', t: '盘点', te: 'Stocktake' }, { k: 'qc', t: '货品检验', te: 'QC Check' }, { k: 'defect', t: '不良品', te: 'Defect Stock' }] },
    { key: 'vas', label: '增值服务', ge: 'Value-Added', icon: '🔧', items: [{ k: 'vas', t: '换吊牌 / 换包装', te: 'Re-tag / Re-pack' }] },
    { key: 'money', label: '结算', ge: 'Settlement', icon: '💰', items: [{ k: 'settle', t: '仓储费结算', te: 'Storage Settlement' }, { k: 'export', t: '导出记录', te: 'Export History' }] },
    { key: 'help', label: '帮助', ge: 'Help', icon: '📖', items: [{ k: 'guide', t: '操作手册', te: 'Operations Manual' }] },
    { key: 'system', label: '系统', ge: 'System', icon: '⚙', items: [{ k: 'users', t: '用户', te: 'Users' }, { k: 'audit', t: '操作日志', te: 'Audit Log' }, { k: 'lookup', t: '扫码查询', te: 'Scan Lookup' }] },
  );
  TITLES.cust = '客户'; TITLES.cust_en = 'Customers';
  TITLES.sup = '供应商'; TITLES.sup_en = 'Suppliers';
  TITLES.guide = '操作手册'; TITLES.guide_en = 'Operations Manual';
  RO_PAGES.add('guide');
  TITLES.lot = '来货批次'; TITLES.lot_en = 'Lots';
  TITLES.invlot = '批次库存'; TITLES.invlot_en = 'Stock by Lot';
  TITLES.item = '商品'; TITLES.item_en = 'Items';
  RO_PAGES.add('cust');
  RO_PAGES.add('sup'); RO_PAGES.add('lot'); RO_PAGES.add('invlot');
  TITLES.ship = '发运单';
  TITLES.asn = '入库单';
  TITLES.order = '出库单';
  TITLES.settle = '仓储费结算';
  // 英文页签标题（paintTabs 直接使用）
  TITLES.ship_en = 'Shipments'; TITLES.asn_en = 'Inbound Orders';
  TITLES.order_en = 'Outbound Orders'; TITLES.settle_en = 'Storage Settlement';
  RO_PAGES.add('ship');

  window.V3SHIP = { shipDetail, pageShipList, pageSettle, openImport, shipLog };
})();
