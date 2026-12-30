# -*- coding: utf-8 -*-
"""外贸单据扩展：PO/单价、装箱、托盘板数、收货登记、外部单据（Invoice/Packing/Pick Ticket）、Excel 导入。

设计原则：
- 不改变原有库存与出入库逻辑，只在单据上加字段、加接口。
- 板数只做“建议值”，人工可覆盖；所有计算都能复算。
"""
import io
import math
import re
import json
from datetime import datetime

import prints

# 标准托盘 48 x 40 英寸（cm）
PLATE_L = 121.92
PLATE_W = 101.6

SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "1X", "2X", "3X"]

SELLER = {
    "name": "STITCH FUSION APPAREL GROUP, INC.",
    "addr": "550 7th Avenue, 17th Floor, New York, NY 10018, USA",
}

# Warehouse operating entity / legal company of this WMS.
# IMPORTANT: FAMOUS TARGET is the operator (warehouse / 3PL provider), NOT a customer.
# It may appear only as a company header, document footer, or operator identity.
# It must never be created or selected as a customer, order bill-to, or owner.
OPERATING_COMPANY = "FAMOUS TARGET"


def color_token(color):
    """SKU 里的颜色段：只取色名第一个词（BLACK 19-3911 → BLACK，CREAM/BLK 11-4201 → CREAM），
    不再截前 6 位截出 BLACK1 / CREAMB 这种半截字。"""
    first = re.sub(r"[^A-Z0-9]", "", (color or "NA").upper().replace("/", " ").split()[0] if color else "NA")
    return first or "NA"


