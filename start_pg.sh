#!/usr/bin/env bash
# 在本机（或任意 Linux 主机）以 PostgreSQL 模式启动系统
# 用法： bash start_pg.sh [端口]
# 数据目录固定放 /home/user/wms-pgdata（持久盘），重启环境后数据仍在
set -u
PORT="${1:-8130}"
PGBIN=/home/user/.local/lib/python3.12/site-packages/pgserver/pginstall/bin
PGDATA=/home/user/wms-pgdata
DSN='postgresql://wms@127.0.0.1:5432/wms'
DIR="$(cd "$(dirname "$0")" && pwd)"

# 1) 数据库
if ! "$PGBIN/pg_isready" -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
  if [ ! -s "$PGDATA/PG_VERSION" ]; then
    echo "[pg] 初始化数据目录 $PGDATA"
    "$PGBIN/initdb" -D "$PGDATA" -U wms --auth=trust -E UTF8 >/dev/null
  fi
  echo "[pg] 启动"
  "$PGBIN/pg_ctl" -D "$PGDATA" \
    -o "-p 5432 -k $PGDATA -c listen_addresses=127.0.0.1" \
    -l "$PGDATA/server.log" start >/dev/null
  sleep 3
  "$PGBIN/psql" -h 127.0.0.1 -p 5432 -U wms -d postgres -tAc \
    "SELECT 1 FROM pg_database WHERE datname='wms'" | grep -q 1 || \
    "$PGBIN/createdb" -h 127.0.0.1 -p 5432 -U wms wms
fi
"$PGBIN/pg_isready" -h 127.0.0.1 -p 5432 || exit 1

# 2) 应用（旧进程先停）
pkill -f "python3 app.py" 2>/dev/null
sleep 1
cd "$DIR" || exit 1
DATABASE_URL="$DSN" PORT="$PORT" setsid nohup python3 app.py >/tmp/app_pg.log 2>&1 < /dev/null &
sleep 3
curl -s -m 5 -o /dev/null -w "应用已启动 http://127.0.0.1:$PORT  code:%{http_code}\n" "http://127.0.0.1:$PORT/"
