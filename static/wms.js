/* ================= CloudWMS console (EverOn-style) ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = n => (Number(n) || 0).toLocaleString('en-US');
const KG2LB = 2.2046226218;
const toLb = v => { const x = Number(v); return x ? Math.round(x * KG2LB * 100) / 100 : 0; };
const toKg = v => { const x = Number(v); return x ? Math.round(x / KG2LB * 1000) / 1000 : 0; };

const S = {
  sid: localStorage.getItem('wms_sid') || '',
  settleMonth: '',
  user: null,
  tabs: [],
  cur: null,
  sel: {},      // tableId -> Set(keys)
  tp: {},       // tableId -> {page,size,sort,dir}
  q: {},        // page -> filter values
  cache: {},
  open: new Set(['outbound']),
};

/* ---------------- api ---------------- */
async function api(path, opt = {}) {
  const o = { method: opt.method || 'GET', headers: {} };
  if (S.sid) o.headers['X-Session'] = S.sid;
  if (opt.body) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opt.body); }
  const r = await fetch(path, o);
  let j = {};
  try { j = await r.json(); } catch (e) { j = {}; }
  if (r.status === 401) { logout(true); throw new Error('Session expired'); }
  if (!r.ok || j.ok === false) throw new Error(j.message || j.error || ('HTTP ' + r.status));
  return j;
}
function toast(msg, kind) {
  const d = document.createElement('div');
  d.className = 'toast ' + (kind || '');
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2800);
}

/* ---------------- auth ---------------- */
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const box = $('#loginErr'); box.classList.add('hidden');
  try {
    const j = await api('/api/login', { method: 'POST', body: { username: $('#username').value.trim(), password: $('#password').value } });
    S.sid = j.sid; localStorage.setItem('wms_sid', j.sid);
    await boot();
  } catch (err) {
    box.textContent = err.message; box.classList.remove('hidden');
  }
});

function logout(silent) {
  localStorage.removeItem('wms_sid'); S.sid = ''; S.user = null;
  $('#app').classList.add('hidden'); $('#desk').classList.add('hidden'); $('#login').classList.remove('hidden');
  if (!silent) toast('Signed out');
}
const _lb=$('#logoutBtn'); if(_lb) _lb.addEventListener('click', logout);

async function boot() {
  if (!S.sid) return;
  try {
    const j = await api('/api/me');
    S.user = j.data || j.user || j;
  } catch (e) { return logout(true); }
  $('#login').classList.add('hidden');
  $('#uName').textContent = (S.user.username || 'SAAS').toUpperCase();
  const _ur=$('#uRole'); if(_ur) _ur.textContent = (S.user.role || 'user');
  var _nm = S.user.name || S.user.username || 'S';
  var _av = _nm.slice(0, 1).toUpperCase();
  if (LANG !== 'zh') {
    var _role = String(S.user.role || '').toLowerCase();
    _av = _role === 'admin' ? 'A' : (_role === 'finance' ? 'F' : (_role === 'keeper' ? 'O' : 'U'));
  }
  $('#uAv').textContent = _av;
  /* 登录后直接进工作台首页，中间那层「供应链工作台」选择页已取消 */
  $('#desk').classList.add('hidden');
  $('#app').classList.remove('hidden');
  document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : 'en';
  renderMenu();
  applyLang(document.body);
  if (typeof go === 'function') go('home');
}
document.querySelectorAll('.desk-tile,.desk-dual').forEach(el => el.addEventListener('click', () => {
  $('#desk').classList.add('hidden');
  $('#app').classList.remove('hidden');
  go(el.dataset.go);
}));

/* ---------------- menu ---------------- */
/* ================= 中英双语（EN ⇄ 中文） ================= */
const ZH = {
  /* 菜单 / 标签页 / 标题 */
  'Home': '首页', 'Master Data': '基础数据', 'Item': '商品', 'Lot': '库位',
  'Inbound': '入库', 'ASN': '入库通知单', 'Quality': '质检', 'QC Check': '质检单',
  'Defect Stock': '不良品库', 'Outbound': '出库', 'Order': '出库订单', 'Order Pool': '订单池',
  'Batch': '波次', 'Pick Confirm': '拣货确认', 'Pack': '打包', 'Freight Load': '装车发运',
  'Inventory': '库存', 'Inventory Query': '库存查询', 'Inventory Log': '库存流水',
  'Stocktake': '盘点', 'Return': '退货', 'Return Record': '退货记录', 'System': '系统',
  'Export Task': '导出任务', 'User': '用户', 'Audit Log': '操作日志',
  'Scan Station': '扫码工作站', 'Scan Workstation': '扫码作业',
  'Variance Report': '差异报表', 'Variance Report ·': '差异报表 ·',
  /* 通用按钮 / 动作 */
  'Export': '导出', 'Create ASN': '新建入库通知', 'Create Order': '新建出库订单',
  'Create Freight Load': '新建装车单', 'New QC Check': '新建质检单', 'New Stocktake': '新建盘点单',
  'New Return': '新建退货单', 'New User': '新建用户', 'Create Load': '创建装车单',
  'Create & Start': '创建并开始', 'Close': '关闭', 'Cancel': '取消', 'Save': '保存',
  'Save Count': '保存实盘数', 'Submit for Review': '提交复核', 'Approve & Post': '审批并过账',
  'Receive All': '整单收货', 'Post QC Result': '提交质检结果', 'Depart / Ship': '发运出仓',
  'Pick Done': '拣货完成', 'Pack Done': '打包完成', 'Allocate': '分配库存',
  'Create Batch': '生成波次', 'Mark Reviewed': '标记已复核', 'Restock to good': '转回良品',
  'Scrap': '报废', 'Back': '返回', 'Open stocktake': '打开盘点单', 'Export CSV': '导出 CSV',
  'Add line': '添加行', 'More Filters': '更多筛选', 'Reset': '重置', 'Clear Filters': '清空筛选', 'Search': '查询',
  'Batching Mode': '波次模式', 'Run Batching': '执行波次', 'Print ASN Label': '打印入库标签',
  'Settlement': '月度结算', 'Export Task': '导出任务', 'Closing Units': '期末在库',
  'Closing CBM': '期末体积', 'Closing N.W.(lbs)': '期末净重(lbs)', 'Avg Units/day': '日均在库',
  'Snapshot days': '快照天数', 'Inbound·Docs': '入库·单数', 'Outbound·Docs': '出库·单数',
  /* 表头 / 字段 */
  'SKU': 'SKU', 'Item': '品名', 'Barcode': '条码', 'HS Code': 'HS 编码', 'Origin': '原产地',
  'Customer': '客户', 'Supplier': '供应商', 'Lots': '库位', 'On Hand': '在库',
  'Container No.': '柜号', 'Cartons': '箱数',
  'Allocated': '已分配', 'Available': '可用', 'Safety': '安全库存', 'Safety stock': '安全库存',
  'SKU Count': 'SKU 数', 'Description': '描述', 'WMS Number': 'WMS 单号',
  'WMS #': 'WMS 单号', 'WMS# / OMS#': 'WMS 单号 / 客户单号', 'Lines · Qty': '行数 · 数量',
  'Received': '已收', 'Container / B/L': '柜号 / 提单号', 'Trade Mode': '贸易方式',
  'ETA Date': '预计到港', 'ETA date': '预计到港', 'ETA': '预计到港', 'Status': '状态',
  'Order #': '订单号', 'Batch Number': '波次号', 'Carrier': '承运商', 'SKU · PCS': 'SKU · 件数',
  'Destination': '目的国', 'Customs': '报关状态', 'Created': '创建时间', 'Created At': '创建时间',
  'Created From': '开始日期', 'Created To': '结束日期', 'Action': '操作', 'Detail': '明细',
  'QC #': '质检单号', 'Checked': '检验数', 'Pass': '合格', 'Fail': '不合格', 'Defect': '缺陷',
  'Inspection': '检验方', 'Disposition': '处理方式', 'Inspector': '检验员', 'Date': '日期',
  'Qty': '数量', 'Defect Type': '缺陷类型', 'Source': '来源', 'Stocktake #': '盘点单号',
  'Type': '类型', 'Scope': '范围', 'Lines': '行数', 'Counted': '已盘', 'Variance': '差异',
  'System': '系统数', 'Counted At': '盘点时间', 'Var %': '差异率', 'Reason': '原因',
  'Load #': '装车单号', 'Load # / BOL #': '装车单 / 提单号', 'BOL #': '提单号',
  'Scheduled pickup': '预约提货', 'Scheduled Pickup': '预约提货', 'Units shipped': '已发件数',
  'Units received': '已收件数', 'Orders': '订单数', 'Pick Progress %': '拣货进度',
  'Pack Progress %': '打包进度', 'Batch #': '波次号', 'Batch Type': '波次类型',
  'Batch # / Pick Task #': '波次号 / 拣货任务号', 'Priority': '优先级', 'CBM': '体积(CBM)',
  'Volume · PCS': '体积 · 件数', 'Batch Limit · CBM ≤': '波次上限 · 体积 ≤',
  'Batch Limit · Orders ≤': '波次上限 · 订单 ≤', 'Allocation Rule': '分配规则',
  'Event Type': '事件类型', 'Event Date': '事件时间', 'Operator': '操作人', 'Reference': '关联单号',
  'Return #': '退货单号', 'Tracking #': '物流单号', 'Decision': '处理决定', 'LPN': 'LPN 标签',
  'Return# / Tracking# / SKU': '退货单 / 物流单 / SKU', 'Reviewed': '已复核',
  'Entity': '对象', 'Role': '角色', 'Username': '账号', 'Password (min 6)': '密码（至少 6 位）',
  'Full name': '姓名', 'File': '文件', 'Rows': '行数', 'Total': '合计', 'Time': '时间',
  'Note': '备注', 'Remark': '备注', 'Name': '名称', 'Number': '单号', 'Quantity': '数量',
  'Batch Limit': '波次上限', 'SKU · Qty': 'SKU · 数量', 'Data set': '数据集',
  'Total Results': '总记录',
  /* 筛选标签 */
  'SKU / Barcode': 'SKU / 条码', 'SKU / Barcode / HS': 'SKU / 条码 / HS 编码',
  'QC # / SKU': '质检单号 / SKU', 'Fuzzy search': '模糊搜索', 'Created To': '至',
  'View batch': '查看波次', 'View details': '查看明细', 'View load': '查看装车单',
  'View order': '查看订单', 'View return': '查看退货单', 'Trucking Carrier': '承运商',
  /* 状态词 */
  'created': '已创建', 'allocated': '已分配', 'batched': '已批次', 'picked': '已拣货',
  'packed': '已打包', 'loaded': '已装车', 'cancelled': '已取消', 'draft': '草稿',
  'pending': '待处理', 'departed': '已发运', 'open': '未完成', 'partial': '部分收货',
  'closed': '已关闭', 'received': '已收货', 'reviewed': '已复核', 'arrived': '已到港',
  'active': '启用', 'counting': '盘点中', 'review': '待复核', 'cycle': '循环盘点', 'full': '全仓盘点',
  'Done': '完成', 'Empty': '空闲', 'Receiving': '收货中', 'In Progress': '进行中',
  'Restock': '转回良品', 'Normal': '普通', 'Hot': '加急', 'Bulk': '批量', 'Single': '单票',
  /* 贸易 / 报关 */
  'Pending': '待报关', 'Declared': '已申报', 'Cleared': '已放行', 'Held': '查验扣留',
  'General trade': '一般贸易', 'Bonded': '保税仓', 'Re-export': '转口贸易', 'Transit': '过境',
  'Self': '自检', 'Customer': '客检', 'CIQ': '商检', 'Rework': '返工',
  'RTV': '退供应商', 'Concession': '让步接收',
  /* 抽屉 / 提示 */
  'Cross-border': '跨境信息', 'Customs attributes': '报关属性', 'Inspection type': '检验类型',
  'Inspection location': '检验库位', 'Inspection lines': '检验明细',
  'Failed goods disposition': '不合格品处理', 'Put-away location': '上架库位',
  'Scan / Type SKU': '扫码 / 输入 SKU', 'Counted qty': '实盘数',
  'Lot (cycle only)': '库位（循环盘点）', 'Lot (restock)': '库位（转良品）',
  'Whole warehouse': '全仓', 'Stocktake ·': '盘点单 ·', 'No records found': '没有符合条件的记录',
  'No freight loads — create one from Freight Load page': '暂无装车单 — 请到「装车发运」创建',
  'No open orders': '暂无进行中订单', 'No lines in scope': '盘点范围内没有库存行',
  'Select an ASN': '请选择入库通知单', 'This ASN has no lines': '该入库通知单没有明细',
  'No packed orders. Pack a batch first.': '没有已打包订单，请先完成打包',
  'No orders': '没有订单', 'No ASN': '无入库通知单',
  'Lines': '明细', 'Scan with a PDA / phone camera on the Scan Workstation, or type the SKU.': '可用 PDA / 手机在「扫码作业」扫，也可直接输入 SKU。',
  'Pass qty stays in stock. Fail qty is moved out of stock into Defect Stock and flagged with the disposition above.': '合格品留在库存；不合格品自动从库存扣出、转入不良品库，并记录上面的处理方式。',
  'Variance report is read-only. Approving the stocktake posts every variance to stock and writes an adjust movement per line, so the audit trail stays intact.': '差异报表只读。审批盘点单后，每条差异都会写回库存并生成一条 adjust 流水，审计记录完整保留。',
  'While a stocktake is open the location is frozen: inbound and outbound movements are blocked until it is approved or cancelled.': '盘点进行中该库位会被冻结：审批或取消之前，出入库都会被拦截。',
  'Auto-calculated from received qty (GB/T 2828.1 table, level II).': '按收货数量自动计算（GB/T 2828.1 一般检验水平 II）。',
  'Counted lines': '已盘行数', 'Variance lines': '差异行数', 'Over / Short': '盘盈 / 盘亏',
  'Net variance': '净差异', 'Stock accuracy': '库存准确率',
  'lines with a physical count': '已录入实盘数的行', 'SKU × location mismatches': 'SKU × 库位 不符的行',
  'pcs found vs missing': '多出 / 缺少件数', 'pcs': '件', '1 − |net| ÷ system qty': '1 − |净差异| ÷ 账面数',
  'Export ready ·': '导出完成 ·', 'Reason saved': '原因已保存',
  'Self-inspection (warehouse)': '自检（仓库）', 'Customer / buyer inspection': '客检（买家）',
  'CIQ / customs inspection': '商检 / 海关查验', 'Rework in-house': '厂内返工',
  'Return to supplier (RTV)': '退供应商 (RTV)', 'Concession / sell as B-grade': '让步接收 / 降级销售',
  'Counting error': '计数错误', 'Wrong putaway': '上错库位', 'Pick error': '拣货错误',
  'Mis-shipment': '错发/漏发', 'Damaged in storage': '仓储损坏', 'Held by customs': '海关扣留',
  'Unknown': '原因不明',
  'Priority Orders': '优先处理订单', 'Awaiting batch': '待生成波次', 'Picking': '拣货中',
  'Awaiting pack': '待打包', 'Awaiting load': '待装车', 'Awaiting pickup': '待提货',
  'Today inbound': '今日入库', 'Today outbound': '今日出库', 'Loads in queue': '排队装车单',
  'Freight Loads': '装车发运', 'Order Operation': '按订单作业', 'Batches in progress': '进行中波次',
  'Picked, not packed': '已拣未打包', 'Packed, not loaded': '已打包未装车', 'Loads booked': '已预约车次',
  'Open freight loads': '未完成装车单', 'Loads': '装车单', 'Today': '今日', 'Tomorrow': '明日',
  'Load / Order / Customer': '装车单 / 订单 / 客户',
  'Scan & Lookup': '扫码看货', '＋ 新增库位': '＋ 新增库位', '⧉ 批量新增': '⧉ 批量新增',
  'New location': '新增库位', 'Edit location': '编辑库位', 'Lot code': '库位码',
  'Description (EN)': '描述（英文）', 'Barcode Labels': '条码标签', 'Look up': '查询',
  'Barcode / SKU': '条码 / SKU', 'Move stock': '出入库操作', 'Quantity': '数量',
  'Same style · colour × size': '同款 · 颜色 × 尺码', 'Colour / Size': '颜色／尺码',
  'on hand': '在库', 'Outbound': '出库', 'Inbound': '入库', 'Colour \\ Size': '颜色／尺码',
  'Recent movements': '最近出入库', 'current': '当前', 'pcs on hand': '件在库',
  'Owner / company': '货主 / 公司', 'Supplier / source': '供应商 / 来源', 'Brand': '品牌',
  'HS code': 'HS 编码', 'Declared name': '申报品名', 'style total': '同款合计',
  'Scan a garment hangtag barcode — you will see the item, the company behind it, and every colour / size in stock.': '扫衣服吊牌上的条码，就能看到这件商品、背后的公司，以及所有颜色／尺码的库存。',
  'Scan the hangtag barcode or type SKU, then Enter': '扫吊牌条码或输入 SKU，回车即可',
  'Container no.': '柜号', 'B/L no.': '提单号', 'Trade mode': '贸易方式',
  'Origin / Port of loading': '原产地 / 装运港', 'Destination / Incoterm': '目的国 / 贸易术语',
  'Container / Seal': '柜号 / 封条', 'Vessel / Flight': '船名 / 航班',
  'Customer PO#': '客户单号', 'Supplier name': '供应商名称', 'BOL number': '提单号',
  'SKU e.g. SPU-1006-01': 'SKU，例如 SPU-1006-01', 'Scan or type SKU': '扫码或输入 SKU',
  'OMS order #': '客户订单号', 'Reason / shift': '原因 / 班次', 'Seal no.': '封条号',
  'MSKU 4712 883': 'MSKU 4712 883', 'BL-SHA-2026-0118': 'BL-SHA-2026-0118',
  'CN / Shanghai (CNSHA)': 'CN / Shanghai (CNSHA)', 'US / EU / JP': 'US / EU / JP',
  'MSC ARIES / V.214E': 'MSC ARIES / V.214E', 'A-01': 'A-01', 'Cycle count (by location)': '循环盘点（按库位）',
  'Full stocktake (whole warehouse)': '全仓盘点', 'Reason / shift': '原因 / 班次',
  'Bonded warehouse': '保税仓', 'Transit': '过境', 'General trade': '一般贸易',
  'Create & Start': '创建并开始', 'Depart / Ship': '发运出仓', 'Restock from defect': '不良品转良品',
  'Search Menu...': '搜索菜单…', 'Collapse': '收起菜单', 'Home': '首页',
  'Items': '商品', '- All -': '全部', 'All': '全部',
  'items selected': '个商品已选', 'ASNs selected': '张入库通知已选', 'orders selected': '个订单已选',
  'QC records selected': '条质检记录已选', 'defect lines selected': '条不良品已选',
  'stocktakes selected': '张盘点单已选', 'locations selected': '个库位已选',
  'loads selected': '张装车单已选', 'returns selected': '条退货已选', 'rows selected': '行已选',
  'batches selected': '个波次已选', 'Blocked': '锁定',
};
const ZH_RULES = [
  [/^Total (\d+) Results$/, '共 $1 条'],
  [/^(\d+) Results$/, '$1 条'],
  [/^(\d+) \/ page$/, '$1 条/页'],
  [/^(\d+) \/ (\d+)$/, '$1 / $2'],
  [/^(\d+) (.+?) selected$/, '已选 $1 项'],
  [/^(\d+) items selected$/, '已选 $1 个商品'],
  [/^(\d+) lines · (\d+) pcs$/, '$1 行 · $2 件'],
  [/^(\d+) orders · (\d+) pcs$/, '$1 单 · $2 件'],
  [/^Pending (.+) Loads$/, '待发运 $1 车'],
  [/^In-flight (.+) Orders$/, '在途 $1 个订单'],
  [/^Lines (\d+)$/, '验货 $1 行'],
  [/^Order (\d+) Today (\d+) Tomorrow (\d+)$/, '普通 $1 · 今日 $2 · 明日 $3'],
  [/^(\d+) orders in flight$/, '$1 个订单在途'],
  [/^Pending (\d+) Loads$/, '待发运 $1 票'],
  [/^Variance Report · (.+)$/, '差异报表 · $1'],
  [/^Stocktake · (.+)$/, '盘点单 · $1'],
  [/^AQL 2\.5 · sample size (\d+)/, 'AQL 2.5 · 抽检数 $1'],
  [/^style total (\d+) pcs$/, '同款合计 $1 件'],
  [/^(\S+) on hand$/, '$1 在库'],
  [/^⬇ Export selected \((\d+)\)$/, '⬇ 导出所选 ($1)'],
  [/^Print ASN Label \((\d+)\)$/, '打印入库标签 ($1)'],
  [/^Batch selected \((\d+)\)$/, '所选订单生成波次 ($1)'],
  [/^Export selected \((\d+)\)$/, '导出所选 ($1)'],
  [/^Packed orders \((\d+)\)$/, '已打包订单 ($1)'],
  [/^QC (QC-\S+) posted · (\d+) pcs to defect stock$/, '质检 $1 已提交 · $2 件转不良品'],
];
let LANG = (localStorage.getItem('wms_lang') || 'zh');
function zhOfText(t) {
  const k = t.trim();
  if (!k) return null;
  if (ZH[k]) return ZH[k];
  const m = k.match(/^([⬇＋+－\-⚙📊🖨🚚✕✓›‹…⏻]+)\s*(.+)$/);
  if (m && ZH[m[2]]) return m[1] + ' ' + ZH[m[2]];
  for (const [re, rep] of ZH_RULES) if (re.test(k)) return k.replace(re, rep);
  return null;
}
function applyLang(root) {
  if (LANG !== 'zh' || !root) return;
  const scope = root.nodeType === 1 ? root : document.body;
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (['SCRIPT', 'STYLE', 'TEXTAREA'].includes(p.tagName)) return NodeFilter.FILTER_REJECT;
      if (p.classList && p.classList.contains('no-i18n')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(n => {
    const v = zhOfText(n.nodeValue);
    if (v != null) n.nodeValue = n.nodeValue.replace(n.nodeValue.trim(), v);
  });
  scope.querySelectorAll && scope.querySelectorAll('[placeholder]').forEach(el => {
    const v = zhOfText(el.placeholder);
    if (v) el.placeholder = v;
  });
}
let _langTimer = null;
const langObserver = new MutationObserver(() => {
  if (LANG !== 'zh') return;
  clearTimeout(_langTimer);
  _langTimer = setTimeout(() => applyLang(document.body), 16);
});
langObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

/* 财务账号（role=finance）：只能看 + 导出。后端也会统一拦 POST，前端这里只负责把按钮藏掉。 */
const RO_ACTS = new Set(['newOrder','newAsn','newLoad','mkBatch','runBatch','pickBatch','packBatch','departLoad',
  'locAdd','locBatchAdd','locBatchSave','locDel','locEdit','locSave','locDlgClose',
  'addOrderLine','addAsnLine','addBarcode','delBarcode','delLine','allocateOrder','batchOrder',
  'confirmPick','confirmPack','loadPick','loadPack','doRestock','newQc','newReturn','newTake',
  'newUser','submitUser','submitOrder','submitAsn','submitLoad','submitQc','submitReturn','submitTake',
  'stCount','stReason','takeApprove','takeCancel','takeSubmit','takeOpen','takeClose','takeVar','takeVarClose',
  'startScan','stopScan','submitExport','newExport','openWorker','umUsers',
  'kebabOrder','kebabLoad','kebabBatch','kebabTake','kebabDefect','kebabRet',
  'newVas','submitVas','vasClaim','vasDone','kebabVas','newDefect','saveDefect']);
const RO_PAGES = new Set(['home','item','location','asn','order','freight','vas','invq','invlog','ret','export','audit','settle']);
const isRO = () => !!(S.user && S.user.role === 'finance');

const MENU = [
  { key: 'master', label: 'Master Data', icon: '🗂', items: [{ k: 'item', t: 'Items' }, { k: 'location', t: 'Lot' }] },
  { key: 'inbound', label: 'Inbound', icon: '📥', items: [{ k: 'asn', t: 'ASN' }] },
  { key: 'quality', label: 'Quality', icon: '🔎', items: [{ k: 'qc', t: 'QC Check' }, { k: 'defect', t: 'Defect Stock' }] },
  { key: 'outbound', label: 'Outbound', icon: '📤', items: [{ k: 'order', t: 'Order' }, { k: 'pool', t: 'Order Pool' }, { k: 'batch', t: 'Batch' }, { k: 'pick', t: 'Pick Confirm' }, { k: 'pack', t: 'Pack' }, { k: 'freight', t: 'Freight Load' }, { k: 'vas', t: 'Value-Added' }] },
  { key: 'inventory', label: 'Inventory', icon: '📦', items: [{ k: 'invq', t: 'Inventory Query' }, { k: 'invlog', t: 'Inventory Log' }, { k: 'stocktake', t: 'Stocktake' }] },
  { key: 'return', label: 'Return', icon: '↩', items: [{ k: 'ret', t: 'Return Record' }] },
  { key: 'system', label: 'System', icon: '⚙', items: [{ k: 'export', t: 'Export Task' }, { k: 'settle', t: 'Settlement' }, { k: 'users', t: 'User' }, { k: 'audit', t: 'Audit Log' }] },
  { key: 'scan', label: 'Scan Station', icon: '📷', items: [{ k: 'scan', t: 'Scan Workstation' }, { k: 'lookup', t: 'Scan & Lookup' }] },
];
const TITLES = { home: 'Home', lookup: 'Scan & Lookup', item: 'Items', qc: 'QC Check', defect: 'Defect Stock', stocktake: 'Stocktake', scan: 'Scan Workstation', location: 'Lot', asn: 'ASN', order: 'Order', pool: 'Order Pool', batch: 'Batch', pick: 'Pick Confirm', pack: 'Pack', freight: 'Freight Load', vas: 'Value-Added', invq: 'Inventory Query', invlog: 'Inventory Log', ret: 'Return Record', export: 'Export Task', settle: 'Settlement', users: 'User', audit: 'Audit Log' };

function renderMenu() {
  const q = ($('#menuSearch').value || '').toLowerCase();
  const en = (localStorage.getItem('wms_lang') === 'en');
  // V3 菜单是中文源，英文模式优先用 te；搜索同时匹配中英文
  const ml = i => (en && i.te) ? i.te : i.t;
  let h = `<div class="mgroup open"><div class="msub" style="display:block;margin:0 0 4px"><a href="#" data-go="home" class="${S.cur === 'home' ? 'active' : ''}"><span style="margin-right:8px">📊</span>Home</a></div></div>`;
  h += MENU.map(g => {
    const items = g.items.filter(i => (!q || ml(i).toLowerCase().includes(q) || i.t.toLowerCase().includes(q)) && (!isRO() || RO_PAGES.has(i.k)));
    if (!items.length) return '';
    const open = S.open.has(g.key) || q;
    const gl = (en && g.ge) ? g.ge : g.label;
    return `<div class="mgroup ${open ? 'open' : ''}" data-g="${g.key}">
      <div class="mhead"><span class="ic">${g.icon}</span>${gl}<span class="arw">▶</span></div>
      <div class="msub">${items.map(i => `<a href="#" data-go="${i.k}" class="${S.cur === i.k ? 'active' : ''}">${ml(i)}</a>`).join('')}</div>
    </div>`;
  }).join('');
  $('#menu').innerHTML = h;
}
$('#menuSearch').addEventListener('input', renderMenu);
$('#collapseBtn').addEventListener('click', () => {
  $('#side').classList.toggle('collapsed');
  const c = $('#side').classList.contains('collapsed');
  $('#collapseBtn').querySelector('.lbl').textContent = c ? '' : 'Collapse';
  $('#menu').style.display = c ? 'none' : '';
  $('#side').querySelector('.side-search').style.display = c ? 'none' : '';
});

/* ---------------- tabs ---------------- */
function paintTabs() {
  const en = (localStorage.getItem('wms_lang') === 'en');
  const titleOf = t => (en && TITLES[t + '_en']) ? TITLES[t + '_en'] : TITLES[t];
  $('#tabs').innerHTML = S.tabs.map(t => `<div class="tab ${t === S.cur ? 'active' : ''}" data-tab="${t}">
      ${titleOf(t)}<span class="x" data-close="${t}">✕</span></div>`).join('');
}
function go(k, keep) {
  if (k === 'scan') { window.open('/w', '_blank'); return; }
  if (!TITLES[k]) k = 'home';
  if (!keep) {
    if (!S.tabs.includes(k)) S.tabs.push(k);
    S.cur = k;
    const g = MENU.find(m => m.items.some(i => i.k === k));
    if (g) S.open.add(g.key);
  }
  paintTabs(); renderMenu(); openPage(k);
}

document.addEventListener('click', e => {
  const goEl = e.target.closest('[data-go]');
  if (goEl) {
    e.preventDefault();
    if ($('#app').classList.contains('hidden')) { $('#desk').classList.add('hidden'); $('#app').classList.remove('hidden'); }
    go(goEl.dataset.go); return;
  }
  const tab = e.target.closest('[data-tab]');
  if (tab && !e.target.dataset.close) { S.cur = tab.dataset.tab; paintTabs(); renderMenu(); openPage(S.cur); return; }
  const cl = e.target.closest('[data-close]');
  if (cl) {
    const k = cl.dataset.close;
    S.tabs = S.tabs.filter(x => x !== k);
    if (S.cur === k) { S.cur = S.tabs[S.tabs.length - 1] || 'home'; if (!S.tabs.includes(S.cur)) S.tabs.push(S.cur); }
    paintTabs(); renderMenu(); openPage(S.cur); return;
  }
  const mh = e.target.closest('.mhead');
  if (mh) {
    const g = mh.parentElement.dataset.g;
    if (S.open.has(g)) S.open.delete(g); else S.open.add(g);
    renderMenu(); return;
  }
});

/* ---------------- layout helpers ---------------- */
function head(title, actions) {
  return `<div class="page-head"><h1>${title}</h1><div class="ha">${actions || ''}</div></div>`;
}
function filterBar(rows, page) {
  return `<div class="filters">${rows.join('')}
    <div class="f-actions">
      <button class="btn-ghost" data-act="reset" data-page="${page}">Clear Filters</button>
      <button class="btn-green" data-act="search" data-page="${page}">Search</button>
      <button class="btn-dash" data-act="more" data-page="${page}">More Filters</button>
    </div>
    <div class="more-row hidden" style="width:100%;display:flex;gap:18px;padding-top:12px">
      <div class="f-item"><label>Created From</label><input type="date" data-f="from"></div>
      <div class="f-item"><label>Created To</label><input type="date" data-f="to"></div>
    </div></div>`;
}
function fText(label, name, ph, w) {
  return `<div class="f-item"><label>${label}<span class="sort">⇅</span></label>
    <input data-f="${name}" placeholder="${ph || ''}" style="min-width:${w || 150}px"></div>`;
}
function fDate(label, name) {
  return `<div class="f-item"><label>${label}</label>
    <input type="date" data-f="${name}" style="min-width:140px"></div>`;
}
function fSel(label, name, opts) {
  return `<div class="f-item"><label>${label}</label>
    <select data-f="${name}">${opts.map(o => {
      const p = String(o).split('|');
      let v = p[0], t = p.length > 1 ? p[1] : p[0];
      // 占位项（全部 / 只看在售）的提交值必须是空串：value 里不能留中文，
      // 空值在后端与 filt() 都表示“不筛选”，显示文本由 i18n 层翻译。
      if (v === '- 全部 -' || v === '- 只看在售 -' || v === '全部' || v === 'All') v = '';
      return `<option value="${esc(v)}">${esc(t)}</option>`;
    }).join('')}</select></div>`;
}
function selBar(text, tools) {
  const n = (text.match(/\d+/) || [0])[0];
  return `<div class="selbar"><div style="display:flex;align-items:center;gap:10px">
      <span class="circle">${n}</span><span>${text}</span></div>
      <div class="tools">${tools || ''}</div></div>`;
}
function pager(id, total, pages) {
  const st = S.tp[id] || { page: 1, size: 10 };
  let nums = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - st.page) <= 2) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return `<div class="tfoot"><span>Total ${num(total)} Results</span>
    <div class="pg">
      <button data-act="pg" data-t="${id}" data-p="${st.page - 1}" ${st.page <= 1 ? 'disabled' : ''}>‹</button>
      ${nums.map(n => n === '…' ? '<button disabled>…</button>' : `<button data-act="pg" data-t="${id}" data-p="${n}" class="${n === st.page ? 'on' : ''}">${n}</button>`).join('')}
      <button data-act="pg" data-t="${id}" data-p="${st.page + 1}" ${st.page >= pages ? 'disabled' : ''}>›</button>
    </div>
    <select class="psize" data-act="psize" data-t="${id}">
      ${[10, 20, 50, 100].map(s => `<option value="${s}" ${s === st.size ? 'selected' : ''}>${s} / page</option>`).join('')}
    </select></div>`;
}

