/* 仓库工人扫码 · 极简版：只有 入库 / 出库 两个动作 */
(function () {
  const $ = (id) => document.getElementById(id);
  const S = { user: null, mode: null, product: null, qty: 1, scanner: null, busy: false };

  /* ---------- 小工具 ---------- */
  function show(name) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('show'));
    const el = document.getElementById(name);
    if (el) el.classList.add('show');
  }
  async function api(path, opts = {}) {
    try {
      const res = await fetch(path, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        credentials: 'same-origin',
      });
      const j = await res.json().catch(() => ({}));
      return j;
    } catch (e) {
      return { ok: false, error: '网络不好，请等几秒再试' };
    }
  }
  function beep(freq = 880, dur = 0.12) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = freq; o.type = 'sine';
      o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      o.start(); o.stop(ctx.currentTime + dur);
      setTimeout(() => ctx.close(), (dur + 0.2) * 1000);
    } catch (e) {}
  }
  function say(text) {
    try {
      if (!window.speechSynthesis) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN'; u.rate = 1; u.pitch = 1;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  const modeText = () => (S.mode === 'outbound' ? '出库' : '入库');

  /* ---------- 登录 ---------- */
  async function boot() {
    const me = await api('/api/me');
    if (me.ok && me.user) {
      S.user = me.user;
      $('uname').textContent = me.user.name || me.user.username;
      show('home');
    } else {
      show('gate');
    }
  }
  $('gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await api('/api/login', {
      method: 'POST',
      body: { username: $('gu').value.trim(), password: $('gp').value },
    });
    if (!r.ok) {
      $('gateErr').textContent = '账号或密码不对，请再试一次';
      beep(220, 0.25);
      return;
    }
    S.user = r.user;
    $('uname').textContent = r.user.name || r.user.username;
    $('gateErr').textContent = '';
    $('gp').value = '';
    show('home');
  });
  $('btnLogout').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    S.user = null;
    stopScan();
    show('gate');
  });

  /* ---------- 选 入库 / 出库 ---------- */
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => startScan(btn.dataset.mode));
  });

  /* ---------- 摄像头 ---------- */
  function startScan(mode) {
    S.mode = mode;
    S.product = null;
    $('scanTitle').textContent = '正在' + modeText();
    $('scanTitle').style.color = mode === 'outbound' ? '#c2410c' : '#16805a';
    show('scan');
    openCamera();
  }
  async function openCamera() {
    await stopScan();
    const el = $('reader');
    el.innerHTML = '';
    if (!window.Html5Qrcode) {
      $('reader').innerHTML = '<div style="color:#fff;padding:22px;font-size:18px;text-align:center">相机程序没加载好，下面直接输入编号也可</div>';
      return;
    }
    try {
      S.scanner = new Html5Qrcode('reader', { verbose: false });
      await S.scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 260, height: 260 }, aspectRatio: 1.0 },
        onDecoded,
        () => {}
      );
    } catch (e) {
      $('reader').innerHTML =
        '<div style="color:#fff;padding:22px;font-size:18px;text-align:center;line-height:1.6">打不开相机<br>请允许「使用相机」，或用下面的输入框</div>';
    }
  }
  async function stopScan() {
    if (S.scanner) {
      try { await S.scanner.stop(); S.scanner.clear(); } catch (e) {}
      S.scanner = null;
    }
  }
  $('scanBack').addEventListener('click', async () => {
    await stopScan();
    show('home');
  });
  $('scanReset').addEventListener('click', () => openCamera());

  async function onDecoded(text) {
    if (S.busy) return;
    S.busy = true;
    beep(1000, 0.1);
    await stopScan();
    await lookup(text);
    S.busy = false;
  }
  $('manualGo').addEventListener('click', async () => {
    const code = $('manualCode').value.trim();
    if (!code) return;
    $('manualCode').value = '';
    await stopScan();
    await lookup(code);
  });

  /* ---------- 查商品 ---------- */
  async function lookup(code) {
    const r = await api('/api/product?sku=' + encodeURIComponent(code));
    if (!r.ok) {
      fail('这个编号没有登记', '请找办公室的同事');
      return;
    }
    S.product = r.data;
    S.qty = 1;
    $('cName').textContent = r.data.name;
    $('cStock').textContent = r.data.total_qty;
    $('cUnit').textContent = r.data.unit || '';
    $('cQty').textContent = 1;
    $('confMode').textContent = modeText();
    $('confMode').style.color = S.mode === 'outbound' ? '#c2410c' : '#16805a';
    $('cOk').textContent = '确认' + modeText();
    $('cOk').style.background = S.mode === 'outbound' ? '#c2410c' : '#16805a';
    say(r.data.name);
    show('confirm');
  }

  /* ---------- 数量 ---------- */
  $('qMinus').addEventListener('click', () => {
    S.qty = Math.max(1, S.qty - 1);
    $('cQty').textContent = S.qty;
  });
  $('qPlus').addEventListener('click', () => {
    S.qty = Math.min(9999, S.qty + 1);
    $('cQty').textContent = S.qty;
  });
  $('cCancel').addEventListener('click', async () => {
    show('scan');
    await openCamera();
  });

  /* ---------- 提交 ---------- */
  $('cOk').addEventListener('click', async () => {
    if (!S.product) return;
    $('cOk').disabled = true;
    const r = await api('/api/movements', {
      method: 'POST',
      body: { type: S.mode, sku: S.product.sku, qty: S.qty, auto: true },
    });
    $('cOk').disabled = false;
    if (!r.ok) {
      fail(r.error || '提交失败', '请再试一次');
      return;
    }
    const d = r.data || {};
    beep(1320, 0.16);
    $('doneMsg').textContent = modeText() + '成功 · ' + (d.name || '') + ' ' + (d.qty || S.qty);
    $('doneSub').textContent = '现在库存 ' + (d.after != null ? d.after : '') + '，马上继续扫…';
    say(modeText() + '成功');
    show('done');
    setTimeout(async () => {
      show('scan');
      await openCamera();
    }, 2200);
  });

  /* ---------- 错误 ---------- */
  function fail(msg, sub) {
    beep(200, 0.3);
    $('errMsg').textContent = msg;
    document.querySelector('#err .sub').textContent = sub || '';
    say(msg);
    show('err');
  }
  $('errBack').addEventListener('click', async () => {
    show('scan');
    await openCamera();
  });

  boot();
})();
