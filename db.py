"""
数据库访问层 —— PostgreSQL
--------------------------------------------------------------------------
设计取舍
1. 生产 / 参赛 / 客户试用环境统一走 PostgreSQL：设置 DATABASE_URL 即可
   （也支持 PGHOST/PGUSER/PGPASSWORD/... 这套 libpq 标准变量）。
2. 没配 DATABASE_URL 时 app.py 会回落到原来的 SQLite 单文件模式，
   保证「拿到代码直接 python3 app.py」还能跑，离线演示不受影响。
3. 业务代码里现存的是 SQLite 写法（? 占位符、IFNULL、GROUP_CONCAT、
   INSERT OR IGNORE、cursor.lastrowid、PRAGMA table_info），
   统一在这一层翻译成 Postgres 写法，避免在 3500 行里手工改 365 处
   SQL 造成的回归风险。

翻译规则（都有对应单测）：
    ?                       -> %s        （字符串字面量里的 ? 不动）
    IFNULL(a, b)            -> COALESCE(a, b)
    LIKE / NOT LIKE         -> ILIKE / NOT ILIKE（SQLite 的 LIKE 天生不区分大小写）
    GROUP_CONCAT(x[, sep])  -> STRING_AGG((x)::text, sep)
    INSERT OR IGNORE INTO   -> INSERT INTO ... ON CONFLICT DO NOTHING
    BEGIN IMMEDIATE         -> BEGIN
    INTEGER PRIMARY KEY AUTOINCREMENT -> SERIAL PRIMARY KEY
    REAL / BLOB             -> DOUBLE PRECISION / BYTEA
    PRAGMA table_info(t)    -> information_schema 查询
    cursor.lastrowid        -> INSERT ... RETURNING id
"""
import os
import queue
import re
import threading

try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError:                                    # 没装驱动时退化为纯 SQLite
    psycopg = None
    dict_row = None


def _resolve_dsn():
    url = os.environ.get("DATABASE_URL") or os.environ.get("PG_URL")
    if url:
        url = url.strip()
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://"):]
        return url
    if os.environ.get("PGHOST"):
        return ""                                      # 交给 libpq 自己拼
    return None


PG_DSN = _resolve_dsn() if psycopg else None
ENABLED = psycopg is not None and PG_DSN is not None

_MAX_POOL = int(os.environ.get("PG_POOL_SIZE", "8"))
_pool = queue.LifoQueue()
_pool_lock = threading.Lock()
_has_id_cache = {}


# ------------------------------------------------------------------ SQL 翻译
_LITERAL = re.compile(r"'(?:[^']|'')*'")
_GROUP_CONCAT = re.compile(r"GROUP_CONCAT\s*\(", re.I)
_INSERT = re.compile(r"^\s*INSERT\s+INTO\s+([A-Za-z_][\w]*)", re.I)
_PRAGMA_TABLE = re.compile(r"^\s*PRAGMA\s+(?:table_info|table_xinfo)\s*\(\s*['\"]?(\w+)['\"]?\s*\)\s*;?\s*$", re.I)
_PRAGMA_OTHER = re.compile(r"^\s*PRAGMA\s+", re.I)
_MASTER_TABLES = re.compile(
    r"^\s*SELECT\s+name\s+FROM\s+sqlite_master\s+WHERE\s+type\s*=\s*'table'\s*;?\s*$", re.I
)
_LAST_ID = re.compile(r"(?i)^\s*SELECT\s+last_insert_rowid\(\s*\)\s*(?:AS\s+(\w+))?\s*;?\s*$")


def _match_paren(s, open_idx):
    depth = 0
    i = open_idx
    n = len(s)
    in_str = False
    while i < n:
        ch = s[i]
        if in_str:
            if ch == "'":
                if i + 1 < n and s[i + 1] == "'":
                    i += 2
                    continue
                in_str = False
        elif ch == "'":
            in_str = True
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return -1


