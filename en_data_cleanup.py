#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把仓库里的中文主数据与演示文案改成英文（界面已全部英文化，这里处理数据）。

用法：
    python3 en_data_cleanup.py --dry-run        # 只报告，不改
    python3 en_data_cleanup.py                  # 实际改写
环境变量 WMS_DB 指定库（默认与 app.py 相同）。

只改「主数据名称 / 颜色 / 单位 / 分类 / 库位描述 / 账号显示名 / 演示供应商名」
和少量由演示脚本写入的固定备注；客户真实单据的自由文本备注不动。
脚本可重复执行：匹配不到中文即跳过。
"""
import os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import db as pgdb

DRY = '--dry-run' in sys.argv
CJK = re.compile(r'[\u4e00-\u9fff]')

# 演示主数据：整串映射
EXACT = {
    # 款名
    '基础纯棉短袖T恤 Basic Cotton Tee': 'Basic Cotton Tee',
    '加绒连帽卫衣 Fleece Hoodie': 'Fleece Hoodie',
    '直筒牛仔长裤 Straight Denim': 'Straight Denim',
    '儿童纯棉印花T恤 Kids Cotton Tee': 'Kids Cotton Tee',
    '批次测试款': 'Batch Test Style',
    '回归测试 REG-A': 'REGRESSION REG-A',
    '回归款 REG-A': 'REGRESSION REG-A',
    # 供应商
    '恒隆制衣厂 Hang Lung Garment': 'Hang Lung Garment',
    '永泰针织 Yung Tai Knitting': 'Yung Tai Knitting',
    '新界牛仔 New Territories Denim': 'New Territories Denim',
    '东莞童装厂 Dongguan Kidswear': 'Dongguan Kidswear',
    # 颜色
    '黑 Black': 'Black', '白 White': 'White', '蓝 Blue': 'Blue',
    '灰 Grey': 'Grey', '深蓝 Dark Blue': 'Dark Blue', '浅蓝 Light Blue': 'Light Blue',
    '红 Red': 'Red', '藏青 Navy': 'Navy', '米白 Cream': 'Cream',
    # 单位 / 分类
    '件': 'pcs', '箱': 'ctn', '打': 'dozen',
    '服装': 'Apparel',
    # 库位描述
    'A区 第1排': 'Zone A, Row 1', 'A区 第2排': 'Zone A, Row 2', 'A区 第3排': 'Zone A, Row 3',
    'B区 第1排': 'Zone B, Row 1', 'B区 第2排': 'Zone B, Row 2', 'B区 第3排': 'Zone B, Row 3',
    '不良品暂存区': 'Defect Hold', '冻结测试区': 'Frozen Zone', '回归测试区': 'Regression Zone',
    '未分配货主 Unassigned': 'Unassigned',
    # 账号显示名
    '管理员 Admin': 'Admin', '仓务员 Ah Wai': 'Warehouse Operator', '财务 Finance': 'Finance',
    # 演示备注
    '由历史入库单自动建档': 'Auto-created from historical inbound order',
    '历史单据自动补批次': 'Lot backfilled from historical document',
    '期初库存导入': 'Opening balance import',
    '期初库存 OPENING': 'Opening balance',
    '新规格建档': 'New SKU created',
    '演示数据 Demo': 'Demo data',
    '移库': 'Stock transfer',
    '厂商吊牌原码': 'Original vendor hangtag code',
    '等客户确认是否接受改色': 'Awaiting customer approval on color change',
    '已拍照留证，客户同意按短装': 'Photos on file; customer accepts short shipment',
    '短装 2 件，客户已知': 'Short 2 pcs, customer notified',
    '箱体破损待确认': 'Carton damaged, pending confirmation',
    '客户订 Red / M，来货是 Black / M': 'Ordered Red / M, received Black / M',
    '外箱压破，少 3 件': 'Outer carton crushed, 3 pcs short',
    '缺的等下一柜': 'Balance to follow with next container',
    '客户要求的颜色/尺码尚未建档，建档后安排发运': 'Requested color/size not yet set up; will ship once created',
    '客户要求的颜色/尺码尚未建档': 'Requested color/size not yet set up',
    '按客户要求换吊牌': 'Re-tag per customer request',
    '客户表头写 item，系统里没有': 'Customer header says item; not mapped in system',
    '第一行': 'Row 1', '第二行': 'Row 2',
    '换吊牌发现袖口破洞': 'Hole in cuff found during re-tagging',
    '换包装完成，2 件有污渍': 'Re-pack done, 2 pcs stained',
    '冻结用': 'Freeze for stocktake',
    '破损报废': 'Damaged, scrapped',
    '王先生': 'Mr. Wong', '老王': 'Mr. Wong', '李小姐': 'Ms. Lee',
    '期初': 'Opening balance',
    '回归测试区2': 'Regression Zone 2', '改名目标区': 'Rename Target Zone',
    '本批共 20 箱，按批次一次性计收仓储费': '20 cartons in this batch; storage charged once per batch',
    '本批共 20 箱': '20 cartons in this batch',
}

# 模式类：批量测试供应商「批次测试制衣厂002138」
PATTERNS = [
    (re.compile(r'^批次测试制衣厂\s*(\d+)$'), lambda m: 'Batch Test Factory ' + m[1]),
    (re.compile(r'^回归测试\s+(REG-\w+)$'), lambda m: 'REGRESSION ' + m[1]),
    (re.compile(r'^([A-D])区 第(\d+)排$'), lambda m: 'Zone %s, Row %s' % (m[1], m[2])),
    (re.compile(r'^(\d+)\s*件$'), lambda m: m[1] + ' pcs'),
    (re.compile(r'^本批共\s*(\d+)\s*箱$'), lambda m: m[1] + ' cartons in this batch'),
    (re.compile(r'^本批共\s*(\d+)\s*箱[，,]\s*按批次一次性计收仓储费$'),
     lambda m: m[1] + ' cartons in this batch; storage charged once per batch'),
]

# (表, 列) —— 只处理这些业务列，不碰审批日志等留痕表
TARGETS = [
    ('spus', 'name'), ('spus', 'category'), ('spus', 'supplier_name'), ('spus', 'unit'),
    ('products', 'name'), ('products', 'category'), ('products', 'unit'), ('products', 'color'),
    ('suppliers', 'name'), ('suppliers', 'contact'), ('suppliers', 'remark'),
    ('customers', 'name'), ('customers', 'contact'),
    ('locations', 'description'),
    ('users', 'name'),
    ('lots', 'remark'),
    ('movements', 'remark'),
    ('defect_stock', 'note'),
    ('vas_orders', 'result_note'),
    ('stocktakes', 'note'),
    ('stocktake_items', 'reason'),
    ('asns', 'supplier'), ('asns', 'supplier_name'), ('asns', 'supplier_contact'),
    ('asns', 'charge_note'),
    ('asn_items', 'remark'), ('asn_items', 'diff_note'),
    ('orders', 'remark'),
    ('order_items', 'remark'), ('order_items', 'short_reason'),
    ('product_barcodes', 'note'),
    ('stock_snapshots', 'customer'),
]


def conv(s):
    if not isinstance(s, str) or not s.strip():
        return s
    if not CJK.search(s):
        return s
    if s in EXACT:
        return EXACT[s]
    for rx, fn in PATTERNS:
        m = rx.match(s.strip())
        if m:
            return fn(m)
    # 「中文 English」中英混排：保留英文段
    m = re.match(r'^[\u4e00-\u9fff\s]+([A-Za-z][A-Za-z0-9 \-\'&./]*)$', s.strip())
    if m:
        return m[1].strip()
    return s  # 认不出的不动，报告出来人工看


def connect():
    """有 DATABASE_URL 用 PostgreSQL（线上一致），否则用 WMS_DB 指定的 SQLite。"""
    if pgdb.ENABLED:
        return pgdb.connect(), 'PostgreSQL'
    import sqlite3
    path = os.environ.get('WMS_DB') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wms.db')
    c = sqlite3.connect(path, isolation_level=None)
    c.row_factory = sqlite3.Row
    return c, 'SQLite ' + path


def main():
    con, kind = connect()
    print('数据库：%s%s' % (kind, '（dry-run）' if DRY else ''))
    total, left = 0, []
    for tbl, col in TARGETS:
        try:
            rows = con.execute('SELECT DISTINCT "%s" AS v FROM "%s"' % (col, tbl)).fetchall()
        except Exception:
            continue
        n = 0
        for r in rows:
            v = r['v'] if hasattr(r, 'keys') else r[0]
            nv = conv(v)
            if nv != v:
                n += 1
                if not DRY:
                    con.execute('UPDATE "%s" SET "%s"=? WHERE "%s"=?' % (tbl, col, col), (nv, v))
            elif isinstance(v, str) and CJK.search(v):
                left.append('%s.%s: %s' % (tbl, col, v))
        if n:
            print('  %-18s %-14s %d' % (tbl, col, n))
        total += n
    if not DRY:
        try:
            con.commit()
        except Exception:
            pass
    print('%s：%d 处' % ('待改' if DRY else '已改', total))
    if left:
        seen = list(dict.fromkeys(left))
        print('未自动处理 %d 条（需人工确认）：' % len(seen))
        for x in seen[:20]:
            print('  ', x)


if __name__ == '__main__':
    main()
