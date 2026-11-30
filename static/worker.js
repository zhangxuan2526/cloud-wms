/* 工人作业页：正常字号，入库/出库 + 扫码 + 未建档现场新建 */
(function () {
  const $ = (id) => document.getElementById(id);
  const S = { user: null, mode: 'inbound', product: null, qty: 1, scanner: null, busy: false, locs: [] };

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
    const out = mode === 'outbound';
    const btn = $('submit');
    btn.textContent = out ? '确认出库' : '确认入库';
    btn.classList.toggle('out', out);
    $('qtyHint').textContent = S.product ? (S.product.unit || '') : '';
    $('camTitle').textContent = out ? '扫码出库' : '扫码入库';
    $('codeInput').placeholder = out ? '扫码，或输入要出库的 SKU / 条码' : '扫码，或输入 SKU / 条码';
  }
  document.querySelectorAll('#seg button').forEach(b => b.addEventListener('click', () => {
    setMode(b.dataset.mode);
    clearSelection();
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
          fps: 8,
          // 宽扁取景框：一维码横放也留够余量；比整屏更容易对上焦
          qrbox: (vw, vh) => {
            const w = Math.min(vw * 0.92, 640);
            const h = Math.min(vh * 0.5, 260);
            return { width: Math.round(w), height: Math.round(h) };
          },
          aspectRatio: 1.777,
          videoConstraints: {
            facingMode: 'environment',
            width: { ideal: 1920 }, height: { ideal: 1080 },
            advanced: [{ focusMode: 'continuous' }],
          },
          disableFlip: true,
        },
        onDecoded, () => {});
      applyTrackTuning();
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
    const r = await api('/api/product?sku=' + encodeURIComponent(code));
    if (r.ok) { showProduct(r.data); return; }
    if (S.mode === 'outbound') {
      clearSelection();
      toast('没有这个商品，出库前要先建档（切到入库）', 'err');
      beep(240);
      return;
    }
    showNew(code);
  }

  function showProduct(p) {
    S.product = p;
    S.qty = 1;
    $('newCard').classList.add('hidden');
    $('pcard').classList.remove('hidden');
    $('pName').textContent = p.name;
    const spec = [p.color, p.size].filter(Boolean).join(' / ');
    $('pMeta').textContent = [p.sku, spec, p.barcode, p.category].filter(Boolean).join(' · ');
    $('pName').textContent = (p.spu_name || p.name) + (spec ? '（' + spec + '）' : '');
    $('pTotal').textContent = p.total_qty;
    $('pUnit').textContent = p.unit || '';
    $('pLocs').innerHTML = (p.locs && p.locs.length)
      ? p.locs.map(l => `<span>${l.location} <b>${l.qty}</b></span>`).join('')
      : '<span>暂无库存</span>';
    $('qty').value = 1;
    $('qtyHint').textContent = p.unit || '';
    $('qtybar').classList.remove('hidden');
    $('submit').classList.remove('hidden');
    $('clear').classList.remove('hidden');
    $('emptyTip').classList.add('hidden');
    $('submit').disabled = false;
  }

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
    ['pcard', 'newCard', 'qtybar', 'submit', 'clear'].forEach(id => $(id).classList.add('hidden'));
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
      body: { type: S.mode, sku: S.product.sku, qty: S.qty, auto: true },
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