def _split_args(inner):
    args, depth, cur, in_str, i = [], 0, [], False, 0
    while i < len(inner):
        ch = inner[i]
        if in_str:
            cur.append(ch)
            if ch == "'":
                if i + 1 < len(inner) and inner[i + 1] == "'":
                    cur.append(inner[i + 1])
                    i += 2
                    continue
                in_str = False
        elif ch == "'":
            in_str = True
            cur.append(ch)
        elif ch == "(":
            depth += 1
            cur.append(ch)
        elif ch == ")":
            depth -= 1
            cur.append(ch)
        elif ch == "," and depth == 0:
            args.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
        i += 1
    args.append("".join(cur).strip())
    return [a for a in args if a]


def _rewrite_group_concat(sql):
    out = sql
    while True:
        m = _GROUP_CONCAT.search(out)
        if not m:
            break
        open_idx = m.end() - 1
        close_idx = _match_paren(out, open_idx)
        if close_idx < 0:
            break
        inner = out[open_idx + 1:close_idx]
        args = _split_args(inner)
        if not args:
            break
        expr, sep = args[0], (args[1] if len(args) > 1 else "','")
        distinct = ""
        if re.match(r"(?i)^distinct\s+", expr):
            distinct = "DISTINCT "
            expr = re.sub(r"(?i)^distinct\s+", "", expr, count=1)
        new = "STRING_AGG(%s((%s)::text), %s)" % (distinct, expr, sep)
        out = out[:m.start()] + new + out[close_idx + 1:]
    return out


def _escape_percent(text):
    return text.replace("%", "%%")


def translate(sql, has_params):
    """把 SQLite 风格 SQL 翻译成 Postgres 风格；返回 (sql, is_insert)。"""
    if not isinstance(sql, str):
        return sql, False

    m = _PRAGMA_TABLE.match(sql)
    if m:
        table = m.group(1)
        return (
            "SELECT column_name AS name, data_type AS type, is_nullable AS notnull_default "
            "FROM information_schema.columns WHERE table_schema = current_schema() "
            "AND table_name = '%s' ORDER BY ordinal_position" % table.replace("'", "''"),
            False,
        )
    if _PRAGMA_OTHER.match(sql):
        return "SELECT 1", False                       # PRAGMA foreign_keys = ON 之类，Postgres 无对应

    # sqlite_master：SQLite 专用的表清单，Postgres 走 information_schema
    m_master = _MASTER_TABLES.match(sql)
    if m_master:
        return (
            "SELECT table_name AS name FROM information_schema.tables "
            "WHERE table_schema = current_schema() ORDER BY table_name",
            False,
        )

    sql = re.sub(r"(?i)DEFAULT\s*\(\s*datetime\s*\(\s*'now'\s*\)\s*\)", "DEFAULT now()", sql)
    sql = re.sub(r"(?i)datetime\s*\(\s*'now'\s*\)", "now()", sql)
    sql = re.sub(r"(?i)date\s*\(\s*'now'\s*,\s*'localtime'\s*\)",
                 "to_char(CURRENT_DATE,'YYYY-MM-DD')", sql)
    sql = re.sub(r"(?i)date\s*\(\s*'now'\s*,\s*'([+-]?\d+)\s*days?'\s*\)",
                 r"to_char(CURRENT_DATE \1,'YYYY-MM-DD')", sql)
    sql = re.sub(r"(?i)date\s*\(\s*'now'\s*\)",
                 "to_char(CURRENT_DATE,'YYYY-MM-DD')", sql)
    sql = _rewrite_group_concat(sql)
    sql = re.sub(r"(?i)\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b", "SERIAL PRIMARY KEY", sql)
    sql = re.sub(r"(?i)\bAUTOINCREMENT\b", "", sql)
    sql = re.sub(r"(?i)\bREAL\b", "DOUBLE PRECISION", sql)
    sql = re.sub(r"(?i)\bBLOB\b", "BYTEA", sql)

    is_insert = bool(_INSERT.match(sql))
    ignore_dup = bool(re.search(r"(?i)INSERT\s+OR\s+IGNORE", sql)) or bool(
        re.search(r"(?i)INSERT\s+OR\s+REPLACE", sql)
    )

    # 按字符串字面量切段：只在非字面量里做关键字替换，字面量里只做 % 转义
    parts = []
    pos = 0
    for lit in _LITERAL.finditer(sql):
        parts.append((False, sql[pos:lit.start()]))
        parts.append((True, lit.group(0)))
        pos = lit.end()
    parts.append((False, sql[pos:]))

    out = []
    for is_lit, text in parts:
        if is_lit:
            out.append(_escape_percent(text) if has_params else text)
            continue
        text = re.sub(r"(?i)\bIFNULL\s*\(", "COALESCE(", text)
        text = re.sub(r"(?i)\bINSERT\s+OR\s+IGNORE\s+INTO\b", "INSERT INTO", text)
        text = re.sub(r"(?i)\bBEGIN\s+IMMEDIATE\b", "BEGIN", text)
        text = re.sub(r"(?i)\bBEGIN\s+EXCLUSIVE\b", "BEGIN", text)
        text = re.sub(r"(?i)\bNOT\s+LIKE\b", "NOT ILIKE", text)
        text = re.sub(r"(?i)(?<!ILIKE\s)(?<!NOT\s)\bLIKE\b", "ILIKE", text)
        text = text.replace("?", "\x00")
        out.append(_escape_percent(text) if has_params else text)

    sql = "".join(out).replace("\x00", "%s")

    if ignore_dup and "on conflict" not in sql.lower():
        sql = sql.rstrip().rstrip(";") + " ON CONFLICT DO NOTHING"

    return sql, is_insert


