#!/usr/bin/env python3
"""用用户的真实单据跑一遍：2 张供应商 Invoice/Packing List 入库 + 6 张 Pick Ticket 出库。

跑法（服务已用真实单据库起着）：
    WMS_DB=/tmp/wmsreal/wh.db python3 seed_real.py --reset
    WMS_DB=/tmp/wmsreal/wh.db PORT=8132 python3 app.py &
    REAL_BASE=http://127.0.0.1:8132 WMS_DB=/tmp/wmsreal/wh.db python3 check_real_docs.py

核对的都是单据上的原始数字，不猜：
    ESSF26137（116 箱，6 行，2538 件）
    ESSF26166（170 箱，4 行，2448 件）
    PT 4890/4891/4892/4893/4894/4895 → 498 / 415 / 954 / 795 / 498 / 395 件
"""
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("REAL_BASE") or "http://127.0.0.1:8132"
DB = os.environ.get("WMS_DB") or "/tmp/wmsreal/wh.db"
COOKIE = {}
FAILS = []


def call(path, body=None, raw=False):
    headers = {}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if COOKIE.get("sid"):
        headers["Cookie"] = "sid=" + COOKIE["sid"]
    req = urllib.request.Request(BASE + path, data=data, headers=headers,
                                 method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req) as r:
            payload = r.read()
            setc = r.headers.get("Set-Cookie") or ""
            if "sid=" in setc:
                COOKIE["sid"] = setc.split("sid=")[1].split(";")[0]
            return r.status, (payload if raw else json.loads(payload.decode()))
    except urllib.error.HTTPError as e:
        payload = e.read()
        try:
            return e.code, (payload if raw else json.loads(payload.decode()))
        except Exception:
            return e.code, payload


def check(name, cond, extra=""):
    print(("  ✓ " if cond else "  ✗ ") + name + (("   → " + str(extra)) if (extra and not cond) else ""))
    if not cond:
        FAILS.append(name)


def one(sql, args=()):
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    try:
        r = conn.execute(sql, args).fetchone()
        return r[0] if r else None
    finally:
        conn.close()


def rows(sql, args=()):
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    try:
        return [dict(x) for x in conn.execute(sql, args).fetchall()]
    finally:
        conn.close()


def stock(sku):
    return one("""SELECT IFNULL(SUM(st.qty),0) FROM stock st JOIN products p ON p.id=st.product_id
                  WHERE p.sku=?""", (sku,))


