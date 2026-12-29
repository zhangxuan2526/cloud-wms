#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 Pick Ticket 的款号 / 色名改成与入库 Packing List 同一套，出库行才能对上库存。

只动出库单（orders.no 以 PT- 开头）的明细：J2E/X2E → J1D/J2D/X1D，色名按映射表换成入库色名；
原始款号 / 色名保留在 spus.customer_style 与 order_items.want_color 上，可随时回查。
用法：
  python3 scripts/align_pickticket_style.py            # 只看会改哪些行（不写库）
  python3 scripts/align_pickticket_style.py --apply    # 真正写入
"""
import os, sys, sqlite3
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
os.chdir(ROOT)
import seed_real

MAP_STYLE = seed_real.PT_STYLE_TO_STOCK
MAP_COLOR = seed_real.PT_COLOR_TO_STOCK


def plan(conn):
    sql = """SELECT oi.id, o.no, oi.product_id, oi.qty, p.sku, p.color, p.size,
                    IFNULL(sp.code,'') spu_code, IFNULL(sp.id,0) spu_id
             FROM order_items oi JOIN orders o ON o.id=oi.order_id
             JOIN products p ON p.id=oi.product_id
             LEFT JOIN spus sp ON sp.id=p.spu_id
             WHERE o.no LIKE 'PT-%' ORDER BY o.id, oi.id"""
    return [dict(r) for r in conn.execute(sql)]


def target_row(conn, spu_id, color, size):
    return conn.execute("""SELECT p.id, p.sku FROM products p
                           WHERE p.spu_id=? AND p.color=? AND p.size=? LIMIT 1""",
                        (spu_id, color, size)).fetchone()


def align(conn, apply=False):
    rows = plan(conn)
    changed = 0
    for r in rows:
        want_spu = MAP_STYLE.get(r["spu_code"], r["spu_code"])
        want_color = MAP_COLOR.get(r["color"], r["color"])
        if want_spu == r["spu_code"] and want_color == r["color"]:
            continue
        spu = conn.execute("SELECT id FROM spus WHERE code=?", (want_spu,)).fetchone()
        if not spu:
            print("  ! 款不存在:", want_spu, r["no"], r["sku"])
            continue
        t = target_row(conn, spu["id"], want_color, r["size"])
        if not t:
            print("  ! 库存行不存在:", want_spu, want_color, r["size"], r["no"])
            continue
        if apply:
            conn.execute("UPDATE order_items SET product_id=?, want_color=? WHERE id=?",
                         (t["id"], r["color"], r["id"]))
            changed += 1
        else:
            print("  ~", r["no"], r["sku"], r["color"], r["size"], "->", t["sku"])


def main():
    apply = "--apply" in sys.argv
    db = os.environ.get("WMS_DB") or os.path.join(ROOT, "warehouse.db")
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row
    align(conn, apply)
    if apply:
        conn.commit()
        print("已写入。")
    else:
        print("(预览，加 --apply 写入)")


if __name__ == "__main__":
    main()