# ------------------------------------------------------------------ 游标代理
class _Cur:
    __slots__ = ("_c", "lastrowid")

    def __init__(self, cur, lastrowid=None):
        self._c = cur
        self.lastrowid = lastrowid

    def fetchone(self):
        return self._c.fetchone()

    def fetchall(self):
        return self._c.fetchall()

    def fetchmany(self, size=1):
        return self._c.fetchmany(size)

    def __iter__(self):
        return iter(self._c)

    def close(self):
        try:
            self._c.close()
        except Exception:
            pass


class _FakeCur:
    """用于 last_insert_rowid() / changes() 这类 SQLite 专有查询的应答。"""

    __slots__ = ("_row", "lastrowid")

    def __init__(self, row):
        self._row = row
        self.lastrowid = None

    def fetchone(self):
        return self._row

    def fetchall(self):
        return [self._row]

    def __iter__(self):
        return iter([self._row])

    def close(self):
        pass


class Conn:
    """psycopg 连接的轻量包装，接口对齐 sqlite3.Connection 的常用部分。"""

    def __init__(self, raw):
        self._raw = raw
        self._closed = False
        self._last_id = None

    # -- 连接池 -------------------------------------------------------
    def _release(self, broken=False):
        if self._closed:
            return
        self._closed = True
        _release_raw(self._raw, broken)

    def close(self):
        self._release()

    def __del__(self):
        try:
            self._release()
        except Exception:
            pass

    def commit(self):
        self._raw.commit()

    def rollback(self):
        try:
            self._raw.rollback()
        except Exception:
            pass

    # -- 查询 ---------------------------------------------------------
    def _has_id_column(self, table):
        if table in _has_id_cache:
            return _has_id_cache[table]
        cur = self._raw.cursor()
        try:
            cur.execute(
                "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() "
                "AND table_name = %s AND column_name = 'id'", (table,)
            )
            val = cur.fetchone() is not None
        finally:
            cur.close()
        _has_id_cache[table] = val
        return val

    def execute(self, sql, params=None):
        if isinstance(sql, str):
            m_id = _LAST_ID.match(sql)
            if m_id:
                key = m_id.group(1) or "last_insert_rowid()"
                return _FakeCur({key: self._last_id})
        text, is_insert = translate(sql, params is not None)
        table = None
        m = _INSERT.match(text)
        if m:
            table = m.group(1)
        need_id = bool(
            table and is_insert and "returning" not in text.lower() and self._has_id_column(table)
        )
        if need_id:
            text = text.rstrip().rstrip(";") + " RETURNING id"

        cur = self._raw.cursor()
        try:
            if params is None:
                cur.execute(text)
            else:
                cur.execute(text, params)
        except Exception as exc:                        # 让上层看到原始 SQL，方便定位
            try:
                cur.close()
            except Exception:
                pass
            raise type(exc)("%s [SQL: %s]" % (exc, " ".join(text.split())[:400])) from None

        lastrowid = None
        if need_id:
            row = cur.fetchone()
            lastrowid = row.get("id") if isinstance(row, dict) else (row[0] if row else None)
            self._last_id = lastrowid
        return _Cur(cur, lastrowid)

    def executescript(self, script):
        stmt, in_str, i = [], False, 0
        buf = []
        while i < len(script):
            ch = script[i]
            if in_str:
                buf.append(ch)
                if ch == "'":
                    if i + 1 < len(script) and script[i + 1] == "'":
                        buf.append(script[i + 1])
                        i += 2
                        continue
                    in_str = False
            elif ch == "'":
                in_str = True
                buf.append(ch)
            elif ch == ";":
                stmt.append("".join(buf))
                buf = []
            else:
                buf.append(ch)
            i += 1
        stmt.append("".join(buf))
        for s in stmt:
            body = "\n".join(l for l in s.splitlines() if not l.strip().startswith("--")).strip()
            if body:
                self.execute(body)