def rename_legacy_sku_tokens(conn):
    """历史数据里按「前 6 位」生成的 SKU（BLACK1 / CREAMB / CABERN / BURGUN）改成按色名首词，
    所有带 sku 列的表一起改，避免界面出现像录错的编码。"""
    rows = conn.execute("""SELECT p.id, p.sku, p.color, IFNULL(sp.code,'') code FROM products p
                            LEFT JOIN spus sp ON sp.id=p.spu_id WHERE IFNULL(sp.code,'')<>''""").fetchall()
    tables = []
    try:
        tnames = [r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    except Exception:
        tnames = []            # 表清单取不到就只改 products，不让迁移整体失败
    for t in tnames:
        try:
            cols = [c["name"] for c in conn.execute("PRAGMA table_info(%s)" % t)]
            if "sku" in cols:
                tables.append(t)
        except Exception:
            pass
    for r in rows:
        parts = r["sku"].split("-")
        if len(parts) < 3:
            continue
        size = parts[-1]
        token = "-".join(parts[1:-1])
        want = color_token(r["color"])
        if token == want:
            continue
        new_sku = "%s-%s-%s" % (r["code"], want, size)
        if conn.execute("SELECT 1 FROM products WHERE sku=?", (new_sku,)).fetchone():
            continue
        for t in tables:
            try:
                conn.execute("UPDATE %s SET sku=? WHERE sku=?" % t, (new_sku, r["sku"]))
            except Exception:
                pass


def is_operating_company(name):
    """True when the supplied name is the warehouse operator (case/space insensitive)."""
    return (name or "").strip().upper() == OPERATING_COMPANY.upper()



def _db():
    from app import db as f
    return f()


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M")


# ---------------------------------------------------------------- 迁移
_DEP_TABLES = ("spus", "asns", "orders", "batches", "loads", "returns",
               "shipments", "vas_orders", "stock_snapshots", "product_aliases",
               "import_profiles", "users")


def _client_customer(conn, skip_id):
    """挑一个真正的货主客户：单据引用最多、且不是运营主体自己的那条档案。"""
    try:
        row = conn.execute("""SELECT c.id, COUNT(o.id) n FROM customers c
                                LEFT JOIN orders o ON o.customer_id=c.id
                               WHERE c.id<>? AND UPPER(TRIM(c.name))<>? AND COALESCE(c.deleted_at,'')=''
                               GROUP BY c.id ORDER BY n DESC, c.id ASC LIMIT 1""",
                           (skip_id, OPERATING_COMPANY.upper())).fetchone()
        return row["id"] if row else None
    except Exception:
        return None


def purge_operating_company_customer(conn):
    """历史库里若把运营主体（FAMOUS TARGET）存成了客户，启动时清掉。

    单据还引用着这条错档案时，先把引用整体挪给真正的货主客户（引用最多的那条），
    再把这条档案删掉——不能留着，否则出库单、发运单上会把我们自己的公司名当客户显示。
    """
    rows = conn.execute("SELECT id, IFNULL(deleted_at,'') d FROM customers WHERE UPPER(TRIM(name))=?",
                        (OPERATING_COMPANY.upper(),)).fetchall()
    for r in rows:
        cid = r["id"]
        used = False
        for tbl in _DEP_TABLES:
            try:
                if conn.execute("SELECT 1 FROM %s WHERE customer_id=? LIMIT 1" % tbl, (cid,)).fetchone():
                    used = True
                    break
            except Exception:
                continue          # 表不存在或字段缺失，跳过
        target = _client_customer(conn, cid) if used else None
        if target:
            for tbl in _DEP_TABLES:
                try:
                    conn.execute("UPDATE %s SET customer_id=? WHERE customer_id=?" % tbl, (target, cid))
                except Exception:
                    continue
            try:
                conn.execute("UPDATE spus SET customer_id=? WHERE customer_id=?", (target, cid))
            except Exception:
                pass
            conn.execute("DELETE FROM product_aliases WHERE customer_id=?", (cid,))
            conn.execute("DELETE FROM customers WHERE id=?", (cid,))
        elif used:
            if not r["d"]:
                conn.execute("UPDATE customers SET deleted_at=? WHERE id=?", (now(), cid))
        else:
            conn.execute("DELETE FROM product_aliases WHERE customer_id=?", (cid,))
            conn.execute("DELETE FROM customers WHERE id=?", (cid,))


def migrate(conn):
    def cols(t):
        return [r["name"] for r in conn.execute("PRAGMA table_info(%s)" % t)]

    c = cols("customers")
    for col, decl in [("role", "TEXT DEFAULT 'customer'"), ("parent_id", "INTEGER"),
                      ("short_name", "TEXT"), ("country", "TEXT")]:
        if col not in c:
            conn.execute("ALTER TABLE customers ADD COLUMN %s %s" % (col, decl))

    purge_operating_company_customer(conn)
    rename_legacy_sku_tokens(conn)

    s = cols("spus")
    for col, decl in [("customer_po", "TEXT"), ("customer_style", "TEXT"), ("cut_po", "TEXT"),
                      ("unit_price", "REAL"), ("currency", "TEXT DEFAULT 'USD'"),
                      ("desc_en", "TEXT"), ("size_group", "TEXT")]:
        if col not in s:
            conn.execute("ALTER TABLE spus ADD COLUMN %s %s" % (col, decl))

    p = cols("products")
    for col, decl in [("pcs_per_ctn", "INTEGER"), ("ctn_count", "INTEGER"),
                      ("ctn_no_from", "INTEGER"), ("ctn_no_to", "INTEGER"),
                      ("ctn_l", "REAL"), ("ctn_w", "REAL"), ("ctn_h", "REAL"),
                      ("dim_unit", "TEXT DEFAULT 'cm'"), ("ctn_nw", "REAL"), ("ctn_gw", "REAL")]:
        if col not in p:
            conn.execute("ALTER TABLE products ADD COLUMN %s %s" % (col, decl))

    transport = [("sf_po", "TEXT"), ("invoice_no", "TEXT"), ("vessel", "TEXT"), ("voyage", "TEXT"),
                 ("etd", "TEXT"), ("awb", "TEXT"), ("pro_no", "TEXT"), ("via", "TEXT"),
                 ("price_term", "TEXT"), ("payment_term", "TEXT"), ("buyer_id", "INTEGER"),
                 ("ship_wh_id", "INTEGER"),
                 ("pallet_height", "INTEGER DEFAULT 80"), ("pallet_group", "TEXT DEFAULT 'style'"),
                 ("pallet_auto", "INTEGER"), ("pallet_count", "INTEGER")]
    o = cols("orders")
    for col, decl in transport:
        if col not in o:
            conn.execute("ALTER TABLE orders ADD COLUMN %s %s" % (col, decl))
    if "container_no" not in o:
        conn.execute("ALTER TABLE orders ADD COLUMN container_no TEXT")
    # 出库单的待发件量是现场称量/量箱得到的，不是商品主数据推算
    for col, decl in [("pk_cartons", "INTEGER"), ("pk_gw_lbs", "REAL"), ("pk_l", "REAL"),
                      ("pk_w", "REAL"), ("pk_h", "REAL"), ("pk_cbm", "REAL")]:
        if col not in o:
            conn.execute("ALTER TABLE orders ADD COLUMN %s %s" % (col, decl))

    a = cols("asns")
    for col, decl in transport:
        if col not in a:
            conn.execute("ALTER TABLE asns ADD COLUMN %s %s" % (col, decl))
    if "supplier_invoice" not in a:
        conn.execute("ALTER TABLE asns ADD COLUMN supplier_invoice TEXT")

    oi = cols("order_items")
    for col, decl in [("unit_price", "REAL"), ("amount", "REAL"), ("rec_qty", "INTEGER DEFAULT 0")]:
        if col not in oi:
            conn.execute("ALTER TABLE order_items ADD COLUMN %s %s" % (col, decl))

    conn.execute("""CREATE TABLE IF NOT EXISTS receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        order_item_id INTEGER,
        qty INTEGER DEFAULT 0,
        index_no TEXT,
        log_no TEXT,
        awb TEXT,
        rec_date TEXT,
        remark TEXT,
        created_by TEXT,
        created_at TEXT)""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_receipts_order ON receipts(order_id)")


# ---------------------------------------------------------------- 板数
def _per_layer(cw, ch, pl=PLATE_L, pw=PLATE_W):
    best = 0
    for w, h in ((cw, ch), (ch, cw)):
        if w <= 0 or h <= 0:
            continue
        a = int(pl // w)
        b = int(pw // h)
        best = max(best, a * b)
    return best


def pallet_stats(cartons, height_in=80, plate_l=PLATE_L, plate_w=PLATE_W):
    """cartons: [{'n':箱数,'l':cm,'w':cm,'h':cm}] → 建议板数"""
    groups = {}
    for c in cartons or []:
        n = int(c.get("n") or 0)
        l, w, h = float(c.get("l") or 0), float(c.get("w") or 0), float(c.get("h") or 0)
        if n <= 0 or l <= 0 or w <= 0 or h <= 0:
            continue
        key = (round(l, 2), round(w, 2), round(h, 2))
        groups[key] = groups.get(key, 0) + n
    H = float(height_in) * 2.54
    total = 0
    detail = []
    total_cartons = 0
    for (l, w, h), n in sorted(groups.items()):
        pl = _per_layer(l, w, plate_l, plate_w)
        # 超板高的箱子摞不上去，但仍占一块板：至少按 1 层算，不能算出 0 板
        layers = max(1, int(H // h)) if h > 0 else 0
        per = pl * layers
        pallets = math.ceil(n / float(per)) if per else 0
        total += pallets
        total_cartons += n
        detail.append({"l": l, "w": w, "h": h, "cartons": n, "per_layer": pl,
                       "layers": layers, "per_pallet": per, "pallets": pallets})
    return {"pallets": total, "height_in": float(height_in), "cartons": total_cartons,
            "plate": [plate_l, plate_w], "detail": detail}


def order_pallet_stats(conn, oid, height=80, group="style"):
    rows = conn.execute("""
        SELECT i.qty, IFNULL(p.pcs_per_ctn,0) pcs, IFNULL(p.ctn_count,0) ctn,
               IFNULL(p.ctn_l,0) l, IFNULL(p.ctn_w,0) w, IFNULL(p.ctn_h,0) h,
               IFNULL(s.code,'') spu, IFNULL(p.color,'') color
        FROM order_items i
        LEFT JOIN products p ON p.id=i.product_id
        LEFT JOIN spus s ON s.id=p.spu_id
        WHERE i.order_id=?""", (oid,)).fetchall()
    cartons = []
    for r in rows:
        qty = r["qty"] or 0
        pcs = r["pcs"] or 0
        n = math.ceil(qty / float(pcs)) if pcs else (r["ctn"] or 0)
        cartons.append({"n": n, "l": r["l"], "w": r["w"], "h": r["h"]})
    if group in ("color", "style"):
        # 按款（或款×色）分开打板：每桶单独算再相加，不同款不混摞
        buckets = {}
        for r in rows:
            qty = r["qty"] or 0
            pcs = r["pcs"] or 0
            n = math.ceil(qty / float(pcs)) if pcs else (r["ctn"] or 0)
            k = (r["spu"], r["color"]) if group == "color" else (r["spu"],)
            buckets.setdefault(k, []).append({"n": n, "l": r["l"], "w": r["w"], "h": r["h"]})
        total = 0
        details = []
        for k, cs in buckets.items():
            st = pallet_stats(cs, height)
            total += st["pallets"]
            details.extend(st["detail"])
        return {"pallets": total, "height_in": float(height), "cartons": sum(c["n"] for c in cartons),
                "detail": details}
    return pallet_stats(cartons, height)


def asn_pallet_stats(conn, aid, height=80):
    rows = conn.execute("""
        SELECT SUM(CASE WHEN i.expected_qty IS NULL THEN 0 ELSE i.expected_qty END) qty,
               MAX(CASE WHEN p.pcs_per_ctn IS NULL THEN 0 ELSE p.pcs_per_ctn END) pcs,
               CASE WHEN p.ctn_l IS NULL THEN 0 ELSE p.ctn_l END l,
               CASE WHEN p.ctn_w IS NULL THEN 0 ELSE p.ctn_w END w,
               CASE WHEN p.ctn_h IS NULL THEN 0 ELSE p.ctn_h END h
        FROM asn_items i LEFT JOIN products p ON p.id=i.product_id
        WHERE i.asn_id=?
        GROUP BY CASE WHEN p.spu_id IS NULL THEN 0 ELSE p.spu_id END,
                 CASE WHEN p.color IS NULL THEN '' ELSE p.color END, p.ctn_l, p.ctn_w, p.ctn_h
    """, (aid,)).fetchall()
    total = 0
    cartons_all = 0
    details = []
    for r in rows:
        pcs = r["pcs"] or 0
        n = math.ceil((r["qty"] or 0) / float(pcs)) if pcs else 0
        if not n:
            continue
        st = pallet_stats([{"n": n, "l": r["l"], "w": r["w"], "h": r["h"]}], height)
        total += st["pallets"]
        cartons_all += n
        details.extend(st["detail"])
    return {"pallets": total, "height_in": float(height), "cartons": cartons_all,
            "plate": [PLATE_L, PLATE_W], "detail": details}


# ---------------------------------------------------------------- 汇总
def order_totals(conn, oid):
    rows = conn.execute("""
        SELECT i.qty, i.shipped_qty, IFNULL(i.unit_price,0) price, IFNULL(i.amount,0) amount,
               IFNULL(p.pcs_per_ctn,0) pcs, IFNULL(p.ctn_nw,0) nw, IFNULL(p.ctn_gw,0) gw,
               IFNULL(p.ctn_l,0) l, IFNULL(p.ctn_w,0) w, IFNULL(p.ctn_h,0) h,
               IFNULL(p.ctn_no_from,0) no_from, IFNULL(p.ctn_no_to,0) no_to,
               IFNULL(s.code,'') spu, IFNULL(p.color,'') color
        FROM order_items i LEFT JOIN products p ON p.id=i.product_id
        LEFT JOIN spus s ON s.id=p.spu_id
        WHERE i.order_id=?""", (oid,)).fetchall()
    t = {"qty": 0, "amount": 0.0, "cartons": 0, "nw": 0.0, "gw": 0.0, "m3": 0.0,
         "no_from": None, "no_to": None}
    groups = {}
    order = []
    for r in rows:
        k = (r["spu"], r["color"], r["pcs"], r["l"], r["w"], r["h"], r["nw"], r["gw"],
             r["no_from"], r["no_to"])
        if k not in groups:
            groups[k] = 0
            order.append(k)
        groups[k] += r["qty"] or 0
        t["qty"] += r["qty"] or 0
        t["amount"] += (r["amount"] or ((r["qty"] or 0) * (r["price"] or 0)) or 0)
    for k in order:
        qty, pcs, l, w, h, nw, gw, nf, nt = k[2], k[2], k[3], k[4], k[5], k[6], k[7], k[8], k[9]
        n = math.ceil(groups[k] / float(pcs)) if pcs else 0
        t["cartons"] += n
        t["nw"] += n * (nw or 0)
        t["gw"] += n * (gw or 0)
        if l and w and h and n:
            t["m3"] += n * l * w * h / 1000000.0
        if nf:
            t["no_from"] = nf if t["no_from"] is None else min(t["no_from"], nf)
        if nt:
            t["no_to"] = nt if t["no_to"] is None else max(t["no_to"], nt)
    t["nw"] = round(t["nw"], 1)
    t["gw"] = round(t["gw"], 1)
    t["m3"] = round(t["m3"], 4)
    t["amount"] = round(t["amount"], 2)
    # 现场填报的箱规优先：填了就用实测值，没填才用商品主数据推算
    try:
        pk = conn.execute("SELECT pk_cartons, pk_gw_lbs, pk_cbm FROM orders WHERE id=?", (oid,)).fetchone()
    except Exception:
        pk = None
    if pk:
        if pk["pk_cartons"]:
            t["cartons"] = int(pk["pk_cartons"])
        if pk["pk_gw_lbs"]:
            t["gw_lbs"] = round(float(pk["pk_gw_lbs"]), 1)
            t["gw"] = round(float(pk["pk_gw_lbs"]) * 0.4536, 1)
        if pk["pk_cbm"]:
            t["m3"] = round(float(pk["pk_cbm"]), 4)
    return t


# ---------------------------------------------------------------- 单据打印
def _order_block(conn, oid):
    o = conn.execute("""SELECT o.*, IFNULL(c.name,'') customer, IFNULL(c.address,'') cust_addr,
                               IFNULL(c.contact_name,'') cust_contact, IFNULL(c.phone,'') cust_phone,
                               IFNULL(c.email,'') cust_email, IFNULL(w.name,'') ship_wh,
                               IFNULL(w.address,'') ship_addr
                        FROM orders o
                        LEFT JOIN customers c ON c.id=o.customer_id
                        LEFT JOIN customers w ON w.id=o.ship_wh_id
                        WHERE o.id=?""", (oid,)).fetchone()
    if not o:
        return None, []
    items = [dict(r) for r in conn.execute("""
        SELECT i.*, IFNULL(p.sku,'') sku, IFNULL(p.name,'') name, IFNULL(p.color,'') color,
               IFNULL(p.size,'') size, IFNULL(s.code,'') spu, IFNULL(s.name,'') spu_name,
               IFNULL(s.customer_po,'') customer_po, IFNULL(s.customer_style,'') customer_style,
               IFNULL(s.cut_po,'') cut_po, IFNULL(s.unit_price, i.unit_price) spu_price,
               IFNULL(s.desc_en,'') desc_en, IFNULL(s.currency,'USD') currency,
               IFNULL(p.pcs_per_ctn,0) pcs, IFNULL(p.ctn_count,0) ctn_count,
               IFNULL(p.ctn_no_from,0) no_from, IFNULL(p.ctn_no_to,0) no_to,
               IFNULL(p.ctn_nw,0) nw, IFNULL(p.ctn_gw,0) gw,
               IFNULL(p.ctn_l,0) l, IFNULL(p.ctn_w,0) w, IFNULL(p.ctn_h,0) h
        FROM order_items i
        LEFT JOIN products p ON p.id=i.product_id
        LEFT JOIN spus s ON s.id=p.spu_id
        WHERE i.order_id=? ORDER BY s.code, p.color, p.id""", (oid,)).fetchall()]
    return dict(o), items


def _money(v):
    return ("%.2f" % float(v or 0))


def _size_of(s):
    s = (s or "").upper().replace(" ", "")
    return s if s in SIZE_ORDER else s


def invoice_html(conn, oid):
    o, items = _order_block(conn, oid)
    if not o:
        return None
    t = order_totals(conn, oid)
    rows = []
    agg, seen = [], {}
    for i in items:
        k = (i.get("sf_po") or o.get("sf_po") or "", i.get("spu"), i.get("customer_po"),
             i.get("customer_style"), i.get("color"), i.get("unit_price") or 0)
        if k in seen:
            seen[k]["qty"] += i["qty"] or 0
            continue
        rec = dict(i)
        rec["qty"] = i["qty"] or 0
        seen[k] = rec
        agg.append(rec)
    for i in agg:
        price = i.get("unit_price") or i.get("spu_price") or 0
        amt = (i["qty"] or 0) * price
        rows.append("<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td>"
                    "<td>%s</td><td class='num'>%s</td><td class='num'>%s</td><td class='num'>%s</td></tr>" % (
                        prints.e(i.get("sf_po") or o.get("sf_po") or ""), prints.e(i.get("spu")),
                        prints.e(o.get("customer")), prints.e(i.get("customer_po")),
                        prints.e(i.get("customer_style")), prints.e(i.get("color")),
                        prints.e(i.get("desc_en") or i.get("name")),
                        "{:,}".format(i["qty"] or 0), _money(price), _money(amt)))
    body = """
<div class="sheet">
  <div class="doc-h"><div class="t">COMMERCIAL INVOICE<small>%s</small></div>
    <div class="no"><b>%s</b></div></div>
  <table class="kv">
    <tr><td>Consignee</td><td>%s<br>%s</td><td>INVOICE NO.</td><td><b>%s</b></td></tr>
    <tr><td>Ship to</td><td>%s<br>%s</td><td>PRICE TERM</td><td>%s</td></tr>
    <tr><td>Invoice date</td><td>%s</td><td>PAYMENT</td><td>%s</td></tr>
    <tr><td>ETD</td><td>%s</td><td>VESSEL / VOYAGE</td><td>%s / %s</td></tr>
    <tr><td>Destination</td><td>%s</td><td>CONTAINER</td><td>%s</td></tr>
  </table>
  <table class="grid">
    <thead><tr><th>SF PO#</th><th>STYLE#</th><th>CUSTOMER</th><th>CUSTOMER PO#</th>
      <th>CUSTOMER STYLE</th><th>COLOR</th><th>DESCRIPTION</th>
      <th class='num'>QTY</th><th class='num'>UNIT PRICE</th><th class='num'>AMOUNT</th></tr></thead>
    <tbody>%s</tbody>
    <tfoot><tr><td colspan="7" class='num'><b>TOTAL</b></td><td class='num'><b>%s</b></td><td></td>
      <td class='num'><b>%s</b></td></tr></tfoot>
  </table>
  <div class="note">SAY TOTAL: USD %s ONLY</div>
  <div class="note">PAYMENT: %s &nbsp;·&nbsp; PRICE TERM: %s</div>
</div>""" % (
        prints.e(SELLER["addr"]), prints.e(SELLER["name"]),
        prints.e(o.get("customer")), prints.e(o.get("cust_addr")),
        prints.e(o.get("invoice_no") or o.get("no")),
        prints.e(o.get("ship_wh") or o.get("customer")), prints.e(o.get("ship_addr")),
        prints.e(o.get("price_term") or "DDP"),
        prints.e(o.get("order_date") or o.get("created_at")), prints.e(o.get("payment_term") or "T/T"),
        prints.e(o.get("etd") or ""), prints.e(o.get("vessel") or ""), prints.e(o.get("voyage") or ""),
        prints.e(o.get("dest_country") or ""), prints.e(o.get("container_no") or ""),
        "".join(rows), "{:,}".format(t["qty"]), _money(t["amount"]),
        number_to_words(t["amount"]),
        prints.e(o.get("payment_term") or "T/T"), prints.e(o.get("price_term") or "DDP"))
    return prints.page("Commercial Invoice " + str(o.get("no")), body)


ONES = ["ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN",
        "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN",
        "NINETEEN"]
TENS = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"]


def _w3(n):
    out = []
    if n >= 100:
        out.append(ONES[n // 100] + " HUNDRED")
        n %= 100
        if n:
            out.append("AND")
    if n >= 20:
        out.append(TENS[n // 10] + ("-" + ONES[n % 10] if n % 10 else ""))
    elif n > 0:
        out.append(ONES[n])
    return " ".join(out)


def number_to_words(v):
    n = int(round(float(v or 0) * 100))
    dollars, cents = divmod(n, 100)
    if dollars == 0:
        words = "ZERO"
    else:
        parts = []
        for unit, size in (("MILLION", 1000000), ("THOUSAND", 1000), ("", 1)):
            if dollars >= size:
                chunk = dollars // size
                dollars %= size
                if chunk:
                    parts.append(_w3(chunk) + (" " + unit if unit else ""))
        words = " ".join(parts)
    return "%s AND %02d/100" % (words, cents)


def _mark_for(o):
    m = re.search(r"Mark For\s+([^\(（,，;；]+)", o.get("remark") or "")
    return m.group(1).strip() if m else (o.get("customer") or "")


def packing_html(conn, oid):
    o, items = _order_block(conn, oid)
    if not o:
        return None
    t = order_totals(conn, oid)
    # 按 款+颜色 聚合出尺码分布
    groups = {}
    order_keys = []
    for i in items:
        k = (i.get("sf_po") or o.get("sf_po") or "", i.get("spu"), i.get("customer_po"),
             i.get("customer_style"), i.get("color"))
        if k not in groups:
            groups[k] = {"sizes": {}, "qty": 0, "cartons": 0, "nw": 0.0, "gw": 0.0, "m3": 0.0,
                         "no_from": i.get("no_from") or 0, "no_to": i.get("no_to") or 0,
                         "pcs": i.get("pcs") or 0, "desc": i.get("desc_en") or i.get("name")}
            order_keys.append(k)
        g = groups[k]
        sz = _size_of(i.get("size"))
        g["sizes"][sz] = g["sizes"].get(sz, 0) + (i["qty"] or 0)
        g["qty"] += i["qty"] or 0
        pcs = i.get("pcs") or 0
        n = math.ceil((i["qty"] or 0) / float(pcs)) if pcs else 0
        g["cartons"] += n
        g["nw"] += n * (i.get("nw") or 0)
        g["gw"] += n * (i.get("gw") or 0)
        if i.get("l") and i.get("w") and i.get("h"):
            g["m3"] += n * i["l"] * i["w"] * i["h"] / 1000000.0
        if i.get("no_from"):
            g["no_from"] = min(g["no_from"], i["no_from"]) if g["no_from"] else i["no_from"]
        if i.get("no_to"):
            g["no_to"] = max(g["no_to"], i["no_to"])

    # 只出现真的有数量的尺码列：整列空白的尺码不印，版面才干净
    used_sizes = [z for z in SIZE_ORDER if any(groups[k]["sizes"].get(z) for k in order_keys)]
    head_sizes = "".join("<th>%s</th>" % z for z in used_sizes)
    rows = []
    for k in order_keys:
        g = groups[k]
        cells = "".join("<td class='num'>%s</td>" % (g["sizes"].get(z, "") if g["sizes"].get(z) else "")
                        for z in used_sizes)
        ctn_no = ("%s-%s" % (g["no_from"], g["no_to"])) if g["no_from"] or g["no_to"] else ""
        rows.append("""<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td>
<td>%s</td>%s<td class='num'>%s</td><td class='num'>%s</td><td class='num'>%s</td>
<td class='num'>%s</td><td class='num'>%s</td><td class='num'>%s</td></tr>""" % (
            prints.e(k[0]), prints.e(k[1]), prints.e(o.get("customer")), prints.e(k[2]), prints.e(k[3]),
            prints.e(k[4]), prints.e(ctn_no), cells,
            g["pcs"] or "", g["cartons"] or "-", "{:,}".format(g["qty"]),
            _money(g["nw"]) if g["nw"] else "-",
            _money(g["gw"]) if g["gw"] else "-",
            _money(g["m3"]) if g["m3"] else "-"))
    body = """
<div class="sheet">
<style>@page{size:A4 landscape;margin:10mm}
.pl2 th,.pl2 td{white-space:nowrap}
.pl2 td:nth-child(3),.pl2 td:nth-child(6){white-space:normal}
</style>
  <div class="doc-h"><div class="t">PACKING LIST<small>%s</small></div>
    <div class="no"><b>%s</b></div></div>
  <table class="kv">
    <tr><td>Consignee</td><td>%s<br>%s</td><td>INVOICE NO.</td><td><b>%s</b></td></tr>
    <tr><td>Ship to</td><td>%s<br>%s</td><td>DESTINATION</td><td>%s</td></tr>
    <tr><td>Invoice date</td><td>%s</td><td>ETD</td><td>%s</td></tr>
  </table>
  <table class="grid small pl2">
    <thead>
      <tr><th>SF PO#</th><th>STYLE#</th><th>CUSTOMER</th><th>PO#</th><th>STYLE/SKU#</th><th class="nw">COLOR</th>
      <th>CARTON NO.</th>%s<th class='num'>PCS/CTN</th><th class='num'>CTNS</th><th class='num'>PCS</th>
      <th class='num'>N.W.(KG)</th><th class='num'>G.W.(KG)</th><th class='num'>M3</th></tr>
    </thead>
    <tbody>%s</tbody>
    <tfoot><tr><td colspan="%d" class='num'><b>GRAND TOTAL</b></td>
      <td></td><td class='num'><b>%s</b></td><td class='num'><b>%s</b></td>
      <td class='num'><b>%s</b></td><td class='num'><b>%s</b></td><td class='num'><b>%s</b></td></tr></tfoot>
  </table>
  <div class="note">TOTAL CARTONS: %s &nbsp;&nbsp; NET WEIGHT: %s &nbsp;&nbsp; GROSS WEIGHT: %s &nbsp;&nbsp; VOLUME: %s</div>
</div>""" % (
        prints.e(SELLER["addr"]), prints.e(SELLER["name"]),
        prints.e(o.get("customer")), prints.e(o.get("cust_addr")),
        prints.e(o.get("invoice_no") or o.get("no")),
        prints.e(o.get("ship_wh") or o.get("customer")), prints.e(o.get("ship_addr")),
        prints.e(o.get("dest_country") or ""),
        prints.e(str(o.get("order_date") or o.get("created_at") or "")[:10]), prints.e(str(o.get("etd") or "")[:10]),
        head_sizes, "".join(rows), 7 + len(used_sizes),
        t["cartons"], "{:,}".format(t["qty"]), _money(t["nw"]), _money(t["gw"]), _money(t["m3"]),
        t["cartons"] or "-", (_money(t["nw"]) + " KG") if t["nw"] else "-",
        (_money(t["gw"]) + " KG") if t["gw"] else "-", (_money(t["m3"]) + " CBM") if t["m3"] else "-")
    return prints.page("Packing List " + str(o.get("no")), body)


def pick_html(conn, oid):
    o, items = _order_block(conn, oid)
    if not o:
        return None
    st = order_pallet_stats(conn, oid, o.get("pallet_height") or 80,
                            o.get("pallet_group") or "style")
    _t = order_totals(conn, oid)
    _pallets = o.get("pallet_count") or st["pallets"]
    rows = []
    for i in items:
        price = i.get("unit_price") or i.get("spu_price") or 0
        amt = i.get("amount") or (i["qty"] or 0) * price
        rows.append("""<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td class='num'>%s</td>
<td class='num'>%s</td><td class='num'>%s</td><td class='num'>%s</td></tr>""" % (
            prints.e(i.get("spu")), prints.e(i.get("color")), prints.e(i.get("size")),
            prints.e(i.get("cut_po")), i.get("ctn_count") or "",
            "{:,}".format(i["qty"] or 0), _money(price), _money(amt)))
    body = """
<div class="sheet">
  <div class="doc-h"><div class="t">PICK TICKET<small>%s</small></div>
    <div class="no"><b>%s</b></div></div>
  <table class="kv">
    <tr><td>Ship To</td><td>%s<br>%s</td><td>Pick Ticket #</td><td><b>%s</b></td></tr>
    <tr><td>Mark For</td><td>%s</td><td>Order #</td><td>%s</td></tr>
    <tr><td>B/L / AWB</td><td>%s</td><td>Date</td><td>%s</td></tr>
    <tr><td>PRO #</td><td>%s</td><td>Warehouse</td><td>%s</td></tr>
  </table>
  <table class="grid"><thead><tr><th>STYLE#</th><th>COLOR</th><th>SIZE</th><th>CUT/PO#</th>
    <th class='num'>CTNS</th><th class='num'>QTY</th><th class='num'>PRICE</th><th class='num'>AMOUNT</th></tr></thead>
    <tbody>%s</tbody></table>
  <div class="note">TOTAL %s CTNS &nbsp; %s PCS &nbsp; %s PALLETS (%s&quot; high) &nbsp; G.W. %s KG</div>
</div>""" % (
        prints.e(o.get("customer")), prints.e(o.get("no")),
        prints.e(o.get("customer")), prints.e(o.get("cust_addr") or o.get("dest_country") or ""),
        prints.e(o.get("pro_no") or o.get("no")), prints.e(_mark_for(o)),
        prints.e(o.get("customer_ref") or ""), prints.e(o.get("awb") or ""),
        prints.e(o.get("order_date") or o.get("created_at")),
        prints.e(o.get("pro_no") or ""), "01", "".join(rows),
        _t["cartons"], "{:,}".format(_t["qty"]),
        _pallets, o.get("pallet_height") or st["height_in"], _money(_t["gw"]))
    return prints.page("Pick Ticket " + str(o.get("no")), body)


# ---------------------------------------------------------------- Excel 解析
def _num(v):
    if v is None:
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def parse_packing_xlsx(data):
    """解析供应商 Invoice + Packing List 的 xlsx，返回可建单的结构"""
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
    inv_ws = None
    pk_ws = None
    for ws in wb.worksheets:
        t = (ws.title or "").upper()
        if "INVOICE" in t:
            inv_ws = ws
        elif "PACKING" in t:
            pk_ws = ws
    if inv_ws is None:
        inv_ws = wb.worksheets[0]
    header = {"invoice_no": "", "invoice_date": "", "etd": "", "price_term": "",
              "payment_term": "", "vessel": "", "voyage": "", "container": "",
              "consignee": "", "ship_to": "", "dest": ""}
    for row in inv_ws.iter_rows(values_only=True):
        cells = [c for c in row if c not in (None, "")]
        for i, c in enumerate(cells):
            txt = str(c).strip()
            up = txt.upper()
            nxt = cells[i + 1] if i + 1 < len(cells) else ""
            if "INVOICE NO" in up:
                header["invoice_no"] = str(nxt).strip()
            elif up.startswith("PRICE TERM"):
                header["price_term"] = str(nxt).strip()
            elif "PAYMEN" in up and "BY" in up:
                header["payment_term"] = str(nxt).strip()
            elif "INVOICE DATE" in up:
                d = nxt
                header["invoice_date"] = d.strftime("%Y-%m-%d") if hasattr(d, "strftime") else str(d)[:10]
            elif "ETD DATE" in up:
                d = nxt
                header["etd"] = d.strftime("%Y-%m-%d") if hasattr(d, "strftime") else str(d)[:10]
            elif "VESSEL" in up:
                header["vessel"] = str(nxt).strip()
            elif "VOYAGE" in up:
                header["voyage"] = str(nxt).strip()
            elif up.startswith("CONTAINER"):
                header["container"] = str(nxt).strip()
        line = " ".join(str(c) for c in cells)
        if str(row[0] or "").upper().startswith("CONSINGEE") or "Consingee" in str(row[0] or ""):
            header["consignee"] = str(row[0]).split("：")[-1].split(":")[-1].strip()
        if str(row[0] or "").upper().startswith("SHIP TO"):
            rest = [str(c) for c in row[1:] if c not in (None, "")]
            header["ship_to"] = " ".join(rest)[:200]

    lines = []
    if inv_ws is not None:
        started = False
        for row in inv_ws.iter_rows(values_only=True):
            vals = list(row)
            if not any(v not in (None, "") for v in vals):
                continue
            first = str(vals[0] or "").strip().upper()
            if "SF PO" in first:
                started = True
                continue
            if started:
                if first.startswith("SUM") or first.startswith("SAY"):
                    break
                if re.match(r"^\d{6,}$", str(vals[0] or "").strip()):
                    lines.append({
                        "sf_po": str(vals[0]).strip(),
                        "style": str(vals[1] or "").strip(),
                        "customer": str(vals[2] or "").strip(),
                        "customer_po": str(vals[3] or "").strip(),
                        "customer_style": str(vals[4] or "").strip(),
                        "color": str(vals[5] or "").strip(),
                        "desc": str(vals[6] or "").strip(),
                        "qty": int(_num(vals[7])),
                        "price": _num(vals[8]),
                        "amount": _num(vals[9]),
                    })
    # packing list：按表头定位列（供应商模板列数不一，不能写死下标）
    packs = []
    if pk_ws is not None:
        rows = [list(r) for r in pk_ws.iter_rows(values_only=True)]
        h1 = h2 = -1
        for i, r in enumerate(rows[:14]):
            joined = " ".join(str(c) for c in r if c not in (None, ""))
            if h1 < 0 and "SF PO" in joined.upper():
                h1 = i
            if h1 >= 0 and h2 < 0 and i > h1:
                ju = joined.upper()
                if "PER CTN" in ju or "XS" in ju.replace(" ", "") or "(CM)" in ju:
                    h2 = i

        def lab(r, i):
            v = r[i] if i < len(r) else None
            return str(v).strip() if v not in (None, "") else ""

        cmap = {}
        if h1 >= 0:
            ncol = max(len(rows[h1]), len(rows[h2]) if h2 >= 0 else 0)
            for i in range(ncol):
                a = lab(rows[h1], i).upper()
                b = lab(rows[h2], i).upper() if h2 >= 0 else ""
                t = (a + " " + b).strip()
                def put(k, key):
                    if key not in cmap:
                        cmap[key] = i
                if "SF PO" in t: put(i, "sf_po")
                elif t.startswith("STYLE"): put(i, "style")
                elif "CUSTOMER PO" in t: put(i, "customer_po")
                elif "STYLE / SKU" in t or "STYLE/SKU" in t: put(i, "customer_style")
                elif "CUSTOMER" in t: put(i, "customer")
                elif t.startswith("COLOR"): put(i, "color")
                elif "CARTON" in t: put(i, "carton_no")
                elif "PCS/CTN" in t: put(i, "pcs_ctn")
                elif "TTL CARTON" in t or "TOTAL CARTON" in t: put(i, "ctn")
                elif "TOTAL PCS" in t: put(i, "qty")
                elif "NW" in t and "PER CTN" in t: put(i, "nw_ctn")
                elif "GW (KG)" in t and "PER CTN" in t: put(i, "gw_ctn")
                elif "L(CM)" in t: put(i, "l")
                elif "W(CM)" in t: put(i, "w")
                elif "H(CM)" in t: put(i, "h")
                elif "TOTAL(M3)" in t or "TOTAL (M3)" in t: put(i, "m3")
                elif a in ("XS", "S", "M", "L", "XL", "1X", "2X", "3X", "XXS", "4X"):
                    put(i, "sz:" + a)
                elif b in ("XS", "S", "M", "L", "XL", "1X", "2X", "3X", "XXS", "4X"):
                    put(i, "sz:" + b)

        def cell(r, key):
            i = cmap.get(key)
            if i is None or i >= len(r):
                return ""
            v = r[i]
            return "" if v is None else v

        for r in rows[(h2 if h2 >= 0 else h1) + 1:]:
            if not any(c not in (None, "") for c in r):
                continue
            first = str(r[0] or "").strip().upper()
            if first.startswith("GRAND") or first.startswith("SAY") or first.startswith("SUM"):
                continue
            style = str(cell(r, "style")).strip()
            ctn_no = str(cell(r, "carton_no")).strip()
            pcs = int(_num(cell(r, "pcs_ctn")))
            nctn = int(_num(cell(r, "ctn")))
            cartons = str(cell(r, "carton_no")).strip()
            if not nctn and "-" in ctn_no and ctn_no.replace("-", "").isdigit():
                a, b = ctn_no.split("-")[:2]
                try:
                    nctn = int(b) - int(a) + 1
                except Exception:
                    nctn = 0
            if not style and not ctn_no:
                continue
            sizes = {}
            for k in list(cmap.keys()):
                if k.startswith("sz:"):
                    sizes[k[3:]] = _num(cell(r, k))
            packs.append({
                "sf_po": str(cell(r, "sf_po")).strip(),
                "style": style,
                "customer": str(cell(r, "customer")).strip(),
                "customer_po": str(cell(r, "customer_po")).strip(),
                "customer_style": str(cell(r, "customer_style")).strip(),
                "color": str(cell(r, "color")).strip(),
                "carton_no": cartons,
                "sizes": sizes,
                "pcs_ctn": pcs, "ctn": nctn, "qty": int(_num(cell(r, "qty"))),
                "nw_ctn": _num(cell(r, "nw_ctn")), "gw_ctn": _num(cell(r, "gw_ctn")),
                "l": _num(cell(r, "l")), "w": _num(cell(r, "w")), "h": _num(cell(r, "h")),
                "m3": _num(cell(r, "m3")),
            })
        # 续行（箱号有、款号空）并入上一款同色
        merged = []
        for pk in packs:
            if pk["style"]:
                merged.append(pk)
            elif merged:
                last = merged[-1]
                last["ctn"] += pk["ctn"]
                last["qty"] += pk["qty"]
                last["carton_no"] = (last["carton_no"] + ", " + pk["carton_no"]).strip(", ")
                for k, v in pk["sizes"].items():
                    last.setdefault("sizes_extra", {})
                    last["sizes_extra"][k] = last["sizes_extra"].get(k, 0) + v * pk["ctn"]
        packs = merged
    for ln in lines:
        for p in packs:
            if p["style"] == ln["style"] and p["color"].upper() == ln["color"].upper():
                ln.update({"carton_no": p["carton_no"], "pcs_ctn": p["pcs_ctn"], "ctn": p["ctn"],
                           "nw_ctn": p["nw_ctn"], "gw_ctn": p["gw_ctn"],
                           "l": p["l"], "w": p["w"], "h": p["h"], "m3": p["m3"],
                           "sizes": p["sizes"], "sizes_extra": p.get("sizes_extra") or {}})
                break
    return {"header": header, "lines": lines, "packs": packs}


# ---------------------------------------------------------------- 路由
def _err(h, key, **kw):
    return h.send_json({"ok": False, "error": key, **kw}, 400)


def get(h, path, qs, user, conn):
    m = re.match(r"^/api/wms/orders/(\d+)/pallet$", path)
    if m:
        oid = int(m.group(1))
        height = int((qs.get("height") or ["80"])[0] or 80)
        group = (qs.get("group") or ["style"])[0]
        return h.send_json({"ok": True, "data": order_pallet_stats(conn, oid, height, group)}) or True

    m = re.match(r"^/api/wms/orders/(\d+)/totals$", path)
    if m:
        return h.send_json({"ok": True, "data": order_totals(conn, int(m.group(1)))}) or True

    m = re.match(r"^/api/wms/orders/(\d+)/receipts$", path)
    if m:
        rows = [dict(r) for r in conn.execute(
            "SELECT * FROM receipts WHERE order_id=? ORDER BY id", (int(m.group(1)),))]
        return h.send_json({"ok": True, "data": rows}) or True

    m = re.match(r"^/api/wms/orders/(\d+)/print/(invoice|packing|pick)$", path)
    if m:
        oid, kind = int(m.group(1)), m.group(2)
        html = {"invoice": invoice_html, "packing": packing_html, "pick": pick_html}[kind](conn, oid)
        if not html:
            return _err(h, "order_missing") or True
        raw = html.encode("utf-8")
        h.send_response(200)
        h.send_header("Content-Type", "text/html; charset=utf-8")
        h.send_header("Content-Length", str(len(raw)))
        h.send_header("Connection", "close")
        h.end_headers()
        h.wfile.write(raw)
        h.wfile.flush()
        try:
            h.close_connection = True
        except Exception:
            pass
        return True

    m = re.match(r"^/api/wms/asns/(\d+)/pallet$", path)
    if m:
        aid = int(m.group(1))
        height = int((qs.get("height") or ["80"])[0] or 80)
        return h.send_json({"ok": True, "data": asn_pallet_stats(conn, aid, height)}) or True

    return False


def post(h, path, body, user):
    if not path.startswith("/api/wms/"):
        return False

    m = re.match(r"^/api/wms/orders/(\d+)/pallet$", path)
    if m:
        oid = int(m.group(1))
        height = int(body.get("height") or 80)
        group = body.get("group") or "style"
        conn = _db()
        try:
            st = order_pallet_stats(conn, oid, height, group)
            conn.execute("UPDATE orders SET pallet_height=?, pallet_group=?, pallet_auto=?,"
                         " pallet_count=? WHERE id=?",
                         (height, group, st["pallets"], int(body.get("pallets") or st["pallets"]), oid))
        finally:
            conn.close()
        return h.send_json({"ok": True, "data": st}) or True

    m = re.match(r"^/api/wms/orders/(\d+)/receipt$", path)
    if m:
        oid = int(m.group(1))
        conn = _db()
        try:
            item_id = int(body.get("item_id") or 0)
            qty = int(body.get("qty") or 0)
            if qty < 0:
                return _err(h, "qty_int") or True
            it = conn.execute("SELECT * FROM order_items WHERE id=? AND order_id=?",
                              (item_id, oid)).fetchone()
            if not it:
                return _err(h, "order_missing") or True
            conn.execute("""INSERT INTO receipts(order_id,order_item_id,qty,index_no,log_no,awb,
                              rec_date,remark,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)""",
                         (oid, item_id, qty, body.get("index_no") or "", body.get("log_no") or "",
                          body.get("awb") or "", body.get("rec_date") or now(), body.get("remark") or "",
                          user["username"], now()))
            conn.execute("UPDATE order_items SET rec_qty=IFNULL(rec_qty,0)+? WHERE id=?", (qty, item_id))
        finally:
            conn.close()
        return h.send_json({"ok": True, "message": "收货已登记"}) or True

    m = re.match(r"^/api/wms/orders/(\d+)/fields$", path)
    if m:
        oid = int(m.group(1))
        fields = ["sf_po", "invoice_no", "vessel", "voyage", "etd", "awb", "pro_no", "via",
                  "container_no", "price_term", "payment_term", "dest_country", "customer_ref",
                  "pallet_height", "pallet_group", "pallet_count", "pallet_auto",
                  "pk_cartons", "pk_gw_lbs", "pk_l", "pk_w", "pk_h", "pk_cbm"]
        sets = [f + "=?" for f in fields if f in body]
        vals = [body[f] for f in fields if f in body]
        if not sets:
            return False
        conn = _db()
        try:
            conn.execute("UPDATE orders SET " + ", ".join(sets) + " WHERE id=?", vals + [oid])
        finally:
            conn.close()
        return h.send_json({"ok": True, "message": "已保存"}) or True

    m = re.match(r"^/api/wms/asns/(\d+)/fields$", path)
    if m:
        aid = int(m.group(1))
        fields = ["invoice_no", "vessel", "voyage", "etd", "awb", "pro_no", "via",
                  "container_no", "price_term", "payment_term", "supplier_invoice",
                  "pallet_height", "pallet_group", "pallet_count"]
        sets = [f + "=?" for f in fields if f in body]
        vals = [body[f] for f in fields if f in body]
        if not sets:
            return False
        conn = _db()
        try:
            conn.execute("UPDATE asns SET " + ", ".join(sets) + " WHERE id=?", vals + [aid])
        finally:
            conn.close()
        return h.send_json({"ok": True, "message": "已保存"}) or True

    if path == "/api/wms/import/invoice/preview":
        data = body.get("b64") or ""
        import base64
        try:
            raw = base64.b64decode(data.split(",")[-1])
            parsed = parse_packing_xlsx(raw)
        except Exception as e:
            return h.send_json({"ok": False, "error": "parse_failed", "msg": str(e)[:200]}, 400)
        return h.send_json({"ok": True, "data": parsed}) or True

    if path == "/api/wms/import/invoice/commit":
        return _commit_invoice(h, body, user)
    return False


def _find_or_create_customer(conn, name, role="customer"):
    name = (name or "").strip()
    if not name:
        return None
    # The operating company is the warehouse provider, never a customer/owner.
    if role == "customer" and is_operating_company(name):
        from app import BizError
        raise BizError("operating_company_not_customer", name=name)
    row = conn.execute("SELECT id FROM customers WHERE UPPER(name)=UPPER(?)", (name,)).fetchone()
    if row:
        return row["id"]
    n = (conn.execute("SELECT COUNT(*) c FROM customers").fetchone() or {"c": 0})["c"] + 1
    code = "C-%03d" % n
    while conn.execute("SELECT 1 FROM customers WHERE code=?", (code,)).fetchone():
        n += 1
        code = "C-%03d" % n
    cur = conn.execute("""INSERT INTO customers(code,name,role,status,created_at) VALUES(?,?,?,'active',?)""",
                       (code, name, role, now()))
    return cur.lastrowid


def _commit_invoice(h, body, user):
    from app import move_stock
    hd = body.get("header") or {}
    lines = body.get("lines") or []
    if not lines:
        return h.send_json({"ok": False, "error": "no_lines"}, 400)
    conn = _db()
    try:
        cust_name = hd.get("customer") or (hd.get("consignee") or "").split("\n")[0].strip() or SELLER["name"]
        cust = _find_or_create_customer(conn, cust_name, "customer")
        wh = _find_or_create_customer(conn, hd.get("ship_wh") or "TBD 中转仓", "warehouse")
        sup = _find_or_create_customer(conn, hd.get("supplier") or "SUPPLIER", "supplier")
        loc = body.get("location") or "TBD-01"
        if not conn.execute("SELECT 1 FROM locations WHERE code=?", (loc,)).fetchone():
            conn.execute("INSERT INTO locations(code,description,description_en) VALUES(?,?,?)",
                         (loc, "待定库位（临时）", "Temporary TBD location"))
        asn_no = body.get("no") or ("ASN-" + datetime.now().strftime("%y%m%d%H%M%S"))
        cur = conn.execute("""INSERT INTO asns(no,customer_id,supplier,eta,status,remark,created_by,created_at,
                                container_no,bl_no,trade_mode,invoice_no,vessel,voyage,etd,
                                price_term,payment_term,ship_wh_id,supplier_invoice)
                              VALUES(?,?,?,?,'open',?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (asn_no, cust, sup, hd.get("etd") or now()[:10],
                            "由出货单据导入（" + (hd.get("invoice_no") or "") + "）", user["username"], now(),
                            hd.get("container") or "", "", hd.get("price_term") or "",
                            hd.get("invoice_no") or "", hd.get("vessel") or "", hd.get("voyage") or "",
                            hd.get("etd") or "", hd.get("price_term") or "", hd.get("payment_term") or "",
                            wh, hd.get("invoice_no") or ""))
        asn_id = cur.lastrowid
        # 供应商档案 + 单据快照：档案之后改了，这张单重打还是原样
        sup_name = (hd.get("supplier") or "").strip() or "SUPPLIER"
        srow = conn.execute("SELECT * FROM suppliers WHERE UPPER(name)=UPPER(?)", (sup_name,)).fetchone()
        if not srow:
            c4 = conn.execute("""INSERT INTO suppliers(code,name,status,created_by,created_at)
                                 VALUES(?,?,'active',?,?)""",
                              ("SUP-%04d" % (conn.execute("SELECT COUNT(*) c FROM suppliers").fetchone()["c"] + 1),
                               sup_name, user["username"], now()))
            srow = conn.execute("SELECT * FROM suppliers WHERE id=?", (c4.lastrowid,)).fetchone()
        conn.execute("""UPDATE asns SET supplier_id=?, supplier=?, supplier_name=?,
                          supplier_contact=IFNULL(supplier_contact,?), supplier_phone=IFNULL(supplier_phone,?),
                          supplier_address=IFNULL(supplier_address,?) WHERE id=?""",
                     (srow["id"], srow["name"], srow["name"], srow["contact"], srow["phone"],
                      srow["address"], asn_id))
        # 来货批次：一张 Invoice = 一个批次，批次号默认用 Invoice 号
        lot_no = (hd.get("invoice_no") or "").strip() or asn_no
        lrow = conn.execute("SELECT * FROM lots WHERE no=? AND (customer_id=? OR ? IS NULL)",
                            (lot_no, cust, cust)).fetchone()
        if lrow:
            lot_id = lrow["id"]
        else:
            c5 = conn.execute("""INSERT INTO lots(no,supplier_id,asn_id,customer_id,invoice_no,arrived_date,
                                    container_no,origin_country,status,created_by,created_at)
                                 VALUES(?,?,?,?,?,?,?,?,'open',?,?)""",
                              (lot_no, srow["id"], asn_id, cust, (hd.get("invoice_no") or "") or lot_no,
                               hd.get("etd") or now()[:10], hd.get("container") or "",
                               hd.get("origin") or "", user["username"], now()))
            lot_id = c5.lastrowid
        created, total = [], 0
        for ln in lines:
            code = (ln.get("style") or "").strip().upper()
            if not code:
                continue
            spu = conn.execute("SELECT * FROM spus WHERE UPPER(code)=UPPER(?)", (code,)).fetchone()
            if not spu:
                c2 = conn.execute("""INSERT INTO spus(code,name,category,unit,created_at,needs_review,
                                       customer_id,customer_po,customer_style,cut_po,unit_price,currency,desc_en)
                                     VALUES(?,?,?,?,?,0,?,?,?,?,?,?,?)""",
                                  (code, ln.get("desc") or code, "", "件", now(), cust,
                                   ln.get("customer_po") or "", ln.get("customer_style") or "",
                                   ln.get("cut_po") or "", ln.get("price") or 0,
                                   hd.get("currency") or "USD", ln.get("desc") or ""))
                spu_id = c2.lastrowid
            else:
                spu_id = spu["id"]
                conn.execute("""UPDATE spus SET customer_id=IFNULL(customer_id,?), customer_po=?,
                                  customer_style=?, unit_price=?, desc_en=IFNULL(NULLIF(desc_en,''),?) WHERE id=?""",
                             (cust, ln.get("customer_po") or "", ln.get("customer_style") or "",
                              ln.get("price") or 0, ln.get("desc") or "", spu_id))
            color = ln.get("color") or "-"
            per = int(ln.get("pcs_ctn") or 0)
            ctn = int(ln.get("ctn") or 0)
            sizes = ln.get("sizes") or {}
            extra = ln.get("sizes_extra") or {}
            pairs = []
            per_sum = sum(int(v or 0) for v in sizes.values())
            if per_sum:
                for sz, q in sizes.items():
                    q = int(q or 0) * ctn + int(extra.get(sz) or 0)
                    if q:
                        pairs.append((sz, q))
            if not pairs:
                pairs.append(("-", int(ln.get("qty") or 0)))
            diff = int(ln.get("qty") or 0) - sum(q for _, q in pairs)
            if diff:
                pairs[0] = (pairs[0][0], pairs[0][1] + diff)
            nof, noto = "", ""
            cno = (ln.get("carton_no") or "").split(",")[0].strip()
            if "-" in cno:
                a, b = cno.split("-")[:2]
                if a.strip().isdigit() and b.strip().isdigit():
                    nof, noto = int(a), int(b)
            for sz, q in pairs:
                sku = conn.execute("SELECT * FROM products WHERE spu_id=? AND color=? AND size=?",
                                   (spu_id, color, sz)).fetchone()
                if not sku:
                    base = "%s-%s-%s" % (code, color_token(conn, spu_id, color), sz)
                    sku_code, k = base, 2
                    while conn.execute("SELECT 1 FROM products WHERE sku=?", (sku_code,)).fetchone():
                        sku_code, k = base + "-" + str(k), k + 1
                    c3 = conn.execute("""INSERT INTO products(sku,name,unit,created_at,spu_id,color,size,dim_unit)
                                          VALUES(?,?,?,?,?,?,?,'cm')""",
                                       (sku_code, ln.get("desc") or code, "件", now(), spu_id, color, sz))
                    pid, sku_code = c3.lastrowid, sku_code
                else:
                    pid, sku_code = sku["id"], sku["sku"]
                conn.execute("""UPDATE products SET pcs_per_ctn=?, ctn_count=?, ctn_no_from=?, ctn_no_to=?,
                                  ctn_nw=?, ctn_gw=?, ctn_l=?, ctn_w=?, ctn_h=? WHERE id=?""",
                             (per, ctn, nof or None, noto or None, ln.get("nw_ctn") or 0,
                              ln.get("gw_ctn") or 0, ln.get("l") or 0, ln.get("w") or 0,
                              ln.get("h") or 0, pid))
                conn.execute("""INSERT INTO asn_items(asn_id,product_id,expected_qty,received_qty,
                                  line_status,shipped_qty,want_color,want_size,location,lot_id)
                                VALUES(?,?,?,?,'ok',0,?,?,?,?)""", (asn_id, pid, q, q, color, sz, loc, lot_id))
                move_stock(user, "inbound", sku_code, loc, q, lot_no,
                           "ASN " + asn_no, reference_no=asn_no, channel="asn", _conn=conn, lot_id=lot_id)
                total += q
            created.append(code)
        conn.execute("UPDATE asns SET status='closed', closed_at=? WHERE id=?", (now(), asn_id))
    except Exception as e:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        return h.send_json({"ok": False, "error": "commit_failed", "msg": str(e)[:300]}, 500)
    finally:
        conn.close()
    return h.send_json({"ok": True, "data": {"asn_id": asn_id, "no": asn_no, "qty": total,
                                             "lines": len(lines), "styles": created}}) or True