/* ---------------- generic table ---------------- */
function table(cfg) {
  const id = cfg.id;
  const st = S.tp[id] || (S.tp[id] = { page: 1, size: 10, sort: null, dir: 1 });
  let rows = cfg.rows.slice();
  if (!S.sel[id]) S.sel[id] = new Set();
  if (st.sort != null) {
    const col = cfg.cols[st.sort];
    rows.sort((a, b) => {
      let x = col.raw ? col.raw(a) : a[col.k], y = col.raw ? col.raw(b) : b[col.k];
      if (x == null) x = ''; if (y == null) y = '';
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * st.dir;
      return String(x).localeCompare(String(y)) * st.dir;
    });
  }
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / st.size));
  if (st.page > pages) st.page = pages;
  const view = rows.slice((st.page - 1) * st.size, st.page * st.size);
  S.viewCache = S.viewCache || {}; S.viewCache[id] = view;
  const key = cfg.key || 'id';
  S.keyOf = S.keyOf || {}; S.keyOf[id] = key;
  const selCount = S.sel[id].size;
  let h = '';
  if (cfg.select) {
    const tool = cfg.selTools ? cfg.selTools(selCount) : '';
    h += `<div class="selbar"><div style="display:flex;align-items:center;gap:10px">
        <span class="circle">${selCount}</span><span>${cfg.selLabel || 'selected'}</span></div>
        <div class="tools">${tool}</div></div>`;
  }
  h += `<div class="tablewrap"><table class="wt"><thead><tr>`;
  if (cfg.select) h += `<th style="width:38px"><input type="checkbox" class="check" data-act="chkall" data-t="${id}"></th>`;
  cfg.cols.forEach((c, i) => {
    h += `<th data-act="sort" data-t="${id}" data-i="${i}" style="${c.th || ''}">${c.t}${c.nosort ? '' : '<span class="s">⇅</span>'}</th>`;
  });
  if (cfg.actions) h += `<th style="text-align:right">Action</th>`;
  h += `</tr></thead><tbody>`;
  if (!view.length) {
    h += `<tr><td colspan="${cfg.cols.length + 2}"><div class="empty">No records found</div></td></tr>`;
  }
  view.forEach(r => {
    const k = String(r[key]);
    const rc = cfg.rowClass ? (cfg.rowClass(r) || '') : '';
    h += `<tr class="${rc}">`;
    if (cfg.select) h += `<td><input type="checkbox" class="check" data-act="chk" data-t="${id}" data-key="${esc(k)}" ${S.sel[id].has(k) ? 'checked' : ''}></td>`;
    cfg.cols.forEach(c => {
      const v = c.render ? c.render(r) : esc(r[c.k]);
      h += `<td class="${c.cls || ''}">${v}</td>`;
    });
    if (cfg.actions) h += `<td class="act">${cfg.actions(r)}</td>`;
    h += `</tr>`;
  });
  h += `</tbody></table></div>` + pager(id, total, pages);
  return h;
}

/* ---------------- drawer ---------------- */
function openDrawer(title, body, foot) {
  $('#drawer').innerHTML = `<h3>${title}<button class="xbtn" data-act="closeDrawer">✕</button></h3>
    <div class="body">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ''}`;
  $('#drawer').classList.remove('hidden'); $('#mask').classList.remove('hidden');
}
function closeDrawer() { $('#drawer').classList.add('hidden'); $('#mask').classList.add('hidden'); }
$('#mask').addEventListener('click', closeDrawer);

/* ---------------- kebab menu ---------------- */
function kebab(el, items) {
  document.querySelectorAll('.kmenu').forEach(x => x.remove());
  const m = document.createElement('div');
  m.className = 'kmenu';
  m.style.cssText = 'position:absolute;background:#fff;border:1px solid #e5e9f0;border-radius:8px;box-shadow:0 12px 30px rgba(15,23,42,.16);z-index:60;min-width:150px;padding:5px';
  m.innerHTML = items.map(i => `<div data-act="${i.act}" ${Object.entries(i.data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}
      style="padding:8px 10px;font-size:12.5px;border-radius:6px;cursor:pointer" onmouseover="this.style.background='#f1f5f9'" onmouseout="this.style.background=''">${i.label}</div>`).join('');
  document.body.appendChild(m);
  const r = el.getBoundingCustomerRect();
  m.style.left = Math.min(r.left - 110, window.innerWidth - 180) + 'px';
  m.style.top = (r.bottom + 6) + 'px';
  setTimeout(() => document.addEventListener('click', function h(ev) {
    if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', h); }
  }), 0);
}

/* ---------------- filter helpers ---------------- */
function readFilters() {
  const o = {};
  document.querySelectorAll('#page [data-f]').forEach(el => { o[el.dataset.f] = (el.value || '').trim(); });
  return o;
}
function filt(rows, q, spec) {
  let out = rows.filter(r => spec.every(([field, test]) => {
    const v = q[field];
    // “全部 / All / - All -” 都是不筛选的占位值（中英文两种界面都可能出现）
    if (!v || v === '' || v.startsWith('All') || v.includes('All') || v.includes('全部')) return true;
    return test(r, v);
  }));
  if (q.from) out = out.filter(r => (r.created_at || '') >= q.from);
  if (q.to) out = out.filter(r => (r.created_at || '').slice(0, 10) <= q.to);
  return out;
}

/* ================= data ================= */
async function load(k, force) {
  if (S.cache[k] && !force) return S.cache[k];
  let v;
  switch (k) {
    case 'home': v = await api('/api/wms/home'); break;
    case 'item': v = await api('/api/wms/items'); break;
    case 'location': v = await api('/api/wms/locations'); break;
    case 'asn': { const a = await api('/api/wms/asns'); const c = await api('/api/customers'); v = { rows: a.data, cust: c.data }; break; }
    case 'order': { const a = await api('/api/wms/orders'); const c = await api('/api/customers'); v = { rows: a.data, cust: c.data }; break; }
    case 'pool': v = await api('/api/wms/pool'); break;
    case 'batch': v = await api('/api/wms/batches'); break;
    case 'freight': v = await api('/api/wms/loads'); break;
    case 'vas': { const a = await api('/api/wms/vas'); v = { rows: a.data, stats: a.stats || {} }; break; }
    case 'invq': v = await api('/api/wms/inventory'); break;
    case 'invlog': v = await api('/api/wms/logs'); break;
    case 'ret': { const a = await api('/api/wms/returns'); const c = await api('/api/customers'); v = { rows: a.data, cust: c.data }; break; }
    case 'export': v = await api('/api/wms/exports'); break;
    case 'settle': v = await api('/api/wms/settlement' + (S.settleMonth ? '?month=' + encodeURIComponent(S.settleMonth) : '')); break;
    case 'users': v = await api('/api/users'); break;
    case 'audit': v = await api('/api/audits?limit=300'); break;
  }
  S.cache[k] = v;
  return v;
}
const statusPill = s => {
  const map = { created: 'amber', allocated: 'blue', batched: 'violet', picked: 'blue', packed: 'green', loaded: 'grey',
    pending: 'amber', departed: 'green', open: 'amber', partial: 'blue', closed: 'green', received: 'blue', reviewed: 'green',
    arrived: 'violet', active: 'green', Done: 'green', Empty: 'grey', Receiving: 'blue', 'In Progress': 'blue',
    Restock: 'green', Scrap: 'red', Normal: 'grey', Hot: 'red', Bulk: 'blue', Single: 'grey',
    normal: 'grey', urgent: 'amber', critical: 'red', working: 'blue', cancelled: 'grey',
    retag: 'violet', repack: 'blue', relabel: 'violet', inspect: 'amber', defect: 'red' };
  return `<span class="pill ${map[s] || 'grey'}">${esc(s || '-')}</span>`;
};
const PRIO = { normal: ['Normal', 'grey'], urgent: ['Urgent', 'amber'], critical: ['Critical', 'red'] };
const prioPill = v => { const x = PRIO[v || 'normal'] || [v, 'grey']; return `<span class="pill ${x[1]}">${x[0]}</span>`; };
const VAS_SVC = { retag: 'Re-tag', repack: 'Re-pack', relabel: 'Relabel', inspect: 'Open-box',
                  defect: 'Defect', remove_hangtag: 'Remove hangtag', change_hanger: 'Change hanger',
                  remove_hanger: 'Remove hanger', other: 'Other' };
const vasLabel = v => (v && v.service_label) || VAS_SVC[v.service_type] || v.service_type || '';
const VAS_TGT = { carton: 'Carton', tray: 'Pallet', sku: 'SKU', order: 'Order' };
const TRADE_LABEL = { general: 'General trade', bonded: 'Bonded', reexport: 'Re-export', transit: 'Transit' };
const tradeLabel = v => TRADE_LABEL[(v || 'general')] || (v || 'General trade');
const CUSTOMS = { pending: ['Pending', 'amber'], declared: ['Declared', 'blue'], cleared: ['Cleared', 'green'], held: ['Held', 'red'] };
const customsPill = v => {
  const [t, c] = CUSTOMS[(v || 'pending')] || [v || 'Pending', 'grey'];
  return `<span class="pill ${c}">${t}</span>`;
};
const custName = c => c && c.name ? c.name : '-';
const fmtDate = t => (t || '').replace('T', ' ').slice(0, 16);

