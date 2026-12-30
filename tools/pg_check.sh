#!/usr/bin/env bash
# 一条命令的 PostgreSQL 回归。推送前跑一遍，抓「SQLite 能过、PG 报错」这类方言问题。
#
#   bash tools/pg_check.sh              # 起 PG 实例（若没起）+ 全量回归
#   bash tools/pg_check.sh --stop       # 关掉这个测试实例
#
# 不碰线上：只在本地 8022 端口起一个内嵌 PG 测试实例，用的是测试数据目录。
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${WMS_PG_PORT:-8022}"
DATA="${WMS_PG_DATA:-/home/user/pgtest/data}"
LOG="${WMS_PG_LOG:-/home/user/pgtest/app3.log}"
BASE="http://127.0.0.1:${PORT}/"

kill_port() {
  local pid
  pid=$(ss -lptn "sport = :${PORT}" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)
  [ -n "${pid:-}" ] && kill -9 "$pid" && sleep 1
}

if [ "${1:-}" = "--stop" ]; then
  kill_port
  echo "已停止 8022 上的测试实例"
  exit 0
fi

up() { curl -s -o /dev/null -w "%{http_code}" "$BASE" | grep -q 200; }

if ! up; then
  echo "→ 启动内嵌 PostgreSQL 测试实例（端口 ${PORT}，数据目录 ${DATA}）"
  python3 -c "import pgserver; pgserver.get_server('${DATA}', cleanup_mode=None)" </dev/null >/dev/null 2>&1 3>&- || {
    echo "!! pgserver 不可用：pip install pgserver"; exit 2; }
  mkdir -p "$(dirname "$LOG")"
  # 关键：把 stdin/多余 fd 都摘干净，否则后台实例会一直攥着调用方的管道，外层 tail/日志就永远等不到结束
  ( cd "$REPO" && DATABASE_URL="postgresql://postgres:@/wms?host=${DATA}" PORT="${PORT}" \
      setsid python3 app.py </dev/null > "$LOG" 2>&1 3>&- 4>&- 5>&- & )
  for _ in $(seq 1 30); do up && break; sleep 1; done
  up || { echo "!! 实例没起来，看 ${LOG}"; tail -20 "$LOG"; exit 2; }
fi

echo "→ 回归目标 ${BASE}"
python3 "$REPO/tools/pg_regression.py" "$BASE"
rc=$?

if [ $rc -ne 0 ]; then
  echo
  echo "有 FAIL：先在本地修，再 commit/push。日志：${LOG}"
  echo "查最近一次报错：grep -n \"Error\\|error\" ${LOG} | tail -20"
else
  echo
  echo "可以推送了。测试实例仍在 8022 跑着，收工用：bash tools/pg_check.sh --stop"
fi
exit $rc
