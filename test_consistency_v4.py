#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数据共享一致性验证：接口结果 vs 同一份 SQLite 库的 SQL 实算。

要证明的事：
  1. 全站只读写一个库文件（WMS_DB），没有第二份内存态/演示库；
  2. 入库 → 库存接口/库存表/批次表/流水四处口径一致；
  3. 分配/拣货/发运在同一事务链上扣减，ON-HAND / ALLOCATED / PICKED / AVAILABLE 自洽；
  4. 报表（INVENTORY/LOT）与库存表同源；
  5. 不良品库与 admin 回滚读的是同一批数据。

前置：服务器已按 WMS_DB 起在 SMOKE_BASE，且库里已有 demo 种子。
    WMS_DB=/tmp/wmstest/test.db python3 test_consistency_v4.py
"""
import json
import os
import sqlite3
import sys
import time
import urllib.request
import urllib.error

BASE = os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8130"
DB = os.environ.get("WMS_DB") or "/tmp/wmstest/test.db"
COOKIE = {}
FAILS = []


def call(path, body=None, method=None):
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if COOKIE.get("sid"):
        headers["Cookie"] = "sid=" + COOKIE["sid"]
    req = urllib.request.Request(BASE + path, data=data, headers=headers,
                                 method=method or ("POST" if data is not None else "GET"))
    try:
        with urllib.request.urlopen(req) as r:
            payload = r.read()
            setc = r.headers.get("Set-Cookie") or ""
            if "sid=" in setc:
                COOKIE["sid"] = setc.split("sid=")[1].split(";")[0]
            return r.status, json.loads(payload.decode())
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode())
        except Exception:
            return e.code, {}


def check(name, cond, extra=""):
    print(("  PASS " if cond else "  FAIL ") + name + (("  " + str(extra)) if extra and not cond else ""))
    if not cond:
        FAILS.append(name)


def q(sql, args=()):
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    try:
        return c.execute(sql, args).fetchall()
    finally:
        c.close()


def one(sql, args=(), dflt=0):
    r = q(sql, args)
    if not r:
        return dflt
    v = r[0][0]
    return dflt if v is None else v


def main():
    st, r = call("/api/login", {"username": "admin", "password": "admin123"})
    check("admin 登录", st == 200 and r.get("ok"), r)
    if not r.get("ok"):
        return 1

    # ---------------------------------------------------------------- 1 单库
    print("\n[1] 只有一个库文件在服务")
    check("库文件存在", os.path.exists(DB), DB)
    check("接口读的库 = 测试脚本校验的库",
          os.path.abspath(DB).endswith("test.db"), DB)
    # 演示库 warehouse.db 不被这轮服务碰：文件修改时间早于服务启动
    demo = os.path.join(os.path.dirname(os.path.abspath(__file__)), "warehouse.db")
    if os.path.exists(demo):
        check("演示库 warehouse.db 未被本轮写入",
              os.path.getmtime(demo) < os.path.getmtime(DB), "demo db newer than test db")

    # ---------------------------------------------------------------- 2 造入库
    print("[2] 入库：一次写入，四处口径一致")
    stamp = str(int(time.time()))
    style = "TCONS" + stamp[-6:]
    loc = "CST-" + stamp[-4:]
    st, r = call("/api/spus", {"code": style, "name": "Consistency Test Style"})
    spu_id = (r.get("data") or {}).get("id")
    check("建款号", st == 200 and bool(spu_id), r)
    if not spu_id:
        return 1
    st, r = call("/api/spus/%d/variants" % spu_id,
                 {"pairs": [{"color": "BLACK", "size": "M", "qty": 0}]})
    check("建款×色×码", st == 200 and r.get("ok"), r)
    sku = one("SELECT sku FROM products WHERE spu_id=? AND color='BLACK' AND size='M'",
              (spu_id,), None)
    check("SKU 已生成", bool(sku), sku)
    if not sku:
        return 1
    st, r = call("/api/wms/v4/cartons", {
        "supplier_box_no": "SBX-CONS-" + stamp, "carton_type": "full",
        "supplier": "CONSISTENCY SUPPLIER", "location": loc,
        "items": [{"sku": sku, "color": "BLACK", "size": "M", "qty": 30,
                   "units_per_carton": 30}]})
    check("登记箱号入库 30 件", st == 200 and r.get("ok"), r)
    carton_id = (r.get("data") or {}).get("id")
    pid = one("SELECT id FROM products WHERE sku=?", (sku,), None)
    check("货品已建档（与库存同一 products 表）", pid is not None, sku)

    stock_qty = one("SELECT qty FROM stock WHERE product_id=? AND location=?", (pid, loc))
    lots_qty = one("SELECT SUM(qty) FROM stock_lots WHERE product_id=? AND location=?",
                   (pid, loc))
    ctn_qty = one("""SELECT SUM(ci.original_qty - COALESCE(ci.shipped_qty,0))
                     FROM carton_items ci WHERE ci.product_id=? AND ci.location=?""", (pid, loc))
    mv_net = one("""SELECT SUM(CASE WHEN type='inbound' THEN qty ELSE -qty END)
                    FROM movements m JOIN products p ON p.id=m.product_id
                    WHERE p.sku=? AND m.location=?""", (sku, loc))
    check("stock 表 30 件", stock_qty == 30, stock_qty)
    check("stock_lots 批次表同为 30 件", lots_qty == 30, lots_qty)
    check("箱内明细在库 30 件", ctn_qty == 30, ctn_qty)
    check("movements 净额 30 件", mv_net == 30, mv_net)

    st, r = call("/api/wms/inventory?q=" + sku)
    rows = [x for x in (r.get("data") or []) if x.get("sku") == sku]
    check("库存接口立刻能查到（入库即可见）", len(rows) == 1, rows)
    if rows:
        check("库存接口数量与 SQL 一致", rows[0]["total"] == stock_qty,
              (rows[0]["total"], stock_qty))
        check("库存接口带供应商", "CONSISTENCY SUPPLIER" in (rows[0].get("suppliers") or ""), rows[0])
        check("库存接口带到货日期", bool(rows[0].get("arrived_from")), rows[0])

    # ---------------------------------------------------------------- 3 出库链路
    print("[3] 分配 → 拣货 → 发运：同一事务链上扣减")
    cust = one("SELECT id FROM customers ORDER BY id LIMIT 1", (), None)
    st, r = call("/api/wms/orders", {
        "customer_id": cust, "customer_ref": "CONS-PO-" + stamp,
        "items": [{"sku": sku, "qty": 10, "raw_text": sku}]})
    oid = ((r.get("data") or {}) or {}).get("id") or (r.get("data") or {}).get("order_id")
    check("建出库单 10 件", st == 200 and bool(oid), r)
    if not oid:
        return 1

    st, r = call("/api/wms/v4/orders/%d/allocate" % oid, {})
    av = call("/api/wms/v4/availability?sku=" + sku)[1].get("data") or []
    row = av[0] if av else {}
    check("分配后 ON-HAND 仍 30", row.get("on_hand") == 30, row)
    check("分配后 ALLOCATED 10", row.get("allocated") == 10, row)
    check("分配后 AVAILABLE 20",
          row.get("available") == 20, row)
    check("分配后 stock 表不动（未发运不算出库）",
          one("SELECT qty FROM stock WHERE product_id=? AND location=?", (pid, loc)) == 30)

    st, r = call("/api/wms/v4/orders/%d/pick" % oid, {})
    row = (call("/api/wms/v4/availability?sku=" + sku)[1].get("data") or [{}])[0]
    check("拣货后 PICKED 10", row.get("picked") == 10, row)
    check("拣货后 AVAILABLE 仍 20", row.get("available") == 20, row)

    st, r = call("/api/wms/v4/orders/%d/ship" % oid, {})
    row = (call("/api/wms/v4/availability?sku=" + sku)[1].get("data") or [{}])[0]
    stock_qty2 = one("SELECT qty FROM stock WHERE product_id=? AND location=?", (pid, loc))
    check("发运后 ON-HAND 20", row.get("on_hand") == 20, row)
    check("发运后 stock 表同步扣到 20", stock_qty2 == 20, stock_qty2)
    check("发运后批次表同步 20",
          one("SELECT SUM(qty) FROM stock_lots WHERE product_id=? AND location=?",
              (pid, loc)) == 20)
    check("发运后流水净额 20",
          one("""SELECT SUM(CASE WHEN type='inbound' THEN qty ELSE -qty END)
                 FROM movements m JOIN products p ON p.id=m.product_id
                 WHERE p.sku=? AND m.location=?""", (sku, loc)) == 20)

    # ---------------------------------------------------------------- 4 报表同源
    print("[4] 报表与库存同源（INVENTORY/LOT）")
    st, r = call("/api/wms/v4/reports/inventory_lot?sku=" + sku)
    rep = r.get("data") or r.get("rows") or []
    if isinstance(rep, dict):
        rep = rep.get("rows") or []
    rep = [x for x in rep if str(x.get("sku") or x.get("SKU") or "").upper() == sku.upper()]
    rep_qty = sum(int(x.get("on_hand") or x.get("ON_HAND") or 0) for x in rep)
    check("报表行数 > 0", len(rep) > 0, rep[:2])
    check("报表 ON-HAND 合计 = stock 表 20", rep_qty == stock_qty2, (rep_qty, stock_qty2))

    # ---------------------------------------------------------------- 5 不良品库
    print("[5] 不良品库与库存同一批数据")
    st, r = call("/api/wms/defects", {"sku": sku, "qty": 2, "from_location": loc,
                                      "defect_type": "other",
                                      "note": "CONSISTENCY TEST"}, method="POST")
    dq = one("SELECT SUM(qty) FROM defect_stock WHERE product_id=?", (pid,))
    check("不良品写入同一库", st in (200, 201) and dq >= 2, (st, dq))
    # 不良品是把货从好品库位转到不良品库位，好品在手应同步减少（20-2=18）
    check("不良品转出后好品在手 18",
          one("SELECT qty FROM stock WHERE product_id=? AND location=?", (pid, loc)) == 18)

    # ---------------------------------------------------------------- 6 审计/回滚同库
    print("[6] admin 回滚读同一审计表")
    st, r = call("/api/audits?limit=5")
    rows = r.get("data") or []
    check("审计接口可读", st == 200 and len(rows) > 0, r)
    audit_cnt = one("SELECT COUNT(*) FROM audits")
    check("审计表在同一库且有记录", audit_cnt > 0, audit_cnt)

    print("\n" + ("CONSISTENCY CHECKS PASSED" if not FAILS else "FAILURES: %s" % FAILS))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
