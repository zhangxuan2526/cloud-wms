#!/usr/bin/env python3
"""
云端仓库出入货管理系统 —— 基础 Demo
- 纯 Python 标准库（无需 pip install 任何东西）
- SQLite 单文件数据库
- 登录 / 商品 / 入库 / 出库 / 库存看板 / 流水 / 二维码
运行：python3 app.py     然后浏览器打开 http://localhost:8000
"""
import calendar
import hashlib
import base64
import json
import threading
import traceback
import os
import re
import secrets
import socket
import sqlite3
import time
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote, quote

import qr
import prints
import trade
import db as pgdb

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def build_stamp():
    """构建时间戳：前端页面左下角显示，用来确认浏览器拿到的是不是最新一版"""
    try:
        f = os.path.join(BASE_DIR, "static", "wms_v3.js")
        return datetime.fromtimestamp(os.path.getmtime(f)).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return "-"

DB_PATH = os.environ.get("WMS_DB") or os.path.join(BASE_DIR, "warehouse.db")
os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
PORT = int(os.environ.get("PORT", 8000))

SESSIONS = {}          # sid -> {user_id, username, role, name}
SESSION_TS = {}        # sid -> 最后活跃时间戳
SESSION_TTL = int(os.environ.get("WMS_SESSION_TTL", str(12 * 3600)))   # 默认 12 小时


def _session_gc():
    """顺手清掉过期 / 过多的会话，避免长期运行时内存与登录态无限堆积。"""
    now_ts = time.time()
    for k, ts in list(SESSION_TS.items()):
        if now_ts - ts > SESSION_TTL:
            SESSION_TS.pop(k, None)
            SESSIONS.pop(k, None)
    if len(SESSION_TS) > 800:
        for k in list(SESSION_TS)[:200]:
            SESSION_TS.pop(k, None)
            SESSIONS.pop(k, None)
LOW_STOCK_SQL = "s.qty < p.safety_stock"
# SQLite 靠 BEGIN IMMEDIATE 拿写锁；Postgres 是行级 MVCC，必须显式 SELECT ... FOR UPDATE
LOCK_SQL = " FOR UPDATE" if pgdb.ENABLED else ""
# 导出文件落盘：不进数据库（数据量大了会把库撑爆），库里只存路径
EXPORT_DIR = os.environ.get("WMS_EXPORT_DIR") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "exports")
try:
    os.makedirs(EXPORT_DIR, exist_ok=True)
except Exception:
    pass

# 出库分配策略：先进先出（FIFO）——按该库位最早一次入库时间排序，先到先走。
# 换库位不再看「哪个位货多」，因为那会把老货永远压在仓里。
FIFO_SQL = """ORDER BY (SELECT MIN(m.created_at) FROM movements m
                        WHERE m.product_id=stock.product_id AND m.location=stock.location
                          AND m.type='inbound') ASC, qty DESC"""


# ---------------------------------------------------------------- 数据库
def db():
    if pgdb.ENABLED:
        return pgdb.connect()
    conn = sqlite3.connect(DB_PATH, isolation_level=None, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'operator',
    name TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS spus (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    category TEXT,
    brand TEXT,
    supplier_name TEXT,
    supplier_contact TEXT,
    unit TEXT DEFAULT '件',
    status TEXT DEFAULT 'active',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT UNIQUE NOT NULL,
    barcode TEXT,
    name TEXT NOT NULL,
    category TEXT,
    unit TEXT DEFAULT '件',
    safety_stock INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    description TEXT,
    description_en TEXT
);
CREATE TABLE IF NOT EXISTS stock (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    location TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    UNIQUE (product_id, location)
);
-- 库存的「批次切片」：stock.qty 仍是某个款×库位的合计，这张表记这堆货各来自哪个来货批次。
-- 两者由 move_stock 一处同步维护，任何时刻 SUM(stock_lots.qty) 必须等于 stock.qty。
-- lot_id = 0 表示「历史库存 / 未分批次」（导入期初前的旧数据）。
CREATE TABLE IF NOT EXISTS stock_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    location TEXT NOT NULL,
    lot_id INTEGER NOT NULL DEFAULT 0,
    qty INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    UNIQUE (product_id, location, lot_id)
);
-- 供应商档案：独立建档，不写自由文本；联系人/电话改了历史单据不受影响（单据里存快照）
CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    alias TEXT,
    contact TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    country TEXT,
    payment_term TEXT,
    status TEXT DEFAULT 'active',
    remark TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_by TEXT,
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS supplier_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id INTEGER NOT NULL,
    field TEXT,
    old_value TEXT,
    new_value TEXT,
    changed_by TEXT,
    changed_at TEXT NOT NULL
);
-- 来货批次：一张供应商 Invoice = 一个批次（已定口径）。批次号人工填，默认带 Invoice 号。
CREATE TABLE IF NOT EXISTS arrivals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    no TEXT,
    customer_id INTEGER,
    supplier_id INTEGER,
    container_no TEXT,
    seal_no TEXT,
    bl_no TEXT,
    eta_date TEXT,
    expect_cartons INTEGER DEFAULT 0,
    expect_pcs INTEGER DEFAULT 0,
    weight_lbs REAL,
    cbm REAL,
    pallets INTEGER,
    remark TEXT,
    status TEXT DEFAULT 'booked',
    asn_id INTEGER,
    created_by TEXT,
    created_at TEXT,
    voided_at TEXT
);
CREATE TABLE IF NOT EXISTS arrival_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    arrival_id INTEGER NOT NULL,
    sku TEXT,
    color TEXT,
    qty INTEGER DEFAULT 0,
    ctn_from INTEGER,
    ctn_to INTEGER,
    remark TEXT
);
CREATE TABLE IF NOT EXISTS lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    no TEXT NOT NULL,
    supplier_id INTEGER,
    asn_id INTEGER,
    customer_id INTEGER,
    invoice_no TEXT,
    arrived_date TEXT,
    container_no TEXT,
    origin_country TEXT,
    status TEXT DEFAULT 'open',
    remark TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,               -- inbound / outbound
    product_id INTEGER NOT NULL REFERENCES products(id),
    location TEXT NOT NULL,
    qty INTEGER NOT NULL,
    batch TEXT,
    operator_id INTEGER REFERENCES users(id),
    reference_no TEXT,
    remark TEXT,
    channel TEXT DEFAULT 'warehouse',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mv_time ON movements(created_at);
"""


def hash_pw(pw: str, salt: str = None):
    salt = salt or secrets.token_hex(8)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 120000)
    return f"{salt}${dk.hex()}"


def check_pw(pw: str, stored: str) -> bool:
    try:
        salt, _ = stored.split("$", 1)
    except ValueError:
        return False
    return secrets.compare_digest(hash_pw(pw, salt), stored)


try:
    from zoneinfo import ZoneInfo
    BIZ_TZ = ZoneInfo("America/Los_Angeles")
except Exception:  # 老 Python 没有 zoneinfo 时退回固定偏移（PST），只作兜底
    BIZ_TZ = None
BIZ_TZ_NAME = "PT"


def now():
    """业务时间统一按洛杉矶时间（PT）落库；历史数据保持原样，不做批量换算。"""
    return (datetime.now(BIZ_TZ) if BIZ_TZ else datetime.now()).strftime("%Y-%m-%d %H:%M:%S")


# ---------------------------------------------------------------- 元信息与一次性数据迁移
TS_COLS = {
    "users": ["created_at"], "spus": ["created_at"], "products": ["created_at"],
    "locations": ["deleted_at"], "stock": ["updated_at"], "stock_lots": ["updated_at"],
    "suppliers": ["created_at", "updated_at"], "supplier_history": ["changed_at"],
    "lots": ["created_at"], "movements": ["created_at"], "product_barcodes": ["created_at"],
    "customers": ["created_at", "deleted_at"],
    "asns": ["created_at", "closed_at", "charge_closed_at", "voided_at"],
    "orders": ["created_at", "allocated_at", "shipped_at", "voided_at"],
    "audits": ["created_at"], "batches": ["created_at", "picked_at", "packed_at"],
    "loads": ["created_at", "completed_at"], "returns": ["received_at", "reviewed_at"],
    "qc_records": ["created_at"], "defect_stock": ["created_at"],
    "stocktakes": ["created_at", "submitted_at", "closed_at"],
    "stocktake_items": ["counted_at"], "exports": ["created_at"], "cartons": ["created_at"],
    "stock_snapshots": ["created_at"], "vas_orders": ["created_at", "started_at", "done_at"],
    "shipments": ["created_at", "confirmed_at", "cancelled_at"],
    "product_aliases": ["created_at"], "import_profiles": ["created_at", "updated_at"],
    "receipts": ["created_at"],
}


def meta_get(conn, key, dflt=""):
    try:
        r = conn.execute("SELECT v FROM app_meta WHERE k=?", (key,)).fetchone()
        return (r["v"] if r else None) or dflt
    except Exception:
        return dflt


def meta_set(conn, key, val):
    conn.execute("DELETE FROM app_meta WHERE k=?", (key,))
    conn.execute("INSERT INTO app_meta(k,v) VALUES(?,?)", (key, str(val)))


def _cst_to_pt(val):
    """把按北京时间记录的墙上时间换算成洛杉矶当地时间；解析不了的保持原样。"""
    try:
        dt = datetime.strptime(str(val)[:19], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return val
    src = dt.replace(tzinfo=ZoneInfo("Asia/Shanghai")) if BIZ_TZ else dt
    return (src.astimezone(BIZ_TZ) if BIZ_TZ else src).strftime("%Y-%m-%d %H:%M:%S")


def shift_timestamps_to_pt(conn):
    """一次性把历史上按北京时间写入的时间列换成洛杉矶时间。

    只换算带时分秒的列；arrived_date / eta 这类业务日期不换算。
    用 app_meta 打标记，重复启动不会二次偏移。
    """
    if not BIZ_TZ:
        return 0
    if meta_get(conn, "tz_pt_v1"):
        return 0
    is_pg = (pgdb.info().get("driver") == "postgresql")
    total = 0
    for tbl, cols in TS_COLS.items():
        for col in cols:
            try:
                if is_pg:
                    cur = conn.execute(
                        "UPDATE \"%s\" SET \"%s\" = to_char((\"%s\"::timestamp AT TIME ZONE 'Asia/Shanghai')"
                        " AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI:SS')"
                        " WHERE \"%s\" IS NOT NULL AND length(\"%s\")>=16" % (tbl, col, col, col, col))
                    total += getattr(cur, "rowcount", 0) or 0
                else:
                    rows = conn.execute(
                        "SELECT rowid AS _rid, %s AS v FROM %s WHERE %s IS NOT NULL AND length(%s)>=16"
                        % (col, tbl, col, col)).fetchall()
                    for r in rows:
                        new_v = _cst_to_pt(r["v"])
                        if new_v != r["v"]:
                            conn.execute("UPDATE %s SET %s=? WHERE rowid=?" % (tbl, col), (new_v, r["_rid"]))
                            total += 1
            except Exception:
                continue
    meta_set(conn, "tz_pt_v1", now())
    conn.commit()
    return total


def migrate(conn):
    """老库无损升级：补列、建 SPU 表、把历史单品挂到它自己的 SPU 上"""
    conn.execute("""CREATE TABLE IF NOT EXISTS app_meta (
        k TEXT PRIMARY KEY,
        v TEXT)""")
    # ---- 临时库位补英文描述：英文界面里不该露出中文描述 ----
    try:
        conn.execute("UPDATE locations SET description_en=? WHERE code='TBD-01'"
                     " AND (description_en IS NULL OR description_en='')",
                     ("Temporary TBD location",))
    except Exception:
        pass
    cols = [r["name"] for r in conn.execute("PRAGMA table_info(products)")]
    if "barcode" not in cols:
        conn.execute("ALTER TABLE products ADD COLUMN barcode TEXT")
    if "spu_id" not in cols:
        conn.execute("ALTER TABLE products ADD COLUMN spu_id INTEGER")
    if "color" not in cols:
        conn.execute("ALTER TABLE products ADD COLUMN color TEXT")
    if "size" not in cols:
        conn.execute("ALTER TABLE products ADD COLUMN size TEXT")
    if "needs_review" not in cols:
        conn.execute("ALTER TABLE products ADD COLUMN needs_review INTEGER DEFAULT 0")
    spu_cols = [r["name"] for r in conn.execute("PRAGMA table_info(spus)")]
    if "customer_id" not in spu_cols:
        conn.execute("ALTER TABLE spus ADD COLUMN customer_id INTEGER")

    # ---- 外部吊牌条码：一个 SKU 可绑多条厂商原始吊牌码 ----
    conn.execute("""CREATE TABLE IF NOT EXISTS product_barcodes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        barcode TEXT NOT NULL UNIQUE,
        source TEXT,
        note TEXT,
        created_at TEXT NOT NULL)""")
    conn.execute("CREATE INDEX IF NOT EXISTS ix_pb_product ON product_barcodes(product_id)")

    # ---- 3PL 门户：商家 / ASN 预约收货 / 出库订单 / 审计 ----
    # CLIENT = 最终收货的品牌（挂在 CUSTOMER 集团之下）；CUSTOMER = 中转代理/集团
    conn.execute("""CREATE TABLE IF NOT EXISTS clients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER,
        code TEXT UNIQUE,
        name TEXT NOT NULL,
        contact_name TEXT,
        email TEXT,
        phone TEXT,
        address TEXT,
        status TEXT DEFAULT 'active',
        created_at TEXT NOT NULL,
        deleted_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE,
        name TEXT NOT NULL,
        contact_name TEXT,
        email TEXT,
        phone TEXT,
        address TEXT,
        status TEXT DEFAULT 'active',
        created_at TEXT NOT NULL)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS asns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE,
        customer_id INTEGER,
        supplier TEXT,
        eta TEXT,
        status TEXT DEFAULT 'open',
        remark TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        closed_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS asn_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asn_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        expected_qty INTEGER DEFAULT 0,
        received_qty INTEGER DEFAULT 0)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE,
        customer_id INTEGER,
        customer_ref TEXT,
        status TEXT DEFAULT 'draft',
        carrier TEXT,
        tracking_no TEXT,
        remark TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        allocated_at TEXT,
        shipped_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        qty INTEGER DEFAULT 0,
        allocated_qty INTEGER DEFAULT 0,
        picked_qty INTEGER DEFAULT 0,
        shipped_qty INTEGER DEFAULT 0)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS audits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT,
        action TEXT,
        entity TEXT,
        entity_id TEXT,
        detail TEXT,
        created_at TEXT NOT NULL)""")
    conn.execute("CREATE INDEX IF NOT EXISTS ix_audits_created ON audits(created_at)")
    ord_cols = [r["name"] for r in conn.execute("PRAGMA table_info(orders)")]
    if "batch_id" not in ord_cols:
        conn.execute("ALTER TABLE orders ADD COLUMN batch_id INTEGER")
    if "load_id" not in ord_cols:
        conn.execute("ALTER TABLE orders ADD COLUMN load_id INTEGER")
    conn.execute("""CREATE TABLE IF NOT EXISTS batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE,
        customer_id INTEGER,
        carrier TEXT,
        type TEXT,
        priority TEXT,
        status TEXT DEFAULT 'pending',
        created_at TEXT NOT NULL,
        created_by TEXT,
        picked_at TEXT,
        packed_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS loads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE,
        customer_id INTEGER,
        carrier TEXT,
        status TEXT DEFAULT 'pending',
        bol_no TEXT,
        scheduled_pickup TEXT,
        created_at TEXT NOT NULL,
        created_by TEXT,
        completed_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS returns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE,
        customer_id INTEGER,
        tracking_no TEXT,
        sku TEXT,
        qty INTEGER,
        status TEXT DEFAULT 'received',
        decision TEXT,
        note TEXT,
        lpn TEXT,
        location TEXT,
        received_at TEXT,
        reviewed_at TEXT,
        created_by TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS qc_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT, asn_id INTEGER, sku TEXT, qty_checked INTEGER DEFAULT 0,
        qty_pass INTEGER DEFAULT 0, qty_fail INTEGER DEFAULT 0,
        defect_type TEXT, note TEXT, location TEXT, status TEXT DEFAULT 'passed',
        inspector TEXT, created_at TEXT NOT NULL)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS defect_stock (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        qty INTEGER DEFAULT 0,
        defect_type TEXT, source_no TEXT, note TEXT,
        status TEXT DEFAULT 'open', created_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS stocktakes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE, type TEXT, scope_location TEXT, status TEXT DEFAULT 'counting',
        note TEXT, total_lines INTEGER DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL,
        submitted_at TEXT, closed_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS stocktake_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        take_id INTEGER, product_id INTEGER, location TEXT,
        system_qty INTEGER DEFAULT 0, counted_qty INTEGER, diff INTEGER,
        counted_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS exports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT,
        filename TEXT,
        rows INTEGER,
        status TEXT,
        content TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL)""")
    conn.commit()
    conn.execute("""CREATE TABLE IF NOT EXISTS spus (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE,
        name TEXT NOT NULL,
        category TEXT,
        brand TEXT,
        supplier_name TEXT,
        supplier_contact TEXT,
        unit TEXT DEFAULT '件',
        status TEXT DEFAULT 'active',
        created_at TEXT NOT NULL
    )""")
    spu_cols = [r["name"] for r in conn.execute("PRAGMA table_info(spus)")]
    if "supplier_name" not in spu_cols:
        conn.execute("ALTER TABLE spus ADD COLUMN supplier_name TEXT")
    if "supplier_contact" not in spu_cols:
        conn.execute("ALTER TABLE spus ADD COLUMN supplier_contact TEXT")
    if "needs_review" not in spu_cols:
        conn.execute("ALTER TABLE spus ADD COLUMN needs_review INTEGER DEFAULT 0")
    u_cols = [r["name"] for r in conn.execute("PRAGMA table_info(users)")]
    if "status" not in u_cols:
        conn.execute("ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'active'")
    if "must_change_password" not in u_cols:
        conn.execute("ALTER TABLE users ADD COLUMN must_change_password INTEGER DEFAULT 0")
    # ---- 外贸字段（Trade / cross-border）----
    def _cols(t):
        return [r["name"] for r in conn.execute("PRAGMA table_info(%s)" % t)]

    spu_c = _cols("spus")
    for col, decl in [("hs_code", "TEXT"), ("origin_country", "TEXT"), ("declared_name", "TEXT"),
                      ("net_weight", "REAL"), ("cbm", "REAL")]:
        if col not in spu_c:
            conn.execute("ALTER TABLE spus ADD COLUMN %s %s" % (col, decl))

    asn_c = _cols("asns")
    for col, decl in [("container_no", "TEXT"), ("bl_no", "TEXT"), ("trade_mode", "TEXT"),
                      ("origin_country", "TEXT"), ("port_of_loading", "TEXT")]:
        if col not in asn_c:
            conn.execute("ALTER TABLE asns ADD COLUMN %s %s" % (col, decl))

    ord_c = _cols("orders")
    for col, decl in [("dest_country", "TEXT"), ("incoterm", "TEXT"), ("customs_status", "TEXT DEFAULT 'pending'"),
                      ("priority", "TEXT DEFAULT 'normal'")]:
        if col not in ord_c:
            conn.execute("ALTER TABLE orders ADD COLUMN %s %s" % (col, decl))

    load_c = _cols("loads")
    for col, decl in [("container_no", "TEXT"), ("seal_no", "TEXT"), ("vessel", "TEXT")]:
        if col not in load_c:
            conn.execute("ALTER TABLE loads ADD COLUMN %s %s" % (col, decl))

    qc_c = _cols("qc_records")
    for col, decl in [("inspect_type", "TEXT"), ("aql_sample", "INTEGER"), ("disposition", "TEXT")]:
        if col not in qc_c:
            conn.execute("ALTER TABLE qc_records ADD COLUMN %s %s" % (col, decl))
    # 入库单的「实际到货」是仓库现场量的：实收箱数、外箱长宽高(英寸)、毛重(磅)、体积(CBM 可手改)
    asn_c = _cols("asns")
    for col, ddl in (("rc_cartons", "INTEGER"), ("rc_l", "REAL"), ("rc_w", "REAL"),
                     ("rc_h", "REAL"), ("rc_gw_lbs", "REAL"), ("rc_cbm", "REAL"),
                     # 现场实际板数 + 装载高度（默认 80"，可改 64"）：打板结论要落库才能打印
                     ("rc_pallets", "INTEGER"), ("pallet_height", "INTEGER")):
        if col not in asn_c:
            conn.execute("ALTER TABLE asns ADD COLUMN %s %s" % (col, ddl))

    ds_c = _cols("defect_stock")
    # 不良品要说得清三件事：从哪来（来源单 + 供应商 + 批次）、现在放哪（不良库位）、良品库存扣没扣
    for col, ddl in (("location", "TEXT"), ("from_location", "TEXT"), ("lot_id", "INTEGER"),
                     ("supplier_id", "INTEGER"), ("source_type", "TEXT"),
                     ("created_by", "TEXT"), ("deducted", "INTEGER DEFAULT 0")):
        if col not in ds_c:
            conn.execute("ALTER TABLE defect_stock ADD COLUMN %s %s" % (col, ddl))
    if "disposition" not in ds_c:
        conn.execute("ALTER TABLE defect_stock ADD COLUMN disposition TEXT")

    sti_c = _cols("stocktake_items")
    if "reason" not in sti_c:
        conn.execute("ALTER TABLE stocktake_items ADD COLUMN reason TEXT")

    # 每个 SKU 都要有条码，吊牌条码扫出来才认得出
    def _ean13(body12):
        digits = [int(c) for c in body12]
        chk = (10 - (sum(digits[0::2]) + 3 * sum(digits[1::2])) % 10) % 10
        return body12 + str(chk)

    used = set(r["barcode"] for r in conn.execute("SELECT barcode FROM products WHERE barcode IS NOT NULL AND barcode<>''"))
    for row in conn.execute("SELECT id FROM products WHERE barcode IS NULL OR barcode='' ORDER BY id").fetchall():
        body = "690%09d" % (row["id"] % 1000000000)
        code = _ean13(body)
        while code in used:
            body = "690%09d" % ((int(body[3:]) + 1) % 1000000000)
            code = _ean13(body)
        used.add(code)
        conn.execute("UPDATE products SET barcode=? WHERE id=?", (code, row["id"]))

    mv_cols = [r["name"] for r in conn.execute("PRAGMA table_info(movements)")]
    if "courier" not in mv_cols:
        conn.execute("ALTER TABLE movements ADD COLUMN courier TEXT")
    if "tracking_no" not in mv_cols:
        conn.execute("ALTER TABLE movements ADD COLUMN tracking_no TEXT")
    conn.execute("""CREATE TABLE IF NOT EXISTS cartons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barcode TEXT UNIQUE NOT NULL,
        spu_id INTEGER,
        name TEXT,
        created_at TEXT NOT NULL
    )""")
    conn.execute("""CREATE TABLE IF NOT EXISTS carton_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        carton_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        qty INTEGER DEFAULT 0
    )""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_carton_items ON carton_items(carton_id)")
    conn.execute("""CREATE TABLE IF NOT EXISTS stock_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day TEXT NOT NULL,
        customer_id INTEGER,
        customer TEXT,
        skus INTEGER DEFAULT 0,
        qty INTEGER DEFAULT 0,
        cbm REAL DEFAULT 0,
        nw REAL DEFAULT 0,
        created_at TEXT NOT NULL)""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_snap_day ON stock_snapshots(day)")
    conn.execute("""CREATE TABLE IF NOT EXISTS vas_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE,
        order_id INTEGER,
        asn_id INTEGER,
        customer_id INTEGER,
        service_type TEXT,
        target_type TEXT,
        target_ref TEXT,
        sku TEXT,
        qty INTEGER DEFAULT 0,
        priority TEXT DEFAULT 'normal',
        status TEXT DEFAULT 'pending',
        note TEXT,
        result_note TEXT,
        defect_qty INTEGER DEFAULT 0,
        defect_type TEXT,
        location TEXT,
        assignee TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        started_at TEXT,
        done_at TEXT)""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_vas_status ON vas_orders(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_vas_order ON vas_orders(order_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_products_spu ON products(spu_id)")

    # ================= 办公室版（V3）：发运单 / 批次费用 / 行备注 / 别名 =================
    # 一张发运单 = 一次装车发运（一个柜 / 一辆车），可装多张出库单，但明细按订单分行，
    # 不做汇总合并——出了事要能一眼看到是哪张单的哪批货。
    conn.execute("""CREATE TABLE IF NOT EXISTS shipments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        no TEXT UNIQUE,
        customer_id INTEGER,
        ship_date TEXT,
        mode TEXT DEFAULT 'sea',
        carrier TEXT,
        doc_no TEXT,
        container_no TEXT,
        seal_no TEXT,
        vessel_voyage TEXT,
        flight_no TEXT,
        plate_no TEXT,
        driver TEXT,
        dest TEXT,
        remark TEXT,
        status TEXT DEFAULT 'draft',
        created_by TEXT,
        created_at TEXT NOT NULL,
        confirmed_at TEXT,
        short_qty INTEGER DEFAULT 0,
        short_note TEXT,
        cancelled_at TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS shipment_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shipment_id INTEGER NOT NULL,
        order_id INTEGER,
        item_id INTEGER,
        shipped_qty INTEGER DEFAULT 0,
        product_id INTEGER,
        sku TEXT,
        qty INTEGER DEFAULT 0)""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_shp_status ON shipments(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_shp_items ON shipment_items(shipment_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_shp_order ON shipment_items(order_id)")

    # 回收站：客户与库位改为软删除，删除后可在回收站恢复
    for tbl in ("customers", "locations"):
        cols = _cols(tbl)
        if "deleted_at" not in cols:
            conn.execute("ALTER TABLE %s ADD COLUMN deleted_at TEXT" % tbl)
    # 出库单：收货地址 / 联系人 / 电话快照
    for col, decl in [("ship_to", "TEXT"), ("ship_contact", "TEXT"), ("ship_phone", "TEXT")]:
        if col not in _cols("orders"):
            conn.execute("ALTER TABLE orders ADD COLUMN %s %s" % (col, decl))

    # 入库单：到货日（计费起算）、一次性总价仓储费、清零日、撤销
    a_c = _cols("asns")
    for col, decl in [("arrived_date", "TEXT"), ("charge_usd", "REAL"), ("charge_note", "TEXT"),
                      ("charge_closed_at", "TEXT"), ("voided_at", "TEXT"), ("void_reason", "TEXT")]:
        if col not in a_c:
            conn.execute("ALTER TABLE asns ADD COLUMN %s %s" % (col, decl))
    # 入库行：备注 / 差异类型 / 差异说明 / 行状态（待客户确认、拒收）/ 已从该批出掉的件数
    ai_c = _cols("asn_items")
    for col, decl in [("remark", "TEXT"), ("diff_type", "TEXT"), ("diff_note", "TEXT"),
                      ("line_status", "TEXT DEFAULT 'ok'"), ("shipped_qty", "INTEGER DEFAULT 0"),
                      ("want_color", "TEXT"), ("want_size", "TEXT"), ("location", "TEXT")]:
        if col not in ai_c:
            conn.execute("ALTER TABLE asn_items ADD COLUMN %s %s" % (col, decl))
    # 出库行：备注 / 客户原文（未匹配时保留）/ 缺口原因
    oi_c = _cols("order_items")
    for col, decl in [("remark", "TEXT"), ("raw_text", "TEXT"), ("short_reason", "TEXT"),
                      ("line_status", "TEXT"), ("want_color", "TEXT"), ("want_size", "TEXT")]:
        if col not in oi_c:
            conn.execute("ALTER TABLE order_items ADD COLUMN %s %s" % (col, decl))
    o_c = _cols("orders")
    for col, decl in [("due_date", "TEXT"), ("voided_at", "TEXT"), ("void_reason", "TEXT"),
                      ("ship_date", "TEXT")]:
        if col not in o_c:
            conn.execute("ALTER TABLE orders ADD COLUMN %s %s" % (col, decl))
    # 发运单：短装件数必须落库，否则「单据已确认、库存还在」事后无从追查
    s_c = _cols("shipments")
    for col, decl in [("short_qty", "INTEGER DEFAULT 0"), ("short_note", "TEXT")]:
        if col not in s_c:
            conn.execute("ALTER TABLE shipments ADD COLUMN %s %s" % (col, decl))
    # 增值服务：拆吊牌、换衣架、拆衣架这些现场作业，「其他」还要能自己写名称
    if "service_label" not in _cols("vas_orders"):
        conn.execute("ALTER TABLE vas_orders ADD COLUMN service_label TEXT")
    # 发运单运输跟踪：到没到、延没延，只是状态，不碰库存
    for col, decl in [("track_status", "TEXT"), ("eta_date", "TEXT"), ("arrived_at", "TEXT"),
                      ("delay_reason", "TEXT"), ("delay_eta", "TEXT"), ("delay_at", "TEXT")]:
        if col not in s_c:
            conn.execute("ALTER TABLE shipments ADD COLUMN %s %s" % (col, decl))
    conn.execute("""CREATE TABLE IF NOT EXISTS shipment_track_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shipment_id INTEGER NOT NULL,
        from_status TEXT,
        to_status TEXT,
        reason TEXT,
        eta TEXT,
        username TEXT,
        created_at TEXT NOT NULL)""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_ship_track ON shipment_track_log(shipment_id)")
    # 出库按箱取货：这单从哪几个箱里拿的货，箱里的剩余要跟着减
    conn.execute("""CREATE TABLE IF NOT EXISTS order_cartons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        carton_id INTEGER NOT NULL,
        product_id INTEGER,
        sku TEXT,
        qty INTEGER DEFAULT 0,
        location TEXT,
        created_at TEXT NOT NULL)""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_ord_carton ON order_cartons(order_id)")
    # 发运行：记住对应的订单行 id，否则同款多行时只能“取第一行”，会重复出库
    si_c = _cols("shipment_items")
    for col, decl in [("item_id", "INTEGER"), ("shipped_qty", "INTEGER DEFAULT 0")]:
        if col not in si_c:
            conn.execute("ALTER TABLE shipment_items ADD COLUMN %s %s" % (col, decl))

    # ================= V4 数据底座：箱级库存 / 履约 / 跨单发运 / 增值服务 =================
    # 仅做加法：新增列与索引，不修改、不删除既有列，旧数据与旧接口行为不变。
    def _add_cols(table, cols):
        have = _cols(table)
        for name, decl in cols:
            if name not in have:
                conn.execute("ALTER TABLE %s ADD COLUMN %s %s" % (table, name, decl))

    # 功能2 矩阵入库：实际色/码、每箱件数、箱数、重量体积板数与外箱尺寸
    _add_cols("asn_items", [
        ("color", "TEXT"), ("size", "TEXT"),
        ("units_per_carton", "INTEGER DEFAULT 0"),
        ("carton_count", "INTEGER DEFAULT 0"),
        ("gw", "REAL DEFAULT 0"), ("nw", "REAL DEFAULT 0"),
        ("volume", "REAL DEFAULT 0"), ("pallets", "REAL DEFAULT 0"),
        ("dim_l", "REAL DEFAULT 0"), ("dim_w", "REAL DEFAULT 0"), ("dim_h", "REAL DEFAULT 0"),
    ])
    # 功能3 供应商箱号主表：全局唯一箱号、箱型、原箱号/父箱、剩余量、重量尺寸、批次/库位
    _add_cols("cartons", [
        ("supplier_box_no", "TEXT"),
        ("carton_type", "TEXT DEFAULT 'full'"),   # full / original / split / loose / mixed
        ("original_box_no", "TEXT"),
        ("parent_carton_id", "INTEGER"),
        ("remaining_qty", "INTEGER DEFAULT 0"),
        ("gw", "REAL DEFAULT 0"), ("nw", "REAL DEFAULT 0"),
        ("length", "REAL DEFAULT 0"), ("width", "REAL DEFAULT 0"), ("height", "REAL DEFAULT 0"),
        ("volume", "REAL DEFAULT 0"), ("pallet_no", "TEXT"),
        ("asn_id", "INTEGER"), ("lot_id", "INTEGER DEFAULT 0"),
        ("supplier", "TEXT"), ("supplier_id", "INTEGER"), ("status", "TEXT DEFAULT 'open'"),
        ("created_by", "TEXT"),
    ])
    # 功能3 箱内明细：批次/入库行/库位/色码、原始量与预留/拣货/发运量（拆箱留痕）
    _add_cols("carton_items", [
        ("lot_id", "INTEGER DEFAULT 0"), ("asn_item_id", "INTEGER"),
        ("location", "TEXT"), ("color", "TEXT"), ("size", "TEXT"),
        ("original_qty", "INTEGER DEFAULT 0"),
        ("reserved_qty", "INTEGER DEFAULT 0"),
        ("picked_qty", "INTEGER DEFAULT 0"),
        ("shipped_qty", "INTEGER DEFAULT 0"),
    ])
    # 功能4/5 订单：客户 PO、PT#（可改、尽量保留）、CONTROL# 负责人、柜号、履约状态与短装
    # 库位拆成「通道 AISLE + 货位 SPOT」：客户的表就是这么看货的（A-01 = A 通道 01 位）
    _add_cols("locations", [("aisle", "TEXT"), ("spot", "TEXT")])
    # 库存三态：AVAILABLE 可分配 / ERROR 不良品（不可分配）/ REPACKED 已换包装待出
    _add_cols("stock", [("status", "TEXT")])
    try:
        _c = db()
        for _r in _c.execute("SELECT code, aisle, spot FROM locations").fetchall():
            _code = (_r["code"] or "").strip()
            if _code and not (_r["aisle"] or "").strip():
                _m = re.match(r"^([A-Za-z]+)[-\s]?(\d+)$", _code)
                _a, _sp = ((_m.group(1).upper(), _m.group(2)) if _m else (_code, ""))
                _c.execute("UPDATE locations SET aisle=?, spot=? WHERE code=?", (_a, _sp, _code))
        _c.commit()
    except Exception:
        pass
    _add_cols("orders", [
        ("po_no", "TEXT"), ("pt_no", "TEXT"), ("control_by", "TEXT"),
        ("container_no", "TEXT"),
        ("fulfill_status", "TEXT DEFAULT 'ORDERED'"),
        ("short_qty", "INTEGER DEFAULT 0"), ("closed_at", "TEXT"),
        ("client_id", "INTEGER"), ("client_po", "TEXT"),
        # B 组：首末发货日期分开留痕（每次发货是流水，不能互相覆盖），备货完成时间
        ("last_ship_date", "TEXT"), ("packed_at", "TEXT"),
    ])
    # 功能4/5/6 订单行：PO/PT/柜号/供应商、剩余与短装、履约状态、占用批次/箱/库位
    _add_cols("order_items", [
        ("po_no", "TEXT"), ("pt_no", "TEXT"), ("container_no", "TEXT"), ("supplier", "TEXT"),
        ("remaining_qty", "INTEGER DEFAULT 0"), ("short_qty", "INTEGER DEFAULT 0"),
        ("fulfill_status", "TEXT DEFAULT 'ORDERED'"),
        ("lot_id", "INTEGER DEFAULT 0"), ("carton_id", "INTEGER"), ("location", "TEXT"),
        ("closed_at", "TEXT"),
    ])
    # 功能4/6 发运行：跨供应商/批次/箱/库位/PO/PT/柜号的逐行归属
    _add_cols("shipment_items", [
        ("lot_id", "INTEGER DEFAULT 0"), ("supplier", "TEXT"),
        ("carton_id", "INTEGER"), ("location", "TEXT"),
        ("po_no", "TEXT"), ("pt_no", "TEXT"), ("container_no", "TEXT"),
        ("color", "TEXT"), ("size", "TEXT"),
    ])
    # 功能7 增值服务：服务代码 + 箱/发运/订单行/批次/色码的强关联
    _add_cols("vas_orders", [
        ("service_code", "TEXT"), ("carton_id", "INTEGER"),
        ("shipment_id", "INTEGER"), ("shipment_item_id", "INTEGER"),
        ("order_item_id", "INTEGER"), ("lot_id", "INTEGER DEFAULT 0"),
        ("color", "TEXT"), ("size", "TEXT"),
    ])
    # 供应商箱号全局唯一（仅对非空值生效，兼容历史无箱号数据）
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_cartons_supplier_box "
                 "ON cartons(supplier_box_no) WHERE supplier_box_no IS NOT NULL AND supplier_box_no <> ''")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_carton_items_lot ON carton_items(lot_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_carton_items_carton ON carton_items(carton_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_order_items_fulfill ON order_items(fulfill_status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_shipment_items_pt ON shipment_items(pt_no)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_shipment_items_container ON shipment_items(container_no)")

    # 功能5/6 分配台账：一行 = 某订单行从某箱/批次/库位占用的数量，支持跨供应商、批次、箱、库位。
    # 状态机 allocated -> picked -> shipped；短装不关闭，剩余可再次分配/补发。
    conn.execute("""CREATE TABLE IF NOT EXISTS v4_allocations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        order_item_id INTEGER NOT NULL,
        carton_id INTEGER,
        carton_item_id INTEGER,
        lot_id INTEGER DEFAULT 0,
        product_id INTEGER,
        color TEXT, size TEXT, location TEXT,
        qty INTEGER NOT NULL,
        status TEXT DEFAULT 'allocated',
        shipment_id INTEGER,
        created_by TEXT, created_at TEXT NOT NULL,
        picked_at TEXT, shipped_at TEXT
    )""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_v4alloc_order ON v4_allocations(order_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_v4alloc_item ON v4_allocations(order_item_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_v4alloc_carton ON v4_allocations(carton_item_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_v4alloc_status ON v4_allocations(status)")

    # 客户商品别名：客户的写法 -> 系统 SKU。只记「人工确认过」的，系统自己从不推断。
    conn.execute("""CREATE TABLE IF NOT EXISTS product_aliases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER,
        alias TEXT NOT NULL,
        product_id INTEGER NOT NULL,
        source TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL)""")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_alias_lookup ON product_aliases(customer_id, alias)")
    # 导入列映射模板：同一个客户下次粘同样的表，表头自动对位
    conn.execute("""CREATE TABLE IF NOT EXISTS import_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER,
        name TEXT,
        header_map TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT)""")
    # 历史数据：每个没有 SPU 的商品，生成一个同名单规格 SPU
    rows = conn.execute("SELECT * FROM products WHERE spu_id IS NULL").fetchall()
    for r in rows:
        code = next_spu_code(conn)
        cur = conn.execute("INSERT INTO spus(code,name,category,brand,unit,created_at) VALUES(?,?,?,?,?,?)",
                           (code, r["name"], r["category"], None, r["unit"] or "件", r["created_at"] or now()))
        conn.execute("UPDATE products SET spu_id=? WHERE id=?", (cur.lastrowid, r["id"]))

    # ================= 供应商与来货批次（A 组） =================
    # 单据存供应商快照：之后改档案、改联系人，历史 Invoice 重打还是原样
    a_c2 = _cols("asns")
    for col, decl in [("supplier_id", "INTEGER"), ("supplier_name", "TEXT"), ("supplier_contact", "TEXT"),
                      ("supplier_phone", "TEXT"), ("supplier_address", "TEXT")]:
        if col not in a_c2:
            conn.execute("ALTER TABLE asns ADD COLUMN %s %s" % (col, decl))
    ai_c2 = _cols("asn_items")
    if "lot_id" not in ai_c2:
        conn.execute("ALTER TABLE asn_items ADD COLUMN lot_id INTEGER")
    si_c2 = _cols("shipment_items")
    if "lot_id" not in si_c2:
        conn.execute("ALTER TABLE shipment_items ADD COLUMN lot_id INTEGER")
    e_c = _cols("exports")
    for col, decl in [("path", "TEXT"), ("filters", "TEXT")]:
        if col not in e_c:
            conn.execute("ALTER TABLE exports ADD COLUMN %s %s" % (col, decl))
    mv_c2 = _cols("movements")
    for col, decl in [("lot_id", "INTEGER"), ("supplier_id", "INTEGER")]:
        if col not in mv_c2:
            conn.execute("ALTER TABLE movements ADD COLUMN %s %s" % (col, decl))

    # 老数据回填：库里已有的库存全部挂到「历史库存」批次（lot_id=0），数量不变。
    # 之后 stock.qty 恒等于该款×库位所有批次之和，一致性校验以这个为准。
    missing = conn.execute("""SELECT s.product_id, s.location, s.qty FROM stock s
                              WHERE s.qty <> 0 AND NOT EXISTS (
                                  SELECT 1 FROM stock_lots l
                                  WHERE l.product_id=s.product_id AND l.location=s.location
                                    AND l.lot_id=0)""").fetchall()
    for r in missing:
        covered = conn.execute("""SELECT IFNULL(SUM(qty),0) q FROM stock_lots
                                  WHERE product_id=? AND location=?""",
                               (r["product_id"], r["location"])).fetchone()["q"]
        gap = int(r["qty"] or 0) - int(covered or 0)
        if gap != 0:
            conn.execute("""INSERT INTO stock_lots(product_id,location,lot_id,qty,updated_at)
                            VALUES(?,?,0,?,?)""", (r["product_id"], r["location"], gap, now()))
    # 供应商名字：老 asns 上的自由文本，能对上档案的就挂上 id（对不上就留在快照字段里）
    if conn.execute("SELECT COUNT(*) c FROM suppliers").fetchone()["c"] == 0:
        names = conn.execute("""SELECT DISTINCT supplier FROM asns
                                WHERE supplier IS NOT NULL AND TRIM(supplier) <> ''""").fetchall()
        for i, r in enumerate(names, 1):
            conn.execute("""INSERT INTO suppliers(code,name,status,remark,created_at,created_by)
                            VALUES(?,?,'active',?,?,?)""",
                         ("SUP-%04d" % i, r["supplier"].strip(), "由历史入库单自动建档", now(), "system"))
    for r in conn.execute("""SELECT id, supplier FROM asns
                             WHERE supplier_id IS NULL AND supplier IS NOT NULL
                               AND TRIM(supplier) <> ''""").fetchall():
        s = conn.execute("SELECT * FROM suppliers WHERE name=?", (r["supplier"].strip(),)).fetchone()
        if s:
            conn.execute("""UPDATE asns SET supplier_id=?, supplier_name=IFNULL(supplier_name,?),
                                     supplier_contact=IFNULL(supplier_contact,?),
                                     supplier_phone=IFNULL(supplier_phone,?),
                                     supplier_address=IFNULL(supplier_address,?)
                            WHERE id=?""",
                         (s["id"], s["name"], s["contact"], s["phone"], s["address"], r["id"]))
    # 老入库单没有批次：给每张有货的入库单补一个「历史批次」，号用入库单号，便于追溯页能用
    for r in conn.execute("""SELECT a.id, a.no, a.customer_id, a.supplier_id, a.arrived_date,
                                    IFNULL(a.eta,'') eta, IFNULL(a.container_no,'') cno,
                                    IFNULL(a.origin_country,'') oc
                             FROM asns a
                             WHERE NOT EXISTS (SELECT 1 FROM lots l WHERE l.asn_id=a.id)
                               AND EXISTS (SELECT 1 FROM asn_items i WHERE i.asn_id=a.id)""").fetchall():
        conn.execute("""INSERT INTO lots(no,supplier_id,asn_id,customer_id,invoice_no,arrived_date,
                                    container_no,origin_country,status,remark,created_by,created_at)
                        VALUES(?,?,?,?,?,?,?,?,'open',?,?,?)""",
                     (r["no"], r["supplier_id"], r["id"], r["customer_id"], r["no"],
                      r["arrived_date"] or r["eta"], r["cno"], r["oc"], "历史单据自动补批次",
                      "system", now()))
    # 批次明细行：老单据的行挂到自己单据的批次上
    for r in conn.execute("""SELECT i.id, l.id lid FROM asn_items i JOIN lots l ON l.asn_id=i.asn_id
                             WHERE i.lot_id IS NULL""").fetchall():
        conn.execute("UPDATE asn_items SET lot_id=? WHERE id=?", (r["lid"], r["id"]))

    # 历史批次的货要从「未分批次(lot 0)」挪到各自批次里，否则批次页全是 0，追溯等于没有。
    # 依据是入库流水：同一张入库单、同一个库位进了多少，就是这批货的切片；只挪 lot 0 里真有的量。
    for lt in conn.execute("""SELECT l.id, l.asn_id, IFNULL(a.no,'') no, IFNULL(a.arrived_date,'') ad
                              FROM lots l JOIN asns a ON a.id=l.asn_id
                              WHERE l.remark='历史单据自动补批次'
                                AND NOT EXISTS (SELECT 1 FROM stock_lots sl
                                                WHERE sl.lot_id=l.id AND sl.qty>0)""").fetchall():
        for mv in conn.execute("""SELECT m.product_id, m.location, SUM(m.qty) q
                                  FROM movements m
                                  WHERE m.reference_no=? AND m.type IN ('in','inbound')
                                    AND m.location IS NOT NULL
                                  GROUP BY m.product_id, m.location""", (lt["no"],)).fetchall():
            have = conn.execute("""SELECT IFNULL(SUM(qty),0) q FROM stock_lots
                                   WHERE product_id=? AND location=? AND lot_id=0""",
                                (mv["product_id"], mv["location"])).fetchone()["q"]
            take = min(int(mv["q"] or 0), int(have or 0))
            if take <= 0:
                continue
            conn.execute("""UPDATE stock_lots SET qty=qty-? WHERE product_id=? AND location=? AND lot_id=0""",
                         (take, mv["product_id"], mv["location"]))
            ex = conn.execute("""SELECT id FROM stock_lots WHERE product_id=? AND location=? AND lot_id=?""",
                              (mv["product_id"], mv["location"], lt["id"])).fetchone()
            if ex:
                conn.execute("UPDATE stock_lots SET qty=qty+? WHERE id=?", (take, ex["id"]))
            else:
                conn.execute("""INSERT INTO stock_lots(product_id,location,lot_id,qty,updated_at)
                                VALUES(?,?,?,?,?)""",
                             (mv["product_id"], mv["location"], lt["id"], take, now()))
    conn.execute("DELETE FROM stock_lots WHERE qty=0 AND lot_id<>0")

    # ---- 索引补齐（J1）：单号 / 客户 / 供应商 / 批次 / 日期 / 款号 / 库位 / 状态 ----
    for sql in (
        "CREATE INDEX IF NOT EXISTS ix_stock_prod ON stock(product_id)",
        "CREATE INDEX IF NOT EXISTS ix_stock_loc ON stock(location)",
        "CREATE INDEX IF NOT EXISTS ix_stocklots_lot ON stock_lots(lot_id)",
        "CREATE INDEX IF NOT EXISTS ix_stocklots_prod ON stock_lots(product_id, location)",
        "CREATE INDEX IF NOT EXISTS ix_mv_product ON movements(product_id)",
        "CREATE INDEX IF NOT EXISTS ix_mv_lot ON movements(lot_id)",
        "CREATE INDEX IF NOT EXISTS ix_mv_ref ON movements(reference_no)",
        "CREATE INDEX IF NOT EXISTS ix_mv_type_time ON movements(type, created_at)",
        "CREATE INDEX IF NOT EXISTS ix_lots_no ON lots(no)",
        "CREATE INDEX IF NOT EXISTS ix_lots_asn ON lots(asn_id)",
        "CREATE INDEX IF NOT EXISTS ix_lots_sup ON lots(supplier_id)",
        "CREATE INDEX IF NOT EXISTS ix_lots_cust ON lots(customer_id)",
        "CREATE INDEX IF NOT EXISTS ix_sup_code ON suppliers(code)",
        "CREATE INDEX IF NOT EXISTS ix_sup_name ON suppliers(name)",
        "CREATE INDEX IF NOT EXISTS ix_asn_cust ON asns(customer_id, arrived_date)",
        "CREATE INDEX IF NOT EXISTS ix_asn_sup ON asns(supplier_id)",
        "CREATE INDEX IF NOT EXISTS ix_asn_inv ON asns(invoice_no)",
        "CREATE INDEX IF NOT EXISTS ix_oi_order ON order_items(order_id)",
        "CREATE INDEX IF NOT EXISTS ix_oi_product ON order_items(product_id)",
        "CREATE INDEX IF NOT EXISTS ix_orders_cust ON orders(customer_id, created_at)",
        "CREATE INDEX IF NOT EXISTS ix_orders_status ON orders(status)",
        "CREATE INDEX IF NOT EXISTS ix_orders_sfpo ON orders(sf_po)",
        "CREATE INDEX IF NOT EXISTS ix_shipments_cust ON shipments(customer_id, ship_date)",
        "CREATE INDEX IF NOT EXISTS ix_shipitems_product ON shipment_items(product_id)",
    ):
        try:
            conn.execute(sql)
        except Exception:
            pass

    try:
        trade.migrate(conn)
    except Exception as exc:                       # 迁移里任一段失败都不该让整个更新/启动中断
        print("[migrate] trade.migrate 跳过：%s" % exc)

    # 导出记录：格式、字段、视图、异步状态
    _add = [("format", "TEXT"), ("fields", "TEXT"), ("view_mode", "TEXT"),
            ("params", "TEXT"), ("error", "TEXT"), ("started_at", "TEXT"), ("finished_at", "TEXT"),
            ("file_path", "TEXT")]
    _cols = [r["name"] for r in conn.execute("PRAGMA table_info(exports)")]
    # Postgres 的 PRAGMA 会被适配层忽略，回落到 information_schema
    if not _cols:
        try:
            _cols = [r["column_name"] for r in conn.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_name='exports'")]
        except Exception:
            _cols = []
    for _n, _t in _add:
        if _n not in _cols:
            try:
                conn.execute("ALTER TABLE exports ADD COLUMN %s %s" % (_n, _t))
            except Exception:
                pass
    conn.commit()

    # 历史时间戳一次性换成洛杉矶时间（有标记，只跑一次）
    try:
        shift_timestamps_to_pt(conn)
    except Exception:
        pass


def next_spu_code(conn):
    nums = []
    for r in conn.execute("SELECT code FROM spus WHERE code LIKE 'SPU-%'"):
        tail = (r["code"] or "").split("-")[-1]
        if tail.isdigit():
            nums.append(int(tail))
    nxt = (max(nums) + 1) if nums else 1001
    code = "SPU-%d" % nxt
    while conn.execute("SELECT 1 FROM spus WHERE code=?", (code,)).fetchone():
        nxt += 1
        code = "SPU-%d" % nxt
    return code


def init_db(force=False):
    if pgdb.ENABLED:
        if force:
            pgdb.reset_schema()
        conn = db()
        conn.executescript(SCHEMA)
        migrate(conn)
        if conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"] == 0:
            seed(conn)
            migrate(conn)   # 种子里的老式单品也补上 SPU
        try:
            take_snapshot(conn)   # 每天记一次在库快照，结算时算日均要用
        except Exception:
            traceback.print_exc()
        conn.close()
        return
    if force and os.path.exists(DB_PATH):
        os.remove(DB_PATH)
    conn = db()
    conn.executescript(SCHEMA)
    migrate(conn)
    if conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"] == 0:
        seed(conn)
        migrate(conn)   # 种子里的老式单品也补上 SPU
    try:
        take_snapshot(conn)
    except Exception:
        traceback.print_exc()
    conn.close()


def seed(conn):
    t = now()
    conn.execute("INSERT INTO users(username,password_hash,role,name,created_at) VALUES(?,?,?,?,?)",
                 ("admin", hash_pw("admin123"), "admin", "管理员 Admin", t))
    conn.execute("INSERT INTO users(username,password_hash,role,name,created_at) VALUES(?,?,?,?,?)",
                 ("keeper", hash_pw("keeper123"), "operator", "仓务员 Ah Wai", t))
    conn.execute("INSERT INTO users(username,password_hash,role,name,created_at) VALUES(?,?,?,?,?)",
                 ("finance", hash_pw("finance123"), "finance", "财务 Finance", t))

    for code, desc, desc_en in (("A-01", "A区 第1排", "Zone A · Row 1"), ("A-02", "A区 第2排", "Zone A · Row 2"),
                                ("A-03", "A区 第3排", "Zone A · Row 3"), ("B-01", "B区 第1排", "Zone B · Row 1")):
        conn.execute("INSERT INTO locations(code,description,description_en) VALUES(?,?,?)", (code, desc, desc_en))

    # 服装品类种子数据：三个款式（SPU），每个款式多个颜色 × 尺码
    demo_styles = [
        {
            "name": "基础纯棉短袖T恤 Basic Cotton Tee", "category": "服装", "brand": "WMS Basics",
            "colors": ["黑 Black", "白 White", "蓝 Blue"], "sizes": ["S", "M", "L", "XL"],
            "loc": "A-01", "safety": 8,
            "supplier_name": "恒隆制衣厂 Hang Lung Garment", "supplier_contact": "+852 2345 6789 · sales@hanglung.example",
            "stock": {("黑 Black", "S"): 24, ("黑 Black", "M"): 36, ("黑 Black", "L"): 12, ("黑 Black", "XL"): 6,
                      ("白 White", "S"): 18, ("白 White", "M"): 30, ("白 White", "L"): 8, ("白 White", "XL"): 4,
                      ("蓝 Blue", "S"): 14, ("蓝 Blue", "M"): 22, ("蓝 Blue", "L"): 0, ("蓝 Blue", "XL"): 5},
            "barcodes": {("黑 Black", "M"): "6901236346853", ("白 White", "M"): "6901236346860"},
        },
        {
            "name": "加绒连帽卫衣 Fleece Hoodie", "category": "服装", "brand": "WMS Basics",
            "colors": ["灰 Grey", "黑 Black"], "sizes": ["M", "L", "XL", "XXL"],
            "loc": "A-02", "safety": 5,
            "supplier_name": "永泰针织 Yung Tai Knitting", "supplier_contact": "+852 2766 1234",
            "stock": {("灰 Grey", "M"): 16, ("灰 Grey", "L"): 20, ("灰 Grey", "XL"): 9, ("灰 Grey", "XXL"): 3,
                      ("黑 Black", "M"): 12, ("黑 Black", "L"): 18, ("黑 Black", "XL"): 7, ("黑 Black", "XXL"): 2},
            "barcodes": {("灰 Grey", "L"): "6901236346877"},
        },
        {
            "name": "直筒牛仔长裤 Straight Denim", "category": "服装", "brand": "WMS Basics",
            "colors": ["深蓝 Dark Blue", "浅蓝 Light Blue"], "sizes": ["28", "29", "30", "31", "32"],
            "loc": "A-03", "safety": 4,
            "supplier_name": "新界牛仔 New Territories Denim", "supplier_contact": "+86 138 0000 4321",
            "stock": {(c, n): q
                      for c, qs in (("深蓝 Dark Blue", [8, 14, 20, 11, 6]),
                                    ("浅蓝 Light Blue", [6, 9, 12, 5, 3]))
                      for n, q in zip(["28", "29", "30", "31", "32"], qs)},
            "barcodes": {},
        },
        {
            # 对照用户实拍吊牌：ART. 1887/782/250，尺码 140cm，条码 01887782250101
            "name": "儿童纯棉印花T恤 Kids Cotton Tee", "category": "服装", "brand": "ART 1887",
            "colors": ["白 White", "藏青 Navy"], "sizes": ["110", "120", "130", "140", "150"],
            "loc": "B-01", "safety": 6,
            "supplier_name": "东莞童装厂 Dongguan Kidswear", "supplier_contact": "+86 769 8888 1234",
            "stock": {("白 White", "110"): 12, ("白 White", "120"): 18, ("白 White", "130"): 22,
                      ("白 White", "140"): 26, ("白 White", "150"): 14,
                      ("藏青 Navy", "110"): 9, ("藏青 Navy", "120"): 15, ("藏青 Navy", "130"): 20,
                      ("藏青 Navy", "140"): 24, ("藏青 Navy", "150"): 11},
            "barcodes": {},
            # 厂商吊牌原码（不占系统条码，单独存 product_barcodes）
            "ext_barcodes": {("白 White", "140"): ["01887782250101"]},
            "trade": ("6111.20", "CN", "Kids cotton knitted T-shirt", 0.12, 0.0016),
        },
    ]
    seed_scripts = []
    for st in demo_styles:
        code = next_spu_code(conn)
        cur = conn.execute("""INSERT INTO spus(code,name,category,brand,supplier_name,supplier_contact,unit,created_at)
                              VALUES(?,?,?,?,?,?,?,?)""",
                           (code, st["name"], st["category"], st["brand"],
                            st.get("supplier_name", ""), st.get("supplier_contact", ""), "件", t))
        spu = conn.execute("SELECT * FROM spus WHERE id=?", (cur.lastrowid,)).fetchone()
        if st.get("trade"):
            hs, origin, declared, nw, cbm = st["trade"]
            conn.execute("""UPDATE spus SET hs_code=?, origin_country=?, declared_name=?,
                              net_weight=?, cbm=? WHERE id=?""", (hs, origin, declared, nw, cbm, spu["id"]))
            spu = conn.execute("SELECT * FROM spus WHERE id=?", (spu["id"],)).fetchone()
        for c in st["colors"]:
            for z in st["sizes"]:
                qty = st["stock"].get((c, z), 0)
                made = add_variant(conn, {"user_id": 1, "username": "seed", "role": "admin"}, spu, c, z,
                                   st["barcodes"].get((c, z), ""), st["safety"], qty, st["loc"])
                if qty > 0:
                    seed_scripts.append((made["sku"], st["loc"], qty))
                for ext in (st.get("ext_barcodes") or {}).get((c, z), []):
                    try:
                        conn.execute("""INSERT OR IGNORE INTO product_barcodes
                                          (product_id,barcode,source,note,created_at) VALUES(?,?,?,?,?)""",
                                     (made["id"], ext, "vendor", "厂商吊牌原码", t))
                    except Exception:
                        pass

    # 造几笔近几天的出入库，让仪表盘有数据（必须真的动库存，光写流水会让账实对不上）
    demo_moves = []
    seed_user = {"user_id": 2, "username": "keeper", "role": "operator"}
    for i, (sku, loc, q, typ) in enumerate(
            [(seed_scripts[0][0], "A-01", 5, "outbound"), (seed_scripts[4][0], "A-01", 3, "outbound"),
             (seed_scripts[1][0], "A-01", 12, "inbound")]):
        try:
            move_stock(seed_user, typ, sku, loc, q, batch="BATCH-0002",
                       remark="演示数据 Demo", reference_no="SO-1000%d" % i, _conn=conn)
        except BizError:
            pass

    # 3PL 门户演示数据：一个商家、挂两个款式、一张 ASN、一张出库订单
    cur = conn.execute("""INSERT INTO customers(code,name,contact_name,email,phone,address,status,created_at)
                          VALUES('C-001','North Peak Apparel','Amy Chan','amy@northpeak.example',
                                 '+852 3100 2288','Unit 12, Kwai Chung, HK','active',?)""", (t,))
    cid = cur.lastrowid
    cur2 = conn.execute("""INSERT INTO customers(code,name,contact_name,email,phone,address,status,created_at)
                           VALUES('C-002','Harbour Kids Trading','Ken Wong','ken@harbourkids.example',
                                  '+852 2755 6611','Unit 3, Tsuen Wan, HK','active',?)""", (t,))
    cid2 = cur2.lastrowid
    # 每个款式都要挂货主：客户筛选、月度结算、装箱单的抬头都靠这个字段
    conn.execute("UPDATE spus SET customer_id=? WHERE code IN ('SPU-1001','SPU-1002')", (cid,))
    conn.execute("UPDATE spus SET customer_id=? WHERE customer_id IS NULL", (cid2,))
    # 外贸属性：HS 编码 / 原产地 / 单件净重与体积
    # HS / 申报品名必须跟款式一一对应，报关单上写错编码是硬伤
    trade_meta = [("1001", "6109.10", "CN", "Cotton knitted T-shirt", 0.18, 0.0021),
                  ("1002", "6110.20", "CN", "Knitted cotton hoodie", 0.62, 0.0062),
                  ("1003", "6203.42", "VN", "Cotton denim trousers, woven", 0.42, 0.0048),
                  ("1004", "6111.20", "CN", "Kids cotton knitted T-shirt", 0.12, 0.0016)]
    for tail, hs, origin, declared, nw, cbm in trade_meta:
        conn.execute("""UPDATE spus SET hs_code=?, origin_country=?, declared_name=?, net_weight=?, cbm=?
                        WHERE code=?""", (hs, origin, declared, nw, cbm, "SPU-" + tail))

    asn_no = "ASN-0001"
    cur = conn.execute("""INSERT INTO asns(no,customer_id,supplier,eta,status,remark,created_by,created_at,
                            container_no,bl_no,trade_mode,origin_country,port_of_loading)
                          VALUES(?,?,'North Peak Garment Factory',?,'open','Spring replenishment','admin',?,
                            'MSKU 4712 883','BL-SHA-2026-0118','general','CN','Shanghai (CNSHA)')""",
                       (asn_no, cid, (datetime.now() + timedelta(days=4)).strftime("%Y-%m-%d"), t))
    aid = cur.lastrowid
    for sku, q in [(seed_scripts[0][0], 60), (seed_scripts[4][0], 40)]:
        pid = conn.execute("SELECT id FROM products WHERE sku=?", (sku,)).fetchone()["id"]
        conn.execute("INSERT INTO asn_items(asn_id,product_id,expected_qty,received_qty) VALUES(?,?,?,0)",
                     (aid, pid, q))
    cur = conn.execute("""INSERT INTO orders(no,customer_id,customer_ref,status,remark,created_by,created_at,
                            dest_country,incoterm,customs_status)
                          VALUES('SO-0001',?,?,'draft','Retail allocation','admin',?,'US','FOB','pending')""",
                       (cid, "PO-2026-118", t))
    oid = cur.lastrowid
    for sku, q in [(seed_scripts[0][0], 12), (seed_scripts[1][0], 8)]:
        pid = conn.execute("SELECT id FROM products WHERE sku=?", (sku,)).fetchone()["id"]
        conn.execute("INSERT INTO order_items(order_id,product_id,qty,allocated_qty,picked_qty,shipped_qty) VALUES(?,?,?,0,0,0)",
                     (oid, pid, q))
    conn.execute("INSERT INTO audits(username,action,entity,entity_id,detail,created_at) VALUES('system','seed','database','0','demo data created',?)", (t,))



# ---------------------------------------------------------------- 条码（EAN-13）
_EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011",
          "0110001", "0101111", "0111011", "0110111", "0001011"]
_EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101",
          "0111001", "0000101", "0010001", "0001001", "0010111"]
_EAN_R = ["1110010", "1100110", "1101100", "1000010", "1011100",
          "1001110", "1010000", "1000100", "1001000", "1110100"]
_EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
               "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"]


def ean13_modules(code):
    """把 13 位 EAN 转成 95 个模块的 0/1 串；校验位不对也能画（用前 12 位重算）"""
    code = "".join(ch for ch in (code or "") if ch.isdigit())
    if len(code) < 12:
        return None
    body = code[:12]
    digits = [int(c) for c in body]
    chk = (10 - (sum(digits[0::2]) + 3 * sum(digits[1::2])) % 10) % 10
    full = body + str(chk)
    parity = _EAN_PARITY[int(full[0])]
    out = "101"
    for i, ch in enumerate(full[1:7]):
        out += (_EAN_L if parity[i] == "L" else _EAN_G)[int(ch)]
    out += "01010"
    for ch in full[7:]:
        out += _EAN_R[int(ch)]
    out += "101"
    return full, out


def ean13_svg(code, module=2, height=70):
    res = ean13_modules(code)
    if not res:
        return None
    full, bits = res
    width = len(bits) * module
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">'
             % (width, height + 16, width, height + 16),
             '<rect width="100%" height="100%" fill="#fff"/>']
    x = 0
    for b in bits:
        if b == "1":
            parts.append('<rect x="%d" y="0" width="%d" height="%d" fill="#111"/>' % (x, module, height))
        x += module
    parts.append('<text x="%d" y="%d" font-family="monospace" font-size="12" text-anchor="middle" fill="#111">%s</text>'
                 % (width // 2, height + 13, full))
    parts.append("</svg>")
    return "".join(parts)


# ---------------------------------------------------------------- 业务逻辑
def ship_confirm(conn, s, sid, user):
    """一张发运单实际扣库存并回写订单行：按实发算，缺货记缺口不阻断。
    事务由本函数自己开与提交；调用方不要在外面开事务。"""
    conn.execute("BEGIN")
    moved, short = 0, 0
    touched_orders = {}
    for si in conn.execute("SELECT * FROM shipment_items WHERE shipment_id=?", (sid,)).fetchall():
        left = int(si["qty"] or 0)
        if left <= 0:
            continue
        got = 0
        pid = _resolve_pid(conn, si["sku"], si["product_id"])
        if not pid:
            short += left          # 商品都认不出来，整行记缺口，不阻断
            continue
        # 人工点过批次就只从那一批里拿货；没点就按到货日先后（不是自动配批，只是兜底）
        pick_lot = int(si["lot_id"]) if ("lot_id" in si.keys() and si["lot_id"]) else 0
        if pick_lot:
            locs = conn.execute("""SELECT location, qty FROM stock_lots
                                    WHERE product_id=? AND lot_id=? AND qty>0
                                    ORDER BY location""", (pid, pick_lot)).fetchall()
        else:
            locs = conn.execute("SELECT location, qty FROM stock WHERE product_id=? AND qty>0 " + FIFO_SQL,
                                (pid,)).fetchall()
        for L in locs:
            if left <= 0:
                break
            take = min(left, L["qty"])
            move_stock(user, "outbound", si["sku"], L["location"], take, "",
                       "Ship " + s["no"], reference_no=s["no"], channel="order",
                       courier=s["carrier"] or "", tracking_no=s["doc_no"] or "", _conn=conn,
                       lot_id=pick_lot or None)
            left -= take
            got += take
        if left > 0:            # 库存不足只记缺口，绝不整单回滚
            short += left
        if got > 0:
            # 批次分摊：把出掉的件数摊回入库批次，批次清零就停止计费
            batch_alloc_out(conn, pid, got)
            # 精确回写订单行：优先用 item_id，同款多行时才不会记到错行
            row = None
            if si["item_id"]:
                row = conn.execute("SELECT * FROM order_items WHERE id=?",
                                   (int(si["item_id"]),)).fetchone()
            if row is None and si["order_id"]:
                row = conn.execute("""SELECT * FROM order_items
                                      WHERE order_id=? AND product_id=?
                                      ORDER BY id LIMIT 1""",
                                   (si["order_id"], pid)).fetchone()
            if row:
                # 并发保护：只有「已发 + 本次 <= 订购」才写，别人同时做单也不会超发
                cur2 = conn.execute("""UPDATE order_items
                                        SET shipped_qty=IFNULL(shipped_qty,0)+?
                                      WHERE id=? AND IFNULL(shipped_qty,0)+?<=qty""",
                                    (got, row["id"], got))
                if cur2.rowcount == 0:
                    raise BizError("ship_over_remain", remain=max(0, int(row["qty"] or 0)
                                                                   - int(row["shipped_qty"] or 0)),
                                   qty=int(row["qty"] or 0), shipped=int(row["shipped_qty"] or 0))
            conn.execute("UPDATE shipment_items SET shipped_qty=? WHERE id=?",
                         (got, si["id"]))
            touched_orders[si["order_id"]] = True
            moved += got
    if moved <= 0:          # 一件都没出成，这张单没有意义，整单回滚让人去补货
        raise BizError("ship_no_stock")
    # 订单状态：全发完 shipped，否则 partial
    for oid in [k for k in touched_orders if k]:
        o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
        if not o:
            continue
        tot = conn.execute("""SELECT IFNULL(SUM(qty),0) q, IFNULL(SUM(shipped_qty),0) s
                              FROM order_items WHERE order_id=?""", (oid,)).fetchone()
        st = "shipped" if (tot["q"] > 0 and tot["s"] >= tot["q"]) else "partial"
        # 首次发货日只在第一次写，之后每批只更新「最近发货日」，日期流水看发运单
        conn.execute("""UPDATE orders SET status=?,
                          ship_date=COALESCE(NULLIF(IFNULL(ship_date,''),''), ?),
                          last_ship_date=?, shipped_at=? WHERE id=?""",
                     (st, s["ship_date"], s["ship_date"], now(), oid))
    # 短装必须落库：否则「单据已确认、库存还在」事后查不出来
    ship_st = "partial" if short > 0 else "confirmed"
    # 短装不阻断，但必须留一行字：否则事后只看到「已确认」，不知道少发了什么
    note = ("短装 %d 件：库存不足，留在原出库单未发，可另建一张补发" % short) if short > 0 else ""
    conn.execute("""UPDATE shipments SET status=?, confirmed_at=?, short_qty=?,
                   remark=CASE WHEN ?='' THEN IFNULL(remark,'')
                               WHEN IFNULL(remark,'')='' THEN ?
                               ELSE IFNULL(remark,'') || '；' || ? END,
                   track_status=COALESCE(NULLIF(track_status,''),'in_transit') WHERE id=?""",
                 (ship_st, now(), short, note, note, note, sid))
    # 按箱取的货：只扣本单真正发掉的数量（实发），同一款跨箱时按行先后扣，剩下的留在原箱
    try:
        for si in conn.execute("""SELECT order_id, product_id, IFNULL(shipped_qty,0) got
                                    FROM shipment_items
                                   WHERE shipment_id=? AND order_id IS NOT NULL
                                     AND IFNULL(shipped_qty,0)>0""", (sid,)).fetchall():
            left = int(si["got"] or 0)
            for bp in conn.execute("""SELECT carton_id FROM order_cartons
                                        WHERE order_id=? AND product_id=? ORDER BY id""",
                                    (si["order_id"], si["product_id"])).fetchall():
                if left <= 0:
                    break
                have = conn.execute("""SELECT IFNULL(qty,0) q FROM carton_items
                                         WHERE carton_id=? AND product_id=?""",
                                    (bp["carton_id"], si["product_id"])).fetchone()
                take = min(left, int((have["q"] if have else 0) or 0))
                if take <= 0:
                    continue
                conn.execute("""UPDATE carton_items SET qty = MAX(qty - ?, 0)
                                  WHERE carton_id=? AND product_id=?""",
                             (take, bp["carton_id"], si["product_id"]))
                left -= take
    except Exception:
        pass
    closed = batch_close_zero(conn)
    audit(conn, user, "confirm", "shipment", sid,
          "%s out=%d short=%d%s" % (s["no"], moved, short, " partial" if short else ""))
    conn.execute("COMMIT")
    return {"qty": moved, "short": short, "status": ship_st, "closed": closed}

class BizError(Exception):
    """带 key 的业务异常，由 handler 按当前语言翻译"""
    def __init__(self, key, **params):
        self.key = key
        self.params = params
        super().__init__(key)


# ---------------------------------------------------------------- 多语言文案
MSG = {
    "zh": {
        "type_error": "类型错误",
        "qty_int": "数量必须是整数",
        "qty_positive": "数量必须大于 0",
        "need_location": "请选择库位",
        "product_missing": "找不到「{sku}」。SKU 要填款号-规格（如 SPU-1001-01），也可以直接输入款式名从下拉里选",
        "insufficient": "库存不足：{name} 在 {loc} 只有 {have} {unit}，无法出库 {want}",
        "stock_fail": "库存操作失败，请稍后重试或联系管理员",
        "bad_request": "请求格式错误",
        "login_required": "请先登录",
        "server_error": "服务器错误：{err}",
        "not_found_endpoint": "接口不存在",
        "server_error_plain": "服务器出了点问题，请重试；如果一直这样请联系管理员",
        "login_failed": "账号或密码错误",
        "user_disabled": "这个账号已被停用，请找管理员",
        "user_exists": "账号 {username} 已存在",
        "user_pw_weak": "密码至少 6 位",
        "user_need_name": "请填姓名",
        "user_need_username": "请填登录账号（字母/数字，3 位以上）",
        "user_bad_role": "角色只能是管理员、操作员或财务",
        "user_last_admin": "至少要留一个启用中的管理员，不能停用/降级最后一个",
        "user_self": "不能停用或降级自己的账号",
        "user_created": "已创建账号 {username}（首次登录请让他自己改密码）",
        "user_updated": "账号 {username} 已更新",
        "user_pw_reset": "已重置 {username} 的密码",
        "user_pw_changed": "密码已修改，请用新密码重新登录",
        "user_pw_wrong": "原密码不对",
        "user_missing": "找不到这个账号",
        "admin_add": "只有管理员可以新增商品",
        "finance_readonly": "财务账号只能查看和导出，不能修改或出入库",
        "order_missing": "订单不存在",
        "vas_need_service": "请选择增值服务类型（换吊牌 / 换包装 / 重贴箱唛 / 拆吊牌 / 换衣架 / 拆衣架 / 其他）",
        "vas_other_label": "选了「其他」要把服务名称写上",
        "vas_qty_bad": "数量必须是不小于 0 的整数",
        "vas_missing": "增值工单不存在",
        "vas_not_open": "这张工单当前状态是 {status}，不能再操作",
        "vas_created": "已创建增值工单 {no}",
        "vas_claim": "已认领 {no}，可以开始作业",
        "vas_done": "工单 {no} 已完成",
        "vas_cancel": "工单 {no} 已取消",
        "vas_defect_need_sku": "登记不良数量前，工单必须先绑定 SKU",
        "order_prio_bad": "优先级无效，请选择普通、加急或特急",
        "order_prio_set": "订单 {no} 已标记为 {p}",
        "admin_only": "只有管理员可以做这个操作",
        "adjust_admin": "只有管理员可以调整库存",
        "adjust_ok": "库存已调整：{name} {before} → {after}（{diff}）",
        "adjust_same": "库存没有变化（{qty}），未生成调整记录",
        "adjust_qty_bad": "实际库存必须是不小于 0 的整数",
        "loc_frozen": "该库位正在盘点中，暂时不能出入库",
        "qc_need_lines": "请至少填写一行质检数量",
        "take_missing": "盘点单不存在",
        "take_sku_missing": "这个 SKU 不在本次盘点范围内",
        "defect_missing": "不良品记录已处理",
        "defect_saved": "不良品已登记：良品库存已扣，货进不良位",
        "defect_no_stock": "这个库位没有这么多良品（{sku} @{location} 只有 {have} 件，要 {need} 件）",
        "adjust_no_product": "找不到商品「{sku}」，请用款号/SKU，或在出入库页面输入款式名搜索",
        "admin_edit": "只有管理员可以修改商品",
        "admin_del": "只有管理员可以删除商品",
        "delete_has_stock": "商品 {sku} 还有 {qty} 库存，请先出库清零再删除",
        "product_deleted": "商品 {sku} 已删除",
        "product_archived": "商品 {sku} 已停用（有历史流水，流水记录已保留）",
        "product_created": "已建档 {sku} · {name}",
        "variants_created": "已生成 {n} 个规格",
        "carton_saved": "外箱条码已绑定 {n} 个规格",
        "carton_inbound": "已按外箱清单入库 {n} 个规格，共 {total} 件",
        "variants_skipped": "已生成 {n} 个规格，跳过 {k} 个重复（该款式下已有这个颜色+尺码）",
        "variant_dup": "该款式已存在「{color} / {size}」规格（{sku}），可直接扫码入库",
        "matrix_too_big": "一次最多生成 300 个规格",
        "spu_missing": "款式不存在",
        "spu_deleted": "款式 {code} 已删除",
        "spu_archived": "款式 {code} 有历史流水，已停用（流水记录保留）",
        "spu_has_stock": "款式 {code} 还有 {qty} 件库存，先出库清零再删除",
        "sku_name_required": "SKU 和商品名称必填",
        "safety_number": "安全库存必须是数字",
        "sku_exists": "SKU {sku} 已存在",
        "barcode_exists": "条码 {code} 已绑定到其他商品",
        "barcode_digits": "这是商品条码（{code}），请先在商品管理里把它绑定到某个 SKU",
        "location_dup": "库位 {codes} 已存在",
        "location_mix_conflict": "库位 {code} 里已有同款库存 {n} 条，直接改名会混在一起；请先把货移走或换个库位名",
        "location_not_found": "找不到库位 {code}",
        "location_in_use": "库位 {code} 里还有 {qty} 件货，先把货移走再删",
        "location_last": "至少要留一个库位",
        "product_added": "商品 {sku} 已新增",
        "product_absent": "商品不存在",
        "product_not_found": "找不到商品 {sku}",
        "saved": "已保存",
        "inbound_ok": "入库成功：{name} {qty}，库存 {before} → {after}",
        "outbound_ok": "出库成功：{name} {qty}，库存 {before} → {after}",
        # ---- 办公室版 V3 ----
        "asn_created": "入库单 {no} 已建，{lines} 行 / {qty} 件已入账",
        "asn_empty": "至少要有一行数量大于 0",
        "asn_voided": "入库单 {no} 已作废，{qty} 件库存已冲回",
        "asn_void_has_ship": "这批货已经发出 {qty} 件，不能再作废整单",
        "asn_arrived_required": "请填到货日",
        "charge_saved": "仓储费已记录：{usd} USD",
        "charge_closed": "批次 {no} 已全部出清，{date} 停止计费",
        "order_created": "出库单 {no} 已建立，共 {lines} 行 / {qty} 件；其中 {short} 件暂无库存，已计入未发",
        "order_voided": "出库单 {no} 已作废",
        "order_void_has_ship": "这张单已经发过货，不能作废",
        "ship_created": "发运单 {no} 已建（草稿），核对后点确认发运",
        "ship_confirmed": "发运单 {no} 已确认：{qty} 件出库，{short} 件因库存不足挂未发",
        "ship_confirmed_short": "发运单 {no} 已确认：出库 {qty} 件，另有 {short} 件库存不足已挂未发，可另建一张补发",
        "ship_over_remain": "这行只能再发 {remain} 件（总数 {qty}，已发 {shipped}），请把数量改小",
        "ship_cancel_only_draft": "只有草稿发运单能取消；已确认的请用「补发」或冲销处理",
        "ship_no_stock": "这张发运单一件库存都取不到（全部不足），请先补货或改小数量再确认",
        "lot_insufficient": "{name} 在库位 {loc} 的批次 {lot} 只剩 {have} {unit}，发不了 {want}，请改批次或改小数量",
        "lot_split_broken": "{name} 在库位 {loc} 合计数量够，但批次明细缺口 {gap} {unit}，账已不一致，请先做一次盘点校正",
        "lot_required": "请填批次号",
        "lot_dup": "这个客户的批次号 {no} 已存在，请换一个号",
        "supplier_required": "请选择供应商，或就地新建一个",
        "supplier_dup": "供应商名称 {name} 已存在，请直接选用或改个名字",
        "supplier_saved": "供应商已保存",
        "supplier_missing": "找不到这个供应商",
        "lot_created": "已建批次 {no}",
        "lot_missing": "找不到这个批次",
        "opening_imported": "期初库存导入完成：{n} 行，共 {qty} 件",
        "opening_empty": "期初库存没有可导入的行",
        "opening_lot_hint": "期初库存的行需要填批次号（没有就填原 Invoice 号）",
        "order_line_missing": "订单行已不存在（可能被改动），请刷新后重新选择",
        "ship_empty": "这张发运单没有可发的数量",
        "container_missing": "没有这个柜号的在库货：{no}（只有按批次收货的货能按柜号查，历史未分批次的不归柜）",
        "ship_cancelled": "发运单 {no} 已取消",
        "ship_track_ok": "发运单 {no} 运输状态已改为「{state}」",
        "ship_track_locked": "只有已确认的发运单才能改运输状态",
        "ship_track_bad_action": "不认识这个状态变更",
        "ship_delay_required": "标延迟必须同时填延迟原因和新的预计到货日",
        "st_in_transit": "在途",
        "st_arrived": "已到达",
        "st_delayed": "延迟",
        "ship_confirmed_lock": "已确认的发运单不能改",
        "order_packed": "出库单 {no} 已标记为已备货，等车来提",
        "order_unpacked": "出库单 {no} 已取消备货标记",
        "order_pack_locked": "只有待发运或已备货的单可以改备货状态",
        "mode_required": "请选择运输方式",
        "ship_date_required": "请填发运日",
        "alias_saved": "已记住「{alias}」= {sku}",
        "alias_missing": "别名和 SKU 都要填",
        "import_empty": "没解析出数据行",
        "import_file_failed": "这个文件读不出来，另存为 .xlsx 或 .csv 再上传",
        "import_file_old_xls": "不支持老的 .xls 格式，请在 Excel 里另存为 .xlsx 再上传",
        "import_no_rows": "没有可导入的行",
        "import_done": "导入完成：{ok} 行已加入，{pending} 行待处理",
        "profile_saved": "列映射已存为该客户的模板",
        # ---- 边缘/旧流程兜底键（避免裸键） ----
        "asn_missing": "入库单不存在",
        "asn_line_missing": "入库明细不存在（{sku}）",
        "asn_closed": "该入库单已关闭，不能再操作",
        "asn_need_lines": "至少要有一行明细",
        "shipment_missing": "发运单不存在",
        "order_need_lines": "至少要有一行数量大于 0 的明细",
        "order_locked": "该订单已锁定，不能再操作",
        "barcode_dup": "条码已被其他商品使用",
        "batch_missing": "波次不存在",
        "batch_need_orders": "请先选择订单",
        "cust_name_required": "请填写客户名称",
        "operating_company_not_customer": "{name} 是仓库运营主体，不能作为客户建档",
        "customer_has_stock": "该客户名下还有库存，不能删除",
        "customer_missing": "客户不存在",
        "load_missing": "装车单不存在",
        "load_need_orders": "请先选择订单",
        "need_barcode": "请先填写条码",
        "need_product": "请先选择商品",
        "order_need_allocate": "请先分配库存",
        "order_need_pick": "请先完成拣货",
        "order_nothing_allocated": "没有可分配的库存",
        "return_need_sku": "请选择退货商品",
        "ias.needAny": "请至少填写一行数量大于 0 的明细",
        "field_required": "请填写必填项",
        "record_absent": "记录不存在",
        "exists": "记录已存在",
    },
    "en": {
        "type_error": "Invalid movement type",
        "qty_int": "Quantity must be an integer",
        "qty_positive": "Quantity must be greater than 0",
        "need_location": "Please select a location",
        "product_missing": "\"{sku}\" not found. Use a variant SKU such as SPU-1001-01, or type the style name and pick from the list",
        "insufficient": "Insufficient stock: {name} only has {have} {unit} at {loc}, cannot issue {want}",
        "stock_fail": "Stock operation failed. Please retry or contact the administrator.",
        "bad_request": "Invalid request body",
        "login_required": "Please sign in first",
        "server_error": "Server error: {err}",
        "not_found_endpoint": "Endpoint not found",
        "server_error_plain": "Something went wrong. Please retry or contact your administrator.",
        "login_failed": "Incorrect username or password",
        "user_disabled": "This account is disabled, contact your admin",
        "user_exists": "Username {username} already exists",
        "user_pw_weak": "Password must be at least 6 characters",
        "user_need_name": "Name is required",
        "user_need_username": "Username is required (letters/digits, 3+)",
        "user_bad_role": "Role must be admin or operator",
        "user_last_admin": "At least one active admin must remain",
        "user_self": "You cannot disable or downgrade your own account",
        "user_created": "Account {username} created",
        "user_updated": "Account {username} updated",
        "user_pw_reset": "Password of {username} reset",
        "user_pw_changed": "Password changed, please sign in again",
        "user_pw_wrong": "Old password is incorrect",
        "user_missing": "Account not found",
        "admin_add": "Only an admin can add products",
        "finance_readonly": "Finance accounts can only view and export - no edits or stock movements",
        "order_missing": "Order not found",
        "vas_need_service": "Pick a service (re-tag / re-pack / relabel / remove hangtag / change hanger / remove hanger / other)",
        "vas_other_label": "Enter the service name when Other is selected",
        "vas_qty_bad": "Quantity must be an integer >= 0",
        "vas_missing": "Work order not found",
        "vas_not_open": "This work order is {status} and cannot be changed",
        "vas_created": "Work order {no} created",
        "vas_claim": "Claimed {no} - ready to work",
        "vas_done": "Work order {no} completed",
        "vas_cancel": "Work order {no} cancelled",
        "vas_defect_need_sku": "Bind a SKU to the work order before recording defect quantity",
        "order_prio_bad": "Invalid priority. Choose normal, urgent or critical.",
        "order_prio_set": "Order {no} marked {p}",
        "admin_only": "Only an admin can do this",
        "adjust_admin": "Only an admin can adjust stock",
        "adjust_ok": "Stock adjusted: {name} {before} → {after} ({diff})",
        "adjust_same": "No change in stock ({qty}); no record created",
        "adjust_qty_bad": "Actual stock must be an integer >= 0",
        "loc_frozen": "This location is frozen by an open stocktake",
        "qc_need_lines": "Enter at least one QC line",
        "take_missing": "Stocktake not found",
        "take_sku_missing": "This SKU is not in the stocktake scope",
        "defect_missing": "Defect record already handled",
        "defect_saved": "Defect logged: good stock deducted, goods moved to the defect hold",
        "defect_no_stock": "Not enough good stock at {location} for {sku} (have {have}, need {need})",
        "adjust_no_product": "Product \"{sku}\" not found. Use a style code / SKU, or search the style name on the inbound/outbound page",
        "admin_edit": "Only an admin can edit products",
        "admin_del": "Only an admin can delete products",
        "delete_has_stock": "Product {sku} still has {qty} in stock — clear the stock before deleting",
        "product_deleted": "Product {sku} has been deleted",
        "product_archived": "Product {sku} has been disabled (movement history kept)",
        "product_created": "Created {sku} · {name}",
        "variants_created": "Created {n} variants",
        "carton_saved": "Carton barcode bound to {n} variants",
        "carton_inbound": "Booked in {n} variant(s) from the carton, {total} pcs",
        "variants_skipped": "Created {n} variants, skipped {k} duplicates",
        "variant_dup": "This style already has {color} / {size} ({sku}); scan to receive stock",
        "matrix_too_big": "At most 300 variants per batch",
        "spu_missing": "Style not found",
        "spu_deleted": "Style {code} deleted",
        "spu_archived": "Style {code} has movement history — disabled instead of deleted",
        "spu_has_stock": "Style {code} still has {qty} in stock — clear it before deleting",
        "sku_name_required": "SKU and product name are required",
        "safety_number": "Safety stock must be a number",
        "sku_exists": "SKU {sku} already exists",
        "barcode_exists": "Barcode {code} is already bound to another product",
        "barcode_digits": "This looks like a retail barcode ({code}). Bind it to a SKU in Products first",
        "location_dup": "Lot {codes} already exists",
        "location_mix_conflict": "Lot {code} already holds {n} stock line(s) of the same SKU; renaming would merge them. Move the goods or pick another code.",
        "location_not_found": "Lot {code} not found",
        "location_in_use": "Lot {code} still holds {qty} pcs — move the stock before deleting",
        "location_last": "Keep at least one location",
        "product_added": "Product {sku} has been added",
        "product_absent": "Product not found",
        "product_not_found": "Product {sku} not found",
        "saved": "Saved",
        "inbound_ok": "Inbound OK: {name} {qty}, stock {before} → {after}",
        "outbound_ok": "Outbound OK: {name} {qty}, stock {before} → {after}",
        # ---- 办公室版 V3 ----
        "asn_created": "Inbound {no} booked: {lines} lines / {qty} pcs",
        "asn_empty": "At least one line needs a quantity above 0",
        "asn_voided": "Inbound {no} voided, {qty} pcs returned to stock",
        "asn_void_has_ship": "{qty} pcs already shipped from this batch — cannot void it",
        "asn_arrived_required": "Arrival date is required",
        "charge_saved": "Storage charge saved: {usd} USD",
        "charge_closed": "Batch {no} fully shipped — billing stopped on {date}",
        "order_created": "Order {no} created: {lines} lines / {qty} pcs ({short} pcs short, recorded as unshipped)",
        "order_voided": "Order {no} voided",
        "order_void_has_ship": "This order has shipped goods — cannot void",
        "ship_created": "Shipment {no} drafted — review and confirm to ship",
        "ship_confirmed": "Shipment {no} confirmed: {qty} pcs out, {short} pcs short left open",
        "ship_empty": "Nothing to ship in this shipment",
        "container_missing": "No stock under container {no}. Only lots received with a container number can be traced by container.",
        "ship_cancelled": "Shipment {no} cancelled",
        "ship_track_ok": "Shipment {no} transit status set to {state}",
        "ship_track_locked": "Only confirmed shipments can change transit status",
        "ship_track_bad_action": "Unknown status change",
        "ship_delay_required": "A delay needs both a reason and the new ETA",
        "st_in_transit": "In transit",
        "st_arrived": "Arrived",
        "st_delayed": "Delayed",
        "ship_confirmed_lock": "A confirmed shipment cannot be edited",
        "order_packed": "Outbound order {no} marked as packed, waiting for pickup",
        "order_unpacked": "Packing mark cleared on outbound order {no}",
        "order_pack_locked": "Only orders awaiting shipment or marked packed can change packing status",
        "ship_confirmed_short": "Shipment {no} confirmed: {qty} pcs shipped; {short} pcs short and kept open — create another shipment for the rest",
        "ship_over_remain": "Only {remain} pcs remain shippable on this line (ordered {qty}, shipped {shipped}). Please reduce the quantity.",
        "ship_cancel_only_draft": "Only draft shipments can be cancelled; for a confirmed one, ship the remainder or reverse it",
        "ship_no_stock": "No stock could be taken for this shipment at all; top up the stock or reduce the quantity, then confirm again",
        "lot_insufficient": "Lot {lot} of {name} at {loc} has only {have} {unit}; cannot ship {want}. Pick another lot or reduce the quantity.",
        "lot_split_broken": "{name} at {loc} has enough total quantity, but the lot detail is short by {gap} {unit}. Stock records are out of sync — run a stocktake first.",
        "lot_required": "Lot number is required",
        "lot_dup": "Lot number {no} already exists for this customer; use a different one",
        "supplier_required": "Choose a supplier, or create one on the spot",
        "supplier_dup": "Supplier {name} already exists; pick it or use another name",
        "supplier_saved": "Supplier saved",
        "supplier_missing": "Supplier not found",
        "lot_created": "Lot {no} created",
        "lot_missing": "Lot not found",
        "opening_imported": "Opening stock imported: {n} rows, {qty} pcs in total",
        "opening_empty": "No opening-stock rows to import",
        "opening_lot_hint": "Each opening-stock row needs a lot number (use the original invoice number if there is none)",
        "order_line_missing": "The order line no longer exists (it may have changed); refresh and pick again",
        "mode_required": "Transport mode is required",
        "ship_date_required": "Ship date is required",
        "alias_saved": "Remembered \"{alias}\" = {sku}",
        "alias_missing": "Both alias and SKU are required",
        "import_empty": "No data rows parsed",
        "import_file_failed": "This file cannot be read. Save it as .xlsx or .csv and upload again.",
        "import_file_old_xls": "Legacy .xls is not supported. Save the file as .xlsx and upload again.",
        "import_no_rows": "Nothing to import",
        "import_done": "Imported {ok} lines; {pending} pending review",
        "profile_saved": "Column mapping saved for this customer",
        # ---- edge / legacy fallback keys ----
        "asn_missing": "Inbound order not found",
        "asn_line_missing": "Inbound line not found ({sku})",
        "asn_closed": "This inbound order is closed and cannot be changed",
        "asn_need_lines": "At least one line is required",
        "shipment_missing": "Shipment not found",
        "order_need_lines": "At least one line with a quantity above 0 is required",
        "order_locked": "This order is locked and cannot be changed",
        "barcode_dup": "Barcode is already used by another product",
        "batch_missing": "Batch not found",
        "batch_need_orders": "Select orders first",
        "cust_name_required": "Customer name is required",
        "operating_company_not_customer": "{name} is the warehouse operator and cannot be added as a customer",
        "customer_has_stock": "This customer still has stock and cannot be deleted",
        "customer_missing": "Customer not found",
        "load_missing": "Load not found",
        "load_need_orders": "Select orders first",
        "need_barcode": "Enter a barcode first",
        "need_product": "Select a product first",
        "order_need_allocate": "Allocate stock first",
        "order_need_pick": "Complete picking first",
        "order_nothing_allocated": "No stock available to allocate",
        "return_need_sku": "Select a return item",
        "ias.needAny": "Please add at least one line with a quantity greater than 0",
        "field_required": "Please fill in all required fields",
        "record_absent": "Record not found",
        "exists": "Record already exists",
    },
}


UNIT_EN = {"件": "pcs", "条": "pcs", "个": "pcs", "箱": "box", "包": "pack", "套": "set", "台": "unit"}


def tr(lang, key, **params):
    table = MSG.get(lang) or MSG["zh"]
    if lang == "en" and "unit" in params:
        params["unit"] = UNIT_EN.get(params["unit"], params["unit"])
    if key not in table:
        table = MSG["zh"]
    try:
        return table[key].format(**params)
    except Exception:
        return table.get(key, key)




def next_variant_sku(conn, spu_code):
    base = (spu_code or "SKU") + "-"
    nums = []
    for r in conn.execute("SELECT sku FROM products WHERE sku LIKE ?", (base + "%",)):
        tail = r["sku"][len(base):]
        if tail.isdigit():
            nums.append(int(tail))
    nxt = (max(nums) + 1) if nums else 1
    sku = "%s%02d" % (base, nxt)
    while conn.execute("SELECT 1 FROM products WHERE sku=?", (sku,)).fetchone():
        nxt += 1
        sku = "%s%02d" % (base, nxt)
    return sku


def add_variant(conn, user, spu, color, size, barcode, safety, qty, location, needs_review=0):
    """在款式下建一个规格（颜色/尺码），可选同时入库"""
    code = spu["code"]
    dup = conn.execute("""SELECT sku FROM products WHERE spu_id=? AND status='active'
                          AND COALESCE(color,'')=? AND COALESCE(size,'')=?""",
                       (spu["id"], color or "", size or "")).fetchone()
    if dup:
        raise BizError("variant_dup", color=color or "-", size=size or "-", sku=dup["sku"])
    sku = next_variant_sku(conn, code)
    conn.execute("""INSERT INTO products(sku,barcode,name,category,unit,safety_stock,status,created_at,spu_id,color,size,needs_review)
                    VALUES(?,?,?,?,?,?,'active',?,?,?,?,?)""",
                 (sku, barcode or None, spu["name"], spu["category"], spu["unit"] or "件",
                  int(safety or 0), now(), spu["id"], color or None, size or None, int(needs_review or 0)))
    pid = conn.execute("SELECT last_insert_rowid() AS i").fetchone()["i"]
    res = None
    if qty and int(qty) > 0:
        loc = location or conn.execute("SELECT code FROM locations ORDER BY code LIMIT 1").fetchone()["code"]
        res = move_stock(user, "inbound", sku, loc, int(qty), "", "新规格建档")
    return {"id": pid, "sku": sku, "barcode": barcode or "", "color": color or "",
            "size": size or "", "qty": int(qty or 0), "location": location or "",
            "after": (res or {}).get("after")}


def auto_location(sku, mtype):
    """工人版免选库位：出库取库存最多的库位；入库沿用已有库位，没有就落第一个库位"""
    conn = db()
    try:
        if mtype == "outbound":
            r = conn.execute("""SELECT s.location FROM stock s JOIN products p ON p.id=s.product_id
                                WHERE (UPPER(p.sku)=UPPER(?) OR p.barcode=?) AND s.qty>0
                                ORDER BY s.qty DESC LIMIT 1""", (sku, sku)).fetchone()
        else:
            r = conn.execute("""SELECT s.location FROM stock s JOIN products p ON p.id=s.product_id
                                WHERE (UPPER(p.sku)=UPPER(?) OR p.barcode=?)
                                ORDER BY s.qty DESC LIMIT 1""", (sku, sku)).fetchone()
        if r:
            return r["location"]
        r = conn.execute("SELECT code FROM locations ORDER BY code LIMIT 1").fetchone()
        return r["code"] if r else ""
    finally:
        conn.close()


def move_stock(user, mtype, sku, location, qty, batch="", remark="",
               reference_no=None, channel="warehouse", courier="", tracking_no="", _conn=None,
               lot_id=None):
    """入库/出库统一入口：写入流水 + 更新库存（含批次切片）。

    传入 _conn 时复用调用方的事务（装车、订单发运这类批量动作必须整体成功或整体回滚），
    由调用方负责 commit / rollback。

    lot_id：来货批次。入库时指定批次，这堆货就记在该批次名下；出库时指定批次只扣该批次，
    不指定（None）就按到货日先后从最早批次扣——系统仍不做自动配批，这只是没点批次时的兜底。
    stock.qty 是款×库位的合计，stock_lots 是它的批次拆分，两者在这里一并改，恒等。
    """
    if mtype not in ("inbound", "outbound"):
        raise BizError("type_error")
    try:
        qty = int(qty)
    except (TypeError, ValueError):
        raise BizError("qty_int")
    if qty <= 0:
        raise BizError("qty_positive")
    if not location:
        raise BizError("need_location")

    conn = _conn or db()
    own_tx = _conn is None

    def _abort():
        if own_tx:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass

    try:
        if own_tx:
            conn.execute("BEGIN IMMEDIATE")
        frozen = conn.execute("""SELECT 1 FROM stocktakes WHERE status IN ('counting','review')
                                  AND (type='full' OR scope_location=?) LIMIT 1""", (location,)).fetchone()
        if frozen:
            _abort()
            raise BizError("loc_frozen")
        p = conn.execute("""SELECT * FROM products
                          WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'""",
                         (sku, sku)).fetchone()
        if not p:
            _abort()
            raise BizError("product_missing", sku=sku)

        # 先把库存行“钉”出来：SQLite 用 BEGIN IMMEDIATE 的写锁，
        # Postgres 是行级 MVCC，必须 FOR UPDATE 才能挡住并发重复扣减。
        conn.execute("""INSERT INTO stock(product_id,location,qty,updated_at) VALUES(?,?,0,?)
                        ON CONFLICT (product_id, location) DO NOTHING""",
                     (p["id"], location, now()))
        row = conn.execute("SELECT qty FROM stock WHERE product_id=? AND location=?" + LOCK_SQL,
                           (p["id"], location)).fetchone()
        current = row["qty"] if row else 0

        if mtype == "outbound" and current < qty:
            _abort()
            raise BizError("insufficient", name=p["name"], loc=location, have=current,
                                 unit=p["unit"], want=qty)

        new_qty = current + qty if mtype == "inbound" else current - qty
        if row:
            conn.execute("UPDATE stock SET qty=?, updated_at=? WHERE product_id=? AND location=?",
                         (new_qty, now(), p["id"], location))
        else:
            conn.execute("INSERT INTO stock(product_id,location,qty,updated_at) VALUES(?,?,?,?)",
                         (p["id"], location, new_qty, now()))

        # ---------------- 批次切片：与合计同步增删 ----------------
        # 先对齐一次：stock.qty 是权威值，切片少了/多了的差额归到 0 号「历史/未分批次」。
        # （老数据、外部脚本直接写 stock 时会出现这种差额，不能让一笔正常出入库因此失败）
        _cv = conn.execute("""SELECT IFNULL(SUM(qty),0) q FROM stock_lots
                              WHERE product_id=? AND location=?""",
                           (p["id"], location)).fetchone()
        covered = int(_cv["q"]) if _cv else 0
        gap = int(current) - int(covered)
        if gap:
            conn.execute("""INSERT INTO stock_lots(product_id,location,lot_id,qty,updated_at)
                            VALUES(?,?,0,?,?)
                            ON CONFLICT (product_id, location, lot_id) DO NOTHING""",
                         (p["id"], location, 0, now()))
            conn.execute("""UPDATE stock_lots SET qty=qty+?, updated_at=?
                            WHERE product_id=? AND location=? AND lot_id=0""",
                         (gap, now(), p["id"], location))
        # lot_id=None 的入库记到 0 号批次（历史/未分批次库存），出库按最早批次先扣。
        cur_lot = int(lot_id) if lot_id not in (None, "", 0, "0") else 0
        if mtype == "inbound":
            conn.execute("""INSERT INTO stock_lots(product_id,location,lot_id,qty,updated_at)
                            VALUES(?,?,?,?,?)
                            ON CONFLICT (product_id, location, lot_id) DO NOTHING""",
                         (p["id"], location, cur_lot, 0, now()))
            conn.execute("""UPDATE stock_lots SET qty=qty+?, updated_at=?
                            WHERE product_id=? AND location=? AND lot_id=?""",
                         (qty, now(), p["id"], location, cur_lot))
            used_lot = cur_lot
        else:
            # 出库：指定批次只动这一批；未指定就按最早批次依次扣
            if lot_id not in (None, "", 0, "0"):
                sl = conn.execute("""SELECT qty FROM stock_lots
                                     WHERE product_id=? AND location=? AND lot_id=?""",
                                  (p["id"], location, cur_lot)).fetchone()
                have = int(sl["qty"]) if sl else 0
                if have < qty:
                    _abort()
                    lot_no = (conn.execute("SELECT no FROM lots WHERE id=?",
                                           (cur_lot,)).fetchone() or {"no": ""})["no"]
                    raise BizError("lot_insufficient", name=p["name"], lot=lot_no or str(cur_lot),
                                   loc=location, have=have, want=qty, unit=p["unit"])
                conn.execute("""UPDATE stock_lots SET qty=qty-?, updated_at=?
                                WHERE product_id=? AND location=? AND lot_id=?""",
                             (qty, now(), p["id"], location, cur_lot))
                used_lot = cur_lot
            else:
                left = qty
                used_lot = 0
                rows = conn.execute("""SELECT sl.id, sl.lot_id, sl.qty FROM stock_lots sl
                                       LEFT JOIN lots l ON l.id=sl.lot_id
                                       WHERE sl.product_id=? AND sl.location=? AND sl.qty>0
                                       ORDER BY IFNULL(l.arrived_date,'9999') , sl.lot_id""",
                                    (p["id"], location)).fetchall()
                for r2 in rows:
                    if left <= 0:
                        break
                    take = min(left, int(r2["qty"]))
                    conn.execute("UPDATE stock_lots SET qty=qty-?, updated_at=? WHERE id=?",
                                 (take, now(), r2["id"]))
                    left -= take
                    if used_lot == 0:
                        used_lot = int(r2["lot_id"])
                if left > 0:
                    # 合计够但切片不够：说明切片与合计已经不一致，宁可报错也不写坏账
                    _abort()
                    raise BizError("lot_split_broken", name=p["name"], loc=location,
                                   gap=left, unit=p["unit"])

        # 快递信息只允许管理员填写；非管理员传了也丢掉
        if user["role"] != "admin":
            courier, tracking_no = "", ""
        sup_id = None
        if used_lot:
            lr = conn.execute("SELECT supplier_id FROM lots WHERE id=?", (used_lot,)).fetchone()
            sup_id = lr["supplier_id"] if lr else None
        conn.execute("""INSERT INTO movements(type,product_id,location,qty,batch,operator_id,
                        reference_no,remark,channel,created_at,courier,tracking_no,lot_id,supplier_id)
                        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                     (mtype, p["id"], location, qty, batch, user["user_id"], reference_no, remark,
                      channel, now(), courier or None, tracking_no or None, used_lot, sup_id))
        if own_tx:
            conn.execute("COMMIT")
        return {"sku": p["sku"], "name": p["name"], "location": location,
                "before": current, "after": new_qty, "qty": qty, "type": mtype,
                "lot_id": used_lot}
    except BizError:
        raise
    except Exception as e:
        _abort()
        traceback.print_exc()
        raise BizError("stock_fail", err=e)
    finally:
        if own_tx:
            conn.close()


def apply_stock_delta(conn, product_id, location, delta, remark=""):
    """把「直接改库存」的动作同步到批次切片上（盘点调账、库位核对这类走这里）。

    规则：盈余记到该款×库位现有量最大的批次（没有就记 0 号「历史/未分批次」）；
    亏损先扣最早批次，扣不干净的余数留在 0 号批次上（可为负，用来提示「这批货没批次归属」）。
    目的只有一个：SUM(stock_lots.qty) 永远等于 stock.qty。
    """
    delta = int(delta or 0)
    if not delta:
        return 0
    if delta > 0:
        r = conn.execute("""SELECT lot_id FROM stock_lots WHERE product_id=? AND location=?
                            ORDER BY qty DESC, lot_id LIMIT 1""", (product_id, location)).fetchone()
        lot_id = int(r["lot_id"]) if r else 0
        conn.execute("""INSERT INTO stock_lots(product_id,location,lot_id,qty,updated_at)
                        VALUES(?,?,?,?,?) ON CONFLICT (product_id, location, lot_id) DO NOTHING""",
                     (product_id, location, lot_id, 0, now()))
        conn.execute("""UPDATE stock_lots SET qty=qty+?, updated_at=?
                        WHERE product_id=? AND location=? AND lot_id=?""",
                     (delta, now(), product_id, location, lot_id))
        return delta
    left = -delta
    for r in conn.execute("""SELECT sl.id, sl.qty FROM stock_lots sl
                             LEFT JOIN lots l ON l.id=sl.lot_id
                             WHERE sl.product_id=? AND sl.location=? AND sl.qty>0
                             ORDER BY IFNULL(l.arrived_date,'9999'), sl.lot_id""",
                          (product_id, location)).fetchall():
        if left <= 0:
            break
        take = min(left, int(r["qty"]))
        conn.execute("UPDATE stock_lots SET qty=qty-?, updated_at=? WHERE id=?", (take, now(), r["id"]))
        left -= take
    if left > 0:
        conn.execute("""INSERT INTO stock_lots(product_id,location,lot_id,qty,updated_at)
                        VALUES(?,?,0,?,?) ON CONFLICT (product_id, location, lot_id) DO NOTHING""",
                     (product_id, location, -left, now()))
        conn.execute("""UPDATE stock_lots SET qty=qty-?, updated_at=?
                        WHERE product_id=? AND location=? AND lot_id=0""",
                     (left, now(), product_id, location))
    return delta


def take_snapshot(conn, day=None):
    """把「当天各货主在库件数 / 体积 / 净重」存一行，供月度结算算日均。

    幂等：同一天重复调用会覆盖当天快照。
    """
    day = day or now()[:10]
    conn.execute("DELETE FROM stock_snapshots WHERE day=?", (day,))
    rows = conn.execute("""
        SELECT COALESCE(c.id,0) cid, COALESCE(c.name,'未分配货主 Unassigned') cname,
               COUNT(DISTINCT p.id) skus, COALESCE(SUM(st.qty),0) qty,
               COALESCE(SUM(st.qty * COALESCE(sp.cbm,0)),0) cbm,
               COALESCE(SUM(st.qty * COALESCE(sp.net_weight,0)),0) nw
        FROM stock st
        JOIN products p ON p.id=st.product_id
        LEFT JOIN spus sp ON sp.id=p.spu_id
        LEFT JOIN customers c ON c.id=sp.customer_id
        WHERE st.qty>0
        GROUP BY COALESCE(c.id,0), COALESCE(c.name,'未分配货主 Unassigned')""").fetchall()
    t = now()
    for r in rows:
        conn.execute("""INSERT INTO stock_snapshots(day,customer_id,customer,skus,qty,cbm,nw,created_at)
                        VALUES(?,?,?,?,?,?,?,?)""",
                     (day, r["cid"], r["cname"], r["skus"], r["qty"], r["cbm"], r["nw"], t))
    conn.commit()
    return len(rows)


def settlement_data(conn, month):
    """某月的结算底稿：只出数量/体积/作业量，不含任何金额。"""
    month = (month or now()[:7])[:7]
    days = calendar.monthrange(int(month[:4]), int(month[5:7]))[1]
    first, last = month + "-01", month + "-%02d" % days
    # 当月就顺手把今天的快照记上，历史月份依赖已有快照
    if month == now()[:7]:
        take_snapshot(conn)

    def by_cust(sql, args):
        out = {}
        for r in conn.execute(sql, args):
            out[r["cust"]] = dict(r)
        return out

    inbound = by_cust("""SELECT COALESCE(c.name,'未分配货主 Unassigned') cust,
                                COALESCE(SUM(m.qty),0) qty,
                                COUNT(DISTINCT COALESCE(m.reference_no, 'M'||m.id)) docs
                         FROM movements m JOIN products p ON p.id=m.product_id
                         LEFT JOIN spus sp ON sp.id=p.spu_id
                         LEFT JOIN customers c ON c.id=sp.customer_id
                         WHERE m.type='inbound' AND substr(m.created_at,1,10) BETWEEN ? AND ?
                         GROUP BY COALESCE(c.name,'未分配货主 Unassigned')""", (first, last))
    outbound = by_cust("""SELECT COALESCE(c.name,'未分配货主 Unassigned') cust,
                                 COALESCE(SUM(m.qty),0) qty,
                                 COUNT(DISTINCT COALESCE(m.reference_no, 'M'||m.id)) docs
                          FROM movements m JOIN products p ON p.id=m.product_id
                          LEFT JOIN spus sp ON sp.id=p.spu_id
                          LEFT JOIN customers c ON c.id=sp.customer_id
                          WHERE m.type='outbound' AND substr(m.created_at,1,10) BETWEEN ? AND ?
                          GROUP BY COALESCE(c.name,'未分配货主 Unassigned')""", (first, last))
    adjust = by_cust("""SELECT COALESCE(c.name,'未分配货主 Unassigned') cust, COUNT(*) docs
                        FROM movements m JOIN products p ON p.id=m.product_id
                        LEFT JOIN spus sp ON sp.id=p.spu_id
                        LEFT JOIN customers c ON c.id=sp.customer_id
                        WHERE m.type='adjust' AND substr(m.created_at,1,10) BETWEEN ? AND ?
                        GROUP BY COALESCE(c.name,'未分配货主 Unassigned')""", (first, last))

    snaps = conn.execute("""SELECT customer, SUM(qty) sq, COUNT(*) n, MAX(qty) mx, MIN(qty) mn
                            FROM stock_snapshots WHERE day BETWEEN ? AND ?
                            GROUP BY customer""", (first, last)).fetchall()
    snap_map = {}
    for r in snaps:
        snap_map[r["customer"]] = {"avg_qty": int(round((r["sq"] or 0) / max(1, r["n"]))),
                                   "days": r["n"], "max": r["mx"], "min": r["mn"]}
    latest = conn.execute("""SELECT customer, skus, qty, cbm, nw FROM stock_snapshots
                             WHERE day = (SELECT MAX(day) FROM stock_snapshots WHERE day BETWEEN ? AND ?)""",
                          (first, last)).fetchall()
    now_rows = conn.execute("""
        SELECT COALESCE(c.name,'未分配货主 Unassigned') customer, COUNT(DISTINCT p.id) skus,
               COALESCE(SUM(st.qty),0) qty, COALESCE(SUM(st.qty*COALESCE(sp.cbm,0)),0) cbm,
               COALESCE(SUM(st.qty*COALESCE(sp.net_weight,0)),0) nw
        FROM stock st JOIN products p ON p.id=st.product_id
        LEFT JOIN spus sp ON sp.id=p.spu_id
        LEFT JOIN customers c ON c.id=sp.customer_id
        WHERE st.qty>0 GROUP BY COALESCE(c.name,'未分配货主 Unassigned')""").fetchall()

    names = set()
    for d in (inbound, outbound, adjust, snap_map):
        names |= set(d.keys())
    names |= {r["customer"] for r in latest}
    names |= {r["customer"] for r in now_rows}
    cur_map = {r["customer"]: dict(r) for r in now_rows}
    lat_map = {r["customer"]: dict(r) for r in latest}

    rows = []
    for nme in sorted(names):
        cur = cur_map.get(nme) or lat_map.get(nme) or {}
        sn = snap_map.get(nme) or {}
        rows.append({
            "customer": nme,
            "closing_qty": cur.get("qty", 0),
            "closing_cbm": round(float(cur.get("cbm") or 0), 3),
            "closing_nw": round(float(cur.get("nw") or 0), 2),
            "skus": cur.get("skus", 0),
            "avg_qty": sn.get("avg_qty", 0),
            "snap_days": sn.get("days", 0),
            "in_qty": (inbound.get(nme) or {}).get("qty", 0),
            "in_docs": (inbound.get(nme) or {}).get("docs", 0),
            "out_qty": (outbound.get(nme) or {}).get("qty", 0),
            "out_docs": (outbound.get(nme) or {}).get("docs", 0),
            "adj_docs": (adjust.get(nme) or {}).get("docs", 0),
        })
    totals = {
        "customers": len(rows),
        "closing_qty": sum(r["closing_qty"] or 0 for r in rows),
        "closing_cbm": round(sum(r["closing_cbm"] or 0 for r in rows), 3),
        "closing_nw": round(sum(r["closing_nw"] or 0 for r in rows), 2),
        "avg_qty": sum(r["avg_qty"] or 0 for r in rows),
        "in_qty": sum(r["in_qty"] or 0 for r in rows),
        "out_qty": sum(r["out_qty"] or 0 for r in rows),
        "in_docs": sum(r["in_docs"] or 0 for r in rows),
        "out_docs": sum(r["out_docs"] or 0 for r in rows),
    }
    return {"month": month, "days": days, "rows": rows, "totals": totals,
            "snapshot_days": max([r["snap_days"] for r in rows], default=0)}


def billing_data(conn, month=""):
    """仓储费对账：一次收柜 = 一个计费批次，金额是一次性总价（USD）。

    口径（客户确认过的）：
      - 起点 = 到货日，不设免租
      - 金额 = 入库时手填的那个数，整批就这一次，与件数、货值、压多久都无关
      - 终点 = 这一批全部出清那天（留一件都不算结束）
      - 出账时点 = 批次清零（服务结束）的当月，列进当月应收
      - 未清零的批次列在后面做预告，不计入当月应收，避免重复收
    """
    month = month or now()[:7]
    rows = conn.execute("""SELECT a.id, a.no, IFNULL(c.name,'') customer, IFNULL(a.arrived_date,a.created_at) arrived,
                                  a.charge_usd, a.charge_note, a.charge_closed_at,
                                  (SELECT IFNULL(SUM(i.received_qty - IFNULL(i.shipped_qty,0)),0) FROM asn_items i
                                     WHERE i.asn_id=a.id AND IFNULL(i.line_status,'ok')='ok') remaining,
                                  (SELECT IFNULL(SUM(i.received_qty),0) FROM asn_items i
                                     WHERE i.asn_id=a.id AND IFNULL(i.line_status,'ok')='ok') received,
                                  (SELECT IFNULL(SUM(i.received_qty),0) FROM asn_items i
                                     WHERE i.asn_id=a.id AND IFNULL(i.line_status,'ok')='pending') pending
                           FROM asns a LEFT JOIN customers c ON c.id=a.customer_id
                           WHERE IFNULL(a.voided_at,'')=''
                           ORDER BY IFNULL(a.arrived_date,a.created_at) DESC, a.id DESC""").fetchall()
    due, open_rows, idle = [], [], 0
    for r in rows:
        d = dict(r)
        d["charge_usd"] = round(float(d.get("charge_usd") or 0), 2)
        d["days"] = _days_since(d.get("arrived")) or 0
        d["remaining_pcs"] = int(d.get("remaining") or 0)
        d["received_pcs"] = int(d.get("received") or 0)
        d["pending_pcs"] = int(d.get("pending") or 0)
        end = d.get("charge_closed_at") or ""
        if end:
            d["state"] = "closed"
            if end[:7] == month:
                d["billable"] = True
                due.append(d)
            else:
                # 早于本月就结清的批次不再重复出现在本月，避免重复收
                idle += 1
        else:
            d["state"] = "earning"
            d["billable"] = False
            # 空批次（没实物、没填金额）不进对账表，免得一堆 0 行
            if d["received_pcs"] <= 0 and d["charge_usd"] <= 0:
                idle += 1
                continue
            if (d.get("arrived") or "")[:7] <= month:
                open_rows.append(d)
    total_due = round(sum(x["charge_usd"] for x in due), 2)
    total_open = round(sum(x["charge_usd"] for x in open_rows), 2)
    return {"month": month, "currency": "USD", "rows": due + open_rows,
            "due": due, "open": open_rows,
            "totals": {"due_usd": total_due, "open_usd": total_open,
                       "due_batches": len(due), "open_batches": len(open_rows),
                       "open_pcs": sum(x["remaining_pcs"] for x in open_rows),
                       "hidden": idle}}



def arrival_diff(conn, booked, asn_id, expect_cartons=0):
    """预报 vs 实收：按「款 + 颜色」比件数，另按箱数比一次。差异行带 kind，前端标红。"""
    recv, disp = {}, {}
    for r in conn.execute("""SELECT p.sku, COALESCE(NULLIF(i.want_color,''), p.color) color,
                                    COALESCE(i.received_qty, i.expected_qty, 0) qty
                             FROM asn_items i LEFT JOIN products p ON p.id=i.product_id
                             WHERE i.asn_id=?""", (asn_id,)).fetchall():
        k = ((_v(r, "sku") or "").strip().upper(), (_v(r, "color") or "").strip().upper())
        recv[k] = recv.get(k, 0) + int(_v(r, "qty") or 0)
        disp.setdefault(k, ((_v(r, "sku") or "").strip(), (_v(r, "color") or "").strip()))
    rows = []
    for k in sorted(set(list(booked.keys()) + list(recv.keys()))):
        b, r = booked.get(k, 0), recv.get(k, 0)
        if b == r:
            kind = "ok"
        elif b == 0:
            kind = "extra"      # 预报里没有、实收到了
        elif r == 0:
            kind = "missing"    # 预报有、一点没到
        elif r < b:
            kind = "short"      # 短装
        else:
            kind = "over"       # 多装
        show = disp.get(k) or (k[0], k[1])
        rows.append({"sku": show[0], "color": show[1], "booked": b, "received": r,
                     "diff": r - b, "kind": kind})
    asn = conn.execute("SELECT IFNULL(rc_cartons,0) cartons FROM asns WHERE id=?", (asn_id,)).fetchone()
    actual_cartons = int((_first(asn) or 0) if asn else 0)
    total_booked = sum(booked.values())
    total_recv = sum(recv.values())
    bad = [x for x in rows if x["kind"] != "ok"]
    return {
        "asn_id": asn_id,
        "rows": rows,
        "line_count": len(rows),
        "diff_lines": len(bad),
        "booked_pcs": total_booked,
        "received_pcs": total_recv,
        "booked_cartons": int(expect_cartons or 0),
        "received_cartons": actual_cartons,
        "cartons_diff": actual_cartons - int(expect_cartons or 0),
    }


def doc_no(conn, table, col, prefix, width=4):
    """下一个单号：ASN-0001 / SO-0001 / SHP-0001"""
    mx = 0
    for r in conn.execute("SELECT %s FROM %s WHERE %s LIKE ?" % (col, table, col), (prefix + "%",)):
        tail = (_first(r) or "")[len(prefix):]
        if tail.isdigit():
            mx = max(mx, int(tail))
    return "%s%0*d" % (prefix, width, mx + 1)


def _guess_col(headers):
    """按表头猜列：客户写 item / Description / 品名 都认。尺码单位可预设，颜色永远手填。"""
    def find(keys):
        for i, h in enumerate(headers):
            hl = (h or "").strip().lower()
            for k in keys:
                if k in hl:
                    return i
        return -1
    return {
        "sku": find(["sku", "货号", "款号", "item code", "style", "编号", "产品编号"]),
        "name": find(["item", "description", "品名", "商品名称", "名称", "product"]),
        "color": find(["color", "colour", "颜色", "色"]),
        "size": find(["size", "尺码", "规格", "码"]),
        "qty": find(["qty", "quantity", "数量", "件数", "pcs", "箱数"]),
    }


def _split_rows(text):
    """从 Excel 里复制出来的东西一般是 Tab 分隔；也兼容逗号 / 分号 / 多个空格。"""
    lines = [ln for ln in text.replace("\r\n", "\n").replace("\r", "\n").split("\n") if ln.strip()]
    if not lines:
        return [], ""
    sample = lines[0]
    if "\t" in sample:
        delim = "\t"
    elif sample.count(",") >= sample.count(";") and sample.count(",") > 0:
        delim = ","
    elif ";" in sample:
        delim = ";"
    else:
        delim = None
    out = []
    for ln in lines:
        if delim:
            cells = ln.split(delim)
        else:
            cells = re.split(r"\s{2,}|\s*\|\s*", ln)
        out.append([c.strip().strip('"') for c in cells])
    return out, (delim or "space")


def _norm_size(v):
    v = (v or "").strip()
    if not v:
        return ""
    m = {"中": "M", "中码": "M", "大": "L", "大码": "L", "小": "S", "小码": "S",
         "加大": "XL", "特大": "XXL", "均码": "FREE", "均": "FREE"}
    return m.get(v.lower(), v.upper() if len(v) <= 4 else v)


def _sniff_cols(conn, body, use):
    """看内容而不是只看表头，纠正猜错的列。

    客户最常见的写法：表头写 Item，里面装的其实是款号（SPU-1001-01），
    也可能装的是品名（Cotton Tee）。所以按「这一列的数据更像什么」来定，
    表头只当参考。
    """
    if not body:
        return use
    sample = [r for r in body[:30] if r]
    if not sample:
        return use

    def cell(r, k):
        i = use.get(k, -1)
        return (r[i] or "").strip() if 0 <= i < len(r) else ""

    def rate(k, sql):
        vals = [cell(r, k) for r in sample]
        vals = [v for v in vals if v]
        if not vals:
            return 0.0
        hit = 0
        for v in vals[:20]:
            if conn.execute(sql, ((v, v) if sql.count("?") > 1 else (v,))).fetchone():
                hit += 1
        return hit / float(min(len(vals), 20))

    sku_hit = rate("sku", "SELECT 1 FROM products WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'")
    name_hit = rate("name", "SELECT 1 FROM products WHERE UPPER(name)=UPPER(?) AND status='active'")
    # 品名列里全是款号（客户常把表头写成 Item）→ 这一列其实是款号
    def code_like(k):
        vals = [cell(r, k) for r in sample]
        vals = [v for v in vals if v]
        if not vals:
            return 0.0
        hit = sum(1 for v in vals if re.match(r"^[A-Za-z0-9][A-Za-z0-9._\-/]{3,}$", v) and " " not in v)
        return hit / float(len(vals))

    if use.get("sku", -1) < 0 and name_hit < 0.3:
        spu_on_name = rate("name", "SELECT 1 FROM spus WHERE UPPER(code)=UPPER(?)")
        sku_on_name = rate("name", "SELECT 1 FROM products WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'")
        if spu_on_name >= 0.5 or sku_on_name >= 0.5 or code_like("name") >= 0.7:
            use["sku"] = use.get("name", -1)
            use["name"] = -1
    elif use.get("sku", -1) >= 0 and sku_hit < 0.3 and name_hit >= 0.5:
        use["name"], use["sku"] = use.get("sku"), use.get("name")
    return use



def _spreadsheet_to_text(data, filename=""):
    """把客户 Excel / CSV 转成制表符分隔文本，交给粘贴导入同一套解析匹配逻辑。
    返回 (text, rows)；.xls 老格式读不了会抛 BizError。"""
    import base64 as _b64
    import io as _io
    name = (filename or "").strip().lower()
    if name.endswith(".csv") or name.endswith(".txt"):
        raw = data
        for enc in ("utf-8-sig", "utf-8", "gbk", "latin-1"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            raise BizError("import_file_failed")
        lines = [ln for ln in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
        return "\n".join(lines).strip(), len(lines)
    if name.endswith(".xls") and not name.endswith(".xlsx"):
        raise BizError("import_file_old_xls")
    try:
        import openpyxl
        wb = openpyxl.load_workbook(_io.BytesIO(data), data_only=True, read_only=True)
    except Exception:
        raise BizError("import_file_failed")
    out = []
    try:
        ws = wb[wb.sheetnames[0]]
        for row in ws.iter_rows(values_only=True):
            cells = []
            for v in row:
                if v is None:
                    cells.append("")
                elif isinstance(v, float) and v.is_integer():
                    cells.append(str(int(v)))
                elif isinstance(v, (int, float, str)):
                    cells.append(str(v).strip())
                else:
                    cells.append(str(v).strip())
            while cells and cells[-1] == "":
                cells.pop()
            if any(c != "" for c in cells):
                out.append("\t".join(cells))
    finally:
        try:
            wb.close()
        except Exception:
            pass
    return "\n".join(out), len(out)


def _import_preview(conn, text, cid=None, mapping=None):
    grid, delim = _split_rows(text)
    if not grid:
        return {"rows": [], "delim": delim, "headers": [], "mapping": {}, "stats": {}}
    headers = grid[0]
    guess = _guess_col(headers)
    use = dict(guess)
    for k, v in (mapping or {}).items():
        try:
            iv = int(v)
        except (TypeError, ValueError):
            iv = -1
        if k in use and iv >= 0:
            use[k] = iv
    body = grid[1:] if len(grid) > 1 else []
    use = _sniff_cols(conn, body, use)
    rows, ok, fuzzy, miss = [], 0, 0, 0
    for raw in body:
        def cell(k):
            i = use.get(k, -1)
            if i is None or i < 0 or i >= len(raw):
                return ""
            return (raw[i] or "").strip()
        qty_raw = cell("qty").replace(",", "").replace("pcs", "").replace("件", "").strip()
        try:
            qty = int(float(qty_raw)) if qty_raw else 0
        except ValueError:
            qty = 0
        sku = cell("sku")
        name = cell("name")
        color = cell("color")
        size = _norm_size(cell("size"))
        raw_text = " ".join([x for x in [sku, name, color, size] if x]).strip()
        if not raw_text and qty <= 0:
            continue
        p, how = None, ""
        # 客户某个格子可能写的就是款号，不管它落在哪一列都先当款号试
        for v in [x for x in (sku, name, raw_text) if x]:
            p = conn.execute("""SELECT * FROM products WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'""",
                             (v, v)).fetchone()
            if p:
                how = "sku"
                sku = p["sku"]
                break
        if p is None and cid:
            for v in [x for x in (raw_text, sku, name) if x]:
                p = conn.execute("""SELECT p.* FROM product_aliases a JOIN products p ON p.id=a.product_id
                                    WHERE a.customer_id=? AND UPPER(a.alias)=UPPER(?) AND p.status='active'""",
                                 (cid, v)).fetchone()
                if p:
                    how = "alias"
                    break
        # 款号 + 颜色 + 尺码 → 规格
        if p is None and sku and (color or size):
            sp = conn.execute("""SELECT * FROM spus WHERE UPPER(code)=UPPER(?) OR UPPER(name)=UPPER(?)""",
                              (sku, sku)).fetchone()
            if sp:
                q = """SELECT p.* FROM products p WHERE p.spu_id=? AND p.status='active'"""
                args = [sp["id"]]
                if color:
                    # 客户写 BLACK，库里存「黑 Black」或「BLACK 19-3911」也要能对上
                    q += " AND (UPPER(IFNULL(p.color,''))=UPPER(?) OR UPPER(IFNULL(p.color,'')) LIKE UPPER(?)" \
                         " OR UPPER(?) LIKE '%' || UPPER(IFNULL(p.color,'')) || '%'" \
                         " OR UPPER(?) LIKE UPPER(IFNULL(p.color,'')) || '%')"
                    args += [color, "%" + color + "%", color, color]
                if size:
                    q += " AND UPPER(IFNULL(p.size,''))=UPPER(?)"
                    args.append(size)
                p = conn.execute(q + " LIMIT 1", args).fetchone()
                if p:
                    how = "style+color+size"
        if p is None and name:
            # 按品名找款式：先精确，再前缀/包含，兼容「直筒牛仔长裤」对上「直筒牛仔长裤 Straight Denim」
            sp = conn.execute("SELECT * FROM spus WHERE UPPER(name)=UPPER(?) LIMIT 1", (name,)).fetchone()
            if not sp:
                sp = conn.execute("""SELECT * FROM spus WHERE UPPER(name) LIKE UPPER(?)
                                     OR UPPER(?) LIKE UPPER(name) || '%' ORDER BY LENGTH(name) LIMIT 1""",
                                  (name + "%", name)).fetchone()
            if not sp:
                sp = conn.execute("""SELECT * FROM spus WHERE UPPER(name) LIKE UPPER(?)
                                     ORDER BY LENGTH(name) LIMIT 1""", ("%" + name + "%",)).fetchone()
            if sp:
                q = "SELECT p.* FROM products p WHERE p.spu_id=? AND p.status='active'"
                args = [sp["id"]]
                if color:
                    q += " AND (UPPER(IFNULL(p.color,''))=UPPER(?) OR UPPER(IFNULL(p.color,'')) LIKE UPPER(?)" \
                         " OR UPPER(?) LIKE '%' || UPPER(IFNULL(p.color,'')) || '%')"
                    args += [color, color + "%", color]
                if size:
                    q += " AND UPPER(IFNULL(p.size,''))=UPPER(?)"
                    args.append(size)
                p = conn.execute(q + " LIMIT 1", args).fetchone()
                if p:
                    how = "name+color+size"
        cands = []
        if p is None:
            like = "%" + (name or sku or raw_text)[:40] + "%"
            cands = [{"sku": r["sku"], "name": r["name"], "color": r["color"], "size": r["size"]}
                     for r in conn.execute("""SELECT sku, name, IFNULL(color,'') color, IFNULL(size,'') size
                                              FROM products WHERE status='active'
                                                AND (name LIKE ? OR sku LIKE ?) LIMIT 5""", (like, like)).fetchall()]
            if cands:
                fuzzy += 1
            else:
                miss += 1
        else:
            ok += 1
        rows.append({"product_id": p["id"] if p else 0, "sku": p["sku"] if p else "",
                     "name": (p["name"] if p else (name or sku)), "color": p["color"] if p else color,
                     "size": p["size"] if p else size, "qty": qty, "raw_text": raw_text,
                     "how": how, "match": ("ok" if how == "sku" else "alias") if p else
                     ("fuzzy" if cands else "none"), "candidates": cands})
    return {"rows": rows, "delim": delim, "headers": headers, "mapping": use,
            "stats": {"total": len(rows), "ok": ok, "fuzzy": fuzzy, "none": miss,
                      "qty": sum(r["qty"] for r in rows)}}


def audit(conn, user, action, entity, entity_id, detail=""):
    conn.execute("INSERT INTO audits(username,action,entity,entity_id,detail,created_at) VALUES(?,?,?,?,?,?)",
                 ((user or {}).get("username") or "system", action, entity,
                  str(entity_id or ""), detail or "", now()))


def _resolve_pid(conn, sku, pid=0):
    """前端可能同时传 sku 和 product_id，两者不一致时以 sku 为准。

    出入库都靠 sku 落 stock；如果拿 product_id 查库存、再用 sku 去扣，
    就会对着两个不同商品算，缺口和批次余量全是错的。
    """
    sku = (sku or "").strip()
    if sku:
        r = conn.execute("SELECT id FROM products WHERE UPPER(sku)=UPPER(?) OR barcode=?",
                         (sku, sku)).fetchone()
        if r:
            return int(_first(r))
    try:
        pid = int(pid or 0)
    except (TypeError, ValueError):
        pid = 0
    if pid:
        r = conn.execute("SELECT id FROM products WHERE id=?", (pid,)).fetchone()
        if r:
            return int(_first(r))
    return 0


# ---------------------------------------------------------------- 批次（一次收柜 = 一个计费批次）
def batch_remaining(conn, asn_id):
    """这一批还剩多少件：入库收到 - 已从这里出掉。拒收的行不计。"""
    r = conn.execute("""SELECT IFNULL(SUM(received_qty - IFNULL(shipped_qty,0)),0) q
                        FROM asn_items WHERE asn_id=? AND IFNULL(line_status,'ok')='ok'""",
                     (asn_id,)).fetchone()
    return int(_first(r) or 0)


def batch_alloc_out(conn, product_id, qty):
    """出库时把件数按「先到先出」摊回入库批次，这样每批还剩多少才准。

    扣不满（老数据 / 盘点调整 / 退货）不报错，能扣多少扣多少——
    库存在这里是权威，批次只是用来分摊与计费。
    """
    left = int(qty or 0)
    if left <= 0:
        return 0
    taken = 0
    rows = conn.execute("""SELECT i.id, i.received_qty, IFNULL(i.shipped_qty,0) shipped
                           FROM asn_items i JOIN asns a ON a.id=i.asn_id
                           WHERE i.product_id=? AND IFNULL(i.line_status,'ok')='ok'
                             AND IFNULL(a.voided_at,'')=''
                             AND i.received_qty > IFNULL(i.shipped_qty,0)
                           ORDER BY IFNULL(a.arrived_date, a.created_at) ASC, a.id ASC, i.id ASC""",
                        (product_id,)).fetchall()
    for r in rows:
        if left <= 0:
            break
        free = (r["received_qty"] or 0) - (r["shipped"] or 0)
        if free <= 0:
            continue
        take = min(left, free)
        conn.execute("UPDATE asn_items SET shipped_qty=IFNULL(shipped_qty,0)+? WHERE id=?", (take, r["id"]))
        left -= take
        taken += take
    return taken


def batch_close_zero(conn, asn_ids=None):
    """批次清零就停止计费：写 charge_closed_at。留一件都不算结束。"""
    today = now()[:10]
    if asn_ids:
        ids = [int(x) for x in asn_ids if x]
    else:
        ids = [r["id"] for r in conn.execute(
            "SELECT id FROM asns WHERE status='closed' AND IFNULL(voided_at,'')=''").fetchall()]
    closed = []
    for aid in ids:
        a = conn.execute("""SELECT id, no, status, IFNULL(charge_closed_at,'') closed_at, IFNULL(voided_at,'') voided
                            FROM asns WHERE id=?""", (aid,)).fetchone()
        if not a or a["voided"] or a["closed_at"]:
            continue
        if a["status"] != "closed":
            continue
        if batch_remaining(conn, aid) <= 0:
            conn.execute("UPDATE asns SET charge_closed_at=? WHERE id=?", (today, aid))
            closed.append(a["no"])
    return closed


def _days_since(ts):
    """给一个日期/时间戳字符串，返回距今多少天；解析不了就返回 None。"""
    if not ts:
        return None
    s = str(ts).replace("T", " ").strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return (datetime.now() - datetime.strptime(s[:len(datetime.now().strftime(fmt))], fmt)).days
        except (TypeError, ValueError):
            continue
    try:
        return (datetime.now() - datetime.strptime(s[:10], "%Y-%m-%d")).days
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- HTTP
def _csv_safe(v):
    """防止导出 CSV 被 Excel 当公式执行（=cmd|... 这类注入）。"""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v


# ---------------------------------------------------------------- 英文导出清洗
# 与前端 v3_i18n.js 的兜底规则保持一致：中英混排只保留拉丁段；
# 纯中文的系统固定短语走词典/正则。用户自由录入的纯中文（无拉丁段）原样保留。
_CJK_RE = re.compile(r"[一-鿿]")
_CJK_RUN_LATIN_RE = re.compile(r"[一-鿿]+[A-Za-z0-9#]*")
_CJK_PUNCT_RE = re.compile(r"[，,、：:；;（）()【】\[\]]")
_EN_PHRASES = {
    "全部数据": "All data",
    "由历史入库单自动建档": "Auto-created from historical inbound orders",
    "历史单据自动补批次": "Batch backfilled from historical documents",
    "不良品转出": "Defect transfer-out",
    "整箱入库": "Full-carton inbound",
    "期初库存导入": "Opening stock import",
    "新规格建档": "New SKU created",
    "缺的等下一柜": "Missing items will be shipped in the next container",
    "演示数据": "Demo data",
    "已停止": "Stopped",
}
_EN_RULES = [
    (re.compile(r"^本批共 (\d+) 箱，按批次一次性计收仓储费$"),
     lambda m: "%s cartons in this batch; storage is charged once per batch" % m.group(1)),
    (re.compile(r"^本批共 (\d+) 箱$"), lambda m: "%s cartons in this batch" % m.group(1)),
    (re.compile(r"^外箱\s+(.+)$"), lambda m: "Carton " + m.group(1)),
    (re.compile(r"^整箱入库\s*(.*)$"),
     lambda m: "Full-carton inbound" + (" " + m.group(1) if m.group(1) else "")),
    (re.compile(r"^([A-Za-z]?)区 第(\d+)排$"),
     lambda m: ((m.group(1) + " ") if m.group(1) else "") + "Row " + m.group(2)),
]


def en_clean(v):
    """把导出单元格里的系统中文转成英文；非字符串/无中文原样返回。"""
    if not isinstance(v, str):
        return v
    flat = re.sub(r"\s+", " ", v).strip()
    if not flat or not _CJK_RE.search(flat):
        return v
    if flat in _EN_PHRASES:
        return _EN_PHRASES[flat]
    for rx, fn in _EN_RULES:
        m = rx.match(flat)
        if m:
            return fn(m)
    if re.search(r"[A-Za-z]", flat):
        en = _CJK_RUN_LATIN_RE.sub(" ", flat)
        en = _CJK_PUNCT_RE.sub(" ", en)
        en = re.sub(r"\s+", " ", en).strip()
        en = re.sub(r"^[\s\-/]+|[\s\-/]+$", "", en)
        if en and en != flat and re.search(r"[A-Za-z]", en):
            return en
    return v


def _clean_row(row, lang):
    if lang != "en":
        return row
    return [en_clean(x) if isinstance(x, str) else x for x in row]


def _csv_bytes(rows, head, lang=None):
    import io as _io, csv as _csv
    buf = _io.StringIO()
    w = _csv.writer(buf)
    w.writerow([_csv_safe(en_clean(x) if lang == "en" and isinstance(x, str) else x) for x in head])
    for r in rows:
        w.writerow([_csv_safe(x) for x in _clean_row(r, lang)])
    return buf.getvalue().encode("utf-8-sig")


# ---------------------------------------------------------------- 导出：数据集、字段、汇总、写文件
EXPORT_HEADERS = {
    "orders": ["Order #", "Customer", "Client", "Client PO#", "Carrier", "Status", "Created", "Units",
               "Destination", "Incoterm", "Customs"],
    "asn": ["ASN", "Customer", "Supplier", "ETA", "Status", "Expected", "Received",
            "Container", "B/L", "Trade mode", "Origin", "POL"],
    "qc": ["QC #", "ASN id", "SKU", "Checked", "Pass", "Fail", "Defect", "Lot", "Inspector",
           "Inspection", "AQL sample", "Disposition", "Date"],
    "defect": ["SKU", "Item", "Qty", "Defect", "Source", "Status", "Received"],
    "variance": ["Stocktake", "SKU", "Item", "Lot", "System", "Counted", "Variance", "Reason", "Counted at"],
    "inventory": ["SKU", "Item", "Lot", "Container No.", "Cartons (24 pcs/ctn)", "Qty"],
    "movements": ["Time", "Type", "SKU", "Qty", "Lot", "Reference"],
    "import_errors": ["Excel row", "Reason", "Raw text", "SKU", "Item", "Color", "Size", "Qty", "Candidates"],
}

EXPORT_SUMMARY_OK = ("orders", "asn", "inventory", "movements", "defect")


def _export_dataset(conn, p):
    """按参数取出导出的列与行。p: kind/filters/ref/month。"""
    kind = p.get("kind") or "orders"
    flt = p.get("filters") or {}
    f_from = (flt.get("date_from") or "").strip()
    f_to = (flt.get("date_to") or "").strip()
    f_cust = (flt.get("customer") or "").strip()
    f_loc = (flt.get("location") or "").strip()
    f_sku = (flt.get("sku") or "").strip()

    def _range(col):
        w, p_ = [], []
        if f_from:
            w.append("substr(IFNULL(%s,''),1,10)>=?" % col); p_.append(f_from)
        if f_to:
            w.append("substr(IFNULL(%s,''),1,10)<=?" % col); p_.append(f_to)
        return w, p_

    if kind == "orders":
        w, _p = _range("o.created_at")
        if f_cust:
            w.append("c.name=?"); _p.append(f_cust)
        sql = """SELECT o.no, IFNULL(c.name,''), IFNULL(cl.name,''), IFNULL(o.client_po,''),
                   o.carrier, o.status, o.created_at,
                   (SELECT IFNULL(SUM(qty),0) FROM order_items i WHERE i.order_id=o.id),
                   IFNULL(o.dest_country,''), IFNULL(o.incoterm,''), IFNULL(o.customs_status,'')
                 FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
                 LEFT JOIN clients cl ON cl.id=o.client_id"""
        if w:
            sql += " WHERE " + " AND ".join(w)
        rows = conn.execute(sql + " ORDER BY o.id DESC", tuple(_p)).fetchall()
    elif kind == "asn":
        w, _p = _range("a.arrived_date")
        if f_cust:
            w.append("c.name=?"); _p.append(f_cust)
        sql = """SELECT a.no, IFNULL(c.name,''), a.supplier, a.eta, a.status,
                   (SELECT IFNULL(SUM(expected_qty),0) FROM asn_items i WHERE i.asn_id=a.id),
                   (SELECT IFNULL(SUM(received_qty),0) FROM asn_items i WHERE i.asn_id=a.id),
                   IFNULL(a.container_no,''), IFNULL(a.bl_no,''), IFNULL(a.trade_mode,''),
                   IFNULL(a.origin_country,''), IFNULL(a.port_of_loading,'')
                 FROM asns a LEFT JOIN customers c ON c.id=a.customer_id"""
        if w:
            sql += " WHERE " + " AND ".join(w)
        rows = conn.execute(sql + " ORDER BY a.id DESC", tuple(_p)).fetchall()
    elif kind == "qc":
        rows = conn.execute("""SELECT no, IFNULL(CAST(asn_id AS TEXT),''), sku, qty_checked, qty_pass, qty_fail,
                                 IFNULL(defect_type,''), IFNULL(location,''), IFNULL(inspector,''),
                                 IFNULL(inspect_type,''), IFNULL(aql_sample,0), IFNULL(disposition,''), created_at
                               FROM qc_records ORDER BY id DESC""").fetchall()
    elif kind == "defect":
        rows = conn.execute("""SELECT p.sku, p.name, d.qty, IFNULL(d.defect_type,''), IFNULL(d.source_no,''),
                                 d.status, d.created_at
                               FROM defect_stock d JOIN products p ON p.id=d.product_id
                               WHERE d.qty>0 ORDER BY d.id DESC""").fetchall()
    elif kind == "variance":
        tid = int(p.get("ref") or 0)
        rows = conn.execute("""SELECT t.no, p.sku, p.name, i.location, i.system_qty,
                                 IFNULL(CAST(i.counted_qty AS TEXT),''), IFNULL(CAST(i.counted_qty-i.system_qty AS TEXT),''),
                                 IFNULL(i.reason,''), IFNULL(i.counted_at,'')
                               FROM stocktake_items i
                               JOIN stocktakes t ON t.id=i.take_id
                               JOIN products p ON p.id=i.product_id
                               WHERE i.take_id=? AND i.counted_qty IS NOT NULL
                               ORDER BY ABS(IFNULL(i.diff,0)) DESC""", (tid,)).fetchall()
    elif kind == "inventory":
        w, _p = ["st.qty>0"], []
        if f_loc:
            w.append("st.location=?"); _p.append(f_loc)
        if f_sku:
            w.append("(UPPER(p.sku) LIKE UPPER(?) OR UPPER(p.name) LIKE UPPER(?))")
            _p += ["%" + f_sku + "%", "%" + f_sku + "%"]
        rows = conn.execute("""SELECT p.sku, p.name, st.location,
                                    (SELECT GROUP_CONCAT(DISTINCT IFNULL(l.container_no,''))
                                       FROM stock_lots sl JOIN lots l ON l.id=sl.lot_id
                                      WHERE sl.product_id=st.product_id AND sl.location=st.location AND sl.qty>0) ctr,
                                    (st.qty + 23) / 24 cartons, st.qty
                                 FROM stock st
                                 JOIN products p ON p.id=st.product_id AND p.status='active'
                               WHERE """ + " AND ".join(w) + " ORDER BY p.sku, st.location", tuple(_p)).fetchall()
    else:
        w, _p = _range("m.created_at")
        if f_sku:
            w.append("UPPER(p.sku) LIKE UPPER(?)"); _p.append("%" + f_sku + "%")
        if f_loc:
            w.append("m.location=?"); _p.append(f_loc)
        sql = """SELECT m.created_at, m.type, p.sku, m.qty, m.location, IFNULL(m.reference_no,'')
                   FROM movements m JOIN products p ON p.id=m.product_id"""
        if w:
            sql += " WHERE " + " AND ".join(w)
        rows = conn.execute(sql + " ORDER BY m.id DESC", tuple(_p)).fetchall()

    head = [h.upper() for h in (EXPORT_HEADERS.get(kind) or [])]
    return [list(r) for r in rows], head


def _export_summary(kind, head, rows):
    """把明细合并成汇总：按业务上真正会看的维度分组。"""
    if kind == "inventory":
        agg = {}
        order = []
        for r in rows:
            k = (r[0], r[1])
            if k not in agg:
                agg[k] = 0; order.append(k)
            agg[k] += int(r[-1] or 0)
        return [["SKU", "Item", "Qty", "Cartons (24 pcs/ctn)"]] + [[k[0], k[1], agg[k], (agg[k] + 23) // 24] for k in order]
    if kind == "movements":
        agg = {}
        order = []
        for r in rows:
            k = (r[2], r[1])
            if k not in agg:
                agg[k] = 0; order.append(k)
            agg[k] += int(r[3] or 0)
        out = [["SKU", "Type", "Qty"]]
        out += [[k[0], k[1], agg[k]] for k in order]
        return out
    if kind == "orders":
        agg = {}
        order = []
        for r in rows:
            k = (r[1], r[3])
            if k not in agg:
                agg[k] = [0, 0]; order.append(k)
            agg[k][0] += 1
            agg[k][1] += int(r[5] or 0)
        out = [["Customer", "Status", "Orders", "Units"]]
        out += [[k[0], k[1], agg[k][0], agg[k][1]] for k in order]
        return out
    if kind == "asn":
        agg = {}
        order = []
        for r in rows:
            k = (r[1],)
            if k not in agg:
                agg[k] = [0, 0, 0]; order.append(k)
            agg[k][0] += 1
            agg[k][1] += int(float(r[5] or 0))
            agg[k][2] += int(float(r[6] or 0))
        out = [["Customer", "Batches", "Expected", "Received"]]
        out += [[k[0], agg[k][0], agg[k][1], agg[k][2]] for k in order]
        return out
    if kind == "defect":
        agg = {}
        order = []
        for r in rows:
            k = (r[3],)
            if k not in agg:
                agg[k] = 0; order.append(k)
            agg[k] += int(r[2] or 0)
        out = [["Defect", "Qty"]]
        out += [[k[0], agg[k]] for k in order]
        return out
    return [head] + rows


def _apply_fields(head, rows, fields):
    if not fields:
        return head, rows
    idx = [i for i, h in enumerate(head) if h in fields]
    if not idx:
        return head, rows
    return [head[i] for i in idx], [[r[i] if i < len(r) else "" for i in idx] for r in rows]


def _xlsx_bytes(head, rows, lang=None):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    wb = Workbook()
    ws = wb.active
    ws.title = "Export"
    head = [en_clean(h) if lang == "en" and isinstance(h, str) else h for h in head]
    ws.append([str(h) for h in head])
    for c in ws[1]:
        c.font = Font(bold=True)
    for r in rows:
        r = _clean_row(r, lang)
        ws.append(["" if r[i] is None else r[i] for i in range(len(head))])
    ws.freeze_panes = "A2"
    for i, h in enumerate(head, start=1):
        width = max([len(str(h))] + [len(str(r[i - 1])) for r in rows[:300] if i - 1 < len(r)])
        ws.column_dimensions[ws.cell(row=1, column=i).column_letter].width = min(42, max(10, width + 2))
    import io as _io
    buf = _io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _export_worker(eid):
    """后台生成导出文件；任何失败都落到 exports.error，前端能看到原因。"""
    conn = db()
    try:
        e = conn.execute("SELECT * FROM exports WHERE id=?", (eid,)).fetchone()
        if not e:
            return
        conn.execute("UPDATE exports SET status='Running', started_at=? WHERE id=?", (now(), eid))
        try:
            params = json.loads(e["params"] or "{}")
        except ValueError:
            params = {"kind": e["kind"]}
        kind = params.get("kind") or e["kind"] or "orders"
        fields = params.get("fields") or []
        fmt = (params.get("format") or "csv").lower()
        view = (params.get("view") or "detail").lower()
        lang = params.get("lang") if params.get("lang") in ("zh", "en") else "zh"
        rows, head = _export_dataset(conn, params)
        if view == "summary" and kind in EXPORT_SUMMARY_OK:
            s = _export_summary(kind, head, rows)
            s = [[(c.upper() if isinstance(c, str) else c) for c in s[0]]] + s[1:]
            head, rows = s[0], s[1:]
        head, rows = _apply_fields(head, rows, fields)
        flt = params.get("filters") or {}
        flt_txt = "; ".join("%s=%s" % (k, en_clean(v) if lang == "en" else v)
                            for k, v in flt.items() if str(v).strip()) or ("All data" if lang == "en" else "全部数据")
        scope = "# Export %s (%s) | %s | %s rows | by %s | %s %s" % (
            kind, "summary" if view == "summary" else "detail", flt_txt, len(rows),
            e["created_by"], now(), BIZ_TZ_NAME)
        stamp = (datetime.now(BIZ_TZ) if BIZ_TZ else datetime.now()).strftime("%Y%m%d_%H%M%S%f")[:-3]
        base = "%s_%s" % (kind, stamp)
        fpath = os.path.join(EXPORT_DIR, base + "." + ("xlsx" if fmt == "xlsx" else "csv"))
        try:
            os.makedirs(EXPORT_DIR, exist_ok=True)
        except Exception:
            pass
        if fmt == "xlsx":
            data = _xlsx_bytes(head, rows, lang)
        else:
            # 文件头只留一个 BOM，正文去掉重复 BOM，Excel 打开不会在第一列表头前多出乱码
            data = (scope + "\r\n").encode("utf-8-sig") + _csv_bytes(rows, head, lang)[3:]
        try:
            with open(fpath, "wb") as fh:
                fh.write(data)
        except Exception:
            fpath = ""
        conn.execute("""UPDATE exports SET filename=?, rows=?, status='Done', file_path=?, path=?, finished_at=?
                        WHERE id=?""",
                     (os.path.basename(fpath) if fpath else base, len(rows), fpath or None, fpath or None,
                      now(), eid))
        conn.commit()
    except Exception as ex:
        try:
            conn.execute("UPDATE exports SET status='Failed', error=?, finished_at=? WHERE id=?",
                         (str(ex)[:300], now(), eid))
            conn.commit()
        except Exception:
            pass
    finally:
        conn.close()


def _import_error_report(conn, user, text, mapping, cid=None):
    """把没法匹配的行做成错误报告：Excel 行号 + 原因 + 原内容 + 候选。"""
    prev = _import_preview(conn, text, cid, mapping)
    out = [["Excel row", "Reason", "Raw text", "SKU", "Item", "Color", "Size", "Qty", "Candidates"]]
    for i, r in enumerate(prev.get("rows") or []):
        reason = ""
        if r.get("match") == "none":
            reason = "No matching SKU"
        elif r.get("match") == "fuzzy":
            reason = "Multiple similar items, pick one"
        if not int(r.get("qty") or 0):
            reason = (reason + "; " if reason else "") + "Qty is 0"
        if not reason:
            continue
        cands = ", ".join("%s %s %s %s" % (c.get("sku"), c.get("name"), c.get("color") or "",
                                          c.get("size") or "") for c in (r.get("candidates") or []))
        out.append([i + 2, reason, r.get("raw_text") or "", r.get("sku") or "", r.get("name") or "",
                    r.get("color") or "", r.get("size") or "", r.get("qty") or 0, cands.strip()])
    stamp = (datetime.now(BIZ_TZ) if BIZ_TZ else datetime.now()).strftime("%Y%m%d_%H%M%S%f")[:-3]
    fn = "import_errors_%s.csv" % stamp
    fpath = os.path.join(EXPORT_DIR, fn)
    try:
        os.makedirs(EXPORT_DIR, exist_ok=True)
        with open(fpath, "wb") as fh:
            fh.write(b"\xef\xbb\xbf" + (b"# Import error report | PT | %d rows | by %s\r\n" % (
                len(out) - 1, str(user.get("username") or "").encode("utf-8")))
                + _csv_bytes(out[1:], out[0])[3:])
    except Exception:
        fpath = ""
    cur = conn.execute("""INSERT INTO exports(kind,filename,rows,status,content,created_by,created_at,path,file_path,
                                              format,view_mode,params,finished_at)
                          VALUES('import_errors',?,?,'Done','',?,?,?,?,'csv','detail',?,?)""",
                       (fn, len(out) - 1, user["username"], now(), fpath or None, fpath or None,
                        json.dumps({"kind": "import_errors"}, ensure_ascii=False), now()))
    audit(conn, user, "export", "import_errors", cur.lastrowid, fn)
    conn.commit()
    return {"id": cur.lastrowid, "filename": fn, "rows": len(out) - 1}


def _json_default(o):
    """Postgres 会返回 Decimal / date 这类类型，统一转成 JSON 友好的值。"""
    from decimal import Decimal
    if isinstance(o, Decimal):
        return float(o)
    if isinstance(o, datetime):
        return o.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(o, (bytes, bytearray)):
        return o.decode("utf-8", "replace")
    return str(o)


def _first(row):
    """取一行里的第一个值：兼容 sqlite3.Row 与 Postgres 的 dict 行。"""
    if row is None:
        return None
    if isinstance(row, dict):
        return next(iter(row.values()), None)
    return row[0]



def _v(row, col):
    """按列名取值：兼容 sqlite3.Row（支持 [] 取列名）与 Postgres 的 dict 行。"""
    if row is None:
        return None
    try:
        return row[col]
    except (KeyError, IndexError, TypeError):
        return None


def json_bytes(obj):
    return json.dumps(obj, ensure_ascii=False, default=_json_default).encode("utf-8")



def container_detail(conn, cno):
    """按柜号取在库明细：柜头 + 库位 + 柜内款号。无货返回 None。"""
    cno = (cno or "").strip()
    if not cno:
        return None
    lots = [dict(r) for r in conn.execute("""
        SELECT l.id, l.no, IFNULL(l.invoice_no,'') invoice_no,
               IFNULL(l.arrived_date,'') arrived_date, IFNULL(s.name,'') supplier,
               IFNULL(c.name,'') customer
        FROM lots l LEFT JOIN suppliers s ON s.id=l.supplier_id
        LEFT JOIN customers c ON c.id=l.customer_id
        WHERE UPPER(IFNULL(l.container_no,''))=UPPER(?) ORDER BY l.id""", (cno,)).fetchall()]
    if not lots:
        return None
    items = [dict(r) for r in conn.execute("""
        SELECT p.sku, p.name, IFNULL(p.color,'') color, IFNULL(p.size,'') size,
               sl.location, sl.qty, IFNULL(l.no,'') lot_no,
               IFNULL(loc.aisle,'') aisle, IFNULL(loc.spot,'') spot
        FROM stock_lots sl JOIN lots l ON l.id=sl.lot_id
        JOIN products p ON p.id=sl.product_id AND p.status='active'
        LEFT JOIN locations loc ON loc.code=sl.location
        WHERE UPPER(IFNULL(l.container_no,''))=UPPER(?) AND sl.qty>0
        ORDER BY sl.location, p.sku""", (cno,)).fetchall()]
    for it in items:
        it["container_no"] = cno
    locs = {}
    for it in items:
        a = locs.setdefault(it["location"], {"location": it["location"], "aisle": it["aisle"],
                                             "spot": it["spot"], "qty": 0, "_skus": set()})
        a["qty"] += int(it["qty"] or 0)
        a["_skus"].add(it["sku"])
    out_locs = []
    for a in locs.values():
        a["skus"] = len(a["_skus"])
        a.pop("_skus")
        out_locs.append(a)
    return {"container_no": cno, "lots": lots, "locations": out_locs, "items": items,
            "qty": sum(int(i["qty"] or 0) for i in items),
            "skus": len(set(i["sku"] for i in items))}


def split_containers(raw):
    """把客户给的柜号串拆开：逗号/顿号/分号/斜杠/空白都算分隔。"""
    raw = (raw or "").replace("，", ",").replace("、", ",").replace("；", ";")
    parts = re.split(r"[,;/\s]+", raw.strip())
    seen, out = set(), []
    for x in parts:
        x = x.strip().upper()
        if x and x not in seen:
            seen.add(x)
            out.append(x)
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "WMSDemo/1.0"
    protocol_version = "HTTP/1.1"

    # ---------- 工具 ----------
    def log_message(self, fmt, *args):
        pass

    def lang(self):
        l = self._cookie().get("lang", "zh")
        return l if l in ("zh", "en") else "zh"

    def current_user(self):
        """浏览器用 Cookie；手机 App（Expo/RN）用 X-Session 头，两边共用一套会话表"""
        sid = self._cookie().get("sid") or self.headers.get("X-Session")
        if not sid:
            return None
        ts = SESSION_TS.get(sid)
        if ts is None:
            return None
        if time.time() - ts > SESSION_TTL:
            SESSION_TS.pop(sid, None)
            SESSIONS.pop(sid, None)
            return None
        SESSION_TS[sid] = time.time()
        return SESSIONS.get(sid)

    def _cookie(self):
        raw = self.headers.get("Cookie", "")
        out = {}
        for part in raw.split(";"):
            if "=" in part:
                k, v = part.split("=", 1)
                out[k.strip()] = v.strip()
        return out

    def send_json(self, obj, code=200, extra_headers=None):
        body = json_bytes(obj)
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path, ctype):
        try:
            with open(path, "rb") as f:
                data = f.read()
        except OSError:
            self.send_error(404, "Not Found")
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        # 静态文件一律不缓存：发了新版刷新就能拿到，不用教用户强刷
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.end_headers()
        self.wfile.write(data)

    def body_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            raise BizError("bad_request")

    # ---------- 打印（标签 / 单据） ----------
    def send_html(self, text, code=200):
        data = text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _need_login_page(self):
        en = self.lang() == "en"
        title = "Sign in required" if en else "请先登录"
        h = "Please sign in before printing" if en else "请先登录再打印"
        back = "Back to sign in" if en else "回到登录页"
        lang = "en" if en else "zh-CN"
        self.send_html(f"<!DOCTYPE html><html lang='{lang}'><head><meta charset='utf-8'><title>{title}</title></head>"
                       "<body style=\"font-family:sans-serif;padding:48px;text-align:center;color:#334155\">"
                       f"<h2>{h}</h2><p><a href=\"/\">{back}</a></p></body></html>", 401)

    @staticmethod
    def _qq(qs, key, default=""):
        v = qs.get(key)
        return (v[0] if v else default)

    @staticmethod
    def _loc_plan(conn, pid, qty):
        """按入库时间先进先出，算出这批货从哪几个库位取（拣货单/发运用同一套规则）"""
        rows = conn.execute("""
            SELECT s.location, s.qty,
                   (SELECT MIN(m.created_at) FROM movements m
                     WHERE m.product_id=s.product_id AND m.location=s.location
                       AND m.type='inbound') AS first_in
            FROM stock s WHERE s.product_id=? AND s.qty>0
            ORDER BY first_in ASC, s.qty DESC""", (pid,)).fetchall()
        left, out = qty, []
        for r in rows:
            if left <= 0:
                break
            take = min(left, int(r["qty"] or 0))
            if take > 0:
                out.append((r["location"], take))
                left -= take
        if left > 0:
            out.append(("-", left))
        return out

    def print_get(self, path, qs):
        user = self.current_user()
        if not user:
            self._need_login_page()
            return True
        def _v(row, key, default=""):
            """sqlite3.Row 不支持 .get，统一走这个兜底，免得某个字段不存在就 500"""
            try:
                val = row[key]
                return default if val is None else val
            except Exception:
                return default

        conn = db()
        try:
            if path == "/print/label":
                skus = [x for x in ",".join(qs.get("sku", []) + qs.get("skus", [])).split(",") if x.strip()]
                copies = max(1, min(100, int(self._qq(qs, "copies", "1") or 1)))
                auto = self._qq(qs, "auto") == "1"
                items = []
                for sku in skus:
                    p = conn.execute("""SELECT p.*, sp.code spu_code, sp.customer_id,
                                               (SELECT name FROM customers WHERE id=sp.customer_id) customer
                                        FROM products p LEFT JOIN spus sp ON sp.id=p.spu_id
                                        WHERE UPPER(p.sku)=UPPER(?)""", (sku.strip(),)).fetchone()
                    if not p:
                        continue
                    locs = conn.execute("SELECT location, qty FROM stock WHERE product_id=? AND qty>0 ORDER BY qty DESC",
                                        (p["id"],)).fetchall()
                    ean = ean13_svg(p["barcode"] or "") if (p["barcode"] or "").isdigit() and len(p["barcode"] or "") == 13 else None
                    items.append({
                        "sku": p["sku"], "name": p["name"], "color": p["color"], "size": p["size"],
                        "customer": p["customer"], "barcode": p["barcode"],
                        "location": ", ".join("%s(%d)" % (r["location"], r["qty"]) for r in locs),
                        "ean_svg": ean, "qr_url": "/qr/%s.png" % quote(p["sku"]),
                    })
                html = prints.label_sheet(items, copies=copies, title="商品标签")
                self.send_html(html)
                return True

            if path == "/print/location":
                codes = [x for x in ",".join(qs.get("code", []) + qs.get("codes", [])).split(",") if x.strip()]
                if self._qq(qs, "all") == "1":
                    codes = [r["code"] for r in conn.execute("SELECT code FROM locations ORDER BY code").fetchall()]
                locs = []
                for code in codes:
                    r = conn.execute("""SELECT l.*, (SELECT COUNT(*) FROM stock s WHERE s.location=l.code AND s.qty>0) skus,
                                               (SELECT COALESCE(SUM(s.qty),0) FROM stock s WHERE s.location=l.code) qty
                                        FROM locations l WHERE l.code=?""", (code.strip(),)).fetchone()
                    if not r:
                        continue
                    locs.append({"code": r["code"], "descr": r["description"], "skus": r["skus"], "qty": r["qty"],
                                 "qr_url": "/qrtext/%s.png" % quote(r["code"])})
                self.send_html(prints.location_labels(locs))
                return True

            if path == "/print/picklist":
                key = self._qq(qs, "batch")
                b = conn.execute("SELECT * FROM batches WHERE id=? OR no=?", (key if key.isdigit() else -1, key)).fetchone()
                if not b:
                    self.send_html(prints.page("拣货单", "<div class='sheet'><div class='empty'>找不到这个波次</div></div>"))
                    return True
                cust = conn.execute("SELECT name FROM customers WHERE id=?", (b["customer_id"],)).fetchone()
                orders = conn.execute("SELECT * FROM orders WHERE batch_id=? ORDER BY id", (b["id"],)).fetchall()
                lines = []
                for o in orders:
                    for it in conn.execute("""SELECT i.qty, i.allocated_qty, i.picked_qty, p.sku, p.name, p.color, p.size, p.id pid
                                              FROM order_items i JOIN products p ON p.id=i.product_id
                                              WHERE i.order_id=? ORDER BY i.id""", (o["id"],)).fetchall():
                        need = int(it["picked_qty"] or it["allocated_qty"] or it["qty"] or 0)
                        if need <= 0:
                            continue
                        for loc, take in self._loc_plan(conn, it["pid"], need):
                            lines.append({"location": loc, "sku": it["sku"], "name": it["name"],
                                          "va": it["color"] or "",
                                          "qty": take, "order_no": o["no"]})
                info = {"no": b["no"], "carrier": b["carrier"], "customer": cust["name"] if cust else "",
                        "orders": len(orders), "printed_at": now()}
                self.send_html(prints.picklist(info, lines))
                return True

            if path == "/print/order":
                key = self._qq(qs, "id") or self._qq(qs, "no")
                o = conn.execute("SELECT * FROM orders WHERE id=? OR no=?",
                                 (int(key) if key.isdigit() else -1, key)).fetchone()
                if not o:
                    self.send_html(prints.page("出库单",
                                               "<div class='sheet'><div class='empty'>找不到这张出库单</div></div>"))
                    return True
                c = conn.execute("SELECT name FROM customers WHERE id=?", (_v(o, "customer_id") or -1,)).fetchone()
                o = dict(o)
                o["customer"] = (c["name"] if c else "") or ""
                _cl = conn.execute("SELECT name, code FROM clients WHERE id=?", (_v(o, "client_id") or -1,)).fetchone()
                o["client"] = (_cl["name"] if _cl else "") or ""
                o["client_code"] = (_cl["code"] if _cl else "") or ""
                items = []
                for r in conn.execute("""SELECT i.qty, IFNULL(i.shipped_qty,0) shipped, IFNULL(i.remark,'') remark,
                                                IFNULL(i.raw_text,'') raw_text, IFNULL(i.line_status,'') lstat,
                                                IFNULL(p.sku,'') sku, IFNULL(p.name,'') name,
                                                IFNULL(p.color,'') color, IFNULL(p.size,'') size
                                         FROM order_items i LEFT JOIN products p ON p.id=i.product_id
                                         WHERE i.order_id=? ORDER BY i.id""", (o["id"],)).fetchall():
                    items.append({"sku": r["sku"] or ("[未匹配] " + (r["raw_text"] or "")),
                                  "name": r["name"] or "客户原文如上",
                                  "color": r["color"], "size": r["size"],
                                  "qty": r["qty"], "shipped": r["shipped"],
                                  "remain": max(0, (r["qty"] or 0) - (r["shipped"] or 0)),
                                  "remark": r["remark"],
                                  "lot_no": "", "supplier": ""})
                # 批次与供应商：只取「确实发过货」的那几批，按款号汇总（一单可跨多批次）
                lot_map = {}
                for r in conn.execute("""SELECT si.product_id, IFNULL(l.no,'') lot_no,
                                                IFNULL(sup.name,'') supplier
                                         FROM shipment_items si
                                         LEFT JOIN lots l ON l.id=si.lot_id
                                         LEFT JOIN suppliers sup ON sup.id=l.supplier_id
                                         WHERE si.order_id=? AND IFNULL(si.shipped_qty,0)>0""", (o["id"],)).fetchall():
                    d = lot_map.setdefault(int(r["product_id"]),
                                           {"lot": [], "sup": []})
                    if r["lot_no"] and r["lot_no"] not in d["lot"]:
                        d["lot"].append(r["lot_no"])
                    if r["supplier"] and r["supplier"] not in d["sup"]:
                        d["sup"].append(r["supplier"])
                for it in items:
                    pr = conn.execute("SELECT id FROM products WHERE sku=?", (it["sku"],)).fetchone()
                    if not pr:
                        continue
                    d = lot_map.get(int(pr["id"]))
                    if d:
                        it["lot_no"] = ", ".join(d["lot"])
                        it["supplier"] = ", ".join(d["sup"])
                info = {k: _v(o, k) for k in ("no", "customer_ref", "created_at", "due_date", "dest_country",
                                              "incoterm", "status", "ship_date", "remark")}
                info["customer"] = c["name"] if c else ""
                info["client"] = o.get("client") or ""
                info["client_po"] = o.get("client_po") or ""
                info["status"] = self._order_status_map(info.get("status") or "")
                sups = sorted({x["supplier"] for x in items if x["supplier"]})
                info["supplier"] = " / ".join(sups)
                self.send_html(prints.order_sheet(info, items))
                return True

            if path == "/print/shipment":
                key = self._qq(qs, "id") or self._qq(qs, "no")
                s = conn.execute("SELECT * FROM shipments WHERE id=? OR no=?",
                                 (int(key) if key.isdigit() else -1, key)).fetchone()
                if not s:
                    self.send_html(prints.page("发运单",
                                               "<div class='sheet'><div class='empty'>找不到这张发运单</div></div>"))
                    return True
                c = conn.execute("SELECT name FROM customers WHERE id=?", (_v(s, "customer_id") or -1,)).fetchone()
                # 已确认的发运单要按「实发」打印：短装时印计划量会变成一张虚高的交接/报关单据
                done = (s["status"] or "") in ("confirmed", "partial")
                items = [{"order_no": r["order_no"], "sku": r["sku"], "name": r["name"],
                          "color": r["color"], "size": r["size"],
                          "lot_no": r["lot_no"], "supplier": r["supplier"],
                          "qty": (r["shipped_qty"] or 0) if done else (r["qty"] or 0),
                          "plan": r["qty"] or 0}
                         for r in conn.execute("""SELECT si.sku, si.qty, si.shipped_qty, IFNULL(o.no,'') order_no,
                                                         IFNULL(p.name,'') name, IFNULL(p.color,'') color,
                                                         IFNULL(p.size,'') size,
                                                         IFNULL(l.no,'') lot_no, IFNULL(sup.name,'') supplier
                                                  FROM shipment_items si
                                                  LEFT JOIN orders o ON o.id=si.order_id
                                                  LEFT JOIN products p ON p.id=si.product_id
                                                  LEFT JOIN lots l ON l.id=si.lot_id
                                                  LEFT JOIN suppliers sup ON sup.id=l.supplier_id
                                                  WHERE si.shipment_id=? ORDER BY o.no, si.sku""", (s["id"],)).fetchall()]
                info = {k: _v(s, k) for k in ("no", "ship_date", "mode", "carrier", "doc_no", "container_no",
                                              "seal_no", "vessel_voyage", "flight_no", "plate_no", "driver",
                                              "dest", "remark")}
                info["customer"] = c["name"] if c else ""
                info["short_qty"] = _v(s, "short_qty") or 0
                info["confirmed"] = done
                self.send_html(prints.shipment_sheet(info, items))
                return True

            if path == "/print/putaway":
                key = self._qq(qs, "id") or self._qq(qs, "no")
                a = conn.execute("SELECT * FROM asns WHERE id=? OR no=?",
                                 (int(key) if key.isdigit() else -1, key)).fetchone()
                if not a:
                    self.send_html(prints.page("上架单",
                                               "<div class='sheet'><div class='empty'>找不到这张入库单</div></div>"))
                    return True
                c = conn.execute("SELECT name FROM customers WHERE id=?", (_v(a, "customer_id") or -1,)).fetchone()
                items = [{"sku": r["sku"], "name": r["name"], "color": r["color"], "size": r["size"],
                          "qty": r["received_qty"], "location": r["location"], "remark": r["remark"],
                          "lot_no": r["lot_no"]}
                         for r in conn.execute("""SELECT i.received_qty, IFNULL(i.location,'') location,
                                                         IFNULL(i.remark,'') remark, p.sku, p.name,
                                                         IFNULL(p.color,'') color, IFNULL(p.size,'') size,
                                                         IFNULL(l.no,'') lot_no
                                                  FROM asn_items i JOIN products p ON p.id=i.product_id
                                                  LEFT JOIN lots l ON l.id=i.lot_id
                                                  WHERE i.asn_id=? AND IFNULL(i.line_status,'ok')='ok'
                                                  ORDER BY p.sku""", (a["id"],)).fetchall()]
                info = {k: _v(a, k) for k in ("no", "arrived_date", "supplier", "container_no",
                                              "bl_no", "trade_mode", "rc_cartons", "rc_l", "rc_w",
                                              "rc_h", "rc_gw_lbs", "rc_cbm",
                                              "rc_pallets", "pallet_count", "pallet_height")}
                info["supplier"] = _v(a, "supplier_name") or _v(a, "supplier")
                info["customer"] = c["name"] if c else ""
                self.send_html(prints.putaway_sheet(info, items))
                return True

            if path == "/print/vas":
                key = self._qq(qs, "id") or self._qq(qs, "no")
                v = conn.execute("SELECT * FROM vas_orders WHERE id=? OR no=?",
                                 (int(key) if key.isdigit() else -1, key)).fetchone()
                if not v:
                    self.send_html(prints.page("增值作业单",
                                               "<div class='sheet'><div class='empty'>找不到这张工单</div></div>"))
                    return True
                c = conn.execute("SELECT name FROM customers WHERE id=?", (_v(v, "customer_id") or -1,)).fetchone()
                o = None
                if _v(v, "order_id"):
                    o = conn.execute("SELECT no FROM orders WHERE id=?", (v["order_id"],)).fetchone()
                info = {k: _v(v, k) for k in ("no", "service_type", "target_type", "target_ref", "sku", "qty",
                                              "priority", "status", "note", "assignee", "created_at")}
                info["customer"] = c["name"] if c else ""
                info["order_no"] = o["no"] if o else ""
                self.send_html(prints.vas_sheet(info))
                return True

            if path == "/print/load":
                key = self._qq(qs, "id") or self._qq(qs, "no")
                l = conn.execute("SELECT * FROM loads WHERE id=? OR no=?",
                                 (key if key.isdigit() else -1, key)).fetchone()
                if not l:
                    self.send_html(prints.page("装车单", "<div class='sheet'><div class='empty'>找不到这张装车单</div></div>"))
                    return True
                cust = conn.execute("SELECT name FROM customers WHERE id=?", (l["customer_id"],)).fetchone()
                rows = conn.execute("""
                    SELECT o.no, o.customer_ref, o.remark,
                      (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) lines,
                      (SELECT COALESCE(SUM(i2.picked_qty),0) FROM order_items i2 WHERE i2.order_id=o.id) picked,
                      (SELECT COALESCE(SUM(i3.qty),0) FROM order_items i3 WHERE i3.order_id=o.id) qty
                    FROM orders o WHERE o.load_id=? ORDER BY o.id""", (l["id"],)).fetchall()
                orders = [{"no": r["no"], "customer_ref": r["customer_ref"], "lines": r["lines"],
                           "qty": r["picked"] or r["qty"], "remark": r["remark"]} for r in rows]
                info = dict(l)
                for k2 in ("container_no", "seal_no", "vessel", "bol_no", "scheduled_pickup", "carrier", "status"):
                    info[k2] = _v(l, k2)
                info["customer"] = cust["name"] if cust else ""
                info["qty"] = sum(int(o["qty"] or 0) for o in orders)
                info["printed_at"] = now()
                self.send_html(prints.load_sheet(info, orders))
                return True

            if path == "/print/packing":
                key = self._qq(qs, "order") or self._qq(qs, "no")
                o = conn.execute("SELECT * FROM orders WHERE id=? OR no=?",
                                 (key if key.isdigit() else -1, key)).fetchone()
                if not o:
                    self.send_html(prints.page("装箱单", "<div class='sheet'><div class='empty'>找不到这张订单</div></div>"))
                    return True
                cust = conn.execute("SELECT name FROM customers WHERE id=?", (o["customer_id"],)).fetchone()
                ld = None
                if o["load_id"]:
                    ld = conn.execute("SELECT * FROM loads WHERE id=?", (o["load_id"],)).fetchone()
                boxes, idx, tq, tn, tc = [], 0, 0, 0.0, 0.0
                for it in conn.execute("""SELECT i.qty, i.allocated_qty, i.picked_qty,
                                                 p.sku, p.name, p.color, p.size, p.spu_id,
                                                 sp.declared_name, sp.net_weight, sp.cbm, sp.hs_code, sp.origin_country
                                          FROM order_items i JOIN products p ON p.id=i.product_id
                                          LEFT JOIN spus sp ON sp.id=p.spu_id
                                          WHERE i.order_id=? ORDER BY i.id""", (o["id"],)).fetchall():
                    need = int(it["picked_qty"] or it["allocated_qty"] or it["qty"] or 0)
                    if need <= 0:
                        continue
                    cq = 0
                    if it["spu_id"]:
                        r = conn.execute("""SELECT (SELECT COALESCE(SUM(qty),0) FROM carton_items ci WHERE ci.carton_id=c.id) c
                                            FROM cartons c WHERE c.spu_id=? ORDER BY c.id LIMIT 1""", (it["spu_id"],)).fetchone()
                        cq = int(r["c"] or 0) if r else 0
                    per = cq if cq > 0 else need
                    left = need
                    while left > 0:
                        take = min(per, left)
                        idx += 1
                        nw = float(it["net_weight"] or 0) * take
                        cb = float(it["cbm"] or 0) * take
                        tq += take; tn += nw; tc += cb
                        boxes.append({"no": "C%02d" % idx, "sku": it["sku"], "name": it["name"],
                                      "declared": it["declared_name"], "va": it["color"] or "",
                                      "qty": take, "nw": nw, "cbm": cb,
                                      "origin": it["origin_country"], "hs": it["hs_code"]})
                        left -= take
                info = {"no": o["no"], "customer": cust["name"] if cust else "",
                        "dest_country": _v(o, "dest_country"), "incoterm": _v(o, "incoterm"),
                        "trade_mode": _v(o, "trade_mode") or _v(o, "incoterm"),
                        "container_no": _v(ld, "container_no") if ld else "",
                        "bol_no": _v(ld, "bol_no") if ld else "", "printed_at": now()}
                totals = {"boxes": len(boxes), "qty": tq, "nw": tn, "cbm": tc}
                self.send_html(prints.packing_list(info, boxes, totals))
                return True

            if path == "/print/asnlabel":
                ids = [x for x in ",".join(qs.get("id", []) + qs.get("ids", [])).split(",") if x.strip().isdigit()]
                if not ids:
                    self.send_html(prints.page("入库标签", "<div class='sheet'><div class='empty'>没选 ASN</div></div>"))
                    return True
                a = conn.execute("SELECT * FROM asns WHERE id=?", (int(ids[0]),)).fetchone()
                if not a:
                    self.send_html(prints.page("入库标签", "<div class='sheet'><div class='empty'>找不到这张 ASN</div></div>"))
                    return True
                cust = conn.execute("SELECT name FROM customers WHERE id=?", (a["customer_id"],)).fetchone()
                items = []
                for r in conn.execute("""SELECT ai.expected_qty, ai.received_qty, p.sku, p.name, p.color, p.size
                                         FROM asn_items ai JOIN products p ON p.id=ai.product_id
                                         WHERE ai.asn_id=? ORDER BY ai.id""", (a["id"],)).fetchall():
                    items.append({"sku": r["sku"], "name": r["name"],
                                  "va": _v(r, "color") or "",
                                  "expected": r["expected_qty"], "received": r["received_qty"],
                                  "qr_url": "/qr/%s.png" % quote(r["sku"])})
                info = dict(a)
                info["customer"] = cust["name"] if cust else ""
                info["printed_at"] = now()
                self.send_html(prints.asn_labels(info, items))
                return True

            return False
        finally:
            conn.close()

    def require_login(self):
        u = self.current_user()
        if not u:
            self.send_json({"ok": False, "error": tr(self.lang(), "login_required")}, 401)
            return None
        return u

    # ---------- 路由 ----------
    def send_response(self, code, message=None):
        self._responded = True
        return super().send_response(code, message)

    def send_error(self, code, message=None, explain=None):
        self._responded = True
        return super().send_error(code, message, explain)

    def _dispatch(self, fn):
        """统一异常出口，并保证每个请求都有响应。

        以前某些未匹配的子路径（例如 /api/reports）会直接 return，
        一个字节都不写就断开，浏览器/手机端看到的是“连接被重置”，
        前端 fetch 直接抛网络错误。现在一律兜底成 404 JSON。
        """
        self._responded = False
        try:
            fn()
        except BizError as e:
            self.send_json({"ok": False, "error": tr(self.lang(), e.key, **e.params)}, 400)
        except BrokenPipeError:
            self.close_connection = True
        except Exception as e:
            # 细节只进服务端日志，不回给客户（避免把 SQL 结构暴露出去）
            traceback.print_exc()
            try:
                if os.environ.get("WMS_DEBUG"):
                    msg = tr(self.lang(), "server_error", err=e)
                else:
                    msg = tr(self.lang(), "server_error_plain")
                self.send_json({"ok": False, "error": msg}, 500)
            except Exception:
                self.close_connection = True
        finally:
            if not self._responded:
                try:
                    self.send_json({"ok": False,
                                    "error": tr(self.lang(), "not_found_endpoint")}, 404)
                except Exception:
                    self.close_connection = True

    def do_GET(self):
        self._dispatch(self.route_get)

    def do_POST(self):
        self._dispatch(self.route_post)

    def do_DELETE(self):
        self._dispatch(self.route_delete)

    def do_PUT(self):
        self._dispatch(self.route_put)

    # ---------- GET ----------
    # ================= QC / 盘点 API =================
    # ---------------- 增值服务工单（VAS） ----------------
    VAS_SERVICES = ("retag", "repack", "relabel", "inspect", "defect",
                    "remove_hangtag", "change_hanger", "remove_hanger", "other")
    VAS_PRIO = ("normal", "urgent", "critical")

    def _vas_row(self, conn, vid):
        return conn.execute("""SELECT v.*, IFNULL(c.name,'') customer, IFNULL(o.no,'') order_no,
                                 IFNULL(p.name,'') product_name, IFNULL(p.color,'') color,
                                 IFNULL(p.size,'') size
                               FROM vas_orders v
                               LEFT JOIN customers c ON c.id=v.customer_id
                               LEFT JOIN orders o ON o.id=v.order_id
                               LEFT JOIN products p ON p.sku=v.sku
                               WHERE v.id=?""", (vid,)).fetchone()

    def wms_vas_get(self, path, qs, user):
        if not path.startswith("/api/wms/vas"):
            return False
        conn = db()
        try:
            if path == "/api/wms/vas":
                st = (qs.get("status") or [""])[0]
                oid = (qs.get("order_id") or [""])[0].strip()
                sql = """SELECT v.*, IFNULL(c.name,'') customer, IFNULL(o.no,'') order_no,
                           IFNULL(p.name,'') product_name, IFNULL(p.color,'') color, IFNULL(p.size,'') size
                         FROM vas_orders v
                         LEFT JOIN customers c ON c.id=v.customer_id
                         LEFT JOIN orders o ON o.id=v.order_id
                         LEFT JOIN products p ON p.sku=v.sku WHERE 1=1"""
                args = []
                if oid:
                    sql += " AND v.order_id=?"
                    args.append(int(oid))
                if st == "open":
                    sql += " AND v.status IN ('pending','working')"
                elif st:
                    sql += " AND v.status=?"
                    args.append(st)
                sql += """ ORDER BY CASE v.status WHEN 'working' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
                           CASE v.priority WHEN 'critical' THEN 0 WHEN 'urgent' THEN 1 ELSE 2 END,
                           v.id DESC LIMIT 500"""
                rows = [dict(r) for r in conn.execute(sql, args)]
                st_rows = {r["status"]: r["c"] for r in conn.execute(
                    "SELECT status, COUNT(*) c FROM vas_orders GROUP BY status")}
                stats = {
                    "pending": st_rows.get("pending", 0),
                    "working": st_rows.get("working", 0),
                    "done": st_rows.get("done", 0),
                    "urgent": conn.execute("""SELECT COUNT(*) c FROM vas_orders
                        WHERE status IN ('pending','working') AND priority<>'normal'""").fetchone()["c"],
                }
                return self.send_json({"ok": True, "data": rows, "stats": stats}) or True

            m = re.match(r"^/api/wms/vas/(\d+)$", path)
            if m:
                v = self._vas_row(conn, int(m.group(1)))
                if not v:
                    raise BizError("vas_missing")
                return self.send_json({"ok": True, "data": dict(v)}) or True
        finally:
            conn.close()

    def wms_vas_post(self, path, body, user):
        if not path.startswith("/api/wms/vas"):
            return False
        conn = db()
        try:
            if path == "/api/wms/vas":
                svc = (body.get("service_type") or "").strip()
                if svc not in self.VAS_SERVICES:
                    raise BizError("vas_need_service")
                svc_label = (body.get("service_label") or "").strip()
                if svc == "other" and not svc_label:
                    raise BizError("vas_other_label")
                prio = (body.get("priority") or "normal").strip()
                if prio not in self.VAS_PRIO:
                    prio = "normal"
                order = None
                if body.get("order_no"):
                    order = conn.execute("SELECT * FROM orders WHERE no=?",
                                         (str(body.get("order_no")).strip(),)).fetchone()
                    if not order:
                        raise BizError("order_missing")
                elif body.get("order_id"):
                    order = conn.execute("SELECT * FROM orders WHERE id=?", (int(body.get("order_id")),)).fetchone()
                cust_id = body.get("customer_id") or (order["customer_id"] if order else None)
                try:
                    qty = int(body.get("qty") or 0)
                except (TypeError, ValueError):
                    raise BizError("vas_qty_bad")
                if qty < 0:
                    raise BizError("vas_qty_bad")
                sku = (body.get("sku") or "").strip().upper()
                if sku and not conn.execute("SELECT 1 FROM products WHERE UPPER(sku)=?", (sku,)).fetchone():
                    raise BizError("product_not_found", sku=sku)
                no = doc_no(conn, "vas_orders", "no", "VAS-", 4)
                cur = conn.execute("""INSERT INTO vas_orders(no,order_id,asn_id,customer_id,service_type,
                                        service_label,target_type,target_ref,sku,qty,priority,status,note,
                                        created_by,created_at)
                                      VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,?)""",
                                   (no, order["id"] if order else None, body.get("asn_id") or None, cust_id, svc,
                                    svc_label or None,
                                    (body.get("target_type") or "sku").strip(),
                                    (body.get("target_ref") or "").strip(), sku, qty, prio,
                                    (body.get("note") or "").strip(), user["username"], now()))
                vid = getattr(cur, "lastrowid", None)
                if not vid:
                    vid = conn.execute("SELECT id FROM vas_orders WHERE no=?", (no,)).fetchone()["id"]
                # 加急工单顺带把关联订单也标成加急
                if order and prio != "normal":
                    conn.execute("UPDATE orders SET priority=? WHERE id=?", (prio, order["id"]))
                audit(conn, user, "vas", "vas", vid, "%s %s qty=%d" % (no, svc, qty))
                conn.commit()
                return self.send_json({"ok": True, "data": dict(self._vas_row(conn, vid)),
                                       "message": tr(self.lang(), "vas_created", no=no)}) or True

            m = re.match(r"^/api/wms/vas/(\d+)/(claim|done|cancel)$", path)
            if m:
                vid = int(m.group(1)); act = m.group(2)
                v = conn.execute("SELECT * FROM vas_orders WHERE id=?", (vid,)).fetchone()
                if not v:
                    raise BizError("vas_missing")
                if act == "claim":
                    if v["status"] not in ("pending", "working"):
                        raise BizError("vas_not_open", status=v["status"])
                    conn.execute("UPDATE vas_orders SET status='working', assignee=?, started_at=? WHERE id=?",
                                 (user["username"], now(), vid))
                    event = "claim"
                elif act == "done":
                    if v["status"] in ("done", "cancelled"):
                        raise BizError("vas_not_open", status=v["status"])
                    try:
                        dq = int(body.get("defect_qty") or 0)
                    except (TypeError, ValueError):
                        dq = 0
                    dq = max(0, dq)
                    if dq > 0:
                        use_sku = (body.get("sku") or v["sku"] or "").strip()
                        p = conn.execute("SELECT id FROM products WHERE UPPER(sku)=UPPER(?)",
                                         (use_sku,)).fetchone() if use_sku else None
                        if not p:
                            raise BizError("vas_defect_need_sku")
                        if use_sku and not v["sku"]:
                            conn.execute("UPDATE vas_orders SET sku=? WHERE id=?", (use_sku, vid))
                        # 能从良品库存扣就从哪来回哪去地扣掉；作业现场没给库位就只记台账（deducted=0）不假装扣过
                        from_loc = (body.get("from_location") or body.get("location")
                                    or v["location"] or "").strip()
                        # 增值服务只记作业与不良品台账，不动库存（用户口径：直接挂出库单，不扣库存）
                        if True:
                            conn.execute("""INSERT INTO defect_stock(product_id,qty,defect_type,source_no,note,
                                                    status,created_at,location,from_location,source_type,
                                                    created_by,deducted)
                                            VALUES(?,?,?,?,?,'open',?,?,?,?,?,0)""",
                                         (p["id"], dq, (body.get("defect_type") or "other").strip(), v["no"],
                                          (body.get("result_note") or "").strip(), now(),
                                          (body.get("defect_location") or "DEF-01").strip(), from_loc,
                                          "vas", user["username"]))
                    # 换包装（repack）完成后把该款在该库位的库存标成 REPACKED：
                    # 数量不动，只标状态，出库建单时会提示这批货是换过包装的
                    if (v["service_type"] or "") == "repack":
                        _rl = (body.get("location") or v["location"] or "").strip()
                        _rs = (body.get("sku") or v["sku"] or "").strip()
                        if _rl and _rs:
                            _rp = conn.execute("SELECT id FROM products WHERE UPPER(sku)=UPPER(?)",
                                               (_rs,)).fetchone()
                            if _rp:
                                conn.execute("""UPDATE stock SET status='REPACKED', updated_at=?
                                                 WHERE product_id=? AND location=?""",
                                             (now(), _rp["id"], _rl))
                    conn.execute("""UPDATE vas_orders SET status='done', result_note=?, defect_qty=?, defect_type=?,
                                      location=?, done_at=?, assignee=COALESCE(assignee,?) WHERE id=?""",
                                 ((body.get("result_note") or "").strip(), dq,
                                  (body.get("defect_type") or "").strip(), (body.get("location") or "").strip(),
                                  now(), user["username"], vid))
                    event = "done"
                else:
                    if user["role"] != "admin":
                        raise BizError("admin_only")
                    conn.execute("UPDATE vas_orders SET status='cancelled', done_at=? WHERE id=?",
                                 (now(), vid))
                    event = "cancel"
                audit(conn, user, "vas_" + event, "vas", vid, v["no"])
                conn.commit()
                return self.send_json({"ok": True, "data": dict(self._vas_row(conn, vid)),
                                       "message": tr(self.lang(), "vas_%s" % event, no=v["no"])}) or True
        finally:
            conn.close()

    def wms_qc_get(self, path, qs, user):
        if not path.startswith("/api/wms/qc") and not path.startswith("/api/wms/defects") \
           and not path.startswith("/api/wms/stocktakes"):
            return False
        conn = db()
        try:
            if path == "/api/wms/qc":
                rows = conn.execute("""
                    SELECT q.*, IFNULL(a.no,'') asn_no FROM qc_records q
                    LEFT JOIN asns a ON a.id=q.asn_id ORDER BY q.id DESC LIMIT 500""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/defects":
                rows = conn.execute("""
                    SELECT d.*, p.sku, p.name, p.color, p.size,
                           IFNULL(sup.name,'') supplier, IFNULL(l.no,'') lot_no
                    FROM defect_stock d
                    JOIN products p ON p.id=d.product_id
                    LEFT JOIN suppliers sup ON sup.id=d.supplier_id
                    LEFT JOIN lots l ON l.id=d.lot_id
                    WHERE d.qty>0 ORDER BY d.id DESC""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/stocktakes":
                rows = conn.execute("""
                    SELECT s.*, (SELECT COUNT(*) FROM stocktake_items i WHERE i.take_id=s.id) lines,
                      (SELECT COUNT(*) FROM stocktake_items i WHERE i.take_id=s.id AND i.counted_qty IS NOT NULL) counted,
                      (SELECT IFNULL(SUM(ABS(diff)),0) FROM stocktake_items i WHERE i.take_id=s.id) diff_qty
                    FROM stocktakes s ORDER BY s.id DESC""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            m = re.match(r"^/api/wms/stocktakes/(\d+)/variance$", path)
            if m:
                tid = int(m.group(1))
                t = conn.execute("SELECT * FROM stocktakes WHERE id=?", (tid,)).fetchone()
                if not t:
                    raise BizError("take_missing")
                items = conn.execute("""
                    SELECT i.*, p.sku, p.name, p.color, p.size
                    FROM stocktake_items i JOIN products p ON p.id=i.product_id
                    WHERE i.take_id=? AND i.counted_qty IS NOT NULL
                    ORDER BY ABS(IFNULL(i.diff,0)) DESC, p.sku""", (tid,)).fetchall()
                rows = []
                for r in items:
                    d = dict(r)
                    d["diff"] = d["counted_qty"] - d["system_qty"]
                    d["variance_pct"] = round(d["diff"] * 100.0 / d["system_qty"], 1) if d["system_qty"] else None
                    rows.append(d)
                total = conn.execute("SELECT COUNT(*) c FROM stocktake_items WHERE take_id=?", (tid,)).fetchone()["c"]
                counted = len(rows)
                diff_rows = [x for x in rows if x["diff"] != 0]
                gain = sum(x["diff"] for x in diff_rows if x["diff"] > 0)
                loss = -sum(x["diff"] for x in diff_rows if x["diff"] < 0)
                net = sum(x["diff"] for x in diff_rows)
                units = conn.execute("SELECT IFNULL(SUM(system_qty),0) s FROM stocktake_items WHERE take_id=?",
                                     (tid,)).fetchone()["s"]
                acc = round((1 - (abs(net) * 1.0 / units)) * 100, 2) if units else 100.0
                return self.send_json({"ok": True, "data": {
                    "id": tid, "no": t["no"], "type": t["type"], "scope": t["scope_location"],
                    "status": t["status"], "lines": total, "counted": counted,
                    "diff_lines": len(diff_rows), "gain": gain, "loss": loss, "net": net,
                    "accuracy": acc}, "items": rows}) or True

            m = re.match(r"^/api/wms/stocktakes/(\d+)$", path)
            if m:
                tid = int(m.group(1))
                t = conn.execute("SELECT * FROM stocktakes WHERE id=?", (tid,)).fetchone()
                if not t:
                    raise BizError("take_missing")
                items = conn.execute("""
                    SELECT i.*, p.sku, p.name, p.color, p.size, p.barcode
                    FROM stocktake_items i JOIN products p ON p.id=i.product_id
                    WHERE i.take_id=? ORDER BY i.location, p.sku""", (tid,)).fetchall()
                return self.send_json({"ok": True, "data": dict(t), "items": [dict(x) for x in items]}) or True
        finally:
            conn.close()

    # 不良品登记：一处写账，谁调用都走这里——良品库存扣减 + 不良台账落库，两件事同一事务
    DEF_TYPES = ("hole", "stain", "short_size", "color_diff", "loose_thread", "damaged", "other")

    def add_defect(self, conn, user, pid, sku, qty, defect_type, from_loc, defect_loc,
                   source_type="manual", source_no="", note="", lot_id=None, supplier_id=None,
                   deduct=True):
        if defect_loc and not conn.execute("SELECT 1 FROM locations WHERE code=?",
                                           (defect_loc,)).fetchone():
            conn.execute("INSERT INTO locations(code,description,description_en) VALUES(?,?,?)",
                         (defect_loc, "不良品暂存区", "Defect hold"))
        deducted = 0
        if deduct:
            avail = conn.execute("""SELECT IFNULL(qty,0) q FROM stock WHERE product_id=? AND location=?""",
                                 (pid, from_loc)).fetchone()
            avail = int(avail["q"] if avail else 0)
            if avail < qty:
                raise BizError("defect_no_stock", sku=sku, location=from_loc, have=avail, need=qty)
            move_stock(user, "outbound", sku, from_loc, qty, "", note or "不良品转出",
                       reference_no=source_no or "DEF-MANUAL", channel="defect", _conn=conn)
            deducted = 1
        conn.execute("""INSERT INTO defect_stock(product_id,qty,defect_type,source_no,note,status,
                                created_at,location,from_location,lot_id,supplier_id,source_type,
                                created_by,deducted)
                        VALUES(?,?,?,?,?,'open',?,?,?,?,?,?,?,?)""",
                     (pid, qty, defect_type, source_no, note, now(), defect_loc, from_loc,
                      lot_id, supplier_id, source_type, user["username"], deducted))
        return deducted

    def wms_qc_post(self, path, body, user):
        if not path.startswith("/api/wms/qc") and not path.startswith("/api/wms/defects") \
           and not path.startswith("/api/wms/stocktakes"):
            return False

        # 手工登记：换吊牌、开箱、拣货时发现不良，直接在这里扣良品、进不良位
        if path == "/api/wms/defects":
            sku = (body.get("sku") or "").strip()
            try:
                qty = int(body.get("qty") or 0)
            except (TypeError, ValueError):
                raise BizError("bad_request")
            from_loc = (body.get("from_location") or body.get("location") or "").strip()
            if not sku or qty <= 0 or not from_loc:
                raise BizError("bad_request")
            dt = (body.get("defect_type") or "other").strip()
            if dt not in self.DEF_TYPES:
                dt = "other"
            conn = db()
            try:
                p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'",
                                 (sku,)).fetchone()
                if not p:
                    raise BizError("product_not_found", sku=sku)
                dloc = (body.get("defect_location") or "").strip() or "DEF-01"
                lot_id = body.get("lot_id")
                sup_id = body.get("supplier_id")
                if lot_id in ("", None) or sup_id in ("", None):
                    # 没说批次就按这个库位里最早的一批挂上去，保证来源可追
                    lr = conn.execute("""SELECT l.id, l.supplier_id FROM stock_lots sl
                                         JOIN lots l ON l.id=sl.lot_id
                                         WHERE sl.product_id=? AND sl.location=? AND sl.qty>0
                                         ORDER BY IFNULL(l.arrived_date,'') LIMIT 1""",
                                      (p["id"], from_loc)).fetchone()
                    if lr:
                        lot_id = lot_id or lr["id"]
                        sup_id = sup_id or lr["supplier_id"]
                conn.execute("BEGIN")
                try:
                    self.add_defect(conn, user, p["id"], p["sku"], qty, dt, from_loc, dloc,
                                    source_type=(body.get("source_type") or "manual").strip(),
                                    source_no=(body.get("source_no") or "").strip(),
                                    note=(body.get("note") or "").strip(),
                                    lot_id=int(lot_id) if lot_id else None,
                                    supplier_id=int(sup_id) if sup_id else None)
                    audit(conn, user, "create", "defect", 0, "%s x%d @%s" % (p["sku"], qty, dloc))
                    conn.execute("COMMIT")
                except Exception:
                    try:
                        conn.execute("ROLLBACK")
                    except Exception:
                        pass
                    raise
                return self.send_json({"ok": True, "msg": tr(self.lang(), "defect_saved")}) or True
            finally:
                conn.close()

        if path == "/api/wms/qc":
            lines = [x for x in (body.get("lines") or []) if int(x.get("pass") or 0) + int(x.get("fail") or 0) > 0]
            if not lines:
                raise BizError("qc_need_lines")
            loc = (body.get("location") or "").strip()
            if not loc:
                raise BizError("need_location")
            conn = db()
            try:
                # 质检落记录 + 扣不良品库存必须同一事务：中途失败不能留下「半扣」
                conn.execute("BEGIN")
                no = doc_no(conn, "qc_records", "no", "QC-", 4)
                asn_id = body.get("asn_id") or None
                itype = (body.get("inspect_type") or "self").strip()
                aql = int(body.get("aql_sample") or 0)
                disp = (body.get("disposition") or "rework").strip()
                done = 0
                for i, ln in enumerate(lines):
                    p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'",
                                     ((ln.get("sku") or "").strip(),)).fetchone()
                    if not p:
                        raise BizError("product_not_found", sku=ln.get("sku"))
                    qpass = int(ln.get("pass") or 0)
                    qfail = int(ln.get("fail") or 0)
                    dno = no if i == 0 else "%s-%d" % (no, i + 1)
                    conn.execute("""INSERT INTO qc_records(no,asn_id,sku,qty_checked,qty_pass,qty_fail,defect_type,note,location,status,inspector,created_at,
                                              inspect_type,aql_sample,disposition)
                                    VALUES(?,?,?,?,?,?,?,?,?, 'passed', ?, ?,?,?,?)""",
                                 (dno, asn_id, p["sku"], qpass + qfail, qpass, qfail,
                                  (ln.get("defect_type") or "").strip(), (ln.get("note") or "").strip(),
                                  loc, user["username"], now(), itype, aql, disp))
                    if qfail > 0:
                        left = qfail
                        spots = [loc] + [r["location"] for r in conn.execute(
                            "SELECT location FROM stock WHERE product_id=? AND qty>0 AND location<>? ORDER BY qty DESC",
                            (p["id"], loc))]
                        for L in spots:
                            if left <= 0:
                                break
                            row = conn.execute("SELECT qty FROM stock WHERE product_id=? AND location=?",
                                               (p["id"], L)).fetchone()
                            have = row["qty"] if row else 0
                            take = min(left, have)
                            if take <= 0:
                                continue
                            move_stock(user, "outbound", p["sku"], L, take, "", "QC reject " + dno,
                                       reference_no=dno, channel="qc", _conn=conn)
                            left -= take
                        if left > 0:
                            raise BizError("insufficient", name=p["name"], loc=loc,
                                           have=qfail - left, unit=p["unit"], want=qfail)
                        conn.execute("""INSERT INTO defect_stock(product_id,qty,defect_type,source_no,note,
                                                status,created_at,disposition,location,source_type,
                                                created_by,deducted)
                                        VALUES(?,?,?,?,?, 'open', ?,?,?,?,?,0)""",
                                     (p["id"], qfail, (ln.get("defect_type") or "unspecified").strip(),
                                      dno, (ln.get("note") or "").strip(), now(), disp,
                                      "DEF-01", "qc", user["username"]))
                    done += qfail
                audit(conn, user, "qc", "qc", 0, "%s pass lines=%d fail=%d" % (no, len(lines), done))
                conn.commit()
                return self.send_json({"ok": True, "data": {"no": no, "fail": done}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        m = re.match(r"^/api/wms/defects/(\d+)/(scrap|restock)$", path)
        if m:
            did, act = int(m.group(1)), m.group(2)
            conn = db()
            try:
                d = conn.execute("SELECT * FROM defect_stock WHERE id=?", (did,)).fetchone()
                if not d or d["qty"] <= 0:
                    raise BizError("defect_missing")
                p = conn.execute("SELECT * FROM products WHERE id=?", (d["product_id"],)).fetchone()
                if act == "restock":
                    loc = (body.get("location") or "").strip()
                    if not loc:
                        raise BizError("need_location")
                    # 补货与状态更新同一事务：否则失败后重试会重复补货
                    conn.execute("BEGIN")
                    move_stock(user, "inbound", p["sku"], loc, d["qty"], "", "Restock from defect",
                               reference_no="DEF-%d" % did, channel="qc", _conn=conn)
                    conn.execute("UPDATE defect_stock SET qty=0, status='restocked' WHERE id=?", (did,))
                    audit(conn, user, "restock", "defect", did, "%s x%d" % (p["sku"], d["qty"]))
                else:
                    conn.execute("BEGIN")
                    conn.execute("UPDATE defect_stock SET qty=0, status='scrapped' WHERE id=?", (did,))
                    audit(conn, user, "scrap", "defect", did, "%s x%d" % (p["sku"], d["qty"]))
                conn.commit()
                return self.send_json({"ok": True}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        if path == "/api/wms/stocktakes":
            typ = (body.get("type") or "cycle").strip()
            loc = (body.get("location") or "").strip()
            if typ == "cycle" and not loc:
                raise BizError("need_location")
            conn = db()
            try:
                no = doc_no(conn, "stocktakes", "no", "ST-", 4)
                cur = conn.execute("""INSERT INTO stocktakes(no,type,scope_location,status,note,created_by,created_at)
                                      VALUES(?,?,?,'counting',?,?,?)""",
                                   (no, typ, loc, (body.get("note") or "").strip(), user["username"], now()))
                tid = cur.lastrowid
                if typ == "cycle":
                    rows = conn.execute("""SELECT st.product_id, st.location, st.qty FROM stock st
                                           WHERE st.location=? AND st.qty>0""", (loc,)).fetchall()
                else:
                    rows = conn.execute("SELECT product_id, location, qty FROM stock WHERE qty>0").fetchall()
                for r in rows:
                    conn.execute("""INSERT INTO stocktake_items(take_id,product_id,location,system_qty)
                                    VALUES(?,?,?,?)""", (tid, r["product_id"], r["location"], r["qty"]))
                conn.execute("UPDATE stocktakes SET total_lines=? WHERE id=?",
                             (len(rows), tid))
                audit(conn, user, "create", "stocktake", tid, "%s %s lines=%d" % (no, typ, len(rows)))
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": tid, "no": no, "lines": len(rows)}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/stocktakes/(\d+)/(count|submit|approve|cancel)$", path)
        if m:
            tid, act = int(m.group(1)), m.group(2)
            conn = db()
            try:
                t = conn.execute("SELECT * FROM stocktakes WHERE id=?", (tid,)).fetchone()
                if not t:
                    raise BizError("take_missing")
                if act == "count":
                    sku = (body.get("sku") or "").strip()
                    qty = int(body.get("qty") if body.get("qty") is not None else -1)
                    if not sku or qty < 0:
                        raise BizError("bad_request")
                    p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'", (sku,)).fetchone()
                    if not p:
                        raise BizError("product_not_found", sku=sku)
                    it = conn.execute("""SELECT * FROM stocktake_items WHERE take_id=? AND product_id=?
                                         ORDER BY id LIMIT 1""", (tid, p["id"])).fetchone()
                    if not it:
                        raise BizError("take_sku_missing", sku=sku)
                    reason = (body.get("reason") or "").strip()
                    conn.execute("""UPDATE stocktake_items SET counted_qty=?, diff=?-system_qty, counted_at=?,
                                    reason=COALESCE(NULLIF(?,''), reason) WHERE id=?""",
                                 (qty, qty, now(), reason, it["id"]))
                    audit(conn, user, "count", "stocktake", tid, "%s=%d" % (p["sku"], qty))
                    conn.commit()
                    return self.send_json({"ok": True, "data": {"system": it["system_qty"], "counted": qty,
                                                                "diff": qty - it["system_qty"]}}) or True
                if act == "submit":
                    conn.execute("UPDATE stocktakes SET status='review', submitted_at=? WHERE id=?", (now(), tid))
                    audit(conn, user, "submit", "stocktake", tid, t["no"])
                    conn.commit()
                    return self.send_json({"ok": True}) or True
                if act == "cancel":
                    conn.execute("UPDATE stocktakes SET status='cancelled', closed_at=? WHERE id=?", (now(), tid))
                    audit(conn, user, "cancel", "stocktake", tid, t["no"])
                    conn.commit()
                    return self.send_json({"ok": True}) or True
                # approve
                fixed = 0
                # 盘点调账：一次事务；流水写带符号的差异，方向不能丢，否则日后无法用流水反算库存
                conn.execute("BEGIN")
                for it in conn.execute("SELECT * FROM stocktake_items WHERE take_id=?", (tid,)).fetchall():
                    if it["counted_qty"] is None:
                        continue
                    if it["diff"] == 0:
                        continue
                    before = int(it["system_qty"] or 0)
                    conn.execute("UPDATE stock SET qty=?, updated_at=? WHERE product_id=? AND location=?",
                                 (it["counted_qty"], now(), it["product_id"], it["location"]))
                    apply_stock_delta(conn, it["product_id"], it["location"],
                                      int(it["counted_qty"]) - before)
                    conn.execute("""INSERT INTO movements(type,product_id,location,qty,batch,operator_id,reference_no,remark,channel,created_at)
                                    VALUES('adjust',?,?,?,?,?,?,?,?,?)""",
                                 (it["product_id"], it["location"], int(it["diff"]), "stocktake",
                                  user["user_id"], t["no"], "Stocktake variance %+d" % it["diff"], "stocktake", now()))
                    fixed += 1
                conn.execute("UPDATE stocktakes SET status='closed', closed_at=? WHERE id=?", (now(), tid))
                audit(conn, user, "approve", "stocktake", tid, "%s fixed=%d" % (t["no"], fixed))
                conn.commit()
                return self.send_json({"ok": True, "data": {"fixed": fixed}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()
        return True

    # ================= V4: carton / lot / fulfillment =================
    V4_CARTON_TYPES = ("full", "original", "split", "loose", "mixed")
    V4_FULFILL_STATES = ("ORDERED", "ALLOCATED", "PICKED", "SHIPPED", "SHORT")

    def _v4_product(self, conn, sku, pid):
        if pid:
            try:
                return conn.execute(
                    "SELECT * FROM products WHERE id=? AND status='active'", (int(pid),)).fetchone()
            except (TypeError, ValueError):
                return None
        if sku:
            return conn.execute(
                "SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'",
                (str(sku).strip(),)).fetchone()
        return None

    def _v4_carton_items(self, conn, cid):
        rows = []
        for r in conn.execute("""SELECT ci.*, p.sku, p.name, p.color AS p_color, p.size AS p_size,
                                        p.unit
                                 FROM carton_items ci
                                 LEFT JOIN products p ON p.id=ci.product_id
                                 WHERE ci.carton_id=? ORDER BY p.sku, ci.color, ci.size""", (cid,)):
            d = dict(r)
            d["color"] = d.get("color") or d.get("p_color") or ""
            d["size"] = d.get("size") or d.get("p_size") or ""
            d["remaining_qty"] = max(0, (d.get("original_qty") or 0)
                                     - (d.get("reserved_qty") or 0)
                                     - (d.get("picked_qty") or 0)
                                     - (d.get("shipped_qty") or 0))
            rows.append(d)
        return rows

    def _v4_carton_row(self, conn, cid):
        c = conn.execute("""SELECT c.*, s.name AS supplier_name, l.no AS lot_no,
                                   a.no AS asn_no
                            FROM cartons c
                            LEFT JOIN suppliers s ON s.id=c.supplier_id
                            LEFT JOIN lots l ON l.id=c.lot_id
                            LEFT JOIN asns a ON a.id=c.asn_id
                            WHERE c.id=?""", (cid,)).fetchone()
        if not c:
            return None
        d = dict(c)
        d["items"] = self._v4_carton_items(conn, cid)
        return d

    def _v4_recompute(self, conn, oid, ts):
        """Recompute order line/order fulfillment from v4_allocations.

        remaining = ordered - shipped (shortage never closes the line; reissue stays open).
        Status vocabulary: ORDERED / ALLOCATED / PICKED / SHIPPED.
        """
        oi_rows = conn.execute("SELECT * FROM order_items WHERE order_id=?", (oid,)).fetchall()
        for oi in oi_rows:
            agg = conn.execute("""SELECT
                COALESCE(SUM(CASE WHEN status IN ('allocated','picked') THEN qty ELSE 0 END),0) AS open_alloc,
                COALESCE(SUM(CASE WHEN status='picked' THEN qty ELSE 0 END),0) AS picked,
                COALESCE(SUM(CASE WHEN status='shipped' THEN qty ELSE 0 END),0) AS shipped
                FROM v4_allocations WHERE order_item_id=?""", (oi["id"],)).fetchone()
            shipped = max(int(agg["shipped"] or 0), int(oi["shipped_qty"] or 0))
            ordered = int(oi["qty"] or 0)
            remaining = max(0, ordered - shipped)
            allocated = int(agg["open_alloc"] or 0)
            picked = int(agg["picked"] or 0)
            if ordered > 0 and remaining <= 0:
                fstatus = "SHIPPED"
            elif picked > 0 or shipped > 0:
                fstatus = "PICKED"
            elif allocated > 0:
                fstatus = "ALLOCATED"
            else:
                fstatus = "ORDERED"
            conn.execute("""UPDATE order_items SET allocated_qty=?, picked_qty=?, shipped_qty=?,
                remaining_qty=?, fulfill_status=? WHERE id=?""",
                (allocated, picked, shipped, remaining, fstatus, oi["id"]))
        tot_ordered = sum(int(r["qty"] or 0) for r in oi_rows)
        tot_shipped = sum(max(int(r["shipped_qty"] or 0),
                              int(conn.execute("""SELECT COALESCE(SUM(qty),0) FROM v4_allocations
                                                  WHERE order_item_id=? AND status='shipped'""",
                                               (r["id"],)).fetchone()[0] or 0)) for r in oi_rows)
        tot_rem = max(0, tot_ordered - tot_shipped)
        tot_short = sum(int(r["short_qty"] or 0) for r in oi_rows)
        if tot_ordered > 0 and tot_rem <= 0:
            ostatus, closed = "SHIPPED", ts
        elif any(int(r["picked_qty"] or 0) > 0 or int(r["shipped_qty"] or 0) > 0 for r in oi_rows):
            ostatus, closed = "PICKED", None
        elif any(int(r["allocated_qty"] or 0) > 0 for r in oi_rows):
            ostatus, closed = "ALLOCATED", None
        else:
            ostatus, closed = "ORDERED", None
        conn.execute("UPDATE orders SET fulfill_status=?, short_qty=?, closed_at=? WHERE id=?",
                     (ostatus, tot_short, closed, oid))

    def wms_v4_get(self, path, qs):
        if not path.startswith("/api/wms/v4/"):
            return False
        user = self.require_login()
        if not user:
            return True
        conn = db()
        try:
            # ---- carton list / detail ----
            if path == "/api/wms/v4/cartons":
                sql = """SELECT c.*, s.name AS supplier_name, l.no AS lot_no, a.no AS asn_no
                         FROM cartons c
                         LEFT JOIN suppliers s ON s.id=c.supplier_id
                         LEFT JOIN lots l ON l.id=c.lot_id
                         LEFT JOIN asns a ON a.id=c.asn_id WHERE 1=1"""
                args = []
                for key, col in (("supplier_id", "c.supplier_id"), ("lot_id", "c.lot_id"),
                                 ("asn_id", "c.asn_id"), ("status", "c.status"),
                                 ("carton_type", "c.carton_type")):
                    val = (qs.get(key) or [""])[0].strip()
                    if val:
                        sql += " AND " + col + "=?"
                        args.append(val)
                box = (qs.get("supplier_box_no") or [""])[0].strip()
                if box:
                    sql += " AND UPPER(c.supplier_box_no)=UPPER(?)"
                    args.append(box)
                # 出库按箱看货：按 SKU / 库位 / 柜号筛，只留有货的箱
                sku = (qs.get("sku") or [""])[0].strip()
                if sku:
                    sql += """ AND EXISTS (SELECT 1 FROM carton_items ci JOIN products p ON p.id=ci.product_id
                                           WHERE ci.carton_id=c.id AND p.sku LIKE ?)"""
                    args.append("%" + sku + "%")
                loc = (qs.get("location") or [""])[0].strip()
                if loc:
                    sql += """ AND EXISTS (SELECT 1 FROM carton_items ci WHERE ci.carton_id=c.id
                                           AND IFNULL(ci.location,'')=?)"""
                    args.append(loc)
                cno = (qs.get("container_no") or [""])[0].strip()
                if cno:
                    sql += """ AND EXISTS (SELECT 1 FROM asns a2 WHERE a2.id=c.asn_id
                                           AND UPPER(IFNULL(a2.container_no,''))=UPPER(?))"""
                    args.append(cno)
                if (qs.get("available_only") or [""])[0] in ("1", "true"):
                    sql += """ AND EXISTS (SELECT 1 FROM carton_items ci WHERE ci.carton_id=c.id
                                           AND ci.qty - IFNULL(ci.reserved_qty,0) - IFNULL(ci.picked_qty,0)
                                               - IFNULL(ci.shipped_qty,0) > 0)"""
                q = (qs.get("q") or [""])[0].strip()
                if q:
                    sql += " AND (UPPER(c.supplier_box_no) LIKE UPPER(?) OR UPPER(c.barcode) LIKE UPPER(?))"
                    args += ["%" + q + "%", "%" + q + "%"]
                sql += " ORDER BY c.id DESC LIMIT 500"
                out = []
                for r in conn.execute(sql, args):
                    d = dict(r)
                    d["items"] = self._v4_carton_items(conn, d["id"])
                    out.append(d)
                return self.send_json({"ok": True, "data": out}) or True

            m = re.match(r"^/api/wms/v4/cartons/(\d+)$", path)
            if m:
                d = self._v4_carton_row(conn, int(m.group(1)))
                if not d:
                    return self.send_json({"ok": False, "error": "Carton not found."}, 404)
                return self.send_json({"ok": True, "data": d}) or True

            # ---- order fulfillment rollup ----
            m = re.match(r"^/api/wms/v4/orders/(\d+)/fulfillment$", path)
            if m:
                oid = int(m.group(1))
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                if not o:
                    return self.send_json({"ok": False, "error": "Order not found."}, 404)
                items = []
                tot = {"ordered": 0, "allocated": 0, "picked": 0, "shipped": 0,
                       "remaining": 0, "short": 0}
                for r in conn.execute("""SELECT oi.*, p.sku, p.name, p.unit
                                          FROM order_items oi
                                          LEFT JOIN products p ON p.id=oi.product_id
                                          WHERE oi.order_id=? ORDER BY oi.id""", (oid,)):
                    d = dict(r)
                    ordered = int(d.get("qty") or 0)
                    allocated = int(d.get("allocated_qty") or 0)
                    picked = int(d.get("picked_qty") or 0)
                    shipped = int(d.get("shipped_qty") or 0)
                    remaining = int(d.get("remaining_qty") or (ordered - shipped))
                    short = int(d.get("short_qty") or 0)
                    d.update({"ordered": ordered, "allocated": allocated, "picked": picked,
                              "shipped": shipped, "remaining": remaining, "short": short})
                    for k, v in (("ordered", ordered), ("allocated", allocated), ("picked", picked),
                                 ("shipped", shipped), ("remaining", remaining), ("short", short)):
                        tot[k] += v
                    items.append(d)
                computed = "ORDERED"
                if o["voided_at"]:
                    computed = "VOIDED"
                elif tot["shipped"] >= tot["ordered"] and tot["ordered"] > 0:
                    computed = "SHIPPED"
                elif tot["picked"] > 0:
                    computed = "PICKED"
                elif tot["allocated"] > 0:
                    computed = "ALLOCATED"
                return self.send_json({"ok": True, "data": {
                    "order": dict(o), "items": items, "totals": tot,
                    "computed_status": computed,
                    "open_for_reissue": tot["remaining"] > 0 and not o["voided_at"]}}) or True

            # ---- open orders for auto-match / reissue ----
            if path == "/api/wms/v4/orders":
                sql = """SELECT o.*, c.name AS customer_name,
                                (SELECT COALESCE(SUM(oi.qty),0) FROM order_items oi WHERE oi.order_id=o.id) AS ordered_qty,
                                (SELECT COALESCE(SUM(oi.shipped_qty),0) FROM order_items oi WHERE oi.order_id=o.id) AS shipped_qty,
                                (SELECT COALESCE(SUM(oi.remaining_qty),0) FROM order_items oi WHERE oi.order_id=o.id) AS remaining_qty,
                                (SELECT COALESCE(SUM(oi.short_qty),0) FROM order_items oi WHERE oi.order_id=o.id) AS short_qty
                         FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
                         WHERE COALESCE(o.voided_at,'')='' """
                args = []
                for key, col in (("customer_id", "o.customer_id"), ("po_no", "o.po_no"),
                                 ("pt_no", "o.pt_no"), ("container_no", "o.container_no"),
                                 ("control_by", "o.control_by"), ("fulfill_status", "o.fulfill_status")):
                    val = (qs.get(key) or [""])[0].strip()
                    if val:
                        sql += " AND UPPER(" + col + ")=UPPER(?)"
                        args.append(val)
                if (qs.get("open") or [""])[0] in ("1", "true", "yes"):
                    # 剩余量口径：remaining_qty 为 0 的老单，还要看 qty-shipped_qty，
                    # 否则「只看未完成」会把所有未发完的单一起过滤掉。
                    sql += (" AND EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id=o.id"
                            " AND (COALESCE(oi.remaining_qty,0) > 0"
                            " OR COALESCE(oi.qty,0) - COALESCE(oi.shipped_qty,0) > 0))")
                sql += " ORDER BY o.id DESC LIMIT 500"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            # ---- carton-level availability ledger ----
            if path == "/api/wms/v4/availability":
                sql = """SELECT ci.id AS carton_item_id, ci.carton_id, c.supplier_box_no, c.carton_type, c.original_box_no,
                                c.lot_id, c.supplier, c.asn_id, c.status AS carton_status,
                                ci.product_id, p.sku, p.name, ci.color, ci.size, ci.location,
                                ci.original_qty, ci.reserved_qty, ci.picked_qty, ci.shipped_qty,
                                (ci.original_qty - COALESCE(ci.shipped_qty,0)) AS on_hand,
                                (COALESCE(ci.reserved_qty,0) + COALESCE(ci.picked_qty,0)) AS allocated,
                                COALESCE(ci.picked_qty,0) AS picked,
                                (ci.original_qty - COALESCE(ci.shipped_qty,0)
                                 - COALESCE(ci.reserved_qty,0) - COALESCE(ci.picked_qty,0)) AS available
                         FROM carton_items ci
                         JOIN cartons c ON c.id=ci.carton_id
                         LEFT JOIN products p ON p.id=ci.product_id
                         WHERE 1=1"""
                args = []
                for key, col in (("lot_id", "ci.lot_id"), ("supplier", "c.supplier"),
                                 ("carton_id", "ci.carton_id"), ("location", "ci.location"),
                                 ("product_id", "ci.product_id")):
                    val = (qs.get(key) or [""])[0].strip()
                    if val:
                        sql += " AND " + col + "=?"
                        args.append(val)
                for key, col in (("color", "ci.color"), ("size", "ci.size")):
                    val = (qs.get(key) or [""])[0].strip()
                    if val:
                        sql += " AND UPPER(COALESCE(" + col + ",''))=UPPER(?)"
                        args.append(val)
                sku = (qs.get("sku") or [""])[0].strip()
                if sku:
                    sql += " AND UPPER(p.sku)=UPPER(?)"
                    args.append(sku)
                sql += " ORDER BY c.supplier_box_no, p.sku, ci.color, ci.size LIMIT 1000"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            # ---- Power BI aligned reports (read-only) ----
            # Date range: ?from=YYYY-MM-DD&to=YYYY-MM-DD applied to the given column.
            def _v4_date(col):
                where, a = "", []
                dfrom = (qs.get("from") or [""])[0].strip()
                dto = (qs.get("to") or [""])[0].strip()
                if dfrom:
                    where += " AND " + col + " >= ?"
                    a.append(dfrom + " 00:00:00")
                if dto:
                    where += " AND " + col + " <= ?"
                    a.append(dto + " 23:59:59")
                return where, a

            rep = re.match(r"^/api/wms/v4/reports/([a-z_]+)$", path)
            if rep:
                name = rep.group(1)
                reports = {
                    "order_summary": {
                        "columns": ["ORDER_NO", "CUSTOMER", "PO_NO", "PT_NO", "CONTAINER_NO",
                                    "CONTROL_BY", "ORDER_DATE", "DUE_DATE", "SHIP_DATE", "STATUS",
                                    "FULFILL_STATUS", "ORDERED_QTY", "ALLOCATED_QTY", "PICKED_QTY",
                                    "SHIPPED_QTY", "REMAINING_QTY", "SHORT_QTY"],
                        "sql": """SELECT o.no AS order_no, MAX(c.name) AS customer, o.po_no, o.pt_no,
                                         o.container_no, o.control_by, o.created_at AS order_date,
                                         o.due_date, o.ship_date, o.status, o.fulfill_status,
                                         COALESCE(SUM(oi.qty),0) AS ordered_qty,
                                         COALESCE(SUM(oi.allocated_qty),0) AS allocated_qty,
                                         COALESCE(SUM(oi.picked_qty),0) AS picked_qty,
                                         COALESCE(SUM(oi.shipped_qty),0) AS shipped_qty,
                                         COALESCE(SUM(COALESCE(oi.remaining_qty, oi.qty-oi.shipped_qty)),0) AS remaining_qty,
                                         COALESCE(SUM(COALESCE(oi.short_qty,0)),0) AS short_qty
                                  FROM orders o
                                  LEFT JOIN customers c ON c.id=o.customer_id
                                  LEFT JOIN order_items oi ON oi.order_id=o.id
                                  WHERE COALESCE(o.voided_at,'')='' {d}
                                  GROUP BY o.id ORDER BY o.id DESC LIMIT 5000""",
                        "datecol": "o.created_at",
                    },
                    "style_detail": {
                        "columns": ["SKU", "STYLE_NAME", "COLOR", "ORDERED_QTY",
                                    "ALLOCATED_QTY", "PICKED_QTY", "SHIPPED_QTY", "REMAINING_QTY", "SHORT_QTY"],
                        "sql": """SELECT p.sku, MAX(p.name) AS style_name,
                                         COALESCE(NULLIF(oi.want_color,''), p.color) AS color,
                                         COALESCE(SUM(oi.qty),0) AS ordered_qty,
                                         COALESCE(SUM(oi.allocated_qty),0) AS allocated_qty,
                                         COALESCE(SUM(oi.picked_qty),0) AS picked_qty,
                                         COALESCE(SUM(oi.shipped_qty),0) AS shipped_qty,
                                         COALESCE(SUM(COALESCE(oi.remaining_qty, oi.qty-oi.shipped_qty)),0) AS remaining_qty,
                                         COALESCE(SUM(COALESCE(oi.short_qty,0)),0) AS short_qty
                                  FROM order_items oi
                                  JOIN orders o ON o.id=oi.order_id
                                  LEFT JOIN products p ON p.id=oi.product_id
                                  WHERE COALESCE(o.voided_at,'')='' {d}
                                  GROUP BY p.sku,
                                           COALESCE(NULLIF(oi.want_color,''), p.color)
                                  ORDER BY p.sku,
                                           COALESCE(NULLIF(oi.want_color,''), p.color) LIMIT 5000""",
                        "datecol": "o.created_at",
                    },
                    "box_detail": {
                        "columns": ["SUPPLIER_BOX_NO", "BARCODE", "CARTON_TYPE", "ORIGINAL_BOX_NO",
                                    "PARENT_CARTON_ID", "SUPPLIER", "LOT_NO", "ASN_NO", "LOCATION",
                                    "CARTON_STATUS", "QTY", "SHIPPED_QTY", "REMAINING_QTY"],
                        "sql": """SELECT c.supplier_box_no, c.barcode, c.carton_type, c.original_box_no,
                                         c.parent_carton_id, c.supplier, MAX(l.no) AS lot_no, MAX(a.no) AS asn_no,
                                         GROUP_CONCAT(DISTINCT ci.location) AS location, c.status AS carton_status,
                                         COALESCE(SUM(ci.original_qty),0) AS qty,
                                         COALESCE(SUM(ci.shipped_qty),0) AS shipped_qty,
                                         COALESCE(SUM(ci.original_qty-COALESCE(ci.shipped_qty,0)),0) AS remaining_qty
                                  FROM cartons c
                                  LEFT JOIN lots l ON l.id=c.lot_id
                                  LEFT JOIN asns a ON a.id=c.asn_id
                                  LEFT JOIN carton_items ci ON ci.carton_id=c.id
                                  WHERE 1=1 {d}
                                  GROUP BY c.id ORDER BY c.id DESC LIMIT 5000""",
                        "datecol": "c.created_at",
                    },
                    "shipment_summary": {
                        "columns": ["SHIPMENT_NO", "CUSTOMER", "SHIP_DATE", "CARRIER", "DOC_NO",
                                    "CONTAINER_NO", "SEAL_NO", "STATUS", "LINE_COUNT", "CARTON_COUNT",
                                    "TOTAL_QTY", "SHORT_QTY"],
                        "sql": """SELECT sh.no AS shipment_no, MAX(c.name) AS customer, sh.ship_date, sh.carrier,
                                         sh.doc_no, sh.container_no, sh.seal_no, sh.status,
                                         COUNT(si.id) AS line_count,
                                         COUNT(DISTINCT si.carton_id) AS carton_count,
                                         COALESCE(SUM(si.shipped_qty),0) AS total_qty,
                                         COALESCE(sh.short_qty,0) AS short_qty
                                  FROM shipments sh
                                  LEFT JOIN customers c ON c.id=sh.customer_id
                                  LEFT JOIN shipment_items si ON si.shipment_id=sh.id
                                  WHERE COALESCE(sh.cancelled_at,'')='' {d}
                                  GROUP BY sh.id ORDER BY sh.id DESC LIMIT 5000""",
                        "datecol": "sh.created_at",
                    },
                    "shipment_detail": {
                        "columns": ["SHIPMENT_NO", "ORDER_NO", "PO_NO", "PT_NO", "CONTAINER_NO",
                                    "SKU", "STYLE_NAME", "COLOR", "SHIPPED_QTY",
                                    "LOT_ID", "SUPPLIER", "CARTON_ID", "LOCATION"],
                        "sql": """SELECT sh.no AS shipment_no, o.no AS order_no, si.po_no, si.pt_no,
                                         si.container_no, p.sku, p.name AS style_name, si.color,
                                         si.shipped_qty, si.lot_id, si.supplier, si.carton_id, si.location
                                  FROM shipment_items si
                                  JOIN shipments sh ON sh.id=si.shipment_id
                                  LEFT JOIN orders o ON o.id=si.order_id
                                  LEFT JOIN products p ON p.id=si.product_id
                                  WHERE COALESCE(sh.cancelled_at,'')='' {d}
                                  ORDER BY sh.id DESC, si.id LIMIT 10000""",
                        "datecol": "sh.created_at",
                    },
                    "inventory_lot": {
                        "columns": ["LOT_NO", "SUPPLIER", "ASN_NO", "SUPPLIER_BOX_NO", "BARCODE",
                                    "SKU", "STYLE_NAME", "COLOR", "LOCATION",
                                    "ON_HAND", "ALLOCATED", "PICKED", "AVAILABLE"],
                        "sql": """SELECT l.no AS lot_no, c.supplier, a.no AS asn_no, c.supplier_box_no,
                                         c.barcode, p.sku, p.name AS style_name, ci.color, ci.location,
                                         (ci.original_qty-COALESCE(ci.shipped_qty,0)) AS on_hand,
                                         (COALESCE(ci.reserved_qty,0)+COALESCE(ci.picked_qty,0)) AS allocated,
                                         COALESCE(ci.picked_qty,0) AS picked,
                                         (ci.original_qty-COALESCE(ci.shipped_qty,0)
                                          -COALESCE(ci.reserved_qty,0)-COALESCE(ci.picked_qty,0)) AS available
                                  FROM carton_items ci
                                  JOIN cartons c ON c.id=ci.carton_id
                                  LEFT JOIN lots l ON l.id=c.lot_id
                                  LEFT JOIN asns a ON a.id=c.asn_id
                                  LEFT JOIN products p ON p.id=ci.product_id
                                  WHERE 1=1 {d}
                                  ORDER BY c.supplier_box_no, p.sku, ci.color, ci.size LIMIT 10000""",
                        "datecol": "c.created_at",
                    },
                }
                if name not in reports:
                    return self.send_json({"ok": False, "error": "Unknown report: " + name}, 404)
                cfg = reports[name]
                dwhere, dargs = _v4_date(cfg["datecol"])
                rows = [dict(r) for r in conn.execute(cfg["sql"].format(d=dwhere), dargs)]
                return self.send_json({"ok": True, "report": name, "columns": cfg["columns"],
                                       "count": len(rows), "data": rows}) or True

            # ---- allocation ledger for one order ----
            m = re.match(r"^/api/wms/v4/orders/(\d+)/allocations$", path)
            if m:
                oid = int(m.group(1))
                rows = conn.execute("""SELECT a.*, p.sku, p.name AS style_name,
                                              c.supplier_box_no, c.supplier, c.original_box_no,
                                              l.no AS lot_no, oi.qty AS ordered_qty,
                                              oi.remaining_qty, oi.fulfill_status AS line_status
                                       FROM v4_allocations a
                                       LEFT JOIN products p ON p.id=a.product_id
                                       LEFT JOIN cartons c ON c.id=a.carton_id
                                       LEFT JOIN lots l ON l.id=a.lot_id
                                       LEFT JOIN order_items oi ON oi.id=a.order_item_id
                                       WHERE a.order_id=? ORDER BY a.id""", (oid,)).fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            # ---- value-added service list ----
            if path == "/api/wms/v4/vas":
                sql = """SELECT v.*, o.no AS order_no, p.sku AS line_sku
                         FROM vas_orders v
                         LEFT JOIN orders o ON o.id=v.order_id
                         LEFT JOIN order_items oi ON oi.id=v.order_item_id
                         LEFT JOIN products p ON p.id=oi.product_id
                         WHERE 1=1"""
                args = []
                for key, col in (("order_id", "v.order_id"), ("status", "v.status"),
                                 ("service_type", "v.service_type"), ("carton_id", "v.carton_id")):
                    val = (qs.get(key) or [""])[0].strip()
                    if val:
                        sql += " AND " + col + "=?"
                        args.append(val)
                sql += " ORDER BY v.id DESC LIMIT 500"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            return False
        finally:
            conn.close()

    def wms_v4_post(self, path):
        if not path.startswith("/api/wms/v4/"):
            return False
        user = self.require_login()
        if not user:
            return True
        b = self.body_json() or {}
        conn = db()
        try:
            # ---- register a supplier carton ----
            if path == "/api/wms/v4/cartons":
                sbn = (b.get("supplier_box_no") or "").strip()
                ctype = (b.get("carton_type") or "full").strip()
                if ctype not in self.V4_CARTON_TYPES:
                    return self.send_json({"ok": False, "error": "Invalid carton type."}, 400)
                if not sbn:
                    return self.send_json({"ok": False, "error": "Supplier box number is required."}, 400)
                if conn.execute("SELECT 1 FROM cartons WHERE UPPER(supplier_box_no)=UPPER(?) AND COALESCE(supplier_box_no,'')<>''",
                                 (sbn,)).fetchone():
                    return self.send_json({"ok": False, "error": "Supplier box number already exists: " + sbn}, 409)
                if conn.execute("SELECT 1 FROM cartons WHERE UPPER(barcode)=UPPER(?)", (sbn,)).fetchone():
                    return self.send_json({"ok": False, "error": "Barcode already exists: " + sbn}, 409)

                items = b.get("items") or []
                if not items:
                    return self.send_json({"ok": False, "error": "At least one carton line is required."}, 400)

                supplier_id = b.get("supplier_id") or None
                lot_id = b.get("lot_id") or None
                asn_id = b.get("asn_id") or None
                if asn_id and not lot_id:
                    lr = conn.execute("SELECT id FROM lots WHERE asn_id=? ORDER BY id LIMIT 1", (asn_id,)).fetchone()
                    if lr:
                        lot_id = lr["id"]
                if not supplier_id and lot_id:
                    lr = conn.execute("SELECT supplier_id FROM lots WHERE id=?", (lot_id,)).fetchone()
                    if lr and lr["supplier_id"]:
                        supplier_id = lr["supplier_id"]
                # 只给了供应商名字也要落到供应商档案：库存查询、报表、结算都按 supplier_id 归集，
                # 只存字符串的话这三个地方都看不到供应商。
                sup_name = (b.get("supplier") or "").strip()
                if not supplier_id and sup_name:
                    sr = conn.execute("SELECT id FROM suppliers WHERE UPPER(name)=UPPER(?)",
                                      (sup_name,)).fetchone()
                    if sr:
                        supplier_id = sr["id"]
                    else:
                        n_sup = conn.execute("SELECT COUNT(*) c FROM suppliers").fetchone()["c"] + 1
                        code = "SUP-%04d" % n_sup
                        while conn.execute("SELECT 1 FROM suppliers WHERE code=?", (code,)).fetchone():
                            n_sup += 1
                            code = "SUP-%04d" % n_sup
                        cs = conn.execute("""INSERT INTO suppliers(code,name,remark,created_at)
                                              VALUES(?,?,?,?)""", (code, sup_name, "由箱号登记自动建档", now()))
                        supplier_id = cs.lastrowid

                merged = {}
                for it in items:
                    qty = int(it.get("qty") or 0)
                    if qty <= 0:
                        continue
                    p = self._v4_product(conn, it.get("sku"), it.get("product_id"))
                    if not p:
                        return self.send_json({"ok": False, "error": "Product not found: " + str(it.get("sku") or it.get("product_id"))}, 400)
                    color = str(it.get("color") or p["color"] or "").strip()
                    size = str(it.get("size") or p["size"] or "").strip()
                    key = (p["id"], color, size)
                    if key in merged:
                        merged[key]["qty"] += qty
                    else:
                        merged[key] = {"product_id": p["id"], "color": color, "size": size,
                                       "qty": qty,
                                       "units_per_carton": int(it.get("units_per_carton") or 0),
                                       "location": (it.get("location") or b.get("location") or "").strip(),
                                       "asn_item_id": it.get("asn_item_id") or None}
                if not merged:
                    return self.send_json({"ok": False, "error": "No valid carton lines."}, 400)

                total = sum(v["qty"] for v in merged.values())
                cur = conn.execute("""INSERT INTO cartons
                    (barcode, supplier_box_no, carton_type, remaining_qty, gw, nw, length, width, height, volume,
                     pallet_no, asn_id, lot_id, supplier, supplier_id, status, created_by, created_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (sbn, sbn, ctype, total,
                     float(b.get("gw") or 0), float(b.get("nw") or 0),
                     float(b.get("length") or 0), float(b.get("width") or 0), float(b.get("height") or 0),
                     float(b.get("volume") or 0), (b.get("pallet_no") or "").strip() or None,
                     asn_id, lot_id, (b.get("supplier") or "").strip() or None, supplier_id,
                     "open", user.get("username") or "", now()))
                cid = cur.lastrowid
                for v in merged.values():
                    conn.execute("""INSERT INTO carton_items
                        (carton_id, product_id, lot_id, asn_item_id, location, color, size,
                         original_qty, reserved_qty, picked_qty, shipped_qty)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                        (cid, v["product_id"], lot_id, v["asn_item_id"], v["location"],
                         v["color"], v["size"], v["qty"], 0, 0, 0))
                # 同一批货只能记一次账：挂在 ASN 上的箱，库存由 ASN 释放/上架写入；
                # 独立登记的箱（没有 ASN）在这里就写核心库存账，保证箱台账与库存表同一口径。
                if not asn_id:
                    # 没有批次就当场建一个：批次是库存的归属维度（供应商 + 到货日），
                    # 不建批次的话库存查询看不到供应商和到货日，报表也串不起来。
                    if not lot_id:
                        new_lot_no = (b.get("lot_no") or "").strip() or ("LOT-" + sbn)
                        lr = conn.execute("SELECT id FROM lots WHERE UPPER(no)=UPPER(?)",
                                          (new_lot_no,)).fetchone()
                        if lr:
                            lot_id = lr["id"]
                        else:
                            cur_lot = conn.execute("""INSERT INTO lots(no,supplier_id,invoice_no,
                                                        arrived_date,container_no,created_by,created_at)
                                                      VALUES(?,?,?,?,?,?,?)""",
                                                   (new_lot_no, supplier_id,
                                                    (b.get("invoice_no") or "").strip() or None,
                                                    (b.get("arrived_date") or now())[:10],
                                                    (b.get("container_no") or "").strip() or None,
                                                    user.get("username") or "", now()))
                            lot_id = cur_lot.lastrowid
                            conn.execute("UPDATE cartons SET lot_id=? WHERE id=?", (lot_id, cid))
                            conn.execute("UPDATE carton_items SET lot_id=? WHERE carton_id=?",
                                         (lot_id, cid))
                    lot_no = ""
                    if lot_id:
                        lr_no = conn.execute("SELECT no FROM lots WHERE id=?", (lot_id,)).fetchone()
                        lot_no = (lr_no["no"] if lr_no else "") or ""
                    for v in merged.values():
                        p2 = conn.execute("SELECT sku FROM products WHERE id=?",
                                          (v["product_id"],)).fetchone()
                        loc2 = v["location"] or (b.get("location") or "").strip()
                        if not p2 or not loc2:
                            continue
                        move_stock(user, "inbound", p2["sku"], loc2, v["qty"], lot_no,
                                   "Carton " + sbn, reference_no=sbn, channel="carton",
                                   _conn=conn, lot_id=lot_id)
                conn.commit()
                return self.send_json({"ok": True, "data": self._v4_carton_row(conn, cid)}) or True

            # ---- order document header: PO / PT# / container / CONTROL# (partial update) ----
            m = re.match(r"^/api/wms/v4/orders/(\d+)/header$", path)
            if m:
                oid = int(m.group(1))
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                if not o:
                    return self.send_json({"ok": False, "error": "Order not found."}, 404)
                # Only these document fields are editable here; omitted keys are preserved.
                header_fields = ["po_no", "pt_no", "container_no", "control_by", "sf_po",
                                  "invoice_no", "vessel", "voyage", "etd", "awb", "pro_no",
                                  "via", "remark", "due_date", "ship_date", "carrier", "tracking_no"]
                sets, args = [], []
                for f in header_fields:
                    if f in b:
                        val = b.get(f)
                        val = ("" if val is None else str(val)).strip()
                        if f == "control_by" and val:
                            u = conn.execute("SELECT username FROM users WHERE username=? AND COALESCE(status,'active')='active'",
                                             (val,)).fetchone()
                            if not u:
                                return self.send_json({"ok": False,
                                                       "error": "CONTROL# owner must be an active user: " + val}, 400)
                        sets.append(f + "=?")
                        args.append(val or None)
                if not sets:
                    return self.send_json({"ok": False, "error": "No editable header fields provided."}, 400)
                args.append(oid)
                conn.execute("UPDATE orders SET " + ", ".join(sets) + " WHERE id=?", args)
                audit(conn, user, "v4_order_header", "order", oid,
                     "updated: " + ",".join(s.split("=")[0] for s in sets))
                conn.commit()
                row = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                return self.send_json({"ok": True, "data": dict(row)}) or True

            # ---- value-added services: add hang tag / add hanger / remove hanger / another ----
            if path == "/api/wms/v4/vas":
                order_id = b.get("order_id")
                service_type = (b.get("service_type") or b.get("service_code") or "").strip().upper()
                allowed_vas = {"ADD HANG TAG", "ADD HANGER", "REMOVE HANGER", "ANOTHER"}
                if service_type not in allowed_vas:
                    return self.send_json({"ok": False,
                                           "error": "service_type must be one of: " + ", ".join(sorted(allowed_vas))}, 400)
                if not order_id:
                    return self.send_json({"ok": False, "error": "order_id is required."}, 400)
                o = conn.execute("SELECT id FROM orders WHERE id=? AND COALESCE(voided_at,'')=''",
                                 (int(order_id),)).fetchone()
                if not o:
                    return self.send_json({"ok": False, "error": "Order not found or voided."}, 404)
                order_item_id = b.get("order_item_id") or None
                if order_item_id:
                    oi = conn.execute("SELECT id FROM order_items WHERE id=? AND order_id=?",
                                     (int(order_item_id), int(order_id))).fetchone()
                    if not oi:
                        return self.send_json({"ok": False, "error": "Order line not found for this order."}, 400)
                qty = int(b.get("qty") or 0)
                if qty <= 0:
                    return self.send_json({"ok": False, "error": "qty must be greater than zero."}, 400)
                no = doc_no(conn, "vas_orders", "no", "VAS-", 4)
                cur = conn.execute("""INSERT INTO vas_orders
                    (no, order_id, customer_id, service_type, target_type, target_ref, sku, qty,
                     priority, status, note, service_code, carton_id, shipment_id, shipment_item_id,
                     order_item_id, lot_id, color, size, created_by, created_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (no, int(order_id), b.get("customer_id") or None, service_type,
                     (b.get("target_type") or "order_item").strip(),
                     str(b.get("target_ref") or "").strip() or None,
                     (b.get("sku") or "").strip() or None, qty,
                     (b.get("priority") or "normal").strip(), "pending",
                     (b.get("note") or "").strip(), service_type,
                     b.get("carton_id") or None, b.get("shipment_id") or None,
                     b.get("shipment_item_id") or None, order_item_id,
                     b.get("lot_id") or None, (b.get("color") or "").strip() or None,
                     (b.get("size") or "").strip() or None, user.get("username") or "", now()))
                vid = cur.lastrowid
                audit(conn, user, "v4_vas_create", "vas", vid, "%s qty=%d order=%s" % (service_type, qty, order_id))
                conn.commit()
                row = conn.execute("SELECT * FROM vas_orders WHERE id=?", (vid,)).fetchone()
                return self.send_json({"ok": True, "data": dict(row)}) or True

            m = re.match(r"^/api/wms/v4/vas/(\d+)/complete$", path)
            if m:
                vid = int(m.group(1))
                v = conn.execute("SELECT * FROM vas_orders WHERE id=?", (vid,)).fetchone()
                if not v:
                    return self.send_json({"ok": False, "error": "VAS order not found."}, 404)
                if v["status"] in ("done", "cancelled"):
                    return self.send_json({"ok": False, "error": "VAS order already closed."}, 400)
                conn.execute("UPDATE vas_orders SET status='done', result_note=?, done_at=? WHERE id=?",
                             ((b.get("result_note") or "").strip(), now(), vid))
                audit(conn, user, "v4_vas_complete", "vas", vid, v["service_type"])
                conn.commit()
                row = conn.execute("SELECT * FROM vas_orders WHERE id=?", (vid,)).fetchone()
                return self.send_json({"ok": True, "data": dict(row)}) or True

            # ================= V4 分配 / 拣货 / 发运 / 短装 =================
            def _v4_avail(ci):
                return int(ci["original_qty"] or 0) - int(ci["shipped_qty"] or 0) \
                    - int(ci["reserved_qty"] or 0) - int(ci["picked_qty"] or 0)

            def _v4_open_need(conn, oi):
                """Still-to-allocate for an order line: ordered - shipped - open allocations."""
                shipped = int(oi["shipped_qty"] or 0)
                open_alloc = conn.execute("""SELECT COALESCE(SUM(qty),0) FROM v4_allocations
                    WHERE order_item_id=? AND status IN ('allocated','picked')""",
                    (oi["id"],)).fetchone()[0]
                return max(0, int(oi["qty"] or 0) - shipped - int(open_alloc or 0))

            # ---- allocate (manual lines or automatic FIFO by carton) ----
            m = re.match(r"^/api/wms/v4/orders/(\d+)/allocate$", path)
            if m:
                oid = int(m.group(1))
                o = conn.execute("SELECT * FROM orders WHERE id=? AND COALESCE(voided_at,'')=''",
                                 (oid,)).fetchone()
                if not o:
                    return self.send_json({"ok": False, "error": "Order not found or voided."}, 404)
                created = []
                lines = b.get("lines")
                if lines:
                    for ln in lines:
                        try:
                            oi_id = int(ln.get("order_item_id"))
                            ci_id = int(ln.get("carton_item_id"))
                            qty = int(ln.get("qty") or 0)
                        except (TypeError, ValueError):
                            return self.send_json({"ok": False, "error": "Invalid allocation line."}, 400)
                        if qty <= 0:
                            return self.send_json({"ok": False, "error": "Allocation qty must be positive."}, 400)
                        oi = conn.execute("SELECT * FROM order_items WHERE id=? AND order_id=?",
                                          (oi_id, oid)).fetchone()
                        if not oi:
                            return self.send_json({"ok": False, "error": "Order line not found."}, 400)
                        need = _v4_open_need(conn, oi)
                        if qty > need:
                            return self.send_json({"ok": False,
                                                   "error": "Qty exceeds remaining to allocate for line %s." % oi_id}, 400)
                        ci = conn.execute("""SELECT ci.*, c.supplier, c.supplier_box_no, c.lot_id AS c_lot,
                                                    c.asn_id
                                             FROM carton_items ci JOIN cartons c ON c.id=ci.carton_id
                                             WHERE ci.id=?""", (ci_id,)).fetchone()
                        if not ci:
                            return self.send_json({"ok": False, "error": "Carton line not found."}, 400)
                        if qty > _v4_avail(ci):
                            return self.send_json({"ok": False,
                                                   "error": "Insufficient available qty on carton %s."
                                                            % (ci["supplier_box_no"] or ci_id)}, 400)
                        conn.execute("UPDATE carton_items SET reserved_qty=COALESCE(reserved_qty,0)+? WHERE id=?",
                                     (qty, ci_id))
                        cur = conn.execute("""INSERT INTO v4_allocations
                            (order_id, order_item_id, carton_id, carton_item_id, lot_id, product_id,
                             color, size, location, qty, status, created_by, created_at)
                            VALUES (?,?,?,?,?,?,?,?,?,?,'allocated',?,?)""",
                            (oid, oi_id, ci["carton_id"], ci_id, ci["lot_id"] or ci["c_lot"] or 0,
                             ci["product_id"], ci["color"], ci["size"],
                             ci["location"], qty, user.get("username") or "", now()))
                        created.append(cur.lastrowid)
                        conn.execute("UPDATE order_items SET lot_id=COALESCE(NULLIF(lot_id,0),?), "
                                     "carton_id=COALESCE(carton_id,?), location=COALESCE(NULLIF(location,''),?) WHERE id=?",
                                     (ci["lot_id"] or ci["c_lot"] or 0, ci["carton_id"],
                                      ci["location"] or "", oi_id))
                else:
                    # automatic: match product/color/size, FIFO by supplier box / lot / location
                    for oi in conn.execute("SELECT * FROM order_items WHERE order_id=? ORDER BY id", (oid,)):
                        need = _v4_open_need(conn, oi)
                        if need <= 0:
                            continue
                        sql = """SELECT ci.*, c.supplier, c.supplier_box_no, c.lot_id AS c_lot
                                 FROM carton_items ci JOIN cartons c ON c.id=ci.carton_id
                                 WHERE ci.product_id=? AND COALESCE(ci.original_qty,0)
                                   - COALESCE(ci.shipped_qty,0)-COALESCE(ci.reserved_qty,0)-COALESCE(ci.picked_qty,0) > 0"""
                        args = [oi["product_id"]]
                        if oi["want_color"]:
                            sql += " AND UPPER(COALESCE(ci.color,''))=UPPER(?)"
                            args.append(oi["want_color"])
                        if oi["want_size"]:
                            sql += " AND UPPER(COALESCE(ci.size,''))=UPPER(?)"
                            args.append(oi["want_size"])
                        sql += " ORDER BY c.supplier_box_no, c.lot_id, ci.location, ci.id"
                        for ci in conn.execute(sql, args):
                            if need <= 0:
                                break
                            take = min(need, _v4_avail(ci))
                            if take <= 0:
                                continue
                            conn.execute("UPDATE carton_items SET reserved_qty=COALESCE(reserved_qty,0)+? WHERE id=?",
                                         (take, ci["id"]))
                            cur = conn.execute("""INSERT INTO v4_allocations
                                (order_id, order_item_id, carton_id, carton_item_id, lot_id, product_id,
                                 color, size, location, qty, status, created_by, created_at)
                                VALUES (?,?,?,?,?,?,?,?,?,?,'allocated',?,?)""",
                                (oid, oi["id"], ci["carton_id"], ci["id"], ci["lot_id"] or ci["c_lot"] or 0,
                                 ci["product_id"], ci["color"], ci["size"],
                                 ci["location"], take, user.get("username") or "", now()))
                            created.append(cur.lastrowid)
                            need -= take
                self._v4_recompute(conn, oid, now())
                audit(conn, user, "v4_allocate", "order", oid, "allocations=%d" % len(created))
                conn.commit()
                rows = conn.execute("SELECT * FROM v4_allocations WHERE id IN (%s)"
                                    % ",".join("?" * len(created)), created).fetchall() if created else []
                return self.send_json({"ok": True, "created": created,
                                      "data": [dict(r) for r in rows]}) or True

            # ---- pick: allocated -> picked ----
            m = re.match(r"^/api/wms/v4/orders/(\d+)/pick$", path)
            if m:
                oid = int(m.group(1))
                if not conn.execute("SELECT 1 FROM orders WHERE id=?", (oid,)).fetchone():
                    return self.send_json({"ok": False, "error": "Order not found."}, 404)
                ids = b.get("allocation_ids")
                if ids:
                    rows = conn.execute("SELECT * FROM v4_allocations WHERE order_id=? AND id IN (%s) AND status='allocated'"
                                        % ",".join("?" * len(ids)), [oid] + [int(x) for x in ids]).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM v4_allocations WHERE order_id=? AND status='allocated'",
                                        (oid,)).fetchall()
                if not rows:
                    return self.send_json({"ok": False, "error": "No allocated lines to pick."}, 400)
                for a in rows:
                    conn.execute("UPDATE carton_items SET reserved_qty=MAX(COALESCE(reserved_qty,0)-?,0), "
                                 "picked_qty=COALESCE(picked_qty,0)+? WHERE id=?",
                                 (a["qty"], a["qty"], a["carton_item_id"]))
                    conn.execute("UPDATE v4_allocations SET status='picked', picked_at=? WHERE id=?",
                                 (now(), a["id"]))
                self._v4_recompute(conn, oid, now())
                audit(conn, user, "v4_pick", "order", oid, "picked=%d" % len(rows))
                conn.commit()
                return self.send_json({"ok": True, "picked": len(rows)}) or True

            # ---- ship: picked -> shipped; partial ship and reissue supported ----
            m = re.match(r"^/api/wms/v4/orders/(\d+)/ship$", path)
            if m:
                oid = int(m.group(1))
                o = conn.execute("SELECT * FROM orders WHERE id=? AND COALESCE(voided_at,'')=''",
                                 (oid,)).fetchone()
                if not o:
                    return self.send_json({"ok": False, "error": "Order not found or voided."}, 404)
                # resolve allocations to ship
                ship_req = b.get("allocations") or []
                if ship_req:
                    targets = []
                    for rq in ship_req:
                        aid = int(rq.get("allocation_id"))
                        qty = int(rq.get("qty") or 0)
                        a = conn.execute("SELECT * FROM v4_allocations WHERE id=? AND order_id=? AND status='picked'",
                                         (aid, oid)).fetchone()
                        if not a:
                            return self.send_json({"ok": False, "error": "Picked allocation %s not found." % aid}, 400)
                        if qty <= 0 or qty > a["qty"]:
                            return self.send_json({"ok": False, "error": "Ship qty invalid for allocation %s." % aid}, 400)
                        targets.append((a, qty))
                else:
                    targets = [(a, a["qty"]) for a in conn.execute(
                        "SELECT * FROM v4_allocations WHERE order_id=? AND status='picked' ORDER BY id", (oid,))]
                if not targets:
                    return self.send_json({"ok": False, "error": "No picked lines to ship."}, 400)
                # create or reuse shipment
                sid = b.get("shipment_id")
                if sid:
                    sh = conn.execute("SELECT * FROM shipments WHERE id=? AND COALESCE(cancelled_at,'')=''",
                                      (int(sid),)).fetchone()
                    if not sh:
                        return self.send_json({"ok": False, "error": "Shipment not found."}, 404)
                else:
                    no = doc_no(conn, "shipments", "no", "SHP-", 4)
                    cur = conn.execute("""INSERT INTO shipments
                        (no, customer_id, ship_date, mode, carrier, doc_no, container_no, vessel_voyage,
                         dest, remark, status, created_by, created_at)
                        VALUES (?,?,?,?,?,?,?,?,?,?, 'draft', ?,?)""",
                        (no, o["customer_id"], (b.get("ship_date") or o["ship_date"] or now())[:10],
                         b.get("mode") or "sea", b.get("carrier") or o["carrier"] or "",
                         b.get("doc_no") or "", b.get("container_no") or o["container_no"] or "",
                         b.get("vessel_voyage") or "", b.get("dest") or "",
                         b.get("remark") or "", user.get("username") or "", now()))
                    sid = cur.lastrowid
                shipped_total = 0
                for a, qty in targets:
                    # split a partial allocation if requested
                    if qty < a["qty"]:
                        conn.execute("UPDATE v4_allocations SET qty=? WHERE id=?", (a["qty"] - qty, a["id"]))
                        cur = conn.execute("""INSERT INTO v4_allocations
                            (order_id, order_item_id, carton_id, carton_item_id, lot_id, product_id,
                             color, size, location, qty, status, shipment_id, created_by, created_at,
                             picked_at, shipped_at)
                            VALUES (?,?,?,?,?,?,?,?,?,?,'shipped',?,?,?,?)""",
                            (a["order_id"], a["order_item_id"], a["carton_id"], a["carton_item_id"],
                             a["lot_id"], a["product_id"], a["color"], a["size"], a["location"], qty,
                             sid, user.get("username") or "", now(), a["picked_at"], now()))
                        ship_aid = cur.lastrowid
                    else:
                        conn.execute("UPDATE v4_allocations SET status='shipped', shipment_id=?, shipped_at=? WHERE id=?",
                                     (sid, now(), a["id"]))
                        ship_aid = a["id"]
                    conn.execute("UPDATE carton_items SET picked_qty=MAX(COALESCE(picked_qty,0)-?,0), "
                                 "shipped_qty=COALESCE(shipped_qty,0)+? WHERE id=?",
                                 (qty, qty, a["carton_item_id"]))
                    # 发运必须同时扣核心库存（stock / stock_lots / movements），
                    # 否则箱台账已经发了、库存表还挂着这批货，两套口径立刻分叉。
                    _prow = conn.execute("SELECT sku FROM products WHERE id=?",
                                         (a["product_id"],)).fetchone()
                    _sku = _prow["sku"] if _prow else ""
                    _locs = [a["location"]]
                    for _r in conn.execute("SELECT location FROM stock WHERE product_id=? AND qty>0",
                                           (a["product_id"],)).fetchall():
                        if _r["location"] not in _locs:
                            _locs.append(_r["location"])
                    _left = qty
                    for _L in _locs:
                        if _left <= 0 or not _L:
                            continue
                        _have = conn.execute("SELECT qty FROM stock WHERE product_id=? AND location=?",
                                             (a["product_id"], _L)).fetchone()
                        _have = int(_have["qty"] or 0) if _have else 0
                        if _have <= 0:
                            continue
                        _take = min(_left, _have)
                        move_stock(user, "outbound", _sku, _L, _take, "",
                                   "Shipment ship", reference_no="SHP", channel="shipment",
                                   _conn=conn, lot_id=a["lot_id"] or None)
                        _left -= _take
                    if _left > 0:
                        # 库存账上没有这批货（箱台账与库存表已分叉）：照实发运，缺口记审计便于事后核对
                        audit(conn, user, "v4_ship_stock_gap", "order", oid,
                              "sku=%s qty=%d loc=%s" % (_sku, _left, a["location"] or "-"))
                    oi = conn.execute("SELECT * FROM order_items WHERE id=?", (a["order_item_id"],)).fetchone()
                    p = conn.execute("SELECT sku FROM products WHERE id=?", (a["product_id"],)).fetchone()
                    conn.execute("""INSERT INTO shipment_items
                        (shipment_id, order_id, item_id, shipped_qty, product_id, sku, qty,
                         lot_id, supplier, carton_id, location, po_no, pt_no, container_no, color, size)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        (sid, oid, a["order_item_id"], qty, a["product_id"],
                         p["sku"] if p else "", oi["qty"], a["lot_id"],
                         conn.execute("SELECT supplier FROM cartons WHERE id=?", (a["carton_id"],)).fetchone()[0]
                         if a["carton_id"] else "",
                         a["carton_id"], a["location"],
                         oi["po_no"] or o["po_no"] or "", oi["pt_no"] or o["pt_no"] or "",
                         oi["container_no"] or o["container_no"] or "", a["color"], a["size"]))
                    shipped_total += qty
                # mark shipment confirmed and set ship date
                conn.execute("UPDATE shipments SET status='confirmed', confirmed_at=?, "
                             "track_status=COALESCE(NULLIF(track_status,''),'in_transit'), "
                             "ship_date=COALESCE(NULLIF(ship_date,''),?) WHERE id=?",
                             (now(), (b.get("ship_date") or now())[:10], sid))
                self._v4_recompute(conn, oid, now())
                audit(conn, user, "v4_ship", "shipment", sid,
                      "order=%s qty=%d" % (oid, shipped_total))
                conn.commit()
                return self.send_json({"ok": True, "shipment_id": sid, "shipped_qty": shipped_total}) or True

            # ---- record confirmed shortage (does NOT close; remaining stays for reissue) ----
            m = re.match(r"^/api/wms/v4/orders/(\d+)/short$", path)
            if m:
                oid = int(m.group(1))
                if not conn.execute("SELECT 1 FROM orders WHERE id=?", (oid,)).fetchone():
                    return self.send_json({"ok": False, "error": "Order not found."}, 404)
                for ln in (b.get("lines") or []):
                    try:
                        oi_id = int(ln.get("order_item_id"))
                        qty = int(ln.get("qty") or 0)
                    except (TypeError, ValueError):
                        return self.send_json({"ok": False, "error": "Invalid short line."}, 400)
                    oi = conn.execute("SELECT * FROM order_items WHERE id=? AND order_id=?", (oi_id, oid)).fetchone()
                    if not oi:
                        return self.send_json({"ok": False, "error": "Order line not found."}, 400)
                    if qty < 0:
                        return self.send_json({"ok": False, "error": "Short qty cannot be negative."}, 400)
                    conn.execute("UPDATE order_items SET short_qty=?, short_reason=? WHERE id=?",
                                 (qty, (ln.get("reason") or "").strip(), oi_id))
                self._v4_recompute(conn, oid, now())
                audit(conn, user, "v4_short", "order", oid, "short lines=%d" % len(b.get("lines") or []))
                conn.commit()
                return self.send_json({"ok": True}) or True

            # ---- split a carton (keeps original box number and remainder) ----
            m = re.match(r"^/api/wms/v4/cartons/(\d+)/split$", path)
            if m:
                cid = int(m.group(1))
                parent = conn.execute("SELECT * FROM cartons WHERE id=?", (cid,)).fetchone()
                if not parent:
                    return self.send_json({"ok": False, "error": "Carton not found."}, 404)
                qty = int(b.get("qty") or 0)
                if qty <= 0:
                    return self.send_json({"ok": False, "error": "Split quantity must be greater than zero."}, 400)
                if qty > int(parent["remaining_qty"] or 0):
                    return self.send_json({"ok": False, "error": "Split quantity exceeds remaining carton quantity."}, 400)
                item_id = b.get("item_id")
                if item_id:
                    pi = conn.execute("SELECT * FROM carton_items WHERE id=? AND carton_id=?",
                                      (int(item_id), cid)).fetchone()
                    if not pi:
                        return self.send_json({"ok": False, "error": "Carton line not found."}, 404)
                    line_remain = (pi["original_qty"] or 0) - (pi["reserved_qty"] or 0) - \
                                  (pi["picked_qty"] or 0) - (pi["shipped_qty"] or 0)
                    if qty > line_remain:
                        return self.send_json({"ok": False, "error": "Split quantity exceeds line remaining."}, 400)
                else:
                    # split across whole carton: require a single line or use first line
                    lines = conn.execute("SELECT * FROM carton_items WHERE carton_id=? ORDER BY id", (cid,)).fetchall()
                    if len(lines) != 1:
                        return self.send_json({"ok": False, "error": "Specify item_id for a multi-line carton split."}, 400)
                    pi = lines[0]

                new_box = (b.get("new_box_no") or "").strip()
                if not new_box:
                    n = conn.execute("SELECT COUNT(*) c FROM cartons WHERE parent_carton_id=?", (cid,)).fetchone()["c"]
                    new_box = "%s-S%d" % (parent["supplier_box_no"] or parent["barcode"], n + 1)
                if conn.execute("SELECT 1 FROM cartons WHERE UPPER(supplier_box_no)=UPPER(?)", (new_box,)).fetchone():
                    return self.send_json({"ok": False, "error": "Supplier box number already exists: " + new_box}, 409)

                child_cur = conn.execute("""INSERT INTO cartons
                    (barcode, supplier_box_no, carton_type, original_box_no, parent_carton_id,
                     remaining_qty, gw, nw, length, width, height, volume, pallet_no, asn_id, lot_id,
                     supplier, supplier_id, status, created_by, created_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (new_box, new_box, "split", parent["supplier_box_no"] or parent["barcode"], cid,
                     qty, parent["gw"], parent["nw"], parent["length"], parent["width"], parent["height"],
                     parent["volume"], parent["pallet_no"], parent["asn_id"], parent["lot_id"],
                     parent["supplier"], parent["supplier_id"], "open",
                     user.get("username") or "", now()))
                child_id = child_cur.lastrowid
                conn.execute("""INSERT INTO carton_items
                    (carton_id, product_id, lot_id, asn_item_id, location, color, size,
                     original_qty, reserved_qty, picked_qty, shipped_qty)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                    (child_id, pi["product_id"], pi["lot_id"], pi["asn_item_id"],
                     b.get("location") or pi["location"], pi["color"], pi["size"], qty, 0, 0, 0))
                # reduce parent line and carton remainder
                conn.execute("UPDATE carton_items SET original_qty=original_qty-? WHERE id=?", (qty, pi["id"]))
                conn.execute("UPDATE cartons SET remaining_qty=remaining_qty-? WHERE id=?", (qty, cid))
                conn.commit()
                return self.send_json({"ok": True, "data": {
                    "parent": self._v4_carton_row(conn, cid),
                    "child": self._v4_carton_row(conn, child_id)}}) or True

            return False
        finally:
            conn.close()

    def route_get(self):
        u = urlparse(self.path)
        path, qs = u.path, parse_qs(u.query)
        if path.startswith("/api/wms/v4/"):
            if self.wms_v4_get(path, qs):
                return

        if path == "/favicon.ico":
            icon = (
                b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
                b'<rect width="64" height="64" rx="14" fill="#1e293b"/>'
                b'<path d="M14 28l18-10 18 10v18H14z" fill="#38bdf8"/>'
                b'<rect x="28" y="34" width="8" height="12" fill="#1e293b"/></svg>'
            )
            self.send_response(200)
            self.send_header("Content-Type", "image/svg+xml")
            self.send_header("Content-Length", str(len(icon)))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.end_headers()
            self.wfile.write(icon)
            return

        if path.startswith("/print/"):
            if self.print_get(path, qs):
                return
            return

        if path.startswith("/qrtext/"):
            txt = unquote(path[len("/qrtext/"):])
            if txt.lower().endswith(".png"):
                txt = txt[:-4]
            if not txt:
                return self.send_error(404)
            png = qr.make_png(txt[:120], scale=8)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(png)))
            self.send_header("Cache-Control", "public, max-age=3600")
            self.end_headers()
            self.wfile.write(png)
            return

        if self.portal_get(path, qs):
            return
        if self.wms_get(path, qs):
            return

        if path == "/" or path == "/index.html":
            try:
                with open(os.path.join(BASE_DIR, "templates", "index.html"), encoding="utf-8") as f:
                    html = f.read()
                html = html.replace("__BUILD__", build_stamp())
                body = html.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store, max-age=0")
                self.end_headers()
                self.wfile.write(body)
                return
            except OSError:
                return self.send_error(404, "Not Found")

        if path in ("/w", "/worker", "/worker.html"):
            # V3 起仓库现场不再操作任何东西，全部由办公室在电脑上完成。
            # 手机端入口保留成一个说明页，不再提供扫码/出入库作业。
            en = self.lang() == "en"
            _title = "Please use a desktop computer" if en else "请使用电脑端访问"
            _h1 = "Desktop access only" if en else "当前版本仅支持电脑端"
            _p = ("Inbound, outbound, shipment and settlement are entered and managed on a desktop computer.<br>"
                  "Please open the management console on a computer.") if en else \
                 "入库、出库、发运及结算均在电脑端统一录入与管理。<br>请使用电脑访问管理后台。"
            _a = "Go to console" if en else "前往后台"
            _lang = "en" if en else "zh-CN"
            self.send_html(f"""<!DOCTYPE html><html lang="{_lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{_title}</title>
<style>body{{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
background:#0f172a;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}}
.card{{max-width:420px;text-align:center}}h1{{font-size:19px;margin:0 0 12px}}
p{{font-size:13.5px;line-height:1.8;color:#94a3b8;margin:0 0 20px}}
a{{display:inline-block;background:#6366f1;color:#fff;text-decoration:none;padding:11px 22px;
border-radius:9px;font-size:14px;font-weight:600}}</style></head><body><div class="card">
<h1>{_h1}</h1>
<p>{_p}</p>
<a href="/">{_a}</a></div></body></html>""")
            return True

        if path.startswith("/static/"):
            rel = path[len("/static/"):]
            full = os.path.normpath(os.path.join(BASE_DIR, "static", rel))
            if os.path.commonpath([full, os.path.join(BASE_DIR, "static")]) != os.path.join(BASE_DIR, "static"):
                return self.send_error(403)
            ctype = {"css": "text/css", "js": "application/javascript", "png": "image/png",
                     "svg": "image/svg+xml", "ico": "image/x-icon",
                     "webmanifest": "application/manifest+json"}.get(full.rsplit(".", 1)[-1], "application/octet-stream")
            return self.send_file(full, ctype + ("; charset=utf-8" if "text" in ctype or "javascript" in ctype else ""))

        if path.startswith("/ean/"):
            sku = unquote(path[len("/ean/"):])
            if sku.lower().endswith(".svg"):
                sku = sku[:-4]
            conn = db()
            p = conn.execute("SELECT sku, barcode FROM products WHERE sku=?", (sku,)).fetchone()
            conn.close()
            svg = ean13_svg(p["barcode"] if p else "", 2, 64) if p else None
            if not svg:
                return self.send_error(404)
            data = svg.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "image/svg+xml; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "public, max-age=3600")
            self.end_headers()
            self.wfile.write(data)
            return

        if path.startswith("/qr/"):
            sku = unquote(path[len("/qr/"):])
            if sku.lower().endswith(".png"):
                sku = sku[:-4]
            conn = db()
            p = conn.execute("SELECT sku, barcode FROM products WHERE sku=?", (sku,)).fetchone()
            conn.close()
            if not p:
                return self.send_error(404)
            # 条码一致性：有厂商条码（EAN/UPC）时，二维码内容就用条码本身，
            # 这样扫我们打印的标签 = 扫厂商包装，外部系统也能对得上
            payload = (p["barcode"] or "").strip() or p["sku"]
            png = qr.make_png(payload, scale=10)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(png)))
            self.send_header("Cache-Control", "public, max-age=3600")
            if qs.get("download"):
                self.send_header("Content-Disposition", f'attachment; filename="{sku}.png"')
            self.end_headers()
            self.wfile.write(png)
            return

        # ---- API ----
        if path == "/api/me":
            user = self.current_user()
            return self.send_json({"ok": True, "user": user} if user else {"ok": False})

        if path == "/api/setup":
            """登录页用：是否还是出厂默认密码（是则提示演示账号，部署后应改掉）"""
            conn = db()
            row = conn.execute("SELECT password_hash FROM users WHERE username='admin'").fetchone()
            conn.close()
            demo = bool(row and check_pw("admin123", row["password_hash"]))
            return self.send_json({"ok": True, "demo": demo})

        if path == "/api/users":
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_add")
            conn = db()
            rows = [dict(r) for r in conn.execute(
                """SELECT id, username, name, role, COALESCE(status,'active') AS status, created_at
                   FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, id""")]
            conn.close()
            return self.send_json({"ok": True, "data": rows})

        if path == "/api/products":
            if not self.require_login():
                return
            q = (qs.get("q", [""])[0] or "").strip()
            conn = db()
            spu_id = (qs.get("spu_id", [""])[0] or "").strip()
            sql = """SELECT p.*, COALESCE(SUM(s.qty),0) AS total_qty,
                            COALESCE(GROUP_CONCAT(s.location || ':' || s.qty), '') AS locs,
                            sp.code AS spu_code, sp.name AS spu_name
                     FROM products p
                     LEFT JOIN stock s ON s.product_id = p.id
                     LEFT JOIN spus sp ON sp.id = p.spu_id
                     WHERE p.status='active'"""
            args = []
            if spu_id:
                sql += " AND p.spu_id=?"
                args.append(spu_id)
            if q:
                sql += (" AND (p.sku LIKE ? OR p.name LIKE ? OR p.barcode LIKE ? OR sp.code LIKE ?"
                        " OR sp.name LIKE ? OR COALESCE(p.color,'') LIKE ? OR COALESCE(p.size,'') LIKE ?)")
                args += [f"%{q}%"] * 7
            sql += " GROUP BY p.id, sp.code, sp.name ORDER BY p.spu_id, p.color, p.size, p.sku"
            rows = [dict(r) for r in conn.execute(sql, args)]
            conn.close()
            return self.send_json({"ok": True, "data": rows})

        if path == "/api/stock":
            if not self.require_login():
                return
            q = (qs.get("q", [""])[0] or "").strip()
            conn = db()
            sql = """SELECT p.sku, p.name, p.unit, p.safety_stock, s.location, s.qty, s.updated_at,
                            CASE WHEN s.qty < p.safety_stock THEN 1 ELSE 0 END AS low
                     FROM stock s JOIN products p ON p.id = s.product_id
                     WHERE p.status='active'"""
            args = []
            if q:
                sql += " AND (p.sku LIKE ? OR p.name LIKE ? OR s.location LIKE ?)"
                args += [f"%{q}%"] * 3
            sql += " ORDER BY low DESC, p.sku, s.location"
            rows = [dict(r) for r in conn.execute(sql, args)]
            conn.close()
            return self.send_json({"ok": True, "data": rows})

        if path == "/api/summary":
            if not self.require_login():
                return
            conn = db()
            products = conn.execute("SELECT COUNT(*) c FROM products WHERE status='active'").fetchone()["c"]
            total = conn.execute("SELECT COALESCE(SUM(qty),0) s FROM stock").fetchone()["s"]
            low = conn.execute(f"""SELECT COUNT(*) c FROM stock s JOIN products p ON p.id=s.product_id
                                   WHERE p.status='active' AND {LOW_STOCK_SQL}""").fetchone()["c"]
            today = now()[:10]
            tin = conn.execute("SELECT COALESCE(SUM(qty),0) s FROM movements WHERE type='inbound' AND substr(created_at,1,10)=?",
                               (today,)).fetchone()["s"]
            tout = conn.execute("SELECT COALESCE(SUM(qty),0) s FROM movements WHERE type='outbound' AND substr(created_at,1,10)=?",
                                (today,)).fetchone()["s"]
            conn.close()
            return self.send_json({"ok": True, "data": {"products": products, "total_qty": total,
                                                        "low_stock": low, "today_in": tin, "today_out": tout}})

        if path == "/api/spus":
            if not self.require_login():
                return
            q = (qs.get("q", [""])[0] or "").strip()
            conn = db()
            sql = """SELECT sp.*, IFNULL(cu.name,'') AS customer,
                            COUNT(p.id) AS variant_count,
                            COALESCE(SUM(st.qty), 0) AS total_qty,
                            SUM(CASE WHEN COALESCE(st.qty,0) < p.safety_stock THEN 1 ELSE 0 END) AS low_count,
                            COALESCE(GROUP_CONCAT(DISTINCT p.color), '') AS colors,
                            COALESCE(GROUP_CONCAT(DISTINCT p.size), '') AS sizes
                     FROM spus sp
                     LEFT JOIN customers cu ON cu.id = sp.customer_id
                     LEFT JOIN products p ON p.spu_id = sp.id AND p.status='active'
                     LEFT JOIN (SELECT product_id, SUM(qty) qty FROM stock GROUP BY product_id) st
                            ON st.product_id = p.id
                     WHERE sp.status='active'"""
            args = []
            if q:
                sql += """ AND (sp.name LIKE ? OR sp.code LIKE ? OR sp.brand LIKE ?
                              OR sp.supplier_name LIKE ? OR sp.supplier_contact LIKE ?)"""
                args += [f"%{q}%"] * 5
            sql += " GROUP BY sp.id, cu.name ORDER BY sp.id DESC"
            rows = [dict(r) for r in conn.execute(sql, args)]
            conn.close()
            return self.send_json({"ok": True, "data": rows})

        if path.startswith("/api/spus/") and path.count("/") == 3:
            if not self.require_login():
                return
            raw = unquote(path.split("/")[3])
            conn = db()
            if raw.isdigit():
                spu = conn.execute("SELECT * FROM spus WHERE id=?", (int(raw),)).fetchone()
            else:
                spu = conn.execute("SELECT * FROM spus WHERE UPPER(code)=UPPER(?)", (raw,)).fetchone()
            if not spu:
                conn.close()
                return self.send_error(404, "Not Found")
            spu_id = spu["id"]
            variants = []
            for r in conn.execute("""SELECT p.*, COALESCE(SUM(s.qty),0) AS total_qty
                                     FROM products p LEFT JOIN stock s ON s.product_id = p.id
                                     WHERE p.spu_id=? AND p.status='active'
                                     GROUP BY p.id ORDER BY p.color, p.size""", (spu_id,)):
                d = dict(r)
                d["locs"] = [dict(x) for x in conn.execute(
                    "SELECT location, qty FROM stock WHERE product_id=? AND qty>0 ORDER BY location", (r["id"],))]
                variants.append(d)
            conn.close()
            out = dict(spu)
            out["variants"] = variants
            out["total_qty"] = sum(v["total_qty"] for v in variants)
            out["colors"] = sorted({v["color"] for v in variants if v["color"]})
            out["sizes"] = sorted({v["size"] for v in variants if v["size"]})
            return self.send_json({"ok": True, "data": out})

        if path == "/api/locations":
            if not self.require_login():
                return
            conn = db()
            rows = [dict(r) for r in conn.execute("SELECT * FROM locations WHERE IFNULL(deleted_at,'')='' ORDER BY code")]
            conn.close()
            return self.send_json({"ok": True, "data": rows})

        if path == "/api/carton":
            if not self.require_login():
                return
            code = (qs.get("barcode", [""])[0] or "").strip()
            conn = db()
            c = conn.execute("""SELECT c.*, sp.code AS spu_code, sp.name AS spu_name
                                FROM cartons c LEFT JOIN spus sp ON sp.id=c.spu_id
                                WHERE c.barcode=?""", (code,)).fetchone()
            if not c:
                conn.close()
                return self.send_error(404, "Not Found")
            items = []
            for r in conn.execute("""SELECT p.sku, p.name, p.color, p.size, p.unit,
                                            ci.qty AS carton_qty,
                                            COALESCE((SELECT SUM(s.qty) FROM stock s WHERE s.product_id=p.id),0) AS total_qty
                                     FROM carton_items ci JOIN products p ON p.id=ci.product_id
                                     WHERE ci.carton_id=? ORDER BY p.color, p.size, p.sku""", (c["id"],)):
                items.append(dict(r))
            conn.close()
            return self.send_json({"ok": True, "data": {
                "barcode": c["barcode"], "name": c["name"] or "", "spu_id": c["spu_id"],
                "spu_code": c["spu_code"] or "", "spu_name": c["spu_name"] or "",
                "items": items, "total_qty": sum(i["carton_qty"] or 0 for i in items)}})

        if path == "/api/scan":
            if not self.require_login():
                return
            code = (qs.get("code", [""])[0] or "").strip()
            if not code:
                return self.send_json({"ok": False, "error": "need_code"}, 400)
            conn = db()
            try:
                # ---- 先认单据号：扫订单条码不该被当成商品 ----
                up = code.upper()
                if up.startswith("SO-") or up.startswith("T") and up[1:].isdigit():
                    o = conn.execute("SELECT id, no FROM orders WHERE UPPER(no)=UPPER(?)", (code,)).fetchone()
                    if o:
                        return self.send_json({"ok": True, "kind": "order",
                                               "data": {"id": o["id"], "no": o["no"]}}) or True
                if up.startswith("ASN-"):
                    a = conn.execute("SELECT id, no FROM asns WHERE UPPER(no)=UPPER(?)", (code,)).fetchone()
                    if a:
                        return self.send_json({"ok": True, "kind": "asn",
                                               "data": {"id": a["id"], "no": a["no"]}}) or True
                if up.startswith("SHP-"):
                    s = conn.execute("SELECT id, no FROM shipments WHERE UPPER(no)=UPPER(?)", (code,)).fetchone()
                    if s:
                        return self.send_json({"ok": True, "kind": "shipment",
                                               "data": {"id": s["id"], "no": s["no"]}}) or True
                if up.startswith("VAS-"):
                    v = conn.execute("SELECT id, no FROM vas_orders WHERE UPPER(no)=UPPER(?)", (code,)).fetchone()
                    if v:
                        return self.send_json({"ok": True, "kind": "vas",
                                               "data": {"id": v["id"], "no": v["no"]}}) or True
                loc = conn.execute("SELECT code FROM locations WHERE UPPER(code)=UPPER(?)", (code,)).fetchone()
                if loc:
                    return self.send_json({"ok": True, "kind": "location",
                                           "data": {"code": loc["code"]}}) or True
                p = conn.execute("""SELECT p.*, sp.code spu_code, sp.name spu_name, sp.brand, sp.category spu_category,
                                           IFNULL(sp.hs_code,'') hs_code, IFNULL(sp.origin_country,'') origin_country,
                                           IFNULL(sp.declared_name,'') declared_name, IFNULL(sp.net_weight,0) net_weight,
                                           IFNULL(sp.cbm,0) cbm, IFNULL(sp.supplier_name,'') supplier_name,
                                           IFNULL(cu.name,'') customer
                                    FROM products p
                                    LEFT JOIN spus sp ON sp.id=p.spu_id
                                    LEFT JOIN customers cu ON cu.id=sp.customer_id
                                    WHERE (UPPER(p.sku)=UPPER(?) OR p.barcode=?
                                           OR p.id IN (SELECT product_id FROM product_barcodes WHERE barcode=?))
                                      AND p.status='active'""",
                                 (code, code, code)).fetchone()
                if not p:
                    return self.send_json({"ok": False, "error": "not_found", "code": code}, 404)
                d = dict(p)
                d["locs"] = [dict(r) for r in conn.execute(
                    "SELECT location, qty FROM stock WHERE product_id=? AND qty>0 ORDER BY location", (p["id"],))]
                d["total_qty"] = sum(x["qty"] for x in d["locs"])
                d["low"] = d["total_qty"] < (d["safety_stock"] or 0)
                if p["spu_id"]:
                    variants = [dict(r) for r in conn.execute("""
                        SELECT p2.sku, IFNULL(p2.color,'') color, IFNULL(p2.size,'') size, IFNULL(p2.barcode,'') barcode,
                               IFNULL((SELECT SUM(qty) FROM stock st WHERE st.product_id=p2.id),0) qty
                        FROM products p2 WHERE p2.spu_id=? AND p2.status='active'
                        ORDER BY p2.color, p2.size""", (p["spu_id"],))]
                else:
                    variants = [{"sku": d["sku"], "color": d.get("color") or "", "size": d.get("size") or "",
                                 "barcode": d.get("barcode") or "", "qty": d["total_qty"]}]
                moves = [dict(r) for r in conn.execute("""
                    SELECT m.type, m.qty, m.location, m.created_at, IFNULL(u.name,u.username) who
                    FROM movements m LEFT JOIN users u ON u.id=m.operator_id
                    WHERE m.product_id=? ORDER BY m.id DESC LIMIT 5""", (p["id"],))]
                d["variant_total"] = sum(v["qty"] for v in variants)
                d["ext_barcodes"] = [dict(r) for r in conn.execute(
                    "SELECT id, barcode, source FROM product_barcodes WHERE product_id=? ORDER BY id", (p["id"],))]
                d["spu_ext_barcodes"] = [dict(r) for r in conn.execute(
                    """SELECT pb.id, pb.barcode, pb.source, p2.sku FROM product_barcodes pb
                       JOIN products p2 ON p2.id=pb.product_id WHERE p2.spu_id=? ORDER BY pb.id""",
                    (p["spu_id"],))] if p["spu_id"] else []
                return self.send_json({"ok": True, "data": d, "variants": variants,
                                       "moves": moves}) or True
            finally:
                conn.close()

        if path == "/api/product":
            if not self.require_login():
                return
            sku = (qs.get("sku", [""])[0] or "").strip()
            conn = db()
            p = conn.execute("""SELECT p.*, sp.code AS spu_code, sp.name AS spu_name, sp.brand AS spu_brand
                          FROM products p LEFT JOIN spus sp ON sp.id = p.spu_id
                          WHERE (UPPER(p.sku)=UPPER(?) OR p.barcode=?
                                 OR p.id IN (SELECT product_id FROM product_barcodes WHERE barcode=?))
                            AND p.status='active'""",
                         (sku, sku, sku)).fetchone()
            if not p:
                conn.close()
                return self.send_json({"ok": False, "error": tr(self.lang(), "product_not_found", sku=sku)}, 404)
            locs = [dict(r) for r in conn.execute(
                "SELECT location, qty FROM stock WHERE product_id=? AND qty>0 ORDER BY location", (p["id"],))]
            total = sum(l["qty"] for l in locs)
            conn.close()
            d = dict(p)
            d["locs"] = locs
            d["total_qty"] = total
            d["low"] = total < d["safety_stock"]
            return self.send_json({"ok": True, "data": d})

        if path == "/api/movements":
            if not self.require_login():
                return
            mtype = (qs.get("type", [""])[0] or "").strip()
            q = (qs.get("q", [""])[0] or "").strip()
            day = (qs.get("date", [""])[0] or "").strip()
            limit = min(int(qs.get("limit", ["200"])[0] or 200), 500)
            sql = """SELECT m.id, m.type, m.qty, m.location, m.batch, m.reference_no, m.remark,
                            m.channel, m.created_at, m.courier, m.tracking_no,
                            p.sku, p.name, p.unit, u.name AS operator
                     FROM movements m JOIN products p ON p.id=m.product_id
                     LEFT JOIN users u ON u.id=m.operator_id WHERE 1=1"""
            args = []
            if mtype in ("inbound", "outbound", "adjust"):
                sql += " AND m.type=?"
                args.append(mtype)
            if q:
                sql += (" AND (p.sku LIKE ? OR p.name LIKE ? OR m.reference_no LIKE ?"
                        " OR COALESCE(m.tracking_no,'') LIKE ?)")
                args += [f"%{q}%"] * 4
            if day:
                sql += " AND substr(m.created_at,1,10)=?"
                args.append(day)
            sql += " ORDER BY m.id DESC LIMIT ?"
            args.append(limit)
            conn = db()
            rows = [dict(r) for r in conn.execute(sql, args)]
            conn.close()
            return self.send_json({"ok": True, "data": rows})

        return self.send_error(404, "Not Found")

    # ---------- POST ----------
    def quick_create(self, user):
        """工人扫到系统里没有的条码：现场建档并直接入库（不需要管理员权限）"""
        b = self.body_json()
        barcode = (b.get("barcode") or "").strip()
        name = (b.get("name") or "").strip()
        if not name:
            raise BizError("sku_name_required")
        try:
            safety = int(b.get("safety_stock") or 0)
        except (TypeError, ValueError):
            safety = 0
        try:
            qty = int(b.get("qty") or 0)
        except (TypeError, ValueError):
            qty = 0
        location = (b.get("location") or "").strip()
        color = (b.get("color") or "").strip()
        size = (b.get("size") or "").strip()
        conn = db()
        if barcode:
            row = conn.execute("SELECT id FROM products WHERE barcode=?", (barcode,)).fetchone()
            if row:
                conn.close()
                raise BizError("barcode_exists", code=barcode)
        # 归属款式：已有款式用 spu_id，否则新建一个款式（商业口径：条码永远是规格，款式在上面）
        spu = None
        spu_id = b.get("spu_id")
        if spu_id:
            spu = conn.execute("SELECT * FROM spus WHERE id=?", (spu_id,)).fetchone()
            if not spu:
                conn.close()
                raise BizError("spu_missing")
            dup = conn.execute("""SELECT sku FROM products WHERE spu_id=? AND status='active'
                                  AND COALESCE(color,'')=? AND COALESCE(size,'')=?""",
                               (spu["id"], color, size)).fetchone()
            if dup:
                conn.close()
                raise BizError("variant_dup", color=color or "-", size=size or "-", sku=dup["sku"])
            name = spu["name"]  # 挂到已有款式时，规格名统一用款式名，避免同一款出现多个名字
        else:
            code = next_spu_code(conn)
            cur = conn.execute("""INSERT INTO spus(code,name,category,brand,supplier_name,supplier_contact,unit,created_at,needs_review)
                                  VALUES(?,?,?,?,?,?,?,?,?)""",
                               (code, name, b.get("category") or "", b.get("brand") or "",
                                b.get("supplier_name") or "", b.get("supplier_contact") or "",
                                b.get("unit") or "件", now(),
                                0 if user["role"] == "admin" else 1))
            spu = conn.execute("SELECT * FROM spus WHERE id=?", (cur.lastrowid,)).fetchone()
        sku = next_variant_sku(conn, spu["code"])
        conn.execute("""INSERT INTO products(sku,barcode,name,category,unit,safety_stock,status,created_at,spu_id,color,size,needs_review)
                        VALUES(?,?,?,?,?,?,'active',?,?,?,?,?)""",
                     (sku, barcode or None, name, b.get("category") or "",
                      b.get("unit") or "件", safety, now(), spu["id"], color or None, size or None,
                      0 if user["role"] == "admin" else 1))
        conn.commit()
        conn.close()
        d = {"sku": sku, "name": name, "barcode": barcode, "qty": 0, "location": location,
             "color": color, "size": size, "spu_id": spu["id"], "spu_code": spu["code"]}
        if qty > 0:
            if not location:
                location = auto_location(sku, "inbound")
            res = move_stock(user, "inbound", sku, location, qty, "", "扫码新建")
            d.update({"qty": qty, "location": location, "before": res["before"], "after": res["after"]})
        return self.send_json({"ok": True, "data": d,
                               "message": tr(self.lang(), "product_created", sku=sku, name=name)})

    def route_post(self):
        path = urlparse(self.path).path

        # 财务账号是只读角色：除改自己密码外，任何 POST 一律拒绝。
        # 放在最前面统一拦，避免以后新增写接口时漏判。
        if path not in ("/api/me/password", "/api/logout", "/api/wms/exports"):
            u0 = self.current_user()
            if u0 and (u0.get("role") or "") == "finance":
                raise BizError("finance_readonly")

        if path.startswith("/api/wms/v4/"):
            if self.wms_v4_post(path):
                return

        m = re.match(r"^/api/wms/orders/(\d+)/priority$", path)
        if m:
            user = self.require_login()
            if not user:
                return
            b = self.body_json()
            pri = (b.get("priority") or "normal").strip()
            if pri not in ("normal", "urgent", "critical"):
                raise BizError("order_prio_bad")
            conn = db()
            try:
                o = conn.execute("SELECT * FROM orders WHERE id=?", (int(m.group(1)),)).fetchone()
                if not o:
                    raise BizError("order_missing")
                conn.execute("UPDATE orders SET priority=? WHERE id=?", (pri, o["id"]))
                audit(conn, user, "order_priority", "order", o["id"], "%s -> %s" % (o["no"], pri))
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": o["id"], "no": o["no"], "priority": pri},
                                       "message": tr(self.lang(), "order_prio_set", no=o["no"], p=pri)}) or True
            finally:
                conn.close()

        if self.portal_post(path):
            return
        if self.wms_post(path):
            return

        if path == "/api/login":
            b = self.body_json()
            conn = db()
            u = conn.execute("SELECT * FROM users WHERE username=?", ((b.get("username") or "").strip(),)).fetchone()
            conn.close()
            if not u or not check_pw(b.get("password") or "", u["password_hash"]):
                raise BizError("login_failed")
            if (u["status"] or "active") != "active":
                raise BizError("user_disabled")
            sid = secrets.token_urlsafe(24)
            _session_gc()
            SESSIONS[sid] = {"user_id": u["id"], "username": u["username"], "role": u["role"], "name": u["name"]}
            SESSION_TS[sid] = time.time()
            return self.send_json({"ok": True, "user": SESSIONS[sid], "sid": sid},
                                  extra_headers={"Set-Cookie": (
                                      f"sid={sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL}")})

        if path == "/api/logout":
            sid = self._cookie().get("sid")
            SESSIONS.pop(sid, None)
            SESSION_TS.pop(sid, None)
            return self.send_json({"ok": True}, extra_headers={"Set-Cookie": "sid=; Path=/; Max-Age=0"})

        if path == "/api/users":
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_add")
            b = self.body_json()
            username = (b.get("username") or "").strip()
            name = (b.get("name") or "").strip()
            pw = b.get("password") or ""
            role = (b.get("role") or "operator").strip()
            if not username or len(username) < 3:
                raise BizError("user_need_username")
            if not name:
                raise BizError("user_need_name")
            if len(pw) < 6:
                raise BizError("user_pw_weak")
            if role not in ("admin", "operator", "finance"):
                raise BizError("user_bad_role")
            conn = db()
            if conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
                conn.close()
                raise BizError("user_exists", username=username)
            conn.execute("""INSERT INTO users(username,password_hash,role,name,created_at,status,must_change_password)
                            VALUES(?,?,?,?,?,'active',1)""",
                         (username, hash_pw(pw), role, name, now()))
            conn.commit()
            conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "user_created", username=username)})

        if path == "/api/me/password":
            user = self.require_login()
            if not user:
                return
            b = self.body_json()
            old, new = b.get("old") or "", b.get("new") or ""
            if len(new) < 6:
                raise BizError("user_pw_weak")
            conn = db()
            row = conn.execute("SELECT * FROM users WHERE id=?", (user["user_id"],)).fetchone()
            if not row or not check_pw(old, row["password_hash"]):
                conn.close()
                raise BizError("user_pw_wrong")
            conn.execute("UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?",
                         (hash_pw(new), user["user_id"]))
            conn.commit()
            conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "user_pw_changed")})

        if path == "/api/movements":
            user = self.require_login()
            if not user:
                return
            b = self.body_json()
            sku = (b.get("sku") or "").strip()
            loc = (b.get("location") or "").strip()
            if not loc and b.get("auto"):
                loc = auto_location(sku, b.get("type"))
            res = move_stock(user, b.get("type"), sku, loc,
                             b.get("qty"), b.get("batch") or "", b.get("remark") or "",
                             courier=(b.get("courier") or "").strip(),
                             tracking_no=(b.get("tracking_no") or "").strip())
            key = "inbound_ok" if res["type"] == "inbound" else "outbound_ok"
            return self.send_json({"ok": True, "data": res,
                                   "message": tr(self.lang(), key, name=res["name"], qty=res["qty"],
                                                 before=res["before"], after=res["after"])})

        if path == "/api/stock/adjust":
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("adjust_admin")
            b = self.body_json()
            sku = (b.get("sku") or "").strip()
            loc = (b.get("location") or "").strip()
            reason = (b.get("reason") or "").strip()
            try:
                qty = int(b.get("qty"))
            except (TypeError, ValueError):
                raise BizError("adjust_qty_bad")
            if qty < 0:
                raise BizError("adjust_qty_bad")
            if not loc:
                raise BizError("need_location")
            conn = db()
            try:
                conn.execute("BEGIN IMMEDIATE")
                p = conn.execute("""SELECT * FROM products
                                    WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'""",
                                 (sku, sku)).fetchone()
                if not p:
                    conn.execute("ROLLBACK")
                    raise BizError("adjust_no_product", sku=sku)
                row = conn.execute("SELECT qty FROM stock WHERE product_id=? AND location=?",
                                   (p["id"], loc)).fetchone()
                before = row["qty"] if row else 0
                diff = qty - before
                if diff == 0:
                    conn.execute("ROLLBACK")
                    return self.send_json({"ok": True,
                                           "data": {"sku": p["sku"], "location": loc,
                                                    "before": before, "after": qty, "diff": 0},
                                           "message": tr(self.lang(), "adjust_same", qty=qty)})
                if row:
                    conn.execute("UPDATE stock SET qty=?, updated_at=? WHERE product_id=? AND location=?",
                                 (qty, now(), p["id"], loc))
                else:
                    conn.execute("INSERT INTO stock(product_id,location,qty,updated_at) VALUES(?,?,?,?)",
                                 (p["id"], loc, qty, now()))
                apply_stock_delta(conn, p["id"], loc, diff)
                conn.execute("""INSERT INTO movements(type,product_id,location,qty,batch,operator_id,
                                reference_no,remark,channel,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)""",
                             ("adjust", p["id"], loc, diff, "", user["user_id"], "STOCKTAKE",
                              reason, "warehouse", now()))
                conn.execute("COMMIT")
                return self.send_json({"ok": True,
                                       "data": {"sku": p["sku"], "name": p["name"], "location": loc,
                                                "before": before, "after": qty, "diff": diff},
                                       "message": tr(self.lang(), "adjust_ok", name=p["name"],
                                                     before=before, after=qty,
                                                     diff=("+" + str(diff) if diff > 0 else str(diff)))})
            except BizError:
                raise
            except Exception as e:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise BizError("stock_fail", err=e)
            finally:
                conn.close()

        if path == "/api/spus":
            user = self.require_login()
            if not user:
                return
            b = self.body_json()
            name = (b.get("name") or "").strip()
            if not name:
                raise BizError("sku_name_required")
            # 仓务员也能建，但只能是「最小档案」，落库后标记待完善，由管理员补商务信息
            review = 0 if user["role"] == "admin" else 1
            conn = db()
            want = (b.get("code") or "").strip().upper()
            if want:
                if conn.execute("SELECT id FROM spus WHERE UPPER(code)=UPPER(?)", (want,)).fetchone():
                    conn.close()
                    raise BizError("sku_exists", sku=want)
                code = want
            else:
                code = next_spu_code(conn)
            cur = conn.execute("""INSERT INTO spus(code,name,category,brand,unit,created_at,needs_review,customer_id,supplier_name,supplier_contact)
                                  VALUES(?,?,?,?,?,?,?,?,?,?)""",
                               (code, name, b.get("category") or "", b.get("brand") or "",
                                b.get("unit") or "件", now(), review,
                                b.get("customer_id") or None, b.get("supplier_name") or "",
                                b.get("supplier_contact") or ""))
            spu_id = cur.lastrowid
            conn.close()
            return self.send_json({"ok": True, "data": {"id": spu_id, "code": code, "name": name}})

        if path == "/api/carton":
            user = self.require_login()
            if not user:
                return
            b = self.body_json()
            code = (b.get("barcode") or "").strip()
            if not code:
                raise BizError("sku_name_required")
            items = b.get("items") or []
            if not items:
                raise BizError("ias.needAny")
            conn = db()
            rows = []
            for it in items:
                sku = (it.get("sku") or "").strip()
                p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'", (sku,)).fetchone()
                if not p:
                    conn.close()
                    raise BizError("product_not_found", sku=sku)
                rows.append((p["id"], int(it.get("qty") or 0), p["spu_id"]))
            spu_id = b.get("spu_id") or (rows[0][2] if rows else None)
            cur = conn.execute("SELECT id FROM cartons WHERE barcode=?", (code,)).fetchone()
            if cur:
                cid = cur["id"]
                conn.execute("UPDATE cartons SET spu_id=?, name=?, created_at=? WHERE id=?",
                             (spu_id, b.get("name") or "", now(), cid))
                conn.execute("DELETE FROM carton_items WHERE carton_id=?", (cid,))
            else:
                cur = conn.execute("INSERT INTO cartons(barcode,spu_id,name,created_at) VALUES(?,?,?,?)",
                                   (code, spu_id, b.get("name") or "", now()))
                cid = cur.lastrowid
            for pid, q, _ in rows:
                conn.execute("INSERT INTO carton_items(carton_id,product_id,qty) VALUES(?,?,?)", (cid, pid, q))
            conn.commit()
            conn.close()
            return self.send_json({"ok": True, "data": {"barcode": code, "count": len(rows)},
                                   "message": tr(self.lang(), "carton_saved", n=len(rows))})

        if path == "/api/carton/inbound":
            user = self.require_login()
            if not user:
                return
            b = self.body_json()
            code = (b.get("barcode") or "").strip()
            loc = (b.get("location") or "").strip()
            items = [it for it in (b.get("items") or []) if int(it.get("qty") or 0) > 0]
            if not items:
                raise BizError("ias.needAny")
            done, total = [], 0
            for it in items:
                sku = (it.get("sku") or "").strip()
                q = int(it.get("qty") or 0)
                res = move_stock(user, "inbound", sku, loc or auto_location(sku, "inbound"), q, "", ("外箱 " + code) if code else "整箱入库")
                done.append({"sku": sku, "qty": q, "after": res.get("after")})
                total += q
            return self.send_json({"ok": True, "data": done, "total": total,
                                   "message": tr(self.lang(), "carton_inbound", n=len(done), total=total)})

        if path.startswith("/api/spus/") and path.endswith("/variants"):
            user = self.require_login()
            if not user:
                return
            review = 0 if user["role"] == "admin" else 1
            try:
                spu_id = int(path.split("/")[3])
            except (ValueError, IndexError):
                return self.send_error(404, "Not Found")
            b = self.body_json()

            # 形态二：pairs = [{color, size, qty, safety_stock, location}] —— 一组一组精确给
            if isinstance(b.get("pairs"), list):
                pairs = b["pairs"][:300]
                conn = db()
                spu = conn.execute("SELECT * FROM spus WHERE id=?", (spu_id,)).fetchone()
                if not spu:
                    conn.close()
                    return self.send_error(404, "Not Found")
                barcode = (b.get("barcode") or "").strip()
                single = len(pairs) == 1
                if barcode and conn.execute("SELECT 1 FROM products WHERE barcode=?", (barcode,)).fetchone():
                    conn.close()
                    raise BizError("barcode_exists", code=barcode)
                made, skipped, seen = [], 0, set()
                for it in pairs:
                    c = str(it.get("color") or "").strip()
                    z = str(it.get("size") or "").strip()
                    if (c, z) in seen:
                        skipped += 1
                        continue
                    seen.add((c, z))
                    dup = conn.execute("""SELECT 1 FROM products WHERE spu_id=? AND status='active'
                                          AND COALESCE(color,'')=? AND COALESCE(size,'')=?""",
                                       (spu_id, c, z)).fetchone()
                    if dup:
                        skipped += 1
                        continue
                    made.append(add_variant(conn, user, spu, c, z, barcode if single else "",
                                            it.get("safety_stock") or b.get("safety_stock") or 0,
                                            it.get("qty") or 0,
                                            (it.get("location") or b.get("location") or "").strip(),
                                            needs_review=review))
                conn.close()
                msg = ("variants_skipped" if skipped else "variants_created")
                return self.send_json({"ok": True, "data": made, "skipped": skipped,
                                       "message": tr(self.lang(), msg, n=len(made), k=skipped)})

            colors = b.get("colors")
            sizes = b.get("sizes")
            if colors is None and b.get("color"):
                colors = [b.get("color")]
            if sizes is None and b.get("size"):
                sizes = [b.get("size")]
            colors = [str(c).strip() for c in (colors or []) if str(c).strip()] or [""]
            sizes = [str(v).strip() for v in (sizes or []) if str(v).strip()] or [""]
            if len(colors) * len(sizes) > 300:
                raise BizError("matrix_too_big")
            conn = db()
            spu = conn.execute("SELECT * FROM spus WHERE id=?", (spu_id,)).fetchone()
            if not spu:
                conn.close()
                return self.send_error(404, "Not Found")
            barcode = (b.get("barcode") or "").strip()
            if barcode and conn.execute("SELECT 1 FROM products WHERE barcode=?", (barcode,)).fetchone():
                conn.close()
                raise BizError("barcode_exists", code=barcode)
            single = len(colors) == 1 and len(sizes) == 1
            made = []
            skipped = 0
            for c in colors:
                for z in sizes:
                    dup = conn.execute("""SELECT 1 FROM products WHERE spu_id=? AND status='active'
                                          AND COALESCE(color,'')=? AND COALESCE(size,'')=?""",
                                       (spu_id, c, z)).fetchone()
                    if dup:
                        skipped += 1
                        continue
                    made.append(add_variant(conn, user, spu, c, z, barcode if single else "",
                                            b.get("safety_stock") or 0, b.get("qty") or 0,
                                            (b.get("location") or "").strip(),
                                            needs_review=review))
            conn.close()
            msg = ("variants_skipped" if skipped else "variants_created")
            return self.send_json({"ok": True, "data": made, "skipped": skipped,
                                   "message": tr(self.lang(), msg, n=len(made), k=skipped)})

        if path == "/api/products/quick":
            user = self.require_login()
            if not user:
                return
            return self.quick_create(user)

        if path == "/api/products":
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_add")
            b = self.body_json()
            sku = (b.get("sku") or "").strip().upper()
            name = (b.get("name") or "").strip()
            if not sku or not name:
                raise BizError("sku_name_required")
            try:
                safety = int(b.get("safety_stock") or 0)
            except ValueError:
                raise BizError("safety_number")
            barcode = (b.get("barcode") or "").strip() or None
            conn = db()
            if barcode and conn.execute("SELECT id FROM products WHERE barcode=?", (barcode,)).fetchone():
                conn.close()
                raise BizError("barcode_exists", code=barcode)
            try:
                conn.execute("""INSERT INTO products(sku,barcode,name,category,unit,safety_stock,status,created_at)
                                VALUES(?,?,?,?,?,?,'active',?)""",
                             (sku, barcode, name, b.get("category") or "", b.get("unit") or "件", safety, now()))
            except sqlite3.IntegrityError:
                conn.close()
                raise BizError("sku_exists", sku=sku)
            conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "product_added", sku=sku)})

        return self.send_error(404, "Not Found")

    # ---------- PUT ----------
    def route_put(self):
        path = urlparse(self.path).path

        if self.portal_put(path):
            return

        if path.startswith("/api/users/"):
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_add")
            try:
                uid = int(path.rsplit("/", 1)[-1])
            except ValueError:
                return self.send_error(404, "Not Found")
            b = self.body_json()
            conn = db()
            row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not row:
                conn.close()
                raise BizError("user_missing")
            name = (b.get("name") or row["name"] or "").strip()
            role = (b.get("role") or row["role"]).strip()
            status = (b.get("status") or (row["status"] or "active")).strip()
            if role not in ("admin", "operator"):
                conn.close()
                raise BizError("user_bad_role")
            # 护栏：不能把自己停用/降级
            if uid == user["user_id"] and (status != "active" or role != row["role"]):
                conn.close()
                raise BizError("user_self")
            # 护栏：系统里至少要留一个启用中的管理员
            active_admins = conn.execute(
                "SELECT COUNT(*) c FROM users WHERE role='admin' AND COALESCE(status,'active')='active'").fetchone()["c"]
            losing_admin = (row["role"] == "admin" and (row["status"] or "active") == "active") \
                           and (role != "admin" or status != "active")
            if losing_admin and active_admins <= 1:
                conn.close()
                raise BizError("user_last_admin")
            conn.execute("UPDATE users SET name=?, role=?, status=? WHERE id=?", (name, role, status, uid))
            msg = tr(self.lang(), "user_updated", username=row["username"])
            pw = b.get("password") or ""
            if pw:
                if len(pw) < 6:
                    conn.close()
                    raise BizError("user_pw_weak")
                conn.execute("UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?",
                             (hash_pw(pw), uid))
                msg = tr(self.lang(), "user_pw_reset", username=row["username"])
            conn.commit()
            conn.close()
            # 角色/状态变了就让他现有会话失效
            for sid, sess in list(SESSIONS.items()):
                if sess.get("user_id") == uid:
                    sess["role"] = role
                    if status != "active":
                        SESSIONS.pop(sid, None)
            return self.send_json({"ok": True, "message": msg})

        if path.startswith("/api/spus/") and path.endswith("/color"):
            # 改颜色名（该款式下所有该颜色的 SKU 一起改）
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_edit")
            try:
                spu_id = int(path.split("/")[3])
            except (ValueError, IndexError):
                return self.send_error(404, "Not Found")
            b = self.body_json()
            old = (b.get("from") or "").strip()
            new = (b.get("to") or "").strip()
            if not old or not new:
                raise BizError("field_required")
            conn = db()
            n = conn.execute("SELECT COUNT(*) c FROM products WHERE spu_id=? AND color=?",
                             (spu_id, old)).fetchone()["c"]
            if not n:
                conn.close()
                raise BizError("record_absent")
            dup = conn.execute("SELECT COUNT(*) c FROM products WHERE spu_id=? AND color=?",
                               (spu_id, new)).fetchone()["c"]
            if dup:
                conn.close()
                raise BizError("exists")
            conn.execute("UPDATE products SET color=? WHERE spu_id=? AND color=?", (new, spu_id, old))
            conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "saved")})

        if path.startswith("/api/spus/") and path.count("/") == 3:
            # 改款式主数据（名称 / 分类 / 品牌 / 货品来源公司 / 联系方式）
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_edit")
            try:
                spu_id = int(path.split("/")[3])
            except (ValueError, IndexError):
                return self.send_error(404, "Not Found")
            b = self.body_json()
            conn = db()
            spu = conn.execute("SELECT * FROM spus WHERE id=?", (spu_id,)).fetchone()
            if not spu:
                conn.close()
                return self.send_error(404, "Not Found")
            name = (b.get("name") or spu["name"]).strip()
            if not name:
                conn.close()
                raise BizError("sku_name_required")
            def _keep(k):
                return b.get(k) if k in b else spu[k]

            conn.execute("""UPDATE spus SET name=?, category=?, brand=?, supplier_name=?,
                                   supplier_contact=?, unit=?, needs_review=0, customer_id=?,
                                   hs_code=?, origin_country=?, declared_name=?, net_weight=?, cbm=?,
                                   customer_po=?, customer_style=?, cut_po=?, unit_price=?, currency=?
                            WHERE id=?""",
                         (name,
                          (b.get("category") if "category" in b else spu["category"]) or "",
                          (b.get("brand") if "brand" in b else spu["brand"]) or "",
                          (b.get("supplier_name") if "supplier_name" in b else spu["supplier_name"]) or "",
                          (b.get("supplier_contact") if "supplier_contact" in b else spu["supplier_contact"]) or "",
                          (b.get("unit") if "unit" in b else spu["unit"]) or "件",
                          (b.get("customer_id") if "customer_id" in b else spu["customer_id"]) or None,
                          _keep("hs_code"), _keep("origin_country"), _keep("declared_name"),
                          _keep("net_weight"), _keep("cbm"),
                          _keep("customer_po"), _keep("customer_style"), _keep("cut_po"),
                          _keep("unit_price"), _keep("currency") or "USD",
                          spu_id))
            # 规格上的名称跟随款式名（规格名 = 款式名）
            conn.execute("UPDATE products SET name=? WHERE spu_id=?", (name, spu_id))
            # 分类/单位也同步到规格，报表才一致
            conn.execute("UPDATE products SET category=?, unit=? WHERE spu_id=?",
                         ((b.get("category") if "category" in b else spu["category"]) or "",
                          (b.get("unit") if "unit" in b else spu["unit"]) or "件", spu_id))
            conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "saved")})

        if path.startswith("/api/products/"):
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_edit")
            pid = int(path.rsplit("/", 1)[-1])
            b = self.body_json()
            conn = db()
            p = conn.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone()
            if not p:
                conn.close()
                raise BizError("product_absent")
            barcode = p["barcode"]
            if "barcode" in b:
                barcode = (b.get("barcode") or "").strip() or None
                if barcode:
                    dup = conn.execute("SELECT id FROM products WHERE barcode=? AND id<>?",
                                       (barcode, pid)).fetchone()
                    if dup:
                        conn.close()
                        raise BizError("barcode_exists", code=barcode)
            color = b["color"].strip() if "color" in b else p["color"]
            size = b["size"].strip() if "size" in b else p["size"]
            def _pk(k, cur, cast=None):
                if k not in b:
                    return cur
                v = b.get(k)
                if v in (None, ""):
                    return None
                return cast(v) if cast else v

            conn.execute("""UPDATE products SET name=?, category=?, unit=?, safety_stock=?, barcode=?,
                                   color=?, size=?, status=?,
                                   pcs_per_ctn=?, ctn_count=?, ctn_no_from=?, ctn_no_to=?,
                                   ctn_l=?, ctn_w=?, ctn_h=?, dim_unit=?, ctn_nw=?, ctn_gw=?,
                                   needs_review=0 WHERE id=?""",
                         (b.get("name") or p["name"], b.get("category") or p["category"],
                          b.get("unit") or p["unit"], int(b.get("safety_stock") or p["safety_stock"]),
                          barcode, color or None, size or None,
                          (b.get("status") or p["status"] or "active"),
                          _pk("pcs_per_ctn", p["pcs_per_ctn"], int),
                          _pk("ctn_count", p["ctn_count"], int),
                          _pk("ctn_no_from", p["ctn_no_from"], int),
                          _pk("ctn_no_to", p["ctn_no_to"], int),
                          _pk("ctn_l", p["ctn_l"], float), _pk("ctn_w", p["ctn_w"], float),
                          _pk("ctn_h", p["ctn_h"], float),
                          _pk("dim_unit", p["dim_unit"]) or "cm",
                          _pk("ctn_nw", p["ctn_nw"], float), _pk("ctn_gw", p["ctn_gw"], float),
                          pid))
            conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "saved")})
        return self.send_error(404, "Not Found")


    # ---------- DELETE ----------
    def route_delete(self):
        path = urlparse(self.path).path

        if self.portal_delete(path):
            return

        # 删除整个款式（有库存拒绝；有历史流水则停用）
        if path.startswith("/api/spus/") and path.count("/") == 3:
            user = self.require_login()
            if not user:
                return
            if user["role"] != "admin":
                raise BizError("admin_del")
            try:
                spu_id = int(path.split("/")[3])
            except (ValueError, IndexError):
                return self.send_error(404, "Not Found")
            conn = db()
            spu = conn.execute("SELECT * FROM spus WHERE id=?", (spu_id,)).fetchone()
            if not spu:
                conn.close()
                raise BizError("spu_missing")
            stock_sum = conn.execute("""SELECT COALESCE(SUM(s.qty),0) q FROM stock s
                                        JOIN products p ON p.id=s.product_id WHERE p.spu_id=?""",
                                     (spu_id,)).fetchone()["q"]
            if stock_sum > 0:
                conn.close()
                raise BizError("spu_has_stock", code=spu["code"], qty=stock_sum)
            pid_rows = conn.execute("SELECT id FROM products WHERE spu_id=?", (spu_id,)).fetchall()
            moved = 0
            for r in pid_rows:
                moved += conn.execute("SELECT COUNT(*) c FROM movements WHERE product_id=?",
                                      (r["id"],)).fetchone()["c"]
            if moved:
                conn.execute("UPDATE products SET status='inactive' WHERE spu_id=?", (spu_id,))
                conn.execute("UPDATE spus SET status='inactive' WHERE id=?", (spu_id,))
                conn.close()
                return self.send_json({"ok": True, "message": tr(self.lang(), "spu_archived", code=spu["code"])})
            conn.execute("DELETE FROM stock WHERE product_id IN (SELECT id FROM products WHERE spu_id=?)", (spu_id,))
            conn.execute("DELETE FROM products WHERE spu_id=?", (spu_id,))
            conn.execute("DELETE FROM spus WHERE id=?", (spu_id,))
            conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "spu_deleted", code=spu["code"])})

        if not path.startswith("/api/products/"):
            return self.send_error(404, "Not Found")
        user = self.require_login()
        if not user:
            return
        if user["role"] != "admin":
            raise BizError("admin_del")
        try:
            pid = int(path.rsplit("/", 1)[-1])
        except ValueError:
            raise BizError("product_absent")
        conn = db()
        p = conn.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone()
        if not p:
            conn.close()
            raise BizError("product_absent")
        have = conn.execute("SELECT COALESCE(SUM(qty),0) q FROM stock WHERE product_id=?",
                            (pid,)).fetchone()["q"]
        if have > 0:
            conn.close()
            raise BizError("delete_has_stock", sku=p["sku"], qty=have)
        used = conn.execute("SELECT COUNT(*) c FROM movements WHERE product_id=?",
                            (pid,)).fetchone()["c"]
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute("DELETE FROM stock WHERE product_id=?", (pid,))
            if used:
                conn.execute("UPDATE products SET status='archived' WHERE id=?", (pid,))
            else:
                conn.execute("DELETE FROM products WHERE id=?", (pid,))
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            conn.close()
            raise
        conn.close()
        if used:
            return self.send_json({"ok": True, "archived": True,
                                   "message": tr(self.lang(), "product_archived", sku=p["sku"])})
        return self.send_json({"ok": True, "message": tr(self.lang(), "product_deleted", sku=p["sku"])})


    # ================= 3PL portal methods =================
    def portal_handles(self, path):
        return (path.startswith("/api/customers") or path.startswith("/api/clients") or path.startswith("/api/asns")
                or path.startswith("/api/orders") or path.startswith("/api/reports")
                or path.startswith("/api/audits"))

    # ---------------- GET ----------------
    # ================= EverOn-style WMS API =================
    def wms_handles(self, path):
        return path.startswith("/api/wms/")

    def _order_items(self, conn, oid):
        return conn.execute("""SELECT i.*, IFNULL(p.sku,'') sku, IFNULL(p.barcode,'') barcode,
                                  IFNULL(p.name,'') name, IFNULL(p.color,'') color, IFNULL(p.size,'') size,
                                  IFNULL((SELECT SUM(st.qty) FROM stock st WHERE st.product_id=p.id),0) on_hand
                               FROM order_items i LEFT JOIN products p ON p.id=i.product_id
                               WHERE i.order_id=? ORDER BY i.id""", (oid,)).fetchall()

    def _allocated_qty(self, conn, product_id):
        return conn.execute("""SELECT IFNULL(SUM(i.allocated_qty - i.shipped_qty),0) q
                               FROM order_items i JOIN orders o ON o.id=i.order_id
                               WHERE i.product_id=? AND o.status NOT IN ('loaded','shipped','cancelled')""",
                            (product_id,)).fetchone()["q"]

    def _order_status_map(self, st):
        """V3 出库单五态：created（待发运）/ packed（已备货待提）/ partial（部分发出）
        / shipped（已发完）/ cancelled（已作废）。更老的状态统一归一。"""
        return {"draft": "created", "allocated": "created", "batched": "created",
                "picked": "created", "packed": "packed", "loaded": "shipped",
                "shipped": "shipped", "closed": "shipped", "cancelled": "cancelled"}.get(st, st)

    def wms_get(self, path, qs):
        if not self.wms_handles(path):
            return False
        user = self.require_login()
        if not user:
            return True
        if self.wms_vas_get(path, qs, user):
            return True
        if self.wms_qc_get(path, qs, user):
            return True
        if path == "/api/wms/logout":
            return False
        conn = db()
        try:
            if trade.get(self, path, qs, user, conn):
                return True
            if path == "/api/wms/barcodes":
                pid = int((qs.get("product_id", ["0"])[0] or 0))
                rows = conn.execute("""SELECT id, product_id, barcode, source, note, created_at
                                       FROM product_barcodes WHERE product_id=? ORDER BY id""", (pid,)).fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/home":
                g = lambda q, a=(): _first(conn.execute(q, a).fetchone())
                today = now()[:10]
                d = {
                    # 办公室视角：进来几批、压着几批、该发几张、有几笔差异要处理
                    "today_batches": g("SELECT COUNT(*) FROM asns WHERE IFNULL(voided_at,'')='' AND IFNULL(arrived_date,created_at) LIKE ?",
                                       (today + "%",)),
                    "earning_batches": g("""SELECT COUNT(*) FROM asns WHERE IFNULL(voided_at,'')=''
                                             AND IFNULL(charge_closed_at,'')=''"""),
                    "to_ship_orders": g("SELECT COUNT(*) FROM orders WHERE status IN ('created','partial')"),
                    "pending_diff": g("""SELECT COUNT(*) FROM asn_items i JOIN asns a ON a.id=i.asn_id
                                           WHERE IFNULL(a.voided_at,'')='' AND IFNULL(i.line_status,'ok')='pending'"""),
                    "diff_lines": g("""SELECT COUNT(*) FROM asn_items i JOIN asns a ON a.id=i.asn_id
                                         WHERE IFNULL(a.voided_at,'')='' AND IFNULL(i.diff_type,'') NOT IN ('','none')"""),
                    "today_in": g("SELECT IFNULL(SUM(qty),0) FROM movements WHERE type='inbound' AND substr(created_at,1,10)=?",
                                  (today,)),
                    "today_out": g("SELECT IFNULL(SUM(qty),0) FROM movements WHERE type='outbound' AND substr(created_at,1,10)=?",
                                   (today,)),
                    "urgent_orders": g("""SELECT COUNT(*) FROM orders WHERE IFNULL(priority,'normal')<>'normal'
                                            AND status IN ('created','partial')"""),
                    "vas_pending": g("SELECT COUNT(*) FROM vas_orders WHERE status IN ('pending','working')"),
                    "in_stock_pcs": g("SELECT IFNULL(SUM(qty),0) FROM stock"),
                    "draft_shipments": g("SELECT COUNT(*) FROM shipments WHERE status='draft'"),
                    "low_stock": g("""SELECT COUNT(*) FROM (
                                        SELECT p.id FROM products p
                                          JOIN stock st ON st.product_id=p.id
                                         WHERE p.status='active' AND IFNULL(p.safety_stock,0)>0
                                         GROUP BY p.id HAVING IFNULL(SUM(st.qty),0) < p.safety_stock)"""),
                }
                loads = conn.execute("""
                    SELECT s.id, s.no, s.status, s.ship_date, IFNULL(s.mode,'sea') mode, IFNULL(s.carrier,'') carrier,
                      IFNULL(c.name,'') customer,
                      (SELECT COUNT(DISTINCT si.order_id) FROM shipment_items si WHERE si.shipment_id=s.id) orders,
                      (SELECT IFNULL(SUM(si.qty),0) FROM shipment_items si WHERE si.shipment_id=s.id) qty
                    FROM shipments s LEFT JOIN customers c ON c.id=s.customer_id
                    WHERE s.status IN ('draft','confirmed') ORDER BY s.id DESC LIMIT 100""").fetchall()
                orders = conn.execute("""
                    SELECT o.no, o.id, o.status, IFNULL(o.priority,'normal') priority, IFNULL(c.name,'') customer,
                      o.carrier, o.created_at, IFNULL(o.due_date,'') due_date,
                      (SELECT IFNULL(SUM(qty),0) FROM order_items i WHERE i.order_id=o.id) qty,
                      (SELECT IFNULL(SUM(shipped_qty),0) FROM order_items i WHERE i.order_id=o.id) shipped,
                      (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) lines
                    FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
                    WHERE o.status IN ('created','partial')
                    ORDER BY CASE IFNULL(o.priority,'normal') WHEN 'critical' THEN 0
                             WHEN 'urgent' THEN 1 ELSE 2 END, o.id DESC LIMIT 100""").fetchall()
                return self.send_json({"ok": True, "data": d,
                                       "loads": [dict(r) for r in loads],
                                       "orders": [dict(r) for r in orders]}) or True

            if path == "/api/wms/items":
                q = (qs.get("q") or [""])[0].strip()
                sql = """
                  SELECT p.id, p.sku, p.barcode, p.name, p.color, p.size, p.safety_stock,
                    IFNULL(s.hs_code,'') hs_code, IFNULL(s.origin_country,'') origin_country,
                    IFNULL(s.declared_name,'') declared_name, IFNULL(s.net_weight,0) net_weight,
                    IFNULL(s.cbm,0) cbm, IFNULL(s.code,'') spu,
                    IFNULL(s.customer_po,'') customer_po, IFNULL(s.customer_style,'') customer_style,
                    IFNULL(s.unit_price,0) unit_price, IFNULL(s.currency,'USD') currency,
                    IFNULL(s.desc_en,'') desc_en,
                    IFNULL(p.pcs_per_ctn,0) pcs_per_ctn, IFNULL(p.ctn_count,0) ctn_count,
                    IFNULL(p.ctn_no_from,0) ctn_no_from, IFNULL(p.ctn_no_to,0) ctn_no_to,
                    IFNULL(p.ctn_l,0) ctn_l, IFNULL(p.ctn_w,0) ctn_w, IFNULL(p.ctn_h,0) ctn_h,
                    IFNULL(p.ctn_nw,0) ctn_nw, IFNULL(p.ctn_gw,0) ctn_gw,
                    IFNULL(c.name,'') customer, IFNULL(SUM(st.qty),0) on_hand,
                    GROUP_CONCAT(st.location || ':' || st.qty, ', ') locations,
                    (SELECT GROUP_CONCAT(DISTINCT IFNULL(l.container_no,''))
                       FROM stock_lots sl JOIN lots l ON l.id=sl.lot_id
                      WHERE sl.product_id=p.id AND sl.qty>0 AND IFNULL(l.container_no,'')<>'') containers
                  FROM products p
                  LEFT JOIN spus s ON s.id=p.spu_id
                  LEFT JOIN customers c ON c.id=s.customer_id
                  LEFT JOIN stock st ON st.product_id=p.id AND st.qty>0
                  WHERE p.status='active'"""
                args = []
                if q:
                    sql += " AND (p.sku LIKE ? OR p.name LIKE ? OR p.barcode LIKE ?)"
                    args = ["%%%s%%" % q] * 3
                sql += (" GROUP BY p.id, s.hs_code, s.origin_country, s.declared_name,"
                        " s.net_weight, s.cbm, s.code, s.customer_po, s.customer_style,"
                        " s.unit_price, s.currency, s.desc_en, c.name ORDER BY p.sku")
                rows = conn.execute(sql, args).fetchall()
                out = []
                for r in rows:
                    d = dict(r)
                    d["allocated"] = self._allocated_qty(conn, conn.execute(
                        "SELECT id FROM products WHERE sku=?", (r["sku"],)).fetchone()["id"])
                    d["available"] = d["on_hand"] - d["allocated"]
                    out.append(d)
                return self.send_json({"ok": True, "data": out}) or True

            if path == "/api/wms/aliases":
                cid = int((qs.get("customer_id") or ["0"])[0] or 0)
                sql = """SELECT a.id, a.customer_id, a.alias, a.source, a.created_at,
                                p.sku, p.name, IFNULL(p.color,'') color, IFNULL(p.size,'') size
                         FROM product_aliases a JOIN products p ON p.id=a.product_id"""
                args = []
                if cid:
                    sql += " WHERE IFNULL(a.customer_id,0)=?"
                    args.append(cid)
                sql += " ORDER BY a.id DESC LIMIT 500"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            if path == "/api/wms/import/profiles":
                cid = int((qs.get("customer_id") or ["0"])[0] or 0)
                sql = "SELECT * FROM import_profiles"
                args = []
                if cid:
                    sql += " WHERE IFNULL(customer_id,0)=?"
                    args.append(cid)
                sql += " ORDER BY id DESC"
                rows = []
                for r in conn.execute(sql, args):
                    d = dict(r)
                    try:
                        d["header_map"] = json.loads(d.get("header_map") or "{}")
                    except ValueError:
                        d["header_map"] = {}
                    rows.append(d)
                return self.send_json({"ok": True, "data": rows}) or True

            if path == "/api/wms/import/template":
                kind = (qs.get("kind") or ["out"])[0]
                en = self.lang() == "en"
                sample_item = "Hooded Sweatshirt" if en else "连帽卫衣"
                if kind == "in":
                    head_row = ["Style", "Item", "Color", "Size", "Qty", "Cartons", "G.W.(lbs)", "CBM"]
                    demo = [["SPU-1001", sample_item, "Black", "M", "120", "6", "38.5", "0.42"]]
                else:
                    head_row = ["Style", "Item", "Color", "Size", "Qty"]
                    demo = [["SPU-1001", sample_item, "Black", "M", "120"]]
                buf = _csv_bytes(demo, head_row, "en" if en else "zh")
                body_b = buf if isinstance(buf, bytes) else str(buf).encode("utf-8-sig")
                if not body_b.startswith(b"\xef\xbb\xbf"):
                    body_b = b"\xef\xbb\xbf" + body_b
                self.send_response(200)
                self.send_header("Content-Type", "text/csv; charset=utf-8")
                self.send_header("Content-Disposition", 'attachment; filename="import_template_%s.csv"' % kind)
                self.send_header("Content-Length", str(len(body_b)))
                self.end_headers()
                self.wfile.write(body_b)
                return True

            if path == "/api/wms/recycle":
                if user["role"] != "admin":
                    raise BizError("admin_only")
                out = []
                for r in conn.execute("""SELECT id, name, IFNULL(deleted_at,'') deleted_at FROM customers
                                          WHERE IFNULL(deleted_at,'')<>'' ORDER BY deleted_at DESC"""):
                    out.append({"kind": "customer", "id": r["id"], "name": r["name"], "deleted_at": r["deleted_at"]})
                for r in conn.execute("""SELECT code, COALESCE(description,'') descr, IFNULL(deleted_at,'') deleted_at
                                          FROM locations WHERE IFNULL(deleted_at,'')<>'' ORDER BY deleted_at DESC"""):
                    out.append({"kind": "location", "id": r["code"], "name": r["code"],
                                "note": r["descr"] or "", "deleted_at": r["deleted_at"]})
                out.sort(key=lambda x: x.get("deleted_at") or "", reverse=True)
                return self.send_json({"ok": True, "data": out}) or True

            if path == "/api/wms/locations":
                rows = conn.execute("""
                    SELECT l.code, COALESCE(l.aisle,'') aisle, COALESCE(l.spot,'') spot,
                      COALESCE(l.description,'') descr, COALESCE(l.description_en,'') descr_en,
                      (SELECT COUNT(DISTINCT st.product_id) FROM stock st WHERE st.location=l.code AND st.qty>0) skus,
                      (SELECT IFNULL(SUM(st.qty),0) FROM stock st WHERE st.location=l.code) qty
                    FROM locations l WHERE IFNULL(l.deleted_at,'')='' ORDER BY l.code""").fetchall()
                _loc = []
                for r in rows:
                    _d = dict(r)
                    # 中文原文才给英文对照，避免英文模式下「Zone A, Row 1 Zone A · Row 1」重复
                    if not re.search(r'[\u4e00-\u9fff]', _d.get('descr') or ''):
                        _d['descr_en'] = ''
                    _loc.append(_d)
                return self.send_json({"ok": True, "data": _loc}) or True

            if path == "/api/wms/asns":
                st = (qs.get("status") or [""])[0]
                sql = """SELECT a.*, IFNULL(c.name,'') customer,
                          (SELECT COUNT(*) FROM asn_items i WHERE i.asn_id=a.id) lines,
                          (SELECT IFNULL(SUM(expected_qty),0) FROM asn_items i WHERE i.asn_id=a.id) expected,
                          (SELECT IFNULL(SUM(received_qty),0) FROM asn_items i WHERE i.asn_id=a.id) received,
                          (SELECT IFNULL(SUM(i.received_qty - IFNULL(i.shipped_qty,0)),0) FROM asn_items i
                             WHERE i.asn_id=a.id AND IFNULL(i.line_status,'ok')='ok') remaining,
                          (SELECT IFNULL(SUM(i.received_qty),0) FROM asn_items i
                             WHERE i.asn_id=a.id AND IFNULL(i.line_status,'ok')='ok') posted,
                          (SELECT COUNT(*) FROM asn_items i WHERE i.asn_id=a.id
                             AND IFNULL(i.diff_type,'') NOT IN ('','none')) diff_lines,
                          (SELECT COUNT(*) FROM asn_items i WHERE i.asn_id=a.id
                             AND IFNULL(i.line_status,'ok')='pending') pending_lines
                         FROM asns a LEFT JOIN customers c ON c.id=a.customer_id WHERE 1=1"""
                args = []
                if st:
                    sql += " AND a.status=?"
                    args.append(st)
                sql += " ORDER BY a.id DESC"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            m = re.match(r"^/api/wms/asns/(\d+)$", path)
            if m:
                aid = int(m.group(1))
                a = conn.execute("""SELECT a.*, IFNULL(c.name,'') customer FROM asns a
                                    LEFT JOIN customers c ON c.id=a.customer_id WHERE a.id=?""", (aid,)).fetchone()
                if not a:
                    raise BizError("asn_missing")
                d = dict(a)
                d["remaining"] = batch_remaining(conn, aid)
                d["posted"] = int(_first(conn.execute(
                    "SELECT IFNULL(SUM(received_qty),0) FROM asn_items WHERE asn_id=? AND IFNULL(line_status,'ok')='ok'",
                    (aid,)).fetchone()) or 0)
                d["diff_lines"] = _first(conn.execute(
                    "SELECT COUNT(*) FROM asn_items WHERE asn_id=? AND IFNULL(diff_type,'') NOT IN ('','none')",
                    (aid,)).fetchone()) or 0
                d["pending_lines"] = _first(conn.execute(
                    "SELECT COUNT(*) FROM asn_items WHERE asn_id=? AND IFNULL(line_status,'ok')='pending'",
                    (aid,)).fetchone()) or 0
                d["received_pcs"] = _first(conn.execute(
                    "SELECT IFNULL(SUM(received_qty),0) FROM asn_items WHERE asn_id=?", (aid,)).fetchone()) or 0
                items = [dict(r) for r in conn.execute("""
                    SELECT i.*, p.sku, p.name, IFNULL(p.color,'') color, IFNULL(p.size,'') size,
                           IFNULL(s.code,'') spu, IFNULL(s.name,'') spu_name,
                           (i.received_qty - IFNULL(i.shipped_qty,0)) remain
                    FROM asn_items i JOIN products p ON p.id=i.product_id
                    LEFT JOIN spus s ON s.id=p.spu_id
                    WHERE i.asn_id=? ORDER BY p.sku""", (aid,)).fetchall()]
                ships = []
                return self.send_json({"ok": True, "data": d, "items": items, "shipments": ships}) or True

            if path == "/api/wms/shipments":
                st = (qs.get("status") or [""])[0]
                sql = """SELECT s.*, IFNULL(c.name,'') customer,
                          (SELECT COUNT(DISTINCT si.order_id) FROM shipment_items si WHERE si.shipment_id=s.id) orders,
                          (SELECT IFNULL(SUM(si.qty),0) FROM shipment_items si WHERE si.shipment_id=s.id) qty,
                          (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id=s.id) lines
                         FROM shipments s LEFT JOIN customers c ON c.id=s.customer_id WHERE 1=1"""
                args = []
                if st:
                    sql += " AND s.status=?"
                    args.append(st)
                sql += " ORDER BY IFNULL(s.ship_date, s.created_at) DESC, s.id DESC"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            m = re.match(r"^/api/wms/shipments/(\d+)$", path)
            if m:
                sid = int(m.group(1))
                s = conn.execute("""SELECT s.*, IFNULL(c.name,'') customer FROM shipments s
                                    LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?""", (sid,)).fetchone()
                if not s:
                    raise BizError("shipment_missing")
                items = [dict(r) for r in conn.execute("""
                    SELECT si.*, IFNULL(p.name,'') name, IFNULL(p.color,'') color, IFNULL(p.size,'') size,
                           o.no order_no
                    FROM shipment_items si LEFT JOIN products p ON p.id=si.product_id
                    LEFT JOIN orders o ON o.id=si.order_id
                    WHERE si.shipment_id=? ORDER BY o.no, si.sku""", (sid,)).fetchall()]
                try:
                    track = [dict(r) for r in conn.execute("""SELECT * FROM shipment_track_log
                              WHERE shipment_id=? ORDER BY id""", (sid,)).fetchall()]
                except Exception:
                    track = []
                return self.send_json({"ok": True, "data": dict(s), "items": items,
                                       "track": track}) or True

            if path == "/api/wms/orders":
                st = (qs.get("status") or [""])[0]
                sql = """SELECT o.*, IFNULL(c.name,'') customer,
                          IFNULL(cl.name,'') client, IFNULL(cl.code,'') client_code,
                          (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) lines,
                          (SELECT IFNULL(SUM(qty),0) FROM order_items i WHERE i.order_id=o.id) qty,
                          (SELECT IFNULL(SUM(picked_qty),0) FROM order_items i WHERE i.order_id=o.id) picked,
                          (SELECT IFNULL(SUM(shipped_qty),0) FROM order_items i WHERE i.order_id=o.id) shipped,
                          (SELECT IFNULL(SUM(CASE WHEN qty > shipped_qty THEN qty - shipped_qty ELSE 0 END),0)
                             FROM order_items i WHERE i.order_id=o.id) remaining,
                          (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id
                             AND IFNULL(i.line_status,'')='unmatched') unmatched,
                          (SELECT no FROM batches b WHERE b.id=o.batch_id) batch_no,
                          (SELECT GROUP_CONCAT(DISTINCT IFNULL(p2.color,'')) FROM order_items i2
                             JOIN products p2 ON p2.id=i2.product_id WHERE i2.order_id=o.id) colors
                         FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
                         LEFT JOIN clients cl ON cl.id=o.client_id WHERE 1=1"""
                args = []
                if st:
                    sql += " AND o.status=?"
                    args.append(st)
                _col = (qs.get("color") or [""])[0].strip()
                if _col:
                    sql += (" AND EXISTS (SELECT 1 FROM order_items i3 JOIN products p3 ON p3.id=i3.product_id"
                            " WHERE i3.order_id=o.id AND p3.color=?)")
                    args.append(_col)
                sql += (" ORDER BY CASE IFNULL(o.priority,'normal') WHEN 'critical' THEN 0"
                        " WHEN 'urgent' THEN 1 ELSE 2 END, o.id DESC")
                rows = [dict(r) for r in conn.execute(sql, args)]
                for r in rows:
                    r["status"] = self._order_status_map(r["status"])
                return self.send_json({"ok": True, "data": rows}) or True

            m = re.match(r"^/api/wms/orders/(\d+)$", path)
            if m:
                oid = int(m.group(1))
                o = conn.execute("""SELECT o.*, IFNULL(c.name,'') customer, IFNULL(cl.name,'') client,
                                           IFNULL(cl.code,'') client_code FROM orders o
                                    LEFT JOIN customers c ON c.id=o.customer_id
                                    LEFT JOIN clients cl ON cl.id=o.client_id WHERE o.id=?""", (oid,)).fetchone()
                if not o:
                    raise BizError("order_missing")
                d = dict(o)
                d["status"] = self._order_status_map(d["status"])
                items = [dict(x) for x in self._order_items(conn, oid)]
                for it in items:
                    it["remain"] = max(0, (it.get("qty") or 0) - (it.get("shipped_qty") or 0))
                    if it.get("line_status") == "unmatched":
                        it["line_state"] = "unmatched"
                    elif it["remain"] <= 0:
                        it["line_state"] = "done"
                    elif (it.get("on_hand") or 0) <= 0:
                        it["line_state"] = "empty"
                    elif (it.get("on_hand") or 0) < it["remain"]:
                        it["line_state"] = "short"
                    else:
                        it["line_state"] = "ok"
                ships = [dict(r) for r in conn.execute("""
                    SELECT sh.id, sh.no, sh.ship_date, sh.mode, sh.status, sh.container_no, sh.doc_no,
                           IFNULL(SUM(si.qty),0) qty
                    FROM shipment_items si JOIN shipments sh ON sh.id=si.shipment_id
                    WHERE si.order_id=? GROUP BY sh.id, sh.no, sh.ship_date, sh.mode, sh.status,
                             sh.container_no, sh.doc_no ORDER BY sh.id""", (oid,)).fetchall()]
                try:
                    boxes = [dict(r) for r in conn.execute("""
                        SELECT oc.*, c.supplier_box_no, c.barcode, IFNULL(a.container_no,'') container_no,
                               IFNULL(l.no,'') lot_no
                        FROM order_cartons oc LEFT JOIN cartons c ON c.id=oc.carton_id
                        LEFT JOIN asns a ON a.id=c.asn_id
                        LEFT JOIN lots l ON l.id=c.lot_id
                        WHERE oc.order_id=? ORDER BY c.supplier_box_no""", (oid,)).fetchall()]
                except Exception:
                    boxes = []
                return self.send_json({"ok": True, "data": d, "items": items, "shipments": ships,
                                       "boxes": boxes}) or True

            if path == "/api/wms/pool":
                rows = conn.execute("""
                    SELECT o.id, o.no, o.customer_id, o.carrier, IFNULL(o.priority,'normal') priority,
                      IFNULL(c.name,'') customer,
                      (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) lines,
                      (SELECT IFNULL(SUM(qty),0) FROM order_items i WHERE i.order_id=o.id) qty,
                      (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) skus,
                      (SELECT IFNULL(SUM(qty),0)*0.005 FROM order_items i WHERE i.order_id=o.id) cbm
                    FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
                    WHERE o.status IN ('created','draft','allocated','partial')
                    ORDER BY CASE IFNULL(o.priority,'normal') WHEN 'critical' THEN 0 WHEN 'urgent' THEN 1 ELSE 2 END,
                             o.id DESC""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/batches":
                rows = conn.execute("""
                    SELECT b.*, IFNULL(c.name,'') customer,
                      (SELECT COUNT(*) FROM orders o WHERE o.batch_id=b.id) orders,
                      (SELECT IFNULL(SUM(i.qty),0) FROM order_items i JOIN orders o2 ON o2.id=i.order_id
                        WHERE o2.batch_id=b.id) qty,
                      (SELECT COUNT(DISTINCT i.product_id) FROM order_items i JOIN orders o3 ON o3.id=i.order_id
                        WHERE o3.batch_id=b.id) skus
                    FROM batches b LEFT JOIN customers c ON c.id=b.customer_id
                    ORDER BY b.id DESC""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            m = re.match(r"^/api/wms/batches/(\d+)$", path)
            if m:
                bid = int(m.group(1))
                b = conn.execute("SELECT * FROM batches WHERE id=?", (bid,)).fetchone()
                if not b:
                    raise BizError("batch_missing")
                items = conn.execute("""
                    SELECT p.sku, p.name, p.color, p.size, p.barcode,
                      IFNULL(SUM(i.qty),0) qty, IFNULL(SUM(i.picked_qty),0) picked,
                      GROUP_CONCAT(o.no) orders
                    FROM order_items i JOIN products p ON p.id=i.product_id
                    JOIN orders o ON o.id=i.order_id
                    WHERE o.batch_id=? GROUP BY p.id ORDER BY p.sku""", (bid,)).fetchall()
                return self.send_json({"ok": True, "data": dict(b), "items": [dict(x) for x in items]}) or True

            if path == "/api/wms/loads":
                rows = conn.execute("""
                    SELECT l.*, IFNULL(c.name,'') customer,
                      (SELECT COUNT(*) FROM orders o WHERE o.load_id=l.id) orders,
                      (SELECT IFNULL(SUM(i.qty),0) FROM order_items i JOIN orders o2 ON o2.id=i.order_id
                        WHERE o2.load_id=l.id) qty
                    FROM loads l LEFT JOIN customers c ON c.id=l.customer_id
                    ORDER BY l.id DESC""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/suppliers":
                q = (qs.get("q") or [""])[0].strip()
                st = (qs.get("status") or [""])[0].strip()
                sql = """SELECT s.*,
                          (SELECT COUNT(*) FROM lots l WHERE l.supplier_id=s.id) lot_count,
                          (SELECT IFNULL(SUM(sl.qty),0) FROM stock_lots sl
                             JOIN lots l2 ON l2.id=sl.lot_id WHERE l2.supplier_id=s.id) in_stock,
                          (SELECT COUNT(*) FROM asns a WHERE a.supplier_id=s.id) asn_count
                         FROM suppliers s WHERE 1=1"""
                args = []
                if q:
                    sql += (" AND (s.name LIKE ? OR IFNULL(s.code,'') LIKE ? OR IFNULL(s.alias,'') LIKE ?"
                            " OR IFNULL(s.contact,'') LIKE ?)")
                    args = ["%%%s%%" % q] * 4
                if st:
                    sql += " AND s.status=?"
                    args.append(st)
                sql += " ORDER BY s.status, s.name"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            if path == "/api/wms/lots":
                q = (qs.get("q") or [""])[0].strip()
                sid = (qs.get("supplier_id") or [""])[0].strip()
                cid = (qs.get("customer_id") or [""])[0].strip()
                sql = """SELECT l.*, IFNULL(s.name,'') supplier, IFNULL(c.name,'') customer,
                          IFNULL(a.no,'') asn_no,
                          (SELECT IFNULL(SUM(sl.qty),0) FROM stock_lots sl WHERE sl.lot_id=l.id) in_stock,
                          (SELECT IFNULL(SUM(m.qty),0) FROM movements m
                             WHERE m.lot_id=l.id AND m.type='outbound') out_qty
                         FROM lots l
                         LEFT JOIN suppliers s ON s.id=l.supplier_id
                         LEFT JOIN customers c ON c.id=l.customer_id
                         LEFT JOIN asns a ON a.id=l.asn_id
                         WHERE 1=1"""
                args = []
                if q:
                    sql += (" AND (l.no LIKE ? OR IFNULL(l.invoice_no,'') LIKE ?"
                            " OR IFNULL(l.container_no,'') LIKE ? OR IFNULL(s.name,'') LIKE ?)")
                    args = ["%%%s%%" % q] * 4
                if sid:
                    sql += " AND l.supplier_id=?"
                    args.append(int(sid))
                if cid:
                    sql += " AND l.customer_id=?"
                    args.append(int(cid))
                sql += " ORDER BY IFNULL(l.arrived_date,'') DESC, l.id DESC LIMIT 500"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True


            # ---- 到货预报（AN）：客户说「有个柜在路上」，先凭客户单建预报，柜到再建入库单比对 ----
            if path == "/api/wms/arrivals":
                q = (qs.get("q") or [""])[0].strip()
                st = (qs.get("status") or [""])[0].strip()
                sql = """SELECT a.*, IFNULL(cu.name,'') customer, IFNULL(sp.name,'') supplier,
                                IFNULL(aa.no,'') asn_no,
                                (SELECT IFNULL(SUM(ai.qty),0) FROM arrival_items ai WHERE ai.arrival_id=a.id) items_pcs,
                                (SELECT COUNT(*) FROM arrival_items ai WHERE ai.arrival_id=a.id) line_count
                         FROM arrivals a
                         LEFT JOIN customers cu ON cu.id=a.customer_id
                         LEFT JOIN suppliers sp ON sp.id=a.supplier_id
                         LEFT JOIN asns aa ON aa.id=a.asn_id
                         WHERE COALESCE(a.voided_at,'')=''"""
                args = []
                if q:
                    sql += (" AND (a.no LIKE ? OR IFNULL(a.container_no,'') LIKE ?"
                            " OR IFNULL(sp.name,'') LIKE ? OR IFNULL(cu.name,'') LIKE ?)")
                    args = ["%%%s%%" % q] * 4
                if st:
                    sql += " AND COALESCE(a.status,'booked')=?"
                    args.append(st)
                sql += " ORDER BY a.id DESC LIMIT 500"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            if path.startswith("/api/wms/arrivals/"):
                tail = path[len("/api/wms/arrivals/"):].strip("/")
                if tail.isdigit():
                    aid = int(tail)
                    a = conn.execute("""SELECT a.*, IFNULL(cu.name,'') customer, IFNULL(sp.name,'') supplier,
                                               IFNULL(aa.no,'') asn_no
                                        FROM arrivals a
                                        LEFT JOIN customers cu ON cu.id=a.customer_id
                                        LEFT JOIN suppliers sp ON sp.id=a.supplier_id
                                        LEFT JOIN asns aa ON aa.id=a.asn_id
                                        WHERE a.id=?""", (aid,)).fetchone()
                    if not a:
                        return self.send_error(404, "Not Found")
                    items = [dict(r) for r in conn.execute(
                        "SELECT * FROM arrival_items WHERE arrival_id=? ORDER BY id", (aid,))]
                    booked = {}
                    for it in items:
                        k = ((it.get("sku") or "").strip().upper(), (it.get("color") or "").strip().upper())
                        booked[k] = booked.get(k, 0) + int(it.get("qty") or 0)
                    asn_id = _v(a, "asn_id") or 0
                    diff = None
                    if not asn_id and _v(a, "container_no"):
                        hit = conn.execute("""SELECT id FROM asns WHERE UPPER(IFNULL(container_no,''))=UPPER(?)
                                              AND COALESCE(voided_at,'')='' ORDER BY id DESC LIMIT 1""",
                                           (_v(a, "container_no"),)).fetchone()
                        asn_id = _first(hit) or 0
                    if asn_id:
                        diff = arrival_diff(conn, booked, asn_id, int(_v(a, "expect_cartons") or 0))
                    d = dict(a)
                    d["items"] = items
                    d["diff"] = diff
                    return self.send_json({"ok": True, "data": d}) or True

            # ---- 按柜号查货：客户报柜号 → 这个柜在哪 → 柜里有哪些款 ----
            if path == "/api/wms/containers" and (qs.get("nos") or [""])[0].strip():
                nos = split_containers((qs.get("nos") or [""])[0])
                if not nos:
                    raise BizError("ship_empty")
                found, missing, allitems = [], [], []
                seen = set()
                for cno in nos:
                    d = container_detail(conn, cno)
                    if d:
                        if d["container_no"] not in seen:
                            seen.add(d["container_no"]); found.append(d); allitems.extend(d["items"])
                        continue
                    # 只输了前几位：按前缀把在库的柜号补全
                    hits = [r["container_no"] for r in conn.execute(
                        """SELECT DISTINCT l.container_no FROM stock_lots sl JOIN lots l ON l.id=sl.lot_id
                            WHERE sl.qty>0 AND IFNULL(l.container_no,'')<>'' AND UPPER(l.container_no) LIKE UPPER(?) ORDER BY l.container_no""",
                        (cno + "%",)).fetchall()]
                    got = False
                    for h in hits:
                        dd = container_detail(conn, h)
                        if dd and dd["container_no"] not in seen:
                            seen.add(dd["container_no"]); found.append(dd); allitems.extend(dd["items"]); got = True
                    if not (hits and got):
                        missing.append(cno)
                return self.send_json({"ok": True, "data": {
                    "containers": found, "missing": missing, "items": allitems,
                    "qty": sum(int(i["qty"] or 0) for i in allitems),
                    "skus": len(set(i["sku"] for i in allitems)),
                    "locations": sorted(set(i["location"] for i in allitems if i["location"])),
                }}) or True

            if path == "/api/wms/containers":
                q = (qs.get("q") or [""])[0].strip()
                sql = """SELECT IFNULL(l.container_no,'') container_no,
                                COUNT(DISTINCT sl.product_id) skus,
                                IFNULL(SUM(sl.qty),0) qty,
                                GROUP_CONCAT(DISTINCT l.no) lots,
                                GROUP_CONCAT(DISTINCT sl.location) locations,
                                MIN(IFNULL(l.arrived_date,'')) arrived_from,
                                MAX(IFNULL(l.arrived_date,'')) arrived_to
                         FROM stock_lots sl JOIN lots l ON l.id=sl.lot_id
                         WHERE sl.qty>0 AND IFNULL(l.container_no,'')<>''"""
                args = []
                if q:
                    sql += " AND UPPER(l.container_no) LIKE UPPER(?)"
                    args.append("%%%s%%" % q)
                sql += " GROUP BY l.container_no ORDER BY arrived_from DESC LIMIT 200"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            m = re.match(r"^/api/wms/containers/(.+)$", path)
            if m:
                d = container_detail(conn, unquote(m.group(1)))
                if not d:
                    raise BizError("container_missing", no=unquote(m.group(1)))
                return self.send_json({"ok": True, "data": d}) or True

            m = re.match(r"^/api/wms/lots/(\d+)$", path)
            if m:
                lid = int(m.group(1))
                lot = conn.execute("""SELECT l.*, IFNULL(s.name,'') supplier,
                                             IFNULL(s.contact,'') supplier_contact,
                                             IFNULL(c.name,'') customer, IFNULL(a.no,'') asn_no,
                                             IFNULL(a.invoice_no,'') asn_invoice
                                      FROM lots l
                                      LEFT JOIN suppliers s ON s.id=l.supplier_id
                                      LEFT JOIN customers c ON c.id=l.customer_id
                                      LEFT JOIN asns a ON a.id=l.asn_id
                                      WHERE l.id=?""", (lid,)).fetchone()
                if not lot:
                    raise BizError("lot_missing")
                d = dict(lot)
                d["lines"] = [dict(r) for r in conn.execute("""
                    SELECT p.sku, p.name, IFNULL(p.color,'') color, IFNULL(p.size,'') size,
                           i.expected_qty, i.received_qty, IFNULL(i.shipped_qty,0) shipped_qty,
                           IFNULL(i.line_status,'ok') line_status, IFNULL(i.location,'') location
                    FROM asn_items i JOIN products p ON p.id=i.product_id
                    WHERE i.lot_id=? ORDER BY p.sku""", (lid,))]
                d["stock"] = [dict(r) for r in conn.execute("""
                    SELECT p.sku, p.name, IFNULL(p.color,'') color, IFNULL(p.size,'') size,
                           sl.location, sl.qty
                    FROM stock_lots sl JOIN products p ON p.id=sl.product_id
                    WHERE sl.lot_id=? AND sl.qty<>0 ORDER BY p.sku, sl.location""", (lid,))]
                d["moves"] = [dict(r) for r in conn.execute("""
                    SELECT m.created_at, m.type, m.qty, m.location, IFNULL(m.reference_no,'') reference_no,
                           IFNULL(m.remark,'') remark, p.sku, IFNULL(u.name,'') operator
                    FROM movements m JOIN products p ON p.id=m.product_id
                    LEFT JOIN users u ON u.id=m.operator_id
                    WHERE m.lot_id=? ORDER BY m.id DESC LIMIT 300""", (lid,))]
                d["outbound"] = [dict(r) for r in conn.execute("""
                    SELECT sh.no, sh.ship_date, sh.status, IFNULL(o.no,'') order_no, IFNULL(c.name,'') customer,
                           IFNULL(SUM(si.shipped_qty),0) qty
                    FROM shipment_items si
                    JOIN shipments sh ON sh.id=si.shipment_id
                    LEFT JOIN orders o ON o.id=si.order_id
                    LEFT JOIN customers c ON c.id=sh.customer_id
                    WHERE si.lot_id=?
                    GROUP BY sh.id, sh.no, sh.ship_date, sh.status, o.no, c.name
                    ORDER BY sh.id DESC""", (lid,))]
                d["in_stock"] = sum(int(x["qty"] or 0) for x in d["stock"])
                return self.send_json({"ok": True, "data": d}) or True

            if path == "/api/wms/stock/lots":
                sku = (qs.get("sku") or [""])[0].strip()
                pid = (qs.get("product_id") or [""])[0].strip()
                if not sku and not pid:
                    return self.send_json({"ok": True, "data": []}) or True
                if pid:
                    where, args = "sl.product_id=?", [int(pid)]
                else:
                    where, args = "p.sku=?", [sku]
                rows = conn.execute("""
                    SELECT sl.lot_id, sl.location, sl.qty, p.sku, p.name,
                           IFNULL(l.no,'') lot_no, IFNULL(l.invoice_no,'') invoice_no,
                           IFNULL(l.arrived_date,'') arrived_date, IFNULL(s.name,'') supplier
                    FROM stock_lots sl JOIN products p ON p.id=sl.product_id
                    LEFT JOIN lots l ON l.id=sl.lot_id
                    LEFT JOIN suppliers s ON s.id=l.supplier_id
                    WHERE %s AND sl.qty>0
                    ORDER BY IFNULL(l.arrived_date,'9999'), sl.lot_id, sl.location""" % where, args).fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/inventory/by-lot":
                q = (qs.get("q") or [""])[0].strip()
                sql = """SELECT p.sku, p.name, IFNULL(p.color,'') color, IFNULL(p.size,'') size,
                           sl.lot_id, IFNULL(l.no,'') lot_no, IFNULL(l.invoice_no,'') invoice_no,
                           IFNULL(l.arrived_date,'') arrived_date, IFNULL(s.name,'') supplier,
                           IFNULL(c.name,'') customer, sl.location, sl.qty,
                           IFNULL(l.container_no,'') container_no,
                           IFNULL(loc2.aisle,'') aisle, IFNULL(loc2.spot,'') spot
                         FROM stock_lots sl JOIN products p ON p.id=sl.product_id AND p.status='active'
                         LEFT JOIN lots l ON l.id=sl.lot_id
                         LEFT JOIN suppliers s ON s.id=l.supplier_id
                         LEFT JOIN customers c ON c.id=l.customer_id
                         LEFT JOIN locations loc2 ON loc2.code=sl.location
                         WHERE sl.qty>0"""
                args = []
                if q:
                    sql += " AND (p.sku LIKE ? OR IFNULL(l.no,'') LIKE ? OR sl.location LIKE ?)"
                    args = ["%%%s%%" % q] * 3
                _color = (qs.get("color") or [""])[0].strip()
                if _color:
                    sql += " AND p.color=?"; args.append(_color)
                sql += " ORDER BY p.sku, IFNULL(l.arrived_date,'9999'), sl.location LIMIT 2000"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            if path == "/api/wms/inventory":
                q = (qs.get("q") or [""])[0].strip()
                sql = """SELECT p.id product_id, p.sku, p.name, p.color, p.size, IFNULL(c.name,'') customer,
                           st.location, st.qty total, IFNULL(loc.description_en,'') loc_desc,
                           IFNULL(loc.aisle,'') aisle, IFNULL(loc.spot,'') spot,
                           UPPER(COALESCE(NULLIF(st.status,''),'AVAILABLE')) st_status
                         FROM stock st JOIN products p ON p.id=st.product_id AND p.status='active'
                         LEFT JOIN spus s ON s.id=p.spu_id LEFT JOIN customers c ON c.id=s.customer_id
                         LEFT JOIN locations loc ON loc.code=st.location
                         WHERE st.qty>0"""
                args = []
                color = (qs.get("color") or [""])[0].strip()
                if q:
                    sql += " AND (p.sku LIKE ? OR st.location LIKE ?)"
                    args = ["%%%s%%" % q] * 2
                if color:
                    sql += " AND p.color=?"; args.append(color)
                sql += " ORDER BY p.sku LIMIT 2000"
                # 每个「款 × 库位」背后压着哪几家供应商、哪段到货日：给库存查询按供应商/日期筛用
                agg = {}
                for lr in conn.execute("""SELECT sl.product_id, sl.location, l.arrived_date,
                                                 IFNULL(sup.name,'') supplier, IFNULL(l.container_no,'') container_no
                                          FROM stock_lots sl JOIN lots l ON l.id=sl.lot_id
                                          LEFT JOIN suppliers sup ON sup.id=l.supplier_id
                                          WHERE sl.qty>0"""):
                    key = (lr["product_id"], lr["location"])
                    a = agg.setdefault(key, {"sup": [], "from": "", "to": "", "ctr": []})
                    cn = (lr["container_no"] or "").strip()
                    if cn and cn not in a["ctr"]:
                        a["ctr"].append(cn)
                    if lr["supplier"] and lr["supplier"] not in a["sup"]:
                        a["sup"].append(lr["supplier"])
                    ad = (lr["arrived_date"] or "")[:10]
                    if ad:
                        a["from"] = ad if not a["from"] or ad < a["from"] else a["from"]
                        a["to"] = ad if not a["to"] or ad > a["to"] else a["to"]
                rows = []
                seen = {}
                for r in conn.execute(sql, args):
                    d = dict(r)
                    if r["sku"] in seen:
                        alloc = 0
                    else:
                        pid = conn.execute("SELECT id FROM products WHERE sku=?", (r["sku"],)).fetchone()["id"]
                        alloc = self._allocated_qty(conn, pid)
                        seen[r["sku"]] = alloc
                    d["allocated"] = alloc
                    stt = (d.get("st_status") or "AVAILABLE").upper()
                    if stt not in ("AVAILABLE", "ERROR", "REPACKED"):
                        stt = "AVAILABLE"
                    # 只有 AVAILABLE 能被分配；ERROR / REPACKED 都算不可用
                    d["available"] = max(0, (r["total"] or 0) - alloc) if stt == "AVAILABLE" else 0
                    d["status"] = stt
                    d.pop("st_status", None)
                    a = agg.get((r["product_id"], r["location"])) or {}
                    d["suppliers"] = " / ".join(a.get("sup") or [])
                    d["arrived_from"] = a.get("from") or ""
                    d["arrived_to"] = a.get("to") or ""
                    d["containers"] = ", ".join(a.get("ctr") or [])
                    d["cartons"] = ((d["total"] or 0) + 23) // 24
                    rows.append(d)
                # 不良品台账里还有货的行，作为 ERROR 单独列出：不可分配，不计入可用
                dsql = ("SELECT p.id product_id, p.sku, p.name, p.color, p.size,"
                        " IFNULL(MAX(c.name),'') customer, IFNULL(d.location,'') location,"
                        " SUM(d.qty) total, IFNULL(MAX(d.defect_type),'') defect_type,"
                        " IFNULL(MAX(d.source_no),'') source_no,"
                        " IFNULL(MAX(loc3.aisle),'') aisle, IFNULL(MAX(loc3.spot),'') spot"
                        " FROM defect_stock d JOIN products p ON p.id=d.product_id"
                        " LEFT JOIN spus s ON s.id=p.spu_id LEFT JOIN customers c ON c.id=s.customer_id"
                        " LEFT JOIN locations loc3 ON loc3.code=d.location"
                        " WHERE d.qty>0")
                dargs = []
                if q:
                    dsql += " AND p.sku LIKE ?"; dargs.append("%%%s%%" % q)
                if color:
                    dsql += " AND p.color=?"; dargs.append(color)
                dsql += " GROUP BY p.id, d.location ORDER BY p.sku"
                for r in conn.execute(dsql, dargs):
                    d = dict(r)
                    d["allocated"] = 0
                    d["available"] = 0
                    d["status"] = "ERROR"
                    d["suppliers"] = ""
                    d["arrived_from"] = ""; d["arrived_to"] = ""
                    d["containers"] = ""; d["cartons"] = 0
                    d["loc_desc"] = ""
                    d["note"] = (d.pop("defect_type", "") or "") + (
                        (" · " + d.pop("source_no", "")) if d.get("source_no") else "")
                    rows.append(d)
                rows.sort(key=lambda x: (x.get("sku") or "", x.get("status") or ""))
                return self.send_json({"ok": True, "data": rows}) or True

            if path == "/api/wms/colors":
                rows = conn.execute("""SELECT DISTINCT p.color FROM stock st JOIN products p ON p.id=st.product_id
                                        WHERE st.qty>0 AND IFNULL(p.color,'')<>'' ORDER BY p.color""").fetchall()
                return self.send_json({"ok": True, "data": [r["color"] for r in rows]}) or True

            if path == "/api/wms/moves/history":
                days = 30
                try:
                    days = int((qs.get("days") or ["30"])[0])
                except (TypeError, ValueError):
                    days = 30
                days = max(1, min(365, days))
                since = (datetime.now(BIZ_TZ) if BIZ_TZ else datetime.now()) - timedelta(days=days)
                rows = conn.execute("""SELECT m.created_at, p.sku, p.name, m.type, m.qty, m.location,
                                              IFNULL(u.name, u.username) operator
                                       FROM movements m JOIN products p ON p.id=m.product_id
                                       LEFT JOIN users u ON u.id=m.operator_id
                                       WHERE m.remark='移库' AND m.created_at>=?
                                       ORDER BY m.id DESC LIMIT 400""",
                                    (since.strftime("%Y-%m-%d %H:%M:%S"),)).fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/logs":
                rows = conn.execute("""
                    SELECT m.created_at, m.type, m.qty, m.location, m.reference_no, m.remark,
                           m.courier, m.tracking_no, p.sku, p.name,
                           COALESCE(c.name,'') customer,
                           COALESCE(NULLIF(u.name,''), u.username, '') operator, m.channel
                    FROM movements m JOIN products p ON p.id=m.product_id
                    LEFT JOIN spus sp ON sp.id=p.spu_id
                    LEFT JOIN customers c ON c.id=sp.customer_id
                    LEFT JOIN users u ON u.id=m.operator_id
                    ORDER BY m.id DESC LIMIT 500""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/returns":
                rows = conn.execute("""SELECT r.*, IFNULL(c.name,'') customer FROM returns r
                                       LEFT JOIN customers c ON c.id=r.customer_id
                                       ORDER BY r.id DESC""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/exports":
                rows = conn.execute("""SELECT id, kind, filename, rows, status, created_by, created_at, filters,
                                              IFNULL(format,'csv') fmt, IFNULL(view_mode,'detail') view_mode,
                                              IFNULL(fields,'') fields, IFNULL(error,'') error
                                       FROM exports ORDER BY id DESC LIMIT 200""").fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/wms/exports/schema":
                return self.send_json({"ok": True, "data": {
                    "headers": EXPORT_HEADERS, "summary_ok": list(EXPORT_SUMMARY_OK)}}) or True

            m = re.match(r"^/api/wms/exports/(\d+)$", path)
            if m:
                e = conn.execute("""SELECT id, kind, filename, rows, status, created_by, created_at,
                                           IFNULL(error,'') error, IFNULL(format,'csv') fmt
                                    FROM exports WHERE id=?""", (int(m.group(1)),)).fetchone()
                if not e:
                    return self.send_error(404)
                return self.send_json({"ok": True, "data": dict(e)}) or True

            m = re.match(r"^/api/wms/exports/(\d+)/file$", path)
            if m:
                e = conn.execute("SELECT * FROM exports WHERE id=?", (int(m.group(1)),)).fetchone()
                if not e or (e["status"] or "") != "Done":
                    return self.send_error(404)
                data = b""
                keys = e.keys()
                p = (e["file_path"] if "file_path" in keys else None) or (e["path"] if "path" in keys else None)
                if p and os.path.exists(p):
                    with open(p, "rb") as fh:
                        data = fh.read()
                elif e["content"]:
                    data = e["content"].encode("utf-8-sig")
                fn = e["filename"] or "export.csv"
                ctype = ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                         if fn.lower().endswith(".xlsx") else "text/csv; charset=utf-8")
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Disposition", 'attachment; filename="%s"' % fn)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return True
        finally:
            conn.close()
        return True

    def wms_post(self, path):
        if not self.wms_handles(path):
            return False
        user = self.require_login()
        if not user:
            return True
        body = self.body_json()
        if trade.post(self, path, body, user):
            return True
        if self.wms_vas_post(path, body, user):
            return True
        if self.wms_qc_post(path, body, user):
            return True

        # ------------------------------------------------ 供应商档案（A 组）
        if path == "/api/wms/suppliers":
            conn = db()
            try:
                sid = body.get("id")
                fields = ("code", "name", "alias", "contact", "phone", "email", "address",
                          "country", "payment_term", "status", "remark")
                vals = {k: (body.get(k) or "").strip() for k in fields}
                if not vals["name"]:
                    raise BizError("supplier_required")
                if not vals["status"]:
                    vals["status"] = "active"
                dup = conn.execute("SELECT id FROM suppliers WHERE name=? AND id<>?",
                                   (vals["name"], int(sid) if sid else -1)).fetchone()
                if dup:
                    raise BizError("supplier_dup", name=vals["name"])
                if sid:
                    old = conn.execute("SELECT * FROM suppliers WHERE id=?", (int(sid),)).fetchone()
                    if not old:
                        raise BizError("supplier_missing")
                    # 前端只改联系方式时不传编码：沿用原编码，别把 code 覆盖成空串撞唯一键
                    if not vals["code"]:
                        vals["code"] = (old["code"] or "").strip()
                    if not vals["code"]:
                        n = int(sid)
                        vals["code"] = "SUP-%04d" % n
                        while conn.execute("SELECT 1 FROM suppliers WHERE code=? AND id<>?",
                                           (vals["code"], int(sid))).fetchone():
                            n += 1
                            vals["code"] = "SUP-%04d" % n
                    conn.execute("BEGIN")
                    try:
                        conn.execute("""UPDATE suppliers SET code=?,name=?,alias=?,contact=?,phone=?,
                                          email=?,address=?,country=?,payment_term=?,status=?,remark=?,
                                          updated_by=?,updated_at=? WHERE id=?""",
                                     (vals["code"], vals["name"], vals["alias"], vals["contact"],
                                      vals["phone"], vals["email"], vals["address"], vals["country"],
                                      vals["payment_term"], vals["status"], vals["remark"],
                                      user["username"], now(), int(sid)))
                        # 联系方式类字段改了要留痕：谁、什么时候、从什么改成什么
                        for k in ("code", "name", "contact", "phone", "email", "address",
                                  "country", "payment_term", "status"):
                            o, n = (old[k] or ""), vals[k]
                            if o != n:
                                conn.execute("""INSERT INTO supplier_history(supplier_id,field,old_value,
                                                  new_value,changed_by,changed_at)
                                                VALUES(?,?,?,?,?,?)""",
                                             (int(sid), k, o, n, user["username"], now()))
                        audit(conn, user, "update", "supplier", int(sid), vals["name"])
                        conn.execute("COMMIT")
                    except Exception:
                        try:
                            conn.execute("ROLLBACK")
                        except Exception:
                            pass
                        raise
                    return self.send_json({"ok": True, "msg": tr(self.lang(), "supplier_saved"),
                                           "data": {"id": int(sid)}}) or True
                if not vals["code"]:
                    n = conn.execute("SELECT COUNT(*) c FROM suppliers").fetchone()["c"] + 1
                    vals["code"] = "SUP-%04d" % n
                    while conn.execute("SELECT 1 FROM suppliers WHERE code=?", (vals["code"],)).fetchone():
                        n += 1
                        vals["code"] = "SUP-%04d" % n
                cur = conn.execute("""INSERT INTO suppliers(code,name,alias,contact,phone,email,address,
                                        country,payment_term,status,remark,created_by,created_at)
                                      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                                   (vals["code"], vals["name"], vals["alias"], vals["contact"],
                                    vals["phone"], vals["email"], vals["address"], vals["country"],
                                    vals["payment_term"], vals["status"], vals["remark"],
                                    user["username"], now()))
                nid = cur.lastrowid
                audit(conn, user, "create", "supplier", nid, vals["name"])
                conn.commit()
                return self.send_json({"ok": True, "msg": tr(self.lang(), "supplier_saved"),
                                       "data": {"id": nid, "code": vals["code"]}}) or True
            finally:
                conn.close()

        # ------------------------------------------------ 期初库存导入（F6）
        # 一年历史里凡是没出库的余额，全部按 Invoice 批次转进来：一行 = 款 × 批次 × 库位 × 数量。
        if path == "/api/wms/stock/opening":
            lines = [x for x in (body.get("lines") or []) if int(x.get("qty") or 0) > 0]
            if not lines:
                raise BizError("opening_empty")
            cid = body.get("customer_id") or None
            conn = db()
            try:
                dflt = (body.get("location") or "").strip() or \
                       (_first(conn.execute("SELECT code FROM locations ORDER BY code LIMIT 1").fetchone()) or "")
                if not dflt:
                    raise BizError("need_location")
                conn.execute("BEGIN")
                try:
                    n, total = 0, 0
                    for ln in lines:
                        sku = (ln.get("sku") or "").strip()
                        lot_no = (ln.get("lot_no") or ln.get("invoice_no") or "").strip()
                        if not lot_no:
                            raise BizError("opening_lot_hint")
                        p = conn.execute("""SELECT * FROM products
                                            WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'""",
                                         (sku, sku)).fetchone()
                        if not p:
                            raise BizError("product_not_found", sku=sku)
                        qty = int(ln.get("qty") or 0)
                        loc = (ln.get("location") or "").strip() or dflt
                        lot = conn.execute("""SELECT * FROM lots WHERE no=? AND
                                                (customer_id=? OR customer_id IS NULL)""",
                                           (lot_no, cid or -1)).fetchone()
                        if not lot:
                            cur = conn.execute("""INSERT INTO lots(no,supplier_id,customer_id,invoice_no,
                                                    arrived_date,status,remark,created_by,created_at)
                                                  VALUES(?,?,?,?,?,'open',?,?,?)""",
                                               (lot_no, ln.get("supplier_id") or None, cid, lot_no,
                                                (ln.get("arrived_date") or "").strip() or None,
                                                "期初库存导入", user["username"], now()))
                            lid = cur.lastrowid
                        else:
                            lid = lot["id"]
                        move_stock(user, "inbound", p["sku"], loc, qty, "", "期初库存 OPENING",
                                   reference_no="OPENING", channel="opening", _conn=conn, lot_id=lid)
                        n += 1
                        total += qty
                    audit(conn, user, "opening", "stock", 0, "%d rows / %d pcs" % (n, total))
                    conn.execute("COMMIT")
                except Exception:
                    try:
                        conn.execute("ROLLBACK")
                    except Exception:
                        pass
                    raise
                return self.send_json({"ok": True,
                                       "msg": tr(self.lang(), "opening_imported", n=n, qty=total),
                                       "data": {"rows": n, "qty": total}}) or True
            finally:
                conn.close()

        if path == "/api/wms/locations":
            if user["role"] != "admin":
                raise BizError("admin_only")
            conn = db()
            try:
                items = body.get("items")
                if not items:
                    items = [{"code": body.get("code"), "description": body.get("description"),
                              "description_en": body.get("description_en")}]
                added, skipped = [], []
                for it in items:
                    code = (it.get("code") or "").strip()
                    if not code:
                        continue
                    if conn.execute("SELECT 1 FROM locations WHERE code=?", (code,)).fetchone():
                        skipped.append(code)
                        continue
                    _m = re.match(r"^([A-Za-z]+)[-\s]?(\d+)$", code)
                    aisle = (it.get("aisle") or (_m.group(1).upper() if _m else code)).strip().upper()
                    spot = (it.get("spot") or (_m.group(2) if _m else "")).strip()
                    conn.execute("""INSERT INTO locations(code,aisle,spot,description,description_en)
                                    VALUES(?,?,?,?,?)""",
                                 (code, aisle, spot, (it.get("description") or "").strip(),
                                  (it.get("description_en") or "").strip()))
                    added.append(code)
                conn.commit()
                if not added:
                    raise BizError("location_dup", codes=", ".join(skipped) or "-")
                return self.send_json({"ok": True, "data": {"added": added, "skipped": skipped}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/locations/(.+)$", path)
        if m:
            if user["role"] != "admin":
                raise BizError("admin_only")
            old_code = unquote(m.group(1))
            conn = db()
            try:
                row = conn.execute("SELECT * FROM locations WHERE code=?", (old_code,)).fetchone()
                if not row:
                    raise BizError("location_not_found", code=old_code)
                if (body.get("op") or "update") == "delete":
                    used = conn.execute("SELECT IFNULL(SUM(qty),0) q FROM stock WHERE location=?", (old_code,)).fetchone()["q"]
                    if used:
                        raise BizError("location_in_use", code=old_code, qty=used)
                    total = conn.execute("SELECT COUNT(*) c FROM locations").fetchone()["c"]
                    if total <= 1:
                        raise BizError("location_last")
                    conn.execute("UPDATE locations SET deleted_at=? WHERE code=?", (now(), old_code))
                    conn.commit()
                    return self.send_json({"ok": True}) or True
                new_code = (body.get("code") or old_code).strip()
                if new_code != old_code and conn.execute("SELECT 1 FROM locations WHERE code=?", (new_code,)).fetchone():
                    raise BizError("location_dup", codes=new_code)
                # 目标库位若已存在同款库存，搬过去会撞唯一键：先撞出冲突清单，整笔不动
                if new_code != old_code:
                    clash = conn.execute("""SELECT COUNT(*) c FROM stock a JOIN stock b
                                              ON b.product_id=a.product_id AND b.location=?
                                             WHERE a.location=?""", (new_code, old_code)).fetchone()
                    if clash and clash["c"] > 0:
                        raise BizError("location_mix_conflict", code=new_code, n=clash["c"])
                conn.execute("BEGIN")
                _mm = re.match(r"^([A-Za-z]+)[-\s]?(\d+)$", new_code)
                aisle = (body.get("aisle", row["aisle"] if "aisle" in row.keys() else "") or "").strip()
                spot = (body.get("spot", row["spot"] if "spot" in row.keys() else "") or "").strip()
                if not aisle:
                    aisle = (_mm.group(1).upper() if _mm else new_code)
                if not spot and _mm:
                    spot = _mm.group(2)
                conn.execute("""UPDATE locations SET code=?, aisle=?, spot=?, description=?, description_en=?
                                 WHERE code=?""",
                             (new_code, aisle.upper(), spot,
                              (body.get("description", row["description"]) or "").strip(),
                              (body.get("description_en", row["description_en"]) or "").strip(), old_code))
                if new_code != old_code:
                    # 改名必须把库存 / 流水 / 盘点行一起搬，否则历史全断
                    conn.execute("UPDATE stock SET location=? WHERE location=?", (new_code, old_code))
                    conn.execute("UPDATE stock_lots SET location=? WHERE location=?", (new_code, old_code))
                    conn.execute("UPDATE movements SET location=? WHERE location=?", (new_code, old_code))
                    conn.execute("UPDATE movements SET location=? WHERE location=?", (new_code, old_code))
                    for tbl in ("stocktake_items", "qc_records", "defect_stock"):
                        cols = [r["name"] for r in conn.execute("PRAGMA table_info(%s)" % tbl)]
                        if "location" in cols:
                            conn.execute("UPDATE %s SET location=? WHERE location=?" % tbl, (new_code, old_code))
                conn.commit()
                return self.send_json({"ok": True, "data": {"code": new_code}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        if path == "/api/wms/barcodes":
            if user["role"] != "admin":
                raise BizError("admin_only")
            conn = db()
            try:
                pid = int(body.get("product_id") or 0)
                if not pid:
                    raise BizError("need_product")
                code = (body.get("barcode") or "").strip()
                if not code:
                    raise BizError("need_barcode")
                if conn.execute("SELECT 1 FROM product_barcodes WHERE barcode=?", (code,)).fetchone():
                    raise BizError("barcode_dup", code=code)
                if conn.execute("SELECT 1 FROM products WHERE barcode=?", (code,)).fetchone():
                    raise BizError("barcode_dup", code=code)
                conn.execute("""INSERT INTO product_barcodes(product_id,barcode,source,note,created_at)
                              VALUES(?,?,?,?,?)""",
                             (pid, code, (body.get("source") or "vendor").strip(),
                              (body.get("note") or "厂商吊牌原码").strip(), now()))
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": conn.execute("SELECT last_insert_rowid() i").fetchone()["i"]}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/barcodes/(\d+)$", path)
        if m:
            conn = db()
            try:
                conn.execute("DELETE FROM product_barcodes WHERE id=?", (int(m.group(1)),))
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/items/(.+)$", path)
        if m:
            sku = m.group(1)
            conn = db()
            try:
                p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?)", (sku,)).fetchone()
                if not p:
                    raise BizError("product_not_found", sku=sku)
                f = ["hs_code", "origin_country", "declared_name"]
                sets, args = [], []
                for k in f:
                    if k in body:
                        sets.append("%s=?" % k)
                        args.append((body.get(k) or "").strip())
                for k in ["net_weight", "cbm"]:
                    if k in body:
                        sets.append("%s=?" % k)
                        args.append(float(body.get(k) or 0))
                if sets and p["spu_id"]:
                    args.append(p["spu_id"])
                    conn.execute("UPDATE spus SET %s WHERE id=?" % ",".join(sets), args)
                if body.get("safety_stock") is not None:
                    conn.execute("UPDATE products SET safety_stock=? WHERE id=?",
                                 (int(body["safety_stock"]), p["id"]))
                audit(conn, user, "update", "item", sku, "trade attributes")
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()

        # ------------------------------------------------ 客户别名 / 列映射模板
        if path == "/api/wms/aliases":
            cid = int(body.get("customer_id") or 0) or None
            alias = (body.get("alias") or "").strip()
            sku = (body.get("sku") or "").strip()
            if not sku and body.get("product_id"):
                r0 = conn_peek = None
                _c = db()
                try:
                    r0 = _c.execute("SELECT sku FROM products WHERE id=?", (int(body["product_id"]),)).fetchone()
                finally:
                    _c.close()
                sku = (r0["sku"] if r0 else "") or ""
            if not alias or not sku:
                raise BizError("alias_missing")
            conn = db()
            try:
                p = conn.execute("""SELECT * FROM products
                                    WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'""",
                                 (sku, sku)).fetchone()
                if not p:
                    raise BizError("product_not_found", sku=sku)
                conn.execute("DELETE FROM product_aliases WHERE IFNULL(customer_id,0)=IFNULL(?,0) AND UPPER(alias)=UPPER(?)",
                             (cid, alias))
                conn.execute("""INSERT INTO product_aliases(customer_id,alias,product_id,source,created_by,created_at)
                                VALUES(?,?,?,?,?,?)""",
                             (cid, alias, p["id"], (body.get("source") or "manual"), user["username"], now()))
                conn.commit()
                return self.send_json({"ok": True, "msg": tr(self.lang(), "alias_saved", alias=alias, sku=p["sku"]),
                                       "data": {"sku": p["sku"], "product_id": p["id"]}}) or True
            finally:
                conn.close()

        if path == "/api/wms/import/profiles":
            cid = body.get("customer_id") or None
            name = (body.get("name") or "default").strip()
            hm = json.dumps(body.get("header_map") or {}, ensure_ascii=False)
            conn = db()
            try:
                old = conn.execute("""SELECT id FROM import_profiles
                                      WHERE IFNULL(customer_id,0)=IFNULL(?,0) AND name=?""", (cid, name)).fetchone()
                if old:
                    conn.execute("UPDATE import_profiles SET header_map=?, updated_at=? WHERE id=?",
                                 (hm, now(), old["id"]))
                    pid = old["id"]
                else:
                    cur = conn.execute("""INSERT INTO import_profiles(customer_id,name,header_map,created_by,created_at,updated_at)
                                          VALUES(?,?,?,?,?,?)""", (cid, name, hm, user["username"], now(), now()))
                    pid = cur.lastrowid
                conn.commit()
                return self.send_json({"ok": True, "msg": tr(self.lang(), "profile_saved"),
                                       "data": {"id": pid}}) or True
            finally:
                conn.close()

        if path == "/api/wms/import/file":
            fname = (body.get("filename") or "").strip()
            raw = body.get("data_b64") or ""
            if not fname or not raw:
                raise BizError("import_empty")
            if "," in raw and raw.split(",", 1)[0].startswith("data:"):
                raw = raw.split(",", 1)[1]
            try:
                data = base64.b64decode(raw)
            except Exception:
                raise BizError("import_file_failed")
            if not data:
                raise BizError("import_empty")
            text, nrow = _spreadsheet_to_text(data, fname)
            if not (text or "").strip():
                raise BizError("import_empty")
            return self.send_json({"ok": True,
                                   "data": {"text": text, "rows": nrow, "filename": fname,
                                            "headers": text.split("\n")[0].split("\t")}}) or True

        if path == "/api/wms/import/preview":
            text = (body.get("text") or "").strip()
            if not text:
                raise BizError("import_empty")
            cid = body.get("customer_id") or None
            mapping = body.get("header_map") or {}
            conn = db()
            try:
                return self.send_json({"ok": True, "data": _import_preview(conn, text, cid, mapping)}) or True
            finally:
                conn.close()

        # ------------------------------------------------ 到货预报（AN）
        if path == "/api/wms/arrivals":
            items = [x for x in (body.get("items") or []) if (str(x.get("sku") or "").strip() and int(x.get("qty") or 0) > 0)]
            if not items:
                raise BizError("asn_empty")
            conn = db()
            try:
                conn.execute("BEGIN")
                no = doc_no(conn, "arrivals", "no", "AN-", 4)
                cur = conn.execute("""INSERT INTO arrivals(no,customer_id,supplier_id,container_no,seal_no,bl_no,
                                        eta_date,expect_cartons,expect_pcs,weight_lbs,cbm,pallets,remark,
                                        status,created_by,created_at)
                                       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                                   (no, body.get("customer_id") or None, body.get("supplier_id") or None,
                                    (body.get("container_no") or "").strip(), (body.get("seal_no") or "").strip(),
                                    (body.get("bl_no") or "").strip(), (body.get("eta_date") or "").strip(),
                                    int(body.get("expect_cartons") or 0), int(body.get("expect_pcs") or 0),
                                    float(body.get("weight_lbs") or 0) or None,
                                    float(body.get("cbm") or 0) or None,
                                    int(body.get("pallets") or 0) or None,
                                    body.get("remark") or "", "booked", user["username"], now()))
                rid = cur.lastrowid
                total = 0
                for it in items:
                    q = int(it.get("qty") or 0)
                    total += q
                    conn.execute("""INSERT INTO arrival_items(arrival_id,sku,color,qty,ctn_from,ctn_to,remark)
                                    VALUES(?,?,?,?,?,?,?)""",
                                 (rid, (it.get("sku") or "").strip(), (it.get("color") or "").strip(), q,
                                  int(it.get("ctn_from") or 0) or None, int(it.get("ctn_to") or 0) or None,
                                  it.get("remark") or ""))
                if not int(body.get("expect_pcs") or 0):
                    conn.execute("UPDATE arrivals SET expect_pcs=? WHERE id=?", (total, rid))
                conn.execute("COMMIT")
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()
            return self.send_json({"ok": True, "data": {"id": rid, "no": no},
                                   "msg": "到货预报 %s 已建立" % no}) or True

        if path.startswith("/api/wms/arrivals/"):
            tail = path[len("/api/wms/arrivals/"):].strip("/")
            parts = tail.split("/")
            if parts and parts[0].isdigit():
                aid = int(parts[0])
                act = parts[1] if len(parts) > 1 else ""
                conn = db()
                try:
                    a = conn.execute("SELECT * FROM arrivals WHERE id=?", (aid,)).fetchone()
                    if not a:
                        return self.send_error(404, "Not Found")
                    if act == "void":
                        conn.execute("UPDATE arrivals SET voided_at=?, status='void' WHERE id=?", (now(), aid))
                        return self.send_json({"ok": True, "msg": "预报单已作废"}) or True
                    if act == "link":
                        asn_id = int(body.get("asn_id") or 0)
                        conn.execute("UPDATE arrivals SET asn_id=?, status='arrived' WHERE id=?",
                                     (asn_id or None, aid))
                        return self.send_json({"ok": True, "msg": "已关联入库单"}) or True
                    if act == "compare":
                        items = [dict(r) for r in conn.execute(
                            "SELECT * FROM arrival_items WHERE arrival_id=?", (aid,))]
                        booked = {}
                        for it in items:
                            k = ((it.get("sku") or "").strip().upper(), (it.get("color") or "").strip().upper())
                            booked[k] = booked.get(k, 0) + int(it.get("qty") or 0)
                        asn_id = int(body.get("asn_id") or (_v(a, "asn_id") or 0) or 0)
                        if not asn_id:
                            return self.send_json({"ok": False, "error": "请先选择要比对的入库单"}) or True
                        return self.send_json({"ok": True,
                                               "data": arrival_diff(conn, booked, asn_id,
                                                                    int(_v(a, "expect_cartons") or 0))}) or True
                finally:
                    conn.close()

        # ------------------------------------------------ 入库单：建单即入库
        if path == "/api/wms/asns":
            items = [x for x in (body.get("items") or []) if int(x.get("qty") or 0) > 0]
            if not items:
                raise BizError("asn_empty")
            arrived = (body.get("arrived_date") or "").strip() or now()[:10]
            conn = db()
            try:
                dflt = (body.get("location") or "").strip() or \
                       (_first(conn.execute("SELECT code FROM locations ORDER BY code LIMIT 1").fetchone()) or "")
                if not dflt:
                    raise BizError("need_location")
                conn.execute("BEGIN")
                no = doc_no(conn, "asns", "no", "ASN-", 4)
                charge = body.get("charge_usd")
                try:
                    charge = float(charge) if charge not in (None, "") else 0.0
                except (TypeError, ValueError):
                    charge = 0.0
                cur = conn.execute("""INSERT INTO asns(no,customer_id,supplier,eta,status,remark,created_by,created_at,
                                        container_no,bl_no,trade_mode,origin_country,port_of_loading,
                                        arrived_date,charge_usd,charge_note)
                                      VALUES(?,?,?,?,'closed',?,?,?,?,?,?,?,?,?,?,?)""",
                                   (no, body.get("customer_id") or None, (body.get("supplier") or "").strip(),
                                    (body.get("eta") or "").strip(), (body.get("remark") or "").strip(),
                                    user["username"], now(), (body.get("container_no") or "").strip(),
                                    (body.get("bl_no") or "").strip(), (body.get("trade_mode") or "general").strip(),
                                    (body.get("origin_country") or "").strip(),
                                    (body.get("port_of_loading") or "").strip(), arrived, charge,
                                    (body.get("charge_note") or "").strip()))
                aid = cur.lastrowid
                # ---- 供应商：下拉选档案（可就地新建），并把名称/联系人/电话/地址存成快照 ----
                sup = None
                if body.get("supplier_id"):
                    sup = conn.execute("SELECT * FROM suppliers WHERE id=?",
                                       (int(body["supplier_id"]),)).fetchone()
                if not sup and (body.get("supplier_name") or body.get("supplier") or "").strip():
                    sname = (body.get("supplier_name") or body.get("supplier") or "").strip()
                    sup = conn.execute("SELECT * FROM suppliers WHERE name=?", (sname,)).fetchone()
                    if not sup:
                        cur2 = conn.execute("""INSERT INTO suppliers(code,name,status,created_by,created_at)
                                               VALUES(?,?,'active',?,?)""",
                                            ("SUP-%04d" % (conn.execute(
                                                "SELECT COUNT(*) c FROM suppliers").fetchone()["c"] + 1),
                                             sname, user["username"], now()))
                        sup = conn.execute("SELECT * FROM suppliers WHERE id=?",
                                           (cur2.lastrowid,)).fetchone()
                if sup:
                    conn.execute("""UPDATE asns SET supplier_id=?, supplier=?, supplier_name=?,
                                      supplier_contact=?, supplier_phone=?, supplier_address=?
                                    WHERE id=?""",
                                 (sup["id"], sup["name"], sup["name"], sup["contact"], sup["phone"],
                                  sup["address"], aid))
                # ---- 来货批次：一张 Invoice 一个批次；批次号人工填，默认带 Invoice 号 ----
                inv_no = (body.get("invoice_no") or "").strip()
                lot_no = (body.get("lot_no") or "").strip() or inv_no or no
                dup = conn.execute("SELECT id FROM lots WHERE no=? AND (customer_id=? OR ? IS NULL)",
                                   (lot_no, body.get("customer_id") or None,
                                    body.get("customer_id") or None)).fetchone()
                if dup:
                    raise BizError("lot_dup", no=lot_no)
                cur3 = conn.execute("""INSERT INTO lots(no,supplier_id,asn_id,customer_id,invoice_no,
                                          arrived_date,container_no,origin_country,status,created_by,created_at)
                                        VALUES(?,?,?,?,?,?,?,?,'open',?,?)""",
                                     (lot_no, sup["id"] if sup else None, aid,
                                      body.get("customer_id") or None, inv_no or lot_no, arrived,
                                      (body.get("container_no") or "").strip(),
                                      (body.get("origin_country") or "").strip(),
                                      user["username"], now()))
                lot_id = cur3.lastrowid
                # 现场量到的到货数据：有就存，没填留空（不编 0，避免后面算体积算成 0）
                def _numf(v):
                    try:
                        return float(v) if v not in (None, "") else None
                    except (TypeError, ValueError):
                        return None
                rc = {k: _numf(body.get(k)) for k in
                      ("rc_cartons", "rc_l", "rc_w", "rc_h", "rc_gw_lbs", "rc_cbm", "rc_pallets")}
                if any(v is not None for v in rc.values()):
                    conn.execute("""UPDATE asns SET rc_cartons=?, rc_l=?, rc_w=?, rc_h=?,
                                      rc_gw_lbs=?, rc_cbm=?, rc_pallets=? WHERE id=?""",
                                 (rc["rc_cartons"], rc["rc_l"], rc["rc_w"], rc["rc_h"],
                                  rc["rc_gw_lbs"], rc["rc_cbm"],
                                  int(rc["rc_pallets"]) if rc["rc_pallets"] else None, aid))
                # 装载高度（80/64 英寸）落库；没填按 80 算，保证打板口径唯一
                pheight = _numf(body.get("pallet_height")) or 80
                conn.execute("UPDATE asns SET pallet_height=? WHERE id=?", (int(pheight), aid))
                # 实际板数为空时用箱规推算一版建议板数（标注仅供参考，可手改）
                st_pl = trade.asn_pallet_stats(conn, aid, int(pheight))
                conn.execute("UPDATE asns SET pallet_auto=?, pallet_count=? WHERE id=?",
                             (st_pl["pallets"],
                              int(rc["rc_pallets"]) if rc["rc_pallets"] else st_pl["pallets"], aid))
                conn.execute("UPDATE asns SET invoice_no=IFNULL(NULLIF(invoice_no,''),?) WHERE id=?",
                             (inv_no or lot_no, aid))
                total, lines = 0, 0
                for it in items:
                    sku = (it.get("sku") or "").strip()
                    p = conn.execute("""SELECT * FROM products
                                        WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'""",
                                     (sku, sku)).fetchone()
                    if not p:
                        raise BizError("product_not_found", sku=sku)
                    qty = int(it.get("qty") or 0)
                    lstat = (it.get("line_status") or "ok").strip()
                    if lstat not in ("ok", "pending", "rejected"):
                        lstat = "ok"
                    loc = (it.get("location") or "").strip() or dflt
                    # 只有「确认收货」的货才真正进库存；待客户确认 / 拒收只登记，不占可用库存
                    if lstat == "ok":
                        move_stock(user, "inbound", p["sku"], loc, qty, lot_no, "ASN " + no,
                                   reference_no=no, channel="asn", _conn=conn, lot_id=lot_id)
                        total += qty
                    conn.execute("""INSERT INTO asn_items(asn_id,product_id,expected_qty,received_qty,
                                      remark,diff_type,diff_note,line_status,shipped_qty,want_color,want_size,location,lot_id)
                                    VALUES(?,?,?,?,?,?,?,?,0,?,?,?,?)""",
                                 (aid, p["id"], int(it.get("expected_qty") or qty), qty,
                                  (it.get("remark") or "").strip(), (it.get("diff_type") or "none").strip(),
                                  (it.get("diff_note") or "").strip(), lstat,
                                  (it.get("want_color") or "").strip(), (it.get("want_size") or "").strip(),
                                  loc if lstat == "ok" else "", lot_id))
                    lines += 1
                audit(conn, user, "create", "asn", aid, "%s +%d pcs lot %s" % (no, total, lot_no))
                conn.execute("COMMIT")
                return self.send_json({"ok": True, "msg": tr(self.lang(), "asn_created", no=no, lines=lines, qty=total),
                                       "data": {"id": aid, "no": no, "qty": total, "lines": lines,
                                                "lot_id": lot_id, "lot_no": lot_no}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        m = re.match(r"^/api/wms/asns/(\d+)/void$", path)
        if m:
            if user["role"] != "admin":
                raise BizError("admin_only")
            aid = int(m.group(1))
            conn = db()
            try:
                a = conn.execute("SELECT * FROM asns WHERE id=?", (aid,)).fetchone()
                if not a:
                    raise BizError("asn_missing")
                if (a["voided_at"] or ""):
                    raise BizError("asn_voided", no=a["no"], qty=0)
                shipped = _first(conn.execute(
                    "SELECT IFNULL(SUM(IFNULL(shipped_qty,0)),0) FROM asn_items WHERE asn_id=?", (aid,)).fetchone()) or 0
                if shipped > 0:
                    raise BizError("asn_void_has_ship", qty=shipped)
                conn.execute("BEGIN")
                back = 0
                for it in conn.execute("""SELECT i.*, p.sku FROM asn_items i JOIN products p ON p.id=i.product_id
                                          WHERE i.asn_id=? AND IFNULL(i.line_status,'ok')='ok'""", (aid,)).fetchall():
                    left = int(it["received_qty"] or 0)
                    if left <= 0:
                        continue
                    locs = conn.execute("SELECT location, qty FROM stock WHERE product_id=? AND qty>0 " + FIFO_SQL,
                                        (it["product_id"],)).fetchall()
                    for L in locs:
                        if left <= 0:
                            break
                        take = min(left, L["qty"])
                        move_stock(user, "outbound", it["sku"], L["location"], take, "", "VOID " + a["no"],
                                   reference_no=a["no"], channel="asn", _conn=conn,
                                   lot_id=it["lot_id"] if "lot_id" in it.keys() else None)
                        left -= take
                    if left > 0:
                        raise BizError("insufficient", name=it["sku"], loc="-",
                                       have=int(it["received_qty"] or 0) - left, want=int(it["received_qty"] or 0))
                    back += int(it["received_qty"] or 0)
                conn.execute("UPDATE asns SET voided_at=?, void_reason=? WHERE id=?",
                             (now(), (body.get("reason") or "").strip(), aid))
                audit(conn, user, "void", "asn", aid, "%s -%d" % (a["no"], back))
                conn.execute("COMMIT")
                return self.send_json({"ok": True, "msg": tr(self.lang(), "asn_voided", no=a["no"], qty=back)}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        m = re.match(r"^/api/wms/asns/(\d+)/item/(\d+)/(release|reject)$", path)
        if m:
            aid, iid, act = int(m.group(1)), int(m.group(2)), m.group(3)
            conn = db()
            try:
                it = conn.execute("""SELECT i.*, p.sku FROM asn_items i JOIN products p ON p.id=i.product_id
                                     WHERE i.id=? AND i.asn_id=?""", (iid, aid)).fetchone()
                if not it:
                    raise BizError("asn_line_missing", sku="?")
                if (it["line_status"] or "ok") != "pending":
                    raise BizError("saved")
                if act == "release":
                    loc = (body.get("location") or "").strip() or \
                          (_first(conn.execute("SELECT code FROM locations ORDER BY code LIMIT 1").fetchone()) or "")
                    conn.execute("BEGIN")
                    move_stock(user, "inbound", it["sku"], loc, int(it["received_qty"] or 0), "", "ASN release",
                               reference_no="ASN", channel="asn", _conn=conn,
                               lot_id=it["lot_id"] if "lot_id" in it.keys() else None)
                    conn.execute("UPDATE asn_items SET line_status='ok', location=? WHERE id=?", (loc, iid))
                    audit(conn, user, "release", "asn", aid, "line %s +%d" % (it["sku"], it["received_qty"] or 0))
                    conn.execute("COMMIT")
                else:
                    conn.execute("UPDATE asn_items SET line_status='rejected' WHERE id=?", (iid,))
                    audit(conn, user, "reject", "asn", aid, "line %s" % it["sku"])
                    conn.commit()
                return self.send_json({"ok": True}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        m = re.match(r"^/api/wms/asns/(\d+)/charge$", path)
        if m:
            if user["role"] != "admin":
                raise BizError("admin_only")
            aid = int(m.group(1))
            try:
                usd = float(body.get("charge_usd") or 0)
            except (TypeError, ValueError):
                usd = 0.0
            conn = db()
            try:
                a = conn.execute("SELECT * FROM asns WHERE id=?", (aid,)).fetchone()
                if not a:
                    raise BizError("asn_missing")
                conn.execute("UPDATE asns SET charge_usd=?, charge_note=? WHERE id=?",
                             (usd, (body.get("charge_note") or "").strip(), aid))
                conn.commit()
                audit(conn, user, "charge", "asn", aid, "%s %.2f USD" % (a["no"], usd))
                return self.send_json({"ok": True, "msg": tr(self.lang(), "charge_saved", usd="%.2f" % usd)}) or True
            finally:
                conn.close()

        # ------------------------------------------------ 发运单：一次装车发运，可分批
        if path == "/api/wms/shipments":
            orders = body.get("orders") or []
            if not orders:
                raise BizError("ship_empty")
            ship_date = (body.get("ship_date") or "").strip() or now()[:10]
            mode = (body.get("mode") or "sea").strip()
            if not mode:
                raise BizError("mode_required")
            conn = db()
            try:
                rows = []
                for o in orders:
                    oid = int(o.get("order_id") or 0)
                    if oid <= 0:
                        raise BizError("order_missing")
                    o_row = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                    if not o_row:
                        raise BizError("order_missing")
                    if o_row["status"] == "cancelled":
                        raise BizError("order_locked")
                    for ln in (o.get("items") or []):
                        q = int(ln.get("qty") or 0)
                        if q <= 0:
                            continue
                        item_id = int(ln.get("item_id") or 0)
                        if item_id:
                            oi = conn.execute("SELECT * FROM order_items WHERE id=? AND order_id=?",
                                              (item_id, oid)).fetchone()
                        else:
                            # 老客户端只传 sku：先把 sku 解析成商品，再按商品找行；
                            # 解析不出来就别猜（否则会撞上 product_id=0 的未匹配行，把数量记错行）
                            pid0 = int(ln.get("product_id") or 0) or (_resolve_pid(conn, (ln.get("sku") or "").strip()) or 0)
                            oi = None
                            if pid0:
                                oi = conn.execute("""SELECT * FROM order_items WHERE order_id=? AND product_id=?
                                                     ORDER BY id LIMIT 1""", (oid, pid0)).fetchone()
                        if not oi:
                            raise BizError("order_line_missing")
                        # 超发校验：只能发「未发」的部分，否则同一张单能被反复建发运单
                        have_qty = int(oi["qty"] or 0)
                        done_qty = int(oi["shipped_qty"] or 0)
                        remain = max(have_qty - done_qty, 0)
                        if q > remain:
                            raise BizError("ship_over_remain", remain=remain,
                                           qty=have_qty, shipped=done_qty)
                        # 只传了 item_id 没传 sku 的老/外部客户端：用行上的商品补出款号，
                        # 否则后面按 sku 落库存会报「找不到「」」
                        _sku = (ln.get("sku") or "").strip()
                        if not _sku:
                            _sr = conn.execute("SELECT sku FROM products WHERE id=?",
                                               (int(oi["product_id"] or 0),)).fetchone()
                            _sku = ((_first(_sr) or "") if _sr else "").strip()
                        rows.append((oid, int(oi["product_id"] or 0), _sku, q, int(oi["id"]),
                                     int(ln.get("lot_id") or 0)))
                if not rows:
                    raise BizError("ship_empty")
                # 一车能装多张单，可能跨客户：跨了就不给发运单硬挂一个客户，明细里按单看
                custs = {r[0] for r in conn.execute(
                    "SELECT DISTINCT customer_id FROM orders WHERE id IN (%s)" %
                    ",".join(str(x[0]) for x in rows)).fetchall()}
                cust = (custs.pop() if len(custs) == 1 else None) \
                    if custs else (body.get("customer_id") or None)
                conn.execute("BEGIN")
                no = doc_no(conn, "shipments", "no", "SHP-", 4)
                cur = conn.execute("""INSERT INTO shipments(no,customer_id,ship_date,mode,carrier,doc_no,
                                        container_no,seal_no,vessel_voyage,flight_no,plate_no,driver,dest,
                                        remark,status,created_by,created_at)
                                      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',?,?)""",
                                   (no, cust, ship_date, mode, (body.get("carrier") or "").strip(),
                                    (body.get("doc_no") or "").strip(), (body.get("container_no") or "").strip(),
                                    (body.get("seal_no") or "").strip(), (body.get("vessel_voyage") or "").strip(),
                                    (body.get("flight_no") or "").strip(), (body.get("plate_no") or "").strip(),
                                    (body.get("driver") or "").strip(), (body.get("dest") or "").strip(),
                                    (body.get("remark") or "").strip(), user["username"], now()))
                sid = cur.lastrowid
                for oid, pid, sku, q, item_id, lot_id in rows:
                    conn.execute("""INSERT INTO shipment_items(shipment_id,order_id,item_id,product_id,sku,qty,shipped_qty,lot_id)
                                    VALUES(?,?,?,?,?,?,0,?)""", (sid, oid, item_id, pid, sku, q, lot_id or None))
                audit(conn, user, "create", "shipment", sid, no)
                conn.execute("COMMIT")
                # 建单即确认：库存当场扣，不留草稿。发不出去就整张删掉，让人先去补货
                try:
                    s_row = conn.execute("SELECT * FROM shipments WHERE id=?", (sid,)).fetchone()
                    r = ship_confirm(conn, s_row, sid, user)
                except Exception:
                    try:
                        conn.execute("ROLLBACK")
                    except Exception:
                        pass
                    # 一件都没发成：不留草稿，把这张空单直接删掉，让人先去补货
                    conn.execute("DELETE FROM shipment_items WHERE shipment_id=?", (sid,))
                    conn.execute("DELETE FROM shipments WHERE id=?", (sid,))
                    if hasattr(conn, "commit"):
                        conn.commit()
                    raise
                msg_key = "ship_confirmed_short" if r["short"] > 0 else "ship_confirmed"
                return self.send_json({"ok": True,
                                       "msg": tr(self.lang(), msg_key, no=no, qty=r["qty"],
                                                 short=r["short"]),
                                       "data": {"id": sid, "no": no, "qty": r["qty"],
                                                "short": r["short"], "status": r["status"]}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        m = re.match(r"^/api/wms/shipments/(\d+)/confirm$", path)
        if m:
            sid = int(m.group(1))
            conn = db()
            try:
                s = conn.execute("SELECT * FROM shipments WHERE id=?", (sid,)).fetchone()
                if not s:
                    raise BizError("shipment_missing")
                if s["status"] != "draft":
                    raise BizError("ship_confirmed_lock")
                r = ship_confirm(conn, s, sid, user)
                moved, short, ship_st, closed = r["qty"], r["short"], r["status"], r["closed"]
                msg_key = "ship_confirmed_short" if short > 0 else "ship_confirmed"
                vas_open = conn.execute("""SELECT COUNT(*) c FROM vas_orders v
                        WHERE v.status IN ('pending','working') AND v.order_id IN
                          (SELECT DISTINCT order_id FROM shipment_items
                            WHERE shipment_id=? AND order_id IS NOT NULL)""", (sid,)).fetchone()["c"]
                return self.send_json({"ok": True,
                                       "msg": tr(self.lang(), msg_key, no=s["no"], qty=moved, short=short),
                                       "data": {"qty": moved, "short": short, "status": ship_st,
                                                "closed_batches": closed, "vas_open": vas_open}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        m = re.match(r"^/api/wms/shipments/(\d+)/track$", path)
        if m:
            # 运输状态：只写状态与时间，绝不碰 stock / movements，库存仍以「确认发运」为准
            user = self.require_login()
            if not user:
                return False
            sid = int(m.group(1))
            action = (body.get("action") or "").strip()
            if action not in ("transit", "arrive", "delay"):
                raise BizError("ship_track_bad_action")
            body = self.body_json()
            conn = db()
            try:
                s = conn.execute("SELECT * FROM shipments WHERE id=?", (sid,)).fetchone()
                if not s:
                    raise BizError("shipment_missing")
                if (s["status"] or "") in ("draft", "cancelled"):
                    raise BizError("ship_track_locked")
                before = s["track_status"] or "in_transit"
                reason = (body.get("reason") or "").strip()
                eta = (body.get("eta") or "").strip()[:10]
                ts = now()
                if action == "arrive":
                    after = "arrived"
                    conn.execute("""UPDATE shipments SET track_status='arrived', arrived_at=?,
                                    eta_date=COALESCE(NULLIF(?, ''), eta_date) WHERE id=?""",
                                 (ts, eta, sid))
                elif action == "delay":
                    if not reason or not eta:
                        raise BizError("ship_delay_required")
                    after = "delayed"
                    conn.execute("""UPDATE shipments SET track_status='delayed', delay_reason=?,
                                    delay_eta=?, delay_at=? WHERE id=?""", (reason, eta, ts, sid))
                else:
                    after = "in_transit"
                    conn.execute("""UPDATE shipments SET track_status='in_transit',
                                    arrived_at=NULL WHERE id=?""", (sid,))
                conn.execute("""INSERT INTO shipment_track_log
                                (shipment_id, from_status, to_status, reason, eta, username, created_at)
                                VALUES (?,?,?,?,?,?,?)""",
                             (sid, before, after, reason or None, eta or None,
                              user.get("username") or "", ts))
                audit(conn, user, "track", "shipment", sid,
                      "%s -> %s%s" % (before, after, (" " + reason) if reason else ""))
                conn.commit()
                return self.send_json({"ok": True, "data": {"track_status": after},
                                       "msg": tr(self.lang(), "ship_track_ok", no=s["no"],
                                                 state=tr(self.lang(), "st_" + after))}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/shipments/(\d+)/cancel$", path)
        if m:
            sid = int(m.group(1))
            conn = db()
            try:
                s = conn.execute("SELECT * FROM shipments WHERE id=?", (sid,)).fetchone()
                if not s:
                    raise BizError("shipment_missing")
                # 只有草稿能取消：partial/confirmed 已经扣过库存，取消会造成账实不符
                if s["status"] != "draft":
                    raise BizError("ship_cancel_only_draft")
                conn.execute("UPDATE shipments SET status='cancelled', cancelled_at=? WHERE id=?", (now(), sid))
                conn.commit()
                audit(conn, user, "cancel", "shipment", sid, s["no"])
                return self.send_json({"ok": True, "msg": tr(self.lang(), "ship_cancelled", no=s["no"])}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/orders/(\d+)/(pack|unpack)$", path)
        if m:
            # 备货标记：货拣好、打包好，等车来提。只改状态，不动库存（库存以发运确认为准）
            user = self.require_login()
            if not user:
                return
            oid, act = int(m.group(1)), m.group(2)
            conn = db()
            try:
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                if not o:
                    raise BizError("order_missing")
                # 老单据状态可能是 draft/allocated 之类，先归一成 V3 五态再判断
                if self._order_status_map(o["status"] or "") not in ("created", "packed"):
                    raise BizError("order_pack_locked")
                conn.execute("BEGIN")
                if act == "pack":
                    conn.execute("UPDATE orders SET status='packed', packed_at=? WHERE id=?", (now(), oid))
                else:
                    conn.execute("UPDATE orders SET status='created', packed_at=NULL WHERE id=?", (oid,))
                audit(conn, user, act, "order", oid, o["no"])
                conn.execute("COMMIT")
                return self.send_json({"ok": True, "msg": tr(self.lang(), "order_packed" if act == "pack"
                                                             else "order_unpacked", no=o["no"]),
                                       "data": {"id": oid, "status": "packed" if act == "pack" else "created"}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        if path == "/api/wms/orders":
            # 零校验建单：库存不够、系统里没这个款、客户写法对不上——统统可以进单，
            # 能发的先发，发不了的挂着。这是办公室的真实工作方式。
            items = [x for x in (body.get("items") or []) if int(x.get("qty") or 0) > 0]
            if not items:
                raise BizError("order_need_lines")
            conn = db()
            try:
                cid = body.get("customer_id") or None
                rows, short_total = [], 0
                for it in items:
                    qty = int(it.get("qty") or 0)
                    sku = (it.get("sku") or "").strip()
                    raw = (it.get("raw_text") or "").strip()
                    p = None
                    if sku:
                        p = conn.execute("""SELECT * FROM products
                                            WHERE (UPPER(sku)=UPPER(?) OR barcode=?) AND status='active'""",
                                         (sku, sku)).fetchone()
                    # 客户以前确认过的写法优先认，系统自己从不猜
                    if p is None and cid and (raw or sku):
                        p = conn.execute("""SELECT p.* FROM product_aliases a JOIN products p ON p.id=a.product_id
                                            WHERE a.customer_id=? AND UPPER(a.alias)=UPPER(?) AND p.status='active'""",
                                         (cid, raw or sku)).fetchone()
                    if p is not None:
                        onhand = _first(conn.execute("SELECT IFNULL(SUM(qty),0) FROM stock WHERE product_id=?",
                                                     (p["id"],)).fetchone()) or 0
                        if qty > onhand:
                            short_total += qty - onhand
                        rows.append((p["id"], qty, raw, "", it))
                    else:
                        # 系统里没有这个款色码：照样建单，整行算缺口，把客户原文留着
                        short_total += qty
                        rows.append((0, qty, raw or sku, "unmatched", it))
                no = doc_no(conn, "orders", "no", "SO-", 4)
                conn.execute("BEGIN")
                cur = conn.execute("""INSERT INTO orders(no,customer_id,customer_ref,status,carrier,remark,created_by,created_at,
                                        dest_country,incoterm,customs_status,due_date,ship_to,ship_contact,ship_phone,
                                        client_id,client_po)
                                      VALUES(?,?,?,'created',?,?,?,?,?,?,'pending',?,?,?,?,?,?)""",
                                   (no, cid, (body.get("customer_ref") or "").strip(),
                                    (body.get("carrier") or "").strip(),
                                    (body.get("remark") or "").strip(), user["username"], now(),
                                    (body.get("dest_country") or "").strip(),
                                    (body.get("incoterm") or "FOB").strip(),
                                    (body.get("due_date") or "").strip(),
                                    (body.get("ship_to") or "").strip(),
                                    (body.get("ship_contact") or "").strip(),
                                    (body.get("ship_phone") or "").strip(),
                                    int(body.get("client_id") or 0) or None,
                                    (body.get("client_po") or "").strip()))
                oid = cur.lastrowid
                for pid, q, raw, lstat, it in rows:
                    conn.execute("""INSERT INTO order_items(order_id,product_id,qty,allocated_qty,picked_qty,shipped_qty,
                                      remark,raw_text,short_reason,line_status,want_color,want_size)
                                    VALUES(?,?,?,0,0,0,?,?,?,?,?,?)""",
                                 (oid, pid, q,
                                  (it.get("remark") or "").strip(), raw,
                                  (it.get("short_reason") or "").strip(), lstat,
                                  (it.get("want_color") or "").strip(),
                                  (it.get("want_size") or "").strip()))
                # 建单就能标优先级：加急 / 特急直接影响列表排序与首页待办
                pri = (body.get("priority") or "normal").strip()
                if pri in ("urgent", "critical"):
                    conn.execute("UPDATE orders SET priority=? WHERE id=?", (pri, oid))
                audit(conn, user, "create", "order", oid, "%s %d lines short=%d prio=%s" % (no, len(rows), short_total, pri))
                # 按箱选货：记下这单从哪几个箱里拿货，明细上带箱号与库位，事后能回到原箱
                box_picks = body.get("cartons") or []
                if box_picks:
                    conn.execute("""CREATE TABLE IF NOT EXISTS order_cartons (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        order_id INTEGER NOT NULL,
                        carton_id INTEGER NOT NULL,
                        product_id INTEGER,
                        sku TEXT,
                        qty INTEGER DEFAULT 0,
                        location TEXT,
                        created_at TEXT NOT NULL)""")
                    for bp in box_picks:
                        cid = int(bp.get("carton_id") or 0)
                        q = int(bp.get("qty") or 0)
                        if cid <= 0 or q <= 0:
                            continue
                        c_row = conn.execute("SELECT * FROM cartons WHERE id=?", (cid,)).fetchone()
                        if not c_row:
                            continue
                        sku_b = (bp.get("sku") or "").strip()
                        pid = int(bp.get("product_id") or 0)
                        if not pid and sku_b:
                            pr = conn.execute("SELECT id FROM products WHERE sku=?", (sku_b,)).fetchone()
                            pid = int(pr["id"]) if pr else 0
                        loc_b = (bp.get("location") or "").strip()
                        if not loc_b and pid:
                            r_loc = conn.execute("""SELECT IFNULL(location,'') l FROM carton_items
                                                    WHERE carton_id=? AND product_id=? LIMIT 1""",
                                                 (cid, pid)).fetchone()
                            loc_b = (r_loc["l"] if r_loc else "") or ""
                        conn.execute("""INSERT INTO order_cartons
                                        (order_id, carton_id, product_id, sku, qty, location, created_at)
                                        VALUES (?,?,?,?,?,?,?)""",
                                     (oid, cid, pid, sku_b, q, loc_b, now()))
                        if pid:
                            conn.execute("""UPDATE order_items SET carton_id=COALESCE(carton_id,?),
                                            location=COALESCE(NULLIF(location,''),NULLIF(?,''))
                                            WHERE order_id=? AND product_id=?""",
                                         (cid, loc_b, oid, pid))
                conn.execute("COMMIT")
                return self.send_json({"ok": True,
                                       "msg": tr(self.lang(), "order_created", no=no, lines=len(rows),
                                                 qty=sum(r[1] for r in rows), short=short_total),
                                       "data": {"id": oid, "no": no, "short": short_total}}) or True
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

        m = re.match(r"^/api/wms/orders/(\d+)/void$", path)
        if m:
            oid = int(m.group(1))
            conn = db()
            try:
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                if not o:
                    raise BizError("order_missing")
                shipped = _first(conn.execute(
                    "SELECT IFNULL(SUM(shipped_qty),0) FROM order_items WHERE order_id=?", (oid,)).fetchone()) or 0
                if shipped > 0:
                    raise BizError("order_void_has_ship")
                conn.execute("UPDATE orders SET status='cancelled', voided_at=?, void_reason=? WHERE id=?",
                             (now(), (body.get("reason") or "").strip(), oid))
                conn.commit()
                audit(conn, user, "void", "order", oid, o["no"])
                return self.send_json({"ok": True, "msg": tr(self.lang(), "order_voided", no=o["no"])}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/orders/(\d+)/allocate$", path)
        if m:
            oid = int(m.group(1))
            conn = db()
            try:
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                if not o:
                    raise BizError("order_missing")
                short = 0
                for it in self._order_items(conn, oid):
                    avail = _first(conn.execute("SELECT IFNULL(SUM(qty),0) FROM stock WHERE product_id=?",
                                         (it["product_id"],)).fetchone())
                    used = self._allocated_qty(conn, it["product_id"])
                    free = max(0, avail - used)
                    alloc = min(it["qty"], free)
                    conn.execute("UPDATE order_items SET allocated_qty=? WHERE id=?", (alloc, it["id"]))
                    short += it["qty"] - alloc
                conn.execute("UPDATE orders SET status='allocated' WHERE id=?", (oid,))
                audit(conn, user, "allocate", "order", oid, "%s short=%d" % (o["no"], short))
                conn.commit()
                return self.send_json({"ok": True, "data": {"short": short}}) or True
            finally:
                conn.close()

        if path == "/api/wms/batches":
            ids = [int(x) for x in (body.get("order_ids") or [])]
            if not ids:
                raise BizError("batch_need_orders")
            conn = db()
            try:
                no = doc_no(conn, "batches", "no", "B", 6)
                customer = conn.execute("SELECT customer_id FROM orders WHERE id=?", (ids[0],)).fetchone()["customer_id"]
                # 波次优先级：没手动指定时，跟随选中订单里最高的那一档
                prio = (body.get("priority") or "").strip()
                if not prio or prio.lower() == "normal":
                    rank = {"normal": 0, "urgent": 1, "critical": 2}
                    best = "normal"
                    for i in ids:
                        row = conn.execute("SELECT IFNULL(priority,'normal') p FROM orders WHERE id=?", (i,)).fetchone()
                        v = ((row["p"] if row else "normal") or "normal").lower()
                        if rank.get(v, 0) > rank.get(best, 0):
                            best = v
                    prio = {"critical": "Critical", "urgent": "Urgent"}.get(best, "Normal")
                cur = conn.execute("""INSERT INTO batches(no,customer_id,carrier,type,priority,status,created_at,created_by)
                                      VALUES(?,?,?,?,?,'pending',?,?)""",
                                   (no, customer, (body.get("carrier") or "Default").strip(),
                                    (body.get("type") or "Single").strip(),
                                    prio, now(), user["username"]))
                bid = cur.lastrowid
                for oid in ids:
                    o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                    if not o or o["status"] in ("loaded", "shipped", "cancelled"):
                        continue
                    conn.execute("UPDATE orders SET batch_id=?, status='batched' WHERE id=?", (bid, oid))
                    for it in self._order_items(conn, oid):
                        if not it["allocated_qty"]:
                            avail = _first(conn.execute("SELECT IFNULL(SUM(qty),0) FROM stock WHERE product_id=?",
                                                 (it["product_id"],)).fetchone())
                            conn.execute("UPDATE order_items SET allocated_qty=? WHERE id=?",
                                         (min(it["qty"], avail), it["id"]))
                audit(conn, user, "create", "batch", bid, no)
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": bid, "no": no}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/batches/(\d+)/(pick|pack)$", path)
        if m:
            bid, act = int(m.group(1)), m.group(2)
            conn = db()
            try:
                b = conn.execute("SELECT * FROM batches WHERE id=?", (bid,)).fetchone()
                if not b:
                    raise BizError("batch_missing")
                if act == "pick":
                    for o in conn.execute("SELECT id FROM orders WHERE batch_id=?", (bid,)):
                        conn.execute("UPDATE order_items SET picked_qty=allocated_qty WHERE order_id=?", (o["id"],))
                        conn.execute("UPDATE orders SET status='picked' WHERE id=?", (o["id"],))
                    conn.execute("UPDATE batches SET status='picked', picked_at=? WHERE id=?", (now(), bid))
                else:
                    for o in conn.execute("SELECT id FROM orders WHERE batch_id=?", (bid,)):
                        conn.execute("UPDATE orders SET status='packed' WHERE id=?", (o["id"],))
                    conn.execute("UPDATE batches SET status='packed', packed_at=? WHERE id=?", (now(), bid))
                audit(conn, user, act, "batch", bid, b["no"])
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()

        if path == "/api/wms/loads":
            ids = [int(x) for x in (body.get("order_ids") or [])]
            conn = db()
            try:
                if not ids:
                    ids = [r["id"] for r in conn.execute("SELECT id FROM orders WHERE status='packed'")]
                if not ids:
                    raise BizError("load_need_orders")
                no = doc_no(conn, "loads", "no", "FL-", 4)
                customer = conn.execute("SELECT customer_id FROM orders WHERE id=?", (ids[0],)).fetchone()["customer_id"]
                cur = conn.execute("""INSERT INTO loads(no,customer_id,carrier,status,bol_no,scheduled_pickup,created_at,created_by,
                                        container_no,seal_no,vessel)
                                      VALUES(?,?,?,'pending',?,?,?,?,?,?,?)""",
                                   (no, customer, (body.get("carrier") or "Default").strip(),
                                    (body.get("bol_no") or "").strip(), (body.get("scheduled_pickup") or "").strip(),
                                    now(), user["username"],
                                    (body.get("container_no") or "").strip(), (body.get("seal_no") or "").strip(),
                                    (body.get("vessel") or "").strip()))
                lid = cur.lastrowid
                for oid in ids:
                    conn.execute("UPDATE orders SET load_id=? WHERE id=?", (lid, oid))
                audit(conn, user, "create", "load", lid, no)
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": lid, "no": no}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/loads/(\d+)/depart$", path)
        if m:
            lid = int(m.group(1))
            conn = db()
            try:
                l = conn.execute("SELECT * FROM loads WHERE id=?", (lid,)).fetchone()
                if not l:
                    raise BizError("load_missing")
                moved = 0
                # 整张装车单要么全部扣减成功，要么一件都不动
                conn.execute("BEGIN")
                for o in conn.execute("SELECT * FROM orders WHERE load_id=? AND status NOT IN ('loaded','cancelled')", (lid,)):
                    for it in self._order_items(conn, o["id"]):
                        need = it["picked_qty"] or it["allocated_qty"] or it["qty"]
                        if need <= 0:
                            continue
                        left = need
                        locs = conn.execute("SELECT location, qty FROM stock WHERE product_id=? AND qty>0 " + FIFO_SQL,
                                            (it["product_id"],)).fetchall()
                        for L in locs:
                            if left <= 0:
                                break
                            take = min(left, L["qty"])
                            move_stock(user, "outbound", it["sku"], L["location"], take, "", "Load " + l["no"],
                                       reference_no=l["no"], channel="order", courier=l["carrier"] or "",
                                       tracking_no=l["bol_no"] or "", _conn=conn)
                            left -= take
                        if left > 0:
                            raise BizError("insufficient", name=it["sku"], loc="-", have=need - left,
                                           unit="pcs", want=need)
                        conn.execute("UPDATE order_items SET shipped_qty=? WHERE id=?", (need, it["id"]))
                        moved += need
                    conn.execute("UPDATE orders SET status='loaded', shipped_at=? WHERE id=?", (now(), o["id"]))
                conn.execute("UPDATE loads SET status='departed', completed_at=? WHERE id=?", (now(), lid))
                audit(conn, user, "depart", "load", lid, "%s units=%d" % (l["no"], moved))
                conn.execute("COMMIT")
                return self.send_json({"ok": True, "data": {"units": moved}}) or True
            finally:
                conn.close()

        if path == "/api/wms/returns":
            sku = (body.get("sku") or "").strip()
            qty = int(body.get("qty") or 0)
            if not sku or qty <= 0:
                raise BizError("return_need_sku")
            conn = db()
            try:
                p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'", (sku,)).fetchone()
                if not p:
                    raise BizError("product_not_found", sku=sku)
                no = doc_no(conn, "returns", "no", "RT-", 4)
                decision = (body.get("decision") or "restock").strip()
                cur = conn.execute("""INSERT INTO returns(no,customer_id,tracking_no,sku,qty,status,decision,note,lpn,location,received_at,created_by)
                                      VALUES(?,?,?,?,?,'received',?,?,?,?,?,?)""",
                                   (no, body.get("customer_id") or None, (body.get("tracking_no") or "").strip(),
                                    p["sku"], qty, decision, (body.get("note") or "").strip(),
                                    "RLP-" + str(int(datetime.now().timestamp()))[-8:],
                                    (body.get("location") or "").strip(), now(), user["username"]))
                if decision == "restock":
                    conn.commit()
                    move_stock(user, "inbound", p["sku"], (body.get("location") or "").strip(), qty, "",
                               "Return " + no, reference_no=no, channel="return")
                audit(conn, user, "create", "return", cur.lastrowid, no)
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": cur.lastrowid, "no": no}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/returns/(\d+)/review$", path)
        if m:
            rid = int(m.group(1))
            conn = db()
            try:
                conn.execute("UPDATE returns SET status='reviewed', reviewed_at=? WHERE id=?", (now(), rid))
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()

        if path == "/api/wms/exports":
            kind = (body.get("kind") or "orders").strip()
            params = {"kind": kind, "filters": body.get("filters") or {},
                      "fields": body.get("fields") or [], "format": (body.get("format") or "csv").lower(),
                      "view": (body.get("view") or "detail").lower(),
                      "month": (body.get("month") or "").strip(),
                      "ref": body.get("ref") or "",
                      "lang": self.lang()}
            if params["format"] not in ("csv", "xlsx"):
                params["format"] = "csv"
            if params["view"] not in ("detail", "summary"):
                params["view"] = "detail"
            conn = db()
            try:
                cur = conn.execute("""INSERT INTO exports(kind,filename,rows,status,content,created_by,created_at,
                                                            filters,format,fields,view_mode,params)
                                      VALUES(?,?,0,'Queued','',?,?,?,?,?,?,?)""",
                                   (kind, "", user["username"], now(),
                                    json.dumps(params["filters"], ensure_ascii=False) if params["filters"] else "",
                                    params["format"], ",".join(params["fields"]), params["view"],
                                    json.dumps(params, ensure_ascii=False)))
                eid = cur.lastrowid
                audit(conn, user, "export", "export", eid, kind)
                conn.commit()
            finally:
                conn.close()
            threading.Thread(target=_export_worker, args=(eid,), daemon=True).start()
            return self.send_json({"ok": True, "data": {"id": eid, "status": "Queued"}}) or True

        if path == "/api/wms/import/report":
            text = (body.get("text") or "").strip()
            if not text:
                raise BizError("import_empty")
            cid = body.get("customer_id") or None
            conn = db()
            try:
                return self.send_json({"ok": True, "data": _import_error_report(
                    conn, user, text, body.get("header_map") or {}, cid)}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/wms/recycle/(customer|location)$", path)
        if m:
            if user["role"] != "admin":
                raise BizError("admin_only")
            kind = m.group(1)
            conn = db()
            try:
                if kind == "customer":
                    cid = int(body.get("id") or 0)
                    if not conn.execute("SELECT 1 FROM customers WHERE id=?", (cid,)).fetchone():
                        raise BizError("customer_missing")
                    conn.execute("UPDATE customers SET deleted_at=NULL WHERE id=?", (cid,))
                    audit(conn, user, "restore", "customer", cid, "")
                else:
                    code = (body.get("id") or "").strip()
                    if not conn.execute("SELECT 1 FROM locations WHERE code=?", (code,)).fetchone():
                        raise BizError("location_not_found", code=code)
                    conn.execute("UPDATE locations SET deleted_at=NULL WHERE code=?", (code,))
                    audit(conn, user, "restore", "location", code, "")
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()

        if path == "/api/wms/stock/move":
            if user["role"] not in ("admin", "operator"):
                raise BizError("admin_edit")
            sku = (body.get("sku") or "").strip()
            frm = (body.get("from") or "").strip()
            to = (body.get("to") or "").strip()
            try:
                qty = int(body.get("qty") or 0)
            except (TypeError, ValueError):
                raise BizError("qty_int")
            if not sku or not frm or not to or qty <= 0:
                raise BizError("field_required")
            if frm == to:
                raise BizError("exists")
            conn = db()
            try:
                # 连接是 autocommit：不显式 BEGIN 的话，「出」已提交、「进」失败就丢货
                conn.execute("BEGIN")
                move_stock(user, "outbound", sku, frm, qty, remark="移库", _conn=conn)
                move_stock(user, "inbound", sku, to, qty, remark="移库", _conn=conn)
                conn.execute("COMMIT")
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()
            return self.send_json({"ok": True, "message": tr(self.lang(), "saved")}) or True

        if path == "/api/wms/stock/move/batch":
            if user["role"] not in ("admin", "operator"):
                raise BizError("admin_edit")
            to = (body.get("to") or "").strip()
            items = body.get("items") or []
            if not to:
                raise BizError("field_required")
            if not isinstance(items, list) or not items:
                raise BizError("field_required")
            conn = db()
            try:
                loc = conn.execute("SELECT code FROM locations WHERE code=? AND IFNULL(deleted_at,'')=''",
                                   (to,)).fetchone()
                if not loc:
                    raise BizError("need_location")
                conn.execute("BEGIN")
                moved = 0
                for it in items:
                    sku = (it.get("sku") or "").strip()
                    frm = (it.get("from") or "").strip()
                    try:
                        qty = int(it.get("qty") or 0)
                    except (TypeError, ValueError):
                        raise BizError("qty_int")
                    if not sku or not frm or qty <= 0:
                        continue
                    if frm == to:
                        continue
                    move_stock(user, "outbound", sku, frm, qty, remark="移库", _conn=conn)
                    move_stock(user, "inbound", sku, to, qty, remark="移库", _conn=conn)
                    moved += qty
                conn.execute("COMMIT")
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()
            return self.send_json({"ok": True, "data": {"moved": moved}}) or True

        return True

    def portal_get(self, path, qs):
        if not self.portal_handles(path):
            return False
        user = self.require_login()
        if not user:
            return True
        conn = db()
        try:
            if path == "/api/customers":
                rows = conn.execute("""
                    SELECT c.*,
                      (SELECT COUNT(*) FROM spus s WHERE s.customer_id=c.id AND IFNULL(s.status,'active')!='archived') fams,
                      (SELECT COUNT(*) FROM products p JOIN spus s2 ON s2.id=p.spu_id
                        WHERE s2.customer_id=c.id AND p.status='active') skus,
                      (SELECT IFNULL(SUM(st.qty),0) FROM stock st
                        JOIN products p2 ON p2.id=st.product_id
                        JOIN spus s3 ON s3.id=p2.spu_id
                        WHERE s3.customer_id=c.id AND p2.status='active') units
                    FROM customers c WHERE IFNULL(c.deleted_at,'')=''
                      AND UPPER(TRIM(c.name))<>? ORDER BY LOWER(c.name)""",
                    (trade.OPERATING_COMPANY,)).fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            m = re.match(r"^/api/customers/(\d+)$", path)
            if m:
                cid = int(m.group(1))
                c = conn.execute("SELECT * FROM customers WHERE id=?", (cid,)).fetchone()
                if not c:
                    raise BizError("customer_missing")
                fams = conn.execute("""SELECT id, code, name, category, brand FROM spus
                                       WHERE customer_id=? AND IFNULL(status,'active')!='archived'
                                       ORDER BY code""", (cid,)).fetchall()
                return self.send_json({"ok": True, "data": {"customer": dict(c),
                                                            "styles": [dict(x) for x in fams]}}) or True

            # CLIENT = 最终收货品牌；列表可按所属 CUSTOMER（集团）过滤
            if path == "/api/clients":
                cid = (qs.get("customer_id") or [""])[0].strip()
                sql = """SELECT cl.*, IFNULL(c.name,'') customer,
                                (SELECT IFNULL(SUM(oi.qty - IFNULL(oi.shipped_qty,0)),0)
                                   FROM order_items oi JOIN orders o ON o.id=oi.order_id
                                  WHERE o.client_id=cl.id AND o.status NOT IN ('cancelled')) open_qty,
                                (SELECT COUNT(*) FROM orders o2 WHERE o2.client_id=cl.id) orders
                           FROM clients cl LEFT JOIN customers c ON c.id=cl.customer_id
                          WHERE IFNULL(cl.deleted_at,'')=''"""
                args = []
                if cid.isdigit():
                    sql += " AND cl.customer_id=?"
                    args.append(int(cid))
                sql += " ORDER BY LOWER(IFNULL(c.name,'')), LOWER(cl.name)"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            m = re.match(r"^/api/clients/(\d+)$", path)
            if m:
                rid = int(m.group(1))
                cl = conn.execute("""SELECT cl.*, IFNULL(c.name,'') customer FROM clients cl
                                       LEFT JOIN customers c ON c.id=cl.customer_id WHERE cl.id=?""",
                                  (rid,)).fetchone()
                if not cl:
                    raise BizError("client_missing")
                return self.send_json({"ok": True, "data": dict(cl)}) or True

            if path == "/api/asns":
                st = (qs.get("status") or [""])[0]
                sql = """SELECT a.*, IFNULL(c.name,'') customer,
                          (SELECT COUNT(*) FROM asn_items i WHERE i.asn_id=a.id) lines,
                          (SELECT IFNULL(SUM(expected_qty),0) FROM asn_items i WHERE i.asn_id=a.id) expected,
                          (SELECT IFNULL(SUM(received_qty),0) FROM asn_items i WHERE i.asn_id=a.id) received
                         FROM asns a LEFT JOIN customers c ON c.id=a.customer_id"""
                args = []
                if st:
                    sql += " WHERE a.status=?"
                    args.append(st)
                sql += " ORDER BY a.id DESC"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            m = re.match(r"^/api/asns/(\d+)$", path)
            if m:
                aid = int(m.group(1))
                a = conn.execute("""SELECT a.*, IFNULL(c.name,'') customer FROM asns a
                                    LEFT JOIN customers c ON c.id=a.customer_id WHERE a.id=?""", (aid,)).fetchone()
                if not a:
                    raise BizError("asn_missing")
                items = conn.execute("""
                    SELECT i.id, i.expected_qty, i.received_qty, p.sku, p.name, p.color, p.size, p.barcode,
                      (SELECT IFNULL(SUM(st.qty),0) FROM stock st WHERE st.product_id=p.id) on_hand
                    FROM asn_items i JOIN products p ON p.id=i.product_id
                    WHERE i.asn_id=? ORDER BY i.id""", (aid,)).fetchall()
                return self.send_json({"ok": True, "data": {"asn": dict(a),
                                                            "items": [dict(x) for x in items]}}) or True

            if path == "/api/orders":
                st = (qs.get("status") or [""])[0]
                sql = """SELECT o.*, IFNULL(c.name,'') customer,
                          (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) lines,
                          (SELECT IFNULL(SUM(qty),0) FROM order_items i WHERE i.order_id=o.id) units,
                          (SELECT IFNULL(SUM(picked_qty),0) FROM order_items i WHERE i.order_id=o.id) picked
                         FROM orders o LEFT JOIN customers c ON c.id=o.customer_id"""
                args = []
                if st:
                    sql += " WHERE o.status=?"
                    args.append(st)
                sql += " ORDER BY o.id DESC"
                return self.send_json({"ok": True, "data": [dict(r) for r in conn.execute(sql, args)]}) or True

            m = re.match(r"^/api/orders/(\d+)$", path)
            if m:
                oid = int(m.group(1))
                o = conn.execute("""SELECT o.*, IFNULL(c.name,'') customer FROM orders o
                                    LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=?""", (oid,)).fetchone()
                if not o:
                    raise BizError("order_missing")
                items = conn.execute("""
                    SELECT i.*, p.sku, p.name, p.color, p.size, p.barcode,
                      (SELECT IFNULL(SUM(st.qty),0) FROM stock st WHERE st.product_id=p.id) available
                    FROM order_items i JOIN products p ON p.id=i.product_id
                    WHERE i.order_id=? ORDER BY i.id""", (oid,)).fetchall()
                return self.send_json({"ok": True, "data": {"order": dict(o),
                                                            "items": [dict(x) for x in items]}}) or True

            if path == "/api/reports/summary":
                g = lambda sql, a=(): _first(conn.execute(sql, a).fetchone())
                today = now()[:10]
                d = {
                    "merchants": g("SELECT COUNT(*) FROM customers WHERE IFNULL(status,'active')='active'"),
                    "products": g("SELECT COUNT(*) FROM products WHERE status='active'"),
                    "units": g("SELECT IFNULL(SUM(qty),0) FROM stock"),
                    "locations": g("SELECT COUNT(DISTINCT location) FROM stock WHERE qty>0"),
                    "low_stock": g("""SELECT COUNT(*) FROM products p WHERE p.status='active'
                                      AND (SELECT IFNULL(SUM(qty),0) FROM stock s WHERE s.product_id=p.id) < p.safety_stock"""),
                    "open_asns": g("SELECT COUNT(*) FROM asns WHERE status!='closed'"),
                    "open_orders": g("SELECT COUNT(*) FROM orders WHERE status NOT IN ('shipped','cancelled')"),
                    "today_in": g("SELECT IFNULL(SUM(qty),0) FROM movements WHERE type='inbound' AND substr(created_at,1,10)=?", (today,)),
                    "today_out": g("SELECT IFNULL(SUM(qty),0) FROM movements WHERE type='outbound' AND substr(created_at,1,10)=?", (today,)),
                }
                return self.send_json({"ok": True, "data": d}) or True

            if path == "/api/reports/onhand":
                cid = (qs.get("customer_id") or [""])[0]
                group = (qs.get("group") or ["sku"])[0]
                where, args = "", []
                if cid:
                    where = " AND s2.customer_id=?"
                    args = [int(cid)]
                if group == "location":
                    rows = conn.execute("""
                        SELECT st.location AS k, COUNT(DISTINCT st.product_id) AS skus, SUM(st.qty) AS qty
                        FROM stock st JOIN products p ON p.id=st.product_id AND p.status='active'
                        LEFT JOIN spus s2 ON s2.id=p.spu_id
                        WHERE st.qty>0%s GROUP BY st.location ORDER BY st.location""" % where, args).fetchall()
                elif group == "merchant":
                    rows = conn.execute("""
                        SELECT MAX(IFNULL(c.name,'(unassigned)')) AS k, COUNT(DISTINCT p.id) AS skus, SUM(st.qty) AS qty
                        FROM stock st JOIN products p ON p.id=st.product_id AND p.status='active'
                        LEFT JOIN spus s2 ON s2.id=p.spu_id
                        LEFT JOIN customers c ON c.id=s2.customer_id
                        WHERE st.qty>0%s GROUP BY s2.customer_id ORDER BY qty DESC""" % where, args).fetchall()
                else:
                    rows = conn.execute("""
                        SELECT p.sku AS k, p.name, p.color, p.size, IFNULL(c.name,'') AS merchant,
                          SUM(st.qty) AS qty, GROUP_CONCAT(st.location || ':' || st.qty, ', ') AS locations
                        FROM stock st JOIN products p ON p.id=st.product_id AND p.status='active'
                        LEFT JOIN spus s2 ON s2.id=p.spu_id
                        LEFT JOIN customers c ON c.id=s2.customer_id
                        WHERE st.qty>0%s GROUP BY p.id, c.name ORDER BY qty DESC""" % where, args).fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True

            if path == "/api/reports/aging":
                rows = conn.execute("""
                    SELECT p.sku, p.name, p.color, p.size, SUM(st.qty) qty,
                      (SELECT MAX(m.created_at) FROM movements m
                        WHERE m.product_id=p.id AND m.type='inbound') last_in
                    FROM stock st JOIN products p ON p.id=st.product_id AND p.status='active'
                    WHERE st.qty>0 GROUP BY p.id ORDER BY qty DESC""").fetchall()
                out, buckets = [], {"0-30": 0, "31-60": 0, "61-90": 0, "90+": 0, "unknown": 0}
                for r in rows:
                    d = _days_since(r["last_in"])
                    b = "unknown" if d is None else ("0-30" if d <= 30 else "31-60" if d <= 60 else "61-90" if d <= 90 else "90+")
                    buckets[b] += r["qty"]
                    out.append({"sku": r["sku"], "name": r["name"], "color": r["color"], "size": r["size"],
                                "qty": r["qty"], "last_in": r["last_in"], "days": d, "bucket": b})
                return self.send_json({"ok": True, "data": out, "buckets": buckets}) or True

            if path == "/api/reports/throughput":
                days = int((qs.get("days") or ["14"])[0])
                start = (datetime.now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
                rows = conn.execute("""SELECT substr(created_at,1,10) d, type, SUM(qty) q
                                       FROM movements WHERE substr(created_at,1,10)>=?
                                       GROUP BY d, type""", (start,)).fetchall()
                series = {}
                for r in rows:
                    series.setdefault(r["d"], {"date": r["d"], "inbound": 0, "outbound": 0})[r["type"]] = r["q"]
                out = []
                for i in range(days):
                    d = (datetime.now() - timedelta(days=days - 1 - i)).strftime("%Y-%m-%d")
                    out.append(series.get(d, {"date": d, "inbound": 0, "outbound": 0}))
                return self.send_json({"ok": True, "data": out}) or True

            if path == "/api/audits":
                limit = min(int((qs.get("limit") or ["200"])[0]), 500)
                rows = conn.execute("SELECT * FROM audits ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
                return self.send_json({"ok": True, "data": [dict(r) for r in rows]}) or True
        finally:
            conn.close()
        return True

    # ---------------- POST ----------------
    def portal_post(self, path):
        if not self.portal_handles(path):
            return False
        user = self.require_login()
        if not user:
            return True
        # 先把请求体读干净：否则残留的 body 会污染下一个请求行（501 Unsupported method）
        body = self.body_json()

        if path == "/api/customers":
            if user["role"] != "admin":
                raise BizError("admin_add")
            b = body
            name = (b.get("name") or "").strip()
            if not name:
                raise BizError("cust_name_required")
            # FAMOUS TARGET is the warehouse operator, not a customer.
            if trade.is_operating_company(name):
                raise BizError("operating_company_not_customer", name=name)
            conn = db()
            try:
                code = doc_no(conn, "customers", "code", "C-", 3)
                cur = conn.execute("""INSERT INTO customers(code,name,contact_name,email,phone,address,status,created_at)
                                      VALUES(?,?,?,?,?,?,'active',?)""",
                                   (code, name, (b.get("contact_name") or "").strip(),
                                    (b.get("email") or "").strip(), (b.get("phone") or "").strip(),
                                    (b.get("address") or "").strip(), now()))
                audit(conn, user, "create", "customer", cur.lastrowid, name)
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": cur.lastrowid, "code": code}}) or True
            finally:
                conn.close()

        if path == "/api/clients":
            b = body
            name = (b.get("name") or "").strip()
            if not name:
                raise BizError("client_name_required")
            conn = db()
            try:
                code = (b.get("code") or "").strip() or doc_no(conn, "clients", "code", "CL-", 3)
                cur = conn.execute("""INSERT INTO clients(customer_id,code,name,contact_name,email,phone,address,status,created_at)
                                      VALUES(?,?,?,?,?,?,?,'active',?)""",
                                   (int(b.get("customer_id") or 0) or None, code, name,
                                    (b.get("contact_name") or "").strip(), (b.get("email") or "").strip(),
                                    (b.get("phone") or "").strip(), (b.get("address") or "").strip(), now()))
                audit(conn, user, "create", "client", cur.lastrowid, name)
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": cur.lastrowid, "code": code}}) or True
            finally:
                conn.close()

        if path == "/api/asns":
            b = body
            items = b.get("items") or []
            conn = db()
            try:
                rows = []
                for it in items:
                    sku = (it.get("sku") or "").strip()
                    qty = int(it.get("qty") or 0)
                    if qty <= 0:
                        continue
                    p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'", (sku,)).fetchone()
                    if not p:
                        raise BizError("product_not_found", sku=sku)
                    rows.append((p["id"], qty))
                if not rows:
                    raise BizError("asn_need_lines")
                no = doc_no(conn, "asns", "no", "ASN-", 4)
                cur = conn.execute("""INSERT INTO asns(no,customer_id,supplier,eta,status,remark,created_by,created_at,
                                        container_no,bl_no,trade_mode,origin_country,port_of_loading)
                                      VALUES(?,?,?,?,'open',?,?,?,?,?,?,?,?)""",
                                   (no, b.get("customer_id") or None, (b.get("supplier") or "").strip(),
                                    (b.get("eta") or "").strip(), (b.get("remark") or "").strip(),
                                    user["username"], now(),
                                    (b.get("container_no") or "").strip(), (b.get("bl_no") or "").strip(),
                                    (b.get("trade_mode") or "general").strip(),
                                    (b.get("origin_country") or "").strip(), (b.get("port_of_loading") or "").strip()))
                aid = cur.lastrowid
                for pid, qty in rows:
                    conn.execute("INSERT INTO asn_items(asn_id,product_id,expected_qty,received_qty) VALUES(?,?,?,0)",
                                 (aid, pid, qty))
                audit(conn, user, "create", "asn", aid, no)
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": aid, "no": no}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/asns/(\d+)/receive$", path)
        if m:
            aid = int(m.group(1))
            b = body
            loc = (b.get("location") or "").strip()
            if not loc:
                raise BizError("need_location")
            conn = db()
            try:
                a = conn.execute("SELECT * FROM asns WHERE id=?", (aid,)).fetchone()
                if not a:
                    raise BizError("asn_missing")
                if a["status"] == "closed":
                    raise BizError("asn_closed")
                done = []
                conn.execute("BEGIN")   # 整张收货单一次事务，任一行失败全部回滚
                for it in (b.get("items") or []):
                    qty = int(it.get("qty") or 0)
                    if qty <= 0:
                        continue
                    row = None
                    if it.get("item_id"):
                        row = conn.execute("SELECT * FROM asn_items WHERE asn_id=? AND id=?",
                                           (aid, int(it["item_id"]))).fetchone()
                    sku = (it.get("sku") or "").strip()
                    if row is None and sku:
                        p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'",
                                         (sku,)).fetchone()
                        if not p:
                            raise BizError("product_not_found", sku=sku)
                        row = conn.execute("SELECT * FROM asn_items WHERE asn_id=? AND product_id=?",
                                           (aid, p["id"])).fetchone()
                    if row is None:
                        raise BizError("asn_line_missing", sku=sku or "?")
                    p = conn.execute("SELECT * FROM products WHERE id=?", (row["product_id"],)).fetchone()
                    res = move_stock(user, "inbound", p["sku"], loc, qty, "", "ASN " + a["no"],
                                     reference_no=a["no"], channel="asn", _conn=conn)
                    conn.execute("UPDATE asn_items SET received_qty=received_qty+? WHERE id=?", (qty, row["id"]))
                    done.append(res)
                tot = conn.execute("""SELECT IFNULL(SUM(expected_qty),0) e, IFNULL(SUM(received_qty),0) r
                                      FROM asn_items WHERE asn_id=?""", (aid,)).fetchone()
                status = "closed" if tot["r"] >= tot["e"] and tot["e"] > 0 else ("partial" if tot["r"] > 0 else "open")
                conn.execute("UPDATE asns SET status=?, closed_at=? WHERE id=?",
                             (status, now() if status == "closed" else None, aid))
                audit(conn, user, "receive", "asn", aid, "%s +%d" % (a["no"], sum(x["qty"] for x in done)))
                conn.execute("COMMIT")
                return self.send_json({"ok": True, "data": {"status": status, "received": tot["r"],
                                                            "expected": tot["e"], "moves": done}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/asns/(\d+)/close$", path)
        if m:
            aid = int(m.group(1))
            conn = db()
            try:
                conn.execute("UPDATE asns SET status='closed', closed_at=? WHERE id=?", (now(), aid))
                audit(conn, user, "close", "asn", aid, "")
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()

        if path == "/api/orders":
            b = body
            conn = db()
            try:
                rows = []
                for it in (b.get("items") or []):
                    sku = (it.get("sku") or "").strip()
                    qty = int(it.get("qty") or 0)
                    if qty <= 0:
                        continue
                    p = conn.execute("SELECT * FROM products WHERE UPPER(sku)=UPPER(?) AND status='active'", (sku,)).fetchone()
                    if not p:
                        raise BizError("product_not_found", sku=sku)
                    rows.append((p["id"], qty))
                if not rows:
                    raise BizError("order_need_lines")
                no = doc_no(conn, "orders", "no", "SO-", 4)
                cur = conn.execute("""INSERT INTO orders(no,customer_id,customer_ref,status,remark,created_by,created_at)
                                      VALUES(?,?,?,'draft',?,?,?)""",
                                   (no, b.get("customer_id") or None, (b.get("customer_ref") or "").strip(),
                                    (b.get("remark") or "").strip(), user["username"], now()))
                oid = cur.lastrowid
                for pid, qty in rows:
                    conn.execute("INSERT INTO order_items(order_id,product_id,qty) VALUES(?,?,?)", (oid, pid, qty))
                audit(conn, user, "create", "order", oid, no)
                conn.commit()
                return self.send_json({"ok": True, "data": {"id": oid, "no": no}}) or True
            finally:
                conn.close()

        m = re.match(r"^/api/orders/(\d+)/(allocate|pick|ship|cancel)$", path)
        if m:
            oid, act = int(m.group(1)), m.group(2)
            b = body
            conn = db()
            try:
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                if not o:
                    raise BizError("order_missing")
                items = conn.execute("""SELECT i.*, p.sku FROM order_items i JOIN products p ON p.id=i.product_id
                                        WHERE i.order_id=? ORDER BY i.id""", (oid,)).fetchall()

                if act == "cancel":
                    if o["status"] in ("shipped", "cancelled"):
                        raise BizError("order_locked")
                    conn.execute("UPDATE orders SET status='cancelled' WHERE id=?", (oid,))
                    audit(conn, user, "cancel", "order", oid, o["no"])
                    conn.commit()
                    return self.send_json({"ok": True, "data": {"status": "cancelled"}}) or True

                if act == "allocate":
                    if o["status"] not in ("draft", "allocated", "partial"):
                        raise BizError("order_locked")
                    short = 0
                    for it in items:
                        avail = _first(conn.execute("SELECT IFNULL(SUM(qty),0) FROM stock WHERE product_id=?",
                                             (it["product_id"],)).fetchone())
                        alloc = min(it["qty"], avail)
                        conn.execute("UPDATE order_items SET allocated_qty=? WHERE id=?", (alloc, it["id"]))
                        short += it["qty"] - alloc
                    status = "allocated" if short == 0 else "partial"
                    conn.execute("UPDATE orders SET status=?, allocated_at=? WHERE id=?", (status, now(), oid))
                    audit(conn, user, "allocate", "order", oid, "%s short=%d" % (o["no"], short))
                    conn.commit()
                    return self.send_json({"ok": True, "data": {"status": status, "short": short}}) or True

                if act == "pick":
                    if o["status"] not in ("allocated", "partial"):
                        raise BizError("order_need_allocate")
                    total = 0
                    for it in items:
                        conn.execute("UPDATE order_items SET picked_qty=allocated_qty WHERE id=?", (it["id"],))
                        total += it["allocated_qty"]
                    if total <= 0:
                        raise BizError("order_nothing_allocated")
                    conn.execute("UPDATE orders SET status='picked' WHERE id=?", (oid,))
                    audit(conn, user, "pick", "order", oid, "%s units=%d" % (o["no"], total))
                    conn.commit()
                    return self.send_json({"ok": True, "data": {"status": "picked", "units": total}}) or True

                if act == "ship":
                    if o["status"] not in ("picked", "packed", "allocated", "partial"):
                        raise BizError("order_need_pick")
                    carrier = (b.get("carrier") or "").strip()
                    tracking = (b.get("tracking_no") or "").strip()
                    shipped = 0
                    conn.execute("BEGIN")   # 整单发运同一事务，缺货就整单回滚
                    for it in items:
                        need = it["picked_qty"] or it["allocated_qty"]
                        if need <= 0:
                            continue
                        left = need
                        locs = conn.execute("""SELECT location, qty FROM stock WHERE product_id=? AND qty>0 """ + FIFO_SQL,
                                            (it["product_id"],)).fetchall()
                        for L in locs:
                            if left <= 0:
                                break
                            take = min(left, L["qty"])
                            move_stock(user, "outbound", it["sku"], L["location"], take, "", "SO " + o["no"],
                                       reference_no=o["no"], channel="order",
                                       courier=carrier, tracking_no=tracking, _conn=conn)
                            left -= take
                        if left > 0:
                            raise BizError("insufficient", name=it["sku"], loc="-", have=need - left,
                                           unit="pcs", want=need)
                        conn.execute("UPDATE order_items SET shipped_qty=? WHERE id=?", (need, it["id"]))
                        shipped += need
                    conn.execute("""UPDATE orders SET status='shipped', carrier=?, tracking_no=?, shipped_at=?
                                    WHERE id=?""", (carrier or None, tracking or None, now(), oid))
                    audit(conn, user, "ship", "order", oid, "%s units=%d %s %s" % (o["no"], shipped, carrier, tracking))
                    conn.execute("COMMIT")
                    return self.send_json({"ok": True, "data": {"status": "shipped", "units": shipped}}) or True
            finally:
                conn.close()

        if path == "/api/orders/pack":
            return True
        return True

    # ---------------- PUT / DELETE ----------------
    def portal_put(self, path):
        if not self.portal_handles(path):
            return False
        user = self.require_login()
        if not user:
            return True
        m = re.match(r"^/api/customers/(\d+)$", path)
        if m:
            if user["role"] != "admin":
                raise BizError("admin_add")
            cid = int(m.group(1))
            b = self.body_json()
            conn = db()
            try:
                sets, args = [], []
                for k in ("name", "contact_name", "email", "phone", "address", "status"):
                    if k in b:
                        sets.append("%s=?" % k)
                        args.append((b.get(k) or "").strip())
                if not sets:
                    return self.send_json({"ok": True}) or True
                args.append(cid)
                conn.execute("UPDATE customers SET %s WHERE id=?" % ",".join(sets), args)
                audit(conn, user, "update", "customer", cid, ",".join(s.split("=")[0] for s in sets))
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()
        m = re.match(r"^/api/clients/(\d+)$", path)
        if m:
            rid = int(m.group(1))
            b = self.body_json()
            conn = db()
            try:
                sets, args = [], []
                for k in ("name", "contact_name", "email", "phone", "address", "status"):
                    if k in b:
                        sets.append("%s=?" % k)
                        args.append((b.get(k) or "").strip())
                for k in ("customer_id", "code"):
                    if k in b:
                        sets.append("%s=?" % k)
                        args.append((b.get(k) or None))
                if not sets:
                    return self.send_json({"ok": True}) or True
                args.append(rid)
                conn.execute("UPDATE clients SET %s WHERE id=?" % ",".join(sets), args)
                audit(conn, user, "update", "client", rid, ",".join(x.split("=")[0] for x in sets))
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()
        return True

    def portal_delete(self, path):
        if not self.portal_handles(path):
            return False
        user = self.require_login()
        if not user:
            return True
        m = re.match(r"^/api/customers/(\d+)$", path)
        if m:
            if user["role"] != "admin":
                raise BizError("admin_add")
            cid = int(m.group(1))
            conn = db()
            try:
                used = _first(conn.execute("SELECT COUNT(*) FROM spus WHERE customer_id=?", (cid,)).fetchone())
                if used:
                    raise BizError("customer_has_stock")
                # 软删除：记录删除时间，回收站可恢复；历史单据仍能显示客户名称
                conn.execute("UPDATE customers SET deleted_at=? WHERE id=?", (now(), cid))
                audit(conn, user, "delete", "customer", cid, "soft")
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()
        m = re.match(r"^/api/clients/(\d+)$", path)
        if m:
            rid = int(m.group(1))
            conn = db()
            try:
                conn.execute("UPDATE clients SET deleted_at=? WHERE id=?", (now(), rid))
                audit(conn, user, "delete", "client", rid, "soft")
                conn.commit()
                return self.send_json({"ok": True}) or True
            finally:
                conn.close()
        return True


def lan_ips():
    """列出本机局域网 IP，方便手机访问"""
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ips.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in ips and not ip.startswith("127."):
                ips.append(ip)
    except Exception:
        pass
    return ips


def main():
    init_db()
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print("=" * 56)
    print("  云端仓库出入货管理系统 Demo 已启动")
    print(f"  打开浏览器： http://localhost:{PORT}")
    for ip in lan_ips():
        print(f"  手机访问：   http://{ip}:{PORT}   （同一 WiFi）")
    print("  管理员 admin / admin123     仓务员 keeper / keeper123")
    print("=" * 56)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")


if __name__ == "__main__":
    main()
