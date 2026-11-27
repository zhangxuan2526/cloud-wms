#!/usr/bin/env bash
# 一条命令启动手机 App（Expo Go 扫码）
#   bash start.sh            隧道模式（跨 WiFi / 4G 都能扫；需要 Expo token）
#   bash start.sh --lan      局域网模式（同一 WiFi 最快，不需要 token）
#   bash start.sh --check    体检：token、隧道依赖、后端端口，一次性看清楚
#
# token 只需准备一次（不要提交到 git，已 gitignore）：
#   echo "你的 Expo access token" > ../.expo-token
#   # 或临时：EXPO_TOKEN=xxxx bash start.sh
# 生成地址：https://expo.dev/settings/access-tokens
set -e
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"

MODE="${1:---tunnel}"

# ---------- token：环境变量 > ../.expo-token ----------
if [ -z "$EXPO_TOKEN" ] && [ -f "$ROOT/.expo-token" ]; then
  EXPO_TOKEN="$(tr -d ' \r\n' < "$ROOT/.expo-token")"
fi

# ---------- 体检 ----------
if [ "$MODE" = "--check" ]; then
  echo "== 1. Expo token =="
  if [ -z "$EXPO_TOKEN" ]; then
    echo "  ✗ 没有 token（隧道模式必填）：echo \"你的token\" > $ROOT/.expo-token"
  else
    who=$(curl -s -m 15 -X POST https://api.expo.dev/graphql \
      -H 'Content-Type: application/json' -H "Authorization: Bearer $EXPO_TOKEN" \
      -d '{"query":"{ meActor { __typename ... on User { username } } }"}' 2>/dev/null \
      | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['data']['meActor'].get('username') or '')" 2>/dev/null || echo "")
    if [ -n "$who" ]; then echo "  ✓ token 有效，账号：$who"; else echo "  ✗ token 无效或已撤销，去 expo.dev 重新生成"; fi
  fi

  echo "== 2. 隧道依赖 @expo/ngrok =="
  if [ -d wmsapp/node_modules/@expo/ngrok ]; then
    echo "  ✓ 已安装"
  else
    echo "  ! 未安装（隧道模式会直接报 CommandError）；start.sh 首次会自动装"
  fi

  echo "== 3. 后端 8000 =="
  code=$(curl -s -o /dev/null -w "%{http_code}" -m 8 http://localhost:8000/ || echo 000)
  if [ "$code" = "200" ]; then echo "  ✓ 本机 http://localhost:8000 正常"; else echo "  ✗ 后端没起，先在另一个终端 python3 app.py"; fi

  echo "== 3.5 Codespaces 端口转发 =="
  if [ -n "$CODESPACE_NAME" ]; then
    echo "  ✓ 检测到 Codespaces：$CODESPACE_NAME"
    echo "    请确认 PORTS 里 8000 和 8081 都是 Public，地址分别是："
    echo "    https://${CODESPACE_NAME}-8000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
    echo "    https://${CODESPACE_NAME}-8081.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  else
    echo "  - 不在 Codespaces 里（普通电脑可忽略）"
  fi

  echo "== 4. 外网出口（隧道要能连 ngrok）=="
  probe() {
    local out
    out=$(curl -s -o /dev/null -w "%{http_code}" -m 10 "$1" 2>/dev/null) || out=""
    [ -z "$out" ] && out="000"
    printf "  %-40s → %s\n" "$1" "$out"
  }
  probe https://api.expo.dev/
  probe https://connect.ngrok-agent.com/
  probe https://tunnel.ngrok.com/
  echo "  说明：000 = 连不上（DNS/防火墙直接拦），503 = 被代理拦。这两种都建不了 ngrok 隧道，"
  echo "        直接用 --codespace 模式（走 8081 端口转发，不需要 ngrok）。"
  exit 0
fi

# ---------- --codespace：走端口转发，不需要 ngrok ----------
if [ "$MODE" = "--codespace" ]; then
  if [ -z "$CODESPACE_NAME" ]; then
    echo "✗ --codespace 只在 GitHub Codespaces 里用；普通电脑请用 --lan 或 --tunnel"
    exit 1
  fi
  DOMAIN="${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  export EXPO_PACKAGER_PROXY_URL="https://${CODESPACE_NAME}-8081.${DOMAIN}"
  echo "✔ Metro 对外地址：$EXPO_PACKAGER_PROXY_URL"
  echo "  前提：PORTS 面板把 8081 设为 Public（一次即可）"
fi

# ---------- 首次创建工程 ----------
if [ ! -d wmsapp ]; then
  echo "首次运行：创建 Expo 项目（要下载依赖，约 3-8 分钟）..."
  npx --yes create-expo-app@latest wmsapp --template blank
  cd wmsapp
  echo "安装相机模块 expo-camera ..."
  npx expo install expo-camera
else
  cd wmsapp
fi

cp ../App.js ./App.js

# ---------- 隧道模式：必须有 token + ngrok ----------
if [ "$MODE" = "--tunnel" ]; then
  if [ -z "$EXPO_TOKEN" ]; then
    echo ""
    echo "✗ 隧道模式（跨 WiFi）必须有 Expo token："
    echo "   1) 打开 https://expo.dev/settings/access-tokens 生成 token"
    echo "   2) echo \"你的token\" > $ROOT/.expo-token"
    echo "   3) 再执行 bash start.sh"
    echo "   仅同一 WiFi 时可用：bash start.sh --lan"
    exit 1
  fi
  export EXPO_TOKEN
  if [ ! -d node_modules/@expo/ngrok ]; then
    echo "安装隧道依赖 @expo/ngrok（只需一次）..."
    npm i -D @expo/ngrok@^4.1.0 >/dev/null 2>&1 || npm i -D @expo/ngrok
  fi
  echo "✔ token 已载入，ngrok 已就绪"
fi

RUN_MODE="$MODE"
[ "$MODE" = "--codespace" ] && RUN_MODE="--lan"
PORT_ARG=""
[ "$MODE" = "--codespace" ] && PORT_ARG="--port 8081"

echo ""
echo "=================================================================="
echo "  1) 手机装 Expo Go（App Store / Play 搜 Expo Go）"
echo "  2) 用 Expo Go 里的「Scan QR code」扫下面的二维码"
echo "  3) App 登录页的「后端地址」必须是手机能访问的："
echo "     · 同一 WiFi：http://<电脑局域网IP>:8000"
echo "     · 跨 WiFi / 4G / Codespaces：把 8000 端口公开后填"
echo "       https://<codespace名>-8000.app.github.dev"
echo "  4) 如果 ngrok 被网络挡住（--check 里显示 503）："
echo "     在 Codespaces 把 8081 端口也设为 Public，Expo Go 里选"
echo "     「Enter URL manually」填 https://<codespace名>-8081.app.github.dev"
echo "  模式：$MODE"
echo "=================================================================="
echo ""
exec npx expo start $RUN_MODE $PORT_ARG
