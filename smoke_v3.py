#!/usr/bin/env python3
"""V3「办公室版」端到端自测脚本。

跑法（服务已在 8130 起着、库是 reset_demo 之后的状态）：
    python3 smoke_v3.py
每一步都有断言，失败会直接指出是哪一环。
"""
import json
import os
import sys
import time
import urllib.request
import urllib.parse

BASE = os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8130"
COOKIE = {}


def call(path, body=None, method=None, cookie=True, raw=False):
    url = BASE + path
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if cookie and COOKIE.get("sid"):
        headers["Cookie"] = "sid=" + COOKIE["sid"]
    req = urllib.request.Request(url, data=data, headers=headers,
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


FAILS = []


def check(name, cond, extra=""):
    print(("  ✓ " if cond else "  ✗ ") + name + (("  " + str(extra)) if (extra and not cond) else ""))
    if not cond:
        FAILS.append(name)


def main():
    print("\n[1] 登录")
    st, r = call("/api/login", {"username": "admin", "password": "admin123"})
    check("admin 登录", st == 200 and r.get("ok"), r)

    print("\n[2] 矩阵入库：建单即入库 + 差异 + 待确认")
    st, r = call("/api/wms/asns", {
        "customer_id": 1, "container_no": "MSKU7654321", "bl_no": "BL-T-001",
        "arrived_date": "2026-12-20", "charge_usd": 480, "charge_note": "本批共 20 箱",
        "location": "A-01",
        "items": [
            {"sku": "SPU-1003-03", "qty": 60, "expected_qty": 60},
            {"sku": "SPU-1003-04", "qty": 38, "expected_qty": 40, "diff_type": "short",
             "remark": "短装 2 件，客户已知"},
            {"sku": "SPU-1004-05", "qty": 25, "line_status": "pending", "remark": "箱体破损待确认"},
        ]})
    check("入库单建成", st == 200 and r.get("ok"), r)
    asn_id, asn_no = r["data"]["id"], r["data"]["no"]
    check("只入账 ok 行（98 件）", r["data"]["qty"] == 98, r["data"])

    st, r = call("/api/wms/asns/%d" % asn_id)
    check("批次余量 98（pending 不算）", r["data"]["remaining"] == 98, r["data"]["remaining"])
    check("差异行有 1 条", r["data"]["diff_lines"] == 1, r["data"].get("diff_lines"))

    print("\n[3] 待确认行放行")
    iid = [i["id"] for i in r["items"] if i["line_status"] == "pending"][0]
    st, r2 = call("/api/wms/asns/%d/item/%d/release" % (asn_id, iid), {"location": "A-01"})
    check("放行成功", st == 200 and r2.get("ok"), r2)
    st, r = call("/api/wms/asns/%d" % asn_id)
    check("放行后余量 123", r["data"]["remaining"] == 123, r["data"]["remaining"])

    print("\n[4] 零校验建出库单（含系统里没有的款）")
    st, r = call("/api/wms/orders", {
        "customer_id": 1, "due_date": "2026-12-30", "remark": "缺的等下一柜",
        "items": [
            {"sku": "SPU-1003-03", "qty": 60},
            {"sku": "SPU-1003-04", "qty": 38, "remark": "按客户要求换吊牌"},
            {"sku": "CUST-XYZ-999", "qty": 5, "remark": "客户表头写 item，系统里没有"},
        ]})
    check("出库单建成（不因缺货阻断）", st == 200 and r.get("ok"), r)
    oid, ono = r["data"]["id"], r["data"]["no"]
    check("缺口合计 5 件（未匹配行全算缺口）", r["data"]["short"] == 5, r["data"])

    st, r = call("/api/wms/orders/%d" % oid)
    states = [(i.get("sku") or i.get("raw_text"), i["line_state"]) for i in r["items"]]
    check("未匹配行保留客户原文", any("CUST-XYZ-999" in (x[0] or "") for x in states), states)
    check("未匹配行状态 unmatched", ("CUST-XYZ-999", "unmatched") in states, states)
    check("行备注落库", any(i.get("remark") for i in r["items"]), [i.get("remark") for i in r["items"]])

    print("\n[5] 分批发运（先发一半）")
    st, r = call("/api/wms/shipments", {
        "ship_date": "2026-12-22", "mode": "sea", "carrier": "OOCL",
        "doc_no": "OOCL-HK-1", "container_no": "OOCL1234567", "seal_no": "HK998877",
        "vessel_voyage": "EVER 052W", "dest": "Los Angeles",
        "orders": [{"order_id": oid, "items": [
            {"sku": "SPU-1003-03", "qty": 30},
            {"sku": "SPU-1003-04", "qty": 20},
        ]}]})
    check("发运草稿建成", st == 200 and r.get("ok"), r)
    s1 = r["data"]["id"]
    st, r = call("/api/wms/shipments/%d/confirm" % s1, {})
    check("确认发运 50 件", st == 200 and r["data"]["qty"] == 50, r)
    st, r = call("/api/wms/orders/%d" % oid)
    check("订单转 partial", r["data"]["status"] == "partial", r["data"]["status"])

    print("\n[6] 第二批把剩下的发完")
    st, r = call("/api/wms/shipments", {
        "ship_date": "2026-12-23", "mode": "air", "carrier": "CX", "doc_no": "160-12345678",
        "flight_no": "CX880", "dest": "LAX",
        "orders": [{"order_id": oid, "items": [
            {"sku": "SPU-1003-03", "qty": 30},
            {"sku": "SPU-1003-04", "qty": 18},
        ]}]})
    s2 = r["data"]["id"]
    st, r = call("/api/wms/shipments/%d/confirm" % s2, {})
    check("第二批确认 48 件", st == 200 and r["data"]["qty"] == 48, r)
    st, r = call("/api/wms/orders/%d" % oid)
    check("订单转 partial（还有 5 件未匹配没发）", r["data"]["status"] == "partial", r["data"]["status"])

    print("\n[7] 批次清零 → 自动停止计费")
    st, r = call("/api/wms/asns/%d" % asn_id)
    check("该批余量剩 25（先发 98 件，剩 25 件）", r["data"]["remaining"] == 25, r["data"]["remaining"])

    print("\n[8] 计费口径：未清零只在「在库预告」，清零才进当月应收")
    st, r = call("/api/wms/settlement?month=2026-12")
    b = r.get("billing") or {}
    check("结算接口带 billing", bool(b), list(r.keys()))
    check("币种 USD", b.get("currency") == "USD", b.get("currency"))
    open_nos = [x["no"] for x in b.get("open", [])]
    check("本批在预告里", asn_no in open_nos, open_nos)
    mine = [x for x in b.get("open", []) if x["no"] == asn_no]
    check("本批在预告里，金额 480", bool(mine) and abs(mine[0]["charge_usd"] - 480) < 0.01, mine)
    check("合计 = 预告各行相加", abs(sum(x["charge_usd"] for x in b.get("open", []))
                                  - b["totals"]["open_usd"]) < 0.01, b["totals"])

    print("\n[9] 四张打印")
    for path in ("/print/order?no=" + ono, "/print/shipment?no=SHP-%04d" % s1,
                 "/print/putaway?no=" + asn_no, "/print/vas?id=1"):
        st, payload = call(path, raw=True)
        check("打印 %s 返回 200 且是 HTML" % path, st == 200 and b"<html" in payload.lower(), st)

    print("\n[10] 扫码统一入口")
    for code, kind in [("A-01", "location"), (ono, "order"), (asn_no, "asn"),
                       ("SHP-%04d" % s2, "shipment")]:
        st, r = call("/api/scan?code=" + urllib.parse.quote(code))
        check("扫 %s 认出 %s" % (code, kind), st == 200 and r.get("kind") == kind, r)

    print("\n[11] 粘贴导入预览（客户表头写 item / Color / Size / Qty）")
    unk = "CUST-UNK-%d" % int(time.time())
    paste = ("Item\tColor\tSize\tQty\nSPU-1001-01\tBlack\tM\t10\n"
             "Cotton Tee\tNavy\tL\t5\n" + unk + "\tRed\tM\t3")
    st, r = call("/api/wms/import/preview", {"customer_id": 1, "text": paste})
    check("导入预览返回", st == 200 and r.get("ok"), r)
    stats = ((r.get("data") or {}).get("stats") or {})
    check("三行都识别到", stats.get("total") == 3, stats)
    check("至少 1 行精准匹配", (stats.get("ok") or 0) >= 1, stats)
    check("至少 1 行认不出", (stats.get("none") or 0) >= 1, stats)

    print("\n[12] 别名记忆：把客户写法记住后应能匹配")
    st, r = call("/api/wms/aliases", {"customer_id": 1, "alias": unk,
                                      "sku": "SPU-1001-01"})
    check("别名保存", st == 200 and r.get("ok"), r)
    st, r = call("/api/wms/import/preview", {"customer_id": 1, "text": paste})
    check("记住后该行能匹配", ((r.get("data") or {}).get("stats") or {}).get("none") == 0,
          (r.get("data") or {}).get("stats"))

    print("\n[13] 导出")
    st, r = call("/api/wms/exports", {"kind": "billing", "month": "2026-12"})
    check("billing 导出任务建成", st == 200 and r.get("ok"), r)
    eid = (r.get("data") or {}).get("id")
    # 导出改成后台生成：等状态变 Done 再下载
    status = ""
    for _ in range(60):
        st2, r2 = call("/api/wms/exports/%s" % eid)
        status = ((r2.get("data") or {}).get("status") or "")
        if status in ("Done", "Failed"):
            break
        time.sleep(0.3)
    check("billing 导出任务完成", status == "Done", status)
    st, payload = call("/api/wms/exports/%s/file" % eid, raw=True)
    check("billing CSV 内容含 Batch 列", st == 200 and b"Batch" in payload, st)

    # 汇总视图 + Excel 格式也应能出
    st, r = call("/api/wms/exports", {"kind": "inventory", "view": "summary", "format": "xlsx"})
    eid2 = (r.get("data") or {}).get("id")
    for _ in range(60):
        st2, r3 = call("/api/wms/exports/%s" % eid2)
        if ((r3.get("data") or {}).get("status") or "") in ("Done", "Failed"):
            break
        time.sleep(0.3)
    check("库存汇总 Excel 生成", ((r3.get("data") or {}).get("status") or "") == "Done", r3)
    st, payload = call("/api/wms/exports/%s/file" % eid2, raw=True)
    check("xlsx 是压缩包（PK 头）", st == 200 and payload[:2] == b"PK", st)

    print("\n[14] 财务角色：只读 + 导出，改不了任何东西")
    st, r = call("/api/login", {"username": "finance", "password": "finance123"})
    check("finance 登录", st == 200 and r.get("ok"), r)
    st, r = call("/api/wms/orders", {"customer_id": 1, "items": [{"sku": "SPU-1001-01", "qty": 1}]})
    check("finance 建单被拒", st >= 400 or r.get("ok") is False, r)
    st, r = call("/api/wms/exports?kind=billing&month=2026-12", raw=True)
    check("finance 能导出", st == 200, st)
    st, r = call("/api/wms/orders")
    check("finance 能看列表", st == 200 and r.get("ok"), st)

    print("\n[15] 作废保护")
    st, r = call("/api/login", {"username": "admin", "password": "admin123"})
    st, r = call("/api/wms/orders/%d/void" % oid, {"reason": "test"})
    check("已发过货的订单不能作废", st >= 400 or r.get("ok") is False, r)
    st, r = call("/api/wms/asns/%d/void" % asn_id, {"reason": "test"})
    check("已出过货的批次不能作废", st >= 400 or r.get("ok") is False, r)

    print("\n[16] 手机端已下线")
    st, payload = call("/w", cookie=False, raw=True)
    check("/w 变成电脑端访问说明页", st == 200 and "当前版本仅支持电脑端".encode() in payload, st)

    print("\n[17] 首页指标是新口径")
    st, r = call("/api/wms/home")
    d = r.get("data") or {}
    for k in ("today_batches", "earning_batches", "earning_usd", "to_ship_orders",
              "pending_diff", "today_in", "today_out"):
        check("首页有 %s" % k, k in d, list(d.keys()))
    check("首页不再有旧的 in_flight", "in_flight" not in d, list(d.keys()))

    print("\n" + ("全部通过 ✅" if not FAILS else "失败 %d 项：%s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
