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
  /* 重量：库里存的是公斤（来自客户装箱单），界面一律显示磅；输入磅、保存时换回公斤 */
  const KG2LB = 2.2046226218;
  const toLb = v => { const x = Number(v); return x ? Math.round(x * KG2LB * 100) / 100 : 0; };
  const toKg = v => { const x = Number(v); return x ? Math.round(x / KG2LB * 1000) / 1000 : 0; };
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
  const VAS_CN = { retag: '换吊牌 Re-tag', repack: '换包装 Re-pack', relabel: '重贴箱唛 Relabel',
                   inspect: '开箱查验 Open-box', defect: '不良品处理 Defect',
                   remove_hangtag: '拆吊牌 Remove hangtag', change_hanger: '换衣架 Change hanger',
                   remove_hanger: '拆衣架 Remove hanger', other: '其他 Other' };
  const vasName = v => (v && v.service_label) || VAS_CN[v.service_type] || v.service_type || '-';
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
  // CLIENT = 最终收货品牌；CUSTOMER = 中转代理（集团）
  async function clients(customerId) {
    const k = 'cl:' + (customerId || 'all');
    return v3get(k, async () => (await api('/api/clients' + (customerId ? '?customer_id=' + customerId : ''))).data || []);
  }
  const clientOpts = (list, selId) => ['<option value="">— 不指定 —</option>'].concat((list || []).map(c =>
    `<option value="${c.id}" ${String(c.id) === String(selId) ? 'selected' : ''}>${esc(c.name)}${c.code ? ' · ' + esc(c.code) : ''}</option>`)).join('');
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
    draft: ['草稿', 'grey'], created: ['待发运', 'amber'], packed: ['已备货待提', 'violet'],
    partial: ['部分发运', 'blue'],
    shipped: ['已发运', 'green'], confirmed: ['已确认', 'green'], cancelled: ['已取消', 'grey'],
    open: ['待入库', 'amber'], closed: ['已完成', 'green'], voided: ['已作废', 'red']
  };
  const v3Status = s => { const x = STATUS_CN[s] || [s, 'grey']; return `<span class="pill ${x[1]}">${x[0]}</span>`; };
  const PRIO_CN = { normal: ['普通', 'grey'], urgent: ['加急', 'amber'], critical: ['特急', 'red'] };
  /* 运营主体（我们自己）不是客户：历史数据里万一把它挂成客户，界面一律不显示 */
  const OPERATOR = 'FAMOUS TARGET';
  function custLabel(v) {
    const t = String(v == null ? '' : v).trim();
    return t.toUpperCase() === OPERATOR ? '' : t;
  }
  const v3Prio = v => { const x = PRIO_CN[v || 'normal'] || [v, 'grey']; return `<span class="pill ${x[1]}">${x[0]}</span>`; };
  const dueCell = (due, status) => {
    if (!due) return '-';
    const late = (status === 'created' || status === 'partial') && due < today();
    return `<span class="${late ? 'due-late' : ''}">${esc(due)}${late ? ' ⚠' : ''}</span>`;
  };

  /* ================================================================
     矩阵录入：款号 → 颜色 × 尺码 → 填数
     ================================================================ */
  /* 一个款一块矩阵：本单加了几个款就往下排几块，全部同时可见、都能直接填，
     不需要点上面的款式条切换。块内一行 = 一个颜色，行合计随填随算。 */
  function spuStore(st) {
    st.spus = st.spus || {};
    return st.spus;
  }
  function spuList(st) {
    const m = spuStore(st);
    let codes = (st.loaded || []).slice();
    if (!codes.length && st.spu && st.spu.code) codes = [st.spu.code];
    const out = [];
    codes.forEach(c => { const k = String(c).toUpperCase(); if (!out.some(x => String(x.code).toUpperCase() === k)) {
      if (m[k]) out.push(m[k]); else if (st.spu && String(st.spu.code).toUpperCase() === k) out.push(st.spu); } });
    return out;
  }
  function blockHtml(spu, mode, multi) {
    const vars = spu.variants || [];
    const colors = [];
    vars.forEach(v => {
      const c = v.color || '-';
      // 出库时把「只有一个尺码 - 、而且没库存」的占位色藏掉（历史导入留下的空壳 SKU）
      if (mode === 'out' && !(v.size)) {
        const onlyOne = vars.filter(x => (x.color || '-') === c).length === 1;
        if (onlyOne && !Number(v.total_qty || 0)) return;
      }
      if (!colors.includes(c)) colors.push(c);
    });
    colors.sort((a, b) => String(a).localeCompare(String(b)));
    const sizes = Array.from(new Set(vars.map(v => v.size || '-'))).sort((a, b) => sizeRank(a) - sizeRank(b) || String(a).localeCompare(String(b)));
    const find = (c, sz) => vars.find(v => (v.color || '-') === c && (v.size || '-') === sz);
    let h = '<div class="mx-block" data-block="' + esc(String(spu.code || '').toUpperCase()) + '">';
    h += '<div class="mx-title">' + esc(spu.code) + ' · ' + esc(spu.name)
      + '<button class="mx-ren-txt" data-v3="rnspu" data-id="' + spu.id + '" data-name="' + esc(spu.name) + '">✎ 改款名</button>'
      + '<span class="mx-sub">' + colors.length + ' 色 × ' + sizes.length + ' 码 · 在库合计 ' + num(spu.total_qty || 0) + '</span>'
      + (multi ? '<button class="mx-ren-txt mx-del" data-v3="rmstyle" data-code="' + esc(spu.code) + '">✕ 移除此款</button>' : '')
      + '</div>';
    h += '<div class="mx-scroll"><table class="mx"><thead><tr><th class="mx-corner">颜色 \\ 尺码</th>';
    sizes.forEach(sz => { h += '<th>' + esc(sz) + '</th>'; });
    h += '<th class="mx-tot">行合计</th></tr></thead><tbody>';
    colors.forEach(c => {
      h += '<tr><th class="mx-color">' + esc(c) + '<span class="mx-ren" data-v3="rncolor" data-id="' + spu.id + '" data-from="' + esc(c) + '" title="改颜色名">✎</span></th>';
      sizes.forEach(sz => {
        const v = find(c, sz);
        if (!v) { h += '<td class="mx-na">·</td>'; return; }
        const oh = Number(v.total_qty || 0);
        const locTxt = (v.locs && v.locs.length)
          ? v.locs.map(l => l.location + (mode === 'out' ? ' (' + num(l.qty) + ')' : '')).join(' / ') : '';
        h += '<td class="mx-cell" data-color="' + esc(c) + '" data-size="' + esc(sz) + '" data-sku="' + esc(v.sku) + '" data-oh="' + oh + '" data-loc="' + esc(locTxt) + '">'
          + '<input type="number" min="0" step="1" class="mx-in" data-sku="' + esc(v.sku) + '" data-color="' + esc(c) + '" data-size="' + esc(sz) + '">'
          + '<div class="mx-oh" data-ohlab>' + (mode === 'out' ? '在库 ' + num(oh) + (locTxt ? ' · ' + esc(locTxt) : '') : esc(v.sku)) + '</div></td>';
      });
      const rowAv = sizes.reduce((a, sz) => { const v2 = find(c, sz); return a + (v2 ? Number(v2.total_qty || 0) : 0); }, 0);
      h += '<td class="mx-tot" data-rowtot="' + esc(c) + '" data-avail="' + rowAv + '">0<div class="mx-oh" data-rowsub>' + (mode === 'out' ? '可发 ' + num(rowAv) : '') + '</div></td></tr>';
    });
    h += '</tbody></table></div></div>';
    return h;
  }
  function bindBlock(block, mode) {
    const st = V3.b;
    const inputs = Array.prototype.slice.call(block.querySelectorAll('.mx-in'));
    inputs.forEach(inp => {
      const hit = (st.rows || []).find(x => x.sku === inp.dataset.sku);
      if (hit && Number(hit.qty) > 0) inp.value = hit.qty;
    });
    const rowTot = (c, t) => {
      const td = block.querySelector('td[data-rowtot="' + c.replace(/"/g, '\\"') + '"]');
      if (!td) return;
      const sub = td.querySelector('[data-rowsub]');
      const rowAvail = Number(td.dataset.avail || 0);
      const shortRow = mode === 'out' ? Math.max(0, t - rowAvail) : 0;
      if (td.childNodes[0]) td.childNodes[0].nodeValue = (t ? num(t) : '0');
      if (sub) sub.innerHTML = mode === 'out'
        ? '可发 ' + num(rowAvail) + (shortRow ? ' · <b style="color:#dc2626">缺 ' + num(shortRow) + '</b>' : '') : '';
    };
    // 先把已有的量画进行合计
    const byColor = {};
    inputs.forEach(x => { const q = Number(x.value) || 0; const c = x.dataset.color; byColor[c] = (byColor[c] || 0) + q; });
    Object.keys(byColor).forEach(c => rowTot(c, byColor[c]));
    inputs.forEach(inp => {
      inp.addEventListener('input', () => {
        const cell = inp.closest('.mx-cell');
        const c = cell.dataset.color;
        let t = 0;
        block.querySelectorAll('.mx-in[data-color="' + c.replace(/"/g, '\\"') + '"]').forEach(x => {
          const q = Number(x.value) || 0;
          t += q;
          const cl = x.closest('.mx-cell');
          const oh = Number(cl.dataset.oh || 0);
          const short = mode === 'out' && q > oh;
          x.style.borderColor = short ? '#dc2626' : '';
          x.style.background = short ? '#fff1f2' : '';
          const lab = cl.querySelector('[data-ohlab]');
          if (lab && mode === 'out') {
            lab.innerHTML = '在库 ' + num(oh) + (cl.dataset.loc ? ' · ' + esc(cl.dataset.loc) : '')
              + (short ? ' · <b style="color:#dc2626">缺 ' + num(q - oh) + '</b>' : '');
          }
        });
        rowTot(c, t);
        stashMatrix(V3.b);   // 边填边写回明细：换款式/换颜色不丢量
        mxSum();
      });
      inp.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const all = Array.prototype.slice.call(document.querySelectorAll('#v3mx .mx-in'));
        const i = all.indexOf(inp);
        if (i >= 0 && all[i + 1]) all[i + 1].focus();
      });
    });
  }
  function paintMatrix(mode) {
    const box = D.getElementById('v3mx');
    if (!box) return;
    const st = V3.b;
    if (!st) return;
    const list = spuList(st);
    if (!list.length) { box.innerHTML = '<div class="mx-hint">请先输入款号，再载入款式</div>'; paintAdded(); return; }
    let h = '';
    list.forEach(spu => { h += blockHtml(spu, mode, list.length > 1); });
    h += '<div class="mx-foot"><span>键盘也能用：Tab 换格、↑↓ 改数量</span>'
      + '<span id="mxsum" class="mx-sub iv" style="margin-left:auto"></span>'
      + '<button class="btn-dash mini" data-v3="mxclear">清空</button></div>';
    box.innerHTML = h;
    Array.prototype.slice.call(box.querySelectorAll('.mx-block')).forEach(b => bindBlock(b, mode));
    paintAdded();
    if (typeof mxSum === 'function') mxSum();
  }

  /* 矩阵里的数量就是这个单子的明细，不再单独「加入明细」。
     多款式：矩阵按当前款式填数，填完立刻写回 st.rows（按 SKU 合并），
     所以换款、换颜色、换尺码再填，都会累积在同一张入库/出库单里。 */
  function mxPicks() {
    const st = V3.b;
    if (!st) return [];
    const out = [];
    (st.rows || []).forEach(r => {
      const q = Number(r.qty) || 0;
      if (q <= 0) return;
      out.push(Object.assign({ diff_type: 'none', line_status: 'ok', remark: '' }, r, { qty: q }));
    });
    return out;
  }

  /* 只回写当前款式矩阵里的格子：其它款式的行原样保留 */
  function stashMatrix(st) {
    if (!st) return;
    // 多款同单：一块矩阵一个款，按 sku 去各自的款里找规格
    const meta = {};
    spuList(st).forEach(spu => {
      (spu.variants || []).forEach(v => { meta[v.sku] = { v: v, name: spu.name }; });
    });
    const locEl = D.getElementById('v3_loc');
    const defLoc = locEl ? locEl.value : '';
    $$v('#v3mx .mx-in').forEach(inp => {
      const q = Math.max(0, Number(inp.value) || 0);
      const hitMeta = meta[inp.dataset.sku];
      if (!hitMeta) return;
      const v = hitMeta.v;
      const loc = (st.mode === 'in' && defLoc) ? defLoc : ((v.locs && v.locs.length) ? v.locs[0].location : defLoc);
      const hit = st.rows.find(x => x.sku === v.sku);
      if (q > 0) {
        if (hit) { hit.qty = q; if (loc) hit.location = hit.location || loc; }
        else st.rows.push({ sku: v.sku, name: hitMeta.name, color: v.color, size: v.size,
                            qty: q, on_hand: v.total_qty || 0, location: loc,
                            diff_type: 'none', line_status: 'ok', remark: '' });
      } else if (hit) {
        // 矩阵里清成 0 = 这一行不要了
        st.rows.splice(st.rows.indexOf(hit), 1);
      }
    });
    paintLines();
    paintAdded();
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

  /* 出库板数推算：48 × 40 英寸托盘，按箱规排布 + 装载高度 */
  function palletsFromBox(ctn, L, W, H, heightIn) {
    ctn = Number(ctn) || 0; L = Number(L) || 0; W = Number(W) || 0; H = Number(H) || 0;
    const hIn = Number(heightIn) || 80;
    if (!(ctn > 0 && L > 0 && W > 0 && H > 0)) return 0;
    const a = Math.floor(48 / L) * Math.floor(40 / W);
    const b = Math.floor(48 / W) * Math.floor(40 / L);
    const perLayer = Math.max(a, b);
    const layers = Math.floor(hIn / H);
    const per = perLayer * layers;
    return per > 0 ? Math.ceil(ctn / per) : 0;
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
    const st = palletMix(ps, hEl.value, (gEl || {}).value || 'style');
    palHint(st);
    syncPkPack(st, ps);
    // 入库：实收箱数是现场数的，只在下面给一行混装参考（24 件/箱）
    const rcRef = D.getElementById('v3_rc_ctn_ref');
    if (rcRef) {
      const tot = ps.reduce((a, x) => a + x.qty, 0);
      rcRef.textContent = tot ? '参考：按 ' + num(tot) + ' 件 ÷ 每箱 24 件（各色码混装）≈ ' + Math.ceil(tot / 24) + ' 箱；实收箱数以现场清点为准' : '';
    }
    const c = D.getElementById('v3_calcout');
    if (c) {
      const txt = st.cartons
        ? (st.cartons + ' 箱 · 毛重 ' + num(toLb(st.gw)) + ' lbs · ' + (Math.round(st.m3 * 1000) / 1000) + ' m³')
        : (c.dataset.blank || '按商品主数据汇总');
      if (c.tagName === 'INPUT') c.value = txt; else c.textContent = txt;
    }
  }

  /* 出库：箱数与外箱数据跟着明细走 —— 按各款「单箱件数」把件数换成箱数，
     没填箱规的款单独提示，避免用别款的箱规硬凑。手改过的字段不再覆盖。 */
  /* 箱数按 Packing List 的口径算：
     每款 箱数 = 件数 ÷ PCS/CTN（不足一箱按一箱），总箱数 = 各款相加；
     毛重 = Σ 箱数 × 单箱毛重(kg)，界面显示磅；外箱尺寸取第一款有箱规的款。 */
  function syncPkPack(mix, ps) {
    const ctnEl = D.getElementById('v3_pk_ctn');
    if (!ctnEl) return;
    const hint = D.getElementById('v3_pk_ctn_hint');
    const brk = D.getElementById('v3_pk_break');
    // 箱规按整张单的所有款取：多款式时每款用自己的 PCS/CTN，不能只算当前载入的款
    const bld = (typeof V3 !== 'undefined' && V3.b) ? V3.b : null;
    let vars = (bld && bld.items) || [];
    if (!vars.length && bld && bld.spu) vars = bld.spu.variants || [];
    const bySku = {};
    vars.forEach(x => { bySku[x.sku] = x; });
    let ctn = 0, first = null, gwKg = 0;
    const lines = [], miss = [];
    // Packing List 口径：一箱装的是同一款同一色里各个码混装（4/8/8/4 = 24 件/箱），
    // 所以箱数按「款 + 色」把各码件数加起来再除以 PCS/CTN，不能一个码一个码各算一箱
    const groups = {};
    const order = [];
    (ps || []).forEach(p => {
      const qty = Number(p.qty) || 0;
      if (qty <= 0) return;
      const v = bySku[p.sku] || {};
      const sku = String(p.sku || '');
      // 混装：同一个款的各个颜色、各个尺码可以装进同一箱，所以按「款」合并件数再除，
      // 不再按颜色分开各算各的
      const code = v.spu || sku.replace(/-[^-]+$/, '');
      const key = code;
      if (!groups[key]) {
        groups[key] = { label: code, qty: 0, v: v, skus: [], colors: [] };
        order.push(key);
      }
      groups[key].qty += qty;
      groups[key].skus.push(p.sku);
      const col = v.color || p.color || '';
      if (col && !groups[key].colors.includes(col)) groups[key].colors.push(col);
    });
    // 每箱件数：全单一个口径，默认 24 件（各色码混装），现场可改
    const pcsEl = D.getElementById('v3_pk_pcs');
    const PCS = Math.max(1, Number(pcsEl && pcsEl.value) || 24);
    order.forEach(k => {
      const gp = groups[k];
      const v = gp.v || {};
      const c = Math.ceil(gp.qty / PCS);
      ctn += c;
      const unitGw = Number(v.ctn_gw || 0);
      if (unitGw) gwKg += c * unitGw;
      if (!first && v.ctn_l && v.ctn_w && v.ctn_h) first = v;
      lines.push({ label: gp.label + (gp.colors.length > 1 ? '（' + gp.colors.length + ' 色混装）' : ''), qty: gp.qty, pcs: PCS, c: c, skus: gp.skus.slice() });
    });
    // 箱数一律以自动算为准：只要件数或每箱件数变了就重写，
    // 只有用户正在这个输入框里打字时才不打断（手改的值保留到下一次数量变化）
    if (ctn && D.activeElement !== ctnEl) {
      ctnEl.value = ctn;
      ctnEl.dataset.auto = '1';
    }
    const big = D.getElementById('v3_pk_ctn_big');
    if (big) big.innerHTML = ctn ? '<span>合计</span> <b>' + ctn + '</b> <span>箱</span>' : '';
    if (hint) {
      hint.textContent = ctn
        ? '按「件数 ÷ 每箱件数」向上取整、各款相加（同款各色码混装）：共 ' + ctn + ' 箱，可手改'
        : '填入数量后按每箱件数自动算箱数，也可直接填实际箱数';
    }
    if (brk) {
      const rowsHtml = lines.map(t => '<div class="pk-line">' + esc(t.label) + '：'
        + num(t.qty) + ' 件 ÷ ' + num(t.pcs) + ' 件/箱 = ' + t.c + ' 箱</div>').join('');
      const missHtml = miss.map(m => '<div style="color:#b45309">' + esc(m.sku) + '：'
        + num(m.qty) + ' 件，款档案没有 PCS/CTN —— '
        + '<input id="pkpcs_' + m.id + '" type="number" min="1" step="1" placeholder="每箱件数" '
        + 'style="width:88px;padding:1px 4px"> '
        + '<button class="btn-dash mini" data-v3="savepcs" data-id="' + m.id + '" data-sku="' + esc(m.sku) + '">填入箱规</button></div>').join('');
      // 有的款没填单箱毛重时，毛重只能按有箱规的款算，明说一句免得对不上
      const gwMiss = order.filter(k => {
        const v = groups[k].v || {};
        return Number(v.pcs_per_ctn || 0) > 0 && !(Number(v.ctn_gw || 0) > 0);
      }).length;
      const gwNote = gwMiss ? '<div style="color:#b45309">有 ' + gwMiss + ' 个款没填单箱毛重，毛重只按有箱规的款合计</div>' : '';
      brk.innerHTML = rowsHtml + missHtml + gwNote;
    }
    // 外箱尺寸：款档案是厘米，界面统一按英寸
    const dim = (id, v) => {
      const el = D.getElementById(id);
      if (el && el.dataset.auto !== '0' && v > 0) el.value = (v / 2.54).toFixed(1);
    };
    if (first) { dim('v3_pk_l', first.ctn_l); dim('v3_pk_w', first.ctn_w); dim('v3_pk_h', first.ctn_h); }
    // 毛重：Σ(箱数 × 单箱毛重 kg) → 磅
    const gwEl = D.getElementById('v3_pk_gw');
    if (gwEl && gwEl.dataset.auto !== '0') {
      if (gwKg > 0) gwEl.value = Math.round(gwKg * 2.20462);
      else if (mix && mix.gw > 0) gwEl.value = Math.round(mix.gw * 2.20462);
    }
    if (typeof V3.recalcPk === 'function') V3.recalcPk();
  }

  /* ================= 按箱看货 / 按箱取货 =================
     一箱可能混装多个款色码，所以按「箱 × 明细」列；整箱勾上=整箱拿走，
     改数量=拆箱，剩余继续留在原箱（确认发运时按取走数量扣箱内余量）。 */
  const BOX = { rows: [], picks: {}, spu: '' };

  async function boxInit() {
    const q = D.getElementById('v3_box_q');
    BOX.picks = {};
    if (q) {
      q.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        boxLocate(q.value.trim());
      });
    }
    ['v3_box_lot', 'v3_box_loc', 'v3_box_cnt'].forEach(id => {
      const el = D.getElementById(id);
      if (el) el.addEventListener('change', boxRender);
    });
    await boxLoad();
  }

  async function boxLoad() {
    const box = D.getElementById('v3_boxes');
    if (!box) return;
    box.innerHTML = '<div class="mx-hint">正在读取箱级库存…</div>';
    try {
      const r = await api('/api/wms/v4/cartons?available_only=1');
      BOX.rows = (r.data || []).filter(c => {
        const its = c.items || [];
        return its.some(it => (it.qty - (it.reserved_qty || 0) - (it.picked_qty || 0)
          - (it.shipped_qty || 0)) > 0);
      });
    } catch (e) {
      BOX.rows = [];
    }
    // 批次 / 库位 / 柜号 三个下拉按实际数据填
    const fill = (id, vals) => {
      const el = D.getElementById(id);
      if (!el) return;
      const cur = el.value;
      el.innerHTML = '<option value="">' + (id === 'v3_box_lot' ? '全部批次'
        : id === 'v3_box_loc' ? '全部库位' : '全部柜号') + '</option>'
        + vals.map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
      if (vals.indexOf(cur) >= 0) el.value = cur;
    };
    const uniq = a => Array.from(new Set(a.filter(Boolean)));
    fill('v3_box_lot', uniq(BOX.rows.map(c => c.lot_no)));
    fill('v3_box_loc', uniq([].concat.apply([], BOX.rows.map(c => (c.items || []).map(i => i.location)))));
    fill('v3_box_cnt', uniq(BOX.rows.map(c => c.container_no)));
    boxRender();
  }

  function boxRowsFiltered() {
    const g = id => ((D.getElementById(id) || {}).value || '').trim();
    const lot = g('v3_box_lot'), loc = g('v3_box_loc'), cnt = g('v3_box_cnt');
    const spuCode = V3.b && V3.b.spu ? (V3.b.spu.code || '') : '';
    return BOX.rows.filter(c => {
      if (lot && (c.lot_no || '') !== lot) return false;
      if (cnt && (c.container_no || '') !== cnt) return false;
      if (loc && !(c.items || []).some(i => (i.location || '') === loc)) return false;
      return true;
    }).map(c => ({
      c: c,
      items: (c.items || []).filter(i => {
        if (loc && (i.location || '') !== loc) return false;
        const av = (i.qty || 0) - (i.reserved_qty || 0) - (i.picked_qty || 0) - (i.shipped_qty || 0);
        if (av <= 0) return false;
        if (spuCode && !(i.sku || '').toUpperCase().startsWith(spuCode.toUpperCase())) return false;
        return true;
      })
    })).filter(x => x.items.length);
  }

  function boxRender() {
    const box = D.getElementById('v3_boxes');
    if (!box) return;
    const groups = boxRowsFiltered();
    if (!groups.length) {
      box.innerHTML = '<div class="mx-hint">没有可发的箱级库存：这批货入库时没有按箱登记，或已全部出清。'
        + '<br>入库单里填了「实收箱数」但没记箱号时，请按库位出库（上方矩阵）。</div>';
      boxSum();
      return;
    }
    let h = `<table class="lines box-tb"><thead><tr><th style="width:26px"></th><th>箱号</th><th>柜号</th>
      <th>批次</th><th>库位</th><th>SKU</th><th>色 / 码</th><th class="num">箱内可用</th>
      <th class="num" style="width:96px">本次取</th></tr></thead><tbody>`;
    groups.forEach(g => {
      g.items.forEach((it, k) => {
        const av = (it.qty || 0) - (it.reserved_qty || 0) - (it.picked_qty || 0) - (it.shipped_qty || 0);
        const key = g.c.id + ':' + it.id;
        const pick = BOX.picks[key] || { qty: 0 };
        h += `<tr>
          <td>${k === 0 ? `<input type="checkbox" class="box-ck" data-key="${key}" ${pick.qty ? 'checked' : ''}>` : ''}</td>
          <td>${k === 0 ? `<b>${esc(g.c.supplier_box_no || g.c.barcode || ('#' + g.c.id))}</b>` : ''}</td>
          <td>${k === 0 ? esc(g.c.container_no || '-') : ''}</td>
          <td>${k === 0 ? esc(g.c.lot_no || '-') : ''}</td>
          <td>${esc(it.location || '-')}</td>
          <td>${esc(it.sku || '')}</td>
          <td>${esc((it.color || '') + ' / ' + (it.size || ''))}</td>
          <td class="num">${num(av)}</td>
          <td class="num"><input class="box-q" data-key="${key}" data-av="${av}" type="number" min="0" max="${av}" value="${pick.qty || ''}" placeholder="0"></td>
        </tr>`;
      });
    });
    h += `</tbody></table><div class="box-foot">
        <button class="btn-dash mini" data-v3="boxtomatrix">把选中的箱填进数量矩阵</button>
        <span class="mx-sub iv">勾上=整箱取走；只取一部分就改「本次取」，剩下的继续留在原箱</span></div>`;
    box.innerHTML = h;
    $$v('#v3_boxes .box-ck').forEach(ck => ck.addEventListener('change', () => {
      const key = ck.dataset.key;
      const inp = $v(`#v3_boxes .box-q[data-key="${key}"]`);
      if (ck.checked) { BOX.picks[key] = { qty: Number(inp.dataset.av) || 0 }; inp.value = inp.dataset.av; }
      else { delete BOX.picks[key]; inp.value = ''; }
      boxSum();
    }));
    $$v('#v3_boxes .box-q').forEach(inp => inp.addEventListener('input', () => {
      const key = inp.dataset.key;
      const v = Math.min(Number(inp.value) || 0, Number(inp.dataset.av) || 0);
      if (v > 0) BOX.picks[key] = { qty: v }; else delete BOX.picks[key];
      boxSum();
    }));
    boxSum();
  }

  function boxPickedList() {
    const out = [];
    boxRowsFiltered().forEach(g => g.items.forEach(it => {
      const pick = BOX.picks[g.c.id + ':' + it.id];
      if (pick && pick.qty > 0) {
        out.push({ carton_id: g.c.id, carton_item_id: it.id, product_id: it.product_id,
          sku: it.sku, qty: pick.qty, location: it.location || '',
          box_no: g.c.supplier_box_no || g.c.barcode || '', container_no: g.c.container_no || '',
          lot_no: g.c.lot_no || '', color: it.color || '', size: it.size || '' });
      }
    }));
    return out;
  }

  function boxSum() {
    const el = D.getElementById('v3_box_sum');
    const picks = boxPickedList();
    if (!el) return;
    const boxes = new Set(picks.map(p => p.carton_id));
    el.textContent = picks.length
      ? ('已选 ' + boxes.size + ' 箱 · ' + num(picks.reduce((a, p) => a + p.qty, 0)) + ' 件')
      : '尚未选箱';
  }

  function boxLocate(code) {
    if (!code) return;
    const hit = boxRowsFiltered().find(g =>
      String(g.c.supplier_box_no || '').toUpperCase() === code.toUpperCase()
      || String(g.c.barcode || '').toUpperCase() === code.toUpperCase());
    if (!hit) return toast('没找到这个箱号：' + code, 'err');
    const key = hit.c.id + ':' + hit.items[0].id;
    const ck = $v(`#v3_boxes .box-ck[data-key="${key}"]`);
    const qi = $v(`#v3_boxes .box-q[data-key="${key}"]`);
    if (ck) { ck.checked = true; ck.dispatchEvent(new Event('change')); }
    if (qi) qi.scrollIntoView({ block: 'center' });
  }

  // 页面级 U 在另一个闭包里，这里把按箱看货的入口挂到 window 上给按钮用
  window.__v3Box = { load: boxLoad, render: boxRender, sum: boxSum,
                     picked: boxPickedList, locate: boxLocate };

  /* 本单已加入的款：一张单可以加多个不同款、不同规格，已填数量一直保留 */
  function paintAdded() {
    const box = D.getElementById('v3_added');
    if (!box) return;
    const st = V3.b;
    if (!st) return;
    const bySku = {};
    (st.items || []).forEach(i => { if (i && i.sku) bySku[i.sku] = i; });
    const map = {}, order = [];
    // 先占位本单载入过的款（数量可能还是 0），再合并明细里的款
    (st.loaded || []).forEach(code => { if (code && !map[code]) { map[code] = { code: code, qty: 0, skus: [] }; order.push(code); } });
    (st.rows || []).forEach(r => {
      if (!r || !r.sku) return;
      const it = bySku[r.sku] || {};
      const code = it.spu || String(r.sku).replace(/-[^-]+$/, '');
      if (!map[code]) { map[code] = { code: code, qty: 0, skus: [] }; order.push(code); }
      if (!(st.loaded || []).includes(code)) { st.loaded = st.loaded || []; st.loaded.push(code); }
      map[code].qty += Number(r.qty) || 0;
      map[code].skus.push(r.sku);
    });
    if (!order.length) { box.innerHTML = ''; return; }
    const cur = st.spu ? String(st.spu.code || '').toUpperCase() : '';
    box.innerHTML = '<span class="added-lbl">本单已加入 ' + order.length + ' 个款</span>'
      + order.map(k => {
        const g = map[k];
        const on = String(k).toUpperCase() === cur;
        return '<span class="added-chip' + (on ? ' on' : '') + '">'
          + '<a data-v3="switchstyle" data-code="' + esc(k) + '">' + esc(k) + '</a>'
          + '<b>' + num(g.qty) + ' 件</b>'
          + '<i data-v3="rmstyle" data-code="' + esc(k) + '" title="从本单移除这个款">✕</i></span>';
      }).join('')
      + '<span class="added-tip">再输入另一个款号点「＋ 加入此款」就能接着加，已填数量不会丢</span>';
  }

  function paintLines() {
    const box = D.getElementById('v3lines');
    if (!box) return;
    const st = V3.b;
    const rows = st.rows;
    if (!rows.length) {
      box.innerHTML = '<div class="mx-hint">尚未添加明细：在矩阵里填数量，或导入客户 Excel 自动填矩阵。</div>';
      paintAdded();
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
    paintAdded();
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

  /* 柜号输入建议：输前几位就列出在库的柜号，点一下补全，也能整串手打 */
  let ctrSugTimer = null;
  let ctrSugLast = null;
  function ctrSuggest(raw, dlId) {
    const v = String(raw || '');
    const parts = v.replace(/[，、；]/g, ',').split(',');
    const token = (parts[parts.length - 1] || '').trim();
    clearTimeout(ctrSugTimer);
    ctrSugTimer = setTimeout(async () => {
      if (token.length < 2) { ctrSugLast = null; return; }
      if (ctrSugLast === dlId + '|' + token.toUpperCase()) return;
      ctrSugLast = dlId + '|' + token.toUpperCase();
      try {
        const r = await api('/api/wms/containers?q=' + encodeURIComponent(token));
        const rows = (r.data || []).slice(0, 20);
        const dl = document.getElementById(dlId);
        if (!dl) return;
        dl.innerHTML = rows.map(x => `<option value="${esc(x.container_no)}" label="${num(x.qty)} pcs · ${num(x.skus)} styles"></option>`).join('');
      } catch (e) { /* 建议加载失败不打断输入 */ }
    }, 250);
  }

  /* ---------- 三张单的抽屉 ---------- */
  /* 客户（集团）一换，品牌下拉只留这个集团旗下的品牌 */
  function filterClientSelect(customerId, keepId) {
    const el = D.getElementById('v3_client');
    if (!el) return;
    const all = (V3.b && V3.b.cls) || [];
    const mine = all.filter(c => !customerId || String(c.customer_id) === String(customerId));
    el.innerHTML = clientOpts(mine, mine.some(c => String(c.id) === String(keepId)) ? keepId : '');
  }

  async function openBuilder(mode, keepHdr) {
    const hdr = keepHdr || {};
    V3.b = { mode, rows: (keepHdr && keepHdr.__rows) || [], spu: null, spus: {}, hdr, loaded: [] };
    if (V3.b.hdr.__rows) delete V3.b.hdr.__rows;
    return drawBuilder();
  }

  function snapHdr() {
    const h = {};
    ['v3_cust', 'v3_client', 'v3_clientpo', 'v3_arrived', 'v3_loc', 'v3_ctr', 'v3_bl', 'v3_tm', 'v3_charge', 'v3_chargenote',
      'v3_ref', 'v3_due', 'v3_dest', 'v3_inc', 'v3_rm',
      'v3_rc_ctn', 'v3_rc_gw', 'v3_rc_l', 'v3_rc_w', 'v3_rc_h', 'v3_rc_cbm'].forEach(k => {
      const e = D.getElementById(k);
      if (e) h[k] = e.value;
    });
    return h;
  }

  async function drawBuilder() {
    const [cs, locs, its, sups, cls] = await Promise.all([customers(), locations(), items(), suppliers(), clients()]);
    V3.b.cls = cls || [];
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
           <div class="field"><span>来货批次号 <i class="u no-i18n">Batch</i> *</span>
             <input id="v3_lotno" placeholder="默认取发票号，可按客户习惯改" value="${esc(sel('v3_lotno', ''))}"></div>
         </div>`;
    const headOut = `<div class="f2">
           <div class="field"><span>客户 <i class="u no-i18n">Bill To</i> *</span>
             <div class="pick-inline">
               <select id="v3_cust">${['<option value="">— 选择客户（集团）—</option>'].concat(custOpts(cs, sel('v3_cust', ''))).join('')}</select>
               <button class="btn-dash mini" data-v3="newcust">＋ 新建</button>
             </div></div>
           <div class="field"><span>品牌 <i class="u no-i18n">Client</i></span>
             <div class="pick-inline">
               <select id="v3_client">${clientOpts(cls, sel('v3_client', ''))}</select>
               <button class="btn-dash mini" data-v3="newclient">＋ 新建</button>
             </div></div>
           <div class="field"><span>品牌单号 <i class="u no-i18n">Client PO#</i></span><input id="v3_clientpo" placeholder="品牌 PO 号" value="${esc(sel('v3_clientpo', ''))}"></div>
           <div class="field"><span>客户单号 <i class="u no-i18n">Customer PO#</i></span><input id="v3_ref" placeholder="客户 PO 号" value="${esc(sel('v3_ref', ''))}"></div>
           <div class="field"><span>要求交期 <i class="u no-i18n">Due date</i></span><input id="v3_due" type="date" value="${esc(sel('v3_due', ''))}"></div>
           <div class="field"><span>优先级 <i class="u no-i18n">Priority</i></span><select id="v3_prio">
             <option value="normal">普通</option><option value="urgent">加急</option>
             <option value="critical">特急</option></select></div>
           <div class="field"><span>目的地 <i class="u no-i18n">Destination</i></span><input id="v3_dest" placeholder="Los Angeles" value="${esc(sel('v3_dest', ''))}"></div>
           <div class="field" style="grid-column:1/-1"><span>收货地址 <i class="u no-i18n">Ship to</i></span>
             <input id="v3_shipto" placeholder="例：18300 San Jose Ave, City of Industry, CA 91748" value="${esc(sel('v3_shipto', ''))}"></div>
           <div class="field"><span>收货联系人 <i class="u no-i18n">Contact</i></span><input id="v3_shipcontact" placeholder="例：Jennifer Wu" value="${esc(sel('v3_shipcontact', ''))}"></div>
           <div class="field"><span>联系电话 <i class="u no-i18n">Phone</i></span><input id="v3_shipphone" placeholder="例：626-555-0134" value="${esc(sel('v3_shipphone', ''))}"></div>
           <div class="field"><span>SF PO#</span><input id="v3_sfpo" placeholder="01261236" value="${esc(sel('v3_sfpo', ''))}"></div>
           <div class="field"><span>发票号 <i class="u no-i18n">Invoice</i></span><input id="v3_inv" placeholder="ESSF26137" value="${esc(sel('v3_inv', ''))}"></div>
           <div class="field"><span>船名 <i class="u no-i18n">Vessel</i></span><input id="v3_vessel" placeholder="MATSON WAIKIKI" value="${esc(sel('v3_vessel', ''))}"></div>
           <div class="field"><span>航次 <i class="u no-i18n">Voyage</i></span><input id="v3_voyage" placeholder="026E" value="${esc(sel('v3_voyage', ''))}"></div>
           <div class="field"><span>ETD</span><input id="v3_etd" type="date" value="${esc(sel('v3_etd', ''))}"></div>
           <div class="field"><span>AWB 空运单号</span><input id="v3_awb" placeholder="JXU62671458" value="${esc(sel('v3_awb', ''))}"></div>
           <div class="field"><span>PRO #</span><input id="v3_pro" placeholder="4890" value="${esc(sel('v3_pro', ''))}"></div>
           <div class="field"><span>Via</span><input id="v3_via" placeholder="CUSTOM LOCAL PICKUP" value="${esc(sel('v3_via', ''))}"></div>
         </div>`;
    const locField = mode === 'in'
      ? `<div class="field"><span>入库库位 <i class="u no-i18n">Lot</i></span><select id="v3_loc">${locOpts(locs, sel('v3_loc', ''))}</select></div>` : '';
    const nsLocField = `<div class="field"><span>入库库位 <i class="u no-i18n">Lot</i></span><select id="ns_loc">${locOpts(locs, '')}</select></div>`;
    openDrawer(mode === 'in' ? '新建入库单' : '新建出库单', `
      ${mode === 'in' ? headIn : headOut}
      <div class="sec-t">① 选款 <i class="u no-i18n">Select style</i></div>
      <div class="sec-sub">${mode === 'out' ? '客户报了柜号就先按柜号找货，再在柜里挑款；没有柜号就直接按款号检索库存。只能选已有库存的款号，查不到库存的款不能出库' : '输入款号或品名检索库存，也可就地新建款号'}</div>
      ${mode === 'out' ? `<div class="pick-lab">柜号 · 多个用逗号隔开</div>
      <div class="pick-row">
        <input id="v3_ctrq" placeholder="输入柜号前几位即弹出可选柜号，也可整串手打" autocomplete="off" list="v3_ctr_dl"
          data-v3="ctrsug" data-live="1" style="flex:1">
        <datalist id="v3_ctr_dl"></datalist>
        <button class="btn-solid mini" data-v3="ctrload">📦 查柜号</button>
      </div>
      <div class="sec-sub" style="margin:0 0 12px">按柜号查：先看这些柜在哪个库位、还剩多少，再列柜里的款号；点一行把整款载入下方矩阵，柜号自动写进本单。</div>` : ''}
      <div class="pick-lab">款号 / 品名 / SKU</div>
      <div class="pick-row">
        <input id="v3_spu" placeholder="款号 / 品名 / SKU，例如 SPU-1001 或 卫衣" autocomplete="off" style="flex:1">
        <button class="btn-solid mini" data-v3="loadspu">＋ 加入此款</button>
        ${mode === 'out' ? '' : '<button class="btn-dash mini" data-v3="toggleNewSpu">＋ 新建款号</button>'}
        <button class="btn-dash mini" data-v3="paste">📥 导入客户 Excel</button>
      </div>
      <div id="v3_hits" class="hits"></div>
      <div id="v3_added" class="added-styles"></div>
      <div id="v3_newspu" class="newspu hidden">
        <div class="f2">
          <div class="field"><span>款号</span><input id="ns_code" placeholder="留空自动生成，例如 SPU-2001"></div>
          <div class="field"><span>款名 *</span><input id="ns_name" placeholder="例如：加绒连帽卫衣"></div>
          <div class="field"><span>颜色（逗号分隔）</span><input id="ns_colors" placeholder="黑 Black,灰 Grey"></div>
          <div class="field"><span>尺码（逗号分隔）</span><input id="ns_sizes" placeholder="S,M,L,XL"></div>
          ${mode === 'in' ? nsLocField : ''}
        </div>
        <div class="ns-foot"><button class="btn-green mini" data-v3="savespu">保存并载入</button>
          <span class="mx-sub">保存后即生成颜色 × 尺码矩阵；款号已存在时只追加新的颜色/尺码，已填数量保留</span></div>
      </div>
      ${mode === 'in' ? `<div class="note-line">${locField}</div>` : ''}
      <div class="sec-t">② 数量明细 <i class="u no-i18n">Qty by color × size</i> <span class="mx-sub">填写数量的格子计入本单明细</span></div>
      <div id="v3mx"></div>
      ${mode === 'in' ? `
      <div class="sec-t">③ 实收到货 <span class="mx-sub">按现场实测填写：箱数、外箱尺寸（英寸）、毛重（磅）</span></div>
      <div class="hd-note" style="grid-column:1/-1;margin:0 0 4px">明细行「处理」为「已入库」时按实收数量入账；「待客户确认」「已拒收」只登记差异，不占用可用库存，确认后在入库单里放行或拒收。</div>
      <div class="f2">
        <div class="field"><span>实收箱数 <i class="u no-i18n">Cartons</i></span>
          <input id="v3_rc_ctn" type="number" min="0" placeholder="例如 116">
          <div class="mx-sub" id="v3_rc_ctn_ref"></div></div>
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
          <div class="mx-sub">按箱数 × 长 × 宽 × 高自动推算，仅供参考，可手改</div></div>
        <div class="field"><span>装载高度 <i class="u no-i18n">Loading height</i></span><select id="v3_palh">
          <option value="80">80 英寸（常用）</option><option value="64">64 英寸</option></select></div>
        <div class="field"><span>实际板数 <i class="u no-i18n">Actual pallets</i></span>
          <input id="v3_pal" type="number" min="0" placeholder="按现场实际打板数填">
          <div class="mx-sub" id="v3_pal_sug">按箱数 × 长 × 宽 × 高自动推算，仅供参考，可手改</div></div>
      </div>` : ''}
      ${mode === 'out' ? `
      <div class="sec-t">③ 待发件量 <span class="mx-sub">按现场称量填写：箱数、外箱尺寸（英寸）、毛重（磅）；体积与板数自动推算</span></div>
      <div class="f2">
        <div class="field"><span>柜号 <i class="u no-i18n">Container</i></span><input id="v3_ctr" placeholder="装柜后填，例如 MSKU 4712 883" value="${esc(sel('v3_ctr', ''))}"></div>
        <div class="field"><span>每箱件数 <i class="u no-i18n">Pcs per carton</i></span>
          <input id="v3_pk_pcs" type="number" min="1" step="1" value="24">
          <div class="mx-sub">默认 24 件一箱、各码可混装；改这里全单箱数立刻重算</div></div>
        <div class="field"><span>箱数 <i class="u no-i18n">Cartons</i></span>
          <input id="v3_pk_ctn" type="number" min="0" placeholder="按件数 ÷ 每箱件数自动算，可手改">
          <div class="pk-big" id="v3_pk_ctn_big"></div>
          <div class="mx-sub" id="v3_pk_ctn_hint">按件数 ÷ 单箱件数自动推算，仅供参考，可手改</div>
          <div class="mx-sub" id="v3_pk_break" style="margin-top:4px"></div></div>
        <div class="field"><span>毛重 <i class="u no-i18n">Gross wt · lbs</i></span>
          <input id="v3_pk_gw" type="number" min="0" step="0.1" placeholder="整票实称，例如 5708"></div>
        <div class="field"><span>外箱长 <i class="u no-i18n">L · in</i></span>
          <input id="v3_pk_l" type="number" min="0" step="0.1" placeholder="例如 19"></div>
        <div class="field"><span>外箱宽 <i class="u no-i18n">W · in</i></span>
          <input id="v3_pk_w" type="number" min="0" step="0.1" placeholder="例如 15"></div>
        <div class="field"><span>外箱高 <i class="u no-i18n">H · in</i></span>
          <input id="v3_pk_h" type="number" min="0" step="0.1" placeholder="例如 9"></div>
        <div class="field"><span>体积 <i class="u no-i18n">Volume · CBM</i></span>
          <input id="v3_pk_cbm" type="number" min="0" step="0.001" placeholder="按箱数 × 长 × 宽 × 高自动算"></div>
        <div class="field"><span>装载高度 <i class="u no-i18n">Loading height</i></span><select id="v3_palh">
          <option value="80">80 英寸（常用）</option><option value="64">64 英寸</option></select></div>
        <div class="field"><span>板数 <i class="u no-i18n">Pallets</i></span>
          <input id="v3_pal" type="number" min="0" placeholder="按实际打板数填；留空按箱规推算">
          <div class="mx-sub">按箱数 × 长 × 宽 × 高自动推算，仅供参考，可手改</div></div>
      </div>` : ''}
      ${mode === 'out' ? `
      <div class="sec-t">④ 按箱看货 <i class="u no-i18n">Pick by carton</i>
        <span class="mx-sub">看清这批货在哪个柜、哪个批次、哪个库位、箱里还剩多少；整箱勾上，拆箱改数量，剩余留在原箱</span></div>
      <div class="box-bar">
        <input id="v3_box_q" placeholder="扫箱号 / 输入箱号，回车定位" autocomplete="off">
        <select id="v3_box_lot"><option value="">全部批次</option></select>
        <select id="v3_box_loc"><option value="">全部库位</option></select>
        <select id="v3_box_cnt"><option value="">全部柜号</option></select>
        <button class="btn-dash mini" data-v3="boxreload">刷新</button>
      </div>
      <div id="v3_boxes"></div>
      <div class="mx-sub" id="v3_box_sum"></div>` : ''}
      <div class="note-row"><span>整单备注 <i class="u no-i18n">Remarks</i></span>
        <input id="v3_rm" placeholder="例：缺箱 2 件，待下批补发；外箱受潮，已拍照存档" value="${esc(sel('v3_rm', ''))}"></div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="submit">${mode === 'in' ? '建单并入库' : '建出库单'}</button>`);
    paintMatrix(mode);
    // 客户（集团）一换，品牌下拉只留该集团旗下品牌
    const ca = D.getElementById('v3_cust');
    if (ca) {
      filterClientSelect(ca.value, (D.getElementById('v3_client') || {}).value || '');
      ca.addEventListener('change', () => filterClientSelect(ca.value, ''));
    }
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
    // 出库待发件量：箱数 × 长宽高 → 体积；再按 48 × 40 英寸托盘与装载高度推板数
    const pkCbm = D.getElementById('v3_pk_cbm'), pkPal = D.getElementById('v3_pal');
    if (pkCbm) {
      pkCbm.addEventListener('input', () => { pkCbm.dataset.auto = '0'; });
      ['v3_pk_pcs'].forEach(id => {
        const el = D.getElementById(id);
        if (el) el.addEventListener('input', () => { if (typeof mxSum === 'function') mxSum(); });
      });
      ['v3_pk_gw', 'v3_pk_l', 'v3_pk_w', 'v3_pk_h'].forEach(id => {
        const el = D.getElementById(id);
        if (el) el.addEventListener('input', () => { el.dataset.auto = '0'; });
      });
      // 箱数手改后，件数一变还是回到自动值（否则会一直卡在手改的数字上）
      const ctnBox = D.getElementById('v3_pk_ctn');
      if (ctnBox) ctnBox.addEventListener('change', () => { ctnBox.dataset.auto = '0'; });
      if (pkPal) pkPal.addEventListener('input', () => { pkPal.dataset.auto = '0'; });
      const recalcPk = () => {
        const g = i => Number((D.getElementById(i) || {}).value) || 0;
        const ctn = g('v3_pk_ctn'), L = g('v3_pk_l'), W = g('v3_pk_w'), H = g('v3_pk_h');
        if (pkCbm.dataset.auto !== '0' && ctn && L && W && H) {
          pkCbm.value = (ctn * L * W * H / 61023.7441).toFixed(3);
          pkCbm.dataset.auto = '1';
        }
        if (pkPal && pkPal.dataset.auto !== '0') {
          const hIn = Number((D.getElementById('v3_palh') || {}).value) || 80;
          pkPal.value = palletsFromBox(ctn, L, W, H, hIn) || '';
        }
      };
      V3.recalcPk = recalcPk;
      ['v3_pk_ctn', 'v3_pk_l', 'v3_pk_w', 'v3_pk_h'].forEach(id => {
        const el = D.getElementById(id);
        if (!el) return;
        el.addEventListener('input', recalcPk);
        el.addEventListener('change', recalcPk);
        el.addEventListener('blur', recalcPk);
      });
      const ph = D.getElementById('v3_palh');
      if (ph) ph.addEventListener('change', recalcPk);
      recalcPk();
    }
    ['v3_palh', 'v3_palg'].forEach(id => {
      const el = D.getElementById(id);
      if (el) el.addEventListener('change', mxSum);
    });
    // 现场量的箱数与长宽高 → 体积自动算（1 CBM = 61023.7441 立方英寸）
    const rcCbm = D.getElementById('v3_rc_cbm');
    if (rcCbm) {
      rcCbm.addEventListener('input', () => { rcCbm.dataset.auto = '0'; });
      const recalcCbm = () => {
        if (rcCbm.dataset.auto === '0') return;
        const g = i => Number((D.getElementById(i) || {}).value) || 0;
        const ctn = g('v3_rc_ctn'), L = g('v3_rc_l'), W = g('v3_rc_w'), H = g('v3_rc_h');
        if (ctn && L && W && H) {
          rcCbm.value = (ctn * L * W * H / 61023.7441).toFixed(3);
          rcCbm.dataset.auto = '1';
        }
      };
      ['v3_rc_ctn', 'v3_rc_l', 'v3_rc_w', 'v3_rc_h'].forEach(id => {
        const el = D.getElementById(id);
        if (!el) return;
        el.addEventListener('input', recalcCbm);
        el.addEventListener('change', recalcCbm);
        el.addEventListener('blur', recalcCbm);
      });
      recalcCbm();
    }
    // 入库建议板数：按现场量的箱数×长宽高与装载高度推算，写进灰色小字；实际板数可手改
    const rcPal = D.getElementById('v3_pal');
    if (rcPal) {
      rcPal.addEventListener('input', () => { rcPal.dataset.auto = '0'; });
      const recalcRcPal = () => {
        const g = i => Number((D.getElementById(i) || {}).value) || 0;
        const ctn = g('v3_rc_ctn'), L = g('v3_rc_l'), W = g('v3_rc_w'), H = g('v3_rc_h');
        const hIn = Number((D.getElementById('v3_palh') || {}).value) || 80;
        const sug = palletsFromBox(ctn, L, W, H, hIn) || 0;
        const sugEl = D.getElementById('v3_pal_sug');
        if (sugEl) {
          sugEl.textContent = sug
            ? ('建议 ' + sug + ' 板 · 装载高度 ' + hIn + '″ · 按箱数 × 长 × 宽 × 高自动推算，仅供参考，可手改')
            : ('按箱数 × 长 × 宽 × 高自动推算，仅供参考，可手改');
        }
        if (rcPal.dataset.auto !== '0' && sug) rcPal.value = sug;
      };
      ['v3_rc_ctn', 'v3_rc_l', 'v3_rc_w', 'v3_rc_h'].forEach(id => {
        const el = D.getElementById(id);
        if (!el) return;
        el.addEventListener('input', recalcRcPal);
        el.addEventListener('change', recalcRcPal);
        el.addEventListener('blur', recalcRcPal);
      });
      const ph2 = D.getElementById('v3_palh');
      if (ph2) ph2.addEventListener('change', recalcRcPal);
      recalcRcPal();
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
          || `<div class="hit muted">${mode === 'out'
              ? '没有匹配到有库存的款号：出库只能用已有库存的款。'
              : '无匹配款号。可点击「＋ 新建款号」现场建档。'}</div>`;
      };
      inp.addEventListener('input', renderHits);
      inp.addEventListener('focus', renderHits);
    }
    if (mode === 'out') boxInit();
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
      ${card('低于安全库存', k.low_stock, '按商品安全库存比对，含多个库位合计', k.low_stock ? 'amber' : '')}
    </div>`;
    h += `<div class="pick-row" style="margin:16px 0 4px">
      <span class="mx-sub">常用操作</span>
      <button class="btn-dash mini" data-go="asn">入库单</button>
      <button class="btn-dash mini" data-go="order">出库单</button>
      <button class="btn-dash mini" data-go="invq">库存查询</button>
      <button class="btn-dash mini" data-go="move">移库</button>
      <button class="btn-dash mini" data-go="export">导出记录</button>
      <button class="btn-dash mini" data-go="guide">使用指南</button>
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
          <td class="mono">${esc(o.no)}</td><td>${esc(custLabel(o.customer) || '-')}</td>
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
          <td>${esc(custLabel(s.customer) || '-')}</td><td>${esc(MODE_CN[s.mode] || s.mode || '-')}</td>
          <td>${esc(s.carrier || '-')}</td><td class="num">${num(s.orders)}</td><td class="num">${num(s.qty)}</td>
          <td>${v3Status(s.status)}</td>
          <td class="act">${s.status === 'draft' && !isRO()
            ? `<button class="btn-green mini" data-v3="shipconfirm" data-id="${s.id}">确认发运</button>`
            : `<button class="btn-dash mini" data-v3="printship" data-id="${s.id}">打印</button>`}</td></tr>`;
      });
      h += '</tbody></table></div>';
    }
    h = onboardPanel() + h;
    return h;
  }

  /* 首次进入：四步把系统跑通用的动作列清楚，读完点掉记在本机，不再出现 */
  function onboardSeen() {
    try {
      const who = (window.S && S.user && (S.user.username || S.user.name)) || 'guest';
      return !!localStorage.getItem('wms_onboard_v1_' + who);
    } catch (e) { return true; }
  }

  function onboardPanel() {
    if (onboardSeen()) return '';
    return `<div class="onboard">
      <div class="onboard-t">第一次用：四步跑通一票货
        <button class="btn-ghost mini" data-v3="onboarddone" style="float:right">知道了</button></div>
      <ol>
        <li><b>建客户与款号</b>：主数据 → 客户 / 商品，款号按「款 × 颜色 × 尺码」一次建成矩阵。</li>
        <li><b>货到建入库单</b>：入库 → 入库单 → 新建入库单，按实收数量填矩阵，提交即入账。</li>
        <li><b>客户下单建出库单</b>：出库 → 出库单 → 新建出库单，客户 Excel 直接「导入客户 Excel」上传，系统自动填进数量矩阵。</li>
        <li><b>发运并结算</b>：出库单行尾「发运」登记柜号，确认后扣库存；批次出清后在结算核对仓储费。</li>
      </ol>
      <div class="onboard-n">「待客户确认」「已拒收」的差异行只登记数量，不进可用库存；客户确认后在入库单点「放行」。</div>
    </div>`;
  }

  /* 快捷日期区间：点一下就把「从 / 到」填好并重新筛，不用算日期 */
  function quickBar(page) {
    const b = (r, t) => `<button class="btn-dash mini" data-v3="quickdate" data-p="${page}" data-r="${r}">${t}</button>`;
    return `<div class="pick-row" style="margin:-6px 0 10px">
      <span class="mx-sub">快捷区间</span>${b('today', '今天')}${b('y1', '昨天')}${b('d7', '近 7 天')}
      ${b('d30', '近 30 天')}${b('m', '本月')}${b('lm', '上月')}${b('y', '本年')}${b('clear', '不限')}</div>`;
  }
  window.v3QuickBar = quickBar;   // 第二段闭包里的发运单页也要用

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
        { t: '客户', k: 'customer', render: r => esc(custLabel(r.customer) || '-') },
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
      <div><span>客户</span><b>${esc(custLabel(a.customer) || '-')}</b></div>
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
    const [d, cs, cls] = await Promise.all([
      v3get('orders', async () => (await api('/api/wms/orders')), true), customers(), clients()]);
    const rows0 = d.data || [];
    const q = S.q.order || {};
    const rows = filt(rows0, q, [
      ['number', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.customer_ref || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['client', (r, v) => (r.client || '') === v],
      ['status', (r, v) => (r.status || '') === v],
      // 颜色按「这单里有这个颜色」筛：一行一色是明细粒度，这里给的是单据列表
      ['color', (r, v) => (r.colors || '').split(',').filter(Boolean).includes(v)],
      ['df', (r, v) => String(r.created_at || '').slice(0, 10) >= v],
      ['dt', (r, v) => String(r.created_at || '').slice(0, 10) <= v],
    ]);
    let h = head('📤 出库单 <span class="mx-sub">库存不足的行记入缺口，不阻断建单；发运在行尾登记柜号、封条与运输方式</span>',
      `<button class="btn-ghost" data-v3="shiplog">🚚 发运记录</button>
       ${isRO() ? '' : `<button class="btn-solid" data-v3="newout">＋ 新建出库单</button>`}`);
    h += filterBar([
      fText('单号 / 客户单号', 'number', '模糊搜索', 180),
      fSel('客户', 'customer', ['- 全部 -', ...cs.map(c => c.name)]),
      fSel('品牌', 'client', ['- 全部 -', ...(cls || []).map(c => c.name)]),
      fSel('状态', 'status', ['- 全部 -', 'created|待发运', 'packed|已备货待提', 'partial|部分发出',
             'shipped|已发完', 'cancelled|已作废']),
      fSel('颜色 COLOR', 'color', ['- 全部 -', ...Array.from(new Set(
        rows0.reduce((a, r) => a.concat((r.colors || '').split(',').filter(Boolean)), []))).sort()]),
      fDate('下单日 从', 'df'), fDate('到', 'dt'),
    ], 'order');
    h += quickBar('order');
    h += table({
      id: 'order', rows, key: 'id',
      rowClass: r => (r.priority === 'critical' ? 'row-critical' : r.priority === 'urgent' ? 'row-urgent' : ''),
      cols: [
        { t: '单号', k: 'no', render: r => `<span class="link" data-v3="orderdetail" data-id="${r.id}">${esc(r.no)}</span>
            ${r.customer_ref ? `<div class="sub">Customer PO# ${esc(r.customer_ref)}</div>` : ''}` },
        { t: '客户', k: 'customer', render: r => esc(custLabel(r.customer) || '-') },
        { t: '品牌', k: 'client', render: r => (r.client ? esc(r.client) : '<span class="sub">-</span>')
            + (r.client_po ? `<div class="sub">PO ${esc(r.client_po)}</div>` : '') },
        { t: '下单日', k: 'created_at', render: r => esc((r.created_at || '').slice(0, 10)) },
        { t: '要求交期', k: 'due_date', render: r => dueCell(r.due_date, r.status) },
        { t: '颜色', k: 'colors', render: r => {
            const cs = (r.colors || '').split(',').filter(Boolean);
            if (!cs.length) return '<span class="sub">-</span>';
            const show = cs.slice(0, 3).map(c => `<span class="pill grey">${esc(c)}</span>`).join(' ');
            return show + (cs.length > 3 ? ` <span class="sub">+${cs.length - 3}</span>` : '');
          } },
        { t: '订购 · 未发', k: 'qty', render: r => `${num(r.qty)} · <b class="${r.remaining ? 'warn' : ''}">${num(r.remaining)}</b>` },
        { t: '优先级', k: 'priority', render: r => v3Prio(r.priority) },
        { t: '行状态', k: 'lines', render: r => r.unmatched ? `<span class="pill violet">未匹配 ${num(r.unmatched)}</span>` : '<span class="sub">全部匹配</span>' },
        { t: '状态', k: 'status', render: r => v3Status(r.status) },
      ],
      actions: r => `<button class="btn-dash mini" data-v3="printorder" data-id="${r.id}">出库单</button>
        ${!isRO() && r.status === 'created'
          ? `<button class="btn-dash mini" data-v3="ordpack" data-id="${r.id}">备货</button>` : ''}
        ${!isRO() && r.status === 'packed'
          ? `<button class="btn-dash mini" data-v3="ordunpack" data-id="${r.id}">撤销备货</button>` : ''}
        ${!isRO() && (r.status === 'created' || r.status === 'packed' || r.status === 'partial')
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
      <div><span>客户</span><b>${esc(custLabel(o.customer) || '-')}</b></div>
      <div><span>品牌 <i class="u no-i18n">Client</i></span><b>${esc(o.client || '-')}</b></div>
      <div><span>品牌单号 <i class="u no-i18n">Client PO#</i></span><b>${esc(o.client_po || '-')}</b></div>
      <div><span>客户单号 <i class="u no-i18n">Customer PO#</i></span><b>${esc(o.customer_ref || '-')}</b></div>
      <div><span>下单日</span><b>${esc((o.created_at || '').slice(0, 10))}</b></div>
      <div><span>要求交期 <i class="u no-i18n">Due date</i></span><b class="${overdue ? 'due-late' : ''}">${esc(o.due_date || '-')}${overdue ? ' ⚠ 已超期' : ''}</b></div>
      <div><span>目的地 <i class="u no-i18n">Destination</i></span><b>${esc(o.dest_country || '-')}</b></div>
      <div><span>状态</span><b>${v3Status(o.status)}</b></div>
      <div><span>优先级 <i class="u no-i18n">Priority</i></span><b>${v3Prio(o.priority || 'normal')}</b></div>
      <div><span>首次发运日</span><b>${esc((o.ship_date && o.ship_date !== '.') ? o.ship_date : '-')}</b></div>
      <div><span>收货地址 <i class="u no-i18n">Ship to</i></span><b>${esc(o.ship_to || '-')}</b></div>
      <div><span>收货联系人</span><b>${esc([o.ship_contact, o.ship_phone].filter(Boolean).join(' · ') || '-')}</b></div>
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
        trRows.push(['箱数', t.cartons + ' 箱']);
        trRows.push(['净重 / 毛重 / 体积', num(toLb(t.nw)) + ' / ' + num(toLb(t.gw)) + ' lbs · ' + (t.m3 || 0) + ' m³']);
      } else {
        trRows.push(['箱数', '箱规待补 · 本单仅有件数，无箱数与重量']);
      }
      if (o.pallet_count) trRows.push(['板数', o.pallet_count + ' 板（装载高度 ' + (o.pallet_height || 80) + '″）']);
      if (t.amount) trRows.push(['金额', (o.currency || 'USD') + ' ' + num(t.amount)]);
    } catch (e) {}
    if (trRows.length) {
      h += '<div class="kv2 trade">' + trRows.map(([k, v]) =>
        `<div><span>${esc(k)}</span><b>${esc(String(v))}</b></div>`).join('') + '</div>';
    }
    if (its.length) {
      h += `<table class="lines"><thead><tr><th>SKU / 客户原文</th><th>品名</th><th>颜色 / 尺码</th>
        <th class="num">订购</th><th class="num">已发</th><th class="num">未发</th><th class="num">在库</th><th>库位 / 箱号</th>
        <th>状态</th><th class="num">已收</th><th>备注</th><th></th></tr></thead><tbody>`;
      its.forEach(i => {
        const label = i.sku || ('<span class="pill violet">未匹配</span> ' + esc(i.raw_text || ''));
        h += `<tr><td class="mono">${label}</td><td>${esc(i.name || '-')}</td>
          <td>${esc([i.color, i.size].filter(Boolean).join(' / ') || '-')}</td>
          <td class="num">${num(i.qty)}</td><td class="num">${num(i.shipped_qty)}</td>
          <td class="num ${i.remain ? 'warn' : ''}"><b>${num(i.remain)}</b></td>
          <td class="num">${num(i.on_hand)}</td>
          <td>${esc(i.location || '-')}${i.carton_id ? ' · <span class="mono">#' + esc(String(i.carton_id)) + '</span>' : ''}</td>
          <td>${stPill(i.line_state)}</td>
          <td class="num">${num(i.rec_qty || 0)}</td>
          <td class="rm">${esc(i.remark || '')}${i.short_reason ? '<div class="sub">缺口原因：' + esc(i.short_reason) + '</div>' : ''}
            ${i.want_color || i.want_size ? `<div class="sub">客户要求：${esc(i.want_color || '')} ${esc(i.want_size || '')}</div>` : ''}</td>
          <td>${isRO() ? '' : `<button class="btn-dash mini" data-v3="receive" data-id="${o.id}" data-item="${i.id}" data-max="${i.qty || 0}">收货</button>`}</td></tr>`;
      });
      h += '</tbody></table>';
    }
    const boxes = r.boxes || [];
    if (boxes.length) {
      h += `<div class="sec-t">按箱取货 <span class="mx-sub">这单从哪几个箱里拿的货：箱号、柜号、批次、库位都在这</span></div>
        <table class="lines"><thead><tr><th>箱号</th><th>柜号</th><th>批次</th><th>库位</th>
        <th>SKU</th><th class="num">取货</th></tr></thead><tbody>`;
      boxes.forEach(b => {
        h += `<tr><td class="mono">${esc(b.supplier_box_no || b.barcode || ('#' + b.carton_id))}</td>
          <td>${esc(b.container_no || '-')}</td><td>${esc(b.lot_no || '-')}</td>
          <td>${esc(b.location || '-')}</td><td class="mono">${esc(b.sku || '')}</td>
          <td class="num">${num(b.qty)}</td></tr>`;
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
          <td>${esc(vasName(v))}</td>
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
          `<option value="${o.id}" ${String(o.id) === String(presetOrderId) ? 'selected' : ''}>${esc(o.no)} · ${esc(custLabel(o.customer) || '-')} · 未发 ${num(o.remaining)}</option>`).join('')}</select>
        <button class="btn-solid mini" data-v3="addorder">＋ 加一张出库单</button>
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
        cust: o.customer || '', cli: o.client || '', cli_po: o.client_po || '', cpo: o.customer_ref || '',
        lots: await lotOptions(i.product_id, i.sku),
        // 默认直接把「未发」填上：分批发运要的就是这个数，库存不足那部分系统按未发保留、
        // 在库列标红，不能再悄悄填 0 让人以为没地方填数量
        qty: i.remain || 0,
        on_hand: i.on_hand });
    }
    paintShipLines();
  }

  /* 发运前的复核页：把要发的每张出库单摊开，客户、品牌、本次件数、发完还剩多少，
     人点一次「以上无误」才真正扣库存 —— 车没来也照扣，否则别人同时做单会超发 */
  function reviewShip(ps) {
    const by = {};
    ps.forEach(p => {
      const k = p.order_id;
      const b = by[k] = by[k] || { no: p.order_no, cust: p.cust, cli: p.cli, cpo: p.cpo,
                                   cli_po: p.cli_po, qty: 0, remain: 0, plan: 0 };
      b.qty += Number(p.qty) || 0;
      b.remain += Number(p.remain) || 0;
    });
    const list = Object.values(by);
    const tot = list.reduce((a, b) => a + b.qty, 0);
    const box = D.getElementById('ship_review');
    const html = `<div class="sec-t">请核对：本次装车要发的出库单
        <span class="mx-sub">确认后立即扣库存，之后不能再改；库存不足的部分按未发留在原单</span></div>
      <div class="tablewrap"><table class="wt">
        <thead><tr><th>出库单</th><th>客户 CUSTOMER</th><th>品牌 CLIENT</th><th>客户 PO#</th>
          <th class="num">本次件数</th><th class="num">原单未发</th><th class="num">发完剩余</th></tr></thead>
        <tbody>${list.map(b => `<tr><td class="mono">${esc(b.no || '')}</td>
          <td>${esc(b.cust || '-')}</td><td>${esc(b.cli || '-')}</td><td>${esc(b.cpo || '-')}</td>
          <td class="num"><b>${num(b.qty)}</b></td><td class="num">${num(b.remain)}</td>
          <td class="num">${num(Math.max(0, b.remain - b.qty))}</td></tr>`).join('')}
          <tr class="tot"><td colspan="4">合计 ${list.length} 张单</td>
            <td class="num"><b>${num(tot)}</b></td><td class="num">${num(list.reduce((a, b) => a + b.remain, 0))}</td>
            <td class="num">${num(list.reduce((a, b) => a + Math.max(0, b.remain - b.qty), 0))}</td></tr>
        </tbody></table></div>
      <div class="note-warn">按实发扣库存：整车货未经确认离库的，只要点了确认就算出库，避免同一款被两张单同时发出去。</div>`;
    if (box) box.innerHTML = html; else {
      // 复核块挂在抽屉正文末尾、页脚按钮之前
      const d = D.createElement('div'); d.id = 'ship_review'; d.className = 'review-box';
      const foot = D.querySelector('#drawer .foot');
      const body = D.querySelector('#drawer .body');
      if (foot && foot.parentNode) foot.parentNode.insertBefore(d, foot);
      else if (body) body.appendChild(d);
      d.innerHTML = html;
    }
    const btn = D.querySelector("[data-v3='submitship']");
    if (btn) btn.textContent = '以上无误，确认发运（扣库存）';
    V3.sh.ok = true;
    const rv = D.getElementById('ship_review');
    if (rv && rv.scrollIntoView) rv.scrollIntoView({ block: 'center' });
    return false;
  }

  /* 发运明细按出库单分块往下排：一张单一块，块头显示单号、未发合计和「整单移除」，
     数量输入框保持在每一行右侧，输入后块小计与整车合计一起更新 */
  function paintShipLines() {
    const box = D.getElementById('s_lines');
    if (!box) return;
    const ps = V3.sh.picks;
    if (!ps.length) { box.innerHTML = '<div class="mx-hint">尚未添加明细。先在上面选一张出库单，点「＋ 加一张出库单」。</div>'; return; }
    const groups = [], map = {};
    ps.forEach((p, i) => {
      if (!map[p.order_id]) { map[p.order_id] = { id: p.order_id, no: p.order_no, rows: [] }; groups.push(map[p.order_id]); }
      map[p.order_id].rows.push({ p, i });
    });
    let tot = 0;
    ps.forEach(p => { tot += Number(p.qty) || 0; });
    let h = '<div class="ship-orders"><span class="added-lbl">本车已加 ' + groups.length + ' 张出库单</span>'
      + '<span class="added-tip">要再加一张：在上面下拉框选中另一张出库单，点「＋ 加一张出库单」。每行数量默认按未发填好，可手改。</span></div>';
    groups.forEach(g => {
      let sub = 0, remain = 0;
      g.rows.forEach(r => { sub += Number(r.p.qty) || 0; remain += Number(r.p.remain) || 0; });
      h += '<div class="ship-block" data-oid="' + esc(g.id) + '">'
        + '<div class="ship-block-h"><b class="mono">' + esc(g.no) + '</b>'
        + '<span class="mx-sub iv">未发 ' + num(remain) + ' 件 · 本车发 <i class="blk-tot">' + num(sub) + '</i> 件</span>'
        + '<button class="btn-dash mini" data-v3="delorder" data-id="' + esc(g.id) + '">✕ 整单移除</button></div>'
        + '<table class="lines"><thead><tr><th>SKU</th><th>品名</th><th>色 / 码</th>'
        + '<th>批次 Batch</th><th class="num">未发</th><th class="num">在库</th><th class="num">本次发</th><th></th></tr></thead><tbody>';
      g.rows.forEach(({ p, i }) => {
        const lotSel = (p.lots && p.lots.length)
          ? '<select class="sh-lot" data-i="' + i + '" style="min-width:150px">'
            + '<option value="0">最早的批次（系统按到货日先扣）</option>'
            + p.lots.map(l => '<option value="' + l.lot_id + '" ' + (String(l.lot_id) === String(p.lot_id) ? 'selected' : '') + '>'
              + esc(l.lot_no || '未分批次') + ' · ' + esc(l.location) + ' · ' + num(l.qty) + ' 件'
              + (l.supplier ? ' · ' + esc(l.supplier) : '') + '</option>').join('')
            + '</select>'
          : '<span class="sub">无批次</span>';
        h += '<tr><td class="mono">' + esc(p.sku) + '</td>'
          + '<td>' + esc(p.name || '-') + '</td>'
          + '<td>' + esc([p.color, p.size].filter(Boolean).join(' / ') || '-') + '</td>'
          + '<td>' + lotSel + '</td>'
          + '<td class="num">' + num(p.remain) + '</td>'
          + '<td class="num ' + (p.on_hand < p.qty ? 'warn' : '') + '">' + num(p.on_hand) + '</td>'
          + '<td class="num"><input type="number" min="0" step="1" class="sh-qty" data-i="' + i + '" value="' + p.qty + '" style="width:96px;font-weight:600;text-align:center" title="本次发多少件，可手改"></td>'
          + '<td><button class="xmini" data-v3="delpick" data-i="' + i + '">✕</button></td></tr>';
      });
      h += '</tbody></table></div>';
    });
    h += '<div class="ship-total"><span>整车合计</span><b id="s_tot">' + num(tot) + '</b> 件'
      + '<button class="btn-dash mini" data-v3="shfill" style="margin-left:12px">全部按未发填入</button></div>'
      + '<div class="mx-hint">批次由人工指定，默认取最早到货批次；客户指定厂号等情形在此改选。库存不足部分计入未发，不影响本张发运单确认。</div>';
    box.innerHTML = h;
    $$v('#s_lines .sh-qty').forEach(x => x.addEventListener('input', () => {
      const p = V3.sh.picks[Number(x.dataset.i)];
      p.qty = Math.max(0, Number(x.value) || 0);
      let t2 = 0;
      V3.sh.picks.forEach(q => { t2 += Number(q.qty) || 0; });
      const cell = D.getElementById('s_tot');
      if (cell) cell.textContent = num(t2);
      const blk = x.closest('.ship-block');
      if (blk) {
        const oid = blk.dataset.oid;
        let s2 = 0;
        V3.sh.picks.forEach(q => { if (String(q.order_id) === String(oid)) s2 += Number(q.qty) || 0; });
        const subEl = blk.querySelector('.blk-tot');
        if (subEl) subEl.textContent = num(s2);
      }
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
    paintMatrix, paintLines, paintAdded, stashMatrix, asnDetail, orderDetail, pageHome, pageAsn, pageOrder,
    drop, V3, spuOf, customers, clients, clientOpts, filterClientSelect, custLabel, reviewShip, locations, items, money, TRADE_CN, mxPicks, mxSum, palletMix, palletsFromBox, DIFFS, DIFF_CN, MODES, MODE_CN,
    stPill, inPill, v3Status, v3Prio, dueCell, custOpts, locOpts, today, sizeRank, SIZE_ORDER, toLb, toKg,
    supOpts, suppliers, lotOptions, ctrSuggest,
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
  const custLabel = U.custLabel;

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
      h += `<tr><td class="mono">${esc(r.no)}</td><td>${esc(custLabel(r.customer) || '-')}</td>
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
    openDrawer('客户订单导入（上传 Excel）', `
      <div class="field"><span>客户</span><select id="im_cust">${U.custOpts(cs)}</select></div>
      <div class="sec-t">第 1 步：上传客户订单文件 <i class="u no-i18n">Upload the customer file</i></div>
      <div class="sec-sub">一个文件对应一张出库单；表里给系统款号（SPU-1001）即可，颜色、尺码、数量按列读入，款号不用手打。也支持 .csv。</div>
      <div class="pick-row">
        <input type="file" id="im_file" accept=".xlsx,.xlsm,.csv,.txt" style="display:none">
        <button class="btn-solid mini" data-v3="imfile">📥 选择 Excel 文件</button>
        <span class="mx-sub" id="im_file_name"></span>
      </div>
      <div class="sec-t">或粘贴表格内容 <i class="u no-i18n">Or paste the sheet</i></div>
      <div class="sec-sub">支持自定义表头，可识别款号 / Item / 品名、Color、Size、Qty 等字段</div>
      <textarea id="im_text" class="ta" rows="8" placeholder="Item	Color	Size	Qty
SPU-1001-01	Black	M	10
Cotton Tee	Navy	L	5"></textarea>
      <div class="pick-row" style="margin-top:10px">
        <button class="btn-solid mini" data-v3="imread">读取并匹配</button>
        <a class="btn-ghost mini" href="/api/wms/import/template?kind=out" download>下载导入模板 CSV</a>
        <span class="mx-hint">颜色按填报原样保留，系统不作推断</span>
      </div>
      <div id="im_map"></div>
      <div id="im_rows"></div>`,
      `<button class="btn-ghost" data-v3="imback">返回明细</button>
       <button class="btn-green" data-v3="imapply">将识别结果加入明细</button>`);
    V3.im = { rows: [], mapping: {}, headers: [] };
    setTimeout(() => {
      const f = document.getElementById('im_file');
      if (f) f.onchange = () => uploadImport(f);
    }, 0);
  }

  /* 上传客户 Excel：转成制表符文本后走同一套解析匹配 */
  async function uploadImport(f) {
    const file = f && f.files && f.files[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      const r = await api('/api/wms/import/file', {
        method: 'POST', body: { filename: file.name, data_b64: btoa(bin) },
      });
      const d = r.data || {};
      const txt = d.text || '';
      const ta = document.getElementById('im_text');
      if (ta) ta.value = txt;
      const lab = document.getElementById('im_file_name');
      if (lab) lab.textContent = file.name + ' · ' + num(d.rows || 0) + ' 行';
      if (!txt.trim()) return toast('这个文件里没读到数据行', 'err');
      await previewImport(txt);
      toast('已读入 ' + num((V3.im.rows || []).length) + ' 行，核对匹配结果后点「将识别结果加入明细」');
    } catch (e) {
      toast(e.message || '文件解析失败', 'err');
    }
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
        <span class="mx-sub iv">合计 ${num(st.qty || 0)} 件</span>
        ${(st.none || st.fuzzy) ? `<button class="btn-dash mini" data-v3="imreport">⤓ 下载错误行报告</button>` : ''}</div>
      <table class="lines"><thead><tr><th>客户原文</th><th>数量</th><th>匹配到</th><th>处理</th></tr></thead><tbody>`;
    rows.forEach((r, i) => {
      const cls = r.match === 'ok' || r.match === 'alias' ? 'ok' : (r.match === 'fuzzy' ? 'fuzzy' : 'none');
      h += `<tr class="imp-${cls}"><td>${esc(r.raw_text || '')}
          <div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num"><input type="number" min="0" class="im-qty" data-i="${i}" value="${r.qty || 0}" style="width:70px"></td>
        <td>${r.sku ? `<b class="mono">${esc(r.sku)}</b> <span class="sub">${esc(r.name || '')}</span>
            <div class="sub">匹配依据：${esc({ sku: '款号命中', alias: '客户别名记忆', 'style+color+size': '款号+色+码',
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
        { t: '客户', k: 'customer', render: r => esc(custLabel(r.customer) || '-') },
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
        <div class="field"><span>净重 (lbs)</span><input id="ie_nw" type="number" step="0.01" value="${it.net_weight == null ? '' : toLb(it.net_weight)}"></div>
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
        <div class="field"><span>单箱净重 (lbs)</span><input id="ie_cnw" type="number" step="0.01" value="${it.ctn_nw ? toLb(it.ctn_nw) : ''}"></div>
        <div class="field"><span>单箱毛重 (lbs)</span><input id="ie_cgw" type="number" step="0.01" value="${it.ctn_gw ? toLb(it.ctn_gw) : ''}"></div>
      </div>
      <div class="sec-t">库位（在库 ${num(it.on_hand)} 件 · 当前 ${esc(it.locations || '-')}）</div>
      <div class="f2">
        <div class="field"><span>从库位</span><select id="ie_from">${locOpts(allLocs, locOne.location || '')}</select></div>
        <div class="field"><span>移到库位</span><select id="ie_to">${locOpts(allLocs, locOne.location || '')}</select></div>
        <div class="field"><span>移库数量</span><input id="ie_moveqty" type="number" min="0" value="${locOne.qty || 0}"></div>
      </div>
      <div class="hd-note">移库在「从」「到」不同且数量大于 0 时执行；仅改资料时无需填写移库数量。</div>`,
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
        <div class="field"><span>入库库位 <i class="u no-i18n">Lot</i></span><select id="in_loc">${locOpts(locs, '')}</select></div>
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

  /* ---------------- 品牌 CLIENTS（最终收货方，挂在客户集团下） ---------------- */
  async function pageClient() {
    const [list, cs] = await Promise.all([U.clients(), U.customers()]);
    const q = S.q.client || {};
    const kw = (q.kw || '').toLowerCase();
    const rows = (list || []).filter(c => {
      if (kw && ![c.code, c.name, c.customer, c.contact_name, c.phone].join(' ').toLowerCase().includes(kw)) return false;
      if (q.customer && (c.customer || '') !== q.customer) return false;
      return true;
    });
    let h = head('👥 品牌 <span class="mx-sub">最终收货的品牌，挂在客户（集团）之下；出库单选品牌与品牌单号</span>',
      `${isRO() ? '' : `<button class="btn-solid" data-v3="clientnew">＋ 新建品牌</button>`}`);
    h += filterBar([
      fText('品牌 / 编号 / 联系人', 'kw', '模糊搜索', 220),
      fSel('客户（集团）', 'customer', ['- 全部 -', ...cs.map(c => c.name)]),
    ], 'client');
    h += table({
      id: 'client', rows, key: 'id',
      cols: [
        { t: '编号', k: 'code', render: r => `<span class="mono">${esc(r.code || '')}</span>` },
        { t: '品牌名称', k: 'name', render: r => `<b>${esc(r.name || '')}</b>` },
        { t: '客户（集团）', k: 'customer', render: r => esc(r.customer || '-') },
        { t: '收货地址', k: 'address', render: r => `<span class="sub">${esc(r.address || '-')}</span>` },
        { t: '联系人', k: 'contact_name', render: r => esc(r.contact_name || '-') },
        { t: '电话', k: 'phone', render: r => esc(r.phone || '-') },
        { t: '未发出库', k: 'open_qty', cls: 'num', render: r => num(r.open_qty || 0) },
        { t: '状态', k: 'status', render: r => (r.status === 'inactive'
            ? '<span class="pill grey">已停用</span>' : '<span class="pill green">合作中</span>') },
      ],
      actions: r => `${isRO() ? '' : `<button class="btn-dash mini" data-v3="clientedit" data-id="${r.id}">编辑</button>`}`,
    });
    return h;
  }

  async function openClient(row) {
    const cs = await U.customers();
    const c = row || {};
    const v = k => esc(c[k] || '');
    openDrawer(row ? '编辑品牌' : '新建品牌', `
      <div class="f2">
        <div class="field"><span>客户（集团） *</span><select id="cl_cust">${
          ['<option value="">— 选择 —</option>'].concat(cs.map(x =>
            `<option value="${x.id}" ${String(x.id) === String(c.customer_id) ? 'selected' : ''}>${esc(x.name)}</option>`)).join('')
        }</select></div>
        <div class="field"><span>品牌名称 *</span><input id="cl_name" placeholder="例如：RAINBOW APPAREL" value="${v('name')}"></div>
        <div class="field"><span>品牌代码</span><input id="cl_code" placeholder="留空自动生成 CL-001" value="${v('code')}"></div>
        <div class="field"><span>联系人</span><input id="cl_contact" placeholder="Jennifer Wu" value="${v('contact_name')}"></div>
        <div class="field"><span>电话</span><input id="cl_phone" placeholder="626-555-0134" value="${v('phone')}"></div>
        <div class="field"><span>邮箱</span><input id="cl_email" placeholder="name@brand.com" value="${v('email')}"></div>
        <div class="field" style="grid-column:1/-1"><span>收货地址</span><input id="cl_addr" placeholder="18300 San Jose Ave, City of Industry, CA 91748" value="${v('address')}"></div>
        <div class="field"><span>状态</span><select id="cl_status">
          <option value="active"${!row || c.status !== 'inactive' ? ' selected' : ''}>合作中</option>
          <option value="inactive"${row && c.status === 'inactive' ? ' selected' : ''}>已停用</option></select></div>
      </div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="clientsave" data-id="${row ? row.id : ''}">保存</button>`);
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
    const T = (a, b) => ((localStorage.getItem('wms_lang') || 'zh') === 'en' ? b : a);
    const d = (await api('/api/wms/lots')).data || [];
    const q = S.q.lot || {};
    const kw = (q.kw || '').toLowerCase();
    const rows = d.filter(r => !kw || [r.no, r.invoice_no, r.container_no, r.supplier, r.customer]
      .join(' ').toLowerCase().includes(kw));
    let h = head('🎫 来货批次 <span class="mx-sub">一张供应商 Invoice 对应一个批次；可追溯该批的库位分布、出库与库存动作</span>',
      `<button class="btn-ghost" data-v3="refresh">⟳ ${T('刷新', 'REFRESH')}</button>`);
    h += filterBar([fText('批次号 / 发票号 / 柜号 / 供应商', 'kw', '模糊搜索', 280)], 'lot');
    h += table({
      id: 'lot', rows, key: 'id',
      cols: [
        { t: '批次号', k: 'no', render: r => `<b class="mono">${esc(r.no || '')}</b>` },
        { t: '供应商', k: 'supplier', render: r => esc(r.supplier || '未建档') },
        { t: '客户', k: 'customer', render: r => esc(custLabel(r.customer) || '-') },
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
        <td>${esc(custLabel(x.customer) || '-')}</td><td>${esc(x.ship_date || '-')}</td><td class="r">${num(x.qty)}</td>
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
    const cl = (S.q.invlot || {}).color || '';
    const rows = (await api('/api/wms/inventory/by-lot?q=' + encodeURIComponent(kw)
      + (cl ? '&color=' + encodeURIComponent(cl) : ''))).data || [];
    const colors = Array.from(new Set(rows.map(r => r.color).filter(Boolean))).sort();
    let h = head('📦 批次库存 <span class="mx-sub">同一款不同批次分列；出库按批次指定发货</span>',
      `<button class="btn-o" data-v3="opening">⬆ 期初库存导入</button>
       <button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>`);
    h += filterBar([
      fText('款号 / 批次号 / 库位', 'kw', '模糊搜索', 240),
      fSel('颜色 COLOR', 'color', ['- 全部 -', ...colors]),
    ], 'invlot');
    h += table({
      id: 'invlot', rows, key: 'lot_id',
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<b class="mono">${esc(r.sku || '')}</b>` },
        { t: '品名', k: 'name', render: r => esc(r.name || '') },
        { t: '颜色 / 尺码', k: 'color', render: r => esc([r.color, r.size].filter(Boolean).join(' / ') || '-') },
        { t: '批次号', k: 'lot_no', render: r => (r.lot_no ? `<span class="mono">${esc(r.lot_no)}</span>` : '<span class="sub">历史/未分批次</span>') },
        { t: '供应商', k: 'supplier', render: r => esc(r.supplier || '-') },
        { t: '到货日', k: 'arrived_date', render: r => esc(r.arrived_date || '-') },
        { t: '柜号', k: 'container_no', render: r => `<span class="mono">${esc(r.container_no || '-')}</span>` },
        { t: '通道 AISLE', k: 'aisle', render: r => `<b>${esc(r.aisle || '-')}</b>` },
        { t: '货位 SPOT', k: 'spot', render: r => esc(r.spot || '-') },
        { t: '库位 Lot', k: 'location', render: r => `<span class="mono">${esc(r.location || '')}</span>` },
        { t: '件数', k: 'qty', render: r => `<b>${num(r.qty || 0)}</b>` },
        { t: '箱数', k: 'cartons', render: r => Math.ceil((r.qty || 0) / 24) },
      ],
      actions: r => (r.lot_id ? `<button class="chev" data-v3="lotopen" data-id="${r.lot_id}">›</button>` : ''),
    });
    return h;
  }

  function openOpening() {
    U.openDrawer('期初库存导入（老系统余额转进来）', `
      <div class="mx-hint">一行一件货：<b>款号、批次号（原 Invoice 号）、库位、数量</b>；库位留空时入默认库位。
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
  /* ================================================================
     使用指南（英文版）：en 模式直接渲染这份，不走逐句替换
     ================================================================ */
  function pageGuideEn() {
    const h3 = (t, en) => '<h3 class="hd-h3">' + t + ' <span class="hd-en">' + en + '</span></h3>';
    const row = (a, b, c) => '<tr><td class="hd-mod">' + a + '</td><td>' + b + '</td><td class="hd-dim">' + c + '</td></tr>';
    const howto = (id, title, what, steps, result, note) => `
      <div class="hd-sec" id="hd-${id}">
        <h4 class="hd-h4">${title}</h4>
        <p class="hd-what">${what}</p>
        <ol class="hd-steps">${steps.map(x => `<li>${x}</li>`).join('')}</ol>
        ${result ? `<p class="hd-res"><b>Result: </b>${result}</p>` : ''}
        ${note ? `<div class="hd-note">${note}</div>` : ''}
      </div>`;
    const faq = (q, a) => `<div class="hd-faq"><p class="hd-q">${q}</p><p class="hd-a">${a}</p></div>`;

    let h = head('📖 User Guide <span class="mx-sub">Warehouse operations manual</span>',
      `<button class="btn-o" onclick="window.print()">🖨 Print</button>`);

    h += `<div class="hdoc">
      ${h3('Overview', 'Product')}
      <p class="hd-lede">Cloud WMS runs receiving, putaway, outbound, shipping and storage billing for apparel transload warehouses. Every document from container receipt through final clearance is entered or imported here, and stock updates with it, so no parallel spreadsheet is needed.</p>
      <table class="hd-tb">
        <thead><tr><th style="width:22%">Item</th><th style="width:24%">Detail</th><th>Key points</th></tr></thead>
        <tbody>
          ${row('Roles', 'Admin, Operator, Finance', 'Finance is read-only: can view and export, cannot change documents')}
          ${row('Scope', 'Container receipt through batch clearance', 'Documents are built from the customer Invoice and Packing List')}
          ${row('Units', 'Cartons, inches, pounds, CBM', 'Volume is calculated from cartons × carton dimensions and can be edited')}
          ${row('Time zone', 'Los Angeles time (PT)', 'Document times, stock movements and exports are recorded in PT; the header shows PT')}
          ${row('Retention', '3 to 5 years', 'Documents and stock movements are kept 3 to 5 years; capacity is sized for 5 years (about 5 million rows), with no automatic purge')}
        </tbody>
      </table>

      ${h3('Modules', 'Functions')}
      <table class="hd-tb">
        <thead><tr><th style="width:20%">Module</th><th style="width:34%">Function</th><th>Used for</th></tr></thead>
        <tbody>
          ${row('Master data', 'Customers, vendors, locations, styles', 'Called directly when building documents, no retyping')}
          ${row('Inbound', 'ASN, lots, stock by lot', 'Receive against a vendor Invoice; record actual cartons and weight')}
          ${row('Inventory', 'Inventory query, stock by lot, stock transfer, opening balance', 'On-hand quantity and lot by style × location; transfer whole or partial quantities')}
          ${row('Outbound', 'Outbound orders, shipments', 'Build to the customer order; ship against a designated lot')}
          ${row('Value-added', 'Re-tag, re-pack, relabel, open-box inspection', 'Attached to an outbound order and completed with that shipment')}
          ${row('Settlement', 'Storage fees, export history', 'Charge storage per batch; export selected columns, CSV or Excel, detail or summary, generated in the background')}
          ${row('System', 'Users, audit log, recycle bin', 'Deleted customers and locations can be restored; every change is logged')}
        </tbody>
      </table>

      ${h3('Workflow', 'End to end')}
      <p class="hd-lede">A shipment is handled in the following order. Steps that are not adjacent can be done by different people.</p>
      <div class="step"><b>1</b><div><b>Create the customer and the style</b><br><i>Master data → Customers, Master data → Items</i></div></div>
      <div class="step"><b>2</b><div><b>Receive the cargo</b><br><i>Inbound → Inbound Orders, built from the vendor Invoice with actual received data</i></div></div>
      <div class="step"><b>3</b><div><b>Put away</b><br><i>Print the putaway sheet and correct the location on the inbound order</i></div></div>
      <div class="step"><b>4</b><div><b>Build the outbound order</b><br><i>Outbound → Outbound Orders; a customer Excel file can be pasted in</i></div></div>
      <div class="step"><b>5</b><div><b>Value-added work if required</b><br><i>Value-Added, opened before picking when tags or packing change</i></div></div>
      <div class="step"><b>6</b><div><b>Ship</b><br><i>Ship from the outbound order line; enter container, seal and mode, then confirm to deduct stock</i></div></div>
      <div class="step"><b>7</b><div><b>Bill</b><br><i>Settlement, once the batch is fully cleared</i></div></div>

      ${h3('How-to', 'Step by step')}
      ${howto('setup', 'Create customers and styles',
        'Documents take customers and styles from master data. Create them before the first order and every later document just selects them.',
        ['Go to <b>Master data → Customers</b>, click <b>New</b>, enter name, contact, address and default receiving site.',
         'Go to <b>Master data → Items</b>, click <b>New Style</b>, enter the style code and name.',
         'Enter colors and sizes in the same window as comma-separated lists, for example <b>Black,White</b> and <b>S, M, L, XL</b>; saving builds the color × size matrix.'],
        'Customers and styles appear in the dropdowns and search boxes when you build a document.',
        'Keep style names exactly as they appear on the customer Invoice; import matching is more accurate.')}

      ${howto('client', 'Clients (brands) under a customer',
        'A customer is the trading group you invoice. Each group has one or more receiving brands; a brand is the CLIENT that the goods finally go to.',
        ['Go to <b>Master data → Clients</b> and click <b>New</b>.',
         'Pick the <b>customer</b> (the group) it belongs to, then enter the client code, brand name, receiving address, contact, email and phone.',
         'On an outbound order, choose the <b>CLIENT</b> after the customer (the list only shows that customer\'s brands) and enter <b>CLIENT PO#</b> when the brand issues its own purchase order.',
         'Filter outbound orders, inventory and shipments by CLIENT; Pick Ticket and Packing List print both CLIENT and CLIENT PO# next to the customer.'],
        'A customer can have many clients. Stock is still owned by the customer; the client only decides where the goods are shipped and whose PO number is printed.',
        'Deleting a client keeps its historical orders; the client is hidden from new documents but old documents still print its name.')}

      ${howto('in', 'Receive cargo',
        'Records one shipment: one lot per vendor Invoice, with actual cartons and quantities; stock is posted on submit.',
        ['Go to <b>Inbound → Inbound Orders</b> and click <b>New Inbound Order</b>.',
         'Select customer and vendor; enter invoice number, container, B/L and arrival date. The lot number defaults to the invoice number and can be changed.',
         'In <b>Received cargo</b>, enter actual cartons, carton L/W/H in inches and gross weight in pounds; volume is calculated from cartons and dimensions and can be edited.',
         'Type a style code and click <b>Load style</b>, then enter quantities in the matrix by color × size; a customer Excel file can also be pasted in.',
         'Click <b>Create & receive</b> and check the confirmation page before submitting.'],
        'Stock posts immediately and a batch is created; see <b>Inbound → Batches</b>.',
        'Discrepancies post at actual quantity: only lines marked <b>Received</b> enter stock. Lines marked <b>Pending customer</b> or <b>Rejected</b> record the difference without consuming available stock; release or reject them later on the same inbound order.')}

      ${howto('put', 'Putaway and locations',
        'Records which location the received goods were put in, and carries that location onto the documents.',
        ['Open the inbound order and print the <b>putaway sheet</b>.',
         'Put the goods away style by style and change the location on each line to the actual one.',
         'To add or rename a location, use <b>Master data → Locations</b>; renaming does not break historical documents.'],
        'Lot labels print the lot code and a QR code only; scanning shows what is stored in that lot.')}

      ${howto('move', 'Stock transfer',
        'Moves goods from one location to another: rack changes, freeing a location, or splitting by customer.',
        ['Open <b>Inventory → Stock transfer</b>; the list shows on-hand quantity by style × location.',
         'Tick the rows to move. Whole rows keep their full quantity; for a partial move, change the <b>Move qty</b>.',
         'Select the target location at the top and click <b>Execute transfer</b>.',
         'Check the result in <b>Transfers in the last 30 days</b> on the same page, or in <b>Inventory → Inventory Log</b> by SKU.'],
        'Total on-hand does not change, only its distribution across locations; each transfer writes one outbound and one inbound movement with the operator recorded.',
        'A transfer does not change lot ownership. Goods in a location that is frozen by a stocktake cannot be moved.')}

      ${howto('out', 'Create an outbound order',
        'Records a customer order. Stock is not validated, so an order can be built even when stock is short.',
        ['Go to <b>Outbound → Outbound Orders</b> and click <b>New Outbound Order</b>.',
         'Select the customer and enter customer reference, due date, destination, ship-to address, contact and phone; set the priority to urgent or critical when it needs to go first.',
         'Load the styles and enter quantities in the matrix, or paste the customer Excel file; the system matches on style, color and size.',
         'In <b>Shipping quantities</b>, enter cartons, gross weight in pounds and carton L/W/H in inches. Volume is calculated from cartons × dimensions; pallets are estimated for a 48 × 40 inch pallet at a loading height of 80 or 64 inches and can be edited.',
         'Check the lines and click <b>Create outbound order</b>.'],
        'The order appears with priority ordering; lines short of stock are flagged as shortages and do not block the order. The ship-to address is saved as a snapshot, so later edits to the customer record do not change historical documents. Cartons, weight, volume and pallets are stored on the order and printed on the Pick Ticket.')}

      ${howto('vas', 'Value-added tickets',
        'Records work the customer requires before shipping: re-tagging, re-packing, relabeling, open-box inspection.',
        ['Go to <b>Value-Added</b> and click <b>New ticket</b>.',
         'Select the outbound order and SKU, then enter quantity and work instructions.',
         'When the work is done, open the ticket and click <b>Complete</b>; if goods are defective, record which location to deduct from and which defect location to book into.'],
        'Open tickets appear on the outbound order and the shipping confirmation prompts the quantity.')}

      ${howto('ship', 'Staging and shipping',
        'Staging marks an order as ready for pickup; shipping records the actual loading, deducts stock at the shipped quantity and keeps one date line per departure. One shipment can carry several outbound orders from the same truckload.',
        ['Optional: on the outbound order click <b>Pack</b> when the goods are picked and staged. The order shows <b>PACKED</b> and can be unpacked again.',
         'Open the outbound order and click <b>Ship</b>, or go to <b>Outbound → Shipments</b> and add several outbound orders to the same shipment.',
         'Enter the ship date (required, one date per departure), carrier, container and seal; pick the lot manually for each line — the system does not pick a lot for you.',
         'The default shipped quantity is what is still open on the order and can be lowered. The <b>review</b> table shows order, client, CLIENT PO#, this shipment, remaining and total — check it, then click <b>Confirm (deduct stock)</b>; a second click posts it.'],
        'Stock is deducted immediately at the shipped quantity, so nobody can oversell the same style while the truck is still on its way. If an order cannot be fully covered, what is available ships first and the shortage is written into the shipment remark as a separate note line, leaving the rest open on the order.',
        'There is no draft state: creating a shipment posts it. If the shipment covers several customers the shipment header leaves the customer blank and each line keeps its own.')}

      ${howto('ctr', 'Container lookup and picking by container',
        'When the customer gives one or several container numbers, this page shows where each container currently sits and which styles are still inside it — no need to scan the whole inventory.',
        ['Go to <b>Inventory → Container Lookup</b>.',
         'Enter one or several container numbers separated by a comma or a space, then click <b>Search</b>.',
         'Each container is listed with its own locations (LOT · AISLE/SPOT · PCS · STYLES); click <b>Filter this container</b> to work on one container only.',
         'Narrow the style list with <b>STYLE / COLOR</b>; the counter shows how many rows and how many pieces are left in the filtered view.',
         'To build an outbound order the same way: <b>Outbound → New Outbound Order</b>, enter the container number in <b>Container</b> next to <b>Find styles by container</b>, pick a style from the list and fill quantities in the matrix.'],
        'Only lots received with a container number can be traced by container; legacy stock recorded before lot tracking is not attributed to any container. Container lookup shows stock on hand only — shipped goods disappear from the list.',
        'The container number entered here is written onto the outbound order, so Pick Ticket and Packing List carry the same container as the customer’s instruction.')}

      ${howto('bill', 'Storage billing',
        'Charges storage per batch. The amount is entered at receiving and settles when the batch is fully cleared.',
        ['When creating the inbound order, enter the batch amount in <b>Storage fee (USD)</b> and describe the basis in <b>Fee note</b>.',
         'Open <b>Settlement</b> to see receivables this month and open batches.',
         'Once the batch is fully cleared, the fee becomes receivable this month.'],
        'An open batch is not billed; a single remaining piece is still charged the original amount. There is no free period.')}

      ${howto('restore', 'Restore deleted customers and locations',
        'Recovers a customer or location deleted by mistake. Deletion only sets a flag; historical documents and stock records are unaffected.',
        ['Go to <b>System → Recycle bin</b> and browse by deletion time.',
         'Click <b>Restore</b> on the target row and confirm.'],
        'The record returns to the customer or location list and can be selected again immediately.',
        'Documents such as inbound and outbound orders do not go to the recycle bin: use <b>Void</b>. A voided document remains searchable and stock is reversed as an actual return.')}

      ${h3('FAQ', 'Common questions')}
      ${faq('Received quantity does not match the customer document. Which quantity posts?', 'Actual received quantity. Whatever was counted posts, and the difference is recorded as short shipment, overage, carton damage, wrong color or wrong size. The system never inflates stock to match paper.')}
      ${faq('Does a line pending customer confirmation count as available stock?', 'No. It is recorded, but cannot be used, allocated or picked. Stock posts when the customer confirms and you release the line; rejecting the line closes it.')}
      ${faq('Can an outbound order be created when stock is short?', 'Yes. Creating an order does not validate stock. Shipping deducts only what can actually ship and the balance stays on the order.')}
      ${faq('Does outbound pick lots first-in-first-out automatically?', 'No. The lot is chosen manually and only that lot is deducted. If it is short the line is flagged as a short shipment and no other lot is borrowed.')}
      ${faq('How are pallets calculated?', 'By carton footprint: for a 48 × 40 inch pallet the system works out how many cartons fit per layer, multiplies by the layers allowed by the loading height (80 inches by default, 64 inches optional), and rounds the total cartons up to whole pallets. It appears as soon as cartons and dimensions are entered; if the actual build differs, just change the number.')}
      ${faq('The customer emailed that the goods have shipped. Do I need to do anything?', 'No. The flow starts at container receipt; customer emails are not an input to the system.')}
      ${faq('Where are carton markings, whole-carton scanning and in-transit tracking?', 'This release does not include them and has no entry point for them.')}
      ${faq('First time here. Where do I start?', 'The home page shows a four-step guide: create customers and styles → receive an inbound order → create an outbound order → ship and settle. It stops appearing after you click Got it, and you can reopen this manual under Help.')}
      ${faq('Does a transfer change lot ownership?', 'No. A transfer only changes where the goods sit; lot ownership and total on-hand stay the same, and the log shows one outbound and one inbound movement per transfer.')}
      ${faq('Some rows cannot be matched when pasting an import. What now?', 'Step 3 has a Download error report link in the top right. The report lists each Excel row with the reason, the original text and candidate styles; correct those rows in the customer file and paste again.')}
      ${faq('Can an export contain only a few columns?', 'Yes. In New Export the column list is fully selected by default; clear the ones you do not want. Switch the view to Summary when you need aggregates.')}
      ${faq('Where do I find export files?', 'Under Settlement → Export history, where each file can be downloaded again. Stock, stock movements, outbound orders, inbound orders, QC records, defect stock and settlement data can all be exported.')}
      ${faq('How do I restore a customer or location deleted by mistake?', 'Use System → Recycle bin and click Restore. Historical documents are unaffected.')}
      ${faq('How do I restore a deleted document?', 'Documents cannot be deleted, only voided. A voided document stays searchable and stock is reversed as an actual return; if historical data must be restored, an administrator restores it from the server backup.')}

      ${h3('Exports and retention', 'Data out')}
      <p class="hd-lede">Documents and stock movements are kept in the system for 3 to 5 years and are not purged automatically. Export anything that must be archived or handed to a customer or to finance from the locations below.</p>
      <table class="hd-tb">
        <thead><tr><th style="width:26%">Where</th><th style="width:28%">What you can export</th><th>Notes</th></tr></thead>
        <tbody>
          ${row('Settlement → Export history', 'Stock, stock movements, outbound orders, inbound orders, QC records, defect stock, storage fees, monthly settlement',
                'New Export lets you pick data type, format (CSV or Excel), view (detail or summary) and the columns to include, plus date range, location and style filters. Files are generated in the background and downloaded automatically; past files can be downloaded again.')}
          ${row('Settlement → Storage billing', 'Storage fee detail for the month', 'Use Export CSV in the top right for the selected month')}
          ${row('Inventory → Inventory query', 'On-hand detail', 'Use Export in the top right to generate a CSV of all on-hand records')}
        </tbody>
      </table>
      <div class="hd-note">CSV files are UTF-8 and open directly in Excel; the Excel format is a standard workbook with the header row frozen for filtering. The CSV header records export type, filters, row count, operator and time. Files are also stored in the exports directory on the server.</div>

      ${h3('Limits', 'Constraints')}
      <ul class="hd-li">
        <li>Original Excel files, Invoices and images are not stored; only the documents and movements entered from them. Archive the originals yourself.</li>
        <li>Deleted customers and locations can be restored from <b>System → Recycle bin</b>; documents cannot be deleted, only voided, and voiding does not roll back confirmed stock.</li>
        <li>The server backs up the database and code daily at 03:30, keeping the last 14 copies under /root/wms-backups; restoration is performed by an administrator.</li>
        <li>Storage fee amounts are entered manually; the system does not derive them from a rate table.</li>
        <li>Exports support selected columns, CSV or Excel, and detail or summary. Summary dimensions are fixed per data type (stock by style, movements by style and direction, outbound by customer and status, inbound by customer, defect stock by type).</li>
        <li>Large exports are generated in the background so you can keep working; pick them up under <b>Settlement → Export history</b>.</li>
      </ul>
    </div>`;
    return h;
  }

  function pageGuide() {
    if ((localStorage.getItem('wms_lang') || 'zh') === 'en') return pageGuideEn();
    const step = (n, t, d) => `<div class="step"><b>${n}</b><div><b>${t}</b><br><i>${d}</i></div></div>`;
    const qa = (q, a) => `<div class="qa"><b>${q}</b><br>${a}</div>`;
    let h = head('📖 使用指南 <span class="mx-sub">User Guide · 仓储作业说明</span>',
      `<button class="btn-o" onclick="window.print()">🖨 Print · 打印</button>`);

    const mod = (name, use, detail) => `<tr>
        <td class="hd-mod">${name}</td>
        <td>${use}</td>
        <td class="hd-dim">${detail}</td></tr>`;

    // 操作指引块：说明 / 步骤 / 结果 / 提示
    const howto = (id, title, en, what, steps, result, note) => `
      <div class="hd-sec" id="hd-${id}">
        <h4 class="hd-h4">${title} <span class="hd-en">${en}</span></h4>
        <p class="hd-what">${what}</p>
        <ol class="hd-steps">${steps.map((x, i) => `<li>${x}</li>`).join('')}</ol>
        ${result ? `<p class="hd-res"><b>结果：</b>${result}</p>` : ''}
        ${note ? `<div class="hd-note">${note}</div>` : ''}
      </div>`;

    const faq = (q, a) => `<div class="hd-faq"><p class="hd-q">${q}</p><p class="hd-a">${a}</p></div>`;

    h += `<div class="hdoc">

      <h3 class="hd-h3">产品概述 <span class="hd-en">Overview</span></h3>
      <p class="hd-lede">云仓 WMS 用于管理服装外贸中转仓的收货、上架、出库、发运与仓储费结算。一批货从收柜到出清的全部单据在系统内录入或导入，库存随之更新，不再另记表格。</p>
      <p class="hd-lede en-sub">A warehouse management system for apparel transload warehouses: receiving, putaway, outbound, shipping and storage billing.</p>
      <table class="hd-tb">
        <thead><tr><th style="width:22%">项目</th><th style="width:24%">说明</th><th>使用要点</th></tr></thead>
        <tbody>
          <tr><td class="hd-mod">账号角色</td><td>管理员、操作员、财务</td><td class="hd-dim">财务为只读，可查看与导出，不能修改单据</td></tr>
          <tr><td class="hd-mod">作业范围</td><td>收柜入库至批次出清</td><td class="hd-dim">以客户 Invoice 与 Packing List 为原始依据建单</td></tr>
          <tr><td class="hd-mod">计量单位</td><td>箱、英寸、磅、CBM</td><td class="hd-dim">体积按箱数 × 外箱长宽高自动推算，可手改</td></tr>
          <tr><td class="hd-mod">业务时区</td><td>洛杉矶时间 PT</td><td class="hd-dim">单据时间、流水与导出文件均按 PT 记录，顶栏显示 PT</td></tr>
          <tr><td class="hd-mod">数据留存</td><td>3 至 5 年</td><td class="hd-dim">单据与库存流水保存 3 至 5 年，容量按 5 年设计（约 500 万行），期内不自动清理</td></tr>
        </tbody>
      </table>

      <h3 class="hd-h3">功能模块 <span class="hd-en">Modules</span></h3>
      <table class="hd-tb">
        <thead><tr><th style="width:20%">模块</th><th style="width:34%">功能</th><th>用途</th></tr></thead>
        <tbody>
          ${mod('主数据', '客户、供应商、库位、商品', '录入单据时直接调用，不必重复填写')}
          ${mod('入库', '入库单、来货批次、批次库存', '按供应商 Invoice 分批收货，记录实收箱数与重量')}
          ${mod('库存', '库存查询、批次库存、移库、期初导入', '按款 × 库位查看在库数量与所属批次；移库支持整批或部分搬运')}
          ${mod('出库', '出库单、发运单', '按客户订单建单，按批次指定发货')}
          ${mod('增值服务', '换吊牌、换包装、重贴标、开箱检验', '挂在出库单上，随该批发运完成')}
          ${mod('结算', '仓储费、导出记录', '按批次计收仓储费；导出可选列、CSV 或 Excel、明细或汇总，后台生成后下载')}
          ${mod('系统', '用户、操作日志、回收站', '删除的客户与库位可恢复；操作留痕')}
        </tbody>
      </table>

      <h3 class="hd-h3">作业流程 <span class="hd-en">Workflow</span></h3>
      <p class="hd-lede">一票货从进仓到出清，按下面的顺序操作。不相邻的步骤可以分别由不同的人执行。</p>
      <ol class="hd-steps wide">
        <li>在<b>主数据</b>里建立客户与款号。</li>
        <li>货到仓，在<b>入库 → 入库单</b>按供应商 Invoice 建单，同时录入实收数据。</li>
        <li>打印<b>上架单</b>上架，回到入库单把库位改为实际货位。</li>
        <li>客户下单，在<b>出库 → 出库单</b>建单，客户 Excel 用<b>导入客户 Excel</b> 上传自动填单。</li>
        <li>有换吊牌、换包装等作业，先在<b>增值服务</b>开工单。</li>
        <li>出库单行尾点<b>发运</b>，登记柜号、封条与运输方式，确认后扣库存。</li>
        <li>批次出清后在<b>结算</b>核对仓储费。</li>
      </ol>

      <h3 class="hd-h3">操作指引 <span class="hd-en">How to</span></h3>

      ${howto('cust', '建立客户与款号', 'Create customers and styles',
        '单据里的客户与款号取自主数据。首次合作时先建档，后续建单直接选择。',
        ['选择<b>主数据 → 客户</b>，点击<b>新建</b>，填写名称、联系人、地址与默认收货地。',
         '选择<b>主数据 → 商品</b>，点击<b>新建款号</b>，填写款号与款名。',
         '在同一窗口按「颜色,尺码」格式填写，例如 <b>黑 Black,白 White</b> 与 <b>S,M,L,XL</b>，保存后生成颜色 × 尺码矩阵。'],
        '新建单据时，客户与款号出现在下拉框与搜索框里。',
        '款号名称建议与客户 Invoice 上的写法一致，导入时匹配更准确。')}

      ${howto('in', '收货入库', 'Receive cargo',
        '用于登记一票到货：按供应商 Invoice 建立一个批次，录入实收箱数与实收数量，提交后库存入账。',
        ['选择<b>入库 → 入库单</b>，点击<b>新建入库单</b>。',
         '选择客户与供应商；填写发票号、柜号、B/L、到货日。批次号默认取发票号，可改。',
         '在<b>实收到货</b>区填写实收箱数、外箱长宽高（英寸）、毛重（磅），体积按箱数与尺寸自动算出，可手改。',
         '输入款号并点击<b>载入款式</b>，在矩阵里按颜色 × 尺码填数量；也可用<b>导入客户 Excel</b> 上传客户文件，系统自动填矩阵。',
         '点击<b>建单并入库</b>，核对确认页后提交。'],
        '库存立即入账，同时生成一个来货批次，可在<b>入库 → 来货批次</b>查看。',
        '差异按实收入账：只有「已入库」行计入库存；「待客户确认」「已拒收」只登记数量与差异类型，不占用可用库存，客户确认后在该入库单点「放行」或「拒收」。')}

      ${howto('put', '上架与库位', 'Putaway',
        '用于把入库的货放到具体货位，并把货位记录到单据上。',
        ['打开该入库单，点击<b>上架单</b>打印。',
         '按上架单逐款上架，把行上的库位改为实际货位。',
         '需要新增或改名库位时，在<b>主数据 → 库位</b>操作；改名不影响历史单据。'],
        '库位标签只印库位码与二维码，扫码可查看该货位的在库内容。')}

      ${howto('move', '移库：调整库位', 'Stock transfer',
        '用于把一个库位的货移到另一个库位：换货架、腾库位、按客户分区都走这里。',
        ['打开<b>库存 → 移库</b>，列表按「款 × 库位」列出在库数量。',
         '勾选要移动的行；整行移动保留默认数量，只挪一部分就改「移动数量」。',
         '在顶部选择<b>目标库位</b>，点<b>执行移库</b>。',
         '执行后在本页「近 30 天移库记录」核对，或在<b>库存 → 库存流水</b>按 SKU 查。'],
        '在库合计不变，只改变库位分布；每条移库写一出一进两条流水，操作人留痕。',
        '移库不改变来货批次归属；库位处于盘点冻结期间时不允许移动该库位的货。')}

      ${howto('out', '新建出库单', 'Create outbound order',
        '用于录入客户订单。系统不做库存校验，库存不足也可以建单。',
        ['选择<b>出库 → 出库单</b>，点击<b>新建出库单</b>。',
         '选择客户，填写客户单号、要求交期、目的地与收货地址、联系人、电话；需要优先处理时在<b>优先级</b>选加急或特急。',
         '载入款式并在矩阵填数量，或用<b>导入客户 Excel</b> 上传客户文件；系统按款号、颜色、尺码匹配后直接填进矩阵。',
         '在<b>待发件量</b>区填箱数、毛重（磅）与外箱长宽高（英寸）：体积按箱数 × 尺寸自动算；板数按 48 × 40 英寸托盘、装载高度 80 或 64 英寸自动推算，可手改。',
         '核对明细后点击<b>建出库单</b>。'],
        '订单生成，列表按优先级排序；库存不足的行记为缺口，不影响建单。收货地址按建单时填写的内容保存为快照，之后修改客户档案不回改历史单据。箱数、重量、体积与板数写在出库单上，拣货单按这组实测值打印。')}

      ${howto('vas', '增值服务工单', 'Value-added tickets',
        '用于登记客户在出库前要求的换吊牌、换包装、重贴标、开箱检验等作业。',
        ['选择<b>增值服务</b>，点击<b>新建工单</b>。',
         '选择对应出库单与 SKU，填写数量与作业要求。',
         '作业完成后打开工单点<b>完成</b>；如有不良品，同时填写从哪个库位扣、放进哪个不良位。'],
        '未完成的工单显示在出库单明细，发运确认时会提示数量。')}

      ${howto('ship', '发运', 'Ship',
        '用于登记装车或装柜，并在确认时扣减库存。一张发运单对应一次发运，可分批发运同一订单。',
        ['打开出库单，在行尾点击<b>发运</b>；或在<b>出库 → 发运单</b>点击<b>新建发运单</b>。',
         '选择要发的行与批次；默认取最早到货批次，客户指定批次时在此改选。',
         '填写发运日、运输方式、承运商、柜号、封条。',
         '核对后点击<b>确认发运</b>。'],
        '库存按实发数量扣减；发不出的部分留在原单，可再建一张补发。',
        '取消发运单不会回滚已确认的库存，需按实际退回处理。')}

      ${howto('bill', '仓储费结算', 'Storage billing',
        '用于按批次计收仓储费。费用在入库时录入，批次出清后结算。',
        ['建入库单时，在<b>仓储费</b>填入该批次金额（USD），并在<b>费用备注</b>写明计费说明。',
         '选择<b>结算</b>，查看本月应收与在库未结。',
         '批次全部出清后，该笔费用进入本月应收。'],
        '批次未出清不计入应收；仅剩一件仍按原金额计，没有免租期。')}

      ${howto('recycle', '恢复误删的客户与库位', 'Restore deleted master data',
        '用于找回误删的客户或库位。删除只做标记，历史单据与库存记录不受影响。',
        ['选择<b>系统 → 回收站</b>，按删除时间查看条目。',
         '在目标行点击<b>恢复</b>并确认。'],
        '记录立即回到客户或库位列表，可继续在建单时选用。',
        '入库单、出库单等单据不进回收站：单据用<b>作废</b>处理，作废后仍可在单据列表查到，库存按实际退回。')}

      <h3 class="hd-h3">常见问题 <span class="hd-en">FAQ</span></h3>
      ${faq('到货数量与客户单据不一致，按哪个数量入账？', '按实收数量入账：实到多少记多少，差异填「短装 / 多装 / 破箱 / 颜色不符 / 尺码不符」，系统不按票面数量虚增库存。')}
      ${faq('待客户确认的货算不算可用库存？', '不算。该类行只登记，不进入可用库存，也不会被出库单占用；客户确认后放行才入账，拒收则结束该行。')}
      ${faq('库存不足，还能建出库单吗？', '可以。建单不做库存校验，发运时只扣实际可发数量，余量留在本单。')}
      ${faq('出库会按先进先出自动选批次吗？', '不会。批次由人工指定，只扣指定批次；该批不足记为短装，不会挪用其他批次。')}
      ${faq('板数是怎么算的？', '按箱规排布：托盘 48 × 40 英寸，先算每层能放几箱，再按装载高度（默认 80 英寸，可改 64 英寸）算层数，得到每板箱数后按总箱数向上取整。填了箱数与尺寸就会自动给出，实际打板不同就直接改这个数字。')}
      ${faq('客户邮件说货已发出，需要在系统里操作吗？', '不需要。流程从收柜入库开始，客户邮件不作为系统输入。')}
      ${faq('箱唛、扫箱整箱入库、在途运输在哪里？', '本版本不包含这三项，系统内没有对应入口。')}
      ${faq('第一次用，从哪开始？', '首页顶部有四步引导：建客户与款号 → 建入库单收货 → 建出库单 → 发运并结算。点「知道了」后不再显示，之后可在<b>帮助 → 使用指南</b>随时查看。')}
      ${faq('移库会改变来货批次吗？', '不会。移库只改变库位分布，批次归属与在库合计不变，流水里按「移库」记录一出一进两条。')}
      ${faq('导入客户订单时有些行认不出怎么办？', '第 3 步右上角有<b>下载错误行报告</b>，报告按 Excel 行号列出原因、原始内容与候选商品，按行号回客户表格改好再贴一次即可。')}
      ${faq('导出的文件能不能只要几列？', '可以。新建导出里「导出字段」默认全选，取消勾选即不导出该列；需要汇总时把视图切到「汇总」。')}
      ${faq('导出文件在哪里找？', '在<b>结算 → 导出记录</b>，列表内可直接下载，历史文件可重复下载。可导出库存、库存流水、出库单、入库单、检验记录、不良品与结算数据。')}
      ${faq('误删了客户或库位怎么恢复？', '在<b>系统 → 回收站</b>点<b>恢复</b>即可，历史单据不受影响。')}
      ${faq('误删了单据怎么恢复？', '单据不提供删除，只有<b>作废</b>。作废后单据仍可查询，库存按实际退回；确需还原历史数据，由管理员用服务器备份恢复。')}

      <h3 class="hd-h3">数据导出与留存 <span class="hd-en">Exports and retention</span></h3>
      <p class="hd-lede">单据与库存流水在系统内保存 3 至 5 年，期内不自动清理。需要留档或交给客户、财务的数据，按下表位置导出。</p>
      <table class="hd-tb">
        <thead><tr><th style="width:26%">导出位置</th><th style="width:30%">可导出内容</th><th>说明</th></tr></thead>
        <tbody>
          <tr><td class="hd-mod">结算 → 导出记录</td><td>库存、库存流水、出库单、入库单、检验记录、不良品、仓储费、月度结算</td>
            <td class="hd-dim">点「新建导出」选类型、格式（CSV 或 Excel）、视图（明细或汇总）、要导出的列，并可加起止日期、库位、款号条件；后台生成完成后自动下载，历史文件可重复下载</td></tr>
          <tr><td class="hd-mod">结算 → 仓储费结算</td><td>当月仓储费明细</td>
            <td class="hd-dim">右上「导出 CSV」，按所选月份导出</td></tr>
          <tr><td class="hd-mod">库存 → 库存查询</td><td>在库明细</td>
            <td class="hd-dim">右上「导出」生成 CSV，输出全部在库记录</td></tr>
        </tbody>
      </table>
      <div class="hd-note">CSV 为 UTF-8 编码，Excel 可直接打开；Excel 格式导出为标准工作簿，首行冻结便于筛选。CSV 文件头记录导出类型、条件、条数、操作人与时间；文件同时存于服务器 exports 目录，导出记录里可重复下载。</div>

      <h3 class="hd-h3">使用限制 <span class="hd-en">Limits</span></h3>
      <ul class="hd-ul">
        <li>系统中不保存原始 Excel、Invoice 与图片，只保留录入后的单据与流水；原始文件请自行归档。</li>
        <li>客户与库位删除后可在<b>系统 → 回收站</b>恢复；单据不提供删除，只能作废，作废不回滚已确认的库存。</li>
        <li>服务器每日 03:30 自动备份数据库与代码，保留最近 14 份，备份文件在 /root/wms-backups；恢复由管理员执行。</li>
        <li>仓储费金额由人工填写，系统不做计费规则推算。</li>
        <li>导出支持自选列、CSV 或 Excel、明细或汇总；汇总维度按数据类型固定（库存按款、流水按款与方向、出库单按客户与状态、入库单按客户、不良品按类型）。</li>
        <li>数据量很大时导出在后台生成，可继续做别的事，完成后到「结算 → 导出记录」下载。</li>
      </ul>
    </div>`;
    return h;
  }

  PAGES.asn = () => U.pageAsn();
  PAGES.order = () => U.pageOrder();
  PAGES.cust = () => pageCust();
  PAGES.client = () => pageClient();
  PAGES.item = () => pageItem();
  PAGES.ship = () => pageShipList();
  PAGES.settle = () => pageSettle();
  PAGES.guide = () => pageGuide();
  PAGES.sup = () => pageSup();
  PAGES.lot = () => pageLot();
  PAGES.invlot = () => pageInvLot();
  PAGES.export = () => pageExport();
  PAGES.recycle = () => pageRecycle();
  PAGES.move = () => pageMove();
  PAGES.ctr = () => pageCtr();

  /* 出库单上的「发运记录」抽屉：把已发生的发运集中看，不必再开一个菜单 */
  async function shipLog() {
    const d = await api('/api/wms/shipments');
    const rows = (d.data || []).slice(0, 80);
    const h = rows.length ? `<table class="mini-tb"><thead><tr><th>发运单</th><th>发运日</th><th>客户</th>
        <th>运输方式</th><th>柜号 / 封条</th><th class="r">件数</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="mono">${esc(r.no)}</td><td>${esc(r.ship_date || '-')}</td>
        <td>${esc(custLabel(r.customer) || '-')}</td><td>${esc(U.MODE_CN[r.mode] || r.mode || '-')}</td>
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
    h += (window.v3QuickBar ? window.v3QuickBar('ship') : '');
    h += table({
      id: 'ship', rows, key: 'id',
      cols: [
        { t: '发运单', k: 'no', render: r => `<span class="link" data-v3="shipdetail" data-id="${r.id}">${esc(r.no)}</span>
            <div class="sub">${esc(r.doc_no || '')}</div>` },
        { t: '发运日', k: 'ship_date', render: r => esc(r.ship_date || '-') },
        { t: '客户', k: 'customer', render: r => esc(custLabel(r.customer) || '-') },
        { t: '运输方式', k: 'mode', render: r => esc(U.MODE_CN[r.mode] || r.mode || '-') },
        { t: '承运商', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: '柜号 / 封条', k: 'container_no', render: r => `${esc(r.container_no || '-')}<div class="sub">${esc(r.seal_no || '')}</div>` },
        { t: '订单 · 件数', k: 'qty', render: r => `${num(r.orders)} 单 · <b>${num(r.qty)}</b> 件` },
        { t: '状态', k: 'status', render: r => v3Status(r.status) + trackTag(r) },
      ],
      actions: r => `${r.status === 'draft' && !isRO()
        ? `<button class="btn-green mini" data-v3="shipconfirm" data-id="${r.id}">确认发运</button>
           <button class="btn-ghost mini" data-v3="shipcancel" data-id="${r.id}">取消</button>`
        : `<button class="btn-dash mini" data-v3="printship" data-id="${r.id}">打印</button>`}
        ${(r.status === 'confirmed' || r.status === 'partial') && !isRO()
          ? ((r.track_status || 'in_transit') !== 'arrived'
              ? `<button class="btn-green mini" data-v3="shiparrive" data-id="${r.id}">已到达</button>` : '')
            + `<button class="btn-ghost mini" data-v3="shipdelay" data-id="${r.id}">${
              (r.track_status || '') === 'delayed' ? '改预计到货' : '延迟'}</button>`
          : ''}`,
    });
    return h;
  }

  /* 运输状态标签：在途 / 已到达 / 延迟（带预计到货与原因） */
  function trackTag(r) {
    if (r.status === 'draft' || r.status === 'cancelled') return '';
    const st = r.track_status || 'in_transit';
    if (st === 'arrived') return `<div class="sub ok">已到达 ${esc(String(r.arrived_at || '').slice(0, 10))}</div>`;
    if (st === 'delayed') {
      return `<div class="sub warn">延迟 · 预计 ${esc(r.delay_eta || '-')} 到达`
        + (r.delay_reason ? ` · ${esc(r.delay_reason)}` : '') + '</div>';
    }
    return `<div class="sub">在途${r.eta_date ? ' · 预计 ' + esc(r.eta_date) : ''}</div>`;
  }

  async function shipDetail(id) {
    const r = await api('/api/wms/shipments/' + id);
    const s = r.data || {};
    const its = r.items || [];
    const track = r.track || [];
    let h = `<div class="kv2">
      <div><span>运输状态</span><b>${['draft', 'cancelled'].indexOf(s.status) >= 0 ? '-'
        : ((s.track_status || 'in_transit') === 'arrived' ? '已到达'
          : (s.track_status === 'delayed' ? '延迟 · 预计 ' + (s.delay_eta || '-') : '在途'))}</b></div>
      <div><span>预计到货 <i class="u no-i18n">ETA</i></span><b>${esc(s.delay_eta || s.eta_date || '-')}</b></div>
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
    if (track.length) {
      h += `<div class="sec-t">运输轨迹 <span class="mx-sub">每次改状态都留痕</span></div>
        <table class="lines"><thead><tr><th>时间</th><th>状态</th><th>原因 / 预计到货</th><th>操作人</th></tr></thead><tbody>`;
      track.forEach(t => {
        const label = t.to_status === 'arrived' ? '已到达'
          : (t.to_status === 'delayed' ? '延迟' : '在途');
        h += `<tr><td class="sub">${esc(String(t.created_at || '').slice(0, 16))}</td>
          <td>${label}</td><td>${esc(t.reason || '')}${t.eta ? ' · 预计 ' + esc(t.eta) : ''}</td>
          <td class="sub">${esc(t.username || '')}</td></tr>`;
      });
      h += '</tbody></table>';
    }
    openDrawer(`发运单 ${esc(s.no)}`, h, `
      <button class="btn-ghost" data-act="closeDrawer">关闭</button>
      <button class="btn-dash" data-v3="printship" data-id="${s.id}">🖨 打印发运单</button>
      ${s.status === 'draft' && !isRO() ? `<button class="btn-green" data-v3="shipconfirm" data-id="${s.id}">确认发运</button>` : ''}`);
  }

  /* ---------------- 导出记录：中文源，按类型生成 CSV ---------------- */
  const EXP_KINDS = {
    inventory: '库存（库位明细）',
    movements: '库存流水',
    orders: '出库单',
    asn: '入库单',
    qc: '货品检验记录',
    defect: '不良品',
    billing: '仓储费（按月）',
    settlement: '月度结算（按月）',
  };

  function fmtFilters(raw) {
    try {
      const f = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const map = { date_from: '起', date_to: '止', location: '库位', sku: 'SKU', customer: '客户' };
      const parts = Object.keys(f).filter(k => String(f[k] || '').trim())
        .map(k => (map[k] || k) + ' ' + f[k]);
      return parts.join(' · ') || '全部数据';
    } catch (e) { return '全部数据'; }
  }

  const EXP_STATUS = {
    Queued: ['排队中', 'grey'], Running: ['生成中', 'amber'],
    Done: ['已完成', 'green'], Failed: ['失败', 'red'],
  };

  function expStatus(r) {
    const s = EXP_STATUS[r.status] || [r.status || '-', 'grey'];
    return `<span class="pill ${s[1]}">${s[0]}</span>`;
  }

  async function pageExport() {
    const [d, sch] = await Promise.all([api('/api/wms/exports'), api('/api/wms/exports/schema')]);
    const rows = (d.data || []).slice().reverse();
    let h = head('导出记录 <span class="mx-sub">Export history · CSV / Excel 生成后可下载</span>',
      `<button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>
       ${isRO() ? '' : `<button class="btn-solid" data-v3="newexport">＋ 新建导出</button>`}`);
    h += `<p class="hd-what" style="max-width:860px">导出在后台生成，记录列表里可直接下载；生成期间状态显示「排队中 / 生成中」，完成后变为「已完成」。CSV 与 Excel 都由文件头记录导出类型、条件、条数、操作人与时间，便于归档核对。</p>`;
    if (!rows.length) {
      h += '<div class="mx-hint">暂无导出记录。点击「新建导出」，选择数据类型后生成。</div>';
      return h;
    }
    h += `<table class="mini-tb"><thead><tr><th>文件名</th><th>类型</th><th>格式</th><th class="r">行数</th>
        <th>生成人</th><th>生成时间</th><th>状态</th><th class="act"></th></tr></thead><tbody>
      ${rows.map(r => {
        const failed = r.status === 'Failed' && r.error;
        return `<tr>
        <td class="mono">${esc(r.filename || '-')}</td>
        <td>${esc(EXP_KINDS[r.kind] || r.kind)}${r.filters ? `<div class="sub">${esc(fmtFilters(r.filters))}</div>` : ''}
          ${r.view_mode === 'summary' ? '<div class="sub">汇总视图</div>' : ''}
          ${failed ? `<div class="sub" style="color:#dc2626">${esc(r.error)}</div>` : ''}</td>
        <td>${esc(((r.fmt || 'csv')).toUpperCase())}</td>
        <td class="r">${num(r.rows)}</td>
        <td>${esc(r.created_by || '-')}</td>
        <td>${esc(r.created_at || '-')}</td>
        <td>${expStatus(r)}</td>
        <td class="act">${r.status === 'Done'
          ? `<a class="link" href="/api/wms/exports/${r.id}/file">下载</a>`
          : '<span class="sub">生成后出现</span>'}</td></tr>`;
      }).join('')}
      </tbody></table>`;
    return h;
  }

  function newExportDrawer(schema) {
    const headers = (schema && schema.headers) || {};
    const sumOk = (schema && schema.summary_ok) || [];
    openDrawer('新建导出 <span class="mx-sub">选择数据、字段与格式，后台生成</span>', `
      <div class="f2">
        <div class="field"><span>数据类型 <i class="u no-i18n">Data set</i></span>
          <select id="v3_expkind">${Object.keys(EXP_KINDS).map(k => `<option value="${k}">${EXP_KINDS[k]}</option>`).join('')}</select></div>
        <div class="field"><span>格式 <i class="u no-i18n">Format</i></span>
          <select id="v3_expfmt"><option value="csv">CSV（UTF-8，Excel 可打开）</option><option value="xlsx">Excel 工作簿（.xlsx）</option></select></div>
        <div class="field"><span>视图 <i class="u no-i18n">View</i></span>
          <select id="v3_expview"><option value="detail">明细</option><option value="summary">汇总</option></select></div>
        <div class="field"><span>月份 <i class="u no-i18n">Month</i></span>
          <input id="v3_exp_month" type="month"><span class="mx-sub">仓储费、月度结算按月份出；留空取当月</span></div>
        <div class="field"><span>起始日期 <i class="u no-i18n">From</i></span><input id="v3_exp_from" type="date"></div>
        <div class="field"><span>结束日期 <i class="u no-i18n">To</i></span><input id="v3_exp_to" type="date"></div>
        <div class="field"><span>库位 <i class="u no-i18n">Lot</i></span><input id="v3_exp_loc" placeholder="留空为全部"></div>
        <div class="field"><span>款号 / SKU <i class="u no-i18n">Style / SKU</i></span><input id="v3_exp_sku" placeholder="留空为全部"></div>
      </div>
      <div class="hd-note">日期按单据业务日期过滤（出库单按下单日、入库单按到货日、流水按发生日）；条件会写入文件头并在导出记录中留档。</div>
      <div class="sec-t" style="margin-top:16px">导出字段 <span class="mx-sub">默认全选，取消勾选即不导出该列</span></div>
      <div id="v3_exp_fields" class="pick-row" style="gap:10px 18px"></div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-v3="doexport">生成并下载</button>`);
    const paintFields = () => {
      const k = (document.getElementById('v3_expkind') || {}).value || 'inventory';
      const box = document.getElementById('v3_exp_fields');
      if (!box) return;
      const hs = headers[k] || [];
      box.innerHTML = hs.map(h2 => `<label class="mx-hint" style="display:inline-flex;gap:6px;align-items:center">
        <input type="checkbox" class="v3-exp-f" value="${esc(h2)}" checked> ${esc(h2)}</label>`).join('')
        || '<span class="mx-hint">该类型无固定字段。</span>';
      const vsel = document.getElementById('v3_expview');
      if (vsel) {
        const okSum = sumOk.indexOf(k) >= 0;
        vsel.disabled = !okSum;
        if (!okSum) vsel.value = 'detail';
        vsel.title = okSum ? '' : '该数据类型只有明细';
      }
    };
    paintFields();
    const ksel = document.getElementById('v3_expkind');
    if (ksel) ksel.addEventListener('change', paintFields);
  }

  async function waitExport(id) {
    for (let i = 0; i < 200; i++) {
      let st = null;
      try { st = (await api('/api/wms/exports/' + id)).data; } catch (e) { st = null; }
      if (st && st.status === 'Done') {
        toast('已生成 ' + st.filename + '（' + st.rows + ' 行）');
        const a = document.createElement('a');
        a.href = '/api/wms/exports/' + id + '/file';
        a.download = st.filename || '';
        document.body.appendChild(a); a.click(); a.remove();
        U.drop(); clearCache(); openPage('export');
        return;
      }
      if (st && st.status === 'Failed') { toast('生成失败：' + (st.error || '未知原因'), 'err'); openPage('export'); return; }
      await new Promise(r => setTimeout(r, 500));
    }
    toast('数据量较大，仍在后台生成，可稍后在导出记录下载');
    U.drop(); clearCache(); openPage('export');
  }

  /* ---------------- 回收站：客户与库位恢复 ---------------- */
  async function pageRecycle() {
    const d = await api('/api/wms/recycle');
    const rows = d.data || [];
    let h = head('回收站 <span class="mx-sub">Recycle bin · 已删除的客户与库位</span>',
      `<button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>`);
    h += `<p class="hd-what" style="max-width:820px">删除客户或库位时只做标记，单据与历史记录不受影响。恢复到列表后即可继续选用；单据本身请使用「作废」，不进入回收站。</p>`;
    if (!rows.length) { h += '<div class="mx-hint">回收站为空。</div>'; return h; }
    h += `<table class="mini-tb"><thead><tr><th style="width:16%">类型</th><th style="width:26%">名称</th>
        <th>备注</th><th style="width:20%">删除时间</th><th class="act"></th></tr></thead><tbody>
      ${rows.map(r => `<tr>
        <td>${r.kind === 'customer' ? '客户' : '库位'}</td>
        <td>${esc(r.name)}</td>
        <td class="sub">${esc(r.note || '-')}</td>
        <td>${esc(r.deleted_at || '-')}</td>
        <td class="act"><button class="btn-ghost mini" data-v3="restore" data-kind="${r.kind}" data-id="${esc(String(r.id))}">恢复</button></td>
      </tr>`).join('')}
      </tbody></table>`;
    return h;
  }

  /* ---------------- 移库：勾选多行批量移动 + 移库历史 ---------------- */
  /* ---------------- 按柜号查货：客户报柜号 → 这些柜分别在哪 → 柜里还有哪些款 ---------------- */
  async function pageCtr() {
    const st = S.ctr || { nos: '', kw: '', ctr: '', d: null };
    const EN = (localStorage.getItem('wms_lang') || 'zh') === 'en';
    const T = (a, b) => (EN ? b : a);
    let h = head(T('🚢 按柜号查货', '🚢 CONTAINER LOOKUP') + ' <span class="mx-sub">' + T('客户报柜号 → 这些柜分别在哪 → 柜里还有哪些款', 'Container numbers → where each sits → what is left inside') + '</span>',
      `<button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>`);
    h += `<div class="pick-row" style="margin:12px 0 6px;flex-wrap:wrap">
        <span class="mx-sub">${T('柜号 CONTAINER#', 'CONTAINER#')}</span>
        <input id="ctr_no" value="${esc(st.nos || '')}" data-v3="ctrkeys" data-live="1" list="ctr_no_dl"
          placeholder="${T('可填多个柜号，逗号或空格分开，如 MATU4608437, TXGU7455930', 'Multiple containers allowed, separated by comma or space')}" style="min-width:420px">
        <datalist id="ctr_no_dl"></datalist>
        <button class="btn-solid mini" data-v3="ctrgo">${T('查询', 'SEARCH')}</button>
      </div>
      <div class="mx-hint" style="margin-bottom:8px">${T('一张单的货分散在几个柜时，把柜号一起填进来，系统按柜分别给出所在库位，并汇总成一张款号表。只查在库的货；按批次收货的货归柜，历史未分批次的老库存不归柜。',
        'When one order spans several containers, enter all container numbers: each container is listed with its own locations, and all styles are merged into one table. Only stock on hand is searched; lots received with a container number are traceable, legacy stock without a lot is not.')}</div>`;
    const d = st.d;
    if (!d) {
      h += '<div class="mx-hint">' + T('输入客户给的柜号（可多个），看这些柜现在分别在哪个库位、还剩哪些款。', 'Enter one or more container numbers to see where each sits and what styles are left.') + '</div>';
      return h;
    }
    const cons = d.containers || [];
    const miss = d.missing || [];
    h += `<div class="mx-sub" style="margin:4px 0 10px">
        ${T('查到', 'FOUND')} <b>${num(cons.length)}</b> ${T('个柜', 'CONTAINERS')} · ${T('合计', 'TOTAL')} <b>${num(d.qty)}</b> ${T('件', 'PCS')} / <b>${num(d.skus)}</b> ${T('款', 'STYLES')}
        ${miss.length ? ` · <b style="color:#dc2626">${num(miss.length)}</b> ${T('个柜没有在库货：', 'CONTAINERS NOT IN STOCK:')}<span class="mono" style="color:#dc2626">${esc(miss.join(' / '))}</span>` : ''}
      </div>`;
    cons.forEach(c => {
      h += `<div class="card" style="padding:10px 12px;margin-bottom:10px">
          <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap">
            <b class="mono" style="font-size:15px">${esc(c.container_no)}</b>
            <span class="mx-sub iv">${T('客户', 'CLIENT')} ${esc([...new Set((c.lots || []).map(x => x.customer).filter(Boolean))].join(' / ') || '-')}</span>
            <span class="mx-sub iv">${T('批次', 'BATCH')} ${esc((c.lots || []).map(x => x.no).join(' / ') || '-')}</span>
            <span class="mx-sub iv">${T('到货', 'ARRIVED')} ${esc([...new Set((c.lots || []).map(x => x.arrived_date).filter(Boolean))].join(' / ') || '-')}</span>
            <span class="mx-sub iv">${num(c.qty)} ${T('件', 'PCS')} · ${num(c.skus)} ${T('款', 'STYLES')}</span>
            <button class="btn-ghost mini" data-v3="ctronly" data-ctr="${esc(c.container_no)}">${T('只看这个柜', 'FILTER THIS CONTAINER')}</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">` +
        (c.locations || []).map(l => `<span class="pill blue mono">${esc(l.location)}`
          + (l.aisle ? ` · ${esc(l.aisle)}/${esc(l.spot)}` : '')
          + ` · ${num(l.qty)} ${T('件', 'PCS')} · ${num(l.skus)} ${T('款', 'STYLES')}</span>`).join('') +
        `</div></div>`;
    });
    h += `<div class="sec-t">${T('柜内款号', 'STYLES IN CONTAINERS')} <span class="mx-sub">${T('按柜号或款号再筛，一柜款多也不会拉成一张超长单', 'Filter by container or style — no endless sheet even when a container holds dozens of styles')}</span></div>
      <div class="pick-row" style="margin:8px 0;flex-wrap:wrap">
        <span class="mx-sub">${T('柜号', 'CONTAINER')}</span>
        <select id="ctr_sel" data-v3="ctrsel" style="min-width:180px">
          <option value="">${T('全部柜', 'ALL CONTAINERS')}</option>
          ${cons.map(c => `<option value="${esc(c.container_no)}"${st.ctr === c.container_no ? ' selected' : ''}>${esc(c.container_no)}</option>`).join('')}
        </select>
        <span class="mx-sub">${T('款号 / 颜色', 'STYLE / COLOR')}</span>
        <input id="ctr_kw" value="${esc(st.kw || '')}" data-v3="ctrkw" data-live="1" placeholder="${T('输入款号 / 颜色 过滤', 'Filter by style / color')}" style="min-width:240px">
        <span class="mx-sub iv" id="ctr_cnt">${num((d.items || []).length)}</span>
      </div>
      <div class="tablewrap"><table class="wt" id="ctr_tb"><thead><tr>
        <th>${T('柜号', 'CONTAINER')}</th><th>SKU</th><th>${T('品名', 'ITEM')}</th><th>${T('颜色', 'COLOR')}</th>
        <th>${T('尺码', 'SIZE')}</th><th>${T('库位 Lot', 'LOT')}</th>
        <th>AISLE</th><th>SPOT</th><th>${T('批次', 'BATCH')}</th><th class="num">${T('在库', 'ON HAND')}</th></tr></thead><tbody>
        ${(d.items || []).map(x => {
          const hit = (!st.ctr || x.container_no === st.ctr) &&
            (!st.kw || [x.sku, x.name, x.color, x.size, x.location, x.lot_no].join(' ').toLowerCase().includes(String(st.kw).toLowerCase()));
          return '<tr data-ctr="' + esc(x.container_no) + '" data-txt="' + esc([x.sku, x.name, x.color, x.size, x.location, x.lot_no].join(' ')) + '"'
            + (hit ? '' : ' style="display:none"') + '>'
            + '<td class="mono">' + esc(x.container_no) + '</td><td class="mono">' + esc(x.sku) + '</td>'
            + '<td>' + esc(x.name || '') + '</td><td>' + esc(x.color || '-') + '</td><td>' + esc(x.size || '-') + '</td>'
            + '<td><b>' + esc(x.location || '-') + '</b></td><td>' + esc(x.aisle || '-') + '</td>'
            + '<td>' + esc(x.spot || '-') + '</td><td class="mono">' + esc(x.lot_no || '-') + '</td>'
            + '<td class="num"><b>' + num(x.qty) + '</b></td></tr>';
        }).join('')}
        </tbody></table></div>`;
    return h;
  }

  /* 柜号查货表的行过滤（柜号下拉 + 款号关键词） */
  function ctrFilter() {
    const EN = (localStorage.getItem('wms_lang') || 'zh') === 'en';
    const T = (a, b) => (EN ? b : a);
    const st = S.ctr || {};
    const sel = document.getElementById('ctr_sel');
    const kw = document.getElementById('ctr_kw');
    const v = ((kw && kw.value) || '').trim().toLowerCase();
    const c = (sel && sel.value) || '';
    let n = 0, qty = 0;
    document.querySelectorAll('#ctr_tb tbody tr').forEach(tr => {
      const hit = (!c || tr.dataset.ctr === c) && (!v || (tr.dataset.txt || '').toLowerCase().includes(v));
      tr.style.display = hit ? '' : 'none';
      if (hit) { n++; qty += Number((tr.lastElementChild || {}).innerText || 0) || 0; }
    });
    const cnt = document.getElementById('ctr_cnt');
    if (cnt) cnt.textContent = n + ' ' + T('行', 'ROWS') + ' · ' + qty + ' ' + T('件', 'PCS');
    if (S.ctr) { S.ctr.kw = (kw && kw.value) || ''; S.ctr.ctr = c; }
  }

  async function pageMove() {
    const [d, loc, hist] = await Promise.all([
      api('/api/wms/inventory'), api('/api/wms/locations'),
      api('/api/wms/moves/history?days=30')]);
    const rows = d.data || [];
    const locs = (loc.data || []).map(x => x.code);
    const hs = hist.data || [];
    let h = head('🔀 移库 <span class="mx-sub">Stock transfer · 同一 SKU 从一个库位整批或多批移到另一个库位</span>',
      `<button class="btn-ghost" data-v3="refresh">⟳ 刷新</button>`);
    h += `<p class="hd-what" style="max-width:860px">勾选要移动的库存行，填目标库位后执行。移库写两条流水（出 / 进），批次归属与库存合计不变，可在下方或「库存 → 库存流水」核对。</p>`;
    if (!rows.length) { h += '<div class="mx-hint">当前没有在库数量，无法移库。</div>'; return h; }
    h += `<div class="pick-row" style="margin:12px 0">
        <span class="mx-sub">目标库位</span>
        <select id="mv_to"><option value="">选择目标库位</option>${locs.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
        <button class="btn-solid mini" data-v3="movebatch">执行移库</button>
        <span class="mx-sub">数量默认整行；同一行可以只移一部分，移完在目标库位新增一行。</span>
      </div>
      <div class="tablewrap"><table class="wt"><thead><tr>
        <th style="width:40px"><input type="checkbox" id="mv_all" data-v3="mvcheckall"></th>
        <th>SKU</th><th>品名</th><th>颜色</th><th>尺码</th><th>库位</th>
        <th class="num">在库</th><th class="num">移动数量</th></tr></thead><tbody>`;
    rows.forEach((r, i) => {
      h += `<tr><td><input type="checkbox" class="mv-pick" data-i="${i}"></td>
        <td class="mono">${esc(r.sku)}</td><td>${esc(r.name)}</td>
        <td>${esc(r.color || '-')}</td><td>${esc(r.size || '-')}</td>
        <td><b>${esc(r.location)}</b></td>
        <td class="num">${num(r.total)}</td>
        <td class="num"><input type="number" min="1" max="${r.total}" class="mv-qty" data-i="${i}"
             value="${r.total}" style="width:80px"></td></tr>`;
    });
    h += '</tbody></table></div>';
    h += `<div class="sec-t" style="margin-top:24px">近 30 天移库记录 <span class="mx-sub">按流水核对，最新在上</span></div>`;
    if (!hs.length) h += '<div class="mx-hint">近 30 天没有移库动作。</div>';
    else {
      h += `<table class="mini-tb"><thead><tr><th>时间</th><th>SKU</th><th>品名</th>
        <th>方向</th><th class="num">数量</th><th>库位</th><th>操作人</th></tr></thead><tbody>
        ${hs.map(x => `<tr><td>${esc(x.created_at)}</td><td class="mono">${esc(x.sku)}</td>
          <td>${esc(x.name || '')}</td>
          <td>${x.type === 'inbound' ? '移入' : '移出'}</td>
          <td class="num">${num(x.qty)}</td><td>${esc(x.location)}</td>
          <td>${esc(x.operator || '-')}</td></tr>`).join('')}
        </tbody></table>`;
    }
    V3.mv = { rows };
    return h;
  }

  /* ---------------- ACT 覆盖 ---------------- */
  const A = {
    newin: () => { if (S.cur !== 'asn') openPage('asn'); U.openBuilder('in'); },
    newout: () => { if (S.cur !== 'order') openPage('order'); U.openBuilder('out'); },
    newship: () => U.openShipDrawer(),
    refresh: () => { U.drop(); clearCache(); openPage(S.cur); },
    month: (el) => { S.settleMonth = el.value; S.cache.settle = null; openPage('settle'); },
    exportbilling: () => doExport('billing', S.settleMonth || U.today().slice(0, 7)),
    onboarddone: () => {
      try {
        const who = (window.S && S.user && (S.user.username || S.user.name)) || 'guest';
        localStorage.setItem('wms_onboard_v1_' + who, '1');
      } catch (e) {}
      U.drop(); clearCache(); openPage('home');
    },
    ctrgo: async () => {
      const raw = ((document.getElementById('ctr_no') || {}).value || '').trim();
      if (!raw) { toast('先填柜号', 'err'); return; }
      const nos = raw.replace(/[，、；]/g, ' ').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
      try {
        const r = await api('/api/wms/containers?nos=' + encodeURIComponent(nos.join(',')));
        const d = r.data || {};
        if (!(d.containers || []).length) {
          toast('这些柜号都没有在库的货：' + (d.missing || nos).join(' / '), 'err');
          return;
        }
        S.ctr = { nos: nos.join(', '), kw: '', ctr: '', d };
        openPage('ctr');
      } catch (e) { toast(e.message || '查询失败', 'err'); }
    },
    ctrkeys: (el) => { if (el && el.value != null) window.V3UI.ctrSuggest(el.value, 'ctr_no_dl'); },
    ctrsug: (el) => { if (el) window.V3UI.ctrSuggest(el.value, 'v3_ctr_dl'); },
    ctrsel: () => ctrFilter(),
    ctronly: (el) => {
      if (S.ctr) S.ctr.ctr = el.dataset.ctr || '';
      openPage('ctr');
    },
    ctrkw: () => ctrFilter(),
    movebatch: async () => {
      const to = (document.getElementById('mv_to') || {}).value || '';
      if (!to) { toast('先选目标库位', 'err'); return; }
      const picks = [...document.querySelectorAll('.mv-pick')].filter(x => x.checked);
      if (!picks.length) { toast('先勾选要移动的库存行', 'err'); return; }
      const items = [];
      for (const p of picks) {
        const i = Number(p.dataset.i);
        const r = (V3.mv.rows || [])[i];
        if (!r) continue;
        const q = Number((document.querySelector('.mv-qty[data-i="' + i + '"]') || {}).value || 0);
        if (!q || q <= 0) continue;
        if (q > Number(r.total)) { toast('移动数量超过在库：' + r.sku, 'err'); return; }
        if (r.location === to) continue;
        items.push({ sku: r.sku, from: r.location, qty: q });
      }
      if (!items.length) { toast('没有需要移动的行（目标库位可能与原库位相同）', 'err'); return; }
      if (!confirm('移动 ' + items.length + ' 行到 ' + to + '？')) return;
      try {
        const r = await api('/api/wms/stock/move/batch', { method: 'POST', body: { to, items } });
        toast('已移动 ' + num(r.data.moved) + ' 件到 ' + to);
        U.drop(); clearCache(); openPage('move');
      } catch (e) { toast(e.message || '移库失败', 'err'); }
    },
    mvcheckall: (el) => {
      document.querySelectorAll('.mv-pick').forEach(x => { x.checked = el.checked; });
    },
    newexport: async () => {
      let sch = { headers: {}, summary_ok: [] };
      try { sch = (await api('/api/wms/exports/schema')).data || sch; } catch (e) {}
      newExportDrawer(sch);
    },
    restore: async (el) => {
      const kind = el.dataset.kind, rid = el.dataset.id;
      if (!confirm('恢复该记录？恢复后立即出现在对应的下拉与列表中。')) return;
      try {
        await api('/api/wms/recycle/' + kind, { method: 'POST', body: { id: kind === 'customer' ? Number(rid) : rid } });
        toast('已恢复');
        U.drop(); clearCache(); openPage('recycle');
      } catch (e) { toast(e.message || '恢复失败', 'err'); }
    },
    doexport: async () => {
      const k = (document.getElementById('v3_expkind') || {}).value || 'inventory';
      const g = (id) => ((document.getElementById(id) || {}).value || '').trim();
      const fields = [...document.querySelectorAll('#v3_exp_fields .v3-exp-f')]
        .filter(x => x.checked).map(x => x.value);
      const filters = { date_from: g('v3_exp_from'), date_to: g('v3_exp_to'),
                        location: g('v3_exp_loc'), sku: g('v3_exp_sku') };
      const body = { kind: k, filters, fields, format: g('v3_expfmt') || 'csv', view: g('v3_expview') || 'detail' };
      if (k === 'billing' || k === 'settlement') body.month = g('v3_exp_month');
      if (typeof closeDrawer === 'function') closeDrawer();
      try {
        const r = await api('/api/wms/exports', { method: 'POST', body });
        toast('已提交生成，完成后自动下载');
        waitExport(r.data.id);
      } catch (e) { toast(e.message || '导出失败', 'err'); }
    },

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

    boxreload: () => { if (window.__v3Box) window.__v3Box.load(); },
    boxtomatrix: () => {
      const picks = window.__v3Box ? window.__v3Box.picked() : [];
      if (!picks.length) return toast('先勾选要取的箱', 'err');
      // 按 SKU 累加进矩阵格子，已有数量的再叠加
      const cells = $$v('#v3mx .mx-in');
      let done = 0;
      picks.forEach(p => {
        const cell = cells.find(c => c.dataset.sku === p.sku);
        if (!cell) return;
        cell.value = (Number(cell.value) || 0) + p.qty;
        cell.dispatchEvent(new Event('input'));
        done += p.qty;
      });
      if (!done) return toast('这些箱里的款不在当前矩阵里，先载入对应款号', 'err');
      V3.b.boxPicks = window.__v3Box ? window.__v3Box.picked() : [];
      toast('已把 ' + done + ' 件按箱填入矩阵，箱号随单保存');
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
          <th class="num">箱数</th><th class="num">PCS/CTN</th><th class="num">单箱毛重 (lbs)</th><th>箱规</th></tr></thead><tbody>`;
        (d.lines || []).forEach(l => {
          h += `<tr><td class="mono">${esc(l.sf_po)}</td><td class="mono">${esc(l.style)}</td>
            <td>${esc(l.color)}</td><td class="num">${num(l.qty)}</td><td class="num">${num(l.ctn)}</td>
            <td class="num">${num(l.pcs_ctn)}</td><td class="num">${l.gw_ctn ? num(toLb(l.gw_ctn)) : '-'}</td>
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
            net_weight: g('ie_nw') === '' ? null : toKg(g('ie_nw')),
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
          ctn_nw: g('ie_cnw') === '' ? null : toKg(g('ie_cnw')),
          ctn_gw: g('ie_cgw') === '' ? null : toKg(g('ie_cgw')) } });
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

    clientnew: () => openClient(null),
    clientedit: async (el) => {
      const list = await U.clients();
      openClient((list || []).find(x => String(x.id) === String(el.dataset.id)) || null);
    },
    clientsave: async (el) => {
      const g = id => { const x = document.getElementById(id); return x ? String(x.value || '').trim() : ''; };
      const name = g('cl_name');
      if (!name) return toast('品牌名称必填', 'err');
      if (!g('cl_cust')) return toast('请选择所属客户（集团）', 'err');
      const body = { customer_id: Number(g('cl_cust')) || null, code: g('cl_code'), name: name,
                     contact_name: g('cl_contact'), phone: g('cl_phone'), email: g('cl_email'),
                     address: g('cl_addr'), status: g('cl_status') || 'active' };
      const id = el.dataset.id;
      try {
        if (id) await api('/api/clients/' + id, { method: 'PUT', body: body });
        else await api('/api/clients', { method: 'POST', body: body });
        U.drop();
        closeDrawer();
        toast(id ? '品牌资料已更新' : '已新建品牌：' + name);
        if (S.cur === 'client') openPage('client', true);
      } catch (e) { toast(e.message || '保存失败', 'err'); }
    },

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

    /* 切到本单里另一个已加入的款（数量不丢） */
    switchstyle: async (el) => {
      const code = el.dataset.code;
      const f = document.getElementById('v3_spu');
      if (f) f.value = code;
      return A.loadspu();
    },

    /* 从本单移除这个款的所有明细 */
    rmstyle: (el) => {
      const code = String(el.dataset.code || '').toUpperCase();
      const st = V3.b;
      const bySku = {};
      (st.items || []).forEach(i => { if (i && i.sku) bySku[i.sku] = i; });
      st.rows = (st.rows || []).filter(r => {
        const it = bySku[r.sku] || {};
        const sp = it.spu || String(r.sku || '').replace(/-[^-]+$/, '');
        return String(sp).toUpperCase() !== code;
      });
      st.loaded = (st.loaded || []).filter(c => String(c).toUpperCase() !== code);
      if (st.spus) delete st.spus[code];
      if (st.spu && String(st.spu.code || '').toUpperCase() === code) {
        const rest = (st.loaded || [])[0];
        st.spu = (rest && st.spus) ? (st.spus[String(rest).toUpperCase()] || null) : null;
      }
      U.paintMatrix(st.mode);
      U.paintLines();
      U.paintAdded();
      U.mxSum();
      toast('已从本单移除 ' + el.dataset.code);
    },

    ctrload: async () => {
      const T = (a, b) => ((localStorage.getItem('wms_lang') || 'zh') === 'en' ? b : a);
      const raw = (gv('v3_ctrq') || '').trim();
      if (!raw) return toast(T('先填柜号，可多个', 'Enter one or more container numbers first'), 'err');
      const nos = raw.replace(/[，、；]/g, ' ').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
      try {
        const r = await api('/api/wms/containers?nos=' + encodeURIComponent(nos.join(',')));
        const d = r.data || {};
        const its = d.items || [];
        const h = document.getElementById('v3_hits');
        if (!h) return;
        if (!its.length) {
          h.innerHTML = '<div class="mx-hint">' + T('这些柜号都没有在库的货：', 'No stock under these containers: ')
            + esc((d.missing || nos).join(' / ')) + '</div>';
          return;
        }
        const spuOf = {};
        (V3.b.items || []).forEach(i => { if (i.sku) spuOf[i.sku] = i.spu || ''; });
        const agg = {};
        its.forEach(it => {
          const spu = spuOf[it.sku] || '';
          const k = spu || it.sku;
          const a = agg[k] = agg[k] || { sku: it.sku, spu, name: it.name, colors: new Set(),
                                         sizes: new Set(), qty: 0, locs: new Set(), ctns: new Set() };
          a.colors.add(it.color || '-');
          if (it.size) a.sizes.add(it.size);
          a.qty += Number(it.qty) || 0;
          if (it.location) a.locs.add(it.location);
          if (it.container_no) a.ctns.add(it.container_no);
        });
        const rows = Object.values(agg).sort((x, y) => String(x.spu || x.sku).localeCompare(String(y.spu || y.sku)));
        const cons = d.containers || [];
        const sum = `<div class="sec-sub" style="margin:2px 0 10px">${T('查到', 'FOUND')} <b>${num(cons.length)}</b> ${T('个柜', 'CONTAINERS')}
            · ${T('合计', 'TOTAL')} ${num(d.qty)} ${T('件', 'PCS')} / ${num(rows.length)} ${T('个款', 'STYLES')}
            ${(d.missing || []).length ? ' · <b style="color:#dc2626">' + T('没在库：', 'NOT IN STOCK: ') + esc(d.missing.join(' / ')) + '</b>' : ''}</div>`;
        const where = cons.map(c => {
          const locs = (c.locations || []).map(l => `<span class="pill blue mono">${esc(l.location)}`
            + (l.aisle ? ` · ${esc(l.aisle)}/${esc(l.spot)}` : '')
            + ` · ${num(l.qty)} ${T('件', 'PCS')} · ${num(l.skus)} ${T('款', 'STYLES')}</span>`).join('')
            || `<span class="mx-sub iv">${T('库位未登记', 'LOT NOT SET')}</span>`;
          return `<div class="ctr-where"><div class="ctr-where-h"><b class="mono">${esc(c.container_no)}</b>
              <span class="mx-sub iv">${num(c.qty)} ${T('件', 'PCS')} · ${num(c.skus)} ${T('款', 'STYLES')}</span>
              <span class="mx-sub iv">${T('客户', 'CLIENT')} ${esc([...new Set((c.lots || []).map(x => x.customer).filter(Boolean))].join(' / ') || '-')}</span>
              <span class="mx-sub iv">${T('批次', 'BATCH')} ${esc((c.lots || []).map(x => x.no).join(' / ') || '-')}</span></div>
            <div class="ctr-locs">${locs}</div></div>`;
        }).join('');
        const tb = `<div class="tablewrap ctr-tbwrap"><table class="wt"><thead><tr>
            <th>${T('柜号', 'CONTAINER')}</th><th>${T('款号', 'STYLE')}</th><th>${T('品名', 'ITEM')}</th>
            <th>${T('颜色', 'COLOR')}</th><th class="num">${T('码数', 'SIZES')}</th>
            <th class="num">${T('在库', 'ON HAND')}</th><th>${T('库位 Lot', 'LOT')}</th><th></th></tr></thead><tbody>` +
          rows.map(a => `<tr class="ctr-pick" data-v3="pickctr" data-code="${esc(a.spu || '')}"
            data-txt="${esc([a.spu, a.sku, a.name, [...a.colors].join(' ')].join(' '))}">
            <td class="mono">${esc([...a.ctns].join(','))}</td>
            <td class="mono"><b>${esc(a.spu || a.sku)}</b></td>
            <td>${esc(a.name || '')}</td>
            <td>${esc([...a.colors].join('/'))}</td>
            <td class="num">${num(a.sizes.size)}</td>
            <td class="num"><b>${num(a.qty)}</b></td>
            <td class="mono">${esc([...a.locs].join(','))}</td>
            <td><span class="lnk">${T('载入此款 →', 'LOAD STYLE →')}</span></td></tr>`).join('') + `</tbody></table></div>`;
        h.innerHTML = sum
          + `<div class="sec-t" style="margin-top:10px">① 这些柜在哪 <i class="u no-i18n">Where</i></div>` + where
          + `<div class="sec-t">② 柜里有哪些款 <i class="u no-i18n">Styles in these containers</i></div>`
          + `<input id="ctr_hit_q" data-v3="ctrhitq" data-live="1"
              placeholder="${T('再按款号 / 颜色筛，例如 SPU-1001 或 黑', 'Filter again by style / color, e.g. SPU-1001')}" style="width:100%;margin:0 0 6px">
            <div id="ctr_hit_list">` + tb + `</div>`;
        // 客户报的柜号顺手写进本单（空的才写，人工填过的不覆盖）
        const ctrEl = document.getElementById('v3_ctr');
        const found = (d.containers || []).map(c => c.container_no);
        if (ctrEl && !ctrEl.value.trim() && found.length) ctrEl.value = found.join(', ');
        toast(T('这些柜里 ' + rows.length + ' 个款，点一行即把该款整款（全色全码）载入下方矩阵填件数',
          rows.length + ' styles in these containers — click a row to load the whole style into the matrix below'));
      } catch (e) { toast(e.message || T('柜号查询失败', 'Container lookup failed'), 'err'); }
    },
    ctrhitq: (el) => {
      const v = (el.value || '').trim().toLowerCase();
      let n = 0;
      document.querySelectorAll('#ctr_hit_list tbody tr').forEach(tr => {
        const hit = !v || (tr.dataset.txt || '').toLowerCase().includes(v);
        tr.style.display = hit ? '' : 'none';
        if (hit) n++;
      });
      if (!n) { /* 无命中不提示，避免干扰 */ }
    },
    pickctr: (el) => {
      const code = el.dataset.code || '';
      const T2 = (a, b) => ((localStorage.getItem('wms_lang') || 'zh') === 'en' ? b : a);
      if (!code) return toast(T2('这个 SKU 没挂款号，先在商品主数据里补款号',
        'This SKU has no style code; add one in item master data first'), 'err');
      const inp = document.getElementById('v3_spu');
      if (inp) inp.value = code;
      const btn = document.querySelector('[data-v3="loadspu"]');
      if (btn) btn.click();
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
          if (V3.b && V3.b.mode === 'out')
            return toast('系统里查不到「' + code + '」的库存，出库单不能现场新建款号', 'err');
          const box = document.getElementById('v3_newspu');
          const nm = document.getElementById('ns_name');
          if (box) { box.classList.remove('hidden'); if (nm && !nm.value) nm.value = code; }
          return toast('系统里没有「' + code + '」，已打开新建款号，填好点保存即可', 'err');
        }
      }
      if (V3.b.mode === 'out' && !((spu.variants || []).some(v => Number(v.total_qty || 0) > 0))) {
        return toast('「' + (spu.code || spu.name) + '」没有可用库存，不能出库', 'err');
      }
      if (V3.b.spu) U.stashMatrix(V3.b);   // 换款前先把当前款式的数量落进明细
      V3.b.loaded = V3.b.loaded || [];
      if (spu.code && !V3.b.loaded.some(c => String(c).toUpperCase() === String(spu.code).toUpperCase())) V3.b.loaded.push(spu.code);
      V3.b.spus = V3.b.spus || {};
      V3.b.spus[String(spu.code || '').toUpperCase()] = spu;
      V3.b.spu = spu;
      U.paintMatrix(V3.b.mode);
      U.paintLines();
      const h = document.getElementById('v3_hits'); if (h) h.innerHTML = '';
    },

    toggleNewSpu: () => {
      if (V3.b && V3.b.mode === 'out') return toast('出库单不能现场新建款号，只能选已有库存的款', 'err');
      const box = document.getElementById('v3_newspu');
      if (!box) return;
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        const c = document.getElementById('ns_code');
        if (c && !c.value) c.value = gv('v3_spu');
      }
    },

    /* 内联新建款号：款号可自填，颜色尺码自由填，保存后直接载入矩阵
       款号已经存在时 = 只追加颜色/尺码，已经填进矩阵的数量原样保留，不用重填 */
    savespu: async () => {
      if (V3.b && V3.b.mode === 'out') return toast('出库单不能现场新建款号，只能选已有库存的款', 'err');
      const code = gv('ns_code');
      const name = gv('ns_name');
      const colors = gv('ns_colors').split(/[,，]/).map(x => x.trim()).filter(Boolean);
      const sizes = gv('ns_sizes').split(/[,，]/).map(x => x.trim()).filter(Boolean);
      const custEl = document.getElementById('v3_cust');
      const pairs = [];
      (colors.length ? colors : ['-']).forEach(c => {
        (sizes.length ? sizes : ['-']).forEach(sz => pairs.push({ color: c, size: sz }));
      });
      // 先把当前矩阵里已经填的数量落进明细，后面重建矩阵不会丢
      if (V3.b && V3.b.spu) U.stashMatrix(V3.b);

      const exist = code ? await U.spuOf(code) : null;
      if (exist) {
        try {
          await api('/api/spus/' + exist.id + '/variants', { method: 'POST', body: { pairs: pairs } });
          U.drop('items'); U.drop('spu:' + String(code || '').toUpperCase());
          V3.b.spu = await U.spuOf(code);
          const inp = document.getElementById('v3_spu'); if (inp) inp.value = code;
          const box = document.getElementById('v3_newspu'); if (box) box.classList.add('hidden');
          U.paintMatrix(V3.b.mode);
          U.paintLines();
          toast('款号已存在，只追加颜色/尺码，已填数量保留');
        } catch (e) { toast(e.message || '追加失败', 'err'); }
        return;
      }
      if (!name) return toast('款名必填', 'err');
      try {
        const r = await api('/api/spus', { method: 'POST', body: {
          name: name, code: code || undefined,
          customer_id: custEl && custEl.value ? Number(custEl.value) : null } });
        const sp = r.data || {};
        await api('/api/spus/' + sp.id + '/variants', { method: 'POST', body: { pairs: pairs } });
        U.drop('items'); U.drop('spu:' + String(sp.code || '').toUpperCase());
        const spu = await U.spuOf(sp.code);
        V3.b.spu = spu;
        const inp = document.getElementById('v3_spu'); if (inp) inp.value = sp.code;
        const box = document.getElementById('v3_newspu'); if (box) box.classList.add('hidden');
        U.paintMatrix(V3.b.mode);
        U.paintLines();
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
    mxclear: () => {
      $$v('#v3mx .mx-in').forEach(i => { i.value = ''; i.style.borderColor = ''; i.style.background = ''; });
      $$v('#v3mx td[data-rowtot]').forEach(t => {
        if (t.childNodes[0]) t.childNodes[0].nodeValue = '0';
      });
      if (V3.b) { V3.b.rows = []; U.paintLines(); U.paintAdded(); U.mxSum(); }
    },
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
      U.stashMatrix(st);            // 提交前把各块矩阵里的数量都写进明细，别漏款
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
          rc_pallets: gv('v3_pal'), pallet_height: gv('v3_palh') || 80,
          items: items.map(r => ({ sku: r.sku, qty: Number(r.qty), expected_qty: Number(r.qty),
            diff_type: r.diff_type || 'none', remark: r.remark || '', line_status: 'ok',
            location: r.location || gv('v3_loc') || '' })),
        };
      } else {
        body = {
          customer_id: Number(gv('v3_cust')) || null, customer_ref: gv('v3_ref'),
          client_id: Number(gv('v3_client')) || null, client_po: gv('v3_clientpo'),
          due_date: gv('v3_due'), dest_country: gv('v3_dest'), remark: gv('v3_rm'),
          priority: gv('v3_prio') || 'normal',
          ship_to: gv('v3_shipto'), ship_contact: gv('v3_shipcontact'), ship_phone: gv('v3_shipphone'),
          cartons: (V3.b.boxPicks || []).map(p => ({ carton_id: p.carton_id, sku: p.sku,
            product_id: p.product_id, qty: p.qty, location: p.location })),
          pk_cartons: gv('v3_pk_ctn'), pk_gw_lbs: gv('v3_pk_gw'),
          pk_l: gv('v3_pk_l'), pk_w: gv('v3_pk_w'), pk_h: gv('v3_pk_h'), pk_cbm: gv('v3_pk_cbm'),
          items: items.map(r => ({ sku: r.sku, raw_text: r.sku, qty: Number(r.qty),
            remark: r.remark || '', line_status: 'ok', location: r.location || '' })),
        };
      }
      const trade = {
        sf_po: gv('v3_sfpo'), invoice_no: gv('v3_inv'), vessel: gv('v3_vessel'),
        pk_cartons: gv('v3_pk_ctn'), pk_gw_lbs: gv('v3_pk_gw'),
        pk_l: gv('v3_pk_l'), pk_w: gv('v3_pk_w'), pk_h: gv('v3_pk_h'), pk_cbm: gv('v3_pk_cbm'),
        voyage: gv('v3_voyage'), etd: gv('v3_etd'), awb: gv('v3_awb'), pro_no: gv('v3_pro'),
        via: gv('v3_via'), container_no: gv('v3_ctr'), price_term: 'DDP', payment_term: 'T/T',
      };
      const mix = U.palletMix(items, gv('v3_palh') || 80, gv('v3_palg') || 'style');
      trade.pallet_height = Number(gv('v3_palh') || 0);
      trade.pallet_group = gv('v3_palg') || 'style';
      trade.pallet_count = Number(gv('v3_pal') || 0);
      if (st.mode === 'out') {
        trade.pallet_auto = (D.getElementById('v3_pal') || {}).dataset
          ? (D.getElementById('v3_pal').dataset.auto === '0' ? 0 : 1) : 1;
      }
      V3.pending = { mode: st.mode, body: body, hdr: U.snapHdr(), spu: st.spu, mx: readMx(),
                     trade: trade };
      const total = items.reduce((a, r) => a + Number(r.qty || 0), 0);
      const custName = (custEl && custEl.selectedOptions[0]) ? custEl.selectedOptions[0].textContent : '-';
      const rcDim = (body.rc_l && body.rc_w && body.rc_h)
        ? body.rc_l + ' × ' + body.rc_w + ' × ' + body.rc_h + ' in' : '-';
      const pkDim = (body.pk_l && body.pk_w && body.pk_h)
        ? body.pk_l + ' × ' + body.pk_w + ' × ' + body.pk_h + ' in' : '-';
      const sumRow = st.mode === 'in'
        ? [['实收箱数 / 毛重', (body.rc_cartons || '-') + ' 箱 · ' + (body.rc_gw_lbs ? body.rc_gw_lbs + ' lbs' : '-')],
           ['每箱尺寸 / 体积', rcDim + ' · ' + (body.rc_cbm ? body.rc_cbm + ' CBM' : '-')],
           ['实际板数 / 装载高度', (body.rc_pallets || '按箱规推算') + ' 板 · ' + (body.pallet_height || 80) + '″'],
           ['入账件数', num(total) + ' 件']]
        : [['箱数 / 毛重', (body.pk_cartons || '-') + ' 箱 · ' + (body.pk_gw_lbs ? body.pk_gw_lbs + ' lbs' : '-')],
           ['每箱尺寸 / 体积', pkDim + ' · ' + (body.pk_cbm ? body.pk_cbm + ' CBM' : '-')],
           ['板数 / 装载高度', (trade.pallet_count || '按箱规推算') + ' 板 · ' + (trade.pallet_height || 80) + '″'],
           ['出库件数', num(total) + ' 件']];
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
        .concat(sumRow);
      const h = `<div class="kv-grid">${head2.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(String(v))}</b>`).join('')}</div>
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
    /* 把整张出库单从本车移除 */
    delorder: (el) => {
      const id = String(el.dataset.id || '');
      V3.sh.picks = V3.sh.picks.filter(p => String(p.order_id) !== id);
      U.paintShipLines();
    },
    /* 全部按未发数量填入，省得一行行敲 */
    shfill: () => {
      (V3.sh.picks || []).forEach(p => { p.qty = Number(p.remain) || 0; });
      U.paintShipLines();
    },
    ordpack: async (el) => {
      const id = el.dataset.id;
      try {
        const r = await api('/api/wms/orders/' + id + '/pack', { method: 'POST', body: {} });
        toast(r.msg || '已标备货');
        U.drop('orders'); openPage('order', true);
      } catch (e) { toast(e.message || '操作失败', 'err'); }
    },
    ordunpack: async (el) => {
      const id = el.dataset.id;
      try {
        const r = await api('/api/wms/orders/' + id + '/unpack', { method: 'POST', body: {} });
        toast(r.msg || '已撤销备货');
        U.drop('orders'); openPage('order', true);
      } catch (e) { toast(e.message || '操作失败', 'err'); }
    },

    submitship: async () => {
      const ps = (V3.sh.picks || []).filter(p => Number(p.qty) > 0);
      if (!ps.length) return toast('请选择需要发运的明细', 'err');
      // 第一步：先复核，把每张出库单的客户、品牌、本次件数与发完剩余摆出来
      if (!V3.sh.ok) return U.reviewShip(ps);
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
        toast(r.msg || ('已发运：' + ((r.data && r.data.no) || '')));
        V3.sh.ok = false;
        closeDrawer(); U.drop(); openPage('order');
      } catch (e) { toast(e.message, 'err'); }
    },
    vasdetail: (el) => (typeof vasDrawer === 'function' ? vasDrawer(el.dataset.id) : openPage('vas')),
    /* 出库建单时现场补「每箱件数」，存回商品档案，箱数立刻重算 */
    savepcs: async (el) => {
      const id = el.dataset.id;
      const inp = document.getElementById('pkpcs_' + id);
      const n = Number(inp ? inp.value : 0) || 0;
      if (!n) return toast('先填这款的每箱件数（PCS/CTN）', 'err');
      try {
        await api('/api/products/' + id, { method: 'PUT', body: { pcs_per_ctn: n } });
        // 界面上的箱规对象直接改掉，不重新拉接口，避免缓存和界面打架
        const sku = el.dataset.sku;
        ((V3.b.items) || []).forEach(x => { if (x.sku === sku) x.pcs_per_ctn = n; });
        (((V3.b.spu || {}).variants) || []).forEach(x => { if (x.sku === sku) x.pcs_per_ctn = n; });
        U.drop('items');
        U.paintMatrix(V3.b.mode);
        U.mxSum();
        toast('已把 ' + sku + ' 的每箱件数存进款档案，箱数已重算');
      } catch (e) { toast(e.message || '保存失败', 'err'); }
    },

    /* 运输状态：只是跟踪，不动库存 */
    shiparrive: async (el) => {
      const id = el.dataset.id;
      try {
        const r = await api('/api/wms/shipments/' + id + '/track', { method: 'POST', body: { action: 'arrive' } });
        toast(r.msg || '已标记到达');
        U.go('ship');
      } catch (e) { toast(e.message || '标记失败', 'err'); }
    },
    shipdelay: (el) => {
      const id = el.dataset.id;
      openDrawer('标记延迟', `
        <div class="f2">
          <div class="field" style="grid-column:1/-1"><span>延迟原因 *</span>
            <input id="dl_reason" placeholder="例如：港口拥堵 / 缺柜 / 客户改期"></div>
          <div class="field"><span>新的预计到货日 *</span><input id="dl_eta" type="date"></div>
        </div>
        <div class="mx-hint">只记录运输状态，不改动库存；每次修改都会留下时间、原因和操作人。</div>`,
        `<button class="btn-ghost" data-act="closeDrawer">取消</button>
         <button class="btn-green" data-v3="shipdelaysave" data-id="${id}">保存延迟</button>`);
    },
    shipdelaysave: async (el) => {
      const id = el.dataset.id;
      const reason = (document.getElementById('dl_reason').value || '').trim();
      const eta = document.getElementById('dl_eta').value || '';
      if (!reason || !eta) return toast('延迟原因和新的预计到货日都要填', 'err');
      try {
        const r = await api('/api/wms/shipments/' + id + '/track',
          { method: 'POST', body: { action: 'delay', reason: reason, eta: eta } });
        toast(r.msg || '已记为延迟');
        closeDrawer();
        U.go('ship');
      } catch (e) { toast(e.message || '保存失败', 'err'); }
    },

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

    imreport: async () => {
      const text = (V3.im && V3.im.text) || gv('im_text');
      if (!text) { toast('先读取粘贴内容', 'err'); return; }
      try {
        const r = await api('/api/wms/import/report', {
          method: 'POST',
          body: { customer_id: Number(gv('im_cust')) || null, text, header_map: V3.im.mapping || {} },
        });
        toast('已生成错误报告 ' + r.data.filename + '（' + r.data.rows + ' 行）');
        const a = document.createElement('a');
        a.href = '/api/wms/exports/' + r.data.id + '/file';
        a.download = r.data.filename;
        document.body.appendChild(a); a.click(); a.remove();
      } catch (e) { toast(e.message || '生成报告失败', 'err'); }
    },
    paste: () => { if (V3.b) V3.b.hdr = U.snapHdr(); openImport(); },
    imfile: () => {
      const f = document.getElementById('im_file');
      if (f) f.click();
    },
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
      // 把导入到的款载入数量矩阵，数量直接落进格子，用户还能改
      try {
        const bySku = {};
        (V3.b.items || []).forEach(i => { if (i.sku && i.spu) bySku[String(i.sku).toUpperCase()] = i.spu; });
        const codes = [];
        rows.forEach(r => {
          if (!r.sku) return;
          const code = bySku[String(r.sku).toUpperCase()];
          if (code && !codes.some(c => String(c).toUpperCase() === String(code).toUpperCase())) codes.push(code);
        });
        V3.b.loaded = V3.b.loaded || [];
        V3.b.spus = V3.b.spus || {};
        for (const code of codes) {
          const k = String(code).toUpperCase();
          if (!V3.b.spus[k]) {
            const sp = await U.spuOf(code);
            if (sp) V3.b.spus[k] = sp;
          }
          if (!V3.b.loaded.some(x => String(x).toUpperCase() === k)) V3.b.loaded.push(code);
        }
      } catch (e) { /* 载入矩阵失败不影响明细已加进来 */ }
      const imCid = Number(gv('im_cust')) || 0;
      if (imCid && V3.b && V3.b.hdr && !String(V3.b.hdr.v3_cust || '').trim()) {
        V3.b.hdr.v3_cust = String(imCid);   // 导入时选的客户顺手带进单头
      }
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
  D.addEventListener('input', e => {
    const el = e.target.closest('[data-live="1"][data-v3]');
    if (!el) return;
    const fn = ACT[el.dataset.v3];
    if (fn) fn(el);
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
    { key: 'master', label: '主数据', ge: 'Master Data', icon: '🗂', items: [{ k: 'item', t: '商品', te: 'Items' }, { k: 'cust', t: '客户', te: 'Customers' }, { k: 'client', t: '品牌', te: 'Clients' }, { k: 'sup', t: '供应商', te: 'Suppliers' }, { k: 'location', t: '库位', te: 'Lots' }] },
    { key: 'inbound', label: '入库', ge: 'Inbound', icon: '📥', items: [{ k: 'asn', t: '入库单', te: 'Inbound Orders' }, { k: 'lot', t: '来货批次', te: 'Batches' }] },
    { key: 'outbound', label: '出库', ge: 'Outbound', icon: '📤', items: [{ k: 'order', t: '出库单', te: 'Outbound Orders' }, { k: 'vas', t: '增值服务', te: 'Value-Added' }] },
    { key: 'inventory', label: '库存', ge: 'Inventory', icon: '📦', items: [{ k: 'invq', t: '库存查询', te: 'Inventory Query' }, { k: 'invlot', t: '批次库存', te: 'Stock by Batch' }, { k: 'ctr', t: '按柜号查货', te: 'Container Lookup' }, { k: 'move', t: '移库', te: 'Stock Transfer' }, { k: 'invlog', t: '库存流水', te: 'Inventory Log' }, { k: 'stocktake', t: '盘点', te: 'Stocktake' }, { k: 'qc', t: '货品检验', te: 'QC Check' }, { k: 'defect', t: '不良品', te: 'Defect Stock' }] },
    { key: 'money', label: '结算', ge: 'Settlement', icon: '💰', items: [{ k: 'settle', t: '仓储费结算', te: 'Storage Settlement' }, { k: 'export', t: '导出记录', te: 'Export History' }] },
    { key: 'help', label: '帮助', ge: 'Help', icon: '📖', items: [{ k: 'guide', t: '操作手册', te: 'Operations Manual' }] },
    { key: 'system', label: '系统', ge: 'System', icon: '⚙', items: [{ k: 'users', t: '用户', te: 'Users' }, { k: 'audit', t: '操作日志', te: 'Audit Log' }, { k: 'recycle', t: '回收站', te: 'Recycle Bin' }, { k: 'lookup', t: '扫码查询', te: 'Scan Lookup' }] },
  );
  TITLES.cust = '客户'; TITLES.cust_en = 'Customers';
  TITLES.client = '品牌'; TITLES.client_en = 'Clients';
  TITLES.sup = '供应商'; TITLES.sup_en = 'Suppliers';
  TITLES.guide = '操作手册'; TITLES.guide_en = 'Operations Manual';
  RO_PAGES.add('guide');
  TITLES.lot = '来货批次'; TITLES.lot_en = 'Batches';
  // 菜单里有但 TITLES 漏了会导致 go() 回落到工作台（按钮点了没反应）
  TITLES.move = '移库'; TITLES.move_en = 'Stock Transfer';
  TITLES.ctr = '按柜号查货'; TITLES.ctr_en = 'Container Lookup';
  TITLES.recycle = '回收站'; TITLES.recycle_en = 'Recycle Bin';
  TITLES.invlot = '批次库存'; TITLES.invlot_en = 'Stock by Batch';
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