/* ================= pages ================= */
const PAGES = {
  /* ---------------- Home ---------------- */
  async home() {
    const d = await load('home');
    const k = d.data;
    const card = (label, val, meta) => `<div class="kpi"><div class="k">${label}</div><div class="v">${num(val)}</div>
        <div class="meta">${meta || ''}</div></div>`;
    let h = head('📊 Home', '');
    h += `<div class="home">
      <div class="hrow"><h2>Priority Orders</h2><span class="cnt">${num(k.in_flight)} orders in flight</span>
        ${k.urgent_orders ? `<span class="pill red" style="margin-left:10px">⚡ ${num(k.urgent_orders)} urgent open</span>` : ''}
        ${k.vas_pending ? `<span class="pill violet" style="margin-left:8px">🔧 ${num(k.vas_pending)} value-added open</span>` : ''}</div>
      <div class="kpi-grid">
        ${card('Awaiting batch', k.awaiting_batch, '<span>Overdue <b>0</b></span><span>Today <b>0</b></span><span>Tomorrow <b>0</b></span>')}
        ${card('Picking', k.picking, '<span>Batches in progress</span>')}
        ${card('Awaiting pack', k.awaiting_pack, '<span>Picked, not packed</span>')}
        ${card('Awaiting load', k.awaiting_load, '<span>Packed, not loaded</span>')}
        ${card('Awaiting pickup', k.awaiting_pickup, '<span>Loads booked</span>')}
        ${card('Today inbound', k.today_in, '<span>Units received</span>')}
        ${card('Today outbound', k.today_out, '<span>Units shipped</span>')}
        ${card('Loads in queue', (d.loads || []).length, '<span>Open freight loads</span>')}
      </div>
      <div class="hrow" style="margin-top:26px"><h2>Freight Loads</h2></div>
      <div style="display:flex;align-items:center;justify-content:space-between">
        <div class="seg" id="homeSeg"><button class="on" data-act="hseg" data-v="load">Freight Load</button><button data-act="hseg" data-v="order">Order Operation</button></div>
        <div class="hsearch"><input id="homeQ" placeholder="Load / Order / Customer"><button class="refresh" data-act="hrefresh">⟳</button></div>
      </div>`;
    const q = (S.q.home && S.q.home.q || '').toLowerCase();
    const mode = (S.q.home && S.q.home.mode) || 'load';
    if (mode === 'load') {
      const rows = (d.loads || []).filter(r => !q || [r.no, r.customer, r.carrier].join(' ').toLowerCase().includes(q));
      h += `<div class="group"><div class="gh">▾ Pending loads <span class="cnt-pill">${rows.length}</span> Loads</div><div class="gbody">
        ${rows.length ? rows.map(r => `<div class="lrow"><span class="link" data-act="loadDetail" data-id="${r.id}">${esc(r.no)}</span>
          <span><span class="truck">🚚</span> ${esc(r.carrier || '-')} · ${num(r.orders)} orders · ${num(r.qty)} pcs</span>
          <span class="cust">${esc(r.customer || '-')}</span><span class="age">${statusPill(r.status)}</span></div>`).join('')
        : '<div class="empty">No freight loads — create one from Freight Load page</div>'}
      </div></div>`;
    } else {
      const rows = (d.orders || []).filter(r => !q || [r.no, r.customer, r.carrier].join(' ').toLowerCase().includes(q));
      h += `<div class="group"><div class="gh">▾ In-flight <span class="cnt-pill">${rows.length}</span> Orders</div><div class="gbody">
        ${rows.length ? rows.map(r => `<div class="lrow"><span class="link" data-act="orderDetail" data-id="${r.no}">${esc(r.no)}</span>
          <span>${esc(r.customer || '-')} · ${num(r.lines)} lines · ${num(r.qty)} pcs</span>
          <span class="cust">${esc(r.carrier || '-')}</span><span class="age">${statusPill(r.status)}</span></div>`).join('')
        : '<div class="empty">No open orders</div>'}
      </div></div>`;
    }
    h += `</div>`;
    return h;
  },

  /* ---------------- Item ---------------- */
  async item() {
    const d = await load('item');
    const q = S.q.item || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.barcode || '').includes(v) || (r.name || '').toLowerCase().includes(v.toLowerCase()) || (r.hs_code || '').includes(v) || (r.declared_name || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
    ]);
    let h = head('Items', '');
    h += filterBar([
      fText('SKU / Barcode / HS', 'sku', 'Fuzzy search', 200),
      fSel('Customer', 'customer', ['- All -', ...Array.from(new Set(d.data.map(r => r.customer).filter(Boolean)))]),
    ], 'item');
    h += table({
      id: 'item', rows, key: 'sku', select: true, selLabel: 'items selected',
      selTools: n => `<button class="btn-ghost" data-act="printLabels">🖨 打印标签 (${n})</button>`,
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Item', k: 'name', render: r => `${esc(r.name || '-')}<div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div>` },
        { t: 'Barcode', k: 'barcode', render: r => r.barcode ? esc(r.barcode) : '<span style="color:#94a3b8">-</span>' },
        { t: 'HS Code', k: 'hs_code', render: r => r.hs_code ? `<span class="mono">${esc(r.hs_code)}</span>` : '<span style="color:#94a3b8">-</span>' },
        { t: 'Origin', k: 'origin_country', render: r => r.origin_country ? `<span class="pill blue">${esc(r.origin_country)}</span>` : '<span style="color:#94a3b8">-</span>' },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Lot', k: 'locations', render: r => `<span class="sub" style="color:#334155;font-size:11.5px">${esc((r.locations || '-').replace(/:([0-9]+)/g, ' ($1)'))}</span>` },
        { t: 'On Hand', k: 'on_hand', cls: 'num', render: r => num(r.on_hand) },
        { t: 'Allocated', k: 'allocated', cls: 'num', render: r => num(r.allocated) },
        { t: 'Available', k: 'available', cls: 'num', render: r => `<b>${num(r.available)}</b>` },
        { t: 'Safety', k: 'safety_stock', cls: 'num', render: r => num(r.safety_stock) },
      ],
      actions: r => `<span class="chev" data-act="itemDetail" data-sku="${esc(r.sku)}">›</span>`,
    });
    return h;
  },

  /* ---------------- Lot ---------------- */
  async location() {
    const d = await load('location');
    const q = S.q.location || {};
    const rows = filt(d.data, q, [['code', (r, v) => (r.code || '').toLowerCase().includes(v.toLowerCase())]]);
    let h = head('Lot', `<button class="btn-o" data-act="printDoc" data-url="/print/location?all=1&auto=1">🖨 打印全部库位标签</button>
      <button class="btn-o" data-act="export" data-kind="inventory">⬇ Export</button>

      <button class="btn-solid" data-act="locAdd">＋ 新增库位</button>`);
    h += filterBar([fText('Lot', 'code', 'Fuzzy search', 200)], 'location');
    h += `<div style="padding:0 22px 10px;font-size:12.5px;color:#64748b">
      库位码可自定义，如 A-01、C-3-2、COLD-01；改名时在库、流水与盘点记录同步迁移，历史记录保持连续。</div>`;
    h += table({
      id: 'location', rows, key: 'code', select: true, selLabel: 'locations selected',
      selTools: n => `<button class="btn-ghost" data-act="printLocations">🖨 打印标签 (${n})</button>`,
      cols: [
        { t: 'Lot', k: 'code', render: r => `<span class="link">${esc(r.code)}</span>` },
        { t: 'Aisle', k: 'aisle', render: r => `<b>${esc(r.aisle || '-')}</b>` },
        { t: 'Spot', k: 'spot', render: r => esc(r.spot || '-') },
        { t: 'Description', k: 'descr', render: r => {
            if (localStorage.getItem('wms_lang') === 'en') return esc(r.descr_en || r.descr || '-');
            return `${esc(r.descr || '-')}${r.descr_en ? ` <span class="sub" style="color:#94a3b8">${esc(r.descr_en)}</span>` : ''}`;
          } },
        { t: 'SKU Count', k: 'skus', cls: 'num', render: r => num(r.skus) },
        { t: 'On Hand', k: 'qty', cls: 'num', render: r => num(r.qty) },
      ],
      actions: r => `<span class="link" style="font-size:12px;margin-right:10px" data-act="printDoc" data-url="/print/location?code=${encodeURIComponent(r.code)}&auto=1">打印</span>
        <span class="link" style="font-size:12px;margin-right:10px" data-act="locEdit" data-code="${esc(r.code)}" data-desc="${esc(r.descr || '')}" data-descen="${esc(r.descr_en || '')}" data-aisle="${esc(r.aisle || '')}" data-spot="${esc(r.spot || '')}">编辑</span>
        <span class="link" style="font-size:12px;color:#b91c1c" data-act="locDel" data-code="${esc(r.code)}" data-qty="${r.qty}">删除</span>`,
    });
    return h;
  },

  /* ---------------- ASN ---------------- */
  async asn() {
    const d = await load('asn');
    const q = S.q.asn || {};
    const rows = filt(d.rows, q, [
      ['number', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.supplier || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => (r.status || '') === v],
    ]);
    let h = head('ASN', `<button class="btn-o" data-act="export" data-kind="asn">⬇ Export</button>
      <button class="btn-solid" data-act="newAsn">＋ Create ASN</button>`);
    h += filterBar([
      fText('Number', 'number', 'Fuzzy search', 170),
      fSel('Customer', 'customer', ['- All -', ...d.cust.map(c => c.name)]),
      fSel('Status', 'status', ['- All -', 'open', 'partial', 'closed']),
    ], 'asn');
    h += table({
      id: 'asn', rows, select: true, selLabel: 'ASNs selected',
      selTools: n => `<button class="btn-ghost" data-act="printAsn">🖨 打印入库标签 (${n})</button>`,
      cols: [
        { t: 'WMS Number', k: 'no', render: r => `<span class="link" data-act="asnDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Supplier', k: 'supplier', render: r => esc(r.supplier || '-') },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Lines · Qty', k: 'lines', render: r => `${num(r.lines)} · ${num(r.expected)}` },
        { t: 'Received', k: 'received', cls: 'num', render: r => num(r.received) },
        { t: 'Container / B/L', k: 'container_no', render: r => `${esc(r.container_no || '-')}<div class="sub">${esc(r.bl_no || '')}</div>` },
        { t: 'Trade Mode', k: 'trade_mode', render: r => statusPill(tradeLabel(r.trade_mode)) },
        { t: 'ETA Date', k: 'eta', render: r => esc(r.eta || '-') },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="asn" data-id="${r.id}">⋮</button><span class="chev" data-act="asnDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Order ---------------- */
  async order() {
    const d = await load('order');
    const q = S.q.order || {};
    const rows = filt(d.rows, q, [
      ['number', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.customer_ref || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => (r.status || '') === v],
      ['carrier', (r, v) => (r.carrier || '') === v],
    ]);
    let h = head('Order', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>
      <button class="btn-solid" data-act="newOrder">＋ Create Order</button>`);
    h += filterBar([
      fText('Number', 'number', 'Fuzzy search', 160),
      fSel('Customer', 'customer', ['- All -', ...d.cust.map(c => c.name)]),
      fSel('Status', 'status', ['- All -', 'created', 'allocated', 'batched', 'picked', 'packed', 'loaded', 'cancelled']),
      fSel('Carrier', 'carrier', ['- All -', ...Array.from(new Set(d.rows.map(r => r.carrier).filter(Boolean)))]),
    ], 'order');
    h += table({
      id: 'order', rows, select: true, selLabel: 'orders selected',
      selTools: n => `<button class="btn-ghost" data-act="mkBatch" data-n="${n}">⚙ Batch selected (${n})</button>`,
      cols: [
        { t: 'Order #', k: 'no', render: r => `<span class="link" data-act="orderDetail" data-no="${esc(r.no)}">${esc(r.no)}</span>
            <div class="sub">WMS: ${esc(r.customer_ref || r.no)}</div>` },
        { t: 'Batch Number', k: 'batch_no', render: r => r.batch_no ? `<span class="link" data-act="batchDetail" data-no="${esc(r.batch_no)}">${esc(r.batch_no)}</span>` : '-' },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'SKU · PCS', k: 'qty', render: r => `${num(r.lines)} · ${num(r.qty)}` },
        { t: 'Destination', k: 'dest_country', render: r => r.dest_country ? `<span class="pill blue">${esc(r.dest_country)}</span> <span class="sub">${esc(r.incoterm || '')}</span>` : '<span style="color:#94a3b8">-</span>' },
        { t: 'Customs', k: 'customs_status', render: r => customsPill(r.customs_status) },
        { t: 'Priority', k: 'priority', render: r => prioPill(r.priority) },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
      ],
      rowClass: r => (r.priority === 'critical' ? 'row-critical' : (r.priority === 'urgent' ? 'row-urgent' : '')),
      actions: r => `<span class="link" style="font-size:12px;margin-right:10px" data-act="printDoc" data-url="/print/packing?order=${encodeURIComponent(r.no)}&auto=1">打印</span>
        <button class="kebab" data-act="kebabOrder" data-no="${esc(r.no)}" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="orderDetail" data-no="${esc(r.no)}">›</span>`,
    });
    return h;
  },
};

Object.assign(PAGES, {
  /* ---------------- Order Pool ---------------- */
  async pool() {
    const d = await load('pool');
    const q = S.q.pool || {};
    const rows = d.data;
    PAGES._poolRows = rows;   // runBatch 组波时要用到 cbm 做上限截断
    const carriers = Array.from(new Set(rows.map(r => r.carrier || 'Default')));
    const selCar = q.carrier || '__all__';
    const shown = selCar === '__all__' ? rows : rows.filter(r => (r.carrier || 'Default') === selCar);
    const tree = [
      `<a href="#" data-act="poolSel" data-v="__all__" class="${selCar === '__all__' ? 'on' : ''}" style="display:block;padding:7px 10px;border-radius:6px;font-size:12.5px;${selCar === '__all__' ? 'background:#ecfdf5;color:#047857;font-weight:600' : ''}">All Orders <span style="float:right;color:#94a3b8">${rows.length}</span></a>`,
      ...carriers.map(c => {
        const n = rows.filter(r => (r.carrier || 'Default') === c).length;
        const on = selCar === c;
        return `<a href="#" data-act="poolSel" data-v="${esc(c)}" style="display:block;padding:7px 10px;border-radius:6px;font-size:12.5px;${on ? 'background:#ecfdf5;color:#047857;font-weight:600' : ''}">${esc(c)} <span style="float:right;color:#94a3b8">${n}</span></a>`;
      }),
    ].join('');
    let h = head('Order Pool', '');
    h += `<div style="display:flex;gap:0;background:#fff">
      <div style="width:250px;border-right:1px solid #e5e9f0;padding:14px">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:8px">
          <a href="#" data-act="poolAll" style="color:#059669">Select All</a>
          <a href="#" data-act="poolNone" style="color:#64748b">Unselect All</a></div>
        ${tree}
      </div>
      <div style="flex:1;min-width:0">`;
    h += table({
      id: 'pool', rows: shown, select: true, selLabel: 'orders selected', key: 'id',
      cols: [
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'WMS #', k: 'no', render: r => `<span class="link" data-act="orderDetail" data-no="${esc(r.no)}">${esc(r.no)}</span>` },
        { t: 'Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'SKU Count', k: 'skus', cls: 'num', render: r => num(r.skus) },
        { t: 'Quantity', k: 'qty', cls: 'num', render: r => num(r.qty) },
        { t: 'CBM', k: 'cbm', cls: 'num', render: r => (Number(r.cbm) || 0).toFixed(2) },
        { t: 'Priority', k: 'priority', render: r => prioPill(r.priority) },
      ],
      rowClass: r => (r.priority === 'critical' ? 'row-critical' : (r.priority === 'urgent' ? 'row-urgent' : '')),
    });
    h += `</div></div>`;
    const selN = (S.sel.pool || new Set()).size;
    h += `<div style="background:#fff;border-top:1px solid #e5e9f0;padding:14px 22px;display:flex;align-items:flex-end;gap:22px;flex-wrap:wrap">
      <div class="f-item"><label>Batch Limit · Orders ≤</label><input data-b="limit" value="50" style="width:90px"></div>
      <div class="f-item"><label>Batch Limit · CBM ≤</label><input data-b="cbm" value="20.0" style="width:90px"></div>
      <div class="f-item"><label>Priority</label><select data-b="priority"><option value="Normal">Normal</option><option value="Urgent">Urgent</option><option value="Critical">Critical</option></select></div>
      <div style="font-size:12px;color:#64748b;max-width:360px;line-height:1.5">
        发运批次：<b style="color:#334155">按批次人工指定</b>（默认取最早到货批次，可改选）</div>
      <div style="margin-left:auto;display:flex;align-items:center;gap:14px">
        <span style="font-size:12px;color:#64748b">Simulation: <b style="color:#047857">${selN} orders selected</b></span>
        <button class="btn-green" data-act="runBatch" ${selN ? '' : 'disabled style="opacity:.5"'}>Run Batching</button>
      </div></div>`;
    return h;
  },

  /* ---------------- Batch ---------------- */
  async batch() {
    const d = await load('batch');
    const q = S.q.batch || {};
    const rows = filt(d.data, q, [
      ['no', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase())],
      ['status', (r, v) => (r.status || '') === v],
      ['type', (r, v) => (r.type || '') === v],
      ['carrier', (r, v) => (r.carrier || '') === v],
    ]);
    let h = head('Batch', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>`);
    h += filterBar([
      fText('Batch # / Pick Task #', 'no', 'Fuzzy search', 190),
      fSel('Batch Type', 'type', ['- All -', 'Single', 'Bulk', 'Freight']),
      fSel('Carrier', 'carrier', ['- All -', ...Array.from(new Set(d.data.map(r => r.carrier).filter(Boolean)))]),
      fSel('Status', 'status', ['- All -', 'pending', 'picked', 'packed']),
    ], 'batch');
    h += table({
      id: 'batch', rows, select: true, selLabel: 'batches selected', key: 'id',
      selTools: n => `<button class="btn-ghost" data-act="printPicks">🖨 打印拣货单 (${n})</button>`,
      cols: [
        { t: 'Batch #', k: 'no', render: r => `<span class="link" data-act="batchDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Description', k: 'descr', render: r => `${esc(r.type || '-')} · ${num(r.orders)} orders<div class="sub">${esc(r.customer || '-')}</div>` },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Priority', k: 'priority', render: r => statusPill(r.priority || 'Normal') },
        { t: 'Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'Orders', k: 'orders', cls: 'num', render: r => num(r.orders) },
        { t: 'SKU · Qty', k: 'qty', render: r => `${num(r.skus)} · ${num(r.qty)}` },
        { t: 'Pick Progress %', k: 'pick', cls: 'num', render: r => r.status === 'picked' || r.status === 'packed' ? '100%' : '0%' },
        { t: 'Pack Progress %', k: 'pack', cls: 'num', render: r => r.status === 'packed' ? '100%' : '0%' },
        { t: 'Created At', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<span class="link" style="font-size:12px;margin-right:10px" data-act="printDoc" data-url="/print/picklist?batch=${r.id}&auto=1">打印</span>
        <button class="kebab" data-act="kebabBatch" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="batchDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Pick Confirm ---------------- */
  async pick() {
    let h = head('Pick Confirm', '');
    const t = S.pickTask;
    if (!t) {
      h += `<div class="scanwrap"><div class="scan-card"><div class="ico">📦</div>
        <h3>Picking Confirm</h3><p>Scan Pick Task Number to start</p>
        <input id="pickInput" placeholder="e.g. B-000001" autofocus>
        <button class="go" data-act="loadPick">Load Picking Task</button></div></div>`;
      return h;
    }
    h += `<div style="padding:18px 22px">
      <div style="background:#fff;border:1px solid #e5e9f0;border-radius:12px;overflow:hidden">
        <div style="padding:14px 18px;border-bottom:1px solid #e5e9f0;display:flex;justify-content:space-between;align-items:center">
          <div><b style="font-size:15px">${esc(t.data.no)}</b> ${statusPill(t.data.status)}
            <div style="font-size:12px;color:#64748b;margin-top:4px">${esc(t.data.customer || '-')} · ${esc(t.data.carrier || '-')} · ${num(t.items.length)} lines</div></div>
          <div style="display:flex;gap:10px"><button class="btn-ghost" data-act="closeTask">Cancel</button>
            <button class="btn-green" data-act="confirmPick" data-id="${t.data.id}">Confirm Picking</button></div>
        </div>
        <table class="wt"><thead><tr><th>SKU</th><th>Item</th><th>Lot</th><th class="num">Qty to pick</th><th>Orders</th></tr></thead><tbody>
        ${t.items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
          <td>${esc((i.orders || '').split(',')[0] || '-')}</td><td class="num"><b style="font-size:14px">${num(i.qty)}</b></td>
          <td class="sub">${esc(i.orders || '')}</td></tr>`).join('')}
        </tbody></table></div></div>`;
    return h;
  },

  /* ---------------- Pack ---------------- */
  async pack() {
    let h = head('Pack', '');
    const t = S.packTask;
    if (!t) {
      h += `<div class="scanwrap"><div class="scan-card"><div class="ico">📦</div>
        <h3>Pack Station</h3><p>Scan a batch to start packing</p>
        <input id="packInput" placeholder="e.g. B-000001" autofocus>
        <button class="go" data-act="loadPack">Load Batch</button></div></div>`;
      return h;
    }
    h += `<div style="padding:18px 22px">
      <div style="background:#fff;border:1px solid #e5e9f0;border-radius:12px;overflow:hidden">
        <div style="padding:14px 18px;border-bottom:1px solid #e5e9f0;display:flex;justify-content:space-between;align-items:center">
          <div><b style="font-size:15px">${esc(t.data.no)}</b> ${statusPill(t.data.status)}
            <div style="font-size:12px;color:#64748b;margin-top:4px">${esc(t.data.customer || '-')} · ${num(t.items.length)} lines</div></div>
          <div style="display:flex;gap:10px"><button class="btn-ghost" data-act="closeTask">Cancel</button>
            <button class="btn-green" data-act="confirmPack" data-id="${t.data.id}">Confirm Packing</button></div>
        </div>
        <table class="wt"><thead><tr><th>SKU</th><th>Item</th><th class="num">Picked</th><th class="num">Pack</th></tr></thead><tbody>
        ${t.items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
          <td class="num">${num(i.picked || i.qty)}</td><td class="num"><b>${num(i.qty)}</b></td></tr>`).join('')}
        </tbody></table></div></div>`;
    return h;
  },

  /* ---------------- Freight Load ---------------- */
  async freight() {
    const d = await load('freight');
    const q = S.q.freight || {};
    const rows = filt(d.data, q, [
      ['no', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.bol_no || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['status', (r, v) => (r.status || '') === v],
    ]);
    let h = head('Freight Load', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>
      <button class="btn-solid" data-act="newLoad">＋ Create Freight Load</button>`);
    h += filterBar([
      fText('Load # / BOL #', 'no', 'Fuzzy search', 180),
      fSel('Customer', 'customer', ['- All -', ...Array.from(new Set(d.data.map(r => r.customer).filter(Boolean)))]),
      fSel('Status', 'status', ['- All -', 'pending', 'departed']),
    ], 'freight');
    h += table({
      id: 'freight', rows, select: true, selLabel: 'loads selected', key: 'id',
      cols: [
        { t: 'Load #', k: 'no', render: r => `<span class="link" data-act="loadDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Orders', k: 'orders', cls: 'num', render: r => num(r.orders) },
        { t: 'Volume · PCS', k: 'qty', render: r => `${(Number(r.qty || 0) * 0.005).toFixed(2)} CBM · ${num(r.qty)}` },
        { t: 'BOL #', k: 'bol_no', render: r => esc(r.bol_no || '-') },
        { t: 'Trucking Carrier', k: 'carrier', render: r => esc(r.carrier || '-') },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Scheduled Pickup', k: 'scheduled_pickup', render: r => esc(r.scheduled_pickup || '-') },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<span class="link" style="font-size:12px;margin-right:10px" data-act="printDoc" data-url="/print/load?id=${r.id}&auto=1">打印</span>
        <button class="kebab" data-act="kebabLoad" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="loadDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Inventory Query ---------------- */
  async invq() {
    const d = await load('invq');
    const sup = ((await api('/api/wms/suppliers')).data || []);
    const q = S.q.invq || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.name || '').toLowerCase().includes(v.toLowerCase())],
      ['location', (r, v) => (r.location || '').toLowerCase().includes(v.toLowerCase())],
      ['ctr', (r, v) => (r.containers || '').toLowerCase().includes(v.toLowerCase())],
      ['customer', (r, v) => (r.customer || '') === v],
      ['color', (r, v) => (r.color || '') === v],
      ['status', (r, v) => (r.status || 'AVAILABLE') === v],
      ['supplier', (r, v) => (r.suppliers || '').includes(v)],
      // 日期按「批次到货日」筛：只要这堆货里有落在这个区间的批次就出来，数量仍是合计
      ['df', (r, v) => !r.arrived_to || (r.arrived_to || '') >= v],
      ['dt', (r, v) => !r.arrived_from || (r.arrived_from || '') <= v],
    ]);
    let h = head('库存查询 <span class="mx-sub">按款与库位查看在库量；供应商与到货日按来货批次筛选</span>',
      `<button class="btn-o" data-act="export" data-kind="inventory">⬇ 导出</button>`);
    h += filterBar([
      fText('SKU / 品名', 'sku', '模糊搜索', 170),
      fText('库位', 'location', '模糊搜索', 150),
      fText('柜号', 'ctr', '模糊搜索', 140),
      fSel('客户', 'customer', ['- 全部 -', ...Array.from(new Set(d.data.map(r => r.customer).filter(Boolean)))]),
      fSel('颜色 COLOR', 'color', ['- 全部 -', ...Array.from(new Set(d.data.map(r => r.color).filter(Boolean)))]),
      fSel('状态 STATUS', 'status', ['- 全部 -', 'AVAILABLE', 'ERROR', 'REPACKED']),
      fSel('供应商', 'supplier', ['- 全部 -', ...sup.map(x => x.name)]),
      fDate('到货日 从', 'df'), fDate('到', 'dt'),
    ], 'invq');
    h += table({
      id: 'invq', rows, key: 'sku', select: true, selLabel: '行已选',
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'STATUS', k: 'status', render: r => {
            const st = r.status || 'AVAILABLE';
            const cls = st === 'ERROR' ? 'pill red' : (st === 'REPACKED' ? 'pill amber' : 'pill green');
            const tip = st === 'ERROR' ? (r.note || (r.customer ? '' : '')) : (st === 'REPACKED' ? '已换包装，出库前确认包装' : '');
            return `<span class="${cls}" ${tip ? `title="${esc(tip)}"` : ''}>${st}</span>`
              + (r.note ? `<div class="sub">${esc(r.note)}</div>` : '');
          } },
        { t: '品名', k: 'name', render: r => `${esc(r.name)}<div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div>` },
        { t: '客户', k: 'customer', render: r => esc(r.customer || '-') },
        { t: '供应商', k: 'suppliers', render: r => esc(r.suppliers || '-') },
        { t: '通道 AISLE', k: 'aisle', render: r => `<b>${esc(r.aisle || '-')}</b>` },
        { t: '货位 SPOT', k: 'spot', render: r => esc(r.spot || '-') },
        { t: '库位', k: 'location', render: r => `<span class="sub">${esc(r.location)}</span>` },
        { t: '柜号', k: 'containers', render: r => `<span class="sub">${esc(r.containers || '-')}</span>` },
        { t: '批次到货', k: 'arrived_from', render: r => r.arrived_from
            ? `<span class="sub">${esc(r.arrived_from)}${r.arrived_to && r.arrived_to !== r.arrived_from ? ' ~ ' + esc(r.arrived_to) : ''}</span>`
            : '<span class="sub">-</span>' },
        { t: '在库', k: 'total', cls: 'num', render: r => num(r.total) },
        { t: '箱数', k: 'cartons', cls: 'num', render: r => `<span class="sub">${num(r.cartons)}</span>` },
        { t: '可用', k: 'available', cls: 'num', render: r => `<b>${num(r.available)}</b>` },
        { t: '已分配', k: 'allocated', cls: 'num', render: r => num(r.allocated) },
      ],
      actions: r => `<span class="chev" data-act="itemDetail" data-sku="${esc(r.sku)}">›</span>`,
    });
    return h;
  },

  /* ---------------- Inventory Log ---------------- */
  async invlog() {
    const d = await load('invlog');
    const q = S.q.invlog || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase())],
      ['location', (r, v) => (r.location || '').toLowerCase().includes(v.toLowerCase())],
      ['type', (r, v) => (r.type || '') === v],
      ['customer', (r, v) => (r.customer || '') === v],
    ]);
    let h = head('Inventory Log', `<button class="btn-o" data-act="export" data-kind="movements">⬇ Export</button>`);
    h += filterBar([
      fText('SKU', 'sku', 'Fuzzy search', 160),
      fText('Lot', 'location', 'Fuzzy search', 140),
      fSel('Event Type', 'type', ['- All -', 'inbound', 'outbound', 'adjust']),
      fSel('Customer', 'customer', ['- All -', ...Array.from(new Set(d.data.map(r => r.customer).filter(Boolean)))]),
    ], 'invlog');
    h += table({
      id: 'invlog', rows, key: 'created_at',
      cols: [
        { t: 'Event Date', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Item', k: 'name', render: r => esc(r.name) },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Lot', k: 'location', render: r => esc(r.location) },
        { t: 'Event Type', k: 'type', render: r => `<span class="pill ${r.type === 'inbound' ? 'green' : r.type === 'outbound' ? 'amber' : 'grey'}">${esc(r.type)}</span>` },
        { t: 'Qty', k: 'qty', cls: 'num', render: r => (r.type === 'outbound' ? '-' : '+') + num(r.qty) },
        { t: 'WMS# / OMS#', k: 'reference_no', render: r => esc(r.reference_no || '-') },
        { t: 'Operator', k: 'operator', render: r => esc(r.operator || '-') },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="invlog">⋮</button>`,
    });
    return h;
  },

  /* ---------------- Return Record ---------------- */
  async ret() {
    const d = await load('ret');
    const q = S.q.ret || {};
    const rows = filt(d.rows, q, [
      ['no', (r, v) => (r.no || '').toLowerCase().includes(v.toLowerCase()) || (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.tracking_no || '').toLowerCase().includes(v.toLowerCase())],
      ['status', (r, v) => (r.status || '') === v],
      ['decision', (r, v) => (r.decision || '') === v],
    ]);
    let h = head('Return Record', `<button class="btn-o" data-act="export" data-kind="orders">⬇ Export</button>
      <button class="btn-solid" data-act="newReturn">＋ New Return</button>`);
    h += filterBar([
      fText('Return# / Tracking# / SKU', 'no', 'Fuzzy search', 200),
      fSel('Status', 'status', ['- All -', 'received', 'reviewed']),
      fSel('Decision', 'decision', ['- All -', 'restock', 'scrap']),
    ], 'ret');
    h += table({
      id: 'ret', rows, select: true, selLabel: 'returns selected', key: 'id',
      selTools: n => `<button class="btn-ghost">🖨 Print Returned LPN (${n})</button>`,
      cols: [
        { t: 'Return #', k: 'no', render: r => `<span class="link" data-act="retDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Tracking #', k: 'tracking_no', render: r => esc(r.tracking_no || '-') },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'SKU', k: 'sku', render: r => esc(r.sku) },
        { t: 'Qty', k: 'qty', cls: 'num', render: r => num(r.qty) },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Decision', k: 'decision', render: r => statusPill(r.decision === 'restock' ? 'Restock' : 'Scrap') },
        { t: 'LPN', k: 'lpn', render: r => esc(r.lpn || '-') },
        { t: 'Lot', k: 'location', render: r => esc(r.location || '-') },
        { t: 'Note', k: 'note', render: r => esc(r.note || '-') },
        { t: 'Received', k: 'received_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.received_at))}</span>` },
        { t: 'Reviewed', k: 'reviewed_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.reviewed_at) || '-')}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebabRet" data-id="${r.id}" data-status="${r.status}">⋮</button><span class="chev" data-act="retDetail" data-id="${r.id}">›</span>`,
    });
    return h;
  },

  /* ---------------- Value-Added Work ---------------- */
  async vas() {
    const d = await load('vas');
    const q = S.q.vas || {};
    const rows = filt(d.rows, q, [
      ['q', (r, v) => [r.no, r.order_no, r.sku, r.target_ref, r.customer].join(' ').toLowerCase().includes(v.toLowerCase())],
      ['status', (r, v) => (r.status || '') === v],
      ['service', (r, v) => (r.service_type || '') === v],
      ['priority', (r, v) => (r.priority || 'normal') === v],
    ]);
    const st = d.stats || {};
    const card = (label, val, meta) => `<div class="kpi"><div class="k">${label}</div><div class="v">${num(val)}</div>
      <div class="meta">${meta || ''}</div></div>`;
    let h = head('Value-Added Work', `<button class="btn-solid" data-act="newVas">＋ New Work Order</button>`);
    h += `<div style="padding:16px 22px 2px"><div class="kpi-grid" style="grid-template-columns:repeat(4,minmax(0,1fr))">
      ${card('Pending', st.pending, '<span>Waiting to be claimed</span>')}
      ${card('In progress', st.working, '<span>Claimed on the floor</span>')}
      ${card('Completed', st.done, '<span>All time</span>')}
      ${card('Urgent open', st.urgent, '<span>Urgent + critical</span>')}
    </div></div>`;
    h += filterBar([
      fText('Work # / Order / SKU / Carton', 'q', 'Fuzzy search', 210),
      fSel('Service', 'service', ['- All -', ...Object.keys(VAS_SVC).map(k => k + '|' + VAS_SVC[k])]),
      fSel('Status', 'status', ['- All -', 'pending', 'working', 'done', 'cancelled']),
      fSel('Priority', 'priority', ['- All -', 'normal', 'urgent', 'critical']),
    ], 'vas');
    h += table({
      id: 'vas', rows, key: 'id',
      cols: [
        { t: 'Work #', k: 'no', render: r => `<span class="link" data-act="vasDetail" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Service', k: 'service_type', render: r => statusPill(vasLabel(r)) },
        { t: 'Target', k: 'target_ref', render: r => `${esc(VAS_TGT[r.target_type] || r.target_type || '-')} <b>${esc(r.target_ref || '-')}</b>` },
        { t: 'SKU · Qty', k: 'sku', render: r => `${esc(r.sku || '-')}<div class="sub">${num(r.qty)} pcs ${r.defect_qty ? '· <span style="color:#b91c1c">defect ' + num(r.defect_qty) + '</span>' : ''}</div>` },
        { t: 'Customer', k: 'customer', render: r => esc(r.customer || '-') },
        { t: 'Order', k: 'order_no', render: r => esc(r.order_no || '-') },
        { t: 'Priority', k: 'priority', render: r => prioPill(r.priority) },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Assignee', k: 'assignee', render: r => esc(r.assignee || '-') },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      rowClass: r => (r.status !== 'done' && r.status !== 'cancelled')
        ? (r.priority === 'critical' ? 'row-critical' : (r.priority === 'urgent' ? 'row-urgent' : '')) : '',
      actions: r => `<span class="link" style="font-size:12px;margin-right:10px" data-act="printDoc" data-url="/print/vas?id=${r.id}&auto=1">打印</span>
        ${r.status === 'pending' ? `<button class="btn-ghost" style="padding:4px 10px;font-size:11.5px;margin-right:8px" data-act="vasClaim" data-id="${r.id}">Claim</button>` : ''}
        ${r.status === 'working' ? `<button class="btn-green" style="padding:4px 10px;font-size:11.5px;margin-right:8px" data-act="vasDone" data-id="${r.id}">Done</button>` : ''}
        <button class="kebab" data-act="kebabVas" data-id="${r.id}" data-status="${r.status}">⋮</button>`,
    });
    return h;
  },

  /* ---------------- Export Task ---------------- */
  async export() {
    const d = await load('export');
    let h = head('Export Task', `<button class="btn-solid" data-act="newExport">＋ New Export</button>`);
    h += table({
      id: 'export', rows: d.data, key: 'id',
      cols: [
        { t: 'File', k: 'filename', render: r => `<a class="link" href="/api/wms/exports/${r.id}/file">${esc(r.filename)}</a>` },
        { t: 'Type', k: 'kind', render: r => esc(r.kind) },
        { t: 'Rows', k: 'rows', cls: 'num', render: r => num(r.rows) },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'By', k: 'created_by', render: r => esc(r.created_by || '-') },
      ],
      actions: r => `<a class="btn-ghost" style="padding:4px 10px;font-size:11.5px" href="/api/wms/exports/${r.id}/file">Download</a>`,
    });
    return h;
  },

  /* ---------------- Users ---------------- */
  async users() {
    const d = await load('users');
    const canAdd = S.user && S.user.role === 'admin';
    let h = head('User', canAdd ? `<button class="btn-solid" data-act="newUser">＋ New User</button>` : '');
    h += table({
      id: 'users', rows: d.data, key: 'id',
      cols: [
        { t: 'Username', k: 'username', render: r => `<b>${esc(r.username)}</b>` },
        { t: 'Name', k: 'name', render: r => esc(r.name) },
        { t: 'Role', k: 'role', render: r => statusPill(r.role === 'admin' ? 'Admin' : (r.role === 'finance' ? 'Finance' : 'Operator')) },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
    });
    return h;
  },

  /* ---------------- Settlement 月度结算（零金额） ---------------- */
  async settle() {
    const d = (await load('settle')).data;
    const t = d.totals || {};
    const money = (v, dp) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 2 });
    const card = (label, val, meta) => `<div class="kpi"><div class="k">${label}</div>
      <div class="v">${val}</div><div class="meta">${meta || ''}</div></div>`;
    let h = head('Settlement', `<button class="btn-o" data-act="exportSettle">⬇ 导出结算数据 CSV</button>`);
    h += `<div style="padding:0 22px 6px;display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap">
      <div class="f-item"><label>结算月份 / Month</label>
        <input type="month" id="settleMonth" value="${esc(d.month)}" style="width:170px"></div>
      <button class="btn-ghost" data-act="settleGo">↻ 重新计算</button>
      <div style="font-size:12px;color:#64748b;margin-left:auto;max-width:520px;line-height:1.5">
        本页<b>不含任何金额</b>：只出在库件数/体积/净重与作业量，费率由财务自己乘。</div>
    </div>`;
    h += `<div style="padding:10px 22px 0"><div class="kpi-grid">
      ${card('货主 Customer', money(t.customers), '本月有数据的客户数')}
      ${card('期末在库 Units', money(t.closing_qty), `体积 ${money(t.closing_cbm, 3)} CBM`)}
      ${card('日均在库 Avg/day', money(t.avg_qty), `快照天数 ${d.snapshot_days} / ${d.days} 天`)}
      ${card('本月入库 Inbound', money(t.in_qty), `${money(t.in_docs)} 单`)}
      ${card('本月出库 Outbound', money(t.out_qty), `${money(t.out_docs)} 单`)}
      ${card('净重 N.W.', money(toLb(t.closing_nw), 2), 'lbs（期末）')}
    </div></div>`;
    h += table({
      id: 'settle', rows: d.rows, key: 'customer',
      cols: [
        { t: 'Customer', k: 'customer', render: r => `<b>${esc(r.customer)}</b><div class="sub">${num(r.skus)} SKU</div>` },
        { t: 'Closing Units', k: 'closing_qty', cls: 'num', render: r => `<b>${num(r.closing_qty)}</b>` },
        { t: 'Closing CBM', k: 'closing_cbm', cls: 'num', render: r => money(r.closing_cbm, 3) },
        { t: 'Closing N.W.(lbs)', k: 'closing_nw', cls: 'num', render: r => money(toLb(r.closing_nw), 2) },
        { t: 'Avg Units/day', k: 'avg_qty', cls: 'num', render: r => num(r.avg_qty) },
        { t: 'Snapshot days', k: 'snap_days', cls: 'num', render: r => num(r.snap_days) },
        { t: 'Inbound·Docs', k: 'in_qty', cls: 'num', render: r => `${num(r.in_qty)} · ${num(r.in_docs)}` },
        { t: 'Outbound·Docs', k: 'out_qty', cls: 'num', render: r => `${num(r.out_qty)} · ${num(r.out_docs)}` },
      ],
    });
    h += `<div style="padding:10px 22px 24px;font-size:12px;color:#64748b;line-height:1.6">
      口径说明：<b>期末在库</b>=该月最后一次快照（没有快照则用当前库存）；<b>日均在库</b>=该月每日快照的平均值，
      所以系统跑得越久这个数越准；<b>作业量</b>=按流水时间统计，入库/出库单数按单据号去重。</div>`;
    return h;
  },

  /* ---------------- Audit ---------------- */
  async audit() {
    const d = await load('audit');
    let h = head('Audit Log', '');
    h += table({
      id: 'audit', rows: d.data, key: 'id',
      cols: [
        { t: 'Time', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
        { t: 'User', k: 'username', render: r => esc(r.username) },
        { t: 'Action', k: 'action', render: r => statusPill(r.action) },
        { t: 'Entity', k: 'entity', render: r => `${esc(r.entity)} <span class="sub">#${esc(r.entity_id || '')}</span>` },
        { t: 'Detail', k: 'detail', render: r => esc(r.detail || '-') },
      ],
    });
    return h;
  },
});

/* ================= open page ================= */
async function openPage(k) {
  // 切页先收掉残留的抽屉、弹层与遮罩，否则新页面点不动
  try { if (typeof closeDrawer === 'function') closeDrawer(); } catch (e) {}
  document.querySelectorAll('.dlg-mask, [id$="Dlg"]').forEach(el => el.remove());
  setTimeout(() => applyLang(document.querySelector('#page')), 0);
  S.cur = k;
  const page = PAGES[k] || PAGES.home;
  $('#page').innerHTML = `<div class="empty">Loading…</div>`;
  try {
    const html = await page();
    $('#page').innerHTML = html;
    if (isRO()) {
      document.querySelectorAll('#page [data-act]').forEach(el => {
        if (RO_ACTS.has(el.dataset.act)) el.remove();
      });
      // 勾选框也没意义（勾了只能批量作业），去掉第一条选择列
      document.querySelectorAll('#page .chk, #page input[type=checkbox]').forEach(el => {
        const td = el.closest('td,th'); if (td) td.remove();
      });
      document.querySelectorAll('#page .selbar').forEach(el => el.remove());   // 「N 项已选」条对只读账号没意义
    }
    if (k === 'pick' && !S.pickTask) setTimeout(() => { const el = $('#pickInput'); if (el) el.focus(); }, 50);
    if (k === 'pack' && !S.packTask) setTimeout(() => { const el = $('#packInput'); if (el) el.focus(); }, 50);
  } catch (e) {
    $('#page').innerHTML = head(TITLES[k] || 'Error') + `<div class="empty">${esc(e.message)}</div>`;
  }
}

/* ================= actions ================= */
const refresh = async (k) => { S.cache[k || S.cur] = null; await openPage(k || S.cur); };
const clearCache = () => { S.cache = {}; };

async function doExport(kind) {
  try {
    const r = await api('/api/wms/exports', { method: 'POST', body: { kind: kind || 'orders' } });
    toast(`Export ready · ${r.data.filename} (${r.data.rows} rows)`);
    const a = document.createElement('a');
    a.href = '/api/wms/exports/' + r.data.id + '/file';
    a.download = r.data.filename;
    document.body.appendChild(a); a.click(); a.remove();
    S.cache.export = null;
  } catch (e) { toast(e.message, 'err'); }
}

async function itemDrawer(sku) {
  const d = await load('item');
  const r = (d.data || []).find(x => x.sku === sku);
  if (!r) return;
  openDrawer('Item · ' + sku, `
    <div class="kv"><div class="k">SKU</div><div><b>${esc(r.sku)}</b></div>
      <div class="k">Item</div><div>${esc(r.name)}</div>
      <div class="k">Colour / Size</div><div>${esc([r.color, r.size].filter(Boolean).join(' / ') || '-')}</div>
      <div class="k">Barcode</div><div>${esc(r.barcode || '-')}</div>
      <div class="k">Customer</div><div>${esc(r.customer || '-')}</div>
      <div class="k">Lots</div><div>${esc(r.locations || '-')}</div>
      <div class="k">Container No.</div><div>${esc(r.containers || '-')}</div>
      <div class="k">On hand</div><div>${num(r.on_hand)}</div>
      <div class="k">Cartons</div><div>${Math.ceil((r.on_hand || 0) / 24)} <span class="sub">(24 pcs/ctn)</span></div>
      <div class="k">Allocated</div><div>${num(r.allocated)}</div>
      <div class="k">Available</div><div><b>${num(r.available)}</b></div>
      <div class="k">HS code</div><div>${r.hs_code ? `<b class="mono">${esc(r.hs_code)}</b>` : '<span style="color:#94a3b8">not set</span>'}</div>
      <div class="k">Declared name</div><div>${esc(r.declared_name || '-')}</div>
      <div class="k">Origin</div><div>${r.origin_country ? `<span class="pill blue">${esc(r.origin_country)}</span>` : '-'}</div>
      <div class="k">Net weight</div><div>${r.net_weight ? num(toLb(r.net_weight)) + ' lbs/pc' : '-'}</div>
      <div class="k">CBM</div><div>${r.cbm ? num(r.cbm) + ' cbm/pc' : '-'}</div>
      ${r.safety_stock < r.on_hand ? '' : ''}</div>
    <div style="border-top:1px solid var(--line);margin:14px 0 10px"></div>
    <div style="font-weight:600;margin-bottom:8px">Customs attributes</div>
    <div class="field"><span>HS code</span><input id="itHs" value="${esc(r.hs_code || '')}" placeholder="6109.10"></div>
    <div class="field"><span>Declared name (EN)</span><input id="itDecl" value="${esc(r.declared_name || '')}" placeholder="Cotton knitted T-shirt"></div>
    <div class="field"><span>Country of origin</span><input id="itOrigin" value="${esc(r.origin_country || '')}" placeholder="CN / VN / BD"></div>
    <div class="field"><span>Net weight (lbs/pc)</span><input id="itNet" type="number" step="0.01" value="${toLb(r.net_weight || 0)}"></div>
    <div class="field"><span>CBM (per pc)</span><input id="itCbm" type="number" step="0.0001" value="${r.cbm || 0}"></div>`,
    `<a class="btn-ghost" href="/qr/${encodeURIComponent(r.sku)}.png" target="_blank">QR label</a>
     <button class="btn-green" data-act="saveItemTrade" data-sku="${esc(r.sku)}">Save</button>
     <button class="btn-ghost" data-act="closeDrawer">Close</button>`);
}

async function orderDrawer(no) {
  const d = await load('order');
  const o = (d.rows || []).find(x => x.no === no);
  if (!o) return;
  const det = await api('/api/wms/orders/' + o.id);
  const items = det.items || [];
  S.drawerOrder = o;
  openDrawer('Order · ' + esc(o.no), `
    <div class="kv"><div class="k">Order #</div><div><b>${esc(o.no)}</b></div>
      <div class="k">Customer</div><div>${esc(o.customer || '-')}</div>
      <div class="k">Carrier</div><div>${esc(o.carrier || '-')}</div>
      <div class="k">Status</div><div>${statusPill(o.status)}</div>
      <div class="k">Batch</div><div>${esc(o.batch_no || '-')}</div>
      <div class="k">Destination</div><div>${esc([o.dest_country, o.incoterm].filter(Boolean).join(' · ') || '-')}</div>
      <div class="k">Customs</div><div>${customsPill(o.customs_status)}</div>
      <div class="k">Created</div><div>${esc(fmtDate(o.created_at))}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Lines</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th>Item</th><th class="num">Qty</th><th class="num">Allocated</th><th class="num">Picked</th></tr></thead>
      <tbody>${items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.qty)}</td><td class="num">${num(i.allocated_qty)}</td><td class="num">${num(i.picked_qty)}</td></tr>`).join('')}</tbody></table>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${o.status === 'created' ? `<button class="btn-green" data-act="allocateOrder" data-id="${o.id}">Allocate</button>` : ''}
     ${['created', 'allocated'].includes(o.status) ? `<button class="btn-green" data-act="batchOrder" data-id="${o.id}">Create Batch</button>` : ''}`);
}

async function asnDrawer(id) {
  const r = await api('/api/asns/' + id);
  const a = r.data.asn, items = r.data.items || [];
  S.asnItemsCache = items.filter(i => i.expected_qty > i.received_qty).map(i => ({ item_id: i.id, sku: i.sku, qty: i.expected_qty - i.received_qty }));
  openDrawer('ASN · ' + esc(a.no), `
    <div class="kv"><div class="k">ASN Number</div><div><b>${esc(a.no)}</b></div>
      <div class="k">Customer</div><div>${esc(a.customer || '-')}</div>
      <div class="k">Supplier</div><div>${esc(a.supplier || '-')}</div>
      <div class="k">ETA</div><div>${esc(a.eta || '-')}</div>
      <div class="k">Status</div><div>${statusPill(a.status)}</div></div>
    <div style="font-weight:600;margin:12px 0 8px">Cross-border</div>
    <div class="kv"><div class="k">Container no.</div><div>${esc(a.container_no || '-')}</div>
      <div class="k">B/L no.</div><div>${esc(a.bl_no || '-')}</div>
      <div class="k">Trade mode</div><div>${statusPill(tradeLabel(a.trade_mode))}</div>
      <div class="k">Origin / POL</div><div>${esc([a.origin_country, a.port_of_loading].filter(Boolean).join(' · ') || '-')}</div>
      <div class="k">Inspection</div><div>${esc(a.inspection || 'Pending QC')}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Lines</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th>Item</th><th class="num">Expected</th><th class="num">Received</th><th class="num">On hand</th></tr></thead>
      <tbody>${items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.expected_qty)}</td><td class="num">${num(i.received_qty)}</td><td class="num">${num(i.on_hand)}</td></tr>`).join('')}</tbody></table>
    <div class="field" style="margin-top:16px"><span>Put-away location</span><input id="asnLoc" value="A-01"></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${a.status !== 'closed' ? `<button class="btn-ghost" data-act="receiveAll" data-id="${id}">Receive All</button>` : ''}
     <button class="btn-green" data-act="qcForAsn" data-id="${id}">QC Check</button>`);
}

