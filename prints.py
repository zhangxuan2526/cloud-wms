#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打印视图：五张纸 + 入库标签。

设计原则（跟仓库现场对齐）：
  标签 label   —— 小尺寸、机器读，承载「身份」：SKU 码 / 库位码 / 箱唛
  单据 document —— A4、人读，承载「指令」：拣货单 / 装车单 / 装箱单

全部输出纯 HTML + 一段 @media print CSS，浏览器 Ctrl+P 直接出纸，
不依赖 PDF 库、不依赖标签机驱动。真接 Zebra 再另出 ZPL。
"""
import datetime
import html


def e(s):
    return html.escape("" if s is None else str(s))


TRADE_CN = {
    "general": "一般贸易",
    "bonded": "保税",
    "reexport": "复出口",
    "transit": "中转",
}


def trade_cn(v):
    v = "" if v is None else str(v).strip()
    return TRADE_CN.get(v.lower(), v)


ORDER_STATUS_CN = {
    "draft": "草稿",
    "created": "待发运",
    "partial": "部分发运",
    "shipped": "已发运",
    "cancelled": "已取消",
    "voided": "已作废",
}


def order_status_cn(v):
    v = "" if v is None else str(v).strip()
    return ORDER_STATUS_CN.get(v.lower(), v)


BASE_CSS = """
*{box-sizing:border-box}
img{image-rendering:pixelated}   /* keep QR squares crisp when scaled down */
html,body{margin:0;padding:0;background:#eef1f5;color:#0f172a;
  font-family:"PingFang SC","Microsoft YaHei","Helvetica Neue",Arial,sans-serif}
.sheet{text-transform:uppercase;background:#fff;margin:14px auto;padding:12mm 10mm;width:210mm;min-height:297mm;
  box-shadow:0 2px 14px rgba(15,23,42,.12)}