# ------------------------------------------------------------------ 连接池
def _release_raw(raw, broken=False):
    if broken:
        try:
            raw.close()
        except Exception:
            pass
        return
    try:
        if raw.closed:
            return
        if raw.info.transaction_status != 0:          # 有残留事务先回滚
            raw.rollback()
    except Exception:
        try:
            raw.close()
        except Exception:
            pass
        return
    with _pool_lock:
        if _pool.qsize() < _MAX_POOL:
            _pool.put(raw)
            return
    try:
        raw.close()
    except Exception:
        pass


def connect():
    """取一个 Postgres 连接（池化）。"""
    if not ENABLED:
        raise RuntimeError(
            "PostgreSQL is not configured: set the DATABASE_URL environment variable, "
            "e.g. postgresql://user:pass@host:5432/wms"
        )
    try:
        raw = _pool.get_nowait()
    except queue.Empty:
        raw = psycopg.connect(PG_DSN, row_factory=dict_row, autocommit=True, connect_timeout=10)
    else:
        if raw.closed:
            raw = psycopg.connect(PG_DSN, row_factory=dict_row, autocommit=True, connect_timeout=10)
    return Conn(raw)


def reset_schema():
    """把当前库的所有表删掉（相当于 SQLite 的 rm warehouse.db）。"""
    conn = connect()
    try:
        cur = conn.execute(
            "SELECT tablename FROM pg_tables WHERE schemaname = current_schema()"
        )
        names = [r["tablename"] for r in cur.fetchall()]
        for n in names:
            conn.execute('DROP TABLE IF EXISTS "%s" CASCADE' % n.replace('"', ''))
        conn.execute("DROP SEQUENCE IF EXISTS wms_seq CASCADE")
        return names
    finally:
        conn.close()


def info():
    if not ENABLED:
        return {"driver": "sqlite", "dsn": ""}
    safe = re.sub(r"://[^@/]+@", "://***@", PG_DSN or "")
    return {"driver": "postgresql", "dsn": safe}
