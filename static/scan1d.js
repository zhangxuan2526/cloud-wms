/* ============================================================
   Scan1D —— 服装吊牌一维码兜底解码器（纯 JS，无依赖）
   为什么要有它：手机上的 ZXing 对细长 ITF-14 吊牌码经常读不出
   （静区太窄、宽窄比超范围就放弃），而吊牌码绝大多数是
   ITF(Interleaved 2 of 5) / Code128。这里直接用“逐行游程”算，
   只要条码横向铺满画面就能解，专门给 ITF-14 兜底。
   用法：
     const h = Scan1D.attach(videoEl, code => {...});   // 持续扫
     Scan1D.stop(h);
     Scan1D.decodeImage(file).then(code => ...);        // 照片兜底
   ============================================================ */
(function () {
  const ITF = {
    '00110': '0', '10001': '1', '01001': '2', '11000': '3', '00101': '4',
    '10100': '5', '01100': '6', '00011': '7', '10010': '8', '01010': '9'
  };

  // 一行像素 → 黑白游程 [{v:1, n:像素, x:起点}]
  // 阈值用“这一行自己的最亮最暗”取中值：照片有阴影、反光也不会整行糊掉
  function runsOfRow(gray, w, y) {
    const off = y * w;
    let mn = 255, mx = 0;
    for (let x = 0; x < w; x++) {
      const v = gray[off + x];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    if (mx - mn < 45) return null;                 // 这一行没有对比度，跳过
    const threshold = (mn + mx) / 2;
    const runs = [];
    let cur = gray[off] < threshold ? 1 : 0, n = 1, x0 = 0;
    for (let x = 1; x < w; x++) {
      const bit = gray[off + x] < threshold ? 1 : 0;
      if (bit === cur) { n++; continue; }
      runs.push({ v: cur, n, x: x0 });
      cur = bit; n = 1; x0 = x;
    }
    runs.push({ v: cur, n, x: x0 });
    return runs;
  }

  // 缩放后常出现 1px 的假空隙：先并进上一条同色段，否则窄条宽度全算错
  function cleanRuns(runs) {
    const a = [];
    for (const r of runs) {
      if (a.length && r.n <= 1) { a[a.length - 1].n += r.n; continue; }
      if (a.length && a[a.length - 1].v === r.v) { a[a.length - 1].n += r.n; continue; }
      a.push({ v: r.v, n: r.n, x: r.x });
    }
    return a;
  }

  // 用一行游程解 ITF：不依赖“严格起始符”，从每个黑条位置都试一次，
  // 取最长且校验通过的结果 —— 照片左边常有两条粘在一起，严格匹配会直接放弃
  function decodeItfRuns(rawRuns) {
    const runs = cleanRuns(rawRuns || []);
    if (!runs || runs.length < 24) return null;

    const ws = runs.map(r => r.n).sort((a, b) => a - b);
    const p20 = ws[Math.floor(ws.length * 0.2)] || 1;
    const p80 = ws[Math.floor(ws.length * 0.8)] || p20;
    if (p80 / p20 < 1.5) return null;                 // 等宽条纹，不是条码
    const thr = p20 * 1.75;
    const narrow = r => r.n <= thr;

    let best = '', bestStrict = '';
    for (let i = 0; i < runs.length - 12; i++) {
      if (runs[i].v !== 1 || !narrow(runs[i])) continue;
      // 起始符是 4 个窄元素（黑/白/黑/白），数据从 i+4 开始；
      // 照片左边两条粘在一起时起始符会断，所以同时把 i 本身当数据起点再试一次
      const strict = runs[i + 1] && runs[i + 1].v === 0 && runs[i + 2] && runs[i + 2].v === 1
                     && runs[i + 3] && runs[i + 3].v === 0
                     && narrow(runs[i + 1]) && narrow(runs[i + 2]) && narrow(runs[i + 3]);
      for (const p0 of strict ? [i + 4, i] : [i]) {
      let p = p0, digits = '', ok = true;
      while (p + 10 <= runs.length) {
        const grp = runs.slice(p, p + 10);
        for (let k = 0; k < 10; k++) {
          if (grp[k].v !== (k % 2 === 0 ? 1 : 0)) { ok = false; break; }
        }
        if (!ok) break;
        const bars = grp.filter((_, k) => k % 2 === 0).map(r => (narrow(r) ? '0' : '1')).join('');
        const sps = grp.filter((_, k) => k % 2 === 1).map(r => (narrow(r) ? '0' : '1')).join('');
        const a = ITF[bars], b = ITF[sps];
        if (a === undefined || b === undefined) break;
        digits += a + b;
        p += 10;
        // 不在这里判终止符：数据中间也会出现“宽黑/窄白/窄黑”，
        // 提前 break 会把 14 位截成 2 位。靠黑白交替失败自然收尾即可。
      }
      if (digits.length % 2 === 0 && digits.length >= 8) {
        if (digits.length > best.length) best = digits;
        // 从真正的起始符解出来的才算“完整码”，优先采信
        if (strict && digits.length > bestStrict.length) bestStrict = digits;
      }
      }
      }
    if (bestStrict.length >= 12) return bestStrict;
    return best.length >= 8 ? best : null;
  }

  // 找条码带：逐行数黑白跳变，跳变多的连续行就是条码所在的一条带，
  // 把带里的行做列平均再解 —— 单行有反光/毛边也不会失败
  function decodeBands(gray, w, h) {
    const rows = [];
    for (let y = 0; y < h; y += 2) {
      const off = y * w;
      let mn = 255, mx = 0;
      for (let x = 0; x < w; x++) { const v = gray[off + x]; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx - mn < 45) { rows.push(0); continue; }
      const thr = (mn + mx) / 2;
      let trans = 0, prev = gray[off] < thr ? 1 : 0;
      for (let x = 1; x < w; x++) {
        const bit = gray[off + x] < thr ? 1 : 0;
        if (bit !== prev) { trans++; prev = bit; }
      }
      rows.push(trans);
    }
    const bands = [];
    let cur = null;
    for (let k = 0; k < rows.length; k++) {
      if (rows[k] >= 22) {
        if (!cur) cur = { a: k, b: k };
        else cur.b = k;
      } else if (cur) {
        if (cur.b - cur.a >= 1) bands.push(cur);
        cur = null;
      }
    }
    if (cur && cur.b - cur.a >= 1) bands.push(cur);
    bands.sort((x, y) => (y.b - y.a) - (x.b - x.a));

    for (const bd of bands.slice(0, 4)) {
      const y0 = bd.a * 2, y1 = bd.b * 2;
      const pad = Math.max(1, Math.floor((y1 - y0) * 0.25));
      const ya = y0 + pad, yb = y1 - pad;
      const sig = new Float64Array(w);
      let cnt = 0;
      for (let y = ya; y <= yb; y += 1) {
        const off = y * w;
        for (let x = 0; x < w; x++) sig[x] += gray[off + x];
        cnt++;
      }
      if (!cnt) continue;
      let mn = 1e9, mx = -1e9;
      for (let x = 0; x < w; x++) { sig[x] /= cnt; if (sig[x] < mn) mn = sig[x]; if (sig[x] > mx) mx = sig[x]; }
      if (mx - mn < 45) continue;
      // 吊牌照片常见“反光/浅灰底”，单一 0.5 阈值会把窄白缝粘黑；
      // 依次降阈值再解，0.3 附近对这种模糊照片最有效
      for (const f of [0.5, 0.42, 0.35, 0.3, 0.25]) {
        const thr = mn + (mx - mn) * f;
        const runs = [];
        let c = sig[0] < thr ? 1 : 0, n = 1, x0 = 0;
        for (let x = 1; x < w; x++) {
          const bit = sig[x] < thr ? 1 : 0;
          if (bit === c) n++;
          else { runs.push({ v: c, n, x: x0 }); c = bit; n = 1; x0 = x; }
        }
        runs.push({ v: c, n, x: x0 });
        const code = decodeItfRuns(runs);
        if (code) return code;
      }
    }
    return null;
  }

  function toGray(img, maxW) {
    const iw = img.videoWidth || img.naturalWidth || img.width;
    const ih = img.videoHeight || img.naturalHeight || img.height;
    if (!iw || !ih) return null;
    const scale = Math.min(1, maxW / iw);
    const w = Math.max(64, Math.round(iw * scale));
    const h = Math.max(32, Math.round(ih * scale));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      gray[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
    }
    return { gray, w, h };
  }

  // 对一张图（video / img / canvas）逐行扫：条码在画面里只占一条窄带，
  // 抽样太稀会整条漏掉，所以按 step 像素密扫，碰到就返回
  function decodeSource(img, step, maxW) {
    const g = toGray(img, maxW || 1280);
    if (!g) return null;
    const { gray, w, h } = g;
    const band = decodeBands(gray, w, h);
    if (band) return band;
    // 带检测没命中（比如只占几条线）：再逐行细扫一遍
    const st = Math.max(2, step || 3);
    for (let y = 0; y < h; y += st) {
      const runs = runsOfRow(gray, w, y);
      if (!runs) continue;
      const code = decodeItfRuns(runs);
      if (code) return code;
    }
    return null;
  }

  function attach(video, cb) {
    const st = { timer: null, stopped: false, last: '' };
    const tick = () => {
      if (st.stopped) return;
      try {
        if (video.readyState >= 2 && video.videoWidth) {
          const code = decodeSource(video, 4, 1280);
          if (code && code !== st.last) { st.last = code; cb(code); }
        }
      } catch (e) { /* 忽略单帧异常 */ }
    };
    st.timer = setInterval(tick, 260);
    return st;
  }

  function stop(h) {
    if (!h) return;
    h.stopped = true;
    if (h.timer) clearInterval(h.timer);
  }

  function decodeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let code = null;
        try { code = decodeSource(img, 2, 1600); } catch (e) {}
        URL.revokeObjectURL(url);
        code ? resolve(code) : reject(new Error('no_barcode'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad_image')); };
      img.src = url;
    });
  }

  window.Scan1D = { attach, stop, decodeImage, decodeSource,
    _itf: decodeItfRuns, _bands: decodeBands, _rows: runsOfRow, _clean: cleanRuns };
})();
