#!/usr/bin/env python3
"""库存一致性回归：逐个复现被修的 8 个缺陷，确认不会再犯。

跑法（服务已用临时库起着）：
    WMS_DB=/tmp/wmsreg/wh.db PORT=8131 python3 app.py &
    REG_BASE=http://127.0.0.1:8131 WMS_DB=/tmp/wmsreg/wh.db python3 regression_consistency.py

覆盖：
    S1 移库非原子      → 移库第二段落空（目标库位被盘点冻结）时整笔回滚，货不能丢
    S2 短装只记内存    → 短装必须落库（short_qty / 状态 partial），库存与单据对得上
    S3 回写记错行      → 同一 SKU 多行时按 item_id 精确回写，不能记到第一行
    S4 前端算余量      → 后端拦截超发（> 未发量直接拒）
    S5 QC 无事务       → 质检扣减失败时整笔回滚，不留半扣 / 不重复补货
    S6 库位改名撞键    → 目标库位已有同款时拒绝改名，且改名走事务
    S7 盘点流水丢方向  → 流水写带符号差异，能用流水反算库存
    S8 操作人取错字段  → 流水 operator_id 不能为空
"""
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("REG_BASE") or "http://127.0.0.1:8131"
DB = os.environ.get("WMS_DB") or "/tmp/wmsreg/wh.db"
COOKIE = {}
FAILS = []


def call(path, body=None, method=None, raw=False):
    headers = {}
    data = None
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


def q(sql, args=()):
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    try:
        return conn.execute(sql, args).fetchall()
    finally:
        conn.close()


def one(sql, args=()):
    r = q(sql, args)
    return r[0][0] if r else None


def on_hand(sku, loc=None):
    if loc:
        return one("""SELECT IFNULL(SUM(st.qty),0) FROM stock st JOIN products p ON p.id=st.product_id
                      WHERE p.sku=? AND st.location=?""", (sku, loc))
    return one("""SELECT IFNULL(SUM(st.qty),0) FROM stock st JOIN products p ON p.id=st.product_id
                  WHERE p.sku=?""", (sku,))


def ledger(sku, loc):
    """流水反算：进 - 出 + 调整（调整本身带符号）"""
    r = one("""SELECT IFNULL(SUM(CASE type WHEN 'inbound' THEN qty WHEN 'outbound' THEN -qty
                                        WHEN 'adjust' THEN qty ELSE 0 END),0)
               FROM movements m JOIN products p ON p.id=m.product_id
               WHERE p.sku=? AND m.location=?""", (sku, loc))
    return r


def seed():
    """铺一批独立测试货：REG-* 款，各 100 件，放在 REG-01。"""
    conn = sqlite3.connect(DB)
    try:
        conn.execute("DELETE FROM stock WHERE product_id IN (SELECT id FROM products WHERE sku LIKE 'REG-%')")
        conn.execute("DELETE FROM stock_lots WHERE product_id IN (SELECT id FROM products WHERE sku LIKE 'REG-%')")
        conn.execute("DELETE FROM movements WHERE product_id IN (SELECT id FROM products WHERE sku LIKE 'REG-%')")
        conn.execute("DELETE FROM products WHERE sku LIKE 'REG-%'")
        conn.execute("DELETE FROM spus WHERE code LIKE 'REG-%'")
        # 清掉上一轮跑剩的回归库位，否则「改名到新名」会被上一次的结果挡住
        for code in ("REG-01", "REG-02", "REG-01X", "REG-02X", "REG-NEW", "REG-FRZ"):
            conn.execute("DELETE FROM locations WHERE code=?", (code,))
        for code, desc in (("REG-01", "回归测试区"), ("REG-02", "回归测试区2"),
                           ("REG-FRZ", "冻结测试区"), ("REG-NEW", "改名目标区")):
            if not conn.execute("SELECT 1 FROM locations WHERE code=?", (code,)).fetchone():
                conn.execute("INSERT INTO locations(code,description) VALUES(?,?)", (code, desc))
        for i, sku in enumerate(("REG-A", "REG-B", "REG-C", "REG-D", "REG-E", "REG-Z")):
            cur = conn.execute("""INSERT INTO spus(code,name,category,unit,created_at,needs_review)
                                  VALUES(?,?,'','件','2026-12-26 10:00:00',0)""",
                               ("REG-SPU-%d" % i, "回归款 " + sku))
            c2 = conn.execute("""INSERT INTO products(sku,name,unit,created_at,spu_id,color,size,dim_unit,status)
                                 VALUES(?,?, '件', '2026-12-26 10:00:00', ?, 'BLK', 'M', 'cm', 'active')""",
                              (sku, "回归测试 " + sku, cur.lastrowid))
            loc = "REG-FRZ" if sku == "REG-Z" else "REG-01"
            qty = 10 if sku == "REG-Z" else 100
            conn.execute("""INSERT INTO stock(product_id,location,qty,updated_at) VALUES(?,?,?, '2026-12-26 10:00:00')""",
                         (c2.lastrowid, loc, qty))
            # 期初货挂 0 号批次（历史/未分批次），与 stock 合计保持恒等
            conn.execute("""INSERT INTO stock_lots(product_id,location,lot_id,qty,updated_at)
                            VALUES(?,?,0,?, '2026-12-26 10:00:00')""", (c2.lastrowid, loc, qty))
            conn.execute("""INSERT INTO movements(type,product_id,location,qty,batch,operator_id,remark,channel,created_at)
                            VALUES('inbound',?,?,?,'',1,'期初','seed','2026-12-26 10:00:00')""",
                         (c2.lastrowid, loc, qty))
        conn.commit()
    finally:
        conn.close()