function vasDoneDrawer(id) {
  openDrawer('完工作业单', `
    <div class="field"><span>作业结果 / 备注</span><textarea id="vdNote" rows="3" placeholder="例如：换好吊牌 20 件，其中 1 件袖口有污渍"></textarea></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 14px">
      <div class="field"><span>其中不良数量（可空）</span><input id="vdQty" type="number" min="0" value="0"></div>
      <div class="field"><span>不良类型</span><select id="vdType">
        <option value="other">其他</option><option value="hole">破洞</option><option value="stain">污渍</option>
        <option value="short_size">断码/短码</option><option value="color_diff">色差</option>
        <option value="loose_thread">线头/脱线</option><option value="damaged">外箱破损</option></select></div>
    </div>
    <div class="field"><span>作业后货放在哪个库位</span><input id="vdLoc" placeholder="Q-01"></div>
    <div class="field"><span>不良品从哪个库位扣 / 放进哪个不良位</span>
      <div style="display:flex;gap:8px">
        <input id="vdFrom" placeholder="从 A-01 扣" style="flex:1">
        <input id="vdTo" placeholder="放 DEF-01" value="DEF-01" style="flex:1"></div></div>
    <div class="note-warn">填了不良数量并从库位扣货，系统会同步扣掉良品库存、把货记在不良位台账上，来源挂这张工单号——不会出现「换了包装、出了库，但不良品没记录」。</div>`,
  `<button class="btn-ghost" data-act="closeDrawer">取消</button>
   <button class="btn-green" data-act="submitVasDone" data-id="${id}">标记完工</button>`);
}

