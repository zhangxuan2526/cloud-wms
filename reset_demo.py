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
        finally:
            conn.close()
        print("账号不变：admin/admin123（管理员）  keeper/keeper123（仓务员）")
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
    finally:
        conn.close()
    print("账号不变：admin/admin123（管理员）  keeper/keeper123（仓务员）")


if __name__ == "__main__":
    main()