.toolbar{position:fixed;right:18px;bottom:18px;z-index:99;display:flex;gap:10px}
.toolbar button{border:0;border-radius:8px;padding:11px 18px;font-size:14px;cursor:pointer;
  background:#4338ca;color:#fff;box-shadow:0 4px 14px rgba(67,56,202,.35)}
.toolbar button.ghost{background:#fff;color:#334155;box-shadow:0 2px 8px rgba(15,23,42,.15)}
.doc-h{display:flex;justify-content:space-between;align-items:flex-start;
  border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:12px}
.doc-h .t{font-size:21px;font-weight:700;letter-spacing:.5px}
.doc-h .t small{display:block;font-size:11.5px;font-weight:400;color:#64748b;letter-spacing:1px;margin-top:2px}
.doc-h .no{text-align:right;font-size:12px;color:#475569;line-height:1.7}
.doc-h .no b{font-size:15px;color:#0f172a}
.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:6px 14px;font-size:11.5px;margin-bottom:12px}
.meta div{border-bottom:1px dotted #cbd5e1;padding-bottom:3px;color:#64748b}
.meta div b{color:#0f172a;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:11px}
th,td{border:1px solid #94a3b8;padding:4px 5px;text-align:left;vertical-align:middle}
th{background:#f1f5f9;font-weight:600;font-size:10.5px;letter-spacing:.3px}
td.num,th.num{text-align:right}
tfoot td{font-weight:700;background:#f8fafc}
.sign{display:flex;gap:26px;margin-top:22px;font-size:11.5px;color:#334155}
.sign div{flex:1;border-top:1px solid #0f172a;padding-top:5px}
.note{margin-top:10px;font-size:10.5px;color:#64748b;line-height:1.6}
/* 页脚：仓库运营主体抬头。FAMOUS TARGET 是运营方，不是客户，不参与客户字段。 */
.doc-f{margin-top:14px;padding-top:6px;border-top:1px solid #cbd5e1;
  font-size:10px;color:#64748b;letter-spacing:.4px;display:flex;justify-content:space-between;gap:10px}
.empty{padding:40px;text-align:center;color:#94a3b8;font-size:13px}
@media print{
  html,body{background:#fff}
  .sheet{margin:0;padding:8mm;width:auto;min-height:0;box-shadow:none}
  .toolbar{display:none}
  @page{size:A4 portrait;margin:8mm}
}
"""


def page(title, body, auto=False, footer=True):
    # 打印页与主应用共用同一套中英文词典；en 模式下由 v3_i18n.js 翻译静态文案。
    # 脚本在 head 同步加载，自动打印前再强制翻译一次，避免时序问题。
    auto_js = ("<script>window.addEventListener('load',function(){"
               "if(window.__v3Apply)window.__v3Apply();"
               "setTimeout(function(){window.print()},350);});</script>") if auto else ""
    # 所有业务单据（入库/出库/发运/拣货/上架/发票/报表）页脚统一印运营主体；
    # 商品标签、库位标签是贴在货上的小票，不加页脚。
    foot = ""
    if footer:
        foot = ('<div class="doc-f"><span><span>仓库运营方 / Warehouse Operator</span>'
                ': <b>FAMOUS TARGET</b></span><span>%s</span></div>'
                % e(datetime.datetime.now().strftime("%Y-%m-%d %H:%M")))
    return """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>%s</title><style>%s</style>
<script src="/static/v3_i18n.js"></script></head><body>
%s
%s
<div class="toolbar"><button onclick="window.print()">🖨 打印 / 保存 PDF</button>
<button class="ghost" onclick="window.close()">关闭</button></div>
%s</body></html>""" % (e(title), BASE_CSS, body, foot, auto_js)


def _head(cn, en, right_html=""):
    return ('<div class="doc-h"><div class="t">%s<small>%s</small></div>'
            '<div class="no">%s</div></div>' % (e(cn), e(en), right_html))


def _meta(pairs):
    return '<div class="meta">%s</div>' % "".join(
        "<div>%s <b>%s</b></div>" % (e(k), e(v) if v not in (None, "") else "-") for k, v in pairs)


# ---------------------------------------------------------------- 商品标签
def label_sheet(items, copies=1, title="商品标签"):
    """items: [{sku,name,color,size,customer,location,barcode,ean_svg,qr_url,copies}]"""
    cells = []
    for it in items:
        n = int(it.get("copies") or copies or 1)
        for _ in range(min(n, 100)):
            cells.append(it)
    if not cells:
        return page(title, '<div class="sheet"><div class="empty">没有可打印的标签</div></div>', footer=False)

    css = """<style>
.lbl-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}
.lbl{border:1px dashed #cbd5e1;border-radius:2mm;padding:2.4mm;height:36mm;overflow:hidden;
  display:flex;flex-direction:column;justify-content:space-between;page-break-inside:avoid;break-inside:avoid}
.lbl .sku{font-size:9.5pt;font-weight:700;letter-spacing:.3px}
.lbl .nm{font-size:7.5pt;color:#334155;line-height:1.25;max-height:7.6mm;overflow:hidden}
.lbl .va{font-size:7.5pt;color:#475569}
.lbl .bc{display:flex;align-items:flex-end;justify-content:space-between;gap:2mm}
.lbl .bc svg{height:11mm;width:auto;max-width:70%}
.lbl .bc img{height:11mm;width:11mm}
.lbl .ft{font-size:6.5pt;color:#94a3b8;display:flex;justify-content:space-between}
@media print{.lbl{border:1px solid #e2e8f0}}
</style>"""

    body = ['<div class="sheet">', _head(title, "PRODUCT LABELS",
            "<b>%d 张</b><br>%s" % (len(cells), e(title)))]
    body.append('<div class="lbl-grid">')
    for it in cells:
        bc = ""
        if it.get("ean_svg"):
            bc += it["ean_svg"]
        elif it.get("qr_url"):
            bc += '<img src="%s" alt="qr">' % e(it["qr_url"])
        body.append(
            '<div class="lbl">'
            '<div><div class="sku">%s</div><div class="nm">%s</div></div>'
            '<div class="bc">%s%s</div>'
            '<div class="ft"><span>%s</span><span>%s</span></div>'
            '</div>' % (
                e(it.get("sku")), e(it.get("name")),
                bc,
                '<img src="%s" alt="qr">' % e(it["qr_url"]) if (it.get("ean_svg") and it.get("qr_url")) else "",
                e(" / ".join([x for x in [it.get("color"), it.get("size")] if x]) or "-"),
                e(it.get("location") or it.get("customer") or "")))
    body.append("</div>")
    body.append('<div class="note">标签内容 = 条码/二维码 + SKU + 品名 + 颜色尺码 + 库位。'
                '扫任意一个都能查到这批货在哪个库位、属于哪个客户、还剩多少。</div>')
    body.append("</div>")
    return page(title, css + "".join(body), footer=False)


# ---------------------------------------------------------------- 库位标签
def location_labels(locs, title="库位标签"):
    """locs: [{code,descr,qr_url,skus,qty}]
    只印「库位码 + 二维码」：贴上去一眼认位，扫码看明细，其余字都是噪音。"""
    if not locs:
        return page(title, '<div class="sheet"><div class="empty">没有库位</div></div>', footer=False)
    css = """<style>
.loc-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:5mm}
.loc{border:1.6px solid #0f172a;border-radius:2mm;height:46mm;
  display:flex;align-items:center;justify-content:space-between;padding:0 6mm;
  page-break-inside:avoid;break-inside:avoid}
.loc .code{font-size:40pt;font-weight:800;letter-spacing:2px;line-height:1;white-space:nowrap}
.loc img{height:30mm;width:30mm}
</style>"""
    body = ['<div class="sheet">', _head(title, "LOCATION LABELS", "<b>%d</b>" % len(locs))]
    body.append('<div class="loc-grid">')
    for L in locs:
        body.append('<div class="loc"><div class="code">%s</div><img src="%s" alt="qr"></div>'
                    % (e(L.get("code")), e(L.get("qr_url"))))
    body.append("</div></div>")
    return page(title, css + "".join(body), footer=False)


# ---------------------------------------------------------------- 拣货单
def picklist(batch, lines, title="拣货单"):
    """batch: {no,created_at,carrier,customer,orders}  lines: [{location,sku,name,va,qty,order_no}]"""
    css = """<style>
.pick td.ck{width:8mm;text-align:center}
.pick td.loc{font-weight:700;font-size:12pt}
.pick tr.sep td{background:#eff6ff;font-weight:700;font-size:10.5pt;padding:5px 6px}
.pick td.qty{font-size:13pt;font-weight:700;text-align:center;width:16mm}
</style>"""
    lines = sorted(lines, key=lambda x: (str(x.get("location") or "zzz"), str(x.get("sku") or "")))
    body = ['<div class="sheet">']
    body.append(_head(title, "PICK LIST",
                      "<b>%s</b><br>打印时间 %s" % (e(batch.get("no") or "-"), e(batch.get("printed_at") or ""))))
    body.append(_meta([
        ("波次 / Batch", batch.get("no")), ("承运商 / Carrier", batch.get("carrier")),
        ("客户 / Customer", batch.get("customer")), ("订单数 / Orders", batch.get("orders")),
        ("行数 / Lines", len(lines)), ("总件数 / Units", sum(int(x.get("qty") or 0) for x in lines)),
    ]))
    body.append('<table class="pick"><thead><tr><th class="ck">✓</th><th class="loc">库位 Lot</th>'
                '<th>SKU</th><th>品名 Item</th><th>颜色/尺码</th><th class="qty">应拣 Qty</th>'
                '<th>订单 Order</th></tr></thead><tbody>')
    last = None
    for x in lines:
        loc = str(x.get("location") or "-")
        if loc != last:
            body.append('<tr class="sep"><td colspan="7">▸ %s　（该库位 %d 行 / %d 件）</td></tr>' % (
                e(loc), sum(1 for y in lines if str(y.get("location") or "-") == loc),
                sum(int(y.get("qty") or 0) for y in lines if str(y.get("location") or "-") == loc)))
            last = loc
        body.append('<tr><td class="ck">□</td><td class="loc">%s</td><td class="mono">%s</td><td>%s</td>'
                    '<td>%s</td><td class="qty">%s</td><td>%s</td></tr>' % (
                        e(loc), e(x.get("sku")), e(x.get("name")), e(x.get("va")),
                        e(x.get("qty")), e(x.get("order_no") or "-")))
    body.append("</tbody></table>")
    body.append('<div class="note">按库位顺序走，不要跳行。拣完在这一行打勾；'
                '数量不符不要自己改，先在扫码工作站登记差异再叫主管。</div>')
    body.append('<div class="sign"><div>拣货人 Picker</div><div>复核 Checker</div><div>时间 Time</div></div>')
    body.append("</div>")
    return page(title, css + "".join(body))


# ---------------------------------------------------------------- 装车单
def load_sheet(load, orders, title="装车单"):
    css = """<style>
.big{display:grid;grid-template-columns:1fr 1fr;gap:4mm;margin-bottom:10mm}
.big div{border:1.4px solid #0f172a;border-radius:2mm;padding:4mm 5mm}
.big .k{font-size:8.5pt;color:#64748b;letter-spacing:.5px}
.big .v{font-size:16pt;font-weight:700;margin-top:1mm;font-family:ui-monospace,Menlo,monospace}
</style>"""
    body = ['<div class="sheet">']
    body.append(_head(title, "LOAD SHEET / 装车发运单",
                      "<b>%s</b><br>%s" % (e(load.get("no") or "-"), e(load.get("printed_at") or ""))))
    body.append('<div class="big">'
                '<div><div class="k">柜号 CONTAINER NO.</div><div class="v">%s</div></div>'
                '<div><div class="k">封条号 SEAL NO.</div><div class="v">%s</div></div>'
                '</div>' % (e(load.get("container_no") or "-"), e(load.get("seal_no") or "-")))
    body.append(_meta([
        ("客户 / Customer", load.get("customer")), ("承运商 / Carrier", load.get("carrier")),
        ("船名航次 / Vessel", load.get("vessel")), ("提单号 / B/L", load.get("bol_no")),
        ("预提时间 / Pickup", load.get("scheduled_pickup")), ("订单数 / Orders", len(orders)),
        ("总件数 / Total units", load.get("qty")), ("状态 / Status", load.get("status")),
    ]))
    body.append('<table><thead><tr><th>#</th><th>订单号 Order</th><th>客户参考 Customer PO#</th>'
                '<th class="num">行数</th><th class="num">件数</th><th>备注 Remark</th></tr></thead><tbody>')
    for i, o in enumerate(orders, 1):
        body.append('<tr><td>%d</td><td>%s</td><td>%s</td><td class="num">%s</td>'
                    '<td class="num">%s</td><td>%s</td></tr>' % (
                        i, e(o.get("no")), e(o.get("customer_ref") or "-"),
                        e(o.get("lines") or 0), e(o.get("qty") or 0), e(o.get("remark") or "")))
    body.append('</tbody><tfoot><tr><td colspan="3">合计 TOTAL</td><td class="num">%d</td>'
                '<td class="num">%s</td><td></td></tr></tfoot></table>' % (
                    len(orders), e(load.get("qty") or 0)))
    body.append('<div class="note">司机到场核对柜号、封条号与件数后再签字；'
                '封条号一旦撕毁需重新报关，务必现场确认。</div>')
    body.append('<div class="sign"><div>装车人 Loader</div><div>司机 Driver</div>'
                '<div>仓库主管 Supervisor</div><div>离场时间 Time</div></div>')
    body.append("</div>")
    return page(title, css + "".join(body))


# ---------------------------------------------------------------- 装箱单
def packing_list(order, boxes, totals, title="装箱单"):
    """order: 表头信息；boxes: [{no,sku,name,declared,va,qty,nw,cbm,origin,hs}]"""
    css = """<style>
.pl td{font-size:10.5px}
.pl th{font-size:10px}
.pl td.sku,.pl th.sku{white-space:nowrap;font-family:ui-monospace,Menlo,monospace;font-size:10px}
.pl td.va,.pl th.va{white-space:nowrap}
.pl .box{font-weight:700}
</style>"""
    body = ['<div class="sheet">']
    body.append(_head(title, "PACKING LIST",
                      "<b>%s</b><br>%s" % (e(order.get("no") or "-"), e(order.get("printed_at") or ""))))
    body.append(_meta([
        ("客户 / Consignee", order.get("customer")), ("目的地 / Destination", order.get("dest_country")),
        ("贸易方式 / Trade mode", trade_cn(order.get("trade_mode") or order.get("incoterm"))),
        ("柜号 / Container", order.get("container_no")),
        ("提单号 / B/L", order.get("bol_no")), ("总箱数 / Cartons", totals.get("boxes")),
        ("总件数 / Total pcs", totals.get("qty")),
        ("重量 / Weight (lbs)", "%.2f" % (float(totals.get("nw") or 0) * 2.2046226218)),
    ]))
    body.append('<table class="pl"><thead><tr><th>箱号 Carton</th><th class="sku">SKU</th><th>中文品名</th>'
                '<th>申报品名 Description</th><th class="va">颜色</th><th class="num">数量 Pcs</th>'
                '<th class="num">重量 Weight (lbs)</th><th class="num">体积 CBM</th>'
                '<th>原产地 Origin</th><th>HS Code</th></tr></thead><tbody>')
    for b in boxes:
        body.append('<tr><td class="box">%s</td><td class="sku">%s</td><td>%s</td><td>%s</td><td class="va">%s</td>'
                    '<td class="num">%s</td><td class="num">%s</td><td class="num">%s</td>'
                    '<td>%s</td><td class="mono">%s</td></tr>' % (
                        e(b.get("no")), e(b.get("sku")), e(b.get("name")), e(b.get("declared") or b.get("name")),
                        e(b.get("va")), e(b.get("qty")),
                        "%.2f" % float(b.get("nw") or 0), "%.3f" % float(b.get("cbm") or 0),
                        e(b.get("origin") or "-"), e(b.get("hs") or "-")))
    body.append('</tbody><tfoot><tr><td colspan="5">合计 TOTAL</td><td class="num">%s</td>'
                '<td class="num">%.2f</td><td class="num">%.3f</td><td colspan="2"></td></tr></tfoot></table>' % (
                    totals.get("qty", 0), float(totals.get("nw") or 0), float(totals.get("cbm") or 0)))
    body.append('<div class="note">箱号规则：优先按「外箱清单」的箱规拆箱；没有箱规资料的 SKU 按每行一箱展示，'
                '实际装箱后请在系统里补外箱条码。重量与体积按商品主数据的单件值累加。</div>')
    body.append('<div class="sign"><div>制单 Prepared by</div><div>复核 Checked by</div>'
                '<div>日期 Date</div></div>')
    body.append("</div>")
    return page(title, css + "".join(body))


# ---------------------------------------------------------------- 入库标签（ASN）
def asn_labels(asn, items, title="入库标签"):
    """items: [{sku,name,va,expected,received,qr_url,ean_svg}] 每个 SKU 一行标签"""
    cells = []
    for it in items:
        qty = int(it.get("expected") or 0)
        cells.append(dict(it, qty=qty))
    if not cells:
        return page(title, '<div class="sheet"><div class="empty">这张 ASN 没有明细</div></div>')
    css = """<style>
.asn-h{font-size:11px;color:#475569;margin-bottom:8px}
.lbl-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}
.lbl{border:1px solid #94a3b8;border-radius:2mm;padding:2.6mm;height:34mm;display:flex;gap:2.5mm}
.lbl .l{flex:1;min-width:0}
.lbl .sku{font-size:9.5pt;font-weight:700}
.lbl .nm{font-size:7.5pt;color:#334155;margin-top:.8mm;line-height:1.2}
.lbl .q{font-size:7.5pt;color:#0f172a;margin-top:1.6mm}
.lbl .q b{font-size:11pt}
.lbl img{height:19mm;width:19mm}
</style>"""
    body = ['<div class="sheet">',
            _head(title, "INBOUND LABELS",
                  "<b>%s</b><br>%s" % (e(asn.get("no") or "-"), e(asn.get("printed_at") or ""))),
            '<div class="asn-h">供应商 %s ｜ 客户 %s ｜ 柜号 %s ｜ B/L %s ｜ ETA %s</div>' % (
                e(asn.get("supplier") or "-"), e(asn.get("customer") or "-"),
                e(asn.get("container_no") or "-"), e(asn.get("bl_no") or "-"), e(asn.get("eta") or "-")),
            '<div class="lbl-grid">']
    for it in cells:
        body.append('<div class="lbl"><div class="l"><div class="sku">%s</div><div class="nm">%s</div>'
                    '<div class="q">应收 <b>%s</b> 件</div><div class="q" style="color:#64748b">ASN %s</div></div>'
                    '<img src="%s" alt="qr"></div>' % (
                        e(it.get("sku")), e(it.get("name")), e(it.get("qty")),
                        e(asn.get("no") or ""), e(it.get("qr_url"))))
    body.append("</div>")
    body.append('<div class="note">每个 SKU 一张：收货点数时贴在这一批货的外箱/吊牌上，'
                '上架扫码就知道这批是哪个 ASN 来的。</div></div>')
    return page(title, css + "".join(body))


# ---------------------------------------------------------------- 增值作业单
VAS_CN = {"retag": "更换吊牌", "repack": "更换包装", "relabel": "重贴箱唛",
          "inspect": "开箱查验", "defect": "不良品处理"}
VAS_STATUS_CN = {"pending": "待处理", "working": "处理中", "done": "已完成", "cancelled": "已取消"}
PRIORITY_CN = {"normal": "普通", "urgent": "加急", "critical": "特急"}
VAS_STEPS = {
    "retag": ["按箱号找到货物，核对箱数", "开箱，取出货品", "剪除旧吊牌，注意不要勾破面料",
              "按客户要求装新吊牌（位置、朝向一致）", "按原折法回装，恢复原包装",
              "贴回箱唛 / 封箱，箱外标注已处理"],
    "repack": ["核对箱号与件数", "开箱取出货品", "更换新胶袋 / 新外箱", "检查外观无污渍、无线头",
               "按客户要求贴新标签", "封箱并称重记录"],
    "relabel": ["核对箱号", "撕除或覆盖旧箱唛", "贴新箱唛，位置居中、不歪斜", "核对新箱唛与订单一致"],
    "inspect": ["按抽样比例开箱", "核对颜色 / 尺码 / 数量", "检查外观、缝线、污渍",
                "记录不良数量与类型", "原样回装并封箱"],
    "defect": ["隔离不良品，挂红牌", "登记不良数量与类型", "拍照留证",
               "按客户指示：返工 / 报废 / 退回", "在系统登记处理结果"],
}


def vas_sheet(v, title="增值作业单"):
    """v: 工单行（no/service_type/customer/order_no/target_type/target_ref/sku/qty/priority/note/status/assignee/created_at）"""
    svc = (v.get("service_type") or "").strip()
    steps = VAS_STEPS.get(svc, ["按客户指示执行", "完成后在系统登记结果"])
    body = ['<div class="sheet">']
    body.append(_head(title, "VALUE-ADDED WORK ORDER / 增值服务作业单",
                      "<b>%s</b><br>%s" % (e(v.get("no") or "-"), e(v.get("created_at") or ""))))
    body.append(_meta([
        ("客户 / Customer", v.get("customer")), ("订单 / Order", v.get("order_no")),
        ("服务 / Service", VAS_CN.get(svc, svc)),
        ("优先级 / Priority", PRIORITY_CN.get(str(v.get("priority") or "normal"), v.get("priority"))),
        ("作业对象 / Target", "%s %s" % (v.get("target_type") or "", v.get("target_ref") or "")),
        ("SKU", v.get("sku")), ("数量 / Qty", v.get("qty")),
        ("状态 / Status", VAS_STATUS_CN.get(str(v.get("status") or ""), v.get("status"))),
    ]))
    body.append('<div style="font-size:11px;font-weight:700;margin:8px 0 4px">作业指示 / Instruction</div>')
    body.append('<div style="border:1.4px solid #0f172a;border-radius:2mm;padding:4mm 5mm;'
                'font-size:12pt;line-height:1.6;min-height:20mm">%s</div>' % (
                    e(v.get("note") or "（无特别指示，按标准流程执行）")))
    body.append('<div style="font-size:11px;font-weight:700;margin:8mm 0 4px">作业步骤 / Steps</div>')
    body.append('<table><thead><tr><th style="width:8mm">#</th><th>步骤 Step</th>'
                '<th style="width:14mm">完成 ✓</th></tr></thead><tbody>')
    for i, st in enumerate(steps, 1):
        body.append('<tr><td>%d</td><td>%s</td><td></td></tr>' % (i, e(st)))
    body.append('</tbody></table>')
    body.append('<div style="font-size:11px;font-weight:700;margin:8mm 0 4px">结果登记 / Result</div>')
    body.append('<table><tbody>'
                '<tr><td style="width:34mm">完成数量 Done qty</td><td style="width:34mm"></td>'
                '<td style="width:34mm">不良数量 Defect qty</td><td></td></tr>'
                '<tr><td>不良类型 Defect type</td><td></td><td>完工库位 Lot</td><td></td></tr>'
                '<tr><td>备注 Remark</td><td colspan="3" style="height:16mm"></td></tr>'
                '</tbody></table>')
    body.append('<div class="note">作业前先核对外箱与工单对象是否一致；开箱作业时发现封条已破损，'
                '先拍照留证再动货。不良品必须进「不良库存」，不得直接混回良品。</div>')
    body.append('<div class="sign"><div>作业人 Operator</div><div>复核 Checker</div>'
                '<div>日期 Date</div></div>')
    body.append("</div>")
    return page(title, "".join(body))


# ---------------------------------------------------------------- 出库单 / 发运单 / 上架单
def order_sheet(o, items, title="出库单"):
    """o: 订单行；items: [{sku,name,color,size,qty,shipped,remain,remark}]"""
    tq = sum(int(i.get("qty") or 0) for i in items)
    ts = sum(int(i.get("shipped") or 0) for i in items)
    body = ['<div class="sheet">']
    body.append(_head(title, "OUTBOUND ORDER / 出库单",
                      "<b>%s</b><br>A 客户联 Customer copy" % e(o.get("no") or "-")))
    body.append(_meta([
        ("客户 / Customer", o.get("customer")), ("客户单号 / Customer PO#", o.get("customer_ref")),
        ("品牌 / Client", o.get("client")), ("品牌单号 / Client PO#", o.get("client_po")),
        ("下单日 / Order date", (o.get("created_at") or "")[:10]),
        ("要求交期 / Due", o.get("due_date")),
        ("目的地 / Destination", o.get("dest_country")), ("贸易条款 / Incoterm", o.get("incoterm")),
        ("状态 / Status", order_status_cn(o.get("status"))), ("发运日 / Shipped", o.get("ship_date")),
    ] + ([("来源供应商 / Supplier", o.get("supplier"))] if o.get("supplier") else [])))
    show_lot = any(it.get("lot_no") for it in items)
    lot_th = '<th style="width:26mm">批次 Lot</th>' if show_lot else ""
    body.append('<table style="margin-top:4mm"><thead><tr><th style="width:10mm">#</th>'
                '<th>SKU</th><th>品名 / Item</th><th style="width:24mm">颜色/尺码</th>'
                '<th style="width:16mm">订购</th><th style="width:16mm">已发</th>'
                '<th style="width:16mm">未发</th>' + lot_th +
                '<th style="width:40mm">备注</th></tr></thead><tbody>')
    for i, it in enumerate(items, 1):
        body.append('<tr><td>%d</td><td>%s</td><td>%s</td><td>%s</td><td class="num">%s</td>'
                    '<td class="num">%s</td><td class="num">%s</td>%s<td>%s</td></tr>' % (
                        i, e(it.get("sku") or "-"), e(it.get("name") or "-"),
                        e(" / ".join([x for x in [it.get("color"), it.get("size")] if x]) or "-"),
                        it.get("qty") or 0, it.get("shipped") or 0, it.get("remain") or 0,
                        ('<td>%s</td>' % e(it.get("lot_no"))) if show_lot else "",
                        e(it.get("remark") or "")))
    body.append('</tbody><tfoot><tr><td colspan="4">合计 Total</td><td class="num">%d</td>'
                '<td class="num">%d</td><td class="num">%d</td>%s<td></td></tr></tfoot></table>' % (
                    tq, ts, tq - ts, "<td></td>" if show_lot else ""))
    if o.get("remark"):
        body.append('<div class="note">订单备注：%s</div>' % e(o["remark"]))
    body.append('<div class="note">未发数量为当前库存不足的部分；后续到货后可继续按本单发货，原订单不会自动作废。</div>')
    body.append('<div class="sign"><div>制单 Issued by</div><div>仓库 Warehouse</div>'
                '<div>签收 Received by</div><div>日期 Date</div></div>')
    body.append("</div>")
    return page(title, "".join(body))


MODE_CN = {"sea": "海运 Sea", "air": "空运 Air", "rail": "铁路 Rail",
           "road": "陆运 Road", "courier": "快递 Courier"}


def shipment_sheet(s, items, title="发运单"):
    """s: 发运单行；items: [{order_no,sku,name,color,size,qty}]"""
    mode = (s.get("mode") or "sea").strip()
    total = sum(int(i.get("qty") or 0) for i in items)
    body = ['<div class="sheet">']
    body.append(_head(title, "SHIPMENT / 装车发运单",
                      "<b>%s</b><br>发运日 %s" % (e(s.get("no") or "-"), e(s.get("ship_date") or "-"))))
    body.append(_meta([
        ("客户 / Customer", s.get("customer")),
        ("运输方式 / Mode", MODE_CN.get(mode, mode)),
        ("承运商 / Carrier", s.get("carrier")),
        ("主运单号 / B/L · AWB", s.get("doc_no")),
        ("柜号 / Container", s.get("container_no")),
        ("封条号 / Seal", s.get("seal_no")),
        ("船名航次 / Vessel", s.get("vessel_voyage")),
        ("航班 / Flight", s.get("flight_no")),
        ("车牌 / Plate", s.get("plate_no")),
        ("司机 / Driver", s.get("driver")),
        ("目的地 / Dest", s.get("dest")),
        ("总件数 / Total pcs", total),
    ]))
    show_lot = any(it.get("lot_no") or it.get("supplier") for it in items)
    extra_th = ('<th style="width:26mm">批次 Lot</th><th style="width:32mm">供应商 Supplier</th>'
                if show_lot else "")
    body.append('<table style="margin-top:4mm"><thead><tr><th style="width:10mm">#</th>'
                '<th style="width:26mm">出库单 Order</th><th>SKU</th><th>品名 / Item</th>'
                '<th style="width:24mm">颜色/尺码</th>' + extra_th +
                '<th class="num" style="width:18mm">件数</th>'
                '<th style="width:22mm">核对 ✓</th></tr></thead><tbody>')
    for i, it in enumerate(items, 1):
        body.append('<tr><td>%d</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td>%s'
                    '<td class="num"><b>%s</b></td><td></td></tr>' % (
                        i, e(it.get("order_no") or "-"), e(it.get("sku") or "-"), e(it.get("name") or "-"),
                        e(" / ".join([x for x in [it.get("color"), it.get("size")] if x]) or "-"),
                        (('<td>%s</td><td>%s</td>' % (e(it.get("lot_no") or "-"),
                                                      e(it.get("supplier") or "-"))) if show_lot else ""),
                        it.get("qty") or 0))
    body.append('</tbody><tfoot><tr><td colspan="5">合计 Total</td>%s<td class="num">%d</td>'
                '<td></td></tr></tfoot></table>' % ("<td></td><td></td>" if show_lot else "", total))
    if s.get("remark"):
        body.append('<div class="note">备注：%s</div>' % e(s["remark"]))
    if s.get("short_qty"):
        body.append('<div class="note"><b>短装 SHORT SHIPPED：</b>另有 %s 件因库存不足未发，'
                    '仍挂在原出库单未发数量里，待补发。</div>' % e(s["short_qty"]))
    if not s.get("confirmed"):
        body.append('<div class="note">本单为草稿，件数为计划量；确认发运后请重新打印。</div>')
    body.append('<div class="note">装车时按「出库单 + SKU」逐项点件，点完打勾；'
                '本单为分批发运，未发数量仍保留在原出库单中。</div>')
    body.append('<div class="sign"><div>仓库经手 Warehouse</div><div>司机 Driver</div>'
                '<div>客户/收货 Received</div><div>日期 Date</div></div>')
    body.append("</div>")
    return page(title, "".join(body))


def putaway_sheet(a, items, title="上架单"):
    """a: 入库单行（含 supplier / lot_no）；items: [{sku,name,color,size,qty,location,remark,lot_no}]"""
    body = ['<div class="sheet">']
    body.append(_head(title, "PUTAWAY LIST / 上架单",
                      "<b>%s</b><br>到货日 %s" % (e(a.get("no") or "-"), e(a.get("arrived_date") or "-"))))
    body.append(_meta([
        ("客户 / Customer", a.get("customer")), ("供应商 / Supplier", a.get("supplier")),
        ("柜号 / Container", a.get("container_no")), ("B/L", a.get("bl_no")),
        ("来货批次 / Lot", a.get("lot_no")),
        ("贸易方式 / Trade mode", trade_cn(a.get("trade_mode"))),
        ("总件数 / Total pcs", sum(int(i.get("qty") or 0) for i in items)),
        # 现场量到的到货实况：箱数、外箱尺寸(英寸)、毛重(磅)、体积
        ("实收箱数 / Cartons", a.get("rc_cartons") or None),
        ("每箱尺寸 / Ctns (in)", ("%g × %g × %g in" % (float(a.get("rc_l") or 0),
                                                    float(a.get("rc_w") or 0),
                                                    float(a.get("rc_h") or 0)))
         if (a.get("rc_l") and a.get("rc_w") and a.get("rc_h")) else None),
        ("重量 / Weight", ("%g lbs" % float(a["rc_gw_lbs"])) if a.get("rc_gw_lbs") else None),
        ("体积 / Volume", ("%.3f CBM" % float(a["rc_cbm"])) if a.get("rc_cbm") else None),
        # 打板结论：现场实际板数优先，没填就显示按箱规推算的建议值
        ("实际板数 / Pallets", a.get("rc_pallets") or a.get("pallet_count") or None),
        ("装载高度 / Loading ht", ('%d in' % int(a["pallet_height"])) if a.get("pallet_height") else None),
    ]))
    show_lot = any(it.get("lot_no") for it in items)
    lot_th = '<th style="width:24mm">批次 Lot</th>' if show_lot else ""
    body.append('<table style="margin-top:4mm"><thead><tr><th style="width:10mm">#</th>'
                '<th>SKU</th><th>品名 / Item</th><th style="width:24mm">颜色/尺码</th>'
                '<th style="width:16mm">件数</th>' + lot_th +
                '<th style="width:28mm">库位</th>'
                '<th style="width:22mm">上架 ✓</th><th style="width:32mm">备注</th></tr></thead><tbody>')
    for i, it in enumerate(items, 1):
        body.append('<tr><td>%d</td><td>%s</td><td>%s</td><td>%s</td><td class="num"><b>%s</b></td>%s'
                    '<td>%s</td><td></td><td>%s</td></tr>' % (
                        i, e(it.get("sku") or "-"), e(it.get("name") or "-"),
                        e(" / ".join([x for x in [it.get("color"), it.get("size")] if x]) or "-"),
                        it.get("qty") or 0,
                        ('<td>%s</td>' % e(it.get("lot_no"))) if show_lot else "",
                        e(it.get("location") or "-"), e(it.get("remark") or "")))
    body.append('</tbody></table>')
    body.append('<div class="sign"><div>作业人 Operator</div><div>复核 Checker</div>'
                '<div>日期 Date</div></div>')
    body.append("</div>")
    return page(title, "".join(body))