async function vasDrawer(id) {
  const r = await api('/api/wms/vas/' + id);
  const v = r.data;
  openDrawer('Work Order · ' + esc(v.no), `
    <div class="kv"><div class="k">Work #</div><div><b>${esc(v.no)}</b> ${statusPill(v.status)}</div>
      <div class="k">Service</div><div>${statusPill(v.service_type)} ${esc(vasLabel(v))}</div>
      <div class="k">Priority</div><div>${prioPill(v.priority)}</div>
      <div class="k">Customer</div><div>${esc(v.customer || '-')}</div>
      <div class="k">Order</div><div>${esc(v.order_no || '-')}</div>
      <div class="k">Target</div><div>${esc(VAS_TGT[v.target_type] || '-')} · ${esc(v.target_ref || '-')}</div>
      <div class="k">SKU / Qty</div><div>${esc(v.sku || '-')} · ${num(v.qty)} pcs</div>
      <div class="k">Assignee</div><div>${esc(v.assignee || '-')}</div>
      <div class="k">Created</div><div>${esc(fmtDate(v.created_at))}</div>
      <div class="k">Started</div><div>${esc(fmtDate(v.started_at) || '-')}</div>
      <div class="k">Completed</div><div>${esc(fmtDate(v.done_at) || '-')}</div></div>
    <div style="font-weight:600;margin:14px 0 6px">Instruction</div>
    <div style="font-size:12.5px;color:#334155;background:#f8fafc;border:1px solid #e5e9f0;border-radius:8px;padding:10px;min-height:44px">${esc(v.note || '-')}</div>
    <div style="font-weight:600;margin:14px 0 6px">Result</div>
    <div style="font-size:12.5px;color:#334155;background:#f8fafc;border:1px solid #e5e9f0;border-radius:8px;padding:10px;min-height:44px">${esc(v.result_note || '-')}</div>
    ${v.defect_qty ? `<div style="margin-top:10px;font-size:12.5px;color:#b91c1c">Defect recorded: ${num(v.defect_qty)} pcs (${esc(v.defect_type || 'n/a')}) → Defect Stock</div>` : ''}`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     <button class="btn-ghost" data-act="printDoc" data-url="/print/vas?id=${v.id}&auto=1">打印</button>
     ${v.status === 'pending' ? `<button class="btn-green" data-act="vasClaim" data-id="${v.id}">Claim</button>` : ''}
     ${v.status === 'working' ? `<button class="btn-green" data-act="vasDone" data-id="${v.id}">Done</button>` : ''}`);
}
function newVasDrawer() {
  openDrawer('New Value-Added Work Order', `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 14px">
      <div class="field"><span>Service type *</span><select id="vasSvc">
        <option value="retag">换吊牌 · Re-tag</option>
        <option value="repack">换包装 · Re-pack</option>
        <option value="relabel">重贴箱唛 · Relabel carton</option>
        <option value="inspect">开箱查验 · Open-box check</option>
        <option value="defect">不良品处理 · Defect handling</option>
        <option value="remove_hangtag">拆吊牌 · Remove hangtag</option>
        <option value="change_hanger">换衣架 · Change hanger</option>
        <option value="remove_hanger">拆衣架 · Remove hanger</option>
        <option value="other">其他（自填）· Other</option></select>
        <input id="vasSvcOther" placeholder="填服务名称，例如：装防盗扣、贴洗水标" style="margin-top:6px;display:none"></div>
      <div class="field"><span>Priority</span><select id="vasPrio">
        <option value="normal">Normal</option><option value="urgent">Urgent</option><option value="critical">Critical</option></select></div>
      <div class="field"><span>Outbound order</span><select id="vasOrder"><option value="">（不关联出库单）</option></select></div>
      <div class="field"><span>Target type</span><select id="vasTarget">
        <option value="carton">Carton 箱</option><option value="tray">Pallet 托盘</option>
        <option value="sku">SKU</option><option value="order">Order</option></select></div>
      <div class="field"><span>Target ref</span><input id="vasRef" placeholder="C01 / PLT-01"></div>
      <div class="field"><span>SKU (optional)</span><input id="vasSku" placeholder="SPU-1001-01"></div>
      <div class="field"><span>Qty</span><input id="vasQty" type="number" min="0" value="0"></div>
    </div>
    <div class="field"><span>Instruction</span><textarea id="vasNote" rows="3" placeholder="e.g. Replace with co-brand hangtag, keep original polybag"></textarea></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitVas">Create work order</button>`);
  // 直接挂到真实出库单上；作业完成不扣库存
  (async () => {
    const selO = document.getElementById('vasOrder');
    if (!selO) return;
    try {
      const r = await api('/api/wms/orders');
      const EN0 = (localStorage.getItem('wms_lang') || 'zh') === 'en';
      selO.innerHTML = `<option value="">${EN0 ? '- not linked -' : '（不关联出库单）'}</option>` +
        (r.data || []).filter(o => o.status !== 'cancelled').slice(0, 200)
          .map(o => `<option value="${esc(o.no)}">${esc(o.no)} · ${esc(o.customer || '')} · ${esc(o.status || '')}</option>`).join('');
    } catch (e) { }
  })();
  // 「其他」才需要自己写服务名称；英文界面下把下拉里的中文去掉
  const sel = document.getElementById('vasSvc');
  const other = document.getElementById('vasSvcOther');
  const EN = (localStorage.getItem('wms_lang') || 'zh') === 'en';
  const LABEL = {
    retag: ['换吊牌', 'Re-tag'], repack: ['换包装', 'Re-pack'],
    relabel: ['重贴箱唛', 'Relabel carton'], inspect: ['开箱查验', 'Open-box check'],
    defect: ['不良品处理', 'Defect handling'], remove_hangtag: ['拆吊牌', 'Remove hangtag'],
    change_hanger: ['换衣架', 'Change hanger'], remove_hanger: ['拆衣架', 'Remove hanger'],
    other: ['其他（自填）', 'Other (type the name)'],
  };
  Array.from(sel.options).forEach(o => {
    const l = LABEL[o.value] || [o.textContent, o.textContent];
    o.textContent = EN ? l[1] : l[0];
  });
  if (other) {
    other.placeholder = EN ? 'Service name, e.g. attach security tag, add care label' : '填服务名称，例如：装防盗扣、贴洗水标';
    sel.addEventListener('change', () => {
      other.style.display = sel.value === 'other' ? '' : 'none';
      if (sel.value === 'other') other.focus();
    });
  }
}

async function batchDrawer(id) {
  const r = await api('/api/wms/batches/' + id);
  const b = r.data, items = r.items || [];
  openDrawer('Batch · ' + esc(b.no), `
    <div class="kv"><div class="k">Batch #</div><div><b>${esc(b.no)}</b></div>
      <div class="k">Type</div><div>${esc(b.type || '-')}</div>
      <div class="k">Priority</div><div>${statusPill(b.priority || 'Normal')}</div>
      <div class="k">Carrier</div><div>${esc(b.carrier || '-')}</div>
      <div class="k">Status</div><div>${statusPill(b.status)}</div>
      <div class="k">Created</div><div>${esc(fmtDate(b.created_at))}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Pick list</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th>Item</th><th class="num">Qty</th><th>Orders</th></tr></thead>
      <tbody>${items.map(i => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.qty)}</td><td class="sub">${esc(i.orders || '')}</td></tr>`).join('')}</tbody></table>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${b.status === 'pending' ? `<button class="btn-green" data-act="pickBatch" data-id="${id}">Pick Done</button>` : ''}
     ${b.status === 'picked' ? `<button class="btn-green" data-act="packBatch" data-id="${id}">Pack Done</button>` : ''}`);
}

async function loadDrawer(id) {
  const d = await load('freight');
  const l = (d.data || []).find(x => x.id === id);
  if (!l) return;
  let orders = [];
  try { const all = await api('/api/wms/orders'); orders = (all.data || []).filter(o => o.load_id === id); } catch (e) { }
  openDrawer('Freight Load · ' + esc(l.no), `
    <div class="kv"><div class="k">Load #</div><div><b>${esc(l.no)}</b></div>
      <div class="k">Customer</div><div>${esc(l.customer || '-')}</div>
      <div class="k">Carrier</div><div>${esc(l.carrier || '-')}</div>
      <div class="k">BOL #</div><div>${esc(l.bol_no || '-')}</div>
      <div class="k">Container / Seal</div><div>${esc([l.container_no, l.seal_no].filter(Boolean).join(' / ') || '-')}</div>
      <div class="k">Vessel / Flight</div><div>${esc(l.vessel || '-')}</div>
      <div class="k">Scheduled pickup</div><div>${esc(l.scheduled_pickup || '-')}</div>
      <div class="k">Status</div><div>${statusPill(l.status)}</div></div>
    <div style="font-weight:600;margin-bottom:8px">Orders on this load</div>
    <table class="wt" style="font-size:12px"><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th class="num">Units</th></tr></thead>
      <tbody>${orders.length ? orders.map(o => `<tr><td>${esc(o.no)}</td><td>${esc(o.customer)}</td><td>${statusPill(o.status)}</td><td class="num">${num(o.qty)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">No orders</td></tr>'}</tbody></table>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${l.status === 'pending' ? `<button class="btn-green" data-act="departLoad" data-id="${id}">Depart / Ship</button>` : ''}`);
}

function retDrawer(id) {
  const d = S.cache.ret; const r = (d.rows || []).find(x => x.id === id);
  if (!r) return;
  openDrawer('Return · ' + esc(r.no), `
    <div class="kv"><div class="k">Return #</div><div><b>${esc(r.no)}</b></div>
      <div class="k">Tracking #</div><div>${esc(r.tracking_no || '-')}</div>
      <div class="k">Customer</div><div>${esc(r.customer || '-')}</div>
      <div class="k">SKU</div><div>${esc(r.sku)}</div>
      <div class="k">Qty</div><div>${num(r.qty)}</div>
      <div class="k">Decision</div><div>${statusPill(r.decision === 'restock' ? 'Restock' : 'Scrap')}</div>
      <div class="k">LPN</div><div>${esc(r.lpn || '-')}</div>
      <div class="k">Lot</div><div>${esc(r.location || '-')}</div>
      <div class="k">Received / Reviewed</div><div>${esc(fmtDate(r.received_at))} / ${esc(fmtDate(r.reviewed_at) || '-')}</div>
      <div class="k">Note</div><div>${esc(r.note || '-')}</div></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Close</button>
     ${r.status !== 'reviewed' ? `<button class="btn-green" data-act="reviewReturn" data-id="${id}">Mark Reviewed</button>` : ''}`);
}

/* ---------- create forms ---------- */
async function newOrderDrawer() {
  const c = await load('order');
  openDrawer('Create Order', `
    <div class="field"><span>Customer</span><select id="o_cust">${c.cust.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div class="field"><span>Carrier</span><select id="o_carrier"><option>Fedex</option><option>UPS</option><option>Amazon</option><option>Freight</option><option>Default</option></select></div>
    <div class="field"><span>Customer PO#</span><input id="o_ref" placeholder="OMS order #"></div>
    <div class="field"><span>Destination / Incoterm</span>
      <div style="display:flex;gap:8px"><input id="o_dest" placeholder="US / EU / JP" style="flex:1">
      <select id="o_inco" style="width:130px"><option>FOB</option><option>CIF</option><option>CFR</option><option>EXW</option><option>DDP</option><option>DAP</option></select></div></div>
    <div style="font-weight:600;margin:16px 0 8px">Lines</div>
    <div class="lines" id="oLines">${orderLine()}</div>
    <button class="btn-dash" style="margin-top:10px" data-act="addOrderLine">＋ Add line</button>
    <div class="field" style="margin-top:14px"><span>Remark</span><input id="o_remark"></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitOrder">Create Order</button>`);
}
const orderLine = () => `<div class="line"><input placeholder="SKU e.g. SPU-1006-01" class="l-sku"><input type="number" min="0" value="1" class="l-qty"><button data-act="delLine">✕</button></div>`;

async function newAsnDrawer() {
  const c = await load('asn');
  openDrawer('Create ASN', `
    <div class="field"><span>Customer</span><select id="a_cust">${c.cust.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div class="field"><span>Supplier</span><input id="a_supplier" placeholder="Supplier name"></div>
    <div class="field"><span>ETA date</span><input id="a_eta" type="date"></div>
    <div style="font-weight:600;margin:16px 0 8px">Cross-border</div>
    <div class="field"><span>Container no.</span><input id="a_ctr" placeholder="MSKU 4712 883"></div>
    <div class="field"><span>B/L no.</span><input id="a_bl" placeholder="BL-SHA-2026-0118"></div>
    <div class="field"><span>Trade mode</span><select id="a_mode"><option value="general">General trade</option><option value="bonded">Bonded warehouse</option><option value="reexport">Re-export</option><option value="transit">Transit</option></select></div>
    <div class="field"><span>Origin / Port of loading</span><input id="a_origin" placeholder="CN / Shanghai (CNSHA)"></div>
    <div style="font-weight:600;margin:16px 0 8px">Lines</div>
    <div class="lines" id="aLines">${orderLine()}</div>
    <button class="btn-dash" style="margin-top:10px" data-act="addAsnLine">＋ Add line</button>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitAsn">Create ASN</button>`);
}

async function newLoadDrawer() {
  const all = await api('/api/wms/orders');
  const packed = (all.data || []).filter(o => o.status === 'packed');
  openDrawer('Create Freight Load', `
    <div class="field"><span>Carrier</span><select id="l_carrier"><option>Fedex</option><option>UPS</option><option>Amazon</option><option>Freight</option><option>Default</option></select></div>
    <div class="field"><span>BOL #</span><input id="l_bol" placeholder="BOL number"></div>
    <div class="field"><span>Container / Seal</span>
      <div style="display:flex;gap:8px"><input id="l_ctr" placeholder="MSKU 4712 883" style="flex:1">
      <input id="l_seal" placeholder="Seal no." style="width:140px"></div></div>
    <div class="field"><span>Vessel / Flight</span><input id="l_vessel" placeholder="MSC ARIES / V.214E"></div>
    <div class="field"><span>Scheduled pickup</span><input id="l_pickup" type="date"></div>
    <div style="font-weight:600;margin:16px 0 8px">Packed orders (${packed.length})</div>
    ${packed.length ? packed.map(o => `<label style="display:flex;gap:9px;align-items:center;padding:7px 0;font-size:12.5px;border-bottom:1px solid #f1f5f9">
        <input type="checkbox" class="check l-order" value="${o.id}" checked>
        <span style="flex:1">${esc(o.no)} · ${esc(o.customer || '-')}</span><span style="color:#64748b">${num(o.qty)} pcs</span></label>`).join('')
      : '<div class="empty">No packed orders. Pack a batch first.</div>'}`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitLoad">Create Load</button>`);
}

async function newReturnDrawer() {
  const c = await load('ret');
  openDrawer('New Return', `
    <div class="field"><span>SKU</span><input id="r_sku" placeholder="Scan or type SKU"></div>
    <div class="field"><span>Qty</span><input id="r_qty" type="number" min="1" value="1"></div>
    <div class="field"><span>Customer</span><select id="r_cust">${c.cust.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div class="field"><span>Tracking #</span><input id="r_track"></div>
    <div class="field"><span>Decision</span><select id="r_decision"><option value="restock">Restock</option><option value="scrap">Scrap</option></select></div>
    <div class="field"><span>Lot (restock)</span><input id="r_loc" value="A-01"></div>
    <div class="field"><span>Note</span><input id="r_note"></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitReturn">Create Return</button>`);
}

function newExportDrawer() {
  openDrawer('New Export', `<div class="field"><span>Data set</span>
    <select id="e_kind"><option value="orders">Orders</option><option value="asn">ASN</option>
      <option value="inventory">Inventory on hand</option><option value="movements">Inventory log</option></select></div>
    <div style="font-size:12px;color:#64748b">A CSV file is generated immediately and listed under Export Task.</div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitExport">Generate</button>`);
}

function newUserDrawer() {
  openDrawer('New User', `
    <div class="field"><span>Username</span><input id="u_username"></div>
    <div class="field"><span>Full name</span><input id="u_full"></div>
    <div class="field"><span>Password (min 6)</span><input id="u_pw" type="password"></div>
    <div class="field"><span>Role</span><select id="u_role"><option value="operator">Operator（出入库）</option><option value="admin">Admin（全部）</option><option value="finance">Finance（只查看+导出）</option></select></div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitUser">Create</button>`);
}

/* ---------- delegation ---------- */
/* 不良品：类型与来源的中文说法（页面和抽屉共用） */
const UDEF_CN = { hole: '破洞', stain: '污渍', short_size: '断码/短码', color_diff: '色差',
  loose_thread: '线头/脱线', damaged: '外箱破损', other: '其他', unspecified: '未分类', VAS: '增值作业发现' };
const UDEF_SRC = { manual: '手工登记', vas: '增值工单', qc: 'QC 检验', order: '出库单', asn: '入库单' };

const ACT = {
  closeDrawer: () => closeDrawer(),
  reset: (el) => { const p = el.dataset.page; S.q[p] = {}; document.querySelectorAll('#page [data-f]').forEach(i => i.value = ''); openPage(p); },
  search: (el) => { const p = el.dataset.page; S.q[p] = readFilters(); if (S.tp[p]) S.tp[p].page = 1; openPage(p); },
  more: () => { const m = $('#page .more-row'); if (m) m.classList.toggle('hidden'); else toast('No additional filters'); },
  export: (el) => doExport(el.dataset.kind),
  pg: (el) => { const t = el.dataset.t; S.tp[t].page = Number(el.dataset.p); openPage(S.cur); },
  psize: (el) => { const t = el.dataset.t; S.tp[t].size = Number(el.value); S.tp[t].page = 1; openPage(S.cur); },
  sort: (el) => {
    const t = el.dataset.t, i = Number(el.dataset.i), st = S.tp[t] || (S.tp[t] = { page: 1, size: 10, sort: null, dir: 1 });
    if (st.sort === i) st.dir = -st.dir; else { st.sort = i; st.dir = 1; }
    openPage(S.cur);
  },
  chk: (el) => {
    const t = el.dataset.t, k = el.dataset.key, set = S.sel[t] || (S.sel[t] = new Set());
    el.checked ? set.add(k) : set.delete(k);
    openPage(S.cur);
  },
  chkall: (el) => {
    const t = el.dataset.t; const rows = S.viewCache[t] || [];
    const cfgKey = S.keyOf[t] || 'id';
    const set = S.sel[t] || (S.sel[t] = new Set());
    rows.forEach(r => el.checked ? set.add(String(r[cfgKey])) : set.delete(String(r[cfgKey])));
    openPage(S.cur);
  },
  kebab: (el) => kebab(el, [{ label: 'Export', act: 'export', data: { kind: 'inventory' } }, { label: 'View details', act: 'noop' }]),
  newVas: () => newVasDrawer(),
  vasDetail: (el) => vasDrawer(el.dataset.id),
  submitVas: async () => {
    const body = {
      service_type: $('#vasSvc').value,
      service_label: ($('#vasSvc').value === 'other' && $('#vasSvcOther') ? ($('#vasSvcOther').value || '').trim() : ''),
      priority: $('#vasPrio').value,
      target_type: $('#vasTarget').value,
      target_ref: ($('#vasRef').value || '').trim(),
      sku: ($('#vasSku').value || '').trim(),
      qty: Number($('#vasQty').value || 0),
      note: ($('#vasNote').value || '').trim(),
    };
    const ono = ($('#vasOrder').value || '').trim();
    if (ono) body.order_no = ono;
    try {
      const r = await api('/api/wms/vas', { method: 'POST', body });
      closeDrawer(); clearCache(); toast(r.message); openPage('vas');
    } catch (e) { toast(e.message, 'err'); }
  },
  vasClaim: async (el) => {
    try {
      const r = await api('/api/wms/vas/' + el.dataset.id + '/claim', { method: 'POST', body: {} });
      toast(r.message); clearCache(); openPage(S.cur);
    } catch (e) { toast(e.message, 'err'); }
  },
  vasDone: (el) => vasDoneDrawer(el.dataset.id),
  submitVasDone: async (el) => {
    const body = {
      result_note: ($('#vdNote').value || '').trim(),
      defect_qty: Number($('#vdQty').value || 0),
      defect_type: ($('#vdType').value || '').trim(),
      location: ($('#vdLoc').value || '').trim(),
      from_location: ($('#vdFrom').value || '').trim(),
      defect_location: ($('#vdTo').value || '').trim() || 'DEF-01',
    };
    try {
      const r = await api('/api/wms/vas/' + el.dataset.id + '/done', { method: 'POST', body });
      closeDrawer(); clearCache(); toast(r.message); openPage(S.cur);
    } catch (e) { toast(e.message, 'err'); }
  },
  vasCancel: async (el) => {
    try {
      const r = await api('/api/wms/vas/' + el.dataset.id + '/cancel', { method: 'POST', body: {} });
      toast(r.message); clearCache(); openPage(S.cur);
    } catch (e) { toast(e.message, 'err'); }
  },
  kebabVas: (el) => kebab(el, [
    { label: 'View work order', act: 'vasDetail', data: { id: el.dataset.id } },
    { label: 'Print ticket', act: 'printDoc', data: { url: '/print/vas?id=' + el.dataset.id + '&auto=1' } },
    ...(['pending', 'working'].includes(el.dataset.status) ? [{ label: 'Cancel', act: 'vasCancel', data: { id: el.dataset.id } }] : []),
  ]),
  setPrio: async (el) => {
    try {
      const r = await api('/api/wms/orders/' + el.dataset.id + '/priority', { method: 'POST', body: { priority: el.dataset.p } });
      toast(r.message); clearCache(); openPage(S.cur);
    } catch (e) { toast(e.message, 'err'); }
  },
  kebabOrder: (el) => kebab(el, [
    { label: 'View order', act: 'orderDetail', data: { no: el.dataset.no } },
    ...(el.dataset.status === 'created' ? [{ label: 'Allocate', act: 'allocateOrder', data: { id: el.dataset.id } }] : []),
    ...(['created', 'allocated'].includes(el.dataset.status) ? [{ label: 'Create batch', act: 'batchOrder', data: { id: el.dataset.id } }] : []),
    { label: 'Mark urgent', act: 'setPrio', data: { id: el.dataset.id, p: 'urgent' } },
    { label: 'Mark critical', act: 'setPrio', data: { id: el.dataset.id, p: 'critical' } },
    { label: 'Clear priority', act: 'setPrio', data: { id: el.dataset.id, p: 'normal' } },
  ]),
  kebabBatch: (el) => kebab(el, [
    { label: 'View batch', act: 'batchDetail', data: { id: el.dataset.id } },
    ...(el.dataset.status === 'pending' ? [{ label: 'Pick done', act: 'pickBatch', data: { id: el.dataset.id } }] : []),
    ...(el.dataset.status === 'picked' ? [{ label: 'Pack done', act: 'packBatch', data: { id: el.dataset.id } }] : []),
  ]),
  kebabLoad: (el) => kebab(el, [
    { label: 'View load', act: 'loadDetail', data: { id: el.dataset.id } },
    ...(el.dataset.status === 'pending' ? [{ label: 'Depart / Ship', act: 'departLoad', data: { id: el.dataset.id } }] : []),
  ]),
  kebabRet: (el) => kebab(el, [
    { label: 'View return', act: 'retDetail', data: { id: el.dataset.id } },
    ...(el.dataset.status !== 'reviewed' ? [{ label: 'Mark reviewed', act: 'reviewReturn', data: { id: el.dataset.id } }] : []),
  ]),
  noop: () => { },
  itemDetail: (el) => itemDrawer(el.dataset.sku),
  orderDetail: (el) => orderDrawer(el.dataset.no),
  asnDetail: (el) => asnDrawer(el.dataset.id),
  batchDetail: (el) => batchDrawer(el.dataset.id),
  loadDetail: (el) => loadDrawer(Number(el.dataset.id)),
  retDetail: (el) => retDrawer(Number(el.dataset.id)),
  newAsn: () => newAsnDrawer(),
  newOrder: () => newOrderDrawer(),
  newReturn: () => newReturnDrawer(),
  newLoad: () => newLoadDrawer(),
  newExport: () => newExportDrawer(),
  newUser: () => newUserDrawer(),

  addOrderLine: () => $('#oLines').insertAdjacentHTML('beforeend', orderLine()),
  addAsnLine: () => $('#aLines').insertAdjacentHTML('beforeend', orderLine()),
  delLine: (el) => { const p = el.closest('.line'); if (p.parentElement.children.length > 1) p.remove(); },

  submitOrder: async () => {
    const items = Array.from(document.querySelectorAll('#oLines .line')).map(l => ({
      sku: l.querySelector('.l-sku').value.trim(), qty: Number(l.querySelector('.l-qty').value || 0)
    })).filter(x => x.sku && x.qty > 0);
    try {
      const r = await api('/api/wms/orders', { method: 'POST', body: { customer_id: Number($('#o_cust').value), carrier: $('#o_carrier').value, customer_ref: $('#o_ref').value, remark: $('#o_remark').value, dest_country: $('#o_dest').value, incoterm: $('#o_inco').value, items } });
      closeDrawer(); clearCache(); toast('Order ' + r.data.no + ' created'); S.cur = 'order'; go('order');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitAsn: async () => {
    const items = Array.from(document.querySelectorAll('#aLines .line')).map(l => ({
      sku: l.querySelector('.l-sku').value.trim(), qty: Number(l.querySelector('.l-qty').value || 0)
    })).filter(x => x.sku && x.qty > 0);
    try {
      const v = $('#a_origin').value.trim().split('/');
      const r = await api('/api/asns', { method: 'POST', body: { customer_id: Number($('#a_cust').value), supplier: $('#a_supplier').value, eta: $('#a_eta').value, container_no: $('#a_ctr').value, bl_no: $('#a_bl').value, trade_mode: $('#a_mode').value, origin_country: (v[0] || '').trim(), port_of_loading: (v[1] || '').trim(), items } });
      closeDrawer(); clearCache(); toast('ASN ' + r.data.no + ' created'); go('asn');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitLoad: async () => {
    const ids = Array.from(document.querySelectorAll('.l-order:checked')).map(x => Number(x.value));
    try {
      const r = await api('/api/wms/loads', { method: 'POST', body: { carrier: $('#l_carrier').value, bol_no: $('#l_bol').value, container_no: $('#l_ctr').value, seal_no: $('#l_seal').value, vessel: $('#l_vessel').value, scheduled_pickup: $('#l_pickup').value, order_ids: ids } });
      closeDrawer(); clearCache(); toast('Load ' + r.data.no + ' created'); go('freight');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitReturn: async () => {
    try {
      const r = await api('/api/wms/returns', { method: 'POST', body: { sku: $('#r_sku').value, qty: Number($('#r_qty').value), customer_id: Number($('#r_cust').value), tracking_no: $('#r_track').value, decision: $('#r_decision').value, location: $('#r_loc').value, note: $('#r_note').value } });
      closeDrawer(); clearCache(); toast('Return ' + r.data.no + ' created'); go('ret');
    } catch (e) { toast(e.message, 'err'); }
  },
  submitExport: async () => { const kind = $('#e_kind').value; closeDrawer(); await doExport(kind); go('export'); },
  submitUser: async () => {
    try {
      await api('/api/users', { method: 'POST', body: { username: $('#u_username').value, name: $('#u_full').value, password: $('#u_pw').value, role: $('#u_role').value } });
      closeDrawer(); refresh('users'); toast('User created');
    } catch (e) { toast(e.message, 'err'); }
  },

  allocateOrder: async (el) => {
    try { const r = await api('/api/wms/orders/' + el.dataset.id + '/allocate', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Allocated' + (r.data.short ? ' · short ' + r.data.short + ' pcs' : '')); openPage(S.cur); }
    catch (e) { toast(e.message, 'err'); }
  },
  batchOrder: async (el) => {
    try {
      const r = await api('/api/wms/batches', { method: 'POST', body: { order_ids: [Number(el.dataset.id)], type: 'Single', priority: 'Normal' } });
      closeDrawer(); clearCache(); toast('Batch ' + r.data.no + ' created'); go('batch');
    } catch (e) { toast(e.message, 'err'); }
  },
  settleGo: () => {
    const el = document.getElementById('settleMonth');
    S.settleMonth = (el && el.value) || '';
    S.cache.settle = null;
    openPage('settle');
  },
  exportSettle: async () => {
    const el = document.getElementById('settleMonth');
    const month = (el && el.value) || S.settleMonth || '';
    try {
      const r = await api('/api/wms/exports', { method: 'POST', body: { kind: 'settlement', month } });
      toast(`结算数据已生成 · ${r.data.filename}（${r.data.rows} 行）`);
      const a = document.createElement('a');
      a.href = '/api/wms/exports/' + r.data.id + '/file';
      a.download = r.data.filename;
      document.body.appendChild(a); a.click(); a.remove();
      S.cache.export = null;
    } catch (e) { toast(e.message, 'err'); }
  },
  printDoc: (el) => {
    const u = el.dataset.url;
    if (!u) return;
    window.open(u, '_blank');
  },
  printLabels: () => {
    const skus = Array.from(S.sel.item || []);
    if (!skus.length) return toast('先勾选商品', 'warn');
    window.open('/print/label?skus=' + encodeURIComponent(skus.join(',')) + '&auto=1', '_blank');
  },
  printLocations: () => {
    const codes = Array.from(S.sel.location || []);
    if (!codes.length) return toast('先勾选库位', 'warn');
    window.open('/print/location?codes=' + encodeURIComponent(codes.join(',')) + '&auto=1', '_blank');
  },
  printAsn: () => {
    const ids = Array.from(S.sel.asn || []);
    if (!ids.length) return toast('先勾选 ASN', 'warn');
    window.open('/print/asnlabel?ids=' + encodeURIComponent(ids.join(',')) + '&auto=1', '_blank');
  },
  printPicks: () => {
    const ids = Array.from(S.sel.batch || []);
    if (!ids.length) return toast('先勾选波次', 'warn');
    ids.slice(0, 5).forEach((id, i) => setTimeout(() => window.open('/print/picklist?batch=' + id + '&auto=1', '_blank'), i * 400));
    if (ids.length > 5) toast('一次最多打印 5 个波次', 'warn');
  },
  mkBatch: async () => {
    const ids = Array.from(S.sel.order || []).map(Number).filter(Boolean);
    if (!ids.length) return toast('Select orders first', 'warn');
    try {
      const r = await api('/api/wms/batches', { method: 'POST', body: { order_ids: ids, type: 'Single', priority: 'Normal' } });
      S.sel.order.clear(); clearCache(); toast('Batch ' + r.data.no + ' created'); go('batch');
    } catch (e) { toast(e.message, 'err'); }
  },
  runBatch: async () => {
    let ids = Array.from(S.sel.pool || []).map(Number).filter(Boolean);
    if (!ids.length) return toast('Select orders in the pool first', 'warn');
    const priority = document.querySelector('[data-b="priority"]').value;
    const limEl = document.querySelector('[data-b="limit"]');
    const cbmEl = document.querySelector('[data-b="cbm"]');
    const maxOrders = Math.max(1, parseInt(limEl && limEl.value || '50', 10) || 50);
    const maxCbm = Math.max(0.01, parseFloat(cbmEl && cbmEl.value || '20') || 20);
    // 上限真的生效：按 CBM / 单数截断，超出的订单留到下一次组波
    const rows = (PAGES._poolRows || []).filter(r => ids.includes(Number(r.id)));
    const picked = [];
    let cbm = 0;
    for (const r of rows) {
      const c = Number(r.cbm || 0);
      if (picked.length >= maxOrders) break;
      if (picked.length && cbm + c > maxCbm) break;
      picked.push(Number(r.id));
      cbm += c;
    }
    if (!picked.length) picked.push(...ids.slice(0, maxOrders));
    const dropped = ids.length - picked.length;
    try {
      const r = await api('/api/wms/batches', { method: 'POST', body: { order_ids: picked, type: picked.length > 5 ? 'Bulk' : 'Single', priority } });
      S.sel.pool.clear(); clearCache();
      toast('Batching complete · ' + r.data.no + (dropped > 0 ? '（' + dropped + ' 单超出上限，留到下一波）' : ''));
      go('batch');
    } catch (e) { toast(e.message, 'err'); }
  },
  pickBatch: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pick', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Picking confirmed'); openPage(S.cur); } catch (e) { toast(e.message, 'err'); } },
  packBatch: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pack', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Packing confirmed'); openPage(S.cur); } catch (e) { toast(e.message, 'err'); } },
  departLoad: async (el) => {
    try { const r = await api('/api/wms/loads/' + el.dataset.id + '/depart', { method: 'POST', body: {} }); closeDrawer(); clearCache(); toast('Load shipped · ' + r.data.units + ' pcs'); openPage(S.cur); }
    catch (e) { toast(e.message, 'err'); }
  },
  reviewReturn: async (el) => { try { await api('/api/wms/returns/' + el.dataset.id + '/review', { method: 'POST', body: {} }); closeDrawer(); refresh('ret'); toast('Return reviewed'); } catch (e) { toast(e.message, 'err'); } },
  receiveAll: async (el) => {
    const loc = (($('#asnLoc') || {}).value || 'A-01').trim();
    const items = (S.asnItemsCache || []);
    try {
      await api('/api/asns/' + el.dataset.id + '/receive', { method: 'POST', body: { location: loc, items } });
      closeDrawer(); clearCache(); toast('ASN received into ' + loc); openPage(S.cur);
    } catch (e) { toast(e.message, 'err'); }
  },

  poolSel: (el) => { S.q.pool = { carrier: el.dataset.v }; openPage('pool'); },
  poolAll: () => { S.sel.pool = new Set((S.viewCache.pool || []).map(r => String(r.id))); openPage('pool'); },
  poolNone: () => { S.sel.pool = new Set(); openPage('pool'); },
  hseg: (el) => { S.q.home = Object.assign({}, S.q.home, { mode: el.dataset.v }); openPage('home'); },
  hrefresh: () => { S.cache.home = null; openPage('home'); },
  loadPick: async () => {
    const v = ($('#pickInput') || {}).value || '';
    try {
      const all = await api('/api/wms/batches');
      const b = (all.data || []).find(x => (x.no || '').toLowerCase() === v.trim().toLowerCase() || String(x.id) === v.trim());
      if (!b) return toast('Batch not found: ' + v, 'err');
      const d = await api('/api/wms/batches/' + b.id);
      S.pickTask = { data: d.data, items: d.items || [] };
      openPage('pick');
    } catch (e) { toast(e.message, 'err'); }
  },
  confirmPick: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pick', { method: 'POST', body: {} }); S.pickTask = null; clearCache(); toast('Picking confirmed'); go('batch'); } catch (e) { toast(e.message, 'err'); } },
  loadPack: async () => {
    const v = ($('#packInput') || {}).value || '';
    try {
      const all = await api('/api/wms/batches');
      const b = (all.data || []).find(x => (x.no || '').toLowerCase() === v.trim().toLowerCase() || String(x.id) === v.trim());
      if (!b) return toast('Batch not found: ' + v, 'err');
      const d = await api('/api/wms/batches/' + b.id);
      S.packTask = { data: d.data, items: d.items || [] };
      openPage('pack');
    } catch (e) { toast(e.message, 'err'); }
  },
  confirmPack: async (el) => { try { await api('/api/wms/batches/' + el.dataset.id + '/pack', { method: 'POST', body: {} }); S.packTask = null; clearCache(); toast('Packing confirmed'); go('batch'); } catch (e) { toast(e.message, 'err'); } },
  closeTask: () => { S.pickTask = null; S.packTask = null; openPage(S.cur); },

  /* topbar */
  userMenu: (el) => {
    const m = document.createElement('div');
    m.className = 'kmenu usermenu';
    const cur = (localStorage.getItem('wms_lang') || 'zh');
    m.innerHTML = `
      <div class="umi" data-act="umUsers"><span>👤</span>用户中心<span class="um-en no-i18n">User center</span></div>
      <div class="umi" data-act="umExport"><span>⭳</span>导出中心<span class="um-en no-i18n">Export center</span></div>
      <div class="umi has-sub" data-act="umLang"><span>🌐</span>语言<span class="um-en no-i18n">Language</span><span class="ar">›</span></div>
      <div class="usub hidden">
        <div class="umi no-i18n" data-act="setLang" data-v="zh">${cur === 'zh' ? '✓ ' : ''}中文</div>
        <div class="umi no-i18n" data-act="setLang" data-v="en">${cur === 'en' ? '✓ ' : ''}English</div>
      </div>
      <div class="umi" data-act="umOut"><span>⏻</span>退出<span class="um-en no-i18n">Sign out</span></div>`;
    document.body.appendChild(m);
    const r = el.getBoundingCustomerRect();
    m.style.top = (r.bottom + 8) + 'px';
    m.style.right = Math.max(10, window.innerWidth - r.right) + 'px';
    setTimeout(() => document.addEventListener('click', function h(ev) {
      if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', h); }
    }), 0);
  },
  umUsers: () => { document.querySelector('.usermenu')?.remove(); go('users'); },
  umExport: () => { document.querySelector('.usermenu')?.remove(); go('export'); },
  umLang: (el) => { el.parentElement.querySelector('.usub').classList.toggle('hidden'); },
  setLang: (el) => {
    const v = el.dataset.v === 'zh' ? 'zh' : 'en';
    document.querySelector('.usermenu')?.remove();
    localStorage.setItem('wms_lang', v);
    document.cookie = 'lang=' + v + ';path=/;max-age=31536000';
    location.reload();
  },
  umOut: () => { document.querySelector('.usermenu')?.remove(); logout(); },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  e.preventDefault(); e.stopPropagation();
  fn(el);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'pickInput') { e.preventDefault(); ACT.loadPick(); }
  if (e.target.id === 'packInput') { e.preventDefault(); ACT.loadPack(); }
  if (e.target.id === 'stSku') { e.preventDefault(); ACT.stPrefill(); }
  if (e.target.id === 'stQty') { e.preventDefault(); ACT.stCount({ dataset: { id: (S.takeTask && S.takeTask.data.id) || '' } }); }
  if (e.target.closest('#page .filters')) { e.preventDefault(); ACT.search({ dataset: { page: S.cur } }); }
});

/* boot */
boot();


/* ================= 摄像头扫码弹层（扁长框 · 服装吊牌一维码） =================
   取景框按吊牌条码的实际比例做成 4:1 的扁长条：条码横着铺满框，上下留白刚好，
   ZXing 按行扫描一维码，框越扁越不容易把旁边吊牌文字、价格贴纸扫进来。 */
let scanQr = null;

function scanFormats() {
  const F = window.Html5QrcodeSupportedFormats || {};
  // 服装吊牌以 CODE128 / EAN / UPC / ITF 为主，二维码只作兜底
  return [F.CODE_128, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_39, F.CODE_93,
          F.ITF, F.CODABAR, F.QR_CODE, F.DATA_MATRIX].filter(v => v !== undefined);
}

function openScanModal() {
  if (document.getElementById('scanModal')) return;
  const el = document.createElement('div');
  el.id = 'scanModal';
  el.className = 'scan-mask';
  el.innerHTML = `
    <div class="scan-panel">
      <div class="scan-top">
        <div><b>扫码看货</b><span class="scan-sub">吊牌条码横向铺满框内 · 框是扁长条</span></div>
        <button class="scan-x" data-act="stopScan">✕</button>
      </div>
      <div class="scan-stage">
        <div id="scanReader"></div>
        <div class="scan-frame"><i></i><i></i><i></i><i></i></div>
        <div class="scan-laser"></div>
        <div class="scan-status" id="scanStatus">正在打开摄像头…</div>
      </div>
      <div class="scan-btns">
        <button class="scan-b" data-act="scanTorch">🔆 手电</button>
        <button class="scan-b" data-act="scanFilePick">🖼 用照片识别</button>
        <button class="scan-b" data-act="stopScan">关闭</button>
        <input type="file" id="scanFile" accept="image/*" hidden>
      </div>
      <div class="scan-tip">相机打不开？检查浏览器是否允许摄像头；没有摄像头就直接在上方输入框输条码。</div>
    </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', e => { if (e.target === el) closeScanModal(); });
  const file = document.getElementById('scanFile');
  file.addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    await usePhoto(f);
  });
  startCamera();
}

async function startCamera() {
  const status = document.getElementById('scanStatus');
  if (!window.Html5Qrcode) {
    status.textContent = '相机组件没加载出来，请刷新页面或直接输条码';
    return;
  }
  try {
    scanQr = new Html5Qrcode('scanReader', {
      verbose: false,
      experimentalFeatures: { useBarCodeDetectorIfSupported: false }, // 一维码必须走 ZXing
      formatsToSupport: scanFormats(),
    });
    await scanQr.start({ facingMode: 'environment' }, {
      fps: 12,
      // 不传 qrbox：让 ZXing 扫整帧（一维码扫整帧命中率更高），
      // 视觉框由上面的 .scan-frame 画成 4:1 扁长条，跟吊牌条码同比例
      aspectRatio: 1.7778,
      videoConstraints: {
        facingMode: 'environment',
        width: { ideal: 1920 }, height: { ideal: 1080 },
        advanced: [{ focusMode: 'continuous' }],
      },
      disableFlip: true,
    }, onScanDecoded, () => {});
    if (status) status.textContent = '对准吊牌条码，横向铺满框';
    await tuneScanTrack();
    if (window.Scan1D) {
      const v = document.querySelector('#scanReader video');
      if (v) scanState.itf = Scan1D.attach(v, onScanDecoded);
    }
  } catch (e) {
    if (status) status.textContent = '摄像头打不开（可能没授权或被占用），可直接输条码';
  }
}

async function tuneScanTrack() {
  try {
    const v = document.querySelector('#scanReader video');
    const track = v && v.srcObject && v.srcObject.getVideoTracks()[0];
    if (!track) return;
    scanState.track = track;
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    scanState.caps = caps;
    if (caps.focusMode && caps.focusMode.includes('continuous')) {
      await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
    }
    if (caps.zoom) {
      const z = Math.min(Math.max(1.8, caps.zoom.min), caps.zoom.max);
      try { await track.applyConstraints({ advanced: [{ zoom: z }] }); scanState.zoom = z; } catch (e) {}
    }
  } catch (e) {}
}
const scanState = { track: null, caps: null, zoom: 1, itf: null };

async function scanTorch() {
  const t = scanState.track;
  if (!t) return toast('这台设备没有可用的手电', 'warn');
  try {
    scanState.torch = !scanState.torch;
    await t.applyConstraints({ advanced: [{ torch: scanState.torch }] });
  } catch (e) { toast('这台设备不支持手电', 'warn'); }
}

async function usePhoto(file) {
  const status = document.getElementById('scanStatus');
  let box = document.getElementById('scanFileBox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'scanFileBox';
    box.style.cssText = 'position:fixed;left:-9999px;top:0;width:360px;height:240px;overflow:hidden';
    document.body.appendChild(box);
  }
  try {
    if (status) status.textContent = '识别照片中…';
    const sc = new Html5Qrcode('scanFileBox', {
      verbose: false,
      experimentalFeatures: { useBarCodeDetectorIfSupported: false },
      formatsToSupport: scanFormats(),
    });
    const r = await sc.scanFileV2(file, false);
    await onScanDecoded(r.decodedText);
    try { sc.clear(); } catch (e) {}
  } catch (e) {
    // ZXing 认不出时走自研 ITF 解码（吊牌码常见情况）
    try {
      if (window.Scan1D) {
        const code = await Scan1D.decodeImage(file);
        await onScanDecoded(code);
        return;
      }
    } catch (e2) {}
    if (status) status.textContent = '这张图里没认出条码，靠近一点、让条码占满画面重拍';
  }
}

async function onScanDecoded(text) {
  if (!text) return;
  const status = document.getElementById('scanStatus');
  if (status) status.textContent = '识别到 ' + text + '，正在查询…';
  beep(980);
  await closeScanModal();
  const inp = document.getElementById('scanCode');
  if (inp) inp.value = text;
  ACT.scanLookup();
}

async function closeScanModal() {
  const el = document.getElementById('scanModal');
  if (el) el.remove();
  if (scanState.itf) { try { Scan1D.stop(scanState.itf); } catch (e) {} scanState.itf = null; }
  if (scanQr) {
    try { await scanQr.stop(); } catch (e) {}
    try { scanQr.clear(); } catch (e) {}
    scanQr = null;
  }
  scanState.track = null;
}

function beep(freq) {
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const c = new C(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = freq || 900; o.connect(g); g.connect(c.destination);
    g.gain.setValueAtTime(0.06, c.currentTime);
    o.start(); o.stop(c.currentTime + 0.07);
    setTimeout(() => c.close(), 200);
  } catch (e) {}
}


/* ================= 库位新增 / 改名 / 批量新增 ================= */
function locDialog(row) {
  const edit = !!row;
  const en = (localStorage.getItem('wms_lang') || 'zh') === 'en';
  const el = document.createElement('div');
  el.id = 'locDlg';
  el.className = 'dlg-mask';
  el.innerHTML = `
    <div class="dlg">
      <div class="dlg-head"><b>${edit ? '编辑库位 Edit location' : '新增库位 New location'}</b>
        <button class="scan-x" data-act="locDlgClose" style="color:#94a3b8">✕</button></div>
      <div class="dlg-body">
        <div class="f-item"><label>库位码 Lot code</label>
          <input id="locCode" value="${edit ? esc(row.code) : ''}" placeholder="${en ? 'e.g. C-01 · Zone C-Rack3-Level2' : '例如 C-01 / C区-3架-2层 / COLD-01'}"></div>
        ${en ? `<div class="f-item" style="margin-top:10px;display:none"><label>描述（中文）</label>
          <input id="locDesc" value="${edit ? esc(row.desc || '') : ''}" placeholder="例如 C区 第1排"></div>`
        : `<div class="f-item" style="margin-top:10px"><label>描述（中文）</label>
          <input id="locDesc" value="${edit ? esc(row.desc || '') : ''}" placeholder="例如 C区 第1排"></div>`}
        <div style="display:flex;gap:10px;margin-top:10px">
          <div class="f-item" style="flex:1"><label>Aisle 通道</label>
            <input id="locAisle" value="${edit ? esc(row.aisle || '') : ''}" placeholder="A"></div>
          <div class="f-item" style="flex:1"><label>Spot 货位</label>
            <input id="locSpot" value="${edit ? esc(row.spot || '') : ''}" placeholder="01"></div>
        </div>
        <div class="f-item" style="margin-top:10px"><label>${en ? 'Description' : 'Description (EN)'}</label>
          <input id="locDescEn" value="${edit ? esc(row.descr_en || '') : ''}" placeholder="e.g. Zone C · Row 1"></div>
        ${edit ? '' : `<div style="margin-top:16px;border-top:1px dashed var(--line);padding-top:12px">
          <div style="font-size:12.5px;color:#64748b;margin-bottom:6px">${en ? 'Add a batch (one per line: code,description)' : '一次加一批（每行一个：库位码,描述）'}</div>
          <textarea id="locBatch" rows="5" style="width:100%;border:1px solid var(--line);border-radius:9px;padding:9px 11px;font:13px/1.6 ui-monospace,monospace" placeholder="${en ? 'C-01,Zone C Row 1\nC-02,Zone C Row 2\nD-01,Zone D Row 1' : 'C-01,C区 第1排\nC-02,C区 第2排\nD-01,D区 第1排'}"></textarea>
        </div>`}
      </div>
      <div class="dlg-foot">
        <button class="btn-o" data-act="locDlgClose">取消</button>
        ${edit ? `<button class="btn-brand" data-act="locSave" data-old="${esc(row.code)}">保存</button>`
                : `<button class="btn-o" data-act="locBatchSave">批量保存</button>
                   <button class="btn-brand" data-act="locSave" data-old="">保存</button>`}
      </div>
    </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', e => { if (e.target === el) el.remove(); });
  const first = document.getElementById('locCode');
  if (first) first.focus();
}

/* ================= Scan & Lookup（桌面端扫码看货） ================= */
Object.assign(PAGES, {
  async lookup() {
    const d = S.lookupData;
    let h = head('Scan & Lookup', `<button class="btn-o" data-act="openWorker">📱 Scan Workstation</button>`);
    h += `<div style="padding:16px 22px">
      <div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
        <div class="f-item" style="flex:1;min-width:280px"><label>Barcode / SKU</label>
          <input id="scanCode" placeholder="Scan the hangtag barcode or type SKU, then Enter" style="width:100%" value="${d ? esc(d.data.sku) : ''}" onkeydown="if(event.key==='Enter'){event.preventDefault();ACT.scanLookup()}"></div>
        <button class="btn-brand" data-act="startScan">📷 开始扫码</button>
        <button class="btn-o" data-act="scanLookup">Look up</button>
      </div>`;
    if (!d) {
      h += `<div class="empty" style="margin-top:18px">点击「开始扫码」调用摄像头，将吊牌条码横向置于取景框内；未接摄像头时可直接输入条码后回车查询。</div></div>`;
      return h;
    }
    const p = d.data, vs = d.variants || [], mv = d.moves || [];
    const colors = [], sizes = [], cell = {};
    vs.forEach(v => {
      const c = v.color || '—', z = v.size || '—';
      if (!colors.includes(c)) colors.push(c);
      if (!sizes.includes(z)) sizes.push(z);
      cell[c + '|' + z] = v;
    });
    const cs = colors.slice().sort((a, b) => a.localeCompare(b)), zs = sizes.slice().sort((a, b) => a.localeCompare(b));
    h += `<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:14px;margin-top:14px">
      <div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px">
        <div style="display:flex;justify-content:space-between;gap:14px">
          <div>
            <div style="font-size:18px;font-weight:700">${esc(p.spu_name || p.name)}</div>
            <div style="font-size:12.5px;color:#64748b;margin-top:4px">${esc([p.sku, p.color, p.size, p.barcode].filter(Boolean).join(' · '))}</div>
          </div>
          <div style="text-align:right"><div style="font-size:30px;font-weight:800;line-height:1">${num(p.total_qty)}</div>
            <div style="font-size:12px;color:#64748b">${esc(p.unit || 'pcs')} on hand</div></div>
        </div>
        <div class="kv" style="margin-top:14px">
          <div class="k">Owner / company</div><div>${esc(p.customer || '-')}</div>
          <div class="k">Supplier / source</div><div>${esc(p.supplier_name || '-')}</div>
          <div class="k">Brand</div><div>${esc(p.brand || '-')}</div>
          <div class="k">Origin</div><div>${esc(p.origin_country || '-')}</div>
          <div class="k">HS code</div><div>${esc(p.hs_code || '-')}</div>
          <div class="k">Declared name</div><div>${esc(p.declared_name || '-')}</div>
          <div class="k">Lot</div><div>${(p.locs || []).map(l => esc(l.location) + ' <b>' + num(l.qty) + '</b>').join(' · ') || '-'}</div>
        </div>
        <div style="margin-top:12px;border-top:1px dashed var(--line);padding-top:10px">
          <div style="font-size:12px;color:#64748b;margin-bottom:6px">厂商吊牌条码 Vendor hangtag barcodes</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${(p.ext_barcodes || []).map(b => `<span class="pill" style="background:#eef2ff;color:#4338ca;font-family:ui-monospace,monospace">${esc(b.barcode)}<span class="link" style="margin-left:6px" data-act="delBarcode" data-id="${b.id}" data-sku="${esc(p.sku)}">✕</span></span>`).join('') || '<span style="font-size:12px;color:#94a3b8">还没有绑定厂商码</span>'}
          </div>
          <div style="display:flex;gap:6px;margin-top:8px">
            <input id="newBarcode" placeholder="吊牌上扫出来的一串数字，如 01887782250101" style="flex:1;height:32px;border:1px solid var(--line);border-radius:8px;padding:0 10px;font-size:12.5px">
            <button class="btn-o" data-act="addBarcode" data-pid="${p.id}" data-sku="${esc(p.sku)}">绑定</button>
          </div>
        </div>
      </div>
      <div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px">
        <div style="font-weight:600;margin-bottom:10px">Move stock</div>
        <div class="field"><span>Quantity</span><input id="scanQty" type="number" min="1" value="1"></div>
        <div class="field"><span>Lot</span><input id="scanLoc" value="${esc(((p.locs || [])[0] || {}).location || 'A-01')}"></div>
        <div style="display:flex;gap:8px;margin-top:6px">
          <button class="btn-green" style="flex:1" data-act="scanMove" data-type="inbound" data-sku="${esc(p.sku)}">＋ Inbound</button>
          <button class="btn-o" style="flex:1;border-color:#fecaca;color:#b91c1c" data-act="scanMove" data-type="outbound" data-sku="${esc(p.sku)}">－ Outbound</button>
        </div>
      </div></div>`;
    h += `<div style="background:#fff;border:1px solid var(--line);border-radius:12px;margin-top:14px;padding:16px 18px">
      <div style="font-weight:600;margin-bottom:10px">Same style · colour × size <span style="font-weight:400;color:#64748b;font-size:12px">style total ${num(p.variant_total || 0)} pcs</span></div>
      <table class="wt"><thead><tr><th>Colour / Size</th>${zs.map(z => `<th class="num">${esc(z)}</th>`).join('')}</tr></thead><tbody>
      ${cs.map(c => `<tr><td>${esc(c)}</td>${zs.map(z => {
        const v = cell[c + '|' + z];
        if (!v) return '<td class="num" style="color:#cbd5e1">-</td>';
        const cur = v.sku === p.sku;
        return `<td class="num"><span class="link" data-act="scanSku" data-sku="${esc(v.sku)}" style="${cur ? 'font-weight:800' : (v.qty ? '' : 'color:#94a3b8')}">${num(v.qty)}</span>${cur ? ' <span class="pill blue">current</span>' : ''}</td>`;
      }).join('')}</tr>`).join('')}
      </tbody></table></div>`;
    h += `<div style="background:#fff;border:1px solid var(--line);border-radius:12px;margin-top:14px;padding:16px 18px">
      <div style="font-weight:600;margin-bottom:8px">Recent movements</div>
      <table class="wt"><thead><tr><th>Type</th><th class="num">Qty</th><th>Lot</th><th>Operator</th><th>Time</th></tr></thead><tbody>
      ${mv.length ? mv.map(m => `<tr><td>${statusPill(m.type === 'outbound' ? 'Outbound' : 'Inbound')}</td><td class="num">${num(m.qty)}</td><td>${esc(m.location || '-')}</td><td>${esc(m.who || '-')}</td><td class="sub">${esc(fmtDate(m.created_at))}</td></tr>`).join('') : '<tr><td colspan="5" class="empty">No movements yet</td></tr>'}
      </tbody></table></div></div>`;
    return h;
  },
});

/* ================= QC · Defect · Stocktake pages ================= */
Object.assign(PAGES, {
  async qc() {
    const d = await api('/api/wms/qc');
    const q = S.q.qc || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase()) || (r.no || '').toLowerCase().includes(v.toLowerCase())],
      ['defect', (r, v) => (r.defect_type || '') === v],
    ]);
    let h = head('QC Check', `<button class="btn-o" data-act="export" data-kind="qc">⬇ Export</button>
      <button class="btn-solid" data-act="newQc">＋ New QC Check</button>`);
    h += filterBar([
      fText('QC # / SKU', 'sku', 'Fuzzy search', 170),
      fSel('Defect Type', 'defect', ['- All -', 'colour', 'stain', 'hole', 'size', 'trim', 'unspecified']),
    ], 'qc');
    h += table({
      id: 'qc', rows, key: 'id', select: true, selLabel: 'QC records selected',
      cols: [
        { t: 'QC #', k: 'no', render: r => `<b>${esc(r.no)}</b>` },
        { t: 'ASN', k: 'asn_no', render: r => r.asn_no ? `<span class="link" data-act="asnDetail" data-id="${r.asn_id}">${esc(r.asn_no)}</span>` : '-' },
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: 'Checked', k: 'qty_checked', cls: 'num', render: r => num(r.qty_checked) },
        { t: 'Pass', k: 'qty_pass', cls: 'num', render: r => `<b style="color:#047857">${num(r.qty_pass)}</b>` },
        { t: 'Fail', k: 'qty_fail', cls: 'num', render: r => `<b style="color:#b91c1c">${num(r.qty_fail)}</b>` },
        { t: 'Defect', k: 'defect_type', render: r => r.qty_fail ? `<span class="pill red">${esc(r.defect_type || 'unspecified')}</span>` : '-' },
        { t: 'Inspection', k: 'inspect_type', render: r => `<span class="pill ${r.inspect_type === 'ciq' ? 'violet' : r.inspect_type === 'client' ? 'blue' : 'grey'}">${esc(inspectLabel(r.inspect_type))}</span>` },
        { t: 'Disposition', k: 'disposition', render: r => r.qty_fail ? `<span class="pill ${r.disposition === 'return' ? 'red' : r.disposition === 'concession' ? 'amber' : 'grey'}">${esc(dispLabel(r.disposition))}</span>` : '-' },
        { t: 'Lot', k: 'location', render: r => esc(r.location || '-') },
        { t: 'Inspector', k: 'inspector', render: r => esc(r.inspector || '-') },
        { t: 'Date', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebab" data-t="qc">⋮</button>`,
    });
    return h;
  },

  async defect() {
    const [d, locs] = await Promise.all([api('/api/wms/defects'), api('/api/wms/locations')]);
    const q = S.q.defect || {};
    const rows = filt(d.data, q, [
      ['sku', (r, v) => (r.sku || '').toLowerCase().includes(v.toLowerCase())
        || (r.name || '').toLowerCase().includes(v.toLowerCase())],
      ['supplier', (r, v) => (r.supplier || '') === v],
    ]);
    const locCodes = (locs.data || []).map(x => x.code);
    let h = head('不良品库 <span class="mx-sub">不良品从良品库存扣出来、单独放不良位；来源、批次、供应商都记着，处理有据可查</span>',
      `<button class="btn-o" data-act="export" data-kind="defect">⬇ 导出</button>
       <button class="btn-solid" data-act="newDefect">＋ 登记不良品</button>`);
    h += filterBar([
      fText('SKU / 品名', 'sku', '模糊搜索', 180),
      fSel('供应商', 'supplier', ['- 全部 -', ...Array.from(new Set(d.data.map(r => r.supplier).filter(Boolean)))]),
    ], 'defect');
    h += table({
      id: 'defect', rows, key: 'id', select: true, selLabel: '行已选',
      cols: [
        { t: 'SKU', k: 'sku', render: r => `<span class="link" data-act="itemDetail" data-sku="${esc(r.sku)}">${esc(r.sku)}</span>` },
        { t: '品名', k: 'name', render: r => `${esc(r.name)}<div class="sub">${esc([r.color, r.size].filter(Boolean).join(' / '))}</div>` },
        { t: '数量', k: 'qty', cls: 'num', render: r => `<b>${num(r.qty)}</b>` },
        { t: '不良类型', k: 'defect_type', render: r => `<span class="pill red">${esc(UDEF_CN[r.defect_type] || r.defect_type || '未分类')}</span>` },
        { t: '来源', k: 'source_no', render: r => `${esc(UDEF_SRC[r.source_type] || r.source_type || '手工')}
            <div class="sub">${esc(r.source_no || '-')}</div>` },
        { t: '供应商 / 批次', k: 'supplier', render: r => `${esc(r.supplier || '未记录')}
            <div class="sub">${esc(r.lot_no || '')}</div>` },
        { t: '从哪来 → 放哪', k: 'location', render: r => `<span class="sub">${esc(r.from_location || '-')} →</span> <b>${esc(r.location || 'DEF-01')}</b>` },
        { t: '库存', k: 'deducted', render: r => Number(r.deducted)
            ? '<span class="pill green">已扣良品</span>' : '<span class="pill amber">未扣库存</span>' },
        { t: '登记', k: 'created_at', render: r => `<span class="sub">${esc(fmtDate(r.created_at))}</span>
            <div class="sub">${esc(r.created_by || '')}</div>` },
        { t: '状态', k: 'status', render: r => statusPill(r.status === 'open' ? 'Open' : r.status) },
      ],
      actions: r => `<button class="kebab" data-act="kebabDefect" data-id="${r.id}">⋮</button>`,
    });
    return h;
  },

  async stocktake() {
    if (S.takeVar) return stocktakeVarianceView();
    if (S.takeTask) return stocktakeCountView();
    const d = await api('/api/wms/stocktakes');
    let h = head('Stocktake', `<button class="btn-o" data-act="export" data-kind="inventory">⬇ Export</button>
      <button class="btn-solid" data-act="newTake">＋ New Stocktake</button>`);
    h += filterBar([fSel('Type', 'type', ['- All -', 'cycle', 'full']), fSel('Status', 'status', ['- All -', 'counting', 'review', 'closed', 'cancelled'])], 'stocktake');
    const q = S.q.stocktake || {};
    const rows = filt(d.data, q, [['type', (r, v) => r.type === v], ['status', (r, v) => r.status === v]]);
    h += table({
      id: 'stocktake', rows, key: 'id', select: true, selLabel: 'stocktakes selected',
      cols: [
        { t: 'Stocktake #', k: 'no', render: r => `<span class="link" data-act="takeOpen" data-id="${r.id}">${esc(r.no)}</span>` },
        { t: 'Type', k: 'type', render: r => `<span class="pill ${r.type === 'full' ? 'violet' : 'blue'}">${esc(r.type)}</span>` },
        { t: 'Scope', k: 'scope_location', render: r => r.type === 'full' ? 'Whole warehouse' : esc(r.scope_location || '-') },
        { t: 'Lines', k: 'lines', cls: 'num', render: r => num(r.lines) },
        { t: 'Counted', k: 'counted', cls: 'num', render: r => `${num(r.counted)} / ${num(r.lines)}` },
        { t: 'Variance', k: 'diff_qty', cls: 'num', render: r => Number(r.diff_qty) ? `<b style="color:#b45309">${num(r.diff_qty)}</b>` : '0' },
        { t: 'Status', k: 'status', render: r => statusPill(r.status) },
        { t: 'Created', k: 'created_at', render: r => `<span class="sub" style="font-size:11.5px">${esc(fmtDate(r.created_at))}</span>` },
      ],
      actions: r => `<button class="kebab" data-act="kebabTake" data-id="${r.id}" data-status="${r.status}">⋮</button>
        <button class="btn-o" style="padding:3px 8px;font-size:11.5px" data-act="takeVar" data-id="${r.id}">Variance</button>
        <span class="chev" data-act="takeOpen" data-id="${r.id}">›</span>`,
    });
    return h;
  },
});

