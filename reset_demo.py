#!/usr/bin/env python3
"""把数据库重置成纯服装品类的演示数据。

用法：
    python3 reset_demo.py          # 备份旧库 → 重建 → 导入服装种子
    python3 reset_demo.py --no-backup

会清掉原来的电子产品/仓储耗材（鼠标、键盘、收纳箱等），
只保留「款式 SPU + 颜色/尺码 SKU」的服装货盘。
"""
import os
import shutil
import sys
from datetime import datetime

import app as wms   # 复用同一个 DB_PATH / init_db / seed
import db as pgdb

BACKUP = wms.DB_PATH + ".bak-" + datetime.now().strftime("%Y%m%d-%H%M%S")


def seed_v3(conn):
    """给「办公室版」补几张有内容的单子，登录后首页不是空的。

    - ASN-0001（North Peak）：4 天前到货、一次性总价 1200 USD、3 行已入账 + 1 行「客户订红 M 来黑 S」待确认
    - ASN-0002（Harbour Kids）：今天到货、480 USD、2 行已入账 + 1 行破箱 3 件
    - SO-0001（North Peak）：已下单待发运，2 行有货 + 1 行系统里没有（缺口行，带客户原文）
    """
    from datetime import date, timedelta

    t = datetime.now()
    today = t.strftime("%Y-%m-%d")
    d4 = (date.today() - timedelta(days=4)).isoformat()
    d5 = (date.today() + timedelta(days=5)).isoformat()

    # app.seed() 里已经放了空的 ASN-0001 / SO-0001，先清掉重铺
    for no in ("ASN-0001", "ASN-0002"):
        r = conn.execute("SELECT id FROM asns WHERE no=?", (no,)).fetchone()
        if r:
            conn.execute("DELETE FROM asn_items WHERE asn_id=?", (r["id"],))
            conn.execute("DELETE FROM asns WHERE id=?", (r["id"],))
    r = conn.execute("SELECT id FROM orders WHERE no='SO-0001'").fetchone()
    if r:
        conn.execute("DELETE FROM order_items WHERE order_id=?", (r["id"],))
        conn.execute("DELETE FROM orders WHERE id=?", (r["id"],))
    conn.commit()

    def pid(sku):
        r = conn.execute("SELECT id FROM products WHERE sku=?", (sku,)).fetchone()
        return r["id"] if r else None

    def asn(no, cid, arrived, charge, note, ctr, bl, items, closed=True):
        r = conn.execute("""INSERT INTO asns(no,customer_id,status,created_by,created_at,arrived_date,
                              charge_usd,charge_note,container_no,bl_no,trade_mode,closed_at)
                            VALUES(?,?,?,?,?,?,?,?,?,?,'general',?)""",
                         (no, cid, "closed" if closed else "open", "admin", arrived + " 09:20:00", arrived,
                          charge, note, ctr, bl, arrived + " 11:40:00" if closed else None))
        aid = r.lastrowid
        for sku, got, exp, diff, dnote, ls, loc, remark, wc, ws in items:
            conn.execute("""INSERT INTO asn_items(asn_id,product_id,expected_qty,received_qty,remark,diff_type,
                              diff_note,line_status,shipped_qty,want_color,want_size,location)
                            VALUES(?,?,?,?,?,?,?,?,0,?,?,?)""",
                         (aid, pid(sku), exp, got, remark, diff, dnote, ls, wc, ws, loc))
        return aid

    asn("ASN-0001", 1, d4, 1200.00, "本批共 20 箱，按批次一次性计收仓储费", "MSKU 4712 883", "BL-SHA-2026-0118", [
        ("SPU-1001-01", 24, 24, "none", "", "ok", "A-01", "", "", ""),
        ("SPU-1001-02", 36, 36, "none", "", "ok", "A-01", "", "", ""),
        ("SPU-1002-01", 15, 15, "none", "", "ok", "A-02", "", "", ""),
        # 客户下单要 Red / M，来货是 Black / M —— 挂起等客户确认，不占库存
        ("SPU-1001-05", 12, 12, "mismatch", "客户订 Red / M，来货是 Black / M",
         "pending", "A-02", "等客户确认是否接受改色", "Red", "M"),
    ])
    asn("ASN-0002", 2, today, 480.00, "本批共 20 箱", "MSKU 4712 997", "BL-HK-2026-0224", [
        ("SPU-1003-01", 40, 40, "none", "", "ok", "B-01", "", "", ""),
        ("SPU-1004-01", 40, 40, "none", "", "ok", "B-01", "", "", ""),
        ("SPU-1004-02", 12, 15, "damaged", "外箱压破，少 3 件", "ok", "B-02", "已拍照留证，客户同意按短装", "", ""),
    ])

    r = conn.execute("""INSERT INTO orders(no,customer_id,customer_ref,status,carrier,remark,created_by,created_at,
                          dest_country,incoterm,customs_status,due_date,priority)
                        VALUES('SO-0001',1,'PO-2026-118','created','','','admin',?, 'US','FOB','pending',?,'urgent')""",
                     (today + " 10:05:00", d5))
    oid = r.lastrowid
    for sku, q, raw, lstat, remark in [
        ("SPU-1001-01", 10, "SPU-1001-01", "", ""),
        ("SPU-1001-02", 12, "SPU-1001-02", "", ""),
        # 客户表里的写法系统里没有 → 缺口行，原文留着，等建档后再发
        ("", 8, "NP-9999 / Red / M", "unmatched", "客户要求的颜色/尺码尚未建档，建档后安排发运"),
    ]:
        conn.execute("""INSERT INTO order_items(order_id,product_id,qty,allocated_qty,picked_qty,shipped_qty,
                          remark,raw_text,short_reason,line_status,want_color,want_size)
                        VALUES(?,?,?,0,0,0,?,?,?,?,?,?)""",
                     (oid, pid(sku) if sku else 0, q, remark, raw,
                      "客户要求的颜色/尺码尚未建档" if lstat == "unmatched" else "", lstat, "", ""))
    conn.commit()
    print("  已补 V3 演示单：ASN-0001（4 天前 · 1200 USD · 1 行待确认）")
    print("                    ASN-0002（今天 · 480 USD · 1 行破箱）")
    print("                    SO-0001（待发运 · 1 行缺口）")


