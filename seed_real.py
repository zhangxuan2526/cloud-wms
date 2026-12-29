#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""按真实单据重建数据：2 张供应商 Invoice+Packing List（入库）+ 6 张 Pick Ticket（出库）。
用法：
  python3 seed_real.py --reset            # 清空业务数据后导入
  python3 seed_real.py                    # 只导入（会追加）
"""
import os, sys, json, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.chdir(HERE)

import trade
from app import db as _db, now, migrate, init_db

HERE0 = os.path.dirname(os.path.abspath(__file__))
_XLSX_NAMES = [
    "ESSF26137-116CTNS.xlsx", "ESSF26166-170CTNS.xlsx",
]
XLSX = []
for _n in _XLSX_NAMES:
    for _p in (os.path.join(HERE0, "data", "packing", _n),
               os.path.join("/tmp/real_docs", _n.replace("-116CTNS", " INVOICE AND PACKING LIST-116CTNS")
                            .replace("-170CTNS", " INVOICE AND PACKING LIST-170CTNS"))):
        if os.path.exists(_p):
            XLSX.append(_p)
            break

USER = {"username": "admin", "role": "admin", "user_id": 1}

BUSINESS_TABLES = ["stock_lots", "lots", "receipts", "carton_items", "cartons", "movements", "shipment_items", "shipments", "order_items", "orders",
                   "asn_items", "asns", "vas_orders", "stock", "products", "spus",
                   "customers", "locations", "audits", "stock_snapshots", "defect_stock", "qc_records", "returns"]


class FakeH(object):
    def send_json(self, obj, code=200):
        print(json.dumps(obj, ensure_ascii=False)[:300])
        return True


def reset(conn):
    for t in BUSINESS_TABLES:
        try:
            conn.execute("DELETE FROM %s" % t)
        except Exception as e:
            print("skip", t, str(e)[:80])
    try:
        conn.execute("DELETE FROM sqlite_sequence")
    except Exception:
        pass
    print("已清空业务数据")


def import_invoice(conn, path, location="TBD-01"):
    parsed = trade.parse_packing_xlsx(open(path, "rb").read())
    _no = "ASN-" + ((parsed["header"] or {}).get("invoice_no") or "")
    if _no and _no != "ASN-" and conn.execute("SELECT 1 FROM asns WHERE no=?", (_no,)).fetchone():
        print("入库单已存在，跳过:", _no)
        return parsed
    hd = parsed["header"]
    hd["customer"] = "STITCH FUSION APPAREL GROUP"
    hd["supplier"] = "IT'S FASHION"
    hd["currency"] = "USD"
    hd["ship_wh"] = "TBD 中转仓"
    body = {"header": hd, "lines": parsed["lines"], "location": location,
            "no": "ASN-" + (hd.get("invoice_no") or "")}
    trade._commit_invoice(FakeH(), body, USER)
    return parsed


PT = [
    dict(no="PT-4890", order_no="634964", pt="4890", ctrl="4288", cut_po="1436", dept="7072",
         sf_po="01261236", awb="JXU62671458", index="525", log="477", pro="4890",
         lines=[("J2E0999K", "YEL", "LS ONION SKIN RUFFLE NK TOP", 7.45,
                 {"S": 83, "M": 83, "L": 166, "XL": 166})]),
    dict(no="PT-4891", order_no="634965", pt="4891", ctrl="4289", cut_po="1436", dept="7072",
         sf_po="01261236", awb="JXU62671458", index="525", log="477", pro="4891",
         lines=[("X2E0999K", "YEL", "LS ONION SKIN RUFFLE NK TOP", 8.40,
                 {"1X": 166, "2X": 83, "3X": 166})]),
    dict(no="PT-4892", order_no="639057", pt="4892", ctrl="4430", cut_po="1458", dept="7094",
         sf_po="01261258", awb="CAAU8852168", index="532", log="484", pro="4892",
         lines=[("J2E0015W", "BRN 19-1220", "LINEN BLEND BUBBLE HEM TOP", 5.50,
                 {"S": 76, "M": 76, "L": 152, "XL": 152}),
                ("J2E0015W", "TAN OATMEAL", "LINEN BLEND BUBBLE HEM TOP", 5.50,
                 {"S": 83, "M": 83, "L": 166, "XL": 166})]),
    dict(no="PT-4893", order_no="639061", pt="4893", ctrl="4431", cut_po="1458", dept="7083",
         sf_po="01261258", awb="CAAU8852168", index="532", log="484", pro="4893",
         lines=[("X2E0015W", "BRN 19-1220", "LINEN BLEND BUBBLE HEM TOP", 6.50,
                 {"1X": 152, "2X": 76, "3X": 152}),
                ("X2E0015W", "TAN OATMEAL", "LINEN BLEND BUBBLE HEM TOP", 6.50,
                 {"1X": 166, "2X": 83, "3X": 166})]),
    dict(no="PT-4894", order_no="639063", pt="4894", ctrl="4432", cut_po="1460", dept="7094",
         sf_po="01261260", awb="ZCSU7143718", index="530", log="482", pro="4894",
         lines=[("J2E0429W", "TAN 18-0625", "AIRFLOW TIE FRONT", 5.75,
                 {"S": 83, "M": 83, "L": 166, "XL": 166})]),
    dict(no="PT-4895", order_no="639065", pt="4895", ctrl="4433", cut_po="1460", dept="7083",
         sf_po="01261260", awb="ZCSU7143718", index="530", log="482", pro="4895",
         lines=[("X2E0429W", "TAN 18-0625", "AIRFLOW TIE FRONT", 6.75,
                 {"1X": 158, "2X": 79, "3X": 158})]),
]


# Pick Ticket 款号 → 入库同款编码：客户单据上的 J2E/X2E 与 Packing List 的 J1D/J2D/X1D 是同一款
PT_STYLE_TO_STOCK = {
    "J2E0999K": "J1D0459J", "X2E0999K": "X1D0459J",
    "J2E0015W": "J2D0249W", "X2E0015W": "J2D0249W",
    "J2E0429W": "J2D0249W", "X2E0429W": "J2D0249W",
}
# Pick Ticket 的色名与入库 Packing List 的色名不是同一套，按「同款内相近色」对上；
# 对不上的颜色保留客户原色名（会显示在库 0，需要人工核对）
PT_COLOR_TO_STOCK = {
    "YEL": "CREAM/BLK 11-4201", "BRN 19-1220": "CABERNET",
    "TAN OATMEAL": "WHITE", "TAN 18-0625": "BLACK",
}


def find_or_create(conn, table, code, name, extra=None):
    row = conn.execute("SELECT * FROM %s WHERE code=?" % table, (code,)).fetchone()
    if row:
        return row["id"]
    cols = {"%s" % table: 1}
    if table == "spus":
        cur = conn.execute("""INSERT INTO spus(code,name,category,unit,created_at,needs_review,desc_en)
                              VALUES(?,?,'','件',?,0,?)""", (code, name, now(), name))
    elif table == "customers":
        cur = conn.execute("""INSERT INTO customers(code,name,role,status,created_at)
                              VALUES(?,?,?,'active',?)""",
                           (code, name, (extra or "customer"), now()))
    else:
        cur = conn.execute("INSERT INTO %s(code,name) VALUES(?,?)" % table, (code, name))
    return cur.lastrowid


def import_pick_ticket(conn, pt):
    if conn.execute("SELECT 1 FROM orders WHERE no=?", (pt["no"],)).fetchone():
        return (None, 0)
    # The 3PL client / inventory owner is STITCH FUSION (same party as the inbound
    # invoice). FAMOUS TARGET is the warehouse operator and must NOT be a customer.
    # CATO CORPORATION is the Mark-For consignee / ship-to, stored separately below.
    cust_name = "STITCH FUSION APPAREL GROUP"
    row = conn.execute("SELECT id FROM customers WHERE UPPER(name)=UPPER(?)", (cust_name,)).fetchone()
    cust_id = row["id"] if row else find_or_create(conn, "customers", "C-SF", cust_name, "customer")
    loc = "TBD-01"
    if not conn.execute("SELECT 1 FROM locations WHERE code=?", (loc,)).fetchone():
        conn.execute("INSERT INTO locations(code,description,description_en) VALUES(?,?,?)",
                     (loc, "待定库位（临时）", "Temporary TBD location"))
    total = sum(sum(l[4].values()) for l in pt["lines"])
    cur = conn.execute("""INSERT INTO orders(no,customer_id,customer_ref,status,remark,created_by,created_at,
                            dest_country,due_date,sf_po,invoice_no,vessel,voyage,etd,awb,pro_no,via,
                            price_term,payment_term,pallet_height,pallet_group)
                          VALUES(?,?,?,'created',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,80,'style')""",
                       (pt["no"], cust_id, pt["order_no"],
                        "PT#%s / Order#%s / Ctrl#%s / Cut-PO#%s / Dept %s / Mark For CATO CORPORATION "
                        "(8100 DENMARK RD, CHARLOTTE NC 28273)" % (
                            pt["pt"], pt["order_no"], pt["ctrl"], pt["cut_po"], pt["dept"]),
                        USER["username"], now(), "USA", "2026-12-31", pt["sf_po"], "",
                        "", "", "", pt["awb"], pt["pro"], "CUSTOM LOCAL PICKUP", "DDP", "T/T"))
    oid = cur.lastrowid
    # CATO CORPORATION is the Mark-For consignee (ship-to), not the bill-to customer.
    conn.execute("UPDATE orders SET ship_to=?, ship_contact=? WHERE id=?",
                 ("CATO CORPORATION, 8100 DENMARK RD, CHARLOTTE NC 28273, USA",
                  "Mark For: CATO CORPORATION", oid))
    # Pick Ticket 上的款号（J2E.../X2E...）统一改成入库同款编码（...D0...），
    # 出库行才能对上库存；客户原款号留在 customer_style 上，可查、可打印
    for style, color, desc, price, sizes in pt["lines"]:
        stock_style = PT_STYLE_TO_STOCK.get(style, style)
        stock_color = PT_COLOR_TO_STOCK.get(color, color)
        spu_id = find_or_create(conn, "spus", stock_style, desc)
        conn.execute("UPDATE spus SET unit_price=?, currency='USD', customer_po=?, cut_po=?, "
                     "customer_style=?, desc_en=?, customer_id=? WHERE id=?",
                     (price, pt["order_no"], pt["cut_po"], style, desc, cust_id, spu_id))
        style = stock_style
        # 出库行的颜色也按入库色名走，确保能扣到库存；原色名保留在 want_color 上
        color = stock_color
        for sz, q in sizes.items():
            row = conn.execute("SELECT * FROM products WHERE spu_id=? AND color=? AND size=?",
                               (spu_id, color, sz)).fetchone()
            if row:
                pid, sku = row["id"], row["sku"]
            else:
                sku = "%s-%s-%s" % (style, trade.color_token(color), sz)
                c2 = conn.execute("""INSERT INTO products(sku,name,unit,created_at,spu_id,color,size,dim_unit)
                                      VALUES(?,?,?,?,?,?,?,'cm')""",
                                  (sku, desc, "件", now(), spu_id, color, sz))
                pid = c2.lastrowid
            conn.execute("""INSERT INTO order_items(order_id,product_id,qty,shipped_qty,unit_price,amount,
                              want_color,want_size,line_status)
                            VALUES(?,?,?,0,?,?,?,?,'ok')""",
                         (oid, pid, q, price, round(q * price, 2), color, sz))
    return oid, total


def main():
    init_db()          # 空库时先把表和演示账号建起来，再灌真实单据
    conn = _db()
    try:
        migrate(conn)
        if "--reset" in sys.argv:
            reset(conn)
        for p in XLSX:
            import_invoice(conn, p)
        for pt in PT:
            oid, q = import_pick_ticket(conn, pt)
            if oid:
                print("出库单", pt["no"], "id", oid, "件数", q)
            else:
                print("出库单已存在，跳过:", pt["no"])
        # 板数落库
        for row in conn.execute("SELECT id FROM orders").fetchall():
            st = trade.order_pallet_stats(conn, row["id"], 80, "style")
            conn.execute("UPDATE orders SET pallet_auto=?, pallet_count=? WHERE id=?",
                         (st["pallets"], st["pallets"], row["id"]))
        for row in conn.execute("SELECT id FROM asns").fetchall():
            st = trade.asn_pallet_stats(conn, row["id"], 80)
            conn.execute("UPDATE asns SET pallet_auto=?, pallet_count=? WHERE id=?",
                         (st["pallets"], st["pallets"], row["id"]))
        print("完成")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