def main():
    print("\n[1] 登录 + 真实入库单据")
    st, r = call("/api/login", {"username": "admin", "password": "admin123"})
    check("admin 登录", st == 200 and r.get("ok"), r)

    asns = {x["no"]: x for x in
            rows("SELECT id, no, invoice_no, container_no, vessel, voyage, supplier, charge_usd FROM asns")}
    check("两张 Invoice 都建成入库单", "ASN-ESSF26137" in asns and "ASN-ESSF26166" in asns, list(asns))
    a137, a166 = asns.get("ASN-ESSF26137"), asns.get("ASN-ESSF26166")

    q137 = one("SELECT IFNULL(SUM(IFNULL(received_qty,expected_qty)),0) FROM asn_items WHERE asn_id=?", (a137["id"],))
    q166 = one("SELECT IFNULL(SUM(IFNULL(received_qty,expected_qty)),0) FROM asn_items WHERE asn_id=?", (a166["id"],))
    check("ESSF26137 入账 2538 件", q137 == 2538, q137)
    check("ESSF26166 入账 2448 件（170 箱）", q166 == 2448, q166)
    # Excel 是「款 × 色」一行，系统按「款 × 色 × 码」拆开，所以行数应该更多但要能对上
    n137 = one("SELECT COUNT(DISTINCT product_id) FROM asn_items WHERE asn_id=?", (a137["id"],))
    n166 = one("SELECT COUNT(DISTINCT product_id) FROM asn_items WHERE asn_id=?", (a166["id"],))
    check("ESSF26137 6 个款拆成 24 个码行", n137 == 24, n137)
    check("ESSF26166 4 个款拆成 14 个码行", n166 == 14, n166)
    check("柜号落对（TXGU7455930）", (a166["container_no"] or "") == "TXGU7455930", a166["container_no"])
    check("船名航次落对（EVER LINKING 1235E）",
          "EVER LINKING" in (a166["vessel"] or "") and "1235E" in (a166["voyage"] or ""),
          "%s / %s" % (a166["vessel"], a166["voyage"]))

    st, r = call("/api/wms/asns/%d" % a166["id"])
    check("ESSF26166 批次余量 2448", (r.get("data") or {}).get("remaining") == 2448,
          (r.get("data") or {}).get("remaining"))

    print("\n[2] 按码拆行是不是对（拿 ESSF26166 的 J1D0484J BLACK 验）")
    per = {x["size"]: x["qty"] for x in rows("""
        SELECT p.size, st.qty FROM stock st JOIN products p ON p.id=st.product_id
        WHERE p.sku LIKE 'J1D0484J-BLACK-%'""")}
    # Excel：每箱 S3/M3/L6/XL6，34 箱 → 102/102/204/204
    check("S=102 M=102 L=204 XL=204（按每箱配比 ×34 箱）",
          per == {"S": 102, "M": 102, "L": 204, "XL": 204}, per)
    check("四个码合计 612 = 单据件数", sum(per.values()) == 612, sum(per.values()))

    print("\n[3] 六张真实 Pick Ticket 的件数")
    want = {"PT-4890": 498, "PT-4891": 415, "PT-4892": 954,
            "PT-4893": 795, "PT-4894": 498, "PT-4895": 395}
    for no, q in want.items():
        got = one("""SELECT IFNULL(SUM(i.qty),0) FROM order_items i JOIN orders o ON o.id=i.order_id
                     WHERE o.no=?""", (no,))
        check("%s = %d 件（与 SF PO 表一致）" % (no, q), got == q, got)

    print("\n[4] 库里没有的款：发运必须发不出去，不能凭空扣库存")
    o4890 = one("SELECT id FROM orders WHERE no='PT-4890'")
    sku4890 = one("""SELECT p.sku FROM order_items i JOIN products p ON p.id=i.product_id
                     WHERE i.order_id=? ORDER BY i.id LIMIT 1""", (o4890,))
    before = stock(sku4890)
    st, r = call("/api/wms/shipments", {"mode": "air", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o4890, "items": [{"sku": sku4890, "qty": 83}]}]})
    s_dry = (r.get("data") or {}).get("id")
    check("PT-4890 建发运草稿（货未到也能排队）", st == 200 and bool(s_dry), r)
    st, r = call("/api/wms/shipments/%d/confirm" % s_dry, {})
    check("确认被拒（一件库存都没有）", r.get("ok") is False, r)
    check("库存没变成负数", stock(sku4890) == before, "%s → %s" % (before, stock(sku4890)))
    check("没留下出库流水", one("""SELECT COUNT(*) FROM movements m JOIN products p ON p.id=m.product_id
                                   WHERE p.sku=? AND m.type='outbound' AND m.channel='order'""", (sku4890,)) == 0)

    print("\n[5] 真货真出：ESSF26166 的 J1D0484J BLACK 612 件全发")
    st, r = call("/api/wms/orders", {"customer_id": one("SELECT customer_id FROM orders WHERE no='PT-4890'"),
                                     "customer_ref": "ESSF26166/CHECK",
                                     "items": [{"sku": "J1D0484J-BLACK-S", "qty": 102},
                                               {"sku": "J1D0484J-BLACK-M", "qty": 102},
                                               {"sku": "J1D0484J-BLACK-L", "qty": 204},
                                               {"sku": "J1D0484J-BLACK-XL", "qty": 204}]})
    check("建出库单 612 件", st == 200 and r.get("ok"), r)
    oid = r["data"]["id"]
    st, r = call("/api/wms/orders/%d" % oid)
    items = [{"item_id": i["id"], "sku": i["sku"], "qty": i["qty"]} for i in r["items"]]
    st, r = call("/api/wms/shipments", {"mode": "sea", "ship_date": "2026-12-26", "carrier": "OOCL",
                                        "container_no": "TXGU7455930", "dest": "Los Angeles",
                                        "orders": [{"order_id": oid, "items": items}]})
    sid = (r.get("data") or {}).get("id")
    check("建发运单", st == 200 and bool(sid), r)
    st, r = call("/api/wms/shipments/%d/confirm" % sid, {})
    d = r.get("data") or {}
    check("确认发运 612 件", st == 200 and d.get("qty") == 612, r)
    check("没有短装", d.get("short") == 0, d)
    check("发运单状态 confirmed", d.get("status") == "confirmed", d)
    check("该款库存清零", sum([stock("J1D0484J-BLACK-S") or 0, stock("J1D0484J-BLACK-M") or 0,
                          stock("J1D0484J-BLACK-L") or 0, stock("J1D0484J-BLACK-XL") or 0]) == 0)
    st, r = call("/api/wms/orders/%d" % oid)
    check("订单转 shipped", r["data"]["status"] == "shipped", r["data"]["status"])
    st, r = call("/api/wms/asns/%d" % a166["id"])
    check("该批次余量 2448 → 1836", (r.get("data") or {}).get("remaining") == 1836,
          (r.get("data") or {}).get("remaining"))

    print("\n[6] 只能用流水反算出同样的库存（账实一条线）")
    bad = rows("""
        SELECT p.sku, st.location, st.qty,
               IFNULL(SUM(CASE m.type WHEN 'inbound' THEN m.qty WHEN 'outbound' THEN -m.qty
                                      WHEN 'adjust' THEN m.qty ELSE 0 END),0) led, COUNT(m.id) mv
        FROM stock st JOIN products p ON p.id=st.product_id
        LEFT JOIN movements m ON m.product_id=st.product_id AND m.location=st.location
        GROUP BY p.sku, st.location, st.qty HAVING led <> st.qty AND mv > 0""")
    check("有流水的行账实一致", len(bad) == 0, bad[:5])
    total_stock = one("SELECT IFNULL(SUM(qty),0) FROM stock")
    check("库存合计 = 4986 - 612 = 4374", total_stock == 4374, total_stock)

    print("\n[7] 真实单据能打印")
    for path, label in (("/print/order?no=PT-4890", "Pick Ticket 版出库单"),
                        ("/print/shipment?no=SHP-%04d" % sid, "发运单"),
                        ("/print/putaway?no=ASN-ESSF26166", "上架单")):
        st, payload = call(path, raw=True)
        ok = st == 200 and b"<html" in payload.lower()
        check("打印 %s" % label, ok, st)

    print("\n" + ("真实单据全程跑通 ✅" if not FAILS else "失败 %d 项：%s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
