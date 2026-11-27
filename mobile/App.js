/**
 * 云端仓库 · 手机 App（Expo / React Native）
 *
 * 用法（在电脑上）：
 *   1) 先启动后端：  python3 app.py          （8000 端口）
 *   2) 再启动本 App：npx expo start          （手机 Expo Go 扫码打开）
 *
 * App 会自动把「Metro 打包机所在电脑的 IP」当作后端地址（同一个 IP，8000 端口），
 * 所以手机和电脑连同一个 WiFi 就能用，不需要任何公网隧道、也不需要 https。
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, RefreshControl,
  SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';

/* ---------------- 后端地址：跟随 Metro 的 IP ---------------- */
function guessApiBase() {
  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.expoGoConfig?.debuggerHost ||
    Constants.manifest2?.extra?.expoGo?.debuggerHost ||
    '';
  const host = String(hostUri).split(':')[0];
  if (host) return `http://${host}:8000`;
  return 'http://localhost:8000';
}

const C = {
  bg: '#f5f6f7', card: '#fff', line: '#e3e8ec', ink: '#1b2733',
  sub: '#7a8794', teal: '#0f766e', orange: '#c2410c', navy: '#0d1f2d',
};

export default function App() {
  const [apiBase, setApiBase] = useState(guessApiBase());
  const [sid, setSid] = useState(null);
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState('inbound');
  const [product, setProduct] = useState(null);
  const [qty, setQty] = useState(1);
  const [qtyText, setQtyText] = useState('1');
  const [spus, setSpus] = useState([]);
  const [spuId, setSpuId] = useState(null);
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [sizeOther, setSizeOther] = useState(false);
  const STD_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'XXXXL'];
  const [scanning, setScanning] = useState(false);
  const [newCode, setNewCode] = useState(null);
  const [adding, setAdding] = useState(false);   // 不开扫码，直接给已有款式加规格
  const [newName, setNewName] = useState('');
  const [recent, setRecent] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [perm, requestPerm] = useCameraPermissions();

  async function loadSpus(token) {
    try {
      const sr = await fetch(String(apiBase).replace(/\/$/, '') + '/api/spus', {
        headers: { 'X-Session': token || sid },
      });
      const sj = await sr.json();
      if (sj.ok) setSpus(sj.data || []);
    } catch (e) {}
  }

  const applyQty = (v) => {
    const n = Math.min(9999, Math.max(1, Math.round(Number(v) || 1)));
    setQty(n);
    setQtyText(String(n));
  };

  /* ---------------- 请求封装 ---------------- */
  const api = useCallback(
    async (path, opts = {}) => {
      try {
        const res = await fetch(String(apiBase).replace(/\/$/, '') + path, {
          method: opts.method || 'GET',
          headers: { 'Content-Type': 'application/json', ...(sid ? { 'X-Session': sid } : {}) },
          body: opts.body ? JSON.stringify(opts.body) : undefined,
        });
        const json = await res.json().catch(() => ({ ok: false, error: '服务器没有返回内容' }));
        return json;
      } catch (e) {
        return { ok: false, error: '连不上后端 ' + apiBase + '，请确认电脑上的 python3 app.py 还在跑' };
      }
    },
    [apiBase, sid]
  );

  const toast = (text) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3200);
  };

  const loadRecent = useCallback(async () => {
    const r = await api('/api/movements?limit=8');
    if (r.ok) setRecent(r.data || []);
  }, [api]);

  useEffect(() => {
    if (user) loadRecent();
  }, [user, loadRecent]);

  /* ---------------- 登录 ---------------- */
  const [u, setU] = useState('keeper');
  const [p, setP] = useState('');
  async function login() {
    setBusy(true);
    const r = await api('/api/login', { method: 'POST', body: { username: u.trim(), password: p } });
    setBusy(false);
    if (!r.ok) return Alert.alert('登录失败', r.error || '账号或密码不正确');
    setSid(r.sid);
    setUser(r.user);
    loadSpus(r.sid);
  }

  /* ---------------- 扫码 ---------------- */
  async function openScanner() {
    if (!perm?.granted) {
      const got = await requestPerm();
      if (!got.granted) return Alert.alert('需要相机权限', '请在系统设置里允许相机，或手动输入条码');
    }
    setScanning(true);
  }

  async function onScanned({ data }) {
    if (busy) return;
    setScanning(false);
    setBusy(true);
    const r = await api('/api/product?sku=' + encodeURIComponent(data));
    setBusy(false);
    if (r.ok) {
      setNewCode(null);
      setProduct(r.data);
      applyQty(1);
      return;
    }
    if (mode === 'outbound') {
      setProduct(null);
      return Alert.alert('没有这个商品', '出库前要先建档：切到「入库」，扫同一件货建档后再出库');
    }
    setProduct(null);
    setNewCode(data);
    setNewName('');
    setSpuId(null); setColor(''); setSize('');
  }

  /* ---------------- 提交 ---------------- */
  async function submitMove() {
    if (!product) return;
    setBusy(true);
    const r = await api('/api/movements', {
      method: 'POST',
      body: { type: mode, sku: product.sku, qty, auto: true },
    });
    setBusy(false);
    if (!r.ok) return toast(r.error || '提交失败');
    toast((mode === 'outbound' ? '出库成功 · ' : '入库成功 · ') + r.data.name + ' ' + r.data.qty + '，现库存 ' + r.data.after);
    setProduct(null);
    applyQty(1);
    loadRecent();
  }

  async function createProduct() {
    if (!spuId && !newName.trim()) return Alert.alert('请填写款式名称');
    setBusy(true);
    const r = await api('/api/products/quick', {
      method: 'POST',
      body: { barcode: newCode, name: (newName.trim() || '未命名'), qty, unit: '件', safety_stock: 0,
              spu_id: spuId, color: color.trim(), size: size.trim() },
    });
    setBusy(false);
    if (!r.ok) return toast(r.error || '建档失败');
    toast('已建档 ' + r.data.sku + '，入库 ' + (r.data.qty || 0));
    // 关键：保持这个款式选中，清空颜色/尺码/条码，方便接着加下一个规格
    setNewCode(null);
    setColor('');
    setSize('');
    setSizeOther(false);
    setQtyText('1'); setQty(1);
    setAdding(true);
    loadSpus();
    loadRecent();
  }

  const out = mode === 'outbound';

  /* ---------------- 登录页 ---------------- */
  if (!user) {
    return (
      <SafeAreaView style={s.safe}>
        <StatusBar style="light" />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.loginWrap}>
          <View style={s.logo}><Text style={s.logoTxt}>W</Text></View>
          <Text style={s.h1}>云端仓库</Text>
          <Text style={s.sub}>出入库扫码 · 手机端</Text>
          <TextInput style={s.input} value={u} onChangeText={setU} placeholder="账号" autoCapitalize="none" />
          <TextInput style={s.input} value={p} onChangeText={setP} placeholder="密码" secureTextEntry />
          <TouchableOpacity style={[s.primary, busy && s.disabled]} onPress={login} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryTxt}>登录</Text>}
          </TouchableOpacity>
          <Text style={s.hint}>后端地址（手机能直接打开的地址）</Text>
          <TextInput
            style={s.input}
            value={apiBase}
            onChangeText={setApiBase}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="http://192.168.1.8:8000"
          />
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  /* ---------------- 扫码相机 ---------------- */
  if (scanning) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'upc_a', 'upc_e', 'itf14'] }}
          onBarcodeScanned={onScanned}
        />
        <SafeAreaView style={s.camBar}>
          <Text style={s.camTxt}>{out ? '扫码出库' : '扫码入库'}</Text>
          <TouchableOpacity onPress={() => setScanning(false)}>
            <Text style={s.camClose}>关闭</Text>
          </TouchableOpacity>
        </SafeAreaView>
      </View>
    );
  }

  /* ---------------- 主界面 ---------------- */
  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="light" />
      <View style={s.topbar}>
        <View style={s.seg}>
          <TouchableOpacity style={[s.segBtn, !out && s.segOn]} onPress={() => { setMode('inbound'); setProduct(null); setNewCode(null); }}>
            <Text style={[s.segTxt, !out && { color: C.teal }]}>入库</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.segBtn, out && s.segOn]} onPress={() => { setMode('outbound'); setProduct(null); setNewCode(null); }}>
            <Text style={[s.segTxt, out && { color: C.orange }]}>出库</Text>
          </TouchableOpacity>
        </View>
        <Text style={s.who}>{user.name || user.username}</Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={loadRecent} />}
      >
        <TouchableOpacity style={s.scanBtn} onPress={openScanner}>
          <Text style={s.scanBtnTxt}>📷  扫 码 {out ? '出库' : '入库'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[s.ghost, { marginTop: 10 }]}
          onPress={() => {
            setProduct(null); setNewCode(null); setAdding(true);
            setSpuId(null); setColor(''); setSize(''); setSizeOther(false); setNewName('');
            applyQty(1); loadSpus();
          }}
        >
          <Text style={s.ghostTxt}>＋ 给已有款式加规格（不扫码）</Text>
        </TouchableOpacity>

        {/* 已识别商品 */}
        {product && (
          <View style={s.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={s.pname}>
                  {product.spu_name || product.name}
                  {[product.color, product.size].filter(Boolean).length
                    ? '（' + [product.color, product.size].filter(Boolean).join(' / ') + '）' : ''}
                </Text>
                <Text style={s.meta}>{[product.sku, product.barcode, product.category].filter(Boolean).join(' · ')}</Text>
              </View>
              <View style={s.badge}>
                <Text style={s.badgeNum}>{product.total_qty}</Text>
                <Text style={s.badgeUnit}>{product.unit || ''}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 }}>
              {(product.locs || []).map((l) => (
                <Text key={l.location} style={s.locChip}>{l.location}  {l.qty}</Text>
              ))}
            </View>

            <View style={s.qtyRow}>
              <TouchableOpacity style={s.step} onPress={() => applyQty(qty - 1)}>
                <Text style={s.stepTxt}>−</Text>
              </TouchableOpacity>
              <TextInput
                style={[s.qtyNum, s.qtyInput]}
                value={qtyText}
                onChangeText={(t) => { setQtyText(t.replace(/[^0-9]/g, '')); }}
                onBlur={() => applyQty(qtyText)}
                keyboardType="number-pad"
                maxLength={4}
              />
              <TouchableOpacity style={s.step} onPress={() => applyQty(qty + 1)}>
                <Text style={s.stepTxt}>＋</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={[s.primary, out && { backgroundColor: C.orange }]} onPress={submitMove} disabled={busy}>
              <Text style={s.primaryTxt}>{out ? '确认出库' : '确认入库'}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 未建档 */}
        {(newCode || adding) && (
          <View style={[s.card, { borderColor: '#f0c9a8', backgroundColor: '#fffdfa' }]}>
            <Text style={s.newHead}>新商品，先建档</Text>
            <Text style={s.meta}>
              {newCode ? '条码 ' + newCode + ' 还没有登记' : '不扫码也能加：给选中的款式补一个颜色/尺码'}
              {spuId ? '' : ' · 不选款式就等于新建一个款式'}
            </Text>
            {!spuId && (
              <TextInput style={[s.input, { marginTop: 12 }]} value={newName} onChangeText={setNewName} placeholder="款式名称，例如：基础纯棉短袖T恤" />
            )}
            <TextInput style={[s.input, { marginTop: 10 }]} value={color} onChangeText={setColor} placeholder="颜色（可选），例如 蓝 Blue" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
              {STD_SIZES.map((z) => (
                <TouchableOpacity
                  key={z}
                  onPress={() => { setSize(size === z ? '' : z); setSizeOther(false); }}
                  style={[s.locChip, { marginRight: 6 }, size === z && { backgroundColor: C.teal }]}
                >
                  <Text style={{ fontSize: 12, color: size === z ? '#fff' : C.sub }}>{z}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                onPress={() => { setSizeOther(!sizeOther); if (!sizeOther) setSize(''); }}
                style={[s.locChip, { marginRight: 6 }, sizeOther && { backgroundColor: C.teal }]}
              >
                <Text style={{ fontSize: 12, color: sizeOther ? '#fff' : C.sub }}>Other</Text>
              </TouchableOpacity>
            </ScrollView>
            {sizeOther && (
              <TextInput style={[s.input, { marginTop: 8 }]} value={size} onChangeText={setSize}
                placeholder="自定义尺码，例如 38 / 均码 / 5XL" autoFocus />
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
              {[null, ...spus].map((sp) => {
                const on = (sp ? sp.id : null) === spuId;
                return (
                  <TouchableOpacity
                    key={sp ? sp.id : 'new'}
                    onPress={() => { setSpuId(sp ? sp.id : null); setAdding(true); if (sp) setNewName(sp.name); }}
                    style={[s.locChip, { marginRight: 8 }, on && { backgroundColor: C.teal, color: '#fff' }]}
                  >
                    <Text style={{ fontSize: 12, color: on ? '#fff' : C.sub }}>
                      {sp ? sp.code + ' ' + sp.name : '＋ 新建款式'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={s.qtyRow}>
              <TouchableOpacity style={s.step} onPress={() => applyQty(qty - 1)}>
                <Text style={s.stepTxt}>−</Text>
              </TouchableOpacity>
              <TextInput
                style={[s.qtyNum, s.qtyInput]}
                value={qtyText}
                onChangeText={(t) => { setQtyText(t.replace(/[^0-9]/g, '')); }}
                onBlur={() => applyQty(qtyText)}
                keyboardType="number-pad"
                maxLength={4}
              />
              <TouchableOpacity style={s.step} onPress={() => applyQty(qty + 1)}>
                <Text style={s.stepTxt}>＋</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={s.primary} onPress={createProduct} disabled={busy}>
              <Text style={s.primaryTxt}>{spuId ? '新增该规格并入库' : '建档并入库'}</Text>
            </TouchableOpacity>
            <View style={{ flexDirection: 'row', marginTop: 10 }}>
              <TouchableOpacity
                style={[s.ghost, { flex: 1, marginRight: 8 }]}
                onPress={() => { setColor(''); setSize(''); setSizeOther(false); setQtyText('1'); setQty(1); }}
              >
                <Text style={s.ghostTxt}>清空重填</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.ghost, { flex: 1 }]}
                onPress={() => { setAdding(false); setNewCode(null); setSpuId(null); setColor(''); setSize(''); }}
              >
                <Text style={s.ghostTxt}>关闭</Text>
              </TouchableOpacity>
            </View>
            {spuId ? (
              <Text style={s.hintline}>当前款式已有 {spus.find((x) => x.id === spuId)?.variant_count || 0} 个规格，接着填下一个颜色/尺码即可继续加。</Text>
            ) : null}
          </View>
        )}

        {!product && !newCode && !adding && (
          <Text style={s.empty}>点上面的按钮扫码；识别后会自动带出商品和库存</Text>
        )}

        {/* 最近记录 */}
        <Text style={s.sectionTitle}>最近操作</Text>
        <View style={s.card}>
          {recent.length === 0 && <Text style={s.meta}>还没有记录</Text>}
          {recent.map((m) => (
            <View key={m.id} style={s.row}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <Text style={[s.tag, m.type === 'outbound' && s.tagOut]}>{m.type === 'inbound' ? '入库' : '出库'}</Text>
                <Text style={s.rowTxt} numberOfLines={1}>{m.name} {m.qty}{m.unit || ''}</Text>
              </View>
              <Text style={s.rowMeta}>{m.location} · {(m.created_at || '').slice(11, 16)}</Text>
            </View>
          ))}
        </View>

        <TouchableOpacity onPress={() => { setUser(null); setSid(null); setProduct(null); }}>
          <Text style={[s.hintLink, { textAlign: 'center', marginTop: 18 }]}>退出登录</Text>
        </TouchableOpacity>
      </ScrollView>

      {!!msg && (
        <View style={s.toast}><Text style={s.toastTxt}>{msg}</Text></View>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  loginWrap: { flex: 1, padding: 24, justifyContent: 'center' },
  logo: { width: 48, height: 48, borderRadius: 12, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  logoTxt: { color: '#fff', fontSize: 24, fontWeight: '800' },
  h1: { fontSize: 26, fontWeight: '800', color: C.ink },
  sub: { color: C.sub, marginTop: 4, marginBottom: 24 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, color: C.ink, marginBottom: 10 },
  primary: { backgroundColor: C.teal, borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 8 },
  primaryTxt: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  hint: { color: C.sub, fontSize: 12, marginTop: 16, textAlign: 'center' },
  hintLink: { color: C.teal, fontSize: 13, marginTop: 8, textAlign: 'center' },

  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: C.navy },
  seg: { flexDirection: 'row', backgroundColor: '#1b3244', borderRadius: 10, padding: 3 },
  segBtn: { paddingHorizontal: 18, paddingVertical: 7, borderRadius: 8 },
  segOn: { backgroundColor: '#fff' },
  segTxt: { color: '#c8d6e0', fontWeight: '700', fontSize: 15 },
  who: { color: '#a9bcc7', fontSize: 13 },

  scanBtn: { backgroundColor: C.navy, borderRadius: 14, paddingVertical: 20, alignItems: 'center' },
  scanBtnTxt: { color: '#fff', fontSize: 19, fontWeight: '800', letterSpacing: 1 },

  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 14, marginTop: 14 },
  pname: { fontSize: 19, fontWeight: '700', color: C.ink },
  meta: { color: C.sub, fontSize: 12.5, marginTop: 4 },
  badge: { minWidth: 72, alignItems: 'center', backgroundColor: '#f1f5f7', borderRadius: 10, paddingVertical: 6, paddingHorizontal: 8 },
  badgeNum: { fontSize: 22, fontWeight: '800', color: C.ink },
  badgeUnit: { fontSize: 11, color: C.sub },
  locChip: { backgroundColor: '#f4f7f8', borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4, fontSize: 12.5, color: '#4c5a67', marginRight: 6, marginBottom: 6 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: 14 },
  step: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#f7f9fa', borderWidth: 1, borderColor: '#dfe6ea', alignItems: 'center', justifyContent: 'center' },
  stepTxt: { fontSize: 22, color: C.ink, lineHeight: 26 },
  qtyNum: { fontSize: 30, fontWeight: '800', color: C.ink, minWidth: 74, textAlign: 'center' },
  ghost: { paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: '#cfd8e3', backgroundColor: '#fff', alignItems: 'center' },
  ghostTxt: { color: C.ink, fontSize: 14, fontWeight: '600' },
  hintline: { marginTop: 10, fontSize: 12, color: C.sub, lineHeight: 18 },
  qtyInput: { borderBottomWidth: 2, borderBottomColor: '#cfd8e3', paddingVertical: 2, paddingHorizontal: 6 },

  newHead: { fontSize: 17, fontWeight: '800', color: '#a4470a' },
  empty: { color: C.sub, textAlign: 'center', marginTop: 22, fontSize: 13.5 },
  sectionTitle: { color: C.sub, fontSize: 13, fontWeight: '600', marginTop: 24, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#f0f3f5' },
  rowTxt: { fontSize: 14, color: C.ink, marginLeft: 8, flex: 1 },
  rowMeta: { fontSize: 12, color: C.sub, marginLeft: 8 },
  tag: { fontSize: 11, color: C.teal, backgroundColor: '#e6f4f1', paddingHorizontal: 7, paddingVertical: 1, borderRadius: 6, overflow: 'hidden' },
  tagOut: { color: C.orange, backgroundColor: '#fdece3' },

  camBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 8 },
  camTxt: { color: '#fff', fontSize: 16, fontWeight: '700' },
  camClose: { color: '#fff', fontSize: 15 },

  toast: { position: 'absolute', left: 18, right: 18, bottom: 30, backgroundColor: '#16232e', borderRadius: 10, padding: 12 },
  toastTxt: { color: '#fff', fontSize: 14, textAlign: 'center' },
});
