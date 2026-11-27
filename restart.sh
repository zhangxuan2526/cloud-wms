#!/usr/bin/env bash
# 一键重启 WMS：停掉旧进程 → 拉起新进程（不重置数据）
# 用法：bash restart.sh        普通重启
#       bash restart.sh reset  重启前把数据重置成服装种子
cd "$(dirname "$0")" || exit 1

pkill -f "python3 app.py" >/dev/null 2>&1
sleep 1

if [ "$1" = "reset" ]; then
  python3 reset_demo.py || exit 1
fi

nohup python3 app.py > wms.log 2>&1 &
sleep 2

PORT="${PORT:-8000}"
code=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:${PORT}/" || true)
if [ "$code" = "200" ]; then
  echo "✅ WMS 已启动：http://localhost:${PORT}/   日志：wms.log"
else
  echo "⚠️  启动异常（HTTP ${code}），看日志：tail -50 wms.log"
fi