def main():
    keep_backup = "--no-backup" not in sys.argv

    if pgdb.ENABLED:
        # PostgreSQL：直接重建 schema（所有表 DROP 后重建），不需要备份 SQLite 文件
        print("检测到 DATABASE_URL，将重建 PostgreSQL 数据库 wms 的全部表")
        wms.init_db(force=True)
        print("已重建并导入服装种子数据（PostgreSQL）")
        conn = wms.db()
        try:
            total = conn.execute("SELECT COUNT(*) c FROM products").fetchone()["c"]
            qty = conn.execute("SELECT COALESCE(SUM(qty),0) q FROM stock").fetchone()["q"]
            print("  合计 %d 个 SKU，在库 %d 件" % (total, qty))
            seed_v3(conn)
        finally:
            conn.close()
        print("账号不变：admin/admin123（管理员）  finance/finance123（财务，只读+导出）")
        print("另保留 keeper/keeper123（operator 角色，权限与 admin 同，仅作演示）")
        return
    if os.path.exists(wms.DB_PATH):
        if keep_backup:
            shutil.copy2(wms.DB_PATH, BACKUP)
            print("已备份旧库 →", BACKUP)
        os.remove(wms.DB_PATH)
        print("已删除旧库 →", wms.DB_PATH)

    wms.init_db(force=False)
    print("已重建并导入服装种子数据")

    conn = wms.db()
    try:
        rows = conn.execute("SELECT * FROM spus ORDER BY code").fetchall()
        for spu in rows:
            n = conn.execute("SELECT COUNT(*) c FROM products WHERE spu_id=?", (spu["id"],)).fetchone()["c"]
            q = conn.execute("""SELECT COALESCE(SUM(s.qty),0) q FROM stock s
                                JOIN products p ON p.id=s.product_id WHERE p.spu_id=?""", (spu["id"],)).fetchone()["q"]
            print("  %-9s %-34s 规格 %2d 个  库存 %4d" % (spu["code"], spu["name"], n, q))
        total = conn.execute("SELECT COUNT(*) c FROM products").fetchone()["c"]
        print("合计 %d 个 SKU" % total)
        seed_v3(conn)
    finally:
        conn.close()
    print("账号不变：admin/admin123（管理员）  finance/finance123（财务，只读+导出）")
    print("另保留 keeper/keeper123（operator 角色，权限与 admin 同，仅作演示）")


if __name__ == "__main__":
    main()
