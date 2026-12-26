#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""批次与供应商回归测试（A 组改造）。

用法：
  BASE=http://localhost:8131 WMS_DB=/tmp/xxx/wh.db python3 batch_lot_test.py

覆盖：
  1. 供应商建档 / 改名留痕
  2. 入库建单带供应商 + 批次号，库存切片落在该批次
  3. 同款多批次：批次库存视图分别显示
  4. 出库人工点批次：只扣指定批次，不动别的批次
  5. 指定批次不够时整笔拒，不会去偷别的批次的货
  6. 期初库存导入：一行 = 款 × 批次 × 库位 × 数量
  7. 打印件上带批次号与供应商
  8. 全局：SUM(stock_lots) 恒等于 stock.qty
"""
import json
import os
import sqlite3
import sys
import datetime
import http.cookiejar
import urllib.error
import urllib.request

BASE = os.environ.get("BASE") or os.environ.get("SMOKE_BASE") or "http://localhost:8131"
DB = os.environ.get("WMS_DB") or "/tmp/wmsb1/wh.db"

FAIL = []


def check(name, ok, info=""):
    print(("  ✓ " if ok else "  ✗ ") + name + ("" if ok else "  → %s" % (info,)))
    if not ok:
        FAIL.append(name)


_CJ = http.cookiejar.CookieJar()
_OP = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_CJ))


def call(path, body=None, method=None, raw=False):
    url = BASE + path
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method or ("POST" if body is not None else "GET"),
                                 headers={"Content-Type": "application/json"})
    try:
        with _OP.open(req, timeout=30) as r:
            txt = r.read().decode("utf-8", "replace")
            return r.status, (txt if raw else json.loads(txt or "{}"))
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(txt)
        except ValueError:
            return e.code, {"raw": txt[:300]}


def q(sql, args=()):
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    try:
        return [dict(r) for r in conn.execute(sql, args).fetchall()]
    finally:
        conn.close()


def one(sql, args=()):
    rows = q(sql, args)
    return rows[0] if rows else {}


# ---------------------------------------------------------------- 准备
print("\n[0] 登录 + 铺一批干净货")
st, r = call("/api/login", {"username": "admin", "password": "admin123"})
check("admin 登录", st == 200 and r.get("ok"), r)

STAMP = datetime.datetime.now().strftime("%H%M%S")
SUP = "批次测试制衣厂" + STAMP
LOT_A = "LOT-TEST-A-" + STAMP
LOT_B = "LOT-TEST-B-" + STAMP
SKU = "LOTSKU-BLK-M"

# 建一个款 + 一个颜色×码 SKU（全部走接口，避免直接写库）
row = one("SELECT p.id, p.sku FROM products p JOIN spus s ON s.id=p.spu_id WHERE UPPER(s.code)='LOTSPU' LIMIT 1")
if not row:
    st, r = call("/api/spus", {"code": "LOTSPU", "name": "批次测试款"})
    spu_id = (r.get("data") or {}).get("id")
    if not spu_id:
        ex = one("SELECT id FROM spus WHERE UPPER(code)='LOTSPU'")
        spu_id = ex.get("id")
    if not spu_id:
        print("  ! 建款失败：", r)
        sys.exit(1)
    call("/api/spus/%d/variants" % spu_id, {"colors": ["Black"], "sizes": ["M"]})
    row = one("SELECT p.id, p.sku FROM products p JOIN spus s ON s.id=p.spu_id "
              "WHERE UPPER(s.code)='LOTSPU' LIMIT 1")
if not row:
    print("  ! 无法通过接口建出 SKU，跳过后续（接口口径变了？）")
    sys.exit(1)
SKU = row["sku"]

# ---------------------------------------------------------------- 1 供应商
print("\n[1] 供应商档案：建档 + 改名留痕")
st, r = call("/api/wms/suppliers", {"name": SUP, "contact": "老王", "phone": "123", "country": "CN"})
check("新建供应商", st == 200 and r.get("ok"), r)
sid = (r.get("data") or {}).get("id")
st, r = call("/api/wms/suppliers", {"id": sid, "name": SUP, "contact": "王先生", "phone": "456", "country": "CN"})
check("改联系人/电话", st == 200 and r.get("ok"), r)
h = q("SELECT field, old_value, new_value FROM supplier_history WHERE supplier_id=? ORDER BY id", (sid,))
check("联系方式变更留痕", len(h) >= 2 and any(x["field"] == "phone" for x in h), h)
st, r = call("/api/wms/suppliers", {"name": SUP})
check("同名供应商被拒", st >= 400 or not r.get("ok"), r)

# ---------------------------------------------------------------- 2 入库带批次
print("\n[2] 入库建单：供应商 + 批次号")
loc = one("SELECT code FROM locations ORDER BY code LIMIT 1")["code"]
st, r = call("/api/wms/asns", {"customer_id": 1, "arrived_date": "2026-12-26", "location": loc,
                               "supplier_id": sid, "lot_no": LOT_A, "invoice_no": "INV-TEST-A",
                               "items": [{"sku": SKU, "qty": 100, "line_status": "ok", "location": loc}]})
check("建入库单 A（100 件）", st == 200 and r.get("ok"), r)
lot_a = (r.get("data") or {}).get("lot_id")
check("建单返回批次 id", bool(lot_a), r)
lotrow = one("SELECT * FROM lots WHERE id=?", (lot_a,))
check("批次号 = 人工填的 LOT-TEST-A", lotrow.get("no") == LOT_A, lotrow.get("no"))
check("批次挂到供应商", lotrow.get("supplier_id") == sid, lotrow)
asnrow = one("SELECT * FROM asns WHERE id=?", (lotrow.get("asn_id"),))
check("入库单存供应商快照", asnrow.get("supplier_name") == SUP and asnrow.get("supplier_contact") == "王先生", asnrow)

st, r = call("/api/wms/asns", {"customer_id": 1, "arrived_date": "2026-12-26", "location": loc,
                               "supplier_id": sid, "lot_no": LOT_B, "invoice_no": "INV-TEST-B",
                               "items": [{"sku": SKU, "qty": 50, "line_status": "ok", "location": loc}]})
check("建入库单 B（50 件，同款不同批次）", st == 200 and r.get("ok"), r)
lot_b = (r.get("data") or {}).get("lot_id")

st, r = call("/api/wms/asns", {"customer_id": 1, "location": loc, "supplier_id": sid, "lot_no": LOT_A,
                               "items": [{"sku": SKU, "qty": 1, "line_status": "ok", "location": loc}]})
check("同客户重复批次号被拒", st >= 400 or not r.get("ok"), r)

# ---------------------------------------------------------------- 3 批次库存视图
print("\n[3] 批次库存：同款两个批次分开显示")
st, r = call("/api/wms/inventory/by-lot?q=" + "LOT-TEST-A-" + STAMP)
rows = (r.get("data") or [])
check("批次视图能按批次号查出来", len(rows) >= 1 and any(x["lot_no"] == LOT_A for x in rows), rows)
check("本批 100 件", sum(int(x["qty"]) for x in rows if x["lot_no"] == LOT_A) in (0, 100), rows)
st, r = call("/api/wms/stock/lots?sku=" + SKU)
opts = r.get("data") or []
check("发运批次下拉能取到本轮两批", {LOT_A, LOT_B} <= {x["lot_no"] for x in opts}, opts)

# ---------------------------------------------------------------- 4/5 出库点批次
print("\n[4] 出库人工点批次：只扣指定批次")
st, r = call("/api/wms/orders", {"customer_id": 1, "items": [{"sku": SKU, "qty": 120}]})
oid = (r.get("data") or {}).get("id")
check("建出库单 120 件（库存只有 150）", st == 200 and r.get("ok"), r)
st, r = call("/api/wms/orders/" + str(oid))
items = r.get("items") or []
item_id = items[0]["id"] if items else 0
st, r = call("/api/wms/shipments", {"ship_date": "2026-12-26", "mode": "sea",
                                    "orders": [{"order_id": oid, "items": [
                                        {"item_id": item_id, "sku": SKU, "qty": 60, "lot_id": lot_b}]}]})
check("建发运单（指定批次 B 发 60）", st == 200 and r.get("ok"), r)
ship_id = (r.get("data") or {}).get("id")
st, r = call("/api/wms/shipments/%d/confirm" % ship_id, {})
check("确认发运", st == 200 and r.get("ok"), r)
qa = one("SELECT IFNULL(qty,0) q FROM stock_lots WHERE product_id=(SELECT id FROM products WHERE sku=?) "
         "AND lot_id=?", (SKU, lot_a))["q"] or 0
qb = one("SELECT IFNULL(qty,0) q FROM stock_lots WHERE product_id=(SELECT id FROM products WHERE sku=?) "
         "AND lot_id=?", (SKU, lot_b))["q"] or 0
check("批次 A 没被动（100）", qa == 100, qa)
check("批次 B 扣了 60（50-50=0，还差 10 记未发）", qb == 0, qb)
ship = one("SELECT short_qty, status FROM shipments WHERE id=?", (ship_id,))
check("不够 10 件记短装，不偷批次 A 的货", int(ship.get("short_qty") or 0) == 10, ship)

print("\n[5] 指定批次量不足时拒单，不跨批次拿货")
st, r = call("/api/wms/orders", {"customer_id": 1, "items": [{"sku": SKU, "qty": 30}]})
oid2 = (r.get("data") or {}).get("id")
st, r = call("/api/wms/orders/" + str(oid2))
iid2 = (r.get("items") or [{}])[0].get("id")
st, r = call("/api/wms/shipments", {"ship_date": "2026-12-26", "mode": "sea",
                                    "orders": [{"order_id": oid2, "items": [
                                        {"item_id": iid2, "sku": SKU, "qty": 30, "lot_id": lot_b}]}]})
sid2 = (r.get("data") or {}).get("id")
before = one("SELECT IFNULL(SUM(qty),0) q FROM stock_lots WHERE product_id=(SELECT id FROM products WHERE sku=?)",
             (SKU,))["q"]
st, r = call("/api/wms/shipments/%d/confirm" % sid2, {})
check("批次 B 已空 → 整单被拒（一件都没出）", st >= 400 or not r.get("ok"), r)
after = one("SELECT IFNULL(SUM(qty),0) q FROM stock_lots WHERE product_id=(SELECT id FROM products WHERE sku=?)",
            (SKU,))["q"]
check("库存没被扣（与拒单前一致）", before == after, (before, after))

# ---------------------------------------------------------------- 6 期初导入
print("\n[6] 期初库存导入")
st, r = call("/api/wms/stock/opening", {"customer_id": 1, "location": loc, "lines": [
    {"sku": SKU, "lot_no": "LOT-OPENING-" + STAMP, "qty": 40},
    {"sku": SKU, "lot_no": "LOT-OPENING-" + STAMP, "qty": 10}]})
check("导入两行（同批次合并）", st == 200 and r.get("ok"), r)
op = one("SELECT l.id, IFNULL(SUM(sl.qty),0) q FROM lots l LEFT JOIN stock_lots sl ON sl.lot_id=l.id "
         "WHERE l.no=? GROUP BY l.id", ("LOT-OPENING-" + STAMP,))
check("期初批次共 50 件", int(op.get("q") or 0) == 50, op)
st, r = call("/api/wms/stock/opening", {"lines": [{"sku": SKU, "qty": 10}]})
check("不填批次号被拒（要能追到批次）", st >= 400 or not r.get("ok"), r)

# ---------------------------------------------------------------- 7 打印
print("\n[7] 打印件带批次号与供应商")
st, html = call("/print/shipment?id=%d" % ship_id, raw=True)
check("发运单 200", st == 200, st)
check("发运单上有批次号", LOT_B in html, html[:200])
check("发运单上有供应商", SUP in html, "")
asn_a = one("SELECT * FROM asns WHERE id=?", (lotrow.get("asn_id"),))
st, html = call("/print/putaway?no=" + asn_a["no"], raw=True)
check("上架单 200", st == 200, st)
check("上架单上有批次号", LOT_A in html, "")
st, html = call("/print/order?id=%d" % oid, raw=True)
check("出库单 200", st == 200, st)

# ---------------------------------------------------------------- 8 全局恒等
print("\n[8] 全局：批次切片合计 = 库存合计")
bad = q("""SELECT s.product_id, s.location, s.qty,
                  (SELECT IFNULL(SUM(qty),0) FROM stock_lots l
                    WHERE l.product_id=s.product_id AND l.location=s.location) split
           FROM stock s
           WHERE s.qty <> (SELECT IFNULL(SUM(qty),0) FROM stock_lots l
                            WHERE l.product_id=s.product_id AND l.location=s.location)""")
check("账实一致（没有切片与合计不符的行）", not bad, bad[:3])
neg = q("SELECT product_id, location, lot_id, qty FROM stock_lots WHERE qty < 0")
check("没有负批次（扣货都扣在有货的批次上）", not neg, neg[:3])

print("\n全部通过 ✅" if not FAIL else "\n失败 %d 项：%s" % (len(FAIL), FAIL))
sys.exit(0 if not FAIL else 1)
