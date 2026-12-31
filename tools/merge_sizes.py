#!/usr/bin/env python3
"""把「款-色-码」三段的 SKU 合并成「款-色」两段（尺码退场）。

做法：
 1. 同一 spu_id + 同一 color 的多个 SKU 归成一组，保留 id 最小的做「存活款」；
 2. 所有引用 product_id 的明细表、库存表、批次表，把死款的行改指向存活款；
    库存按库位合并件数（同库位两行相加），批次切片按批次合并；
 3. 存活款的 size 置空、条码重编（一个款-色一个码），死款标记停用并改名留痕后删除；
 4. 全程在一个事务里，先打印迁移前后的对账表（SKU 数 / 件数 / 库存行数）。

用法：
    DATABASE_URL=... python3 tools/merge_sizes.py --dry-run    # 只看对账，不动数据
    DATABASE_URL=... python3 tools/merge_sizes.py              # 真跑
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as appmod  # noqa: E402  （沿用 app 的 db()，SQLite / Postgres 都能连）

DRY = "--dry-run" in sys.argv

# 直接带 product_id 的明细表（列名都是 product_id）
REF_TABLES = [
    "stock", "stock_lots", "order_items", "asn_items", "carton_items", "shipment_items",
    "defect_stock", "qc_records", "stocktake_items", "movements", "returns",
    "order_cartons", "stock_snapshots",
]


def _existing_tables(conn):
    """当前库里真实存在的表名集合（SQLite / Postgres 都适用）"""
    try:
        rows = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        return {r["name"] if hasattr(r, "keys") else r[0] for r in rows}
    except Exception:
        rows = conn.execute("""SELECT table_name AS name FROM information_schema.tables
                               WHERE table_schema='public'""").fetchall()
        return {r["name"] for r in rows}


def _safe(conn, sql, params=()):
    """单条语句失败不炸掉整个事务：用 SAVEPOINT 兜住"""
    conn.execute("SAVEPOINT sp")
    try:
        conn.execute(sql, params)
        conn.execute("RELEASE SAVEPOINT sp")
    except Exception as e:
        conn.execute("ROLLBACK TO SAVEPOINT sp")
        msg = str(e)
        if "does not exist" in msg or "no such table" in msg or "no such column" in msg \
                or "UndefinedColumn" in msg:
            return False
        raise
    return True


def counts(conn):
    def q(sql, key):
        r = conn.execute(sql).fetchone()
        return (r[key] if r else 0) or 0
    return {
        "skus": q("SELECT COUNT(*) AS n FROM products WHERE status<>'deleted'", "n"),
        "pcs": q("SELECT COALESCE(SUM(qty),0) AS n FROM stock", "n"),
        "stock_rows": q("SELECT COUNT(*) AS n FROM stock WHERE qty<>0", "n"),
    }


def main():
    conn = appmod.db()
    before = counts(conn)

    groups = conn.execute("""SELECT spu_id, COALESCE(color,'') c, COUNT(*) n,
                                    GROUP_CONCAT(id) ids
                             FROM products WHERE status<>'deleted'
                             GROUP BY spu_id, COALESCE(color,'') HAVING COUNT(*) > 1""").fetchall()
    total_merged = 0
    plan = []
    for g in groups:
        ids = sorted(int(x) for x in str(g["ids"]).split(","))
        keep, deads = ids[0], ids[1:]
        plan.append((g["spu_id"], g["c"], keep, deads))
        total_merged += len(deads)

    print("== 迁移前 ==")
    print("  SKU %d 个 · 库存 %d 件 · 非零库存行 %d" % (before["skus"], before["pcs"], before["stock_rows"]))
    print("  需要合并的组 %d 个，涉及待删 SKU %d 个" % (len(plan), total_merged))
    for spu_id, c, keep, deads in plan[:10]:
        print("    款%s 色「%s」→ 保留 #%s，并入 %s" % (spu_id, c, keep, deads))

    if DRY:
        print("\n[dry-run] 数据未改动")
        return

    conn.execute("BEGIN")
    try:
        tables = _existing_tables(conn)
        for spu_id, color, keep, deads in plan:
            for pid in deads:
                # 库存与批次切片有唯一约束（款×库位 / 款×批次），先合并件数再删
                for tbl, key in (("stock", "location"), ("stock_lots", "lot_id")):
                    if tbl not in tables:
                        continue
                    rows = conn.execute("SELECT %s k, qty FROM %s WHERE product_id=?" % (key, tbl),
                                        (pid,)).fetchall()
                    for r in rows:
                        k, q = r["k"], r["qty"] or 0
                        hit = conn.execute("SELECT id FROM %s WHERE product_id=? AND %s=?" % (tbl, key),
                                           (keep, k)).fetchone()
                        if hit:
                            conn.execute("UPDATE %s SET qty=qty+? WHERE id=?" % tbl, (q, hit["id"]))
                        else:
                            conn.execute("INSERT INTO %s (product_id, %s, qty) VALUES (?,?,?)" % (tbl, key),
                                         (keep, k, q))
                    conn.execute("DELETE FROM %s WHERE product_id=?" % tbl, (pid,))

                for tbl in REF_TABLES:
                    if tbl in ("stock", "stock_lots") or tbl not in tables:
                        continue
                    _safe(conn, "UPDATE %s SET product_id=? WHERE product_id=?" % tbl, (keep, pid))

                _safe(conn, "UPDATE products SET barcode=NULL WHERE id=?", (pid,))
                conn.execute("UPDATE products SET status='deleted', size='', name=name||' (merged)' WHERE id=?",
                             (pid,))

            row = conn.execute("SELECT sku FROM products WHERE id=?", (keep,)).fetchone()
            if row:
                conn.execute("UPDATE products SET size=?, barcode=? WHERE id=?", ("", row["sku"], keep))

        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise

    after = counts(conn)
    print("\n== 迁移后 ==")
    print("  SKU %d 个 · 库存 %d 件 · 非零库存行 %d" % (after["skus"], after["pcs"], after["stock_rows"]))
    ok = after["pcs"] == before["pcs"]
    print("  件数对账：%s" % ("一致 ✅" if ok else "不一致 ❌"))
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
