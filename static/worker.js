/* 工人作业页：正常字号，入库/出库 + 扫码 + 未建档现场新建 */
(function () {
  const $ = (id) => document.getElementById(id);
  const S = { user: null, mode: 'inbound', product: null, qty: 1, scanner: null, busy: false, locs: [], itf: null };

  function toast(msg, kind) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(t._h);
    t._h = setTimeout(() => { t.className = 'toast'; }, 2600);
  }
  async function api(path, opts = {}) {
    try {
      const res = await fetch(path, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        credentials: 'same-origin',
      });
      return await res.json().catch(() => ({ ok: false, error: '服务器没有返回内容' }));
    } catch (e) {
      return { ok: false, error: '网络不好，请稍后再试' };
    }
  }
  function beep(freq) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq || 880; o.type = 'sine';
      o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(.2, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .12);
      o.start(); o.stop(ctx.currentTime + .12);
      setTimeout(() => ctx.close(), 400);
    } catch (e) {}
  }

  /* ---------- 登录 ---------- */
  async function boot() {
    const me = await api('/api/me');
    if (me.ok && me.user) { S.user = me.user; enter(); }
    else { document.querySelectorAll('.screen').forEach(s => s.classList.remove('show')); $('gate').classList.add('show'); }
  }
  $('gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await api('/api/login', { method: 'POST', body: { username: $('gu').value.trim(), password: $('gp').value } });
    if (!r.ok) { $('gateErr').textContent = '账号或密码不正确'; return; }
    S.user = r.user;
    $('gateErr').textContent = '';
    enter();
  });
  $('btnLogout').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    location.reload();
  });

  function enter() {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('show'));
    $('main').classList.add('show');
    $('uname').textContent = S.user.name || S.user.username;
    loadLocs();
    loadRecent();
    setMode('inbound');
    const q = new URLSearchParams(location.search).get('code');
    if (q) { $('codeInput').value = q; lookup(q); }
  }

  async function loadLocs() {
    const r = await api('/api/locations');
    if (r.ok) {
      S.locs = r.data;
      $('nLoc').innerHTML = r.data.map(l => `<option value="${l.code}">${l.code}${l.description ? ' · ' + l.description : ''}</option>`).join('');
    }
  }

  /* ---------- 模式 ---------- */
  function setMode(mode) {
    S.mode = mode;
    document.querySelectorAll('#seg button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    const isVas = mode === 'vas';
    const scanrow = document.querySelector('.scanrow');
    const recent = document.querySelector('.recent');
    if (scanrow) scanrow.style.display = isVas ? 'none' : '';
    if (recent) recent.style.display = isVas ? 'none' : '';
    if (isVas) {
      ['pcard', 'newCard', 'qtybar', 'submit', 'clear', 'locRow', 'emptyTip'].forEach(id => {
        const el = $(id); if (el) el.classList.add('hidden');
      });
      $('vasWrap').classList.remove('hidden');
      loadVas();
    } else {
      $('vasWrap').classList.add('hidden');
      if (!S.product) $('emptyTip').classList.remove('hidden');
    }
    const out = mode === 'outbound';
    const btn = $('submit');
    btn.textContent = out ? '确认出库' : '确认入库';
    btn.classList.toggle('out', out);
    $('qtyHint').textContent = S.product ? (S.product.unit || '') : '';
    $('camTitle').textContent = out ? '扫码出库' : '扫码入库';
    $('codeInput').placeholder = out ? '扫码，或输入要出库的 SKU / 条码' : '扫码，或输入 SKU / 条码';
    if (S.product) {
      const p = S.product;
      const top = (p.locs && p.locs.length) ? p.locs.slice().sort((a, b) => b.qty - a.qty)[0].location : '';
      const def = out ? top : (S.locs[0] ? S.locs[0].code : '');
      if ($('moveLoc')) $('moveLoc').value = def;
    }
  }
  document.querySelectorAll('#seg button').forEach(b => b.addEventListener('click', () => {
    const mode = b.dataset.mode;
    setMode(mode);
    if (mode !== 'vas') clearSelection();
  }));

  /* ---------- 扫码 ---------- */
  $('codeInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const v = e.target.value.trim(); if (v) lookup(v); }
  });
  $('camBtn').addEventListener('click', openCam);
  $('camClose').addEventListener('click', closeCam);

  async function openCam() {
    $('camOverlay').classList.remove('hidden');
    $('reader').innerHTML = '';
    if (!window.Html5Qrcode) { toast('相机组件未加载，请手动输入', 'err'); return; }
    try {
      const F = window.Html5QrcodeSupportedFormats;
      S.scanner = new Html5Qrcode('reader', {
        verbose: false,
        // 一维码走 ZXing，别用浏览器原生 BarcodeDetector（多数手机只认二维码）
        experimentalFeatures: { useBarCodeDetectorIfSupported: false },
        formatsToSupport: F ? [F.QR_CODE, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E,
                               F.CODE_128, F.CODE_39, F.CODE_93, F.ITF].filter(v => v !== undefined) : undefined,
      });
      await S.scanner.start({ facingMode: 'environment' },
        {
          fps: 12,
          // 不传 qrbox：ZXing 扫整帧；视觉上的 4:1 扁长框由 #reader::after 画
          aspectRatio: 1.7778,
          videoConstraints: {
            facingMode: 'environment',
            width: { ideal: 1920 }, height: { ideal: 1080 },
            advanced: [{ focusMode: 'continuous' }],
          },
          disableFlip: true,
        },
        onDecoded, () => {});
      applyTrackTuning();
      // 吊牌 ITF-14 兜底：ZXing 读不出时用自研游程解码再扫一遍
      if (window.Scan1D) {
        const v = document.querySelector('#reader video');
        if (v) S.itf = Scan1D.attach(v, onDecoded);
      }
    } catch (e) {
      toast('相机打不开，请允许使用相机或用输入框', 'err');
    }
  }
  const pickEl = $('camPick');
  if (pickEl) pickEl.addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    let box = document.getElementById('fileScanBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'fileScanBox';
      box.style.cssText = 'position:fixed;left:-9999px;top:0;width:320px;height:200px;overflow:hidden';
      document.body.appendChild(box);
    }
    await closeCam();
    try {
      const sc = new Html5Qrcode('fileScanBox', {
        verbose: false,
        formatsToSupport: window.Html5QrcodeSupportedFormats
          ? [window.Html5QrcodeSupportedFormats.QR_CODE, window.Html5QrcodeSupportedFormats.EAN_13,
             window.Html5QrcodeSupportedFormats.EAN_8, window.Html5QrcodeSupportedFormats.UPC_A,
             window.Html5QrcodeSupportedFormats.UPC_E, window.Html5QrcodeSupportedFormats.CODE_128,
             window.Html5QrcodeSupportedFormats.CODE_39, window.Html5QrcodeSupportedFormats.CODE_93,
             window.Html5QrcodeSupportedFormats.ITF].filter(v => v !== undefined)
          : undefined,
      });
      const r = await sc.scanFileV2(f, false);
      await lookup(r.decodedText);
    } catch (err) {
      try {
        if (window.Scan1D) { const c = await Scan1D.decodeImage(f); await lookup(c); return; }
      } catch (e2) {}
      toast('这张图里没认出条码，靠近一点重拍', 'err');
    }
  });


  /* ---------- 摄像头微调：自动对焦 / 数字变焦 / 手电 ---------- */
  const CamState = { zoom: 1, torch: false, caps: null };
  async function applyTrackTuning() {
    try {
      const v = document.querySelector('#reader video');
      const stream = v && v.srcObject;
      const track = stream && stream.getVideoTracks()[0];
      if (!track) return;
      CamState.track = track;
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      CamState.caps = caps;
      if (caps.focusMode && caps.focusMode.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      }
      if (caps.zoom) {
        const z = Math.min(Math.max(2, caps.zoom.min), caps.zoom.max);
        try { await track.applyConstraints({ advanced: [{ zoom: z }] }); CamState.zoom = z; } catch (e) {}
      }
    } catch (e) {}
  }
  async function toggleTorch() {
    const t = CamState.track; if (!t) return;
    try {
      CamState.torch = !CamState.torch;
      await t.applyConstraints({ advanced: [{ torch: CamState.torch }] });
    } catch (e) { toast('这台手机不支持手电', 'err'); }
  }
  async function cycleZoom() {
    const t = CamState.track, caps = CamState.caps; if (!t || !caps || !caps.zoom) return;
    const next = CamState.zoom >= 3 ? 1 : Math.min(3, Math.round(CamState.zoom + 1));
    try { await t.applyConstraints({ advanced: [{ zoom: next }] }); CamState.zoom = next; toast('变焦 ' + next + '×'); } catch (e) {}
  }
  const torchBtn = $('camTorch'), zoomBtn = $('camZoom');
  if (torchBtn) torchBtn.addEventListener('click', toggleTorch);
  if (zoomBtn) zoomBtn.addEventListener('click', cycleZoom);

  async function closeCam() {
    $('camOverlay').classList.add('hidden');
    if (S.itf) { try { Scan1D.stop(S.itf); } catch (e) {} S.itf = null; }
    if (S.scanner) { try { await S.scanner.stop(); S.scanner.clear(); } catch (e) {} S.scanner = null; }
  }
  async function onDecoded(text) {
    if (S.busy) return;
    S.busy = true;
    beep(1000);
    await closeCam();
    await lookup(text);
    S.busy = false;
  }

  /* ---------- 查商品 / 未建档 ---------- */
  async function lookup(code) {
    $('codeInput').value = '';
    const r = await api('/api/scan?code=' + encodeURIComponent(code));
    if (r.ok) { showProduct(r.data, r.variants || [], r.moves || []); return; }
    if (S.mode === 'outbound') {
      clearSelection();
      toast('没有这个商品，出库前要先建档（切到入库）', 'err');
      beep(240);
      return;
    }
    showNew(code);
  }

  const COLOR_SWATCH = [
    [/黑|black/i, '#111827'], [/白|white/i, '#f8fafc'], [/灰|grey|gray/i, '#9ca3af'],
    [/蓝|blue/i, '#3b82f6'], [/红|red/i, '#ef4444'], [/绿|green/i, '#22c55e'],
    [/米|beige|sand/i, '#e7d3b3'], [/粉|pink/i, '#f9a8d4'], [/黄|yellow/i, '#facc15'],
    [/棕|咖|brown/i, '#92400e'], [/紫|purple/i, '#a855f7'],
  ];
  const swatch = c => {
    for (const [re, col] of COLOR_SWATCH) if (re.test(c || '')) return col;
    return '#cbd5e1';
  };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function showProduct(p, variants, moves) {
    S.product = p;
    S.qty = 1;
    $('newCard').classList.add('hidden');
    $('pcard').classList.remove('hidden');
    const spec = [p.color, p.size].filter(Boolean).join(' / ');
    $('pName').textContent = (p.spu_name || p.name) + (spec ? '（' + spec + '）' : '');
    $('pMeta').textContent = [p.sku, spec, p.barcode].filter(Boolean).join(' · ');
    $('pTotal').textContent = p.total_qty;
    $('pUnit').textContent = p.unit || '件';

    const info = [
      ['货主 / 公司', p.customer || '—'],
      ['供应商 / 来源', p.supplier_name || '—'],
      ['品牌', p.brand || '—'],
      ['原产地', p.origin_country || '—'],
      ['HS 编码', p.hs_code || '—'],
      ['申报品名', p.declared_name || '—'],
    ];
    $('pInfo').innerHTML = info.map(([k, v], i) =>
      `<div class="pi${i === 5 ? ' wide' : ''}">${k}<b>${esc(v)}</b></div>`).join('');

    $('pLocs').innerHTML = (p.locs && p.locs.length)
      ? p.locs.map(l => `<span>${esc(l.location)} <b>${l.qty}</b></span>`).join('')
      : '<span>暂无库存</span>';
    $('pLocHint').textContent = p.low ? '低于安全库存 ' + p.safety_stock : '';

    // 颜色 × 尺码 矩阵
    const colors = [], sizes = [], cell = {};
    variants.forEach(v => {
      const c = v.color || '—', z = v.size || '—';
      if (!colors.includes(c)) colors.push(c);
      if (!sizes.includes(z)) sizes.push(z);
      cell[c + '|' + z] = v;
    });
    const idx = arr => arr.slice().sort((a, b) => a.localeCompare(b, 'zh'));
    const cs = idx(colors), zs = idx(sizes);
    let mx = '<table class="matrix"><thead><tr><th class="rowh">颜色／尺码</th>' +
      zs.map(z => `<th>${esc(z)}</th>`).join('') + '</tr></thead><tbody>';
    cs.forEach(c => {
      mx += `<tr><td class="rowh"><span class="dot" style="background:${swatch(c)}"></span>${esc(c)}</td>`;
      zs.forEach(z => {
        const v = cell[c + '|' + z];
        if (!v) { mx += '<td class="q0">—</td>'; return; }
        const cur = v.sku === p.sku ? ' cur' : '';
        const q0 = v.qty ? '' : ' q0';
        mx += `<td class="${(cur + q0).trim()}" data-sku="${esc(v.sku)}">${v.qty || 0}</td>`;
      });
      mx += '</tr>';
    });
    mx += '</tbody></table>';
    $('pMatrix').innerHTML = mx;
    $('pVarTotal').textContent = '同款合计 ' + (p.variant_total || 0) + (p.unit || '件');

    $('pMoves').innerHTML = (moves && moves.length)
      ? moves.map(m => `<li><span><span class="tag ${m.type === 'outbound' ? 'out' : ''}">${m.type === 'inbound' ? '入库' : '出库'}</span>${m.qty}${p.unit || ''} · ${esc(m.location || '')}</span><span class="muted">${(m.created_at || '').slice(5, 16)}</span></li>`).join('')
      : '<li class="muted">还没有出入库记录</li>';

    // 库位下拉：入库默认 A-01，出库默认库存最多的库位
    const top = (p.locs && p.locs.length) ? p.locs.slice().sort((a, b) => b.qty - a.qty)[0].location : '';
    const def = S.mode === 'inbound' ? (S.locs[0] ? S.locs[0].code : '') : top;
    $('moveLoc').innerHTML = '<option value="">自动选择</option>' + S.locs.map(l =>
      `<option value="${esc(l.code)}" ${l.code === def ? 'selected' : ''}>${esc(l.code)}${l.description ? ' · ' + esc(l.description) : ''}</option>`).join('');
    $('locRow').classList.remove('hidden');

    $('qty').value = 1;
    $('qtyHint').textContent = p.unit || '';
    $('qtybar').classList.remove('hidden');
    $('submit').classList.remove('hidden');
    $('clear').classList.remove('hidden');
    $('emptyTip').classList.add('hidden');
    $('submit').disabled = false;
  }

  // 点矩阵里其它码数 → 直接切过去看
  $('pMatrix').addEventListener('click', e => {
    const td = e.target.closest('td[data-sku]');
    if (td && td.dataset.sku !== (S.product && S.product.sku)) lookup(td.dataset.sku);
  });

  function showNew(code) {
    S.product = null;
    $('pcard').classList.add('hidden');
    $('qtybar').classList.add('hidden');
    $('submit').classList.add('hidden');
    $('clear').classList.add('hidden');
    $('emptyTip').classList.add('hidden');
    $('newCard').classList.remove('hidden');
    $('nBarcode').value = code;
    $('nName').value = '';
    $('nColor').value = ''; $('nSize').value = '';
    S.qty = 1;
    loadSpuOptions();
    setTimeout(() => $('nName').focus(), 50);
  }

  async function loadSpuOptions() {
    const sel = $('nSpu');
    sel.innerHTML = '<option value="">新建一个款式</option>';
    const r = await api('/api/spus');
    if (!r.ok) return;
    r.data.forEach(sp => {
      const o = document.createElement('option');
      o.value = sp.id;
      o.textContent = sp.code + ' · ' + sp.name;
      sel.appendChild(o);
    });
  }

  function clearSelection() {
    S.product = null;
    S.qty = 1;
    ['pcard', 'newCard', 'qtybar', 'submit', 'clear', 'locRow'].forEach(id => $(id).classList.add('hidden'));
    $('emptyTip').classList.remove('hidden');
  }
  $('clear').addEventListener('click', clearSelection);

  /* ---------- 数量 ---------- */
  function setQty(v) {
    S.qty = Math.min(9999, Math.max(1, Math.round(Number(v) || 1)));
    $('qty').value = S.qty;
  }
  $('minus').addEventListener('click', () => setQty(S.qty - 1));
  $('plus').addEventListener('click', () => setQty(S.qty + 1));
  $('qty').addEventListener('input', () => {
    const n = parseInt($('qty').value, 10);
    if (!isNaN(n)) S.qty = Math.min(9999, Math.max(1, n));
  });
  $('qty').addEventListener('blur', () => setQty($('qty').value));

  /* ---------- 提交出入库 ---------- */
  $('submit').addEventListener('click', async () => {
    if (!S.product) return;
    $('submit').disabled = true;
    const r = await api('/api/movements', {
      method: 'POST',
      body: { type: S.mode, sku: S.product.sku, qty: S.qty, location: ($('moveLoc').value || ''), auto: !$('moveLoc').value },
    });
    $('submit').disabled = false;
    if (!r.ok) { toast(r.error || '提交失败', 'err'); beep(240); return; }
    beep(1320);
    toast((S.mode === 'outbound' ? '出库成功 · ' : '入库成功 · ') + r.data.name + ' ' + r.data.qty + '，现库存 ' + r.data.after, 'ok');
    clearSelection();
    loadRecent();
  });

  /* ---------- 新建并入库 ---------- */
  $('createBtn').addEventListener('click', async () => {
    const name = $('nName').value.trim();
    if (!name) { toast('请填写商品名称', 'err'); $('nName').focus(); return; }
    $('createBtn').disabled = true;
    const r = await api('/api/products/quick', {
      method: 'POST',
      body: {
        barcode: $('nBarcode').value.trim(),
        name,
        category: $('nCat').value.trim(),
        unit: $('nUnit').value.trim() || '件',
        safety_stock: Number($('nSafety').value || 0),
        location: $('nLoc').value,
        qty: S.qty,
        spu_id: $('nSpu').value ? Number($('nSpu').value) : null,
        color: $('nColor').value.trim(),
        size: $('nSize').value.trim(),
      },
    });
    $('createBtn').disabled = false;
    if (!r.ok) { toast(r.error || '建档失败', 'err'); return; }
    beep(1320);
    toast('已建档 ' + r.data.sku + '，入库 ' + (r.data.qty || 0) + '，现库存 ' + (r.data.after != null ? r.data.after : 0), 'ok');
    $('nCat').value = ''; $('nUnit').value = ''; $('nSafety').value = '0';
    clearSelection();
    loadRecent();
  });


  /* ---------- 增值工单 ---------- */
  const VAS_SVC = { retag: '换吊牌', repack: '换包装', relabel: '重贴箱唛', inspect: '开箱查验', defect: '不良品处理' };
  let vasStatus = 'open', vasPick = null, vasRows = {};

  async function loadVas() {
    const ul = $('vasList');
    ul.innerHTML = '<li class="muted">加载中…</li>';
    const r = await api('/api/wms/vas?status=' + vasStatus);
    if (!r.ok) { ul.innerHTML = '<li class="muted">加载失败，稍后重试</li>'; return; }
    const rows = r.data || [];
    if (!rows.length) {
      ul.innerHTML = `<li class="muted">${vasStatus === 'open' ? '现在没有待处理的增值工单' : '还没有完成的工单'}</li>`;
      return;
    }
    vasRows = {};
    rows.forEach(v => { vasRows[v.id] = v; });
    ul.innerHTML = rows.map(v => {
      const prio = v.priority === 'critical' ? '特急' : (v.priority === 'urgent' ? '加急' : '');
      const cls = v.priority === 'critical' ? 'crit' : (v.priority === 'urgent' ? 'urg' : '');
      const stTxt = v.status === 'working' ? '作业中' : (v.status === 'done' ? '已完成' : (v.status === 'cancelled' ? '已取消' : '待认领'));
      return `<li class="vitem ${cls}">
        <div class="vrow"><b>${v.no}</b><span class="vsvc">${VAS_SVC[v.service_type] || v.service_type}</span>
          ${prio ? `<span class="vprio">${prio}</span>` : ''}
          <span class="vmuted" style="margin-left:auto">${stTxt}</span></div>
        <div class="vmeta">${v.customer || '-'} · ${v.target_ref || '-'}${v.sku ? ' · ' + v.sku : ''} · ${v.qty || 0} 件</div>
        ${v.note ? `<div class="vnote">${v.note}</div>` : ''}
        <div class="vacts">
          ${v.status === 'pending' ? `<button class="vbtn" data-claim="${v.id}">认领</button>` : ''}
          ${v.status === 'working' ? `<button class="vbtn ok" data-done="${v.id}">完成</button>` : ''}
          ${v.status === 'done' ? `<span class="vmuted">${v.assignee || ''} ${(v.done_at || '').slice(5, 16)}</span>` : ''}
        </div></li>`;
    }).join('');
  }

  $('vasList').addEventListener('click', async (e) => {
    const c = e.target.closest('[data-claim]');
    const d = e.target.closest('[data-done]');
    if (c) {
      const r = await api('/api/wms/vas/' + c.dataset.claim + '/claim', { method: 'POST', body: {} });
      if (!r.ok) return toast(r.error || '认领失败', 'err');
      beep(1320); toast('已认领，可以开始作业', 'ok'); loadVas();
    }
    if (d) {
      vasPick = d.dataset.done;
      const vr = vasRows[vasPick] || {};
      $('vsSku').value = vr.sku || '';
      $('vasSheet').classList.remove('hidden');
      $('vsNote').value = ''; $('vsQty').value = '0'; $('vsType').value = ''; $('vsLoc').value = '';
      $('vsTitle').textContent = '完成工单';
      $('vasSheet').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  $('vsCancel').addEventListener('click', () => $('vasSheet').classList.add('hidden'));
  $('vasRefresh').addEventListener('click', loadVas);
  $('vasFilter').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    vasStatus = b.dataset.v;
    Array.from($('vasFilter').children).forEach(x => x.classList.toggle('on', x === b));
    loadVas();
  });

  $('vsSubmit').addEventListener('click', async () => {
    if (!vasPick) return;
    $('vsSubmit').disabled = true;
    const r = await api('/api/wms/vas/' + vasPick + '/done', {
      method: 'POST',
      body: {
        result_note: ($('vsNote').value || '').trim(),
        defect_qty: Number($('vsQty').value || 0),
        defect_type: ($('vsType').value || '').trim(),
        location: ($('vsLoc').value || '').trim(),
        sku: ($('vsSku').value || '').trim(),
      },
    });
    $('vsSubmit').disabled = false;
    if (!r.ok) return toast(r.error || '提交失败', 'err');
    beep(1320);
    toast('工单已完成' + (Number($('vsQty').value || 0) > 0 ? '，不良品已转入不良库存' : ''), 'ok');
    $('vasSheet').classList.add('hidden');
    vasPick = null;
    loadVas();
  });

  /* ---------- 最近记录 ---------- */
  async function loadRecent() {
    const r = await api('/api/movements?limit=6');
    if (!r.ok) return;
    const ul = $('recentList');
    if (!r.data.length) { ul.innerHTML = '<li class="muted">还没有记录</li>'; return; }
    ul.innerHTML = r.data.map(m => `
      <li>
        <span><span class="tag ${m.type === 'outbound' ? 'out' : ''}">${m.type === 'inbound' ? '入库' : '出库'}</span>
          <b>${m.name}</b> ${m.qty}${m.unit || ''}</span>
        <span class="muted">${m.location} · ${(m.created_at || '').slice(11, 16)}</span>
      </li>`).join('');
  }

  boot();
})();