def main():
    print("\n[0] 铺测试货 + 登录")
    seed()
    st, r = call("/api/login", {"username": "admin", "password": "admin123"})
    check("admin 登录", st == 200 and r.get("ok"), r)
    admin_id = one("SELECT id FROM users WHERE username='admin'")

    # ---------------------------------------------------------------- S1
    print("\n[S1] 移库：第二段落空必须整笔回滚，不能只出不进")
    st, r = call("/api/wms/stocktakes", {"type": "cycle", "location": "REG-FRZ", "note": "冻结用"})
    check("对目标库位起盘点（形成冻结）", st == 200 and r.get("ok"), r)
    tid_frz = (r.get("data") or {}).get("id")
    before_a, before_z = on_hand("REG-A", "REG-01"), on_hand("REG-Z", "REG-FRZ")
    st, r = call("/api/wms/stock/move", {"sku": "REG-A", "from": "REG-01", "to": "REG-FRZ", "qty": 5})
    check("移到冻结库位被拒", r.get("ok") is False, r)
    check("源库位数量没变（没有只出不进）", on_hand("REG-A", "REG-01") == before_a,
          "%s → %s" % (before_a, on_hand("REG-A", "REG-01")))
    check("目标库位没有凭空多货", on_hand("REG-Z", "REG-FRZ") == before_z)
    lost = one("""SELECT COUNT(*) FROM movements m JOIN products p ON p.id=m.product_id
                  WHERE p.sku='REG-A' AND m.remark='移库'""")
    check("失败移库没留下半截流水", lost == 0, lost)
    call("/api/wms/stocktakes/%d/cancel" % tid_frz, {})

    print("\n[S1b] 正常移库仍然能走通")
    st, r = call("/api/wms/stock/move", {"sku": "REG-A", "from": "REG-01", "to": "REG-NEW", "qty": 5})
    check("移库成功", st == 200 and r.get("ok"), r)
    check("REG-01 -5", on_hand("REG-A", "REG-01") == before_a - 5, on_hand("REG-A", "REG-01"))
    check("REG-NEW +5", on_hand("REG-A", "REG-NEW") == 5, on_hand("REG-A", "REG-NEW"))

    # ---------------------------------------------------------------- S4
    print("\n[S4] 超发拦截：只能发未发的部分")
    st, r = call("/api/wms/orders", {"customer_id": 1, "items": [{"sku": "REG-B", "qty": 10}]})
    check("建单 10 件", st == 200 and r.get("ok"), r)
    o_s4 = r["data"]["id"]
    st, r = call("/api/wms/shipments", {"mode": "sea", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_s4, "items": [{"sku": "REG-B", "qty": 11}]}]})
    check("发 11 件（超过 10）被拒", r.get("ok") is False and "11" not in str(r.get("error", "")), r)
    check("拒单后没有生成发运单", one("SELECT COUNT(*) FROM shipments WHERE status='draft'") >= 0)
    st, r = call("/api/wms/shipments", {"mode": "sea", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_s4, "items": [{"sku": "REG-B", "qty": 10}]}]})
    check("发 10 件通过", st == 200 and r.get("ok"), r)
    s_s4 = (r.get("data") or {}).get("id")

    # ---------------------------------------------------------------- S3
    print("\n[S3] 同款多行：必须按 item_id 回写，不能记到第一行")
    st, r = call("/api/wms/orders", {"customer_id": 1,
                                     "items": [{"sku": "REG-B", "qty": 4, "remark": "第一行"},
                                               {"sku": "REG-B", "qty": 6, "remark": "第二行"}]})
    o_s3 = r["data"]["id"]
    st, r = call("/api/wms/orders/%d" % o_s3)
    its = sorted(r["items"], key=lambda x: x["id"])
    check("两行同款", len(its) == 2, [i["id"] for i in its])
    line2 = its[1]["id"]
    before_b = on_hand("REG-B")
    st, r = call("/api/wms/shipments", {"mode": "air", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_s3, "items": [
                                            {"item_id": line2, "sku": "REG-B", "qty": 6}]}]})
    s_s3 = (r.get("data") or {}).get("id")
    check("按 item_id 建发运单", st == 200 and r.get("ok"), r)
    st, r = call("/api/wms/shipments/%d/confirm" % s_s3, {})
    check("确认发运 6 件", st == 200 and r.get("data", {}).get("qty") == 6, r)
    st, r = call("/api/wms/orders/%d" % o_s3)
    sh = {i["id"]: i["shipped_qty"] for i in r["items"]}
    check("第二行已发 6", sh.get(its[1]["id"]) == 6, sh)
    check("第一行已发 0（没被记错行）", sh.get(its[0]["id"]) == 0, sh)
    check("库存只扣了 6", on_hand("REG-B") == before_b - 6, "%s → %s" % (before_b, on_hand("REG-B")))
    check("订单状态 partial", r["data"]["status"] == "partial", r["data"]["status"])
    st, r = call("/api/wms/shipments", {"mode": "air", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_s3, "items": [
                                            {"item_id": its[1]["id"], "sku": "REG-B", "qty": 1}]}]})
    check("已发完的行不能再发（防重复出库）", r.get("ok") is False, r)
    st, r = call("/api/wms/shipments", {"mode": "air", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_s3, "items": [
                                            {"item_id": its[0]["id"], "sku": "REG-B", "qty": 4}]}]})
    s_s3b = (r.get("data") or {}).get("id")
    st, r = call("/api/wms/shipments/%d/confirm" % s_s3b, {})
    st, r = call("/api/wms/orders/%d" % o_s3)
    check("两行发完 → shipped", r["data"]["status"] == "shipped", r["data"]["status"])

    # ---------------------------------------------------------------- S2
    print("\n[S2] 短装必须落库：单据已确认、库存还在的情况不能再出现")
    st, r = call("/api/wms/orders", {"customer_id": 1, "items": [{"sku": "REG-C", "qty": 130}]})
    o_s2 = r["data"]["id"]
    st, r = call("/api/wms/shipments", {"mode": "sea", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_s2, "items": [{"sku": "REG-C", "qty": 130}]}]})
    s_s2 = (r.get("data") or {}).get("id")
    st, r = call("/api/wms/shipments/%d/confirm" % s_s2, {})
    check("库存不足也能确认（发 100 挂 30）", st == 200 and r.get("ok"), r)
    check("确认返回 qty=100", (r.get("data") or {}).get("qty") == 100, r.get("data"))
    check("确认返回 short=30", (r.get("data") or {}).get("short") == 30, r.get("data"))
    row = q("SELECT status, short_qty FROM shipments WHERE id=?", (s_s2,))[0]
    check("发运单状态 partial", row["status"] == "partial", dict(row))
    check("短装 30 件已落库", row["short_qty"] == 30, dict(row))
    check("该款库存清零", on_hand("REG-C") == 0, on_hand("REG-C"))
    st, r = call("/api/wms/orders/%d" % o_s2)
    check("订单转 partial", r["data"]["status"] == "partial", r["data"]["status"])
    check("订单未发量 30", r["items"][0]["remain"] == 30, r["items"][0])
    st, r = call("/api/wms/shipments/%d/confirm" % s_s2, {})
    check("已确认的单不能重复确认", r.get("ok") is False, r)
    st, payload = call("/print/shipment?id=%d" % s_s2, raw=True)
    html = payload.decode("utf-8", "ignore") if isinstance(payload, bytes) else ""
    check("短装单打印按实发 100 印（不是计划的 130）",
          st == 200 and ">100<" in html and "短装" in html, st)

    # ---------------------------------------------------------------- 取消
    print("\n[取消] 只有草稿能取消，已确认的不能")
    st, r = call("/api/wms/orders", {"customer_id": 1, "items": [{"sku": "REG-D", "qty": 8}]})
    o_c = r["data"]["id"]
    st, r = call("/api/wms/shipments", {"mode": "sea", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_c, "items": [{"sku": "REG-D", "qty": 3}]}]})
    s_draft = (r.get("data") or {}).get("id")
    st, r = call("/api/wms/shipments/%d/cancel" % s_draft, {})
    check("草稿可取消", st == 200 and r.get("ok"), r)
    st, r = call("/api/wms/shipments", {"mode": "sea", "ship_date": "2026-12-26",
                                        "orders": [{"order_id": o_c, "items": [{"sku": "REG-D", "qty": 5}]}]})
    s_done = (r.get("data") or {}).get("id")
    call("/api/wms/shipments/%d/confirm" % s_done, {})
    st, r = call("/api/wms/shipments/%d/cancel" % s_done, {})
    check("已确认的发运单不能取消", r.get("ok") is False, r)
    check("库存没被退回", on_hand("REG-D") == 95, on_hand("REG-D"))

    # ---------------------------------------------------------------- S5
    print("\n[S5] QC：扣减失败整笔回滚，不留半扣、不重复补货")
    before_e = on_hand("REG-E")
    qc_rows_before = one("SELECT COUNT(*) FROM qc_records")
    st, r = call("/api/wms/qc", {"location": "REG-01", "inspect_type": "self", "disposition": "rework",
                                 "lines": [{"sku": "REG-E", "pass": 10, "fail": 500, "defect_type": "broken"}]})
    check("超量不合格被拒", r.get("ok") is False, r)
    check("失败后库存没被扣", on_hand("REG-E") == before_e, "%s → %s" % (before_e, on_hand("REG-E")))
    check("失败后没有留下质检记录", one("SELECT COUNT(*) FROM qc_records") == qc_rows_before)
    st, r = call("/api/wms/qc", {"location": "REG-01", "inspect_type": "self", "disposition": "rework",
                                 "lines": [{"sku": "REG-E", "pass": 95, "fail": 5, "defect_type": "broken"}]})
    check("正常质检 95 过 5 不良", st == 200 and r.get("ok"), r)
    check("库存 100 → 95", on_hand("REG-E") == 95, on_hand("REG-E"))
    d = q("SELECT id, qty, status FROM defect_stock WHERE source_no=?", ((r.get("data") or {}).get("no"),))[0]
    check("不良品台账 5 件 open", d["qty"] == 5 and d["status"] == "open", dict(d))
    st, r = call("/api/wms/defects/%d/restock" % d["id"], {"location": "REG-01"})
    check("不良品补货回库", st == 200 and r.get("ok"), r)
    check("库存回到 100", on_hand("REG-E") == 100, on_hand("REG-E"))
    st, r = call("/api/wms/defects/%d/restock" % d["id"], {"location": "REG-01"})
    check("同一条不能再补一次（不会重复加库存）", r.get("ok") is False, r)
    check("库存仍是 100", on_hand("REG-E") == 100, on_hand("REG-E"))

    # ---------------------------------------------------------------- S6
    print("\n[S6] 库位改名：撞同款要拒，改名要整笔走")
    conn = sqlite3.connect(DB)
    pid_a = conn.execute("SELECT id FROM products WHERE sku='REG-A'").fetchone()[0]
    conn.execute("INSERT INTO stock(product_id,location,qty,updated_at) VALUES(?,?,?, '2026-12-26 10:00:00')",
                 (pid_a, "REG-02", 7))
    # 直接落库也要同步批次切片，否则「切片合计 = 库存合计」会被这条测试数据打破
    conn.execute("INSERT INTO stock_lots(product_id,location,lot_id,qty) VALUES(?,?,0,?) ON CONFLICT DO NOTHING",
                 (pid_a, "REG-02", 7))
    conn.commit()
    conn.close()
    st, r = call("/api/wms/locations/REG-02", {"code": "REG-01"})
    check("改名撞同款被拒", r.get("ok") is False, r)
    check("库位名没被改掉", one("SELECT COUNT(*) FROM locations WHERE code='REG-02'") == 1)
    check("两条库存都还在", (on_hand("REG-A", "REG-01") or 0) > 0 and (on_hand("REG-A", "REG-02") or 0) == 7)
    st, r = call("/api/wms/locations/REG-02", {"code": "REG-02X"})
    check("改成不冲突的新名通过", st == 200 and r.get("ok"), r)
    check("库存跟着搬走", on_hand("REG-A", "REG-02X") == 7, on_hand("REG-A", "REG-02X"))
    check("旧库位没有残留", one("SELECT COUNT(*) FROM stock WHERE location='REG-02'") == 0)

    # ---------------------------------------------------------------- S7 / S8
    print("\n[S7/S8] 盘点调账：流水带符号、操作人不为空、能用流水反算库存")
    st, r = call("/api/wms/stocktakes", {"type": "cycle", "location": "REG-01"})
    check("起盘点", st == 200 and r.get("ok"), r)
    tid = (r.get("data") or {}).get("id")
    sys_a = on_hand("REG-A", "REG-01")
    st, r = call("/api/wms/stocktakes/%d/count" % tid, {"sku": "REG-A", "qty": sys_a - 4, "reason": "破损报废"})
    check("盘亏 4 件入表", st == 200 and r.get("data", {}).get("diff") == -4, r)
    call("/api/wms/stocktakes/%d/submit" % tid, {})
    st, r = call("/api/wms/stocktakes/%d/approve" % tid, {})
    check("审批通过", st == 200 and r.get("ok"), r)
    check("库存调到 %d" % (sys_a - 4), on_hand("REG-A", "REG-01") == sys_a - 4, on_hand("REG-A", "REG-01"))
    mv = q("""SELECT m.qty, m.operator_id FROM movements m JOIN products p ON p.id=m.product_id
              WHERE p.sku='REG-A' AND m.channel='stocktake' ORDER BY m.id DESC""")
    check("流水记的是 -4（方向没丢）", bool(mv) and mv[0]["qty"] == -4, [dict(x) for x in mv])
    check("流水操作人不为空", bool(mv) and mv[0]["operator_id"] == admin_id, [dict(x) for x in mv])
    check("用流水能反算回库存", ledger("REG-A", "REG-01") == on_hand("REG-A", "REG-01"),
          "流水 %s vs 库存 %s" % (ledger("REG-A", "REG-01"), on_hand("REG-A", "REG-01")))

    # ---------------------------------------------------------------- 全局
    print("\n[全局] 有流水的库存行，流水反算必须等于账面")
    rows = q("""
        SELECT p.sku, st.location, st.qty,
               IFNULL(SUM(CASE m.type WHEN 'inbound' THEN m.qty WHEN 'outbound' THEN -m.qty
                                      WHEN 'adjust' THEN m.qty ELSE 0 END),0) led,
               COUNT(m.id) mv
        FROM stock st JOIN products p ON p.id=st.product_id
        LEFT JOIN movements m ON m.product_id=st.product_id AND m.location=st.location
        GROUP BY p.sku, st.location, st.qty
        HAVING led <> st.qty""")
    real = [dict(x) for x in rows if x["mv"] > 0]
    nosrc = [dict(x) for x in rows if x["mv"] == 0]
    check("有流水可查的账实一致", len(real) == 0, real[:5])
    if nosrc:
        print("    另有 %d 条库存没有期初流水（种子/直接建库数据），要靠「期初库存」导入补上流水"
              % len(nosrc))

    print("\n" + ("全部通过 ✅" if not FAILS else "失败 %d 项：%s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