async function stocktakeCountView() {
  const t = S.takeTask;
  const st = t.data;
  const lines = t.items || [];
  const counted = lines.filter(i => i.counted_qty !== null && i.counted_qty !== undefined).length;
  const variance = lines.reduce((a, i) => a + (i.diff ? Math.abs(i.diff) : 0), 0);
  const editable = st.status === 'counting';
  let h = head('Stocktake · ' + esc(st.no), `
    <button class="btn-o" data-act="takeClose">Back</button>
    <button class="btn-o" data-act="takeVar" data-id="${st.id}">📊 Variance Report</button>
    ${st.status === 'review' ? `<button class="btn-solid" data-act="takeApprove" data-id="${st.id}">Approve & Post</button>` : ''}
    ${st.status === 'counting' ? `<button class="btn-solid" data-act="takeSubmit" data-id="${st.id}">Submit for Review</button>` : ''}
    ${['counting', 'review'].includes(st.status) ? `<button class="btn-o" data-act="takeCancel" data-id="${st.id}">Cancel</button>` : ''}`);
  h += `<div style="padding:16px 22px">
    <div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;display:flex;gap:34px;align-items:center;flex-wrap:wrap">
      <div><div style="font-size:11.5px;color:#64748b">Type</div><b>${esc(st.type)}</b></div>
      <div><div style="font-size:11.5px;color:#64748b">Scope</div><b>${st.type === 'full' ? 'Whole warehouse' : esc(st.scope_location || '-')}</b></div>
      <div><div style="font-size:11.5px;color:#64748b">Progress</div><b>${counted} / ${lines.length}</b></div>
      <div><div style="font-size:11.5px;color:#64748b">Variance</div><b style="color:${variance ? '#b45309' : '#047857'}">${variance}</b></div>
      <div style="margin-left:auto">${statusPill(st.status)}</div>
    </div>`;
  if (editable) {
    h += `<div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin-top:12px;display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
      <div class="f-item"><label>Scan / Type SKU</label><input id="stSku" placeholder="SPU-1001-01" style="min-width:220px"></div>
      <div class="f-item"><label>Counted qty</label><input id="stQty" type="number" min="0" value="0" style="width:120px"></div>
      <button class="btn-green" data-act="stCount" data-id="${st.id}">Save Count</button>
      <span style="font-size:12px;color:#64748b">Scan with a PDA / phone camera on the Scan Workstation, or type the SKU.</span>
    </div>`;
  }
  h += `<div style="background:#fff;border:1px solid var(--line);border-radius:12px;margin-top:12px;overflow:hidden">
    <table class="wt"><thead><tr><th>SKU</th><th>Item</th><th>Lot</th><th class="num">System</th><th class="num">Counted</th><th class="num">Variance</th><th>Counted At</th></tr></thead><tbody>
    ${lines.length ? lines.map(i => {
      const has = i.counted_qty !== null && i.counted_qty !== undefined;
      const diff = has ? (i.diff || 0) : null;
      return `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td>${esc(i.location)}</td><td class="num">${num(i.system_qty)}</td>
        <td class="num">${has ? `<b>${num(i.counted_qty)}</b>` : '<span style="color:#94a3b8">-</span>'}</td>
        <td class="num">${has ? (diff === 0 ? '<span style="color:#047857">0</span>' : `<b style="color:${diff > 0 ? '#047857' : '#b91c1c'}">${diff > 0 ? '+' : ''}${num(diff)}</b>`) : '<span style="color:#94a3b8">-</span>'}</td>
        <td class="sub" style="font-size:11.5px">${esc(fmtDate(i.counted_at) || '-')}</td></tr>`;
    }).join('') : '<tr><td colspan="7" class="empty">No lines in scope</td></tr>'}
    </tbody></table></div></div>`;
  return h;
}

