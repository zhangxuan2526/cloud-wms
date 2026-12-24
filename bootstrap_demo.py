#!/usr/bin/env python3
"""容器启动前的一次性引导：数据库为空时自动铺演示数据。

用途：云端免费实例没有持久盘，重启后 SQLite 会回到空库。
开启 WMS_AUTOSEED=1 后，容器每次启动先检查是否有商品数据，
为空就自动导入演示种子，保证打开页面不是空系统。

生产环境接 PostgreSQL 时把 WMS_AUTOSEED 关掉即可。
"""
import os
import sys


def main():
    if os.environ.get("WMS_AUTOSEED", "0") != "1":
        return 0

    import app as wms

    wms.init_db()
    conn = wms.db()
    try:
        # init_db() 只铺基础货盘（SPU/SKU）与一张空单；
        # ASN-0002 是 reset_demo 补充的演示批次，用它作为「演示数据已就绪」的标记。
        row = conn.execute("SELECT COUNT(*) c FROM asns WHERE no='ASN-0002'").fetchone()
        ready = (row["c"] or 0) > 0
    finally:
        conn.close()

    if ready:
        print("[bootstrap] 演示数据已存在，跳过初始化", flush=True)
        return 0

    print("[bootstrap] 检测到空库，开始导入演示数据", flush=True)
    import reset_demo

    sys.argv = ["reset_demo.py", "--no-backup"]
    reset_demo.main()
    print("[bootstrap] 演示数据就绪", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main() or 0)
