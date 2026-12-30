/* ===================================================================
   CloudWMS · V3 办公室版 中文 → English 运行时翻译层
   -------------------------------------------------------------------
   与 wms.js 里的 EN→ZH 词典对称：
     · 默认界面源文案是英文，zh 模式由 ZH 词典把英文翻成中文；
     · V3（wms_v3.js）源文案是中文，en 模式由本文件翻成英文。
   只改“展示文本”（textNode / placeholder / title / aria-label），
   不改任何业务数据、请求、权限或数据库内容。
   仅当 localStorage / cookie 的 lang=en 时生效；zh 模式完全不介入。
   =================================================================== */
(function () {
  'use strict';

  function currentLang() {
    try {
      var c = document.cookie.match(/(?:^|;\s*)lang=([^;]+)/);
      return (localStorage.getItem('wms_lang') || (c ? c[1] : '') || 'zh').toLowerCase();
    } catch (e) { return 'zh'; }
  }
  var EN = currentLang() === 'en';
  if (!EN) return;

  /* ---------------- 精确词典（不含 emoji 前缀，前缀由符号规则剥离） ---------------- */
  var CN = {
    /* 静态外壳：登录 / 工作台 / 菜单 */
    '登录': 'Sign In', '用户名': 'Username', '密码': 'Password',
    '请输入用户名': 'Enter your username', '请输入密码': 'Enter your password',
    '演示账号：': 'Demo accounts:',
    '外贸服装中转仓管理系统': 'Apparel Transit Warehouse Management System',
    '供应链工作台': 'Supply Chain Workbench',
    '订单管理': 'Orders', '订单、缺口与发运跟踪': 'Orders, shortages & shipping tracking',
    '仓储管理': 'Warehouse', '入库、库存、发运与结算': 'Inbound, stock, shipping & settlement',
    '进入仓储工作台': 'Enter Warehouse',
    '订单模块已就绪': 'Orders module ready', '仓储模块已就绪': 'Warehouse module ready',
    '搜索菜单…': 'Search menu…', '收起菜单': 'Collapse',
    '我的需求': 'My Requests', '暂无需求': 'No requests yet',
    '管理员': 'Administrator', '财务': 'Finance', '仓务员': 'Operator',
    '用户中心': 'User center', '我的公告': 'My announcements', '导出中心': 'Export center',
    '语言': 'Language', '退出': 'Sign out',

    /* V3 菜单 / 分组 */
    '主数据': 'Master Data', '商品': 'Items', '库位': 'Lots',
    '入库': 'Inbound', '入库单': 'Inbound Orders',
    '出库': 'Outbound', '出库单': 'Outbound Orders', '发运单': 'Shipments',
    '库存': 'Inventory', '库存查询': 'Inventory Query', '库存流水': 'Inventory Log',
    '盘点': 'Stocktake', '货品检验': 'QC Check', '不良品': 'Defect Stock',
    '增值服务': 'Value-Added', '换吊牌 / 换包装': 'Re-tag / Re-pack',
    '结算': 'Settlement', '仓储费结算': 'Storage Settlement',
    '导出任务': 'Export Tasks', '系统': 'System', '用户': 'Users',
    '操作日志': 'Audit Log', '扫码查询': 'Scan Lookup',

    /* 通用按钮 / 动作 */
    '刷新': 'Refresh', '导出': 'Export', '导出 CSV': 'Export CSV',
    '新建入库单': 'New Inbound Order', '新建出库单': 'New Outbound Order',
    '新建发运单': 'New Shipment', '加入明细': 'Add Lines',
    '载入款式': 'Load Style', '粘贴导入': 'Paste Import',
    '读取并匹配': 'Read & Match', '返回明细': 'Back to Lines',
    '把识别结果加进明细': 'Add Matched Lines', '按这个对应关系重新匹配': 'Re-match with this mapping',
    '记住这个客户的表头': 'Remember this customer’s headers',
    '取消': 'Cancel', '关闭': 'Close', '清空': 'Clear',
    '确认发运': 'Confirm Shipment', '打印': 'Print', '去发运': 'Ship',
    '发运': 'Ship', '作废': 'Void', '放行': 'Release', '拒收': 'Reject',
    '撤销入库': 'Void Inbound', '存为草稿': 'Save Draft',
    '加这张单的行': 'Add this order’s lines',
    '建单并入库': 'Create & Post', '建出库单': 'Create Order',
    '上架单': 'Putaway List', '入库标签': 'ASN Label',
    '打印发运单': 'Print Shipment', '打印 / 保存 PDF': 'Print / Save PDF',
    '删除': 'Delete', '编辑': 'Edit', '保存': 'Save', '查询': 'Search',
    '重置': 'Reset', '更多筛选': 'More Filters',

    /* 首页 KPI */
    '工作台': 'Workbench',
    '今日到货批次': "Today's Arrival Batches", '按到货日期统计': 'By arrival date',
    '在库计费批次': 'Billable Batches On Hand', '尚未出清批次': 'Not yet cleared',
    '计费中金额 USD': 'Billable Amount USD', '全部出清后停止计费': 'Billing stops once fully cleared',
    '待发运出库单': 'Orders to Ship', '含部分发运订单': 'Incl. partial shipments',
    '待客户确认行': 'Lines Pending Confirmation', '无差异行': 'No discrepancy lines',
    '今日入库件数': 'Inbound Pcs Today', '按流水统计': 'By stock movement',
    '今日出库件数': 'Outbound Pcs Today',
    '在库总件数': 'Total Pcs On Hand', '全仓合计': 'Whole warehouse',
    '待发运的出库单': 'Orders Awaiting Shipment',
    '按优先级排序，逾期交期标红': 'Sorted by priority; overdue due dates in red',
    '暂无待发运出库单。': 'No orders awaiting shipment.',
    '草稿确认后扣减库存': 'Stock is deducted when the draft is confirmed',
    '暂无发运单。': 'No shipments yet.',

    /* 表头 / 字段 */
    '单号': 'No.', '客户': 'Customer', '下单日': 'Order Date', '要求交期': 'Due Date',
    '订购': 'Ordered', '已发': 'Shipped', '未发': 'Unshipped', '优先级': 'Priority',
    '状态': 'Status', '到货日': 'Arrival Date', '发运日': 'Ship Date',
    '运输方式': 'Mode', '承运商': 'Carrier', '件数': 'Pcs', '订单': 'Orders',
    '批次余量': 'Batch Remaining', '差异 / 待确认': 'Diff / Pending',
    '差异': 'Diff', '待确认': 'Pending', '无': 'None',
    '仓储费 USD': 'Storage Fee USD', '计费': 'Billing', '已停': 'Stopped',
    '未填费用': 'No fee entered', '计费中': 'Billing',
    '行 · 实收 / 入账': 'Lines · Received / Posted',
    '客户 *': 'Customer *', '到货日 *': 'Arrival Date *', '默认库位': 'Default Lot',
    '柜号': 'Container', '柜号 / B/L': 'Container / B/L', 'B/L 提单号': 'B/L No.',
    '贸易方式': 'Trade Mode', '贸易条款': 'Incoterm',
    '这批货仓储费 (USD)': 'Storage Fee for This Batch (USD)', '费用备注': 'Fee Note',
    '客户单号': 'Customer PO#', '客户 PO 号': 'Customer PO#', '目的地': 'Destination',
    '整单备注': 'Remarks', '备注': 'Remark', '库位': 'Lot',
    '数量': 'Qty', '品名': 'Name', 'SKU': 'SKU', '颜色 / 尺码': 'Color / Size',
    '颜色': 'Color', '尺码': 'Size', '在库': 'On Hand', '应收': 'Expected',
    '实收': 'Received', '余量': 'Remaining', '处理': 'Action',
    '行状态': 'Line Status', '未匹配': 'Unmatched', '全部匹配': 'All matched',
    '订购 · 未发': 'Ordered · Unshipped', '首次发运日': 'First Ship Date',
    'SKU / 客户原文': 'SKU / Customer Text', '缺口原因：': 'Shortage reason: ',
    '客户要求：': 'Customer request: ',
    '已发运': 'Shipped', '一张发运单对应一次装车发运': 'One shipment = one truck load',
    '主运单号 B/L·AWB': 'Master B/L · AWB', '封条号': 'Seal No.',
    '船名航次': 'Vessel / Voyage', '航班号': 'Flight No.', '卡车 / 挂车号 · 司机': 'Truck / Trailer No. · Driver',
    '首批发运': 'First batch', '选择待发运出库单': 'Select orders to ship',
    '支持分批发运，未发数量保留在原订单': 'Partial shipping supported; unshipped qty stays on the original order',
    '本次发': 'Ship Now', '色 / 码': 'Color / Size', '合计': 'Total',
    '库存不足时优先扣减可用库存，未满足部分计入未发，不影响整张发运单确认。':
      'Available stock is deducted first; unmet qty stays unshipped and does not block confirming the shipment.',
    '还没加行。': 'No lines added yet.',
    '一张发运单对应一次装车发运，可分批发运订单': 'One shipment per load; orders can be shipped in batches',
    '柜号 / 封条': 'Container / Seal', '订单 · 件数': 'Orders · Pcs',
    '支持库存不足时建单，缺口数量计入未发': 'Create even with insufficient stock; shortages count as unshipped',
    '单号 / 客户单号': 'No. / Customer PO#', '单号 / 柜号': 'No. / Container',
    '按到货批次建立入库单，确认后自动入账': 'Create by arrival batch; auto-posted on confirmation',
    '新建发运单（一次装车）': 'New Shipment (One Load)',
    '计费口径：自到货日起算，无免租期；仓储费按入库时填写的批次一次性总价计收，与件数、货值及存放时长无关；批次全部出清之日为计费终止日；结算归属月为出清日所在月份。':
      'Billing starts on the arrival date with no free period; the storage fee is the one-time batch total entered at inbound, independent of pcs, value or storage duration. Billing ends on the day the batch is fully cleared; the settlement month is the clearance month.',
    '件': 'pcs',
    '模糊搜索': 'Search', '- 全部 -': '- All -',
    '入库单已作废': 'Inbound order voided',
    '已停留': 'Stayed', '已出清': 'Cleared', '清零日': 'Cleared Date', '未出清': 'Not cleared',
    '实收件数': 'Received Pcs', '仓储费': 'Storage Fee',
    '到货': 'Arrived', '出清': 'Cleared', '停留': 'Stayed', '结束': 'Ended',
    '客户要求的颜色/尺码尚未建档，建档后安排发运':
      'Requested color/size not created yet; will ship after setup',
    '客户要求的颜色/尺码尚未建档': 'Requested color/size not created yet',

    /* 矩阵 */
    '请先填写款号，再点击「载入款式」': 'Enter a style code, then click "Load Style"',
    '颜色 \\ 尺码': 'Color \\ Size', '行合计': 'Row Total',
    '键盘也能用：Tab 换格、↑↓ 改数量': 'Keyboard: Tab moves between cells, ↑↓ edits qty',
    '款号，例如 SPU-1001': 'Style code, e.g. SPU-1001',
    '① 选款号': '① Select style',
    '② 按颜色 × 尺码填数量': '② Enter qty by color × size',
    '③ 明细确认': '3. Confirm lines',
    '（可维护差异类型、库位及备注）': '(diff type, location and remark are editable)',
    '尚未添加明细。请在矩阵中填写数量并点击「加入明细」，也可使用「粘贴导入」。':
      'No lines yet. Enter quantities in the matrix and click "Add Lines", or use "Paste Import".',
    '无此货': 'Not found', '默认': 'Default',

    /* 差异 / 状态 / 优先级 / 运输 / 贸易 */
    '正常': 'Normal', '短装': 'Short', '多装': 'Over', '破箱': 'Damaged',
    '颜色不符': 'Wrong Color', '尺码不符': 'Wrong Size', '其他': 'Other',
    '已入库': 'Posted', '待客户确认': 'Pending Customer', '已拒收': 'Rejected',
    '可发': 'Available', '库存不足': 'Insufficient Stock', '缺货': 'Out of Stock',
    '已发完': 'Fully Shipped',
    '草稿': 'Draft', '待发运': 'To Ship', '部分发运': 'Partial',
    '已确认': 'Confirmed', '已取消': 'Cancelled', '待入库': 'Pending Inbound',
    '已完成': 'Completed', '已作废': 'Voided',
    '普通': 'Normal', '加急': 'Urgent', '特急': 'Critical',
    '海运': 'Sea', '空运': 'Air', '铁路': 'Rail', '陆运': 'Road', '快递': 'Courier',
    '一般贸易': 'General Trade', '保税': 'Bonded', '复出口': 'Re-export', '中转': 'Transit',

    /* 结算 */
    '按到货批次一次性计收仓储费，批次全部出清后停止计费':
      'One-time storage fee per arrival batch; billing stops when the batch is fully cleared',
    '本月应收 USD': 'Receivable This Month USD',
    '在库未结 USD': 'Open On-hand USD', '在库件数': 'Pcs On Hand',
    '这些货还在计费中': 'Still being billed', '币种': 'Currency',
    '金额由操作人员填写': 'Entered by the operator',
    '本月应收': 'Receivable This Month',
    '本月已全部出清的批次，按一次性总价结算':
      'Batches fully cleared this month are settled at their one-time total',
    '本月无已出清批次。': 'No batches cleared this month.',
    '在库未结 · 预告': 'Open On-hand · Forecast',
    '尚未出清的批次不计入本月应收，避免重复计费':
      'Uncleared batches are excluded from this month’s receivable to avoid double billing',
    '暂无在库计费批次。': 'No billable on-hand batches.',
    '批次': 'Batch', '出清日': 'Cleared Date', '停留天': 'Days Stayed',
    '计费口径：自到货日起算，无免租期；仓储费按入库时填写的批次一次性总价计收，与件数、货值及存放时长无关；':
      'Billing: counted from the arrival date with no free period; the storage fee is the one-time batch total entered at inbound, independent of pcs, value or storage duration;',
    '批次全部出清之日为计费终止日；结算归属月为出清日所在月份。':
      'Billing ends on the day the batch is fully cleared; the settlement month is the month of clearance.',

    /* 粘贴导入 */
    '粘贴导入客户订单': 'Paste Import Customer Orders',
    '第 1 步：把 Excel 里的内容粘贴进来': 'Step 1: Paste Excel content',
    '支持自定义表头，可识别 Item、品名、Color、Size、Qty 等字段':
      'Custom headers supported; recognizes Item, Name, Color, Size, Qty and more',
    '颜色一律按你填的原样走，系统不猜颜色名':
      'Colors are used exactly as entered; the system does not guess color names',
    '第 2 步：确认列对应关系': 'Step 2: Confirm column mapping',
    '如识别有误可手动调整，系统将保存该客户的列映射':
      'Adjust manually if needed; the mapping is saved for this customer',
    '款号/SKU': 'Style/SKU', '（不用）': '(unused)',
    '第 3 步：核对匹配结果': 'Step 3: Review matches',
    '绿色：精确匹配；黄色：模糊匹配，需人工确认；红色：系统中暂无对应商品':
      'Green: exact match; yellow: fuzzy, needs review; red: no matching item in the system',
    '精准': 'Exact', '模糊': 'Fuzzy', '客户原文': 'Customer Text',
    '匹配到': 'Matched', '依据：': 'Basis: ',
    '款号直接命中': 'Direct SKU hit', '款号命中': 'Style code matched', '客户别名记忆': 'Saved customer alias',
    '款号+色+码': 'Style+color+size', '品名+色+码': 'Name+color+size',
    '精确': 'Exact', '模糊候选': 'Fuzzy candidate', '（跳过）': '(skip)',
    '已对上': 'Matched',
    '保留为缺口行（计入未发并备注）': 'Keep as shortage line (counted unshipped & noted)',
    '跳过这行': 'Skip this line', '未识别到有效数据行。': 'No valid data rows recognized.',

    /* 托盘 / 运输 / 收货 / 装箱 / 单价（本轮新增） */
    '③ 托盘与板数': '③ Pallets & Plates',
    '按箱规自动算，可手改；板规 48 × 40 英寸': 'Auto from carton dims, editable; plate 48 × 40 in',
    '装载高度': 'Load height',
    '80 英寸（常用）': '80 in (standard)',
    '64 英寸': '64 in',
    '合并口径': 'Grouping',
    '按款合并打板': 'By style (merged)',
    '按颜色分开打板': 'By color (separate)',
    '系统建议板数': 'Suggested pallets',
    '实际板数（可改）': 'Actual pallets (editable)',
    '箱数 · 毛重 · 体积': 'Cartons · G.W. · CBM',
    '填数量后自动算': 'Auto after quantities',
    '留空=用建议值': 'Blank = suggested',
    '自动汇总': 'Auto totals',
    '发票号': 'Invoice No.',
    '船名': 'Vessel',
    '航次': 'Voyage',
    '柜号': 'Container No.',
    'AWB 空运单号': 'AWB',
    '收货': 'Receive',
    '收货登记': 'Goods Receipt',
    '本次收货数量': 'Received qty',
    '收货日': 'Received date',
    '部分收货 / 短少待补': 'Partial / short to follow',
    '逐行登记客户实际收到的数量，余量自动算“待收”。': 'Record what the customer actually received; the rest is balance to receive.',
    '箱数 / 板数': 'Cartons / Pallets',
    '③ 待发件量': '③ Shipped package data',
    '按现场称量填写：箱数、外箱尺寸（英寸）、毛重（磅）；体积与板数自动推算':
      'Fill on-site measurements: cartons, carton dims (in), gross weight (lbs); CBM and pallets are calculated',
    '箱数': 'Cartons',
    '毛重': 'Gross wt',
    '外箱长': 'Carton L',
    '外箱宽': 'Carton W',
    '外箱高': 'Carton H',
    '体积': 'Volume',
    '装载高度': 'Loading height',
    '板数': 'Pallets',
    '按箱数 × 长 × 宽 × 高自动推算，仅供参考，可手改':
      'Estimated from cartons × L × W × H, for reference only; editable',
    '按实际打板数填；留空按箱规推算': 'Actual pallet count; leave blank to estimate',
    '按现场实际打板数填': 'Actual pallet count measured on the floor',
    '板数 / 装载高度': 'Pallets / height',
    '出库件数': 'Units shipped',
    '箱数 / 毛重': 'Cartons / G.W.',
    '每箱尺寸 / 体积': 'Carton dims / CBM',
    '净重 / 毛重 / 体积': 'N.W. / G.W. / CBM',
    '金额': 'Amount',
    'SF PO# / 发票号': 'SF PO# / Invoice',
    '船名 / 航次': 'Vessel / Voyage',
    '已收': 'Received',
    '装箱（用来算板数和打装箱单）': 'Packing (drives pallets & packing list)',
    '每箱件数 PCS/CTN': 'PCS / CTN',
    '箱数': 'Cartons',
    '箱号从': 'Ctn from',
    '箱号到': 'Ctn to',
    '箱规 L (cm)': 'Ctn L (cm)',
    '箱规 W (cm)': 'Ctn W (cm)',
    '箱规 H (cm)': 'Ctn H (cm)',
    '单箱净重 (lbs)': 'N.W. / ctn (lbs)',
    '单箱毛重 (lbs)': 'G.W. / ctn (lbs)', '单箱毛重 (lbs)': 'G.W. / ctn (lbs)',
    '客户 PO#': 'Customer PO#',
    '客户款号 / SKU#': 'Customer style / SKU#',
    '单价': 'Unit price',

    /* Excel 导单 */
    'Excel 导单': 'Import Excel',
    '从供应商 Excel 导单': 'Import from supplier Excel',
    '选择 Invoice + Packing List 的 xlsx': 'Choose the Invoice + Packing List .xlsx',
    '入账库位': 'Posting location',
    '读完先给你看解析结果（发票号/船名航次/柜号/每款箱数重量尺码），确认后再建入库单并直接入账。':
      'Parses the file for review first; creates and posts the inbound order only after you confirm.',
    '解析预览': 'Parse & preview',
    '建单入账': 'Create & post',
    '单箱毛重': 'G.W./ctn',
    '箱规': 'Carton dims',
    /* 客户端提示 / 确认框 / 输入框 */
    '请填写款号': 'Please enter a style code',
    '请先载入款式': 'Load the style first',
    '请在矩阵中填写数量': 'Enter quantities in the matrix',
    '请先添加明细': 'Add lines first',
    '明细数量均为 0，请填写有效数量': 'All line quantities are 0; enter a valid quantity',
    '入库单已建': 'Inbound order created', '出库单已建': 'Outbound order created',
    '请选择入账库位（留空使用默认库位）': 'Choose a posting location (leave blank for the default)',
    '已放行并完成入账': 'Released and posted',
    '请填写拒收原因': 'Enter the rejection reason',
    '外箱破损/客户拒收': 'Carton damaged / customer rejected',
    '已标记拒收，未入账': 'Marked rejected; not posted',
    '撤销后将冲回该批次已入账库存，是否继续？':
      'Voiding will reverse the posted stock of this batch. Continue?',
    '请填写撤销原因': 'Enter the void reason', '录入有误': 'Entry error',
    '入库单已撤销': 'Inbound order voided',
    '确认作废该出库单？': 'Void this outbound order?',
    '请填写作废原因': 'Enter the void reason', '客户取消': 'Customer cancelled',
    '出库单已作废': 'Outbound order voided',
    '暂无可选订单': 'No selectable orders',
    '请选择需要发运的明细': 'Select lines to ship',
    '发运单已建': 'Shipment draft created',
    '确认发运后将扣减库存，且不可撤销，是否继续？':
      'Confirming will deduct stock and cannot be undone. Continue?',
    '发运单已确认': 'Shipment confirmed',
    '确认取消该发运草稿？': 'Cancel this shipment draft?',
    '已取消': 'Cancelled',
    '没有可加入的有效明细': 'No valid lines to add',
    '先粘贴内容': 'Paste content first',

    /* 占位符 */
    '例如：本批共 20 箱': 'e.g. 20 cartons in this batch',
    '例如：粤B12345 / 司机姓名': 'e.g. 粤B12345 / driver name',
    '客户 PO 号': 'Customer PO#',
    '缺货部分待后续到货补发': 'Shortage to be shipped on the next arrival',
    '首批发运': 'First batch',
    'OOCL / CX / 顺丰': 'OOCL / CX / SF Express',
    'MSKU 4712 883': 'MSKU 4712 883',
    'BL-SHA-2026-0118': 'BL-SHA-2026-0118',
    'OOCL-HK-88921': 'OOCL-HK-88921',
    'OOCL1234567': 'OOCL1234567',
    'HK998877': 'HK998877',
    'EVER GIVEN 052W': 'EVER GIVEN 052W',
    'CX880': 'CX880',
    'Los Angeles': 'Los Angeles',
    '默认库位': 'Default location',

    /* 打印：标题 / 状态 / 标签 */
    '拣货单': 'Pick List', '装车单': 'Load Sheet', '装箱单': 'Packing List',
    '商品标签': 'Product Labels', '库位标签': 'Lot Labels',
    '增值作业单': 'Value-Added Work Order',
    '更换吊牌': 'Re-tag', '更换包装': 'Re-pack', '重贴箱唛': 'Relabel Carton',
    '开箱查验': 'Open-box Inspection', '不良品处理': 'Defect Handling',
    '处理中': 'In Progress', '待处理': 'Pending',
    '个库位': 'locations', '张': 'labels',
    '客户联': 'Customer Copy', '打印时间': 'Printed',
    '没有可打印的标签': 'No labels to print', '没有库位': 'No locations',
    '没有可打印的内容': 'Nothing to print',

    /* 打印：中英混排表头（整节点替换） */
    '下单日 / Order date': 'Order Date',
    '发运日 / Shipped': 'Shipped Date',
    '司机 / Driver': 'Driver',
    '主运单号 / B/L · AWB': 'Master B/L · AWB',
    '优先级 / Priority': 'Priority',
    '作业对象 / Target': 'Target',
    '供应商 / Supplier': 'Supplier',
    '净重 / N.W.(lbs)': 'N.W. (lbs)',
    '客户 / Consignee': 'Consignee',
    '客户 / Customer': 'Customer',
    '客户单号 / Customer PO#': 'Customer PO#',
    '封条号 / Seal': 'Seal No.',
    '承运商 / Carrier': 'Carrier',
    '总件数 / Total pcs': 'Total Pcs',
    '总件数 / Total units': 'Total Units',
    '总件数 / Units': 'Total Units',
    '总箱数 / Cartons': 'Total Cartons',
    '提单号 / B/L': 'B/L No.',
    '数量 / Qty': 'Qty',
    '服务 / Service': 'Service',
    '柜号 / Container': 'Container No.',
    '船名航次 / Vessel': 'Vessel / Voyage',
    '航班 / Flight': 'Flight No.',
    '卡车 / 挂车号': 'Truck / Trailer No.',
    '运输方式 / Mode': 'Mode',
    '目的地 / Dest': 'Destination',
    '目的地 / Destination': 'Destination',
    '贸易方式 / Trade mode': 'Trade Mode',
    '贸易条款 / Incoterm': 'Incoterm',
    '订单 / Order': 'Order',
    '订单数 / Orders': 'Orders',
    '行数 / Lines': 'Lines',
    '波次 / Batch': 'Batch',
    '要求交期 / Due': 'Due Date',
    '预提时间 / Pickup': 'Pickup Time',
    '状态 / Status': 'Status',
    '库位 Lot': 'Lot',
    '拣货人 Picker': 'Picker', '复核 Checker': 'Checker', '时间 Time': 'Time',

    /* 打印：作业说明 */
    '剪除旧吊牌，注意不要勾破面料': 'Remove old tags carefully; do not tear the fabric',
    '原样回装并封箱': 'Repack as-is and seal the carton',
    '在系统登记处理结果': 'Record the result in the system',
    '完成后在系统登记结果': 'Record the result in the system when done',
    '开箱取出货品': 'Open the carton and take out the goods',
    '按原折法回装，恢复原包装': 'Refold and restore the original packaging',
    '按客户指示执行': 'Follow the customer’s instructions',
    '按客户指示：返工 / 报废 / 退回': 'Per customer: rework / scrap / return',
    '按客户要求装新吊牌（位置、朝向一致）': 'Attach new tags per customer (same position and orientation)',
    '按客户要求贴新标签': 'Apply new labels per customer',
    '按抽样比例开箱': 'Open cartons per the sampling ratio',
    '按箱号找到货物，核对箱数': 'Locate by carton no. and verify the count',
    '检查外观、缝线、污渍': 'Check appearance, stitching and stains',
    '检查外观无污渍、无线头': 'Check for stains and loose threads',
    '登记不良数量与类型': 'Record defect quantity and type',
    '记录不良数量与类型': 'Record defect quantity and type',
    '隔离不良品，挂红牌': 'Isolate defects and hang a red tag',
    '贴回箱唛 / 封箱，箱外标注已处理': 'Reapply carton mark / seal; mark processed outside',
    '贴新箱唛，位置居中、不歪斜': 'Apply the new carton mark centered and straight',
    '核对新箱唛与订单一致': 'Verify the new mark matches the order',
    '核对箱号与件数': 'Verify carton no. and piece count',
    '核对颜色 / 尺码 / 数量': 'Verify color / size / quantity',
    '撕除或覆盖旧箱唛': 'Remove or cover the old carton mark',
    '拍照留证': 'Take photos for evidence',
    '（无特别指示，按标准流程执行）': '(No special instructions; follow the standard process)',
    '封箱并称重记录': 'Seal and record the weight',
    '更换新胶袋 / 新外箱': 'Use a new polybag / carton',
    '标签内容 = 条码/二维码 + SKU + 品名 + 颜色尺码 + 库位。':
      'Label content = barcode/QR + SKU + name + color/size + location.',
    '扫任意一个都能查到这批货在哪个库位、属于哪个客户、还剩多少。':
      'Scan any code to find the location, customer and remaining quantity of this batch.',
    '贴在货架横梁上。扫二维码 = 打开该库位的在库明细，':
      'Stick on the shelf beam. Scanning the QR opens the stock detail of this location;',
    '任何人不用问都能知道这一位放了什么。':
      'everyone can see what is stored here without asking.',
    '按库位顺序走，不要跳行。拣完在这一行打勾；':
      'Follow the location order; do not skip rows. Tick each row after picking;',
    '拣货单按库位顺序打印，拣完一行勾一行。':
      'The pick list is printed by location; tick each row as you finish it.',

    /* ---- 打印页补充：标题副标 / 表头 / 签字栏 ---- */
    'LOAD SHEET / 装车发运单': 'LOAD SHEET',
    'OUTBOUND ORDER / 出库单': 'OUTBOUND ORDER',
    'PUTAWAY LIST / 上架单': 'PUTAWAY LIST',
    'SHIPMENT / 装车发运单': 'SHIPMENT',
    'VALUE-ADDED WORK ORDER / 增值服务作业单': 'VALUE-ADDED WORK ORDER',
    'A 客户联 Customer copy': 'Customer copy',
    '合计 TOTAL': 'TOTAL', '合计 Total': 'TOTAL',
    '件数': 'Pcs', '行数': 'Lines', '中文品名': 'Chinese Name',
    '品名 / Item': 'Item', '品名 Item': 'Item', '颜色/尺码': 'Color/Size',
    '应拣 Qty': 'Picking Qty', '出库单 Order': 'Outbound Order',
    '订单号 Order': 'Order No.', '客户参考 Customer PO#': 'Customer PO#',
    '箱号 Carton': 'Carton No.', '申报品名 Description': 'Description',
    '数量 Pcs': 'Qty', '体积 CBM': 'CBM', '原产地 Origin': 'Origin',
    '完成 ✓': 'Done ✓', '上架 ✓': 'Putaway ✓', '核对 ✓': 'Check ✓',
    '完成数量 Done qty': 'Done Qty', '不良数量 Defect qty': 'Defect Qty',
    '不良类型 Defect type': 'Defect Type', '完工库位 Lot': 'Completion Lot',
    '作业步骤 / Steps': 'Steps', '结果登记 / Result': 'Result', '作业指示 / Instruction': 'Instruction',
    '步骤 Step': 'Steps', '备注 Remark': 'Remark',
    '开箱，取出货品': 'Open the carton and take out the goods',
    '封条号 SEAL NO.': 'Seal No.', '柜号 CONTAINER NO.': 'Container No.',
    '装车人 Loader': 'Loader', '仓库主管 Supervisor': 'Supervisor', '离场时间 Time': 'Departure Time',
    '作业人 Operator': 'Operator', '复核 Checker': 'Checker',
    '制单 Issued by': 'Issued by', '制单 Prepared by': 'Prepared by',
    '仓库 Warehouse': 'Warehouse', '签收 Received by': 'Received by',
    '日期 Date': 'Date', '仓库经手 Warehouse': 'Warehouse Handler',
    '仓库运营方 / Warehouse Operator': 'Warehouse Operator',
    '司机 Driver': 'Driver', '客户/收货 Received': 'Received by',
    '拣货人 Picker': 'Picker', '时间 Time': 'Time',
    '海运 Sea': 'Sea', '空运 Air': 'Air', '铁路 Rail': 'Rail', '陆运 Road': 'Road', '快递 Courier': 'Courier',
    '这张 ASN 没有明细': 'This ASN has no lines',
    '客户原文如上': 'Customer text as above',
    '找不到这张入库单': 'Inbound order not found',
    '找不到这张 ASN': 'ASN not found',
    '找不到这张工单': 'Work order not found',
    '找不到这个波次': 'Batch not found',

    /* ---- 打印页长说明（整句） ---- */
    '司机到场核对柜号、封条号与件数后再签字；封条号一旦撕毁需重新报关，务必现场确认。':
      'Check the container no., seal no. and piece count on site before signing; a broken seal requires re-customs clearance, so confirm on site.',
    '按库位顺序走，不要跳行。拣完在这一行打勾；数量不符不要自己改，先在扫码工作站登记差异再叫主管。':
      'Follow the location order and do not skip rows. Tick each row after picking; if the quantity does not match, do not change it yourself—record the discrepancy at the scan station and call the supervisor.',
    '未发数量为当前库存不足的部分；后续到货后可继续按本单发货，原订单不会自动作废。':
      'Unshipped qty is the part currently short of stock; it can be shipped from this order after the next arrival, and the original order is not auto-voided.',
    '每个 SKU 一张：收货点数时贴在这一批货的外箱/吊牌上，上架扫码就知道这批是哪个 ASN 来的。':
      'One label per SKU: stick it on the carton/tag during receiving; scanning at putaway shows which ASN this batch came from.',
    '箱号规则：优先按「外箱清单」的箱规拆箱；没有箱规资料的 SKU 按每行一箱展示，实际装箱后请在系统里补外箱条码。净重/体积按商品主数据的单件值累加。':
      'Carton rule: split by the carton spec in the packing list first; SKUs without spec are shown one carton per row. Add the carton barcode in the system after packing. N.W./CBM are summed from the item master per-unit values.',
    '装车时按「出库单 + SKU」逐项点件，点完打勾；本单为分批发运，未发数量仍保留在原出库单中。':
      'Count each item by outbound order + SKU at loading and tick when done; this is a partial shipment, and unshipped qty remains on the original outbound order.',
    '贴在货架横梁上。扫二维码 = 打开该库位的在库明细，任何人不用问都能知道这一位放了什么。':
      'Stick on the shelf beam. Scanning the QR opens the stock detail of this location, so anyone can see what is stored here without asking.',
    '作业前先核对外箱与工单对象是否一致；开箱作业时发现封条已破损，先拍照留证再动货。不良品必须进「不良库存」，不得直接混回良品。':
      'Before work, verify the carton matches the work order target; if the seal is broken during opening, take photos before moving goods. Defects must go to defect stock and must not be mixed back with good stock.',

    /* 库位 / 商品主数据页（旧界面硬编码中文，英文模式下会漏） */
    '打印全部库位标签': 'Print All Lot Labels',
    '批量新增': 'Batch Add', '新增库位': 'New Lot', '编辑库位': 'Edit Lot',
    '库位码': 'Lot Code', '库位名称': 'Lot Name', '暂无库位': 'No locations yet',
    '打印标签': 'Print Labels', '导出所选': 'Export Selected',

    /* V3 空状态与行状态（模板字符串里带标签的文本节点） */
    '暂无发运单。': 'No shipments yet.',
    '暂无待发运出库单。': 'No outbound orders awaiting shipment.',
    '未识别到有效数据行。': 'No valid data rows recognized.',
    '还没加行。': 'No lines added yet.',
    '未填费用': 'Fee not set', '计费中': 'Billing', '未匹配': 'Unmatched',
    '作废': 'Void', '全部匹配': 'All matched', '在库': 'On Hand',
    '差异': 'Diff', '处理': 'Action', '已加入': 'Added', '行明细': 'Line Items',
    '系统中暂无该颜色/尺码': 'This color/size is not in the system',
    '未找到该款式：': 'Style not found: ',
    '待入库': 'Pending', '已完成': 'Completed', '已作废': 'Void',
    '部分发出': 'Partially Shipped', '已发完': 'Shipped',
    '本单明细': 'Order Lines',
    '（已加入的行，提交前可改差异类型、库位和单行备注）': '(lines already added; diff type, location and per-line remark can still be edited before submitting)',
    /* 确认表 / 发运合并后的新文案 */
    '发运记录': 'Shipments', '本单确认（确认后入库）': 'Confirm this receipt (posts to stock)',
    '本单确认（确认后建出库单）': 'Confirm this outbound order',
    '确认入库': 'Confirm & Receive', '确认建单': 'Confirm', '返回修改': 'Back to Edit',
    '确认发运（扣减库存）': 'Confirm Shipment (deducts stock)',
    '✎ 改款名': '✎ Rename Style', '改颜色名': 'Rename color',
    '品名': 'Item', '尺码': 'Size', '数量': 'Qty', '差异': 'Diff',
    '到货日': 'Arrived', '默认库位': 'Default Lot', '柜号': 'Container No.',
    '贸易方式': 'Trade Mode', '仓储费 USD': 'Storage Fee USD',
    '客户参考号': 'Customer PO#', '要求发运日': 'Requested Ship Date',
    '目的地': 'Destination', '贸易条款': 'Incoterm',
    '发运日': 'Ship Date', '运输方式': 'Transport Mode', '柜号 / 封条': 'Container / Seal',
    '件数': 'Pcs', '明细 ›': 'Lines ›',
    '一次装车一条，含柜号、封条、运输方式': 'One record per truckload, with container, seal and transport mode',
    '确认后立即入账，行明细不能再改；要改请点「返回修改」。':
      'Stock is posted as soon as you confirm and lines can no longer be edited; click "Back to Edit" to change them.',
    '暂无发运记录。出库单行尾点「发运」就会生成一条。':
      'No shipments yet. Click "Ship" on an outbound order line to create one.',
    '请选择需要发运的明细': 'Select the lines to ship', '已发运：': 'Shipped: ',
    '批量新增': 'Batch Add', '取消': 'Cancel',
    '按到货批次建立入库单，确认后自动入账': 'Create an inbound order per arrival batch; stock posts after confirmation',
    '库存不足的行自动记为缺口；发运时在行尾点「发运」，填柜号、封条和运输方式':
      'Lines short of stock are recorded as shortage; at shipping time click "Ship" on the line and fill container, seal and transport mode',
    /* 出库单五态：备货待提 */
    '已备货待提': 'Packed', '备货': 'Pack', '撤销备货': 'Unpack',
    '已标记为已备货，等车来提': 'marked as packed, waiting for pickup',
    '已取消备货标记': 'packing mark cleared',
    '只有待发运或已备货的单可以改备货状态': 'Only orders awaiting shipment or packed can change packing status',

    /* 品牌 CLIENTS（最终收货方，挂在客户集团下） */
    '按柜号查货': 'Container Lookup', '柜号 CONTAINER#': 'CONTAINER#',
    '客户 Excel 直接「导入客户 Excel」上传，系统自动填进数量矩阵。': 'Upload the customer Excel with Import Customer Excel — the quantities are filled into the matrix automatically.',
    '客户下单，在<b>出库 → 出库单</b>建单，客户 Excel 用<b>导入客户 Excel</b> 上传自动填单。':
      'When the customer orders, raise it under <b>Outbound > Outbound orders</b>; upload the customer Excel with <b>Import Customer Excel</b>.',
    '也可用<b>导入客户 Excel</b> 上传客户文件，系统自动填矩阵。':
      'Or upload the customer file with <b>Import Customer Excel</b> to fill the matrix automatically.',
    '载入款式并在矩阵填数量，或用<b>导入客户 Excel</b> 上传客户文件；系统按款号、颜色、尺码匹配后直接填进矩阵。':
      'Load the style and fill the matrix, or upload the customer file with <b>Import Customer Excel</b>; rows are matched on style, color and size and written into the matrix.',
    '尚未添加明细：在矩阵里填数量，或导入客户 Excel 自动填矩阵。':
      'No lines yet: fill quantities in the matrix, or import the customer Excel to fill it automatically.',
    '导入客户订单时有些行认不出怎么办？': 'What if some rows cannot be recognised when importing a customer order?',
    '客户订单导入（上传 Excel）': 'IMPORT CUSTOMER ORDER (UPLOAD EXCEL)',
    '第 1 步：上传客户订单文件': 'STEP 1: UPLOAD THE CUSTOMER FILE',
    '一个文件对应一张出库单；表里给系统款号（SPU-1001）即可，颜色、尺码、数量按列读入，款号不用手打。也支持 .csv。':
      'One file is one outbound order. The sheet only needs the system style code (SPU-1001); color, size and quantity are read by column — no typing required. .csv works too.',
    '选择 Excel 文件': 'CHOOSE EXCEL FILE', '或粘贴表格内容': 'OR PASTE THE SHEET',
    '导入客户 Excel': 'IMPORT CUSTOMER EXCEL',
    '支持自定义表头，可识别款号 / Item / 品名、Color、Size、Qty 等字段':
      'Custom headers supported: style code / item / name, color, size, qty',
    '这个文件里没读到数据行': 'No data rows found in this file',
    '这个文件读不出来，另存为 .xlsx 或 .csv 再上传': 'Cannot read this file — save as .xlsx or .csv and upload again',
    '不支持老的 .xls 格式，请在 Excel 里另存为 .xlsx 再上传': 'Legacy .xls is not supported — save as .xlsx and upload again',
    '支持自定义表头，可识别 Item、品名、Color、Size、Qty 等字段':
      'Custom headers supported: item, name, color, size, qty',
    '查这个柜在哪 · 有哪些款': 'FIND CONTAINER',
    '查柜号': 'FIND CONTAINER',
    '输入柜号前几位即弹出可选柜号，也可整串手打': 'Type the first few characters to pick a container, or type the full number',
    '例如 MATU4608437，多个用逗号隔开': 'e.g. MATU4608437, comma separated for more',
    '柜号 · 多个用逗号隔开': 'CONTAINER# · COMMA SEPARATED',
    '款号 / 品名 / SKU': 'STYLE / NAME / SKU',
    '多个用逗号隔开': 'comma separated',
    '按柜号查：先看这些柜在哪个库位、还剩多少，再列柜里的款号；点一行把整款载入下方矩阵，柜号自动写进本单。':
      'By container: see where each one sits and how much is left, then list the styles inside. Click a row to load the whole style into the matrix; the container number is written into this order.',
    '客户报了柜号就先按柜号找货，再在柜里挑款；没有柜号就直接按款号检索库存。只能选已有库存的款号，查不到库存的款不能出库':
      'If the customer gave a container number, find stock by container first, then pick styles inside it. Without a container number, search stock by style. Only styles with stock on hand can ship.',
    '柜号': 'Container#', '可填多个，逗号隔开': 'comma separated, multiple allowed',
    '这些柜在哪': 'WHERE EACH CONTAINER IS', '柜里有哪些款': 'STYLES INSIDE THESE CONTAINERS',
    '载入此款 →': 'LOAD STYLE →', '柜号，可填多个（逗号隔开）': 'Container number(s), comma separated',
    '按柜号找款': 'FIND STYLES BY CONTAINER', '码数': 'SIZES', '库位未登记': 'LOT NOT SET',
    '点一行把整款载入下方矩阵': 'Click a row to load the whole style into the matrix',
    '按柜号找款': 'FIND STYLES BY CONTAINER',
    '柜号，可填多个（逗号隔开）': 'Container number(s), comma separated',
    '库位 · 通道/货位 · 件数 · 款数': 'LOT · AISLE/SPOT · PCS · STYLES',
    '这个柜在哪': 'WHERE THIS CONTAINER IS', '柜内款号': 'STYLES IN CONTAINER',
    '客户报柜号 → 这个柜在哪 → 柜里还有哪些款': 'Container number → where it sits → what is left inside',
    '只查在库的货；按批次收货的货归柜，历史未分批次的老库存不归柜。':
      'Only stock on hand is searched. Lots received with a container number are traceable; legacy stock without a lot is not.',
    '输入客户给的柜号，看这个柜现在在哪个库位、还剩哪些款。':
      'Enter the container number the customer gave you to see its locations and the styles still inside.',
    '来货批次': 'Batch', '款数': 'STYLES', '在库件数': 'ON HAND',
    '输入款号 / 颜色 过滤': 'Filter by style / color',
    '品牌': 'Clients', '品牌名称': 'Client Name', '品牌代码': 'Client Code',
    '品牌单号': 'Client PO#', '客户（集团）': 'Customer (Group)', '未发出库': 'Open Qty',
    '＋ 新建品牌': '＋ New Client', '新建品牌': 'New Client', '编辑品牌': 'Edit Client',
    '品牌 / 编号 / 联系人': 'Client / Code / Contact',
    '最终收货的品牌，挂在客户（集团）之下；出库单选品牌与品牌单号':
      'Final receiving brand under a customer group; pick client and client PO on outbound orders',
    '请选择所属客户（集团）': 'Select the customer (group)',
    '品牌名称必填': 'Client name is required',
    '请先选择客户（集团），品牌要挂在该集团下': 'Select the customer (group) first; a client belongs to it',
    '品牌资料已更新': 'Client updated', '已新建品牌：': 'Client created: ',
    '— 选择客户（集团）—': '— Select customer (group) —',
    '— 不指定 —': '— None —',

    /* 客户主数据页（新增） */
    '客户': 'Customers', '客户名称': 'Customer Name', '联系人': 'Contact', '电话': 'Phone',
    '邮箱': 'Email', '地址': 'Address', '编号': 'Code', '合作中': 'Active', '已停用': 'Inactive',
    '＋ 新建客户': '＋ New Customer', '新建客户': 'New Customer', '编辑客户': 'Edit Customer',
    '编辑资料': 'Edit Profile', '保存': 'Save',
    '名称 / 编号 / 联系人 / 电话': 'Name / Code / Contact / Phone',
    '客户资料在这里维护；入库、出库时的客户下拉就取自这里':
      'Maintain customer profiles here; the customer dropdowns in inbound and outbound read from this list',
    '该客户在库（按 SKU 汇总）': 'On hand for this customer (by SKU)',
    'SKU 数': 'SKUs', '在库件数': 'On-hand pcs', '该客户暂无在库商品': 'No stock on hand for this customer',
    '编辑商品 · ': 'Edit SKU · ',
    '编辑商品': 'Edit SKU',
    '新增 SKU': 'New SKU',
    '款号': 'Style No.',
    '款名 *': 'Style name *',
    '款名': 'Style name',
    '款式级（同一款号下所有 SKU 一起改）': 'Style level (applies to every SKU of this style)',
    '这个 SKU': 'This SKU',
    '颜色（逗号分隔）': 'Colors (comma-separated)',
    '尺码（逗号分隔）': 'Sizes (comma-separated)',
    '保存并载入': 'Save & load',
    '保存后矩阵里就有颜色×尺码，直接填数量': 'After saving, the color × size grid appears; just fill quantities',
    '填了数量的格子就算这一单的明细，不用再单独加行': 'Every cell with a quantity becomes a line item — no separate "add line" step',
    '可以手输款号或品名搜索，也可以直接新建一个款': 'Type a style no. or product name to search, or create a new style here',
    '可以手输款号或品名搜索库存，也可以直接新建一个款': 'Search stock by style no. or product name, or create a new style here',
    '可以手输款号或品名搜索库存': 'Search stock by style no. or product name',
    '可以手输款号或品名搜索': 'Search by style no. or product name',
    '入库库位': 'Put-away location',
    '移库数量': 'Move qty',
    '移到库位': 'To location',
    '从库位': 'From location',
    '不改库位就留 0': 'Leave 0 to skip moving',
    '移库只在「从」「到」不同且数量>0 时执行': 'Move runs only when From ≠ To and qty > 0',
    '净重 (lbs)': 'Net weight (lbs)',
    '体积 CBM': 'Volume CBM',
    '申报名称': 'Declared name',
    '原产地': 'Origin',
    'HS 编码': 'HS code',
    '条码': 'Barcode',
    'SKU 在这里改：品名、颜色、尺码、条码、报关信息、安全库存、库位都能改': 'Edit SKUs here: name, color, size, barcode, customs data, safety stock and location are all editable',
    '包含停用': 'Include inactive',
    '- 只看在售 -': '- Active only -',
    '含停用': 'With inactive',
    '可用': 'Available',
    '安全库存': 'Safety stock',
    '停用': 'Deactivate',
    '启用': 'Activate',
    '已停用': 'Inactive',
    '在场': 'On hand',
    '库存数量': 'On hand',
    '客户 / 款式': 'Customer / Style',
    '款号 / 品名 / SKU，例如 SPU-1001 或 卫衣': 'Style no. / name / SKU, e.g. SPU-1001 or hoodie',
    'SKU / 品名 / 条码 / HS': 'SKU / name / barcode / HS',
    '客户资料 · ': 'Customer · ',
    '客户名称必填': 'Customer name is required', '客户资料已更新': 'Customer profile updated',
    '已新建客户：': 'Customer created: ',
    '例如：小明贸易 / North Peak Apparel': 'e.g. North Peak Apparel',
    '张三': 'Amy Chan',
    '例如：粤B12345 / 司机姓名': 'e.g. B12345 / driver name',
    'e.g. 粤B12345 / driver name': 'e.g. B12345 / driver name', '香港九龙…': 'Kowloon, Hong Kong…',

    /* 就地新建（入库/出库抽屉） */
    '＋ 新建款号': '＋ New Style', '＋ 加颜色': '＋ Add Color', '＋ 新建': '＋ New',
    '新建款号：款名，例如「加绒连帽卫衣」': 'New style: name, e.g. "Fleece Hoodie"',
    '颜色，多个用逗号分隔，例如：黑 Black,灰 Grey': 'Colors, comma separated, e.g. Black,Grey',
    '尺码，多个用逗号分隔': 'Sizes, comma separated',
    '新增颜色名称，例如：藏青 Navy': 'New color name, e.g. Navy',
    '新建客户：请输入客户名称（必填）': 'New customer: enter customer name (required)',
    '联系人／电话（可留空，用逗号分隔）': 'Contact / phone (optional, comma separated)',
    '已新建款号 ': 'Style created: ', '已新增颜色：': 'Colors added: ',
    '新建失败': 'Create failed', '新增失败': 'Add failed', '保存失败': 'Save failed',
    '请先填写款号，再点击「载入款式」': 'Enter a style code first, then click "Load Style"',
    '，填数量即可入库': ', enter quantities to receive',

    /* 回收站 / 导出筛选 / 收货地址 / 低库存（本轮新增） */
    '回收站': 'Recycle bin',
    '删除客户或库位时只做标记，单据与历史记录不受影响。恢复到列表后即可继续选用；单据本身请使用「作废」，不进入回收站。':
      'Deleting a customer or location only marks the record; documents and history stay intact. Restored records return to the lists immediately. Documents themselves are voided, not recycled.',
    '类型': 'Type', '名称': 'Name', '删除时间': 'Deleted at', '恢复': 'Restore',
    '回收站为空。': 'The recycle bin is empty.',
    '已恢复': 'Restored', '恢复失败': 'Restore failed',
    '恢复该记录？恢复后立即出现在对应的下拉与列表中。':
      'Restore this record? It returns to the dropdowns and lists immediately.',
    '起始日期': 'From', '结束日期': 'To', '留空为全部': 'Blank for all',
    '日期按单据业务日期过滤（出库单按下单日、入库单按到货日、流水按发生日）；条件会写入文件头并在导出记录中留档。':
      'Dates filter on business dates: order date for outbound, arrival date for inbound, posting date for movements. The conditions are written into the file header and kept in Export history.',
    '收货地址': 'Ship to', '收货联系人': 'Contact', '联系电话': 'Phone',
    '低于安全库存': 'Below safety stock',
    '按商品安全库存比对，含多个库位合计': 'Compared with item safety stock, all locations combined',
    '在<b>系统 → 回收站</b>点<b>恢复</b>即可，历史单据不受影响。':
      'Open System → Recycle bin and click Restore; historical documents are unaffected.',

    /* 移库 / 导出增强 / 引导（本轮新增） */
    '移库': 'Stock transfer',
    '同一 SKU 从一个库位整批或多批移到另一个库位': 'Move part or all of a SKU from one location to another',
    '勾选要移动的库存行，填目标库位后执行。移库写两条流水（出 / 进），批次归属与库存合计不变，可在下方或「库存 → 库存流水」核对。':
      'Tick the stock rows to move, pick a target location and run. Each move writes two movements (out / in); batch ownership and total stock stay unchanged.',
    '目标库位': 'Target location', '执行移库': 'Run transfer', '数量默认整行；同一行可以只移一部分，移完在目标库位新增一行。':
      'Quantity defaults to the whole row; moving part of it leaves the remainder behind.',
    '移动数量': 'Move qty', '近 30 天移库记录': 'Transfers in the last 30 days',
    '近 30 天没有移库动作。': 'No transfers in the last 30 days.',
    '按流水核对，最新在上': 'From movements, newest first',
    '移入': 'In', '移出': 'Out',
    '格式': 'Format', '视图': 'View', '月份': 'Month', '导出字段': 'Columns',
    '默认全选，取消勾选即不导出该列': 'All selected by default',
    '汇总': 'Summary', '明细': 'Detail', '已完成': 'Done', '生成中': 'Running',
    '汇总视图': 'Summary view',
    '排队中': 'Queued', '失败': 'Failed', '生成后出现': 'Available when done',
    '仓储费、月度结算按月份出；留空取当月': 'Used by storage billing and monthly settlement',
    '导出在后台生成，记录列表里可直接下载；生成期间状态显示「排队中 / 生成中」，完成后变为「已完成」。CSV 与 Excel 都由文件头记录导出类型、条件、条数、操作人与时间，便于归档核对。':
      'Exports run in the background; download from the list once finished. The file header records type, filters, row count, operator and time.',
    '下载错误行报告': 'Download error report', '错误行报告': 'Error report',
    'Excel row': 'Excel row', 'Reason': 'Reason', 'Candidates': 'Candidates',
    '第一次用：四步跑通一票货': 'First time: run one shipment end to end',
    '知道了': 'Got it',
    '建客户与款号': 'Create customers and styles',
    '货到建入库单': 'Receive the cargo',
    '客户下单建出库单': 'Take the customer order',
    '发运并结算': 'Ship and settle',
    '常用操作': 'Shortcuts',

    "快捷区间": "Quick ranges",
    "今天": "Today",
    "昨天": "Yesterday",
    "近 7 天": "Last 7 days",
    "近 30 天": "Last 30 days",
    "本月": "This month",
    "上月": "Last month",
    "本年": "This year",
    "不限": "Any",
    "供应商": "Supplier",
    "毛重": "Gross weight",
    "体积": "Volume",
    "实收箱数": "Cartons received",
    "外箱长": "Carton L",
    "外箱宽": "Carton W",
    "外箱高": "Carton H",
    "每箱尺寸": "Carton size",
    "提单号": "B/L no.",
    "来货批次号": "Inbound batch no.",
    "实际板数": "Actual pallets",
    "系统估算": "System estimate",
    "未填": "Not entered",
    "已分配": "Allocated",
    "行已选": "row(s) selected",
    "导出记录": "Export history",
    "使用指南": "User guide",
    "下载导入模板 CSV": "Download import template (CSV)",
    "将识别结果加入明细": "Add matched lines",
    "海运整柜 FCL": "FCL",
    "海运拼箱 LCL": "LCL",
    "卡车整车 FTL": "FTL",
    "卡车零担 LTL": "LTL",
    "① 选款": "① Select style",
    '＋ 加入此款': '＋ Add this style',
    '每箱件数': 'Pcs per carton',
    '构建': 'Build',
    '默认 24 件一箱、各码可混装；改这里全单箱数立刻重算': 'Defaults to 24 pcs per carton, sizes mixed; change it and cartons recalculate for the whole order',
    '从本单移除这个款': 'Remove this style from the order',
    '改动会写进款档案，本单箱数立即重算': 'Changes are saved to the style record and cartons recalculate at once',
    '件/箱': 'pcs/ctn',
    "② 数量明细": "② Quantities",
    "③ 实收到货": "3 Actual receipt",
    "④ 托盘与板数": "4 Pallets",
    "按现场实测填写：箱数、外箱尺寸（英寸）、毛重（磅）": "Fill measured values: cartons, carton size (in), gross weight (lb)",
    "按箱数 × 长 × 宽 × 高自动算": "Calculated from cartons x L x W x H",
    "按商品主数据推算，仅供参考": "Derived from item master, for reference only",
    "按实际打板数填写；留空取系统建议": "Enter the actual pallet count; leave blank to use the suggestion",
    "默认取发票号，可按客户习惯改": "Invoice no. by default, editable",
    "板规 48 × 40 英寸，装载高度可改；按款合并打板": "Pallet 48 x 40 in, load height adjustable; pallets consolidated by style",
    "按款与库位查看在库量；供应商与到货日按来货批次筛选": "On-hand by style and location; filter by supplier and arrival date",
    "整票实称，例如 2860": "Whole shipment weight, e.g. 2860",
    "例如 116": "e.g. 116",
    "例如 11.8": "e.g. 11.8",
    "例如 15.7": "e.g. 15.7",
    "例如 23.6": "e.g. 23.6",
    "例如：加绒连帽卫衣": "e.g. Fleece hoodie",
    "例如：TX 8842 / Trailer 5517 · J. Smith": "e.g. TX 8842 / Trailer 5517 · J. Smith",
    "例：缺箱 2 件，待下批补发；外箱受潮，已拍照存档": "e.g. 2 pcs short, to follow; carton damp, photo on file",
    "留空自动生成，例如 SPU-2001": "Leave blank to auto-generate, e.g. SPU-2001",
    "这笔仓储费的说明，例如 1 个 40HQ 一次性预收": "Billing note, e.g. one 40HQ prepaid",
    "箱规待补 · 本单仅有件数，无箱数与重量": "Carton data missing - this document has pieces only",
    "批次到货": "Batch arrival",
    "— 不指定 / 未建档 —": "— Not specified —",
    "SKU / 品名": "SKU / Item",
    "「待客户确认」「已拒收」的差异行只登记数量，不进可用库存；客户确认后在入库单点「放行」。": "Pending / rejected variance lines only record quantities, never available stock; release them from the inbound document once the customer confirms.",
    "：主数据 → 客户 / 商品，款号按「款 × 颜色 × 尺码」一次建成矩阵。": ": Master data > Customers / Items; a style becomes a color x size matrix at once.",
    "：入库 → 入库单 → 新建入库单，按实收数量填矩阵，提交即入账。": ": Inbound > Inbound documents > New; fill actual quantities, submit to post.",
    "：出库 → 出库单 → 新建出库单，客户 Excel 可用「粘贴导入」。": ": Outbound > Outbound orders > New; paste the customer Excel when needed.",
    "：出库单行尾「发运」登记柜号，确认后扣库存；批次出清后在结算核对仓储费。": ": Use Ship at the end of the order lane, confirm to deduct stock, then reconcile storage billing.",
    /* 来货差异口径（A 实收入账 + 待确认不入账） */
    '明细行「处理」为「已入库」时按实收数量入账；「待客户确认」「已拒收」只登记差异，不占用可用库存，确认后在入库单里放行或拒收。':
      'Lines marked Received post at the actual quantity. Pending customer confirmation or Rejected lines record the variance only and never occupy available stock; release or reject them from the inbound order once confirmed.',
    '差异按实收入账：只有「已入库」行计入库存；「待客户确认」「已拒收」只登记数量与差异类型，不占用可用库存，客户确认后在该入库单点「放行」或「拒收」。':
      'Variances post at the actual quantity: only Received lines enter stock. Pending or Rejected lines record quantity and variance type without occupying available stock; release or reject them from the inbound order once the customer confirms.',
    '到货数量与客户单据不一致，按哪个数量入账？':
      'Which quantity is posted when the arrival differs from the customer document?',
    '按实收数量入账：实到多少记多少，差异填「短装 / 多装 / 破箱 / 颜色不符 / 尺码不符」，系统不按票面数量虚增库存。':
      'The actual received quantity is posted. Record the variance as short, over, damaged, wrong color or wrong size; the system never inflates stock to the documented quantity.',
    '待客户确认的货算不算可用库存？':
      'Does goods pending customer confirmation count as available stock?',
    '不算。该类行只登记，不进入可用库存，也不会被出库单占用；客户确认后放行才入账，拒收则结束该行。':
      'No. Such lines are recorded only, never enter available stock and cannot be allocated to outbound orders. Release posts them once confirmed; reject closes the line.',

    /* 库位 / 扫码 / 结算补充 */
    '库位码随便起：A-01、C区-3架-2层、COLD-01 都行；改名会把在库、流水、盘点记录一起迁过去，不会断历史。':
      'Code freely: A-01, C-3-2, COLD-01 all work. Renaming migrates stock, movements and stocktake records, so history stays intact.',
    '开始扫码': 'Start Scan',
    '点「开始扫码」拉出摄像头，把吊牌条码横向铺满框里（框是扁长条，专门照吊牌做的）；没有摄像头就直接输条码回车。':
      'Click "Start Scan" to open the camera and fill the wide frame with the hangtag barcode (the frame is a long strip made for hangtags). No camera? Type the barcode and press Enter.',
    '本批共 20 箱，按批次一次性计收仓储费': '20 cartons in this batch; storage is charged once per batch',
    '本批共 20 箱': '20 cartons in this batch',
    '按订单建单，库存不足的行自动记为缺口，待补货后发运': 'Create per order; lines with insufficient stock are recorded as shortage and shipped after replenishment',
    '例如：缺箱 2 件待下次补发；外箱受潮已拍照': 'e.g. 2 cartons short, to be shipped next time; carton damp, photos taken',

    /* —— 专业化文案（2026-12 改版） —— */
    '今日作业总览：加急单 → 待发运 → 待确认差异': 'Today: urgent first → to ship → diff to confirm',
    '一张 Invoice 对应一个批次；确认入库即计入库存并生成来货批次':
      'One invoice = one lot; confirming the receipt posts stock and opens the lot',
    '库存不足的行记入缺口，不阻断建单；发运在行尾登记柜号、封条与运输方式':
      'Short lines are recorded as shortage without blocking the order; shipping is logged per line with container, seal and mode',
    '客户出库前的作业要求；未完成工单随本批发运前完成':
      'Customer work required before dispatch; open tickets are completed before this shipment',
    'SKU 主数据维护：品名、颜色、尺码、条码、报关信息、安全库存与库位':
      'SKU master data: description, color, size, barcode, customs, safety stock and location',
    '客户档案主数据；入库、出库的客户下拉取自此处':
      'Customer master data; the customer dropdown on receipts and orders reads from here',
    '供货方档案；单据保存建档时的名称与联系方式，改档不影响历史单据':
      'Vendor master data; documents keep the name and contact captured at creation',
    '一张供应商 Invoice 对应一个批次；可追溯该批的库位分布、出库与库存动作':
      'One vendor invoice = one lot; trace its locations, shipments and stock movements',
    '同一款不同批次分列；出库按批次指定发货': 'Styles split by lot; lots are chosen per dispatch',
    '办公室作业流程与口径；可打印张贴': 'Standard office workflow and rules; printable',
    '一张发运单对应一次装车；支持订单分批发运': 'One shipment = one truck load; partial shipment supported',
    '在库分布': 'Where it sits', '同款可跨库位、跨批次存放，此处仅列本批次': 'A style may span locations and lots; this lot only',
    '出库去向': 'Shipment history', '库存动作记录': 'Stock movements',
    '装箱规格': 'Carton spec', '本 SKU': 'This SKU',
    '款式级（同款号下全部 SKU 一并修改）': 'Style level (applies to all SKUs of the style)',
    '请先输入款号，再载入款式': 'Enter a style code first, then load it',
    '尚未添加明细：在矩阵中填写数量后加入明细，或使用粘贴导入。':
      'No lines yet: enter quantities in the matrix and add them, or paste from Excel',
    '尚未添加明细。': 'No lines yet.',
    '本批次已全部出清。': 'This lot is fully depleted.',
    '暂无出库记录。': 'No shipments yet.',
    '暂无库存动作记录。': 'No stock movements yet.',
    '该客户当前无在库商品': 'No stock on hand for this customer',
    '输入款号或品名检索，也可就地新建款号': 'Search by style code or description, or create one here',
    '输入款号或品名检索库存，也可就地新建款号': 'Search on-hand stock by style code or description, or create a style here',
    '保存后即生成颜色 × 尺码矩阵': 'Colors × sizes matrix is created on save',
    '填写数量的格子计入本单明细': 'Cells with quantities become order lines',
    '自动计算，可手改': 'Calculated automatically, editable',
    '初始数量大于 0 时按一次入库处理，计入所选库位并写入库存流水。':
      'An opening quantity above 0 is posted as a receipt into the selected location and written to the stock ledger',
    '解析结果先行预览（发票号、船名航次、柜号、各款箱数与重量尺码），确认后建单并入账。':
      'Review the parsed result (invoice, vessel/voyage, container, cartons, weights, sizes) before posting',
    '逐行登记客户实收数量，余量自动计为待收。': 'Record received quantities per line; the balance stays pending',
    '确认后本批货计入上述库位。': 'Confirmed: the batch is posted to the locations above.',
    '确认后按上述库位扣减库存并生成出库单。': 'Confirmed: stock is deducted from those locations and the order is created.',
    '颜色按填报原样保留，系统不作推断': 'Colors are kept exactly as entered; the system does not infer them',
    '第 1 步：粘贴 Excel 明细': 'Step 1: paste the Excel lines',
    '批次由人工指定，默认取最早到货批次；客户指定厂号等情形在此改选。库存不足部分计入未发，不影响本张发运单确认。':
      'Lots are picked manually, earliest by default; change it here when the customer specifies a factory. Shortages stay unshipped and do not block this shipment.',
    '待确认差异行': 'Diff lines to confirm',
    '加急未完结': 'Urgent open', '加急 + 特急订单': 'Urgent + critical orders',
    '调整优先级': 'Priority', '加急 / 特急订单在列表与工作台置顶': 'Urgent and critical orders sort to the top',
    '优先级已更新': 'Priority updated',
    '按实际打板数填，可不用系统建议': 'Enter the pallets actually built; the suggestion is optional',
    '普通': 'Normal',
    '由历史入库单自动建档': 'Auto-created from historical inbound orders',
    '历史单据自动补批次': 'Batch backfilled from historical documents',
    '不良品转出': 'Defect transfer-out',
    '整箱入库': 'Full-carton inbound',
    '期初库存导入': 'Opening stock import',
    '外箱': 'Carton',
    '已停止': 'Stopped'
  };

  /* ---- 第三批：模板插值片段与次要提示（静态门禁补齐） ---- */
  Object.assign(CN, {
    '待认领': 'Pending claim', '作业中': 'In progress',
    '系统建议': 'Suggested', '板：': 'pallets:', '箱，': 'cartons,',
    '″，每板约': '", approx.', '箱（48 × 40 ×': 'cartons (48 × 40 ×',
    '板：按商品主数据的箱规估算，共': 'Pallets: estimated from the master carton spec; total',
    '箱': 'cartons', '已填': 'Filled', '行 · 共': 'lines · total',
    '箱 · 毛重': 'ctns · gross wt.', '按商品主数据汇总': 'Aggregated from product master data',
    '行 · 实收': 'lines · received', '板（装载高度': 'pallets (load height',
    '1|含停用': '1|Include inactive', '编辑商品 ·': 'Edit product ·',
    '客户资料 ·': 'Customer profile ·', '批': 'batch',
    '编辑供应商': 'Edit vendor', '批次追溯 ·': 'Lot traceability ·',
    '期初库存导入（老系统余额转进来）': 'Opening stock import (balance carried over from the legacy system)',
    '请先粘贴数据': 'Please paste data first',
    '没有解析到有效行，格式是：款号, 批次号, 库位, 数量': 'No valid rows parsed. Format: Style, Batch No., Lot, Qty',
    '已导入': 'Imported', '行': 'rows',
    '起': 'From', '止': 'To', '全部数据': 'All data',
    '该数据类型只有明细': 'This data type has detail rows only',
    '已生成': 'Generated', '行）': 'rows)',
    '生成失败：': 'Generation failed:', '未知原因': 'Unknown reason',
    '数据量较大，仍在后台生成，可稍后在导出记录下载': 'Large dataset; generation continues in the background. Download it later from export history.',
    '先选目标库位': 'Select a target location first',
    '先勾选要移动的库存行': 'Select stock rows to move first',
    '移动数量超过在库：': 'Move quantity exceeds on-hand:',
    '没有需要移动的行（目标库位可能与原库位相同）': 'No rows to move (the target location may be identical to the source)',
    '移动': 'Move', '行到': 'rows to', '已移动': 'Moved', '件到': 'pcs to',
    '移库失败': 'Stock move failed',
    '已提交生成，完成后自动下载': 'Generation submitted; it downloads automatically when complete',
    '导出失败': 'Export failed',
    '改款名：当前「': 'Rename style: current "',
    '款名已改为：': 'Style renamed to:', '改名失败': 'Rename failed',
    '改颜色：当前「': 'Change color: current "',
    '颜色已改为：': 'Color changed to:',
    '解析失败': 'Parse failed', '请先解析': 'Please parse first',
    '已建入库单': 'Inbound order created', '，共': ', total',
    '建单失败': 'Order creation failed',
    '收货已登记': 'Receipt registered', '登记失败': 'Registration failed',
    '已保存：': 'Saved:',
    '要放货就得选库位': 'Select a location to put away stock',
    '新建款要填款名': 'A style name is required for a new style',
    '已停用：': 'Deactivated:', '已启用：': 'Activated:', '操作失败': 'Operation failed',
    '供应商名称必填': 'Vendor name is required',
    '供应商已更新': 'Vendor updated', '已新建供应商：': 'Vendor created:',
    '新供应商名称（来货的厂）': 'New vendor name (shipping factory)',
    '档案已创建并选中：': 'Profile created and selected:',
    '系统里没有「': 'Not found in system: "',
    '」，已打开新建款号，填好点保存即可': '". A new style is open; fill it in and save.',
    '款名必填': 'Style name is required',
    '已新建款号': 'Style created',
    '，在矩阵里填数量即可': '; enter quantities in the matrix',
    '请先在矩阵里填数量': 'Enter quantities in the matrix first',
    '请选择客户': 'Please select a customer',
    '实收箱数 / 毛重': 'Received cartons / gross weight',
    '箱 ·': 'ctns ·', '入账件数': 'Booked pcs',
    '按箱规推算': 'Estimated from carton spec', '板 ·': 'pallets ·',
    '来货批次': 'Inbound lot', '（自动用单号）': '(defaults to document no.)',
    '本单明细 · 确认入库': 'Order details · Confirm inbound',
    '本单明细 · 确认出库': 'Order details · Confirm outbound',
    '提交失败': 'Submission failed', '更新失败': 'Update failed',
    '注意：这批货还有': 'Note: this shipment still has',
    '项增值服务没做完': 'value-added services pending',
    '先读取粘贴内容': 'Read the pasted content first',
    '已生成错误报告': 'Error report generated', '生成报告失败': 'Report generation failed',
    '批次库存': 'Lot inventory', '帮助': 'Help', '操作手册': 'User guide'
  });

  /* ---- 第四批：后端硬编码备注 / 导入表头 / 尺码单位 / 演示纯中文 ---- */
  Object.assign(CN, {
    '新规格建档': 'New specification created',
    '扫码新建': 'Created by scan',
    '厂商吊牌原码': 'Vendor tag original code',
    '没选 ASN': 'No ASN selected',
    '连帽卫衣': 'Hoodie',
    '服装': 'Apparel',
    '货号': 'Style No.', '色': 'Color', '规格': 'Spec', '码': 'Size',
    '中': 'M', '中码': 'M', '大': 'L', '大码': 'L', '小': 'S', '小码': 'S',
    '加大': 'XL', '特大': 'XXL', '均码': 'One Size', '均': 'One Size',
    '条': 'pcs', '个': 'pcs', '包': 'pack', '套': 'set', '台': 'unit',
    '箱体破损待确认': 'Carton damaged, pending confirmation',
    '已拍照留证，客户同意按短装': 'Photos on file; customer accepts short shipment'
  });

  /* ---- 第二批：列表页与抽屉的全量补齐（供应商、库位、不良品、导出、批次、移库） ---- */
  Object.assign(CN, {
    /* 供应商 */
    '新建供应商': 'New Vendor', '＋ 新建供应商': '+ New Vendor',
    '供应商名称': 'Vendor name', '供应商名称 *': 'Vendor name *',
    '简称 / 别名': 'Short name / alias', '付款条件': 'Payment terms',
    '例如：North Peak Garment Factory': 'e.g. North Peak Garment Factory',
    '留空自动生成': 'Leave blank to auto-generate',
    '客户习惯叫法': 'Name customers use', '张三 / Mr. Wong': 'e.g. Mr. Wong',
    'T/T 30 天': 'T/T 30 days', '工厂地址': 'Factory address',
    '擅长品类 / 交期习惯': 'Product strengths / lead-time notes',
    '已停用（不影响历史单据）': 'Inactive (history unaffected)',
    '国家 / 地区': 'Country / Region',

    /* 库位 */
    '新增库位 New location': 'Add Lot', '库位码 Lot code': 'Lot code',
    '描述（中文）': 'Description (Chinese)',
    '一次加一批（每行一个：库位码,描述）': 'Add many at once (one per line: code, description)',
    '批量保存': 'Save All',
    '例如 C-01 / C区-3架-2层 / COLD-01': 'e.g. C-01 / C3-R2-B2 / COLD-01',
    '例如 C区 第1排': 'e.g. Zone C Row 1',
    'C-01,C区 第1排\nC-02,C区 第2排\nD-01,D区 第1排': 'C-01,Zone C Row 1\nC-02,Zone C Row 2\nD-01,Zone D Row 1',
    '库位码可自定义，如 A-01、C-3-2、COLD-01；改名时在库、流水与盘点记录同步迁移，历史记录保持连续。':
      'Lot codes are free-form, e.g. A-01, C-3-2, COLD-01. Renaming a location moves stock, movement and stocktake records with it, so history stays continuous.',
    '不良品暂存区': 'Defect holding', '冻结测试区': 'Freeze test zone',
    '改名目标区': 'Rename target zone',

    /* 不良品 */
    '登记不良品': 'Log Defect', '＋ 登记不良品': '+ Log Defect',
    '不良类型 *': 'Defect type *', '从哪个库位扣 *': 'Deduct from location *',
    '放进哪个不良位 *': 'Move to defect location *',
    '原因 / 现场情况': 'Cause / what was found',
    '来源单（可空）': 'Source document (optional)',
    '登记会同时做两件事：从这个库位扣掉': 'Logging a defect does two things at once: it deducts',
    '，并把货记进不良位台账。扣不动就报错，不会出现「台账有货、库存没动」。':
      ' good stock from that location and books the goods into the defect ledger. If stock is short it returns an error, so the ledger never shows goods the stock never moved.',
    '良品库存': 'good stock',
    '扫码或输入款号': 'Scan or type a SKU',
    '例如：换吊牌时发现袖口破洞': 'e.g. torn cuff found while re-tagging',
    'Outbound / 入库单 / 工单号，例如 SO-0001': 'Outbound order / ASN / ticket no., e.g. SO-0001',
    '断码/短码': 'Missing sizes', '色差': 'Color shading', '线头/脱线': 'Loose thread / seam',
    '外箱破损': 'Carton damage', '污渍': 'Stain', '破洞': 'Hole',
    'DEF-01（不良品暂存区，自动建）': 'DEF-01 (defect holding area, created automatically)',
    'DEF-01 · 不良品暂存区': 'DEF-01 · Defect holding',
    '登记': 'Log', '不良品库': 'Defect stock', '不良类型': 'Defect type',
    '不良品从良品库存扣出来、单独放不良位；来源、批次、供应商都记着，处理有据可查':
      'Defective goods are deducted from good stock and held in a separate defect location, with source, lot and vendor recorded for traceability.',
    '来源': 'Source', '供应商 / 批次': 'Vendor / Lot', '从哪来 → 放哪': 'From → To',
    '增值工单': 'VA ticket', '未记录': 'Not recorded', '已扣良品': 'Deducted',
    '手工登记': 'Manual entry',

    /* 用户角色 */
    'Operator（出入库）': 'Operator (inbound / outbound)',
    'Admin（全部）': 'Admin (full access)',
    'Finance（只查看+导出）': 'Finance (view and export only)',

    /* 增值服务 */
    'Re-tag 换吊牌': 'Re-tag', 'Re-pack 换包装': 'Re-pack',
    'Relabel carton 重贴箱唛': 'Relabel carton', 'Open-box check 开箱查验': 'Open-box check',
    'Defect handling 不良品处理': 'Defect handling',
    'Carton 箱': 'Carton', 'Pallet 托盘': 'Pallet',

    /* 导出 */
    '新建导出': 'New Export', '＋ 新建导出': '+ New Export',
    '选择数据、字段与格式，后台生成': 'Choose data, columns and format; generated in the background',
    '数据类型': 'Data type', '款号 / SKU': 'Style / SKU',
    '生成并下载': 'Generate & Download', '货品检验记录': 'QC records',
    '月度结算（按月）': 'Monthly settlement (by month)',
    'CSV（UTF-8，Excel 可打开）': 'CSV (UTF-8, opens in Excel)',
    'Excel 工作簿（.xlsx）': 'Excel workbook (.xlsx)',
    '仓储费（按月）': 'Storage fees (by month)',
    '库存（库位明细）': 'Stock (by location)',
    '文件名': 'File name', '生成人': 'Requested by', '生成时间': 'Generated at',
    '下载': 'Download', '库位 A-01': 'Lot A-01',
    'Export history · CSV / Excel 生成后可下载': 'Export history · CSV and Excel files ready to download',

    /* 单据建单与详情 */
    '例：18300 San Jose Ave, City of Industry, CA 91748': 'e.g. 18300 San Jose Ave, City of Industry, CA 91748',
    '例：Jennifer Wu': 'e.g. Jennifer Wu', '例：626-555-0134': 'e.g. 626-555-0134',
    '例如 306': 'e.g. 306', '例如 19': 'e.g. 19', '例如 15': 'e.g. 15', '例如 9': 'e.g. 9',
    '整票实称，例如 5708': 'Weigh the whole shipment, e.g. 5708',
    '新款名（选新建时填）': 'New style name (when creating)', '初始数量': 'Opening qty',
    '＋ 新建一个款': '+ New Style',
    '⇪ Excel 导单': '⇪ Import Excel', '⬆ 期初库存导入': '⬆ Opening Balance Import',

    /* 列表页 */
    '📦 批次库存': '📦 Stock by Batch', '🎫 来货批次': '🎫 Lots',
    '批次号': 'Lot no.', '已出': 'Shipped out', '未建档': 'Not on file',
    '批次号 / 发票号 / 柜号 / 供应商': 'Lot / Invoice / Container / Vendor',
    '款号 / 批次号 / 库位': 'Style / Lot / Lot',
    '时间': 'Time', '方向': 'Direction', '操作人': 'Operator',
    '选择目标库位': 'Select target location',
    'Stock transfer · 同一 SKU 从一个库位整批或多批移到另一个库位':
      'Stock transfer · move a SKU from one location to another',
    'Recycle bin · 已删除的客户与库位': 'Recycle bin · deleted customers and locations',
    '点击「开始扫码」调用摄像头，将吊牌条码横向置于取景框内；未接摄像头时可直接输入条码后回车查询。':
      'Click Start Scan to use the camera and hold the hangtag barcode horizontally inside the frame. Without a camera, type the barcode and press Enter.'
    ,  /* 打印单据上的中英合排标签 */
  '来货批次 / Lot': 'Lot', '实收箱数 / Cartons': 'Cartons', '每箱尺寸 / Ctns (in)': 'Ctns (in)',
  '毛重 / Gross wt': 'Gross wt', '体积 / Volume': 'Volume', '车牌 / Plate': 'Plate',
  '批次': 'Batch', '批次 Lot': 'Batch', '件数': 'Pcs', '上架 ✓': 'Putaway ✓', '备注': 'Remark', '颜色/尺码': 'Color/Size', '品名 / Item': 'Item', '库位': 'Lot', '品名': 'Item', '颜色尺码': 'Color/Size',
  '标签内容 = 条码/二维码 + SKU + 品名 + 颜色尺码 + 库位。扫任意一个都能查到这批货在哪个库位、属于哪个客户、还剩多少。':
    'Each label carries a barcode / QR plus SKU, item, color and size, and location. Scan any one to see where the goods sit, which customer owns them and how many remain.',
    '暂无导出记录。点击「新建导出」，选择数据类型后生成。':
    'No exports yet. Click New Export, pick a data type and generate one.',
  '历史/未分批次': 'Legacy / unassigned', '下单日 from':'Order date from','下单日':'Order date','到货日':'Arrival date','发运日':'Ship date',
  /* ---- V4 收尾补漏（wms.js 残留提示） ---- */
  '全部': 'All',
  '本月有数据的客户数': 'Customers with data this month',
  '完工作业单': 'Completed Work Order',
  '作业结果 / 备注': 'Work result / Remark',
  '例如：换好吊牌 20 件，其中 1 件袖口有污渍': 'e.g., 20 pcs re-tagged; 1 pcs has a cuff stain',
  '未分类': 'Unclassified',
  '增值作业发现': 'Value-added service finding',
  '先勾选商品': 'Select items first',
  '先勾选库位': 'Select locations first',
  '先勾选波次': 'Select waves first',
  '一次最多打印 5 个波次': 'You can print up to 5 waves at once',
  '相机组件没加载出来，请刷新页面或直接输条码': 'Camera component failed to load. Refresh the page or enter the barcode manually.',
  '对准吊牌条码，横向铺满框': 'Align the hangtag barcode and fill the frame horizontally',
  '摄像头打不开（可能没授权或被占用），可直接输条码': 'Camera unavailable (permission denied or in use). You can enter the barcode manually.',
  '这台设备没有可用的手电': 'No flashlight is available on this device',
  '这台设备不支持手电': 'This device does not support a flashlight',
  '识别照片中…': 'Recognizing photo…',
  '这张图里没认出条码，靠近一点、让条码占满画面重拍': 'No barcode recognized. Move closer so the barcode fills the frame, then retake.',
  '吊牌上扫出来的一串数字，如 01887782250101': 'The number scanned from the hangtag, e.g. 01887782250101',
  '手工': 'Manual',
  '库位码不能为空': 'Lot code is required',
  '库位已更新': 'Lot updated',
  '库位已新增': 'Lot added',
  '先粘一行一个库位': 'Paste one location code per line',
  '没解析出库位码': 'No location codes could be parsed',
  '删除库位': 'Delete Lot',
  '库位已删除': 'Lot deleted',
  '先输入或扫一个吊牌条码': 'Enter or scan a hangtag barcode first',
  '已解绑': 'Unbound',
  '不良品已登记，良品库存已扣': 'Defective item registered; good stock deducted',
  '登记会同时做两件事：从这个库位扣掉': 'This action does two things at once: deduct from this location',
  '，并把货记进不良位台账。扣不动就报错，不会出现「台账有货、库存没动」。': 'and record the goods in the defective-location ledger. If the deduction fails, an error is shown; the ledger will never show stock that was not deducted.',
  /* ---- 结算 / 增值作业 / 扫码 残留 ---- */
  '发运批次：': 'Shipment lot:',
  '按批次人工指定': 'Manual lot selection',
  '（默认取最早到货批次，可改选）': '(defaults to the earliest arrival lot; editable)',
  '重新计算': 'Recalculate',
  '本页': 'This page',
  '不含任何金额': 'contains no monetary amounts',
  '：只出在库件数/体积/净重与作业量，费率由财务自己乘。': ': only on-hand units, volume, net weight and activity counts are shown; finance applies the rate.',
  '口径说明：': 'Notes:',
  '期末在库': 'Closing units',
  '=该月最后一次快照（没有快照则用当前库存）；': '= the last snapshot of the month (current stock if no snapshot exists);',
  '日均在库': 'Avg. daily on hand',
  '=该月每日快照的平均值，所以系统跑得越久这个数越准；': '= the average of daily snapshots in the month; the longer the system runs, the more accurate this figure;',
  '该月每日快照的平均值，': 'the average of daily snapshots in the month,',
  '所以系统跑得越久这个数越准；': 'the longer the system runs, the more accurate this figure;',
  '作业量': 'Activity volume',
  '=按流水时间统计，入库/出库单数按单据号去重。': '= counted by transaction time; inbound and outbound document counts are deduplicated by document number.',
  '期末在库 Units': 'Closing Units',
  '日均在库 Avg/day': 'Avg. Daily On Hand',
  '本月入库 Inbound': 'Inbound This Month',
  '本月出库 Outbound': 'Outbound This Month',
  '净重 N.W.': 'Net Weight (N.W.)',
  '货主 Customer': 'Customer',
  'lbs（期末）': 'lbs (closing)',
  '其中不良数量（可空）': 'Defective quantity (optional)',
  '作业后货放在哪个库位': 'Lot where goods are placed after the work',
  '不良品从哪个库位扣 / 放进哪个不良位': 'Deduct from which location / place into which defect location',
  '填了不良数量并从库位扣货，系统会同步扣掉良品库存、把货记在不良位台账上，来源挂这张工单号——不会出现「换了包装、出了库，但不良品没记录」。': 'When a defective quantity is entered and stock is deducted from a location, good stock is reduced accordingly and the goods are recorded in the defect ledger, linked to this work order. This prevents a situation where packaging is changed and goods ship, but the defect is not recorded.',
  '标记完工': 'Mark Complete',
  '扫码看货': 'Scan to view',
  '吊牌条码横向铺满框内 · 框是扁长条': 'Fill the frame horizontally with the hangtag barcode · the frame is a wide strip',
  '正在打开摄像头…': 'Opening camera…',
  '手电': 'Flashlight',
  '用照片识别': 'Recognize from photo',
  '还没有绑定厂商码': 'No vendor code bound yet',
  '绑定': 'Bind',
  '未扣库存': 'Stock not deducted',
  /* ---- V3 工作台 / 入库 / 出库 / 移库 / 帮助页 残留 ---- */
  '3 至 5 年': '3–5 years',
  '一票货从进仓到出清，按下面的顺序操作。不相邻的步骤可以分别由不同的人执行。': 'Follow the sequence below from receiving to clearance. Non-adjacent steps may be performed by different people.',
  '一行一件货：': 'One item per row:',
  '上架，回到入库单把库位改为实际货位。': 'Put the goods away, then return to the inbound order and set the location to the actual shelf.',
  '业务时区': 'Business time zone',
  '主运单号': 'Master waybill no.',
  '也可就地新建款号': ', or create a new style on the spot',
  '产品概述': 'Product Overview',
  '仓储费金额由人工填写，系统不做计费规则推算。': 'Storage fees are entered manually; the system does not derive billing rules.',
  '件）': ' pcs)',
  '件 · 当前': ' pcs · current',
  '件待确认': 'pcs pending confirmation',
  '体积按箱数 × 外箱长宽高自动推算，可手改': 'Volume is estimated automatically from carton count × outer L/W/H and can be edited',
  '作业人': 'Assignee',
  '作业流程': 'Workflow',
  '作业范围': 'Scope',
  '使用要点': 'Key Points',
  '使用限制': 'Limitations',
  '入库 → 入库单': 'Inbound → Inbound Order',
  '入账': 'Posted',
  '（其余待确认）': '(rest pending confirmation)',
  '出库 → 出库单': 'Outbound → Outbound Order',
  '出库单行尾点': 'At the end of an outbound order line, click',
  '功能': 'Function',
  '功能模块': 'Module',
  '单 ·': 'orders ·',
  '单据': 'Documents',
  '单据与库存流水保存 3 至 5 年，容量按 5 年设计（约 500 万行），期内不自动清理': 'Documents and inventory transactions are retained for 3–5 years; capacity is designed for 5 years (~5 million rows) and is not auto-deleted during the period.',
  '单据与库存流水在系统内保存 3 至 5 年，期内不自动清理。需要留档或交给客户、财务的数据，按下表位置导出。': 'Documents and inventory transactions are kept in the system for 3–5 years and are not auto-deleted. For archiving or data handed to customers or finance, export from the locations below.',
  '另有': 'Additional',
  '可导出内容': 'Exportable content',
  '在': 'In',
  '在库明细': 'On-hand details',
  '完成': 'Complete',
  '客户下单，在': 'When a customer places an order, go to',
  '客户与库位删除后可在': 'After customers and locations are deleted, they can be restored in',
  '客户（可选，便于按客户查批次）': 'Customer (optional; helps filter lots by customer)',
  '导出位置': 'Export location',
  '封条': 'Seal no.',
  '工单': 'Work order',
  '已删除': 'deleted',
  '已绑定': 'Bound',
  '常见问题': 'FAQ',
  '库位（在库': 'Lot (on hand ',
  '库位留空时入默认库位。 同一批次号会归到同一个批次，重复导入会再叠加一次，导之前先核对。': 'if the location is blank, the default location is used. The same lot number is grouped into one lot; importing again adds to the existing count, so verify before importing.',
  '库位里还有货会被拦下来。': 'It will be blocked if stock remains.',
  '库存 → 库存查询': 'Inventory → Inventory Query',
  '库存、库存流水、出库单、入库单、检验记录、不良品、仓储费、月度结算': 'Inventory, inventory transactions, outbound orders, inbound orders, inspection records, defective goods, storage fees, monthly settlement',
  '开始导入': 'Start Import',
  '开工单。': 'to create a work order.',
  '当前没有在库数量，无法移库。': 'No on-hand quantity available; transfer is not possible.',
  '当月仓储费明细': 'Current-month storage fee details',
  '恢复；单据不提供删除，只能作废，作废不回滚已确认的库存。': 'restore. Documents cannot be deleted; they can only be voided, and voiding does not roll back confirmed stock.',
  '所属客户': 'Customer',
  '批次出清后在': 'After the lot is cleared, go to',
  '操作指引': 'Instructions',
  '收柜入库至批次出清': 'From container receipt to lot clearance',
  '改款名': 'Rename Style',
  '数据导出与留存': 'Data Export & Retention',
  '数据留存': 'Data Retention',
  '数据量很大时导出在后台生成，可继续做别的事，完成后到「结算 → 导出记录」下载。': 'For very large datasets, exports are generated in the background; you may continue other work and download from “Settlement → Export Records” when ready.',
  '新增': 'Added',
  '方式': 'Method',
  '无匹配款号。可点击「＋ 新建款号」现场建档。': 'No matching style. Click “+ New Style” to create one on the spot.',
  '无批次': 'No lot',
  '最早的批次（系统按到货日先扣）': 'Earliest lot (system deducts by arrival date first)',
  '有换吊牌、换包装等作业，先在': 'For hang-tag, repackaging and similar work, first go to',
  '服务': 'Service',
  '本单明细（': 'Order details (',
  '核对仓储费。': 'to review storage fees.',
  '模块': 'Module',
  '用途': 'Purpose',
  '登记柜号、封条与运输方式，确认后扣库存。': 'record the container no., seal and transport method; stock is deducted after confirmation.',
  '短装（挂未发）': 'Short shipment (pending)',
  '码 · 在库合计': 'sizes · On-hand total',
  '移库在「从」「到」不同且数量大于 0 时执行；仅改资料时无需填写移库数量。': 'Transfer runs only when “From” and “To” differ and the quantity is greater than 0; no transfer quantity is required when only editing details.',
  '管理员、操作员、财务': 'Administrator, Operator, Finance',
  '粘贴区': 'Paste area',
  '系统 → 回收站': 'System → Recycle Bin',
  '经手': 'Operator',
  '结果：': 'Result:',
  '结算 → 仓储费结算': 'Settlement → Storage Fee Settlement',
  '结算 → 导出记录': 'Settlement → Export Records',
  '航班': 'Flight no.',
  '色 ×': 'colors ×',
  '行有差异': 'lines with discrepancies',
  '计量单位': 'Unit of measure',
  '该类型无固定字段。': 'This type has no fixed fields.',
  '说明': 'Description',
  '财务为只读，可查看与导出，不能修改单据': 'Finance is read-only: can view and export, but cannot modify documents',
  '账号角色': 'Account roles',
  '货到仓，在': 'When goods arrive, go to',
  '跳过已存在': 'skipped existing',
  '输入款号或品名检索': 'Search by style code or name',
  '这张单还有': 'This order still has',
  '里建立客户与款号。': ', create customers and styles.',
  '项增值服务没完成，发运前先确认做完，否则客户收到的不是他要的样子。': 'value-added service(s) not completed. Confirm completion before shipping; otherwise the customer will not receive the expected result.',
  '项目': 'Item',
  '核对箱号': 'Verify carton no.',
  /* ---- V4 矩阵 / 板数 / 小节副标题补漏 ---- */
  '件': 'pcs',
  '建议': 'Suggested',
  '系统建议': 'System suggestion',
  '实际板数 / 装载高度': 'Actual pallets / Loading height',
  '板 · 装载高度': 'pallets · loading height',
  '未分批次': 'No lot',
  '下单日 从': 'Ordered from', '到货日 从': 'Arrived from', '发运日 从': 'Ship date from',
  '下单日': 'Order date', '到货日': 'Arrival date', '发运日': 'Ship date',
  '一张 Invoice 对应一个批次；确认入库即计入库存并生成来货批次':
    'One invoice per lot; confirming inbound posts stock and creates the receiving lot',
  '库存不足的行记入缺口，不阻断建单；发运在行尾登记柜号、封条与运输方式':
    'Lines that exceed on-hand are recorded as shortages and do not block the order; container, seal and mode are entered at the line end when shipping',
  '一张发运单对应一次装车；支持订单分批发运': 'One shipment per truck load; orders may ship in batches',
  '一张发运单对应一次装车发运': 'One shipment per truck load',
  '客户档案主数据；入库、出库的客户下拉取自此处':
    'Customer master data; inbound and outbound customer lists come from here',
  '已加入新颜色/尺码，已填数量保留': 'Colors/sizes added; entered quantities kept',
  '款号已存在，只追加颜色/尺码': 'Style exists, so only new colors/sizes are added',
  '尚未选箱': 'No cartons selected yet',
  '已到达': 'Arrived',
  '拆吊牌 Remove hangtag': 'Remove hangtag',
  '填入箱规': 'Set PCS/CTN',
  '④ 按箱看货': '④ Pick by carton',
  '按箱看货': 'Pick by carton',
  '看清这批货在哪个柜、哪个批次、哪个库位、箱里还剩多少；整箱勾上，拆箱改数量，剩余留在原箱': 'See which container, lot and location each carton sits in and how much is left; tick a carton to take it whole, edit the qty to split it, the rest stays in the carton',
  '没有可发的箱级库存：这批货入库时没有按箱登记，或已全部出清。': 'No shippable carton stock: this cargo was received without carton-level records, or it has all been shipped.',
  '入库单里填了「实收箱数」但没记箱号时，请按库位出库（上方矩阵）。': 'If the inbound order only recorded a carton count without carton numbers, pick by location using the matrix above.',
  '先填这款的每箱件数（PCS/CTN）': 'Enter PCS/CTN for this style first',
  '换衣架 Change hanger': 'Change hanger',
  '拆衣架 Remove hanger': 'Remove hanger',
  '其他 Other': 'Other',
  '换吊牌 Re-tag': 'Re-tag',
  '换包装 Re-pack': 'Re-pack',
  '重贴箱唛 Relabel': 'Relabel carton',
  '开箱查验 Open-box': 'Open-box check',
  '不良品处理 Defect': 'Defect handling',
  '延迟': 'Delayed',
  '改预计到货': 'Update ETA',
  '在途': 'In transit',
  '运输状态': 'Transit status',
  '预计到货': 'ETA',
  '标记延迟': 'Mark delayed',
  '延迟原因 *': 'Delay reason *',
  '新的预计到货日 *': 'New ETA *',
  '保存延迟': 'Save delay',
  '延迟原因和新的预计到货日都要填': 'Delay reason and new ETA are both required',
  '标记失败': 'Update failed',
  '已标记到达': 'Marked as arrived',
  '已记为延迟': 'Recorded as delayed',
  '运输轨迹': 'Transit history',
  '每次改状态都留痕': 'Every status change is logged',
  '原因 / 预计到货': 'Reason / ETA',
  '操作人': 'By',
  '按箱取货': 'Picked by carton',
  '这单从哪几个箱里拿的货：箱号、柜号、批次、库位都在这': 'Which cartons this order was picked from: box no., container, lot and location',
  '箱号': 'Carton no.',
  '柜号': 'Container',
  '批次': 'Batch',
  '库位': 'Lot',
  '取货': 'Picked',
  '库位 / 箱号': 'Lot / carton',
  '先勾选要取的箱': 'Tick the cartons to pick first',
  '没找到这个箱号：': 'Carton not found: ',
  '这些箱里的款不在当前矩阵里，先载入对应款号': 'These cartons hold a style that is not in the matrix yet — load that style first',
  '把选中的箱填进数量矩阵': 'Apply selected cartons to the quantity matrix',
  '扫箱号 / 输入箱号，回车定位': 'Scan or type a carton no., press Enter',
  '整箱勾上=整箱取走；只取一部分就改「本次取」，剩下的继续留在原箱':
    'Tick a carton to take it whole; lower “Pick qty” to split and the rest stays in the carton',
  '全部批次': 'All lots',
  '全部库位': 'All locations',
  '全部柜号': 'All containers',
  '箱内可用': 'In carton',
  '本次取': 'Pick qty',
  '刷新': 'Refresh',
  '按件数 ÷ 单箱件数自动算，可手改': 'Auto from qty ÷ PCS/CTN, editable',
  '按件数 ÷ 单箱件数自动推算，仅供参考，可手改': 'Auto from qty ÷ PCS/CTN, reference only, editable',
  '款档案还没填单箱件数（PCS/CTN），箱数请按实际填': 'No PCS/CTN on the style yet — enter the carton count manually',
  "请填写客户名称": "Customer name is required",
  "请填写必填项": "Fill in the required fields",
  "请填姓名": "Name is required",
  "请填批次号": "Lot number is required",
  "请填到货日": "Arrival date is required",
  "请填发运日": "Ship date is required",
  "请选择库位": "Select a location",
  "请选择供应商，或就地新建一个": "Select a supplier, or create one here",
  "请选择运输方式": "Select a shipping method",
  "请选择退货商品": "Select the item to return",
  "请先登录": "Please sign in first",
  "请先登录再打印": "Please sign in before printing",
  "请先选择商品": "Select items first",
  "请先选择订单": "Select an order first",
  "请先分配库存": "Allocate stock first",
  "请先完成拣货": "Finish picking first",
  "请先填写条码": "Enter a barcode first",
  "数量必须大于 0": "Quantity must be greater than 0",
  "数量必须是整数": "Quantity must be a whole number",
  "数量必须是不小于 0 的整数": "Quantity must be a whole number, 0 or more",
  "类型错误": "Invalid type",
  "请求格式错误": "Malformed request",
  "记录不存在": "Record not found",
  "记录已存在": "Record already exists",
  "接口不存在": "Endpoint not found",
  "客户不存在": "Customer not found",
  "款式不存在": "Style not found",
  "商品不存在": "Item not found",
  "订单不存在": "Order not found",
  "发运单不存在": "Shipment not found",
  "装车单不存在": "Load not found",
  "盘点单不存在": "Count sheet not found",
  "波次不存在": "Wave not found",
  "增值工单不存在": "Value-added job not found",
  "入库单不存在": "Inbound order not found",
  "找不到这个供应商": "Supplier not found",
  "找不到这个批次": "Lot not found",
  "找不到这个账号": "Account not found",
  "找不到库位": "Lot not found",
  "找不到指定库位": "Lot not found",
  "没有可分配的库存": "No stock available to allocate",
  "没有可导入的行": "No rows to import",
  "没解析出数据行": "No data rows parsed",
  "至少要有一行数量大于 0": "At least one line must have a quantity above 0",
  "至少要有一行数量大于 0 的明细": "At least one line must have a quantity above 0",
  "至少要有一行明细": "Add at least one line",
  "至少要有 0 以上的数量": "Enter a quantity above 0",
  "请至少填写一行数量大于 0 的明细": "Enter at least one line with a quantity above 0",
  "请至少填写一行质检数量": "Enter at least one inspected quantity",
  "至少要留一个库位": "At least one location must remain",
  "至少要留一个启用中的管理员，不能停用/降级最后一个": "Keep at least one active administrator",
  "不能停用或降级自己的账号": "You cannot deactivate or demote your own account",
  "只有管理员可以做这个操作": "Only an administrator can do this",
  "只有管理员可以修改商品": "Only an administrator can edit items",
  "只有管理员可以新增商品": "Only an administrator can add items",
  "只有管理员可以删除商品": "Only an administrator can delete items",
  "只有管理员可以调整库存": "Only an administrator can adjust stock",
  "财务账号只能查看和导出，不能修改或出入库": "Finance accounts are read-only and can export",
  "账号或密码错误": "Wrong account or password",
  "原密码不对": "Current password is incorrect",
  "密码至少 6 位": "Password must be at least 6 characters",
  "这个账号已被停用，请找管理员": "This account is disabled — contact an administrator",
  "服务器出了点问题，请重试；如果一直这样请联系管理员": "Something went wrong on the server — please retry",
  "库存操作失败，请稍后重试或联系管理员": "Stock update failed — please retry shortly",
  "该订单已锁定，不能再操作": "This order is locked",
  "该入库单已关闭，不能再操作": "This inbound order is closed",
  "该库位正在盘点中，暂时不能出入库": "This location is being counted and is locked",
  "该客户名下还有库存，不能删除": "This customer still holds stock and cannot be deleted",
  "已确认的发运单不能改": "A confirmed shipment cannot be changed",
  "只有草稿发运单能取消；已确认的请用「补发」或冲销处理": "Only draft shipments can be cancelled",
  "这张发运单没有可发的数量": "This shipment has nothing to ship",
  "这张单已经发过货，不能作废": "Part of this order has shipped and it cannot be voided",
  "这批货已经发出 {qty} 件，不能再作废整单": "Part of this batch has shipped and the order cannot be voided",
  "这张发运单一件库存都取不到（全部不足），请先补货或改小数量再确认": "No stock could be taken for this shipment — restock or reduce the quantities",
  "订单行已不存在（可能被改动），请刷新后重新选择": "Order lines changed — refresh and select again",
  "这个 SKU 不在本次盘点范围内": "This SKU is not in the count scope",
  "这个客户的批次号 {no} 已存在，请换一个号": "This lot number already exists for the customer — use another one",
  "库存没有变化（{qty}），未生成调整记录": "Stock unchanged ({qty}); no adjustment recorded",
  "安全库存必须是数字": "Safety stock must be a number",
  "实际库存必须是不小于 0 的整数": "Actual stock must be a whole number, 0 or more",
  "条码已被其他商品使用": "This barcode is already used by another item",
  "条码 {code} 已绑定到其他商品": "Barcode {code} is bound to another item",
  "这是商品条码（{code}），请先在商品管理里把它绑定到某个 SKU": "This is an item barcode ({code}) — bind it to a SKU first",
  "别名和 SKU 都要填": "Alias and SKU are both required",
  "SKU 和商品名称必填": "SKU and item name are required",
  "一次最多生成 300 个规格": "Up to 300 variants per run",
  "优先级无效，请选择普通、加急或特急": "Invalid priority — choose Standard, Urgent or Critical",
  "角色只能是管理员、操作员或财务": "Role must be Admin, Operator or Finance",
  "请填登录账号（字母/数字，3 位以上）": "Account must be 3+ letters or digits",
  "密码已修改，请用新密码重新登录": "Password changed — sign in again",
  "已重置": "Reset",
  "登记不良数量前，工单必须先绑定 SKU": "Bind a SKU to the job before logging defective qty",
  "不良品记录已处理": "Defective record resolved",
  "条目不存在": "Record not found",
  "服务器错误": "Server error",
  "当前版本仅支持电脑端": "This version is desktop only",
  "请使用电脑端访问": "Please use a desktop browser",
  "先选一个客户": "Select a customer first",
  "先选一个供应商": "Select a supplier first",
  "先勾选 ASN": "Select ASNs first",
  "先填 SKU 和数量": "Enter SKU and quantity first",
  "找不到这个 SKU": "SKU not found",
  "请先选择 xlsx 文件": "Choose an xlsx file first",
  "款号已存在，只追加颜色/尺码，已填数量保留": "Style already exists — only new colors/sizes are added, entered quantities are kept",
  "追加失败": "Add failed",
  '保存后即生成颜色 × 尺码矩阵；款号已存在时只追加新的颜色/尺码，已填数量保留':
    'Saving builds the color × size matrix; if the style code already exists, only new colors/sizes are added and entered quantities are kept',
  });

  /* ---------------- 参数化句子规则（整节点匹配） ---------------- */
  var RULES = [
    /* 操作反馈提示（toast / confirm） */
    [new RegExp("^结算数据已生成 · (.+)（([\\d,]+) 行）$"), function (m) { return 'Settlement data generated · ' + m[1] + ' (' + m[2] + ' rows)'; }],
    [new RegExp("^Batching complete · (.+)（(\\d+) 单超出上限，留到下一波）$"), function (m) { return 'Batching complete · ' + m[1] + ' (' + m[2] + ' orders over the limit, moved to the next wave)'; }],
    [new RegExp("^新增 ([\\d,]+) 个库位$"), function (m) { return m[1] + ' locations added'; }],
    [new RegExp("^新增 ([\\d,]+) 个库位，跳过已存在 ([\\d,]+)$"), function (m) { return m[1] + ' locations added, ' + m[2] + ' already existed'; }],
    [new RegExp("^库位 (.+) 已删除$"), function (m) { return 'Lot ' + m[1] + ' deleted'; }],
    [new RegExp("^已绑定 (.+)$"), function (m) { return 'Bound ' + m[1]; }],
    [new RegExp("^已导入 ([\\d,]+) 行$"), function (m) { return m[1] + ' rows imported'; }],
    [new RegExp("^已生成 (.+)（([\\d,]+) 行）$"), function (m) { return 'Generated ' + m[1] + ' (' + m[2] + ' rows)'; }],
    [new RegExp("^生成失败：(.+)$"), function (m) { return 'Generation failed: ' + m[1]; }],
    [new RegExp("^已生成错误报告 (.+)（([\\d,]+) 行）$"), function (m) { return 'Error report generated: ' + m[1] + ' (' + m[2] + ' rows)'; }],
    [new RegExp("^移动数量超过在库：(.+)$"), function (m) { return 'Move exceeds on hand: ' + m[1]; }],
    [new RegExp("^已移动 ([\\d,]+) 件到 (.+)$"), function (m) { return 'Moved ' + m[1] + ' pcs to ' + m[2]; }],
    [new RegExp("^款名已改为：(.+)$"), function (m) { return 'Style name updated: ' + m[1]; }],
    [new RegExp("^颜色已改为：(.+)$"), function (m) { return 'Color updated: ' + m[1]; }],
    [new RegExp("^已建入库单 (.+)，共 ([\\d,]+) 件$"), function (m) { return 'Inbound order ' + m[1] + ' created, ' + m[2] + ' pcs'; }],
    [new RegExp("^已保存：(.+)$"), function (m) { return 'Saved: ' + m[1]; }],
    [new RegExp("^已新增 SKU：(.+)$"), function (m) { return 'SKU added: ' + m[1]; }],
    [new RegExp("^已新增颜色：(.+)$"), function (m) { return 'Color added: ' + m[1]; }],
    [new RegExp("^已停用：(.+)$"), function (m) { return 'Disabled: ' + m[1]; }],
    [new RegExp("^已启用：(.+)$"), function (m) { return 'Enabled: ' + m[1]; }],
    [new RegExp("^已新建供应商：(.+)$"), function (m) { return 'Supplier created: ' + m[1]; }],
    [new RegExp("^已新建客户：(.+)$"), function (m) { return 'Customer created: ' + m[1]; }],
    [new RegExp("^系统里没有「(.+)」，已打开新建款号，填好点保存即可$"), function (m) { return 'Not in the system: \"' + m[1] + '\" — the new style form is open, fill it in and save'; }],
    [new RegExp("^已新建款号 (.+)，在矩阵里填数量即可$"), function (m) { return 'Style created: ' + m[1] + ' — enter quantities in the matrix'; }],
    [new RegExp("^已新建款号 (.+)，填数量即可入库$"), function (m) { return 'Style created: ' + m[1] + ' — enter quantities to receive it'; }],
    [new RegExp("^已加入 ([\\d,]+) 行明细$"), function (m) { return m[1] + ' lines added'; }],
    [new RegExp("^本单已加入 (\\d+) 个款$"), function (m) { return m[1] + ' style(s) on this order'; }],
    [new RegExp("^本单已加入 (\\d+) 个款(.*)$"), function (m) { return m[1] + ' style(s) on this order'; }],
    [new RegExp("^再输入另一个款号点「＋ 加入此款」就能接着加，已填数量不会丢$"), function () { return 'Enter another style code and click + Add this style to keep adding — entered quantities are kept'; }],
    [new RegExp("^(.+)：([\\d,]+) 件 ÷\\s*$"), function (m) { return m[1] + ': ' + m[2] + ' pcs ÷ '; }],
    [new RegExp("^按「件数 ÷ 每箱件数」向上取整、各款相加（同款各色码混装）：共 ([\\d,]+) 箱，可手改$"), function (m) { return 'Cartons = pcs ÷ pcs-per-carton, rounded up per style (colors and sizes mixed): ' + m[1] + ' carton(s), editable'; }],
    [new RegExp("^(.+)（(\\d+) 色混装）：([\\d,]+) 件 ÷ ([\\d,]+) 件/箱 = (\\d+) 箱$"), function (m) { return m[1] + ' (' + m[2] + ' colors mixed): ' + m[3] + ' pcs ÷ ' + m[4] + ' pcs/ctn = ' + m[5] + ' cartons'; }],
    [new RegExp("^(.+?)：([\\d,]+) 件 ÷ ([\\d,]+) 件/箱 = (\\d+) 箱$"), function (m) { return m[1] + ': ' + m[2] + ' pcs ÷ ' + m[3] + ' pcs/ctn = ' + m[4] + ' cartons'; }],
    [new RegExp("^参考：按 ([\\d,]+) 件 ÷ 每箱 24 件（各色码混装）≈ (\\d+) 箱；实收箱数以现场清点为准$"), function (m) { return 'Reference: ' + m[1] + ' pcs ÷ 24 pcs/ctn (mixed) ≈ ' + m[2] + ' cartons; enter the actual count'; }],
    [new RegExp("^填入数量后按每箱件数自动算箱数，也可直接填实际箱数$"), function () { return 'Cartons are worked out from pcs per carton once quantities are entered, or type the actual carton count'; }],
    [new RegExp("^([\\d,]+) 件 ÷\\s*$"), function (m) { return m[1] + ' pcs ÷ '; }],
    [new RegExp("^\\s*件/箱 = (\\d+) 箱$"), function (m) { return ' pcs/ctn = ' + m[1] + ' carton(s)'; }],
    [new RegExp("^已把 (\\d+) 件/箱写进款档案，箱数已重算$"), function (m) { return 'Saved ' + m[1] + ' pcs/ctn to the style record — cartons recalculated'; }],
    [new RegExp("^已从本单移除 (.+)$"), function (m) { return 'Removed ' + m[1] + ' from this order'; }],
    [new RegExp("^已发运：(.+)$"), function (m) { return 'Shipped: ' + m[1]; }],
    [new RegExp("^注意：这批货还有 (\\d+) 项增值服务没做完$"), function (m) { return 'Note: ' + m[1] + ' value-added jobs on this shipment are still open'; }],
    [new RegExp("^档案已创建并选中：(.+)$"), function (m) { return 'Record created and selected: ' + m[1]; }],
    /* 出库矩阵每格的「在库 N」及其带库位后缀的写法 */
    [/^按各款单箱件数自动推算 ([\d,]+) 箱$/, function (m) { return 'Auto: ' + m[1] + ' cartons from PCS/CTN'; }],
    [/^按各款单箱件数自动推算 ([\d,]+) 箱，另有 (\d+) 个款未填箱规、未计入$/, function (m) { return 'Auto: ' + m[1] + ' cartons from PCS/CTN; ' + m[2] + ' styles have no carton rule and are excluded'; }],
    [/^按各款单箱件数自动推算 ([\d,]+) 箱(，.*)?，仅供参考，可手改$/, function (m) { return 'Auto: ' + m[1] + ' cartons from PCS/CTN (reference only, editable)'; }],
    [/^已选 (\d+) 箱 · ([\d,]+) 件$/, function (m) { return 'Selected ' + m[1] + ' cartons · ' + m[2] + ' pcs'; }],
    [/^已把 (\d+) 件按箱填入矩阵，箱号随单保存$/, function (m) { return 'Applied ' + m[1] + ' pcs from cartons to the matrix; carton numbers are saved with the order'; }],
    [/^到货 (.+)$/, function (m) { return 'Arrived ' + m[1]; }],
    /* 出库：只认有库存的款；矩阵缺口；箱数按 Packing List 推算 */
    [/^只能选已有库存的款号.*$/, function () { return 'Only styles with stock can ship - search by style code or name'; }],
    [/^没有匹配到有库存的款号.*$/, function () { return 'No in-stock style matched - outbound orders can only use styles already in stock.'; }],
    [/^系统里查不到「(.+?)」的库存.*$/, function (m) { return 'No stock found for ' + m[1] + ' - a style cannot be created from the outbound order'; }],
    [/^「(.+?)」没有可用库存.*$/, function (m) { return m[1] + ' has no available stock - cannot ship'; }],
    [/^出库单不能现场新建款号.*$/, function () { return 'Outbound orders cannot create styles on the fly - pick a style that already has stock'; }],
    [/^可发 ([\d,]+)$/, function (m) { return 'Can ship ' + m[1]; }],
    [/^缺 ([\d,]+)$/, function (m) { return 'Short ' + m[1]; }],
    [/^按 Packing List 口径自动算出 ([\d,]+) 箱.*$/, function (m) { return 'Auto: ' + m[1] + ' cartons per Packing List logic (qty / PCS per carton), editable'; }],
    [/^(.+?)：(\d+) 件 ÷ (\d+) 件\/箱 = (\d+) 箱$/, function (m) { return m[1] + ': ' + m[2] + ' pcs / ' + m[3] + ' pcs per carton = ' + m[4] + ' cartons'; }],
    [/^(.+?)：(\d+) 件，款档案没有 PCS\/CTN.*$/, function (m) { return m[1] + ': ' + m[2] + ' pcs - PCS/CTN is empty in the style record'; }],
    [/^已把 (.+?) 的每箱件数存进款档案$/, function (m) { return 'Saved PCS/CTN for ' + m[1] + ' to the style record'; }],
    [/^款档案还没填单箱件数.*$/, function () { return 'PCS/CTN is not set on the style record - enter cartons manually'; }],
    [/^在库 ([\d,]+)$/, function (m) { return 'On hand ' + m[1]; }],
    [/^在库 ([\d,]+) · (.+)$/, function (m) { return 'On hand ' + m[1] + ' · ' + m[2]; }],
    [/^库位（在库 ([\d,]+) 件 · 当前 (.+)）$/,
      function (m) { return 'Lot (on hand ' + m[1] + ' pcs · now ' + m[2] + ')'; }],
    /* 「A · B · 12 件 · 供应商」这类拼接 */
    [/^(.+?) · ([\d,]+) 件(?: · (.+))?$/,
      function (m) { return m[1] + ' · ' + m[2] + ' pcs' + (m[3] ? ' · ' + m[3] : ''); }],
    [/^([\d,]+) 件$/, function (m) { return m[1] + ' pcs'; }],
    [/^(.+?) 件$/, function (m) { return (translate(m[1]) || m[1]) + ' pcs'; }],
    /* 「建议 3 板 · 装载高度 80″ · 按箱数 × 长 × 宽 × 高自动推算，仅供参考，可手改」 */
    [/^建议 ([\d,]+) 板 · 装载高度 ([\d.]+)″.*$/,
      function (m) { return 'Suggested ' + m[1] + ' pallets · loading height ' + m[2] + '″ · derived from cartons × L × W × H, reference only, editable'; }],
    [/^系统建议 ([\d,]+) 板：(.*)$/,
      function (m) { return 'System suggestion ' + m[1] + ' pallets: ' + (translate(m[2]) || m[2]); }],
    [/^([\d,]+) 板（装载高度 ([\d.]+)″）$/,
      function (m) { return m[1] + ' pallets (loading height ' + m[2] + '″)'; }],
    [/^([\d,]+) 板$/, function (m) { return m[1] + ' pallets'; }],
    [/^([A-Z0-9-]+) · ([A-Z])区 第(\d+)排$/, function (m) { return m[1] + ' · Zone ' + m[2] + ' Row ' + m[3]; }],
    [/^([A-Z])区 第(\d+)排$/, function (m) { return 'Zone ' + m[1] + ' Row ' + m[2]; }],
    [/^([A-Z0-9-]+)\s*[,，]\s*([A-Z])区 第(\d+)排$/, function (m) { return m[1] + ',Zone ' + m[2] + ' Row ' + m[3]; }],
    [/^(.+?) 从$/, function (m) { return (translate(m[1]) || m[1]) + ' from'; }],
    [/^到$/, function () { return 'to'; }],
    [/^外箱\s+(.+)$/, function (m) { return 'Carton ' + m[1]; }],
    [/^整箱入库\s*(.*)$/, function (m) { return 'Full-carton inbound' + (m[1] ? ' ' + m[1] : ''); }],
    [/^起 ([\d-]+) · 止 ([\d-]+)$/, function (m) { return 'from ' + m[1] + ' · to ' + m[2]; }],
    [/^(\d+) 批$/, function (m) { return m[1] + (m[1] === '1' ? ' lot' : ' lots'); }],
    [/^本单明细（(\d+) 行 · 共 ([\d,]+) 件(?: · (\d+) 行有差异)?）$/,
      function (m) { return 'Lines (' + m[1] + ' lines · ' + m[2] + ' pcs' + (m[3] ? ' · ' + m[3] + ' with diff' : '') + ')'; }],
    [/^✎ 改款名$/, function () { return '✎ Rename Style'; }],
    [/^打印标签 \((\d+)\)$/, function (m) { return 'Print Labels (' + m[1] + ')'; }],
    [/^打印入库标签 \((\d+)\)$/, function (m) { return 'Print ASN Label (' + m[1] + ')'; }],
    [/^打印拣货单 \((\d+)\)$/, function (m) { return 'Print Pick List (' + m[1] + ')'; }],
    [/^([\d,]+)\s*单$/, function (m) { return m[1] + ' docs'; }],
    [/^客户资料 · (.+)$/, function (m) { return 'Customer · ' + m[1]; }],
    [/^编辑商品 · (.+)$/, function (m) { return 'Edit SKU · ' + m[1]; }],
    [/^新增 SKU$/, function () { return 'New SKU'; }],
    [/^本批共 (\d+) 箱，按批次一次性计收仓储费$/, function (m) { return m[1] + ' cartons in this batch; storage is charged once per batch'; }],
    [/^本批共 (\d+) 箱$/, function (m) { return m[1] + ' cartons in this batch'; }],
    [/^(\d+) 个批次本月清零$/, function (m) { return m[1] + ' batches cleared this month'; }],
    [/^(\d+) 个批次还在库$/, function (m) { return m[1] + ' batches still on hand'; }],
    [/^另有 (\d+) 行有差异$/, function (m) { return m[1] + ' lines with discrepancies'; }],
    [/^另有 (\d+) 件待确认$/, function (m) { return m[1] + ' more pcs pending confirmation'; }],
    [/^(\d+) 色 × (\d+) 码 · 在库合计 ([\d,]+)$/,
      function (m) { return m[1] + ' colors × ' + m[2] + ' sizes · On hand ' + m[3]; }],
    [/^(\d+) 行 · 实收 ([\d,]+)\s*(件)?$/, function (m) { return m[1] + ' lines · Received ' + m[2] + ' pcs'; }],
    [/^(\d+) 单 ·\s*$/, function (m) { return m[1] + ' orders ·'; }],
    [/^出清\s+(.*)$/, function (m) { return 'Cleared ' + m[1]; }],
    [/^([一-鿿A-Za-z/]+) \*$/, function (m) { return (CN[m[1]] || m[1]) + ' *'; }],
    [/^(管理员|财务|仓务员)\s+(.+)$/, function (m) {
      var role = { '管理员': 'Administrator', '财务': 'Finance', '仓务员': 'Operator' }[m[1]];
      var rest = m[2].trim();
      if (/^(Admin|Finance|Operator)$/i.test(rest)) return role;
      return role + ' ' + rest;
    }],
    [/^演示账号：(.*?)财务账号：(.*)$/, function (m) {
      return 'Demo accounts: ' + m[1].trim() + '   Finance: ' + m[2].trim();
    }],
    [/^入账 ([\d,]+)（其余待确认）$/, function (m) { return 'Posted ' + m[1] + ' (rest pending)'; }],
    [/^差异 ([\d,]+)$/, function (m) { return 'Diff ' + m[1]; }],
    [/^待确认 ([\d,]+)$/, function (m) { return 'Pending ' + m[1]; }],
    [/^未匹配 ([\d,]+)$/, function (m) { return 'Unmatched ' + m[1]; }],
    [/^合计 ([\d,]+) 行$/, function (m) { return 'Total ' + m[1] + ' lines'; }],
    [/^合计 ([\d,]+) 件$/, function (m) { return 'Total ' + m[1] + ' pcs'; }],
    [/^(\d+) 天$/, function (m) { return m[1] + ' days'; }],
    [/^停留 (\d+) 天$/, function (m) { return 'Stayed ' + m[1] + ' days'; }],
    [/^到货 (\d{4}-\d{2}-\d{2})$/, function (m) { return 'Arrived ' + m[1]; }],
    [/^出清 (\d{4}-\d{2}-\d{2})$/, function (m) { return 'Cleared ' + m[1]; }],
    [/^客户要求：(.*)$/, function (m) { return 'Customer request: ' + (translate(m[1]) || m[1]); }],
    [/^缺口原因：(.*)$/, function (m) { return 'Shortage reason: ' + (translate(m[1]) || m[1]); }],
    [/^依据：(.*)$/, function (m) { return 'Basis: ' + (translate(m[1]) || m[1]); }],
    [/^第 (\d+) 列$/, function (m) { return 'Column ' + m[1]; }],
    [/^精准 (\d+)$/, function (m) { return 'Exact ' + m[1]; }],
    [/^模糊 (\d+)$/, function (m) { return 'Fuzzy ' + m[1]; }],
    [/^(\d+) 单 · ([\d,]+) 件$/, function (m) { return m[1] + ' orders · ' + m[2] + ' pcs'; }],
    [/^(.+?) · 未发 ([\d,]+)$/, function (m) { return m[1] + ' · Unshipped ' + m[2]; }],
    [/^入库单 (.*)$/, function (m) { return 'Inbound ' + m[1]; }],
    [/^出库单 (.*)$/, function (m) { return 'Outbound ' + m[1]; }],
    [/^发运单 (.*)$/, function (m) { return 'Shipment ' + m[1]; }],
    [/^已加入 (\d+) 行明细$/, function (m) { return 'Added ' + m[1] + ' line(s)'; }],
    [/^未找到该款式：(.*)$/, function (m) { return 'Style not found: ' + m[1]; }],
    [/^客户\s+(.+)$/, function (m) { return 'Customer ' + m[1]; }],
    [/^(\d+) 件$/, function (m) { return m[1] + ' pcs'; }],
    [/^(\d+) 个库位$/, function (m) { return m[1] + ' locations'; }],
    [/^(\d+) 张$/, function (m) { return m[1] + ' labels'; }],
    [/^(\d+) 个批次$/, function (m) { return m[1] + ' batches'; }],
    /* 打印页参数化 */
    [/^(到货日|发运日|打印时间)\s+(.*)$/, function (m) {
      return ({ '到货日': 'Arrival Date', '发运日': 'Ship Date', '打印时间': 'Printed' })[m[1]] + ' ' + m[2];
    }],
    [/^供应商 (.+?) ｜ 客户 (.+?) ｜ 柜号 (.+?) ｜ B\/L (.+?) ｜ ETA (.+)$/,
      function (m) { return 'Supplier ' + m[1] + ' | Customer ' + m[2] + ' | Container ' + m[3] + ' | B/L ' + m[4] + ' | ETA ' + m[5]; }],
    [/^SKU (.+?) · 在库 (.+)$/, function (m) { return 'SKU ' + m[1] + ' · On hand ' + m[2]; }],
    [/^订单备注：(.*)$/, function (m) { return 'Order remark: ' + m[1]; }],
    [/^备注：(.*)$/, function (m) { return 'Remark: ' + m[1]; }],
    [/^▸ (.+?)　（该库位 (\d+) 行 \/ (\d+) 件）$/,
      function (m) { return '▸ ' + m[1] + ' (' + m[2] + ' lines / ' + m[3] + ' pcs)'; }],
    [/^应收\s+([\d,]+)\s*件$/, function (m) { return 'Expected ' + m[1] + ' pcs'; }],
    [/^\[未匹配\]\s*(.*)$/, function (m) { return '[Unmatched] ' + m[1]; }],
    [/^计费口径：[\s\S]*?结算归属月为出清日所在月份。$/,
      function () {
        return 'Billing starts on the arrival date with no free period; the storage fee is the one-time batch total entered at inbound, independent of pcs, value or storage duration. Billing ends on the day the batch is fully cleared; the settlement month is the clearance month.';
      }],
    [/^匹配依据：(.*)$/, function (m) {
      var inner = translate(m[1]);
      return 'Match basis: ' + (inner != null ? inner : m[1]);
    }],
    [/^由出货单据导入（(.+)）$/, function (m) { return 'Imported from shipment order (' + m[1] + ')'; }],
    [/^(\d+)\s*(条|个|包|套|台)$/, function (m) {
      var u = { '条': 'pcs', '个': 'pcs', '包': 'pack', '套': 'set', '台': 'unit' }[m[2]];
      return m[1] + ' ' + u;
    }],
    [/^短装\s*(\d+)\s*件[，,]\s*客户已知$/, function (m) { return 'Short ' + m[1] + ' pcs, customer notified'; }],
    [/^外箱压破[，,]\s*少\s*(\d+)\s*件$/, function (m) { return 'Carton crushed, ' + m[1] + ' pcs short'; }],
    /* ---- V4 收尾参数化提示 ---- */
    [/^识别到 (.+?)，正在查询…$/, function (m) { return 'Recognized ' + m[1] + ', querying…'; }],
    [/^新增 (\d+) 个库位(?:，跳过已存在 (\d+) 个)?$/, function (m) {
      return 'Added ' + m[1] + ' location(s)' + (m[2] ? '; skipped ' + m[2] + ' existing' : '');
    }],
    [/^删除库位 (.+?)？库位里还有货会被拦下来。$/, function (m) {
      return 'Delete location ' + m[1] + '? It will be blocked if stock remains.';
    }],
    [/^库位 (.+?) 已删除$/, function (m) { return 'Lot ' + m[1] + ' deleted'; }],
    [/^已绑定 (.+)$/, function (m) { return 'Bound ' + m[1]; }],
    [/^Batching complete · (.+?)（(\d+) 单超出上限，留到下一波）$/, function (m) {
      return 'Batching complete · ' + m[1] + ' (' + m[2] + ' order(s) over limit, carried to next wave)';
    }],
    [/^快照天数\s*(\d+)\s*\/\s*(\d+)\s*天$/, function (m) { return 'Snapshot days ' + m[1] + ' / ' + m[2]; }],
    [/^体积\s*([\d.,]+)\s*CBM$/, function (m) { return 'Volume ' + m[1] + ' CBM'; }],
    [/^=该月每日快照的平均值，\s*所以系统跑得越久这个数越准；$/, function () { return '= the average of daily snapshots in the month; the longer the system runs, the more accurate this figure;'; }]
  ];

  /* 前导符号（emoji / 箭头 / 全角加号 / 序号等）剥离后再查词典 */
  var LEAD = /^([^一-鿿A-Za-z0-9]+)([一-鿿].*)$/;

  function translate(raw) {
    if (raw == null) return null;
    // 多行文本（如库位批量录入示例）逐行翻译，避免整段失配
    if (String(raw).indexOf('\n') > -1) {
      var src = String(raw).split('\n');
      var done = src.map(function (line) {
        var one = translate(line);
        return (one != null && one !== line) ? one : line;
      });
      var joined = done.join('\n');
      return joined === String(raw) ? null : joined;
    }
    var t = String(raw).trim();
    if (!t || !/[一-鿿]/.test(t)) return null;
    // 匹配时把内部连续空白（含换行/缩进）压成单空格，避免模板换行导致整句失配
    var flat = t.replace(/\s+/g, ' ');
    if (CN[flat] != null) return CN[flat];
    for (var i = 0; i < RULES.length; i++) {
      var m = flat.match(RULES[i][0]);
      if (m) return RULES[i][1](m);
    }
    var lm = flat.match(LEAD);
    if (lm) {
      var rest = lm[2];
      if (CN[rest] != null) return lm[1] + CN[rest];
      for (var j = 0; j < RULES.length; j++) {
        var rm = rest.match(RULES[j][0]);
        if (rm) return lm[1] + RULES[j][1](rm);
      }
    }
    // Bilingual business data (e.g. "基础纯棉短袖T恤 Basic Cotton Tee",
    // "黑 Black,灰 Grey"): keep only the Latin/number portion. Pure-Chinese
    // strings are left untouched so we never blank a value; they must be
    // translated via the dictionary or fixed at the data source.
    if (/[A-Za-z]/.test(flat)) {
      var en = flat
        .replace(/[一-鿿]+[A-Za-z0-9#]*/g, ' ')
        .replace(/[，,、：:；;（）()【】\[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^[\s\-\/]+|[\s\-\/]+$/g, '');
      if (en && en !== flat && /[A-Za-z]/.test(en)) return en;
    }
    return null;
  }

  /* ---------------- DOM 遍历 ---------------- */
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1 };
  var applying = false;

  function translateAttr(el, attr) {
    var v = el.getAttribute(attr);
    if (v == null) return;
    var nv = translate(v);
    if (nv != null && nv !== v) el.setAttribute(attr, nv);
  }

  function applyEn(root) {
    if (!EN || applying) return;
    applying = true;
    try {
      if (document.documentElement && document.documentElement.setAttribute)
        document.documentElement.setAttribute('lang', 'en');
      var scope = root && root.nodeType === 1 ? root : document.body;
      if (!scope) return;
      var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          var p = n.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (SKIP_TAGS[p.tagName]) return NodeFilter.FILTER_REJECT;
          if (p.classList && (p.classList.contains('no-i18n') || p.closest('.no-i18n')))
            return NodeFilter.FILTER_REJECT;
          if (p.closest('[data-act="setLang"]')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      var nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(function (n) {
        var v = n.nodeValue;
        var nv = translate(v);
        if (nv != null) n.nodeValue = v.replace(v.trim(), nv);
      });
      scope.querySelectorAll('[placeholder]').forEach(function (el) { translateAttr(el, 'placeholder'); });
      scope.querySelectorAll('[title]').forEach(function (el) { translateAttr(el, 'title'); });
      scope.querySelectorAll('[aria-label]').forEach(function (el) { translateAttr(el, 'aria-label'); });
      // Bilingual data inside editable fields: translate only when the field
      // is not focused, so typing is never interrupted.
      scope.querySelectorAll('input, textarea').forEach(function (el) {
        if (el === document.activeElement) return;
        var v = el.value;
        if (v && /[一-鿿]/.test(v)) {
          var nv = translate(v);
          if (nv != null && nv !== v) el.value = nv;
        }
      });
      if (document.title) {
        var tt = translate(document.title);
        if (tt) document.title = tt;
      }
    } finally {
      applying = false;
    }
  }

  /* 动态渲染（抽屉 / 表格 / 弹窗）后自动补翻 */
  var timer = null;
  var observer = new MutationObserver(function () {
    if (!EN) return;
    clearTimeout(timer);
    timer = setTimeout(function () { applyEn(document.body); }, 12);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  function boot() {
    applyEn(document.body);
    setTimeout(function () { applyEn(document.body); }, 300);
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* ---------------- 包装 toast / confirm / prompt ---------------- */
  function trMsg(msg) {
    if (msg == null) return msg;
    var raw = String(msg);
    var out = translate(raw);
    if (out != null) return out;
    if (!EN) return msg;
    /* 英文模式兜底：任何还带中文的提示都不能露出来。
       先试抽拉丁段（保住单号/SKU 这类信息），抽不出就给一句通用英文。 */
    var latin = raw.replace(/[\u4e00-\u9fff]+[A-Za-z0-9#]*/g, " ")
                   .replace(/[，,、：:；;（）()【】\[\]]/g, " ")
                   .replace(/\s+/g, " ").trim();
    if (/[A-Za-z]{2,}/.test(latin)) return latin;
    return "Something went wrong — please retry.";
  }
  if (typeof window.toast === 'function') {
    var _toast = window.toast;
    window.toast = function (msg, kind) { return _toast(trMsg(msg), kind); };
  }
  if (typeof window.confirm === 'function') {
    var _confirm = window.confirm;
    window.confirm = function (msg) { return _confirm(trMsg(msg)); };
  }
  if (typeof window.prompt === 'function') {
    var _prompt = window.prompt;
    window.prompt = function (msg, def) { return _prompt(trMsg(msg), def); };
  }

  /* 打印页在自动打印前可手动调用一次 */
  window.__v3Apply = function () { applyEn(document.body); };
  window.__v3Translate = translate;
})();