const VAR_REASONS = [
  ['counting_error', 'Counting error'], ['putaway', 'Wrong putaway'], ['pick_error', 'Pick error'],
  ['mis_ship', 'Mis-shipment'], ['damage', 'Damaged in storage'], ['customs_hold', 'Held by customs'],
  ['unknown', 'Unknown'],
];

async function stocktakeVarianceView() {
  const v = S.takeVar;
  const d = v.data, rows = v.items || [];
  const money = n => (n > 0 ? '+' : '') + num(n);
  let h = head('Variance Report · ' + esc(d.no), `
    <button class="btn-o" data-act="takeVarClose">Back</button>
    <button class="btn-o" data-act="exportVariance" data-id="${d.id}">⬇ Export CSV</button>
    <button class="btn-o" data-act="takeOpen" data-id="${d.id}">Open stocktake</button>`);
  h += `<div style="padding:16px 22px">
    <div class="kpirow" style="display:grid;grid-template-columns:repeat(5,1fr);gap:12px">
      <div class="kpi"><div class="k">Counted lines</div><div class="v">${num(d.counted)}<span style="font-size:13px;color:#94a3b8"> / ${num(d.lines)}</span></div><div class="meta">lines with a physical count</div></div>
      <div class="kpi"><div class="k">Variance lines</div><div class="v" style="color:${d.diff_lines ? '#b45309' : '#047857'}">${num(d.diff_lines)}</div><div class="meta">SKU × location mismatches</div></div>
      <div class="kpi"><div class="k">Over / Short</div><div class="v" style="font-size:20px"><span style="color:#047857">+${num(d.gain)}</span> <span style="color:#b91c1c">-${num(d.loss)}</span></div><div class="meta">pcs found vs missing</div></div>
      <div class="kpi"><div class="k">Net variance</div><div class="v" style="color:${d.net ? '#b45309' : '#047857'}">${money(d.net)}</div><div class="meta">pcs</div></div>
      <div class="kpi"><div class="k">Stock accuracy</div><div class="v">${d.accuracy}%</div><div class="meta">1 − |net| ÷ system qty</div></div>
    </div>
    <div style="background:#fff;border:1px solid var(--line);border-radius:12px;margin-top:14px;overflow:hidden">
      <table class="wt"><thead><tr><th>SKU</th><th>Item</th><th>Lot</th>
        <th class="num">System</th><th class="num">Counted</th><th class="num">Variance</th><th class="num">Var %</th><th>Reason</th></tr></thead><tbody>
      ${rows.length ? rows.map(i => {
        const diff = i.counted_qty - i.system_qty;
        const pct = i.system_qty ? (diff * 100 / i.system_qty).toFixed(1) : '-';
        const color = diff === 0 ? '#047857' : diff > 0 ? '#047857' : '#b91c1c';
        return `<tr>
          <td>${esc(i.sku)}</td><td>${esc(i.name)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
          <td>${esc(i.location)}</td><td class="num">${num(i.system_qty)}</td><td class="num"><b>${num(i.counted_qty)}</b></td>
          <td class="num"><b style="color:${color}">${diff > 0 ? '+' : ''}${num(diff)}</b></td>
          <td class="num" style="color:${color}">${pct === '-' ? '-' : pct + '%'}</td>
          <td>${diff === 0 ? '<span class="sub">-</span>' : `<select class="st-reason" data-act="stReason" data-id="${d.id}" data-sku="${esc(i.sku)}" data-qty="${i.counted_qty}">
            <option value="">- select -</option>
            ${VAR_REASONS.map(([k, t]) => `<option value="${k}" ${i.reason === k ? 'selected' : ''}>${t}</option>`).join('')}
          </select>`}</td></tr>`;
      }).join('') : '<tr><td colspan="8" class="empty">No counted lines yet — go back and count the SKUs</td></tr>'}
      </tbody></table></div>
    <div style="font-size:12px;color:#64748b;margin-top:10px">Variance report is read-only. Approving the stocktake posts every variance to stock and writes an adjust movement per line, so the audit trail stays intact.</div>
  </div>`;
  return h;
}

async function openTake(id) {
  S.takeVar = null;
  const r = await api('/api/wms/stocktakes/' + id);
  S.takeTask = { data: r.data, items: r.items || [] };
  if (S.cur !== 'stocktake') { S.cur = 'stocktake'; if (!S.tabs.includes('stocktake')) S.tabs.push('stocktake'); paintTabs(); renderMenu(); }
  await openPage('stocktake');
}

/* ---------- QC drawer ---------- */
async function newQcDrawer(preselect) {
  const a = await api('/api/wms/asns');
  const list = (a.data || []);
  const opts = list.map(x => `<option value="${x.id}">${esc(x.no)} · ${esc(x.customer || '-')} · ${esc(x.status)}</option>`).join('');
  openDrawer('New QC Check', `
    <div class="field"><span>ASN</span><select id="qcAsn">${opts || '<option value="">No ASN</option>'}</select></div>
    <div class="field"><span>Inspection type</span><select id="qcType">
      <option value="self">Self-inspection (warehouse)</option>
      <option value="client">Customer / buyer inspection</option>
      <option value="ciq">CIQ / customs inspection</option></select></div>
    <div class="field"><span>Inspection location</span><input id="qcLoc" value="A-01"></div>
    <div style="background:#f8fafc;border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:6px;font-size:12px;color:#475569">
      AQL 2.5 · sample size <b id="qcAql">-</b> · accept <b>≤ <span id="qcAc">-</span></b>, reject <b>≥ <span id="qcRe">-</span></b>
      <div style="margin-top:4px;color:#94a3b8">Auto-calculated from received qty (GB/T 2828.1 table, level II).</div></div>
    <div style="font-weight:600;margin:14px 0 8px">Inspection lines</div>
    <div id="qcLines"><div class="empty">Select an ASN</div></div>
    <div class="field" style="margin-top:12px"><span>Failed goods disposition</span><select id="qcDisp">
      <option value="rework">Rework in-house</option>
      <option value="return">Return to supplier (RTV)</option>
      <option value="concession">Concession / sell as B-grade</option>
      <option value="scrap">Scrap</option></select></div>
    <div style="font-size:11.5px;color:#64748b">Pass qty stays in stock. Fail qty is moved out of stock into Defect Stock and flagged with the disposition above.</div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitQc">Post QC Result</button>`);
  const sel = $('#qcAsn');
  if (sel) {
    if (preselect) sel.value = String(preselect);
    if (sel.value) loadQcLines(sel.value);
    sel.addEventListener('change', () => loadQcLines(sel.value));
  }
}

const AQL_TABLE = [[8,2],[15,3],[25,5],[50,8],[90,13],[150,20],[280,32],[500,50],[1200,80],[3200,125],[10000,200],[1000000,315]];
function aqlSample(lot) {
  for (const [maxLot, n] of AQL_TABLE) if (lot <= maxLot) return n;
  return 315;
}
const inspectLabel = v => ({ self: 'Self', client: 'Customer', ciq: 'CIQ' })[v || 'self'] || 'Self';
const dispLabel = v => ({ rework: 'Rework', return: 'RTV', concession: 'Concession', scrap: 'Scrap' })[v || 'rework'] || 'Rework';

async function loadQcLines(asnId) {
  const box = $('#qcLines');
  if (!box) return;
  try {
    const r = await api('/api/asns/' + asnId);
    const items = (r.data.items || []).filter(i => i.received_qty > 0 || i.expected_qty > 0);
    if (!items.length) { box.innerHTML = '<div class="empty">This ASN has no lines</div>'; return; }
    const lot = items.reduce((a, i) => a + Number(i.received_qty || i.expected_qty || 0), 0);
    const n = aqlSample(lot);
    const ac = Math.max(0, Math.floor(n * 0.025));
    if ($('#qcAql')) { $('#qcAql').textContent = n; $('#qcAc').textContent = ac; $('#qcRe').textContent = ac + 1; }
    box.innerHTML = `<table class="wt" style="font-size:12px"><thead><tr><th>SKU</th><th class="num">Recv</th><th class="num">Pass</th><th class="num">Fail</th><th>Defect</th></tr></thead><tbody>
      ${items.map(i => `<tr data-sku="${esc(i.sku)}">
        <td>${esc(i.sku)}<div class="sub">${esc([i.color, i.size].filter(Boolean).join(' / '))}</div></td>
        <td class="num">${num(i.received_qty || i.expected_qty)}</td>
        <td class="num"><input class="q-pass" type="number" min="0" value="${i.received_qty || i.expected_qty}" style="width:70px;border:1px solid #e2e8f0;border-radius:6px;padding:5px"></td>
        <td class="num"><input class="q-fail" type="number" min="0" value="0" style="width:70px;border:1px solid #e2e8f0;border-radius:6px;padding:5px"></td>
        <td><select class="q-type" style="border:1px solid #e2e8f0;border-radius:6px;padding:5px">
          <option value="colour">colour</option><option value="stain">stain</option><option value="hole">hole</option>
          <option value="size">size</option><option value="trim">trim</option><option value="unspecified">unspecified</option></select></td>
      </tr>`).join('')}</tbody></table>`;
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function newTakeDrawer() {
  const locs = await api('/api/wms/locations');
  openDrawer('New Stocktake', `
    <div class="field"><span>Type</span><select id="stType"><option value="cycle">Cycle count (by location)</option><option value="full">Full stocktake (whole warehouse)</option></select></div>
    <div class="field"><span>Lot (cycle only)</span><select id="stLoc">${(locs.data || []).map(l => `<option value="${esc(l.code)}">${esc(l.code)} · ${esc(l.descr || '')}</option>`).join('')}</select></div>
    <div class="field"><span>Note</span><input id="stNote" placeholder="Reason / shift"></div>
    <div style="font-size:12px;color:#64748b">While a stocktake is open the location is frozen: inbound and outbound movements are blocked until it is approved or cancelled.</div>`,
    `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
     <button class="btn-green" data-act="submitTake">Create & Start</button>`);
}

Object.assign(ACT, {
  saveItemTrade: async (el) => {
    try {
      await api('/api/wms/items/' + encodeURIComponent(el.dataset.sku), { method: 'POST', body: {
        hs_code: $('#itHs').value, declared_name: $('#itDecl').value, origin_country: $('#itOrigin').value,
        net_weight: toKg($('#itNet').value || 0), cbm: Number($('#itCbm').value || 0) } });
      closeDrawer(); refresh('item'); toast('Customs attributes saved');
    } catch (e) { toast(e.message, 'err'); }
  },
  locAdd: () => locDialog(null),
  locEdit: (el) => locDialog({ code: el.dataset.code, desc: el.dataset.desc, descr_en: el.dataset.descen,
    aisle: el.dataset.aisle || '', spot: el.dataset.spot || '' }),
  locDlgClose: () => { const d = document.getElementById('locDlg'); if (d) d.remove(); },
  locSave: async (el) => {
    const oldCode = el.dataset.old || '';
    const code = (($('#locCode') || {}).value || '').trim();
    const description = (($('#locDesc') || {}).value || '').trim();
    const description_en = (($('#locDescEn') || {}).value || '').trim();
    const aisle = (($('#locAisle') || {}).value || '').trim().toUpperCase();
    const spot = (($('#locSpot') || {}).value || '').trim();
    if (!code) return toast('库位码不能为空', 'warn');
    try {
      if (oldCode) await api('/api/wms/locations/' + encodeURIComponent(oldCode), { method: 'POST', body: { code, description, description_en, aisle, spot } });
      else await api('/api/wms/locations', { method: 'POST', body: { code, description, description_en, aisle, spot } });
      ACT.locDlgClose();
      toast(oldCode ? '库位已更新' : '库位已新增');
      S.cache.location = null; S.cache.invq = null; S.cache.item = null;
      await openPage('location');
    } catch (e) { toast(e.message, 'err'); }
  },
  locBatchSave: async () => {
    const txt = (($('#locBatch') || {}).value || '').trim();
    if (!txt) return toast('先粘一行一个库位', 'warn');
    const items = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const [code, ...rest] = l.split(/[,，\t]/);
      return { code: (code || '').trim(), description: rest.join(',').trim() };
    }).filter(i => i.code);
    if (!items.length) return toast('没解析出库位码', 'warn');
    try {
      const r = await api('/api/wms/locations', { method: 'POST', body: { items } });
      ACT.locDlgClose();
      toast('新增 ' + r.data.added.length + ' 个库位' + (r.data.skipped.length ? '，跳过已存在 ' + r.data.skipped.length + ' 个' : ''));
      S.cache.location = null;
      await openPage('location');
    } catch (e) { toast(e.message, 'err'); }
  },
  locDel: async (el) => {
    const code = el.dataset.code;
    if (!window.confirm('删除库位 ' + code + '？库位里还有货会被拦下来。')) return;
    try {
      await api('/api/wms/locations/' + encodeURIComponent(code), { method: 'POST', body: { op: 'delete' } });
      toast('库位 ' + code + ' 已删除');
      S.cache.location = null;
      await openPage('location');
    } catch (e) { toast(e.message, 'err'); }
  },
  startScan: () => openScanModal(),
  scanTorch: () => scanTorch(),
  scanFilePick: () => { const f = document.getElementById('scanFile'); if (f) f.click(); },
  stopScan: () => closeScanModal(),
  addBarcode: async (el) => {
    const code = (($('#newBarcode') || {}).value || '').trim();
    if (!code) return toast('先输入或扫一个吊牌条码', 'warn');
    try {
      await api('/api/wms/barcodes', { method: 'POST', body: { product_id: Number(el.dataset.pid), barcode: code } });
      toast('已绑定 ' + code);
      await ACT.scanSku({ dataset: { sku: el.dataset.sku } });
    } catch (e) { toast(e.message, 'err'); }
  },
  delBarcode: async (el) => {
    try {
      await api('/api/wms/barcodes/' + el.dataset.id, { method: 'POST', body: {} });
      toast('已解绑');
      await ACT.scanSku({ dataset: { sku: el.dataset.sku } });
    } catch (e) { toast(e.message, 'err'); }
  },  openWorker: () => window.open('/w', '_blank'),
  scanLookup: async () => {
    const code = (($('#scanCode') || {}).value || '').trim();
    if (!code) return toast('Enter a barcode or SKU', 'warn');
    try {
      const r = await api('/api/scan?code=' + encodeURIComponent(code));
      S.lookupData = { data: r.data, variants: r.variants || [], moves: r.moves || [] };
      await openPage('lookup');
    } catch (e) { S.lookupData = null; toast(e.message, 'err'); await openPage('lookup'); }
  },
  scanSku: async (el) => {
    try {
      const r = await api('/api/scan?code=' + encodeURIComponent(el.dataset.sku));
      S.lookupData = { data: r.data, variants: r.variants || [], moves: r.moves || [] };
      await openPage('lookup');
    } catch (e) { toast(e.message, 'err'); }
  },
  scanMove: async (el) => {
    const type = el.dataset.type;
    try {
      const r = await api('/api/movements', { method: 'POST', body: {
        type, sku: el.dataset.sku, qty: Number($('#scanQty').value || 1),
        location: ($('#scanLoc').value || '').trim() } });
      toast((type === 'inbound' ? 'Inbound · ' : 'Outbound · ') + r.data.qty + ' → stock ' + r.data.after);
      await ACT.scanSku({ dataset: { sku: el.dataset.sku } });
    } catch (e) { toast(e.message, 'err'); }
  },
  newQc: () => newQcDrawer(),
  submitQc: async () => {
    const asnId = Number($('#qcAsn').value) || null;
    const lines = Array.from(document.querySelectorAll('#qcLines tbody tr[data-sku]')).map(tr => ({
      sku: tr.dataset.sku,
      pass: Number(tr.querySelector('.q-pass').value || 0),
      fail: Number(tr.querySelector('.q-fail').value || 0),
      defect_type: tr.querySelector('.q-type').value,
    })).filter(x => x.pass + x.fail > 0);
    try {
      const r = await api('/api/wms/qc', { method: 'POST', body: {
        asn_id: asnId, location: $('#qcLoc').value.trim(), lines,
        inspect_type: $('#qcType').value, aql_sample: Number($('#qcAql').textContent) || 0,
        disposition: $('#qcDisp').value } });
      closeDrawer(); clearCache(); toast('QC ' + r.data.no + ' posted · ' + r.data.fail + ' pcs to defect stock'); go('qc');
    } catch (e) { toast(e.message, 'err'); }
  },
  newDefect: () => newDefectDrawer(),
  saveDefect: async (el) => {
    const g = id => { const e = document.getElementById(id); return e ? String(e.value || '').trim() : ''; };
    const body = {
      sku: g('df_sku'), qty: Number(g('df_qty')) || 0, defect_type: g('df_type'),
      from_location: g('df_from'), defect_location: g('df_to') === '__new' ? 'DEF-01' : g('df_to'),
      note: g('df_note'), source_no: g('df_src'), source_type: 'manual',
    };
    if (!body.sku || body.qty <= 0) { toast('先填 SKU 和数量', 'err'); return; }
    el.disabled = true;
    try {
      await api('/api/wms/defects', { method: 'POST', body });
      toast('不良品已登记，良品库存已扣');
      closeDrawer(); if (typeof clearCache === 'function') clearCache(); openPage('defect', true);
    } catch (e) { toast(e.message || '登记失败', 'err'); el.disabled = false; }
  },
  kebabDefect: (el) => kebab(el, [
    { label: 'Restock to good', act: 'defectRestock', data: { id: el.dataset.id } },
    { label: 'Scrap', act: 'defectScrap', data: { id: el.dataset.id } },
  ]),
  defectRestock: (el) => {
    openDrawer('Restock defect', `<div class="field"><span>Put-away location</span><input id="drLoc" value="A-01"></div>
      <div style="font-size:12px;color:#64748b">Only do this after re-inspection: the units go back into sellable stock.</div>`,
      `<button class="btn-ghost" data-act="closeDrawer">Cancel</button>
       <button class="btn-green" data-act="doRestock" data-id="${el.dataset.id}">Restock</button>`);
  },
  doRestock: async (el) => {
    try {
      await api('/api/wms/defects/' + el.dataset.id + '/restock', { method: 'POST', body: { location: $('#drLoc').value.trim() } });
      closeDrawer(); clearCache(); toast('Restocked'); go('defect');
    } catch (e) { toast(e.message, 'err'); }
  },
  defectScrap: async (el) => {
    if (!confirm('Scrap these units? This cannot be undone.')) return;
    try { await api('/api/wms/defects/' + el.dataset.id + '/scrap', { method: 'POST', body: {} }); clearCache(); toast('Scrapped'); go('defect'); }
    catch (e) { toast(e.message, 'err'); }
  },

  newTake: () => newTakeDrawer(),
  submitTake: async () => {
    try {
      const r = await api('/api/wms/stocktakes', { method: 'POST', body: { type: $('#stType').value, location: $('#stLoc').value, note: $('#stNote').value } });
      closeDrawer(); clearCache(); toast('Stocktake ' + r.data.no + ' started · ' + r.data.lines + ' lines'); await openTake(r.data.id);
    } catch (e) { toast(e.message, 'err'); }
  },
  takeOpen: (el) => openTake(el.dataset.id),
  takeClose: () => { S.takeTask = null; go('stocktake'); },
  takeVar: async (el) => {
    const id = Number(el.dataset.id);
    try {
      const r = await api('/api/wms/stocktakes/' + id + '/variance');
      S.takeVar = { data: r.data, items: r.items || [] };
      S.takeTask = null;
      if (S.cur !== 'stocktake') { S.cur = 'stocktake'; if (!S.tabs.includes('stocktake')) S.tabs.push('stocktake'); paintTabs(); renderMenu(); }
      await openPage('stocktake');
    } catch (e) { toast(e.message, 'err'); }
  },
  takeVarClose: () => { S.takeVar = null; go('stocktake'); },
  exportVariance: async (el) => {
    try {
      const r = await api('/api/wms/exports', { method: 'POST', body: { kind: 'variance', ref: Number(el.dataset.id) } });
      toast('Export ready · ' + r.data.filename);
      const a = document.createElement('a'); a.href = '/api/wms/exports/' + r.data.id + '/file'; a.click();
      clearCache();
    } catch (e) { toast(e.message, 'err'); }
  },
  stReason: async (el) => {
    try {
      await api('/api/wms/stocktakes/' + el.dataset.id + '/count', { method: 'POST', body: {
        sku: el.dataset.sku, qty: Number(el.dataset.qty), reason: el.value } });
      toast('Reason saved');
    } catch (e) { toast(e.message, 'err'); }
  },
  qcForAsn: (el) => { closeDrawer(); newQcDrawer(Number(el.dataset.id)); },
  stPrefill: () => {
    const sku = ($('#stSku').value || '').trim().toUpperCase();
    if (!sku) return;
    const line = ((S.takeTask && S.takeTask.items) || []).find(i => (i.sku || '').toUpperCase() === sku);
    if (!line) { toast('SKU not in this stocktake scope: ' + sku, 'err'); return; }
    $('#stQty').value = line.system_qty;
    $('#stQty').focus(); $('#stQty').select();
    toast(`${line.sku} · system ${line.system_qty} · location ${line.location}`);
  },
  stCount: async (el) => {
    const sku = $('#stSku').value.trim(); const qty = Number($('#stQty').value);
    if (!sku) return toast('Scan or type a SKU', 'warn');
    try {
      const r = await api('/api/wms/stocktakes/' + el.dataset.id + '/count', { method: 'POST', body: { sku, qty } });
      toast(`${sku} · system ${r.data.system} · counted ${r.data.counted} · diff ${r.data.diff > 0 ? '+' : ''}${r.data.diff}`, r.data.diff ? 'warn' : '');
      await openTake(el.dataset.id);
      setTimeout(() => { const i = $('#stSku'); if (i) { i.value = ''; i.focus(); } }, 60);
    } catch (e) { toast(e.message, 'err'); }
  },
  takeSubmit: async (el) => {
    try { await api('/api/wms/stocktakes/' + el.dataset.id + '/submit', { method: 'POST', body: {} }); toast('Submitted for review'); await openTake(el.dataset.id); clearCache(); }
    catch (e) { toast(e.message, 'err'); }
  },
  takeApprove: async (el) => {
    if (!confirm('Approve and post all variances to stock?')) return;
    try { const r = await api('/api/wms/stocktakes/' + el.dataset.id + '/approve', { method: 'POST', body: {} }); toast('Approved · ' + r.data.fixed + ' lines adjusted'); S.takeTask = null; clearCache(); go('stocktake'); }
    catch (e) { toast(e.message, 'err'); }
  },
  takeCancel: async (el) => {
    if (!confirm('Cancel this stocktake? The location will be unfrozen.')) return;
    try { await api('/api/wms/stocktakes/' + el.dataset.id + '/cancel', { method: 'POST', body: {} }); toast('Cancelled'); S.takeTask = null; clearCache(); go('stocktake'); }
    catch (e) { toast(e.message, 'err'); }
  },
  kebabTake: (el) => kebab(el, [
    { label: 'Open', act: 'takeOpen', data: { id: el.dataset.id } },
    ...(el.dataset.status === 'counting' ? [{ label: 'Submit for review', act: 'takeSubmit', data: { id: el.dataset.id } }] : []),
    ...(el.dataset.status === 'review' ? [{ label: 'Approve & post', act: 'takeApprove', data: { id: el.dataset.id } }] : []),
  ]),
});

/* 登记不良品：选 SKU → 选从哪个库位扣 → 放哪个不良位 */
async function newDefectDrawer() {
    const [items, locs] = await Promise.all([api('/api/wms/items'), api('/api/wms/locations')]);
    const locCodes = (locs.data || []).map(x => x.code);
    const opts = (items.data || []).filter(x => x.status !== 'inactive')
      .map(x => `<option value="${esc(x.sku)}">${esc(x.sku)} · ${esc(x.name || '')} ${esc([x.color, x.size].filter(Boolean).join('/'))}</option>`);
    openDrawer('登记不良品', `
      <div class="f2">
        <div class="field" style="grid-column:1/-1"><span>SKU *</span>
          <input id="df_sku" list="df_skus" placeholder="扫码或输入款号">
          <datalist id="df_skus">${opts.join('')}</datalist></div>
        <div class="field"><span>数量 *</span><input id="df_qty" type="number" min="1" value="1"></div>
        <div class="field"><span>不良类型 *</span><select id="df_type">
          <option value="hole">破洞</option><option value="stain">污渍</option>
          <option value="short_size">断码/短码</option><option value="color_diff">色差</option>
          <option value="loose_thread">线头/脱线</option><option value="damaged">外箱破损</option>
          <option value="other">其他</option></select></div>
        <div class="field"><span>从哪个库位扣 *</span><select id="df_from">
          ${locCodes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>
        <div class="field"><span>放进哪个不良位 *</span><select id="df_to">
          ${locCodes.map(c => `<option value="${esc(c)}"${c === 'DEF-01' ? ' selected' : ''}>${esc(c)}</option>`).join('')}
          <option value="__new">DEF-01（不良品暂存区，自动建）</option></select></div>
        <div class="field" style="grid-column:1/-1"><span>原因 / 现场情况</span>
          <input id="df_note" placeholder="例如：换吊牌时发现袖口破洞"></div>
        <div class="field" style="grid-column:1/-1"><span>来源单（可空）</span>
          <input id="df_src" placeholder="出库单 / 入库单 / 工单号，例如 SO-0001"></div>
      </div>
      <div class="note-warn">登记会同时做两件事：从这个库位扣掉 ${'<b>'}良品库存${'</b>'}，并把货记进不良位台账。扣不动就报错，不会出现「台账有货、库存没动」。</div>`,
      `<button class="btn-ghost" data-act="closeDrawer">取消</button>
       <button class="btn-green" data-act="saveDefect">登记</button>`);
  }
