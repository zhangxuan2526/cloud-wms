#!/usr/bin/env python3
"""V4 carton / fulfillment / availability smoke test.

Runs against the server on 8130 with WMS_DB=/tmp/wmstest/test.db.
"""
import json
import os
import sqlite3
import time
import urllib.request
import urllib.error

BASE = os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8130"
DB = os.environ.get("WMS_DB") or "/tmp/wmstest/test.db"
COOKIE = {}
FAILS = []


def call(path, body=None, method=None):
    url = BASE + path
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if COOKIE.get("sid"):
        headers["Cookie"] = "sid=" + COOKIE["sid"]
    req = urllib.request.Request(url, data=data, headers=headers,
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


def pick_product():
    c = sqlite3.connect(DB)
    row = c.execute("SELECT sku, color, size FROM products WHERE status='active' AND sku IS NOT NULL "
                    "ORDER BY id LIMIT 1").fetchone()
    c.close()
    return row


def main():
    print("[1] login")
    st, r = call("/api/login", {"username": "admin", "password": "admin123"})
    check("admin login", st == 200 and r.get("ok"), r)

    sku, color, size = pick_product()
    check("found active product", bool(sku), sku)
    print("    using", sku, color, size)

    tag = "V4T%d" % int(time.time())
    box = "SBX-" + tag
    print("[2] register supplier carton", box)
    st, r = call("/api/wms/v4/cartons", {
        "supplier_box_no": box, "carton_type": "full",
        "supplier": "V4 Supplier", "location": "A-01",
        "gw": 12.5, "length": 60, "width": 40, "height": 30,
        "items": [{"sku": sku, "color": color or "", "size": size or "",
                   "qty": 40, "units_per_carton": 40}]})
    check("carton created", st == 200 and r.get("ok"), r)
    cid = (r.get("data") or {}).get("id")
    check("remaining=40", (r.get("data") or {}).get("remaining_qty") == 40, r.get("data"))
    check("one line", len((r.get("data") or {}).get("items") or []) == 1)

    print("[3] duplicate supplier box rejected")
    st, r = call("/api/wms/v4/cartons", {
        "supplier_box_no": box, "items": [{"sku": sku, "qty": 1}]})
    check("409 duplicate", st == 409 and not r.get("ok"), (st, r))

    print("[4] missing box number rejected")
    st, r = call("/api/wms/v4/cartons", {"items": [{"sku": sku, "qty": 1}]})
    check("400 missing box", st == 400, (st, r))

    print("[5] list / detail")
    st, r = call("/api/wms/v4/cartons?supplier_box_no=" + urllib.parse.quote(box))
    check("list finds carton", st == 200 and any(x.get("id") == cid for x in r.get("data") or []), r)
    st, r = call("/api/wms/v4/cartons/%d" % cid)
    check("detail ok", st == 200 and r["data"]["supplier_box_no"] == box, r)

    print("[6] split 15 units")
    st, r = call("/api/wms/v4/cartons/%d/split" % cid, {"qty": 15})
    check("split ok", st == 200 and r.get("ok"), r)
    parent = (r.get("data") or {}).get("parent") or {}
    child = (r.get("data") or {}).get("child") or {}
    check("parent remaining=25", parent.get("remaining_qty") == 25, parent.get("remaining_qty"))
    check("child remaining=15", child.get("remaining_qty") == 15, child.get("remaining_qty"))
    check("child type=split", child.get("carton_type") == "split")
    check("child keeps original box", child.get("original_box_no") == box, child.get("original_box_no"))
    check("child parent link", child.get("parent_carton_id") == cid)
    check("child line qty=15", (child.get("items") or [{}])[0].get("original_qty") == 15)

    print("[7] over-split rejected")
    st, r = call("/api/wms/v4/cartons/%d/split" % cid, {"qty": 9999})
    check("400 exceeds remaining", st == 400, (st, r))

    print("[8] availability ledger")
    st, r = call("/api/wms/v4/availability?carton_id=%d" % cid)
    check("availability 200", st == 200 and r.get("ok"), r)
    rows = r.get("data") or []
    check("parent row on_hand=25", any(x.get("carton_id") == cid and x.get("on_hand") == 25 for x in rows), rows)

    print("[9] fulfillment rollup")
    c = sqlite3.connect(DB)
    oid = c.execute("SELECT id FROM orders WHERE COALESCE(voided_at,'')='' ORDER BY id LIMIT 1").fetchone()
    c.close()
    if oid:
        st, r = call("/api/wms/v4/orders/%d/fulfillment" % oid[0])
        check("fulfillment 200", st == 200 and r.get("ok"), r)
        d = r.get("data") or {}
        check("totals present", all(k in d.get("totals", {}) for k in
                                    ("ordered", "allocated", "picked", "shipped", "remaining", "short")), d)
        check("computed status valid", d.get("computed_status") in
              ("ORDERED", "ALLOCATED", "PICKED", "SHIPPED", "VOIDED"), d.get("computed_status"))
    else:
        check("open order exists (skipped)", True)

    st, r = call("/api/wms/v4/orders?open=1")
    check("open orders list", st == 200 and isinstance(r.get("data"), list), r)

    print("[10] Power BI reports")
    expected = {
        "order_summary": "ORDERED_QTY", "style_detail": "SKU", "box_detail": "SUPPLIER_BOX_NO",
        "shipment_summary": "SHIPMENT_NO", "shipment_detail": "SHIPPED_QTY",
        "inventory_lot": "AVAILABLE",
    }
    for name, col in expected.items():
        st, r = call("/api/wms/v4/reports/" + name)
        ok = st == 200 and r.get("ok") and isinstance(r.get("data"), list) and col in (r.get("columns") or [])
        check("report %s" % name, ok, (st, r.get("error"), r.get("columns")))
    st, r = call("/api/wms/v4/reports/order_summary?from=2000-01-01&to=2099-12-31")
    check("report date filter", st == 200 and r.get("ok"), r.get("error"))
    st, r = call("/api/wms/v4/reports/nope")
    check("unknown report 404", st == 404, (st, r))

    print("[11] order header (PO/PT/container/CONTROL#)")
    c = sqlite3.connect(DB)
    oid2 = c.execute("SELECT id FROM orders WHERE COALESCE(voided_at,'')='' ORDER BY id LIMIT 1").fetchone()
    c.close()
    if oid2:
        oid2 = oid2[0]
        st, r = call("/api/wms/v4/orders/%d/header" % oid2, {
            "po_no": "PO-V4-1", "pt_no": "PT-V4-1", "container_no": "CONT-V4-1",
            "control_by": "admin", "remark": "v4 header test"})
        check("header update", st == 200 and r.get("ok"), r)
        d = r.get("data") or {}
        check("po/pt/container saved", d.get("po_no") == "PO-V4-1" and d.get("pt_no") == "PT-V4-1"
              and d.get("container_no") == "CONT-V4-1" and d.get("control_by") == "admin", d)
        # partial update must preserve PT#
        st, r = call("/api/wms/v4/orders/%d/header" % oid2, {"po_no": "PO-V4-2"})
        d = r.get("data") or {}
        check("partial update keeps PT#", st == 200 and d.get("po_no") == "PO-V4-2"
              and d.get("pt_no") == "PT-V4-1", d)
        st, r = call("/api/wms/v4/orders/%d/header" % oid2, {"control_by": "nobody_xyz"})
        check("invalid owner rejected", st == 400, (st, r))
        st, r = call("/api/wms/v4/orders/999999/header", {"po_no": "X"})
        check("missing order 404", st == 404, (st, r))

        print("[12] value-added services")
        st, r = call("/api/wms/v4/vas", {
            "order_id": oid2, "service_type": "ADD HANG TAG", "qty": 5,
            "sku": sku, "color": color or "", "size": size or "", "note": "smoke"})
        check("VAS create", st == 200 and r.get("ok"), r)
        vid = (r.get("data") or {}).get("id")
        check("VAS pending", (r.get("data") or {}).get("status") == "pending")
        st, r = call("/api/wms/v4/vas?order_id=%d" % oid2)
        check("VAS list", st == 200 and any(x.get("id") == vid for x in r.get("data") or []), r)
        st, r = call("/api/wms/v4/vas/%d/complete" % vid, {"result_note": "done"})
        check("VAS complete", st == 200 and (r.get("data") or {}).get("status") == "done", r)
        st, r = call("/api/wms/v4/vas", {"order_id": oid2, "service_type": "BOGUS", "qty": 1})
        check("invalid VAS type 400", st == 400, (st, r))
        st, r = call("/api/wms/v4/vas", {"order_id": 999999, "service_type": "ANOTHER", "qty": 1})
        check("VAS missing order 404", st == 404, (st, r))
    else:
        check("open order for header/VAS (skipped)", True)

    print("[13] allocate -> pick -> ship -> short -> reissue")
    c = sqlite3.connect(DB)
    # isolated product + carton so other demo stock cannot match
    sku = "V4A%d" % int(time.time())
    color, size = "BLACK", "M"
    c.execute("INSERT INTO products(sku, name, unit, status, color, size, created_at) "
              "VALUES(?,?,?,?,?,?,?)", (sku, "V4 Allocation Test", "PCS", "active",
                                         color, size, time.strftime("%Y-%m-%d %H:%M:%S")))
    c.commit()
    pid = c.execute("SELECT id FROM products WHERE sku=?", (sku,)).fetchone()[0]
    tag = "V4A%d" % int(time.time())
    box = "SBX-A" + tag
    st, r = call("/api/wms/v4/cartons", {
        "supplier_box_no": box, "carton_type": "full", "supplier": "V4 Supplier",
        "location": "A-01", "gw": 12.5, "length": 60, "width": 40, "height": 30,
        "items": [{"sku": sku, "color": color, "size": size, "qty": 40,
                   "units_per_carton": 40}]})
    check("isolated carton created", st == 200 and r.get("ok"), r)
    cid = (r.get("data") or {}).get("id")
    now_ts = time.strftime("%Y-%m-%d %H:%M:%S")

    def make_order(qty, tag):
        no = "ORD-" + tag
        cur = c.execute("INSERT INTO orders(no, customer_id, status, fulfill_status, created_at) "
                        "VALUES(?, NULL, 'open', 'ORDERED', ?)", (no, now_ts))
        oid = cur.lastrowid
        c.execute("""INSERT INTO order_items(order_id, product_id, qty, want_color, want_size,
                    allocated_qty, picked_qty, shipped_qty, remaining_qty, fulfill_status)
                    VALUES(?,?,?,?,?,0,0,0,?,'ORDERED')""",
                  (oid, pid, qty, color or "", size or "", qty))
        c.commit()
        return oid

    def line_state(oid):
        return c.execute("SELECT qty, allocated_qty, picked_qty, shipped_qty, remaining_qty, "
                         "short_qty, fulfill_status FROM order_items WHERE order_id=? ORDER BY id LIMIT 1",
                         (oid,)).fetchone()

    def box_avail(box_id):
        return c.execute("""SELECT original_qty-shipped_qty-reserved_qty-picked_qty,
                                   reserved_qty, picked_qty, shipped_qty
                            FROM carton_items WHERE carton_id=? ORDER BY id LIMIT 1""",
                         (box_id,)).fetchone()

    # Order A: full flow, 10 units
    oa = make_order(10, "A%d" % int(time.time()))
    st, r = call("/api/wms/v4/orders/%d/allocate" % oa, {})
    check("auto allocate A", st == 200 and r.get("ok") and len(r.get("created") or []) == 1, r)
    ls = line_state(oa)
    check("A allocated 10", ls[1] == 10 and ls[4] == 10 and ls[6] == "ALLOCATED", ls)
    av = box_avail(cid)
    check("box reserved 10 / available 30", av[1] == 10 and av[0] == 30, av)
    st, r = call("/api/wms/v4/orders/%d/pick" % oa, {})
    check("pick A", st == 200 and r.get("picked") == 1, r)
    ls = line_state(oa)
    check("A picked 10", ls[2] == 10 and ls[6] == "PICKED", ls)
    st, r = call("/api/wms/v4/orders/%d/ship" % oa, {"ship_date": "2026-12-29"})
    check("ship A", st == 200 and r.get("shipped_qty") == 10, r)
    ls = line_state(oa)
    check("A shipped 10 / closed", ls[3] == 10 and ls[4] == 0 and ls[6] == "SHIPPED", ls)
    av = box_avail(cid)
    check("box shipped 10 / available 30", av[3] == 10 and av[0] == 30, av)

    # Order B: 40 ordered but only 30 available -> allocate/ship 30, remain 10, short recorded
    ob = make_order(40, "B%d" % int(time.time()))
    st, r = call("/api/wms/v4/orders/%d/allocate" % ob, {})
    check("auto allocate B partial 30", st == 200 and sum(
        x.get("qty", 0) for x in r.get("data") or []) == 30, r)
    st, r = call("/api/wms/v4/orders/%d/pick" % ob, {})
    check("pick B", st == 200 and r.get("picked") == 1, r)
    st, r = call("/api/wms/v4/orders/%d/ship" % ob, {})
    check("ship B 30", st == 200 and r.get("shipped_qty") == 30, r)
    ls = line_state(ob)
    check("B remaining 10 stays open", ls[3] == 30 and ls[4] == 10 and ls[6] == "PICKED", ls)
    oi_b = c.execute("SELECT id FROM order_items WHERE order_id=? ORDER BY id LIMIT 1", (ob,)).fetchone()[0]
    st, r = call("/api/wms/v4/orders/%d/short" % ob,
                 {"lines": [{"order_item_id": oi_b,
                     "qty": 10, "reason": "factory shortage"}]})
    check("record short", st == 200 and r.get("ok"), r)
    ls = line_state(ob)
    check("short 10 but remaining still 10", ls[5] == 10 and ls[4] == 10, ls)

    # Reissue: register a fresh carton with 10 and ship the remaining
    box2 = "SBX-R" + str(int(time.time()))
    st, r = call("/api/wms/v4/cartons", {
        "supplier_box_no": box2, "carton_type": "full", "supplier": "V4 Supplier",
        "location": "A-02", "items": [{"sku": sku, "color": color or "", "size": size or "",
                                      "qty": 10, "units_per_carton": 10}]})
    check("reissue carton", st == 200 and r.get("ok"), r)
    cid2 = (r.get("data") or {}).get("id")
    st, r = call("/api/wms/v4/orders/%d/allocate" % ob, {})
    check("reissue allocate remaining 10", st == 200 and sum(
        x.get("qty", 0) for x in r.get("data") or []) == 10, r)
    st, r = call("/api/wms/v4/orders/%d/pick" % ob, {})
    check("reissue pick", st == 200 and r.get("picked") == 1, r)
    st, r = call("/api/wms/v4/orders/%d/ship" % ob, {})
    check("reissue ship 10", st == 200 and r.get("shipped_qty") == 10, r)
    ls = line_state(ob)
    check("B fully shipped after reissue", ls[3] == 40 and ls[4] == 0 and ls[6] == "SHIPPED", ls)
    c.close()

    print("\n%s" % ("ALL V4 CHECKS PASSED" if not FAILS else ("FAILURES: %s" % FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    import urllib.parse  # noqa: E402
    raise SystemExit(main())
