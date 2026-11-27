#!/usr/bin/env bash
# 一条命令启动手机 App（Expo Go 扫码）
#   bash start.sh               隧道模式（手机不用和电脑同 WiFi；需要 Expo 登录/token）
#   bash start.sh --lan         局域网模式（同一 WiFi 最快，最稳）
#
# 隧道模式先准备 token（只需一次，token 不要提交到 git）：
#   echo "你的 Expo access token" > ../.expo-token
#   # 或者临时：EXPO_TOKEN=xxxx bash start.sh
#
# 前提：后端 python3 app.py 已经在跑（默认 8000）
set -e
cd "$(dirname "$0")"

# 1) token：环境变量 > ../.expo-token 文件
if [ -z "$EXPO_TOKEN" ] && [ -f ../.expo-token ]; then
  EXPO_TOKEN="$(tr -d ' \r\n' < ../.expo-token)"
fi
if [ -n "$EXPO_TOKEN" ]; then
  export EXPO_TOKEN
  echo "✔ 已载入 EXPO_TOKEN（隧道模式可用）"
else
  echo "! 没有 EXPO_TOKEN，隧道模式会报 'not logged in'。"
  echo "  修法二选一："
  echo "    echo \"你的token\" > ../.expo-token     # 到 expo.dev → Account → Access tokens 生成"
  echo "    或者改用局域网：bash start.sh --lan"
fi

# 2) 首次创建工程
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

MODE="${1:---tunnel}"

echo ""
echo "=================================================================="
echo "  1) 手机装 Expo Go（App Store / Play 搜 Expo Go）"
echo "  2) 用 Expo Go 里的「Scan QR code」扫下面的二维码"
echo "  3) App 里填后端地址："
echo "     本机/同一 WiFi：http://<电脑局域网IP>:8000"
echo "     GitHub Codespaces：把 8000 端口设为 Public，"
echo "       填 https://<codespace名>-8000.app.github.dev"
echo "  模式：$MODE"
echo "=================================================================="
echo ""
npx expo start "$MODE"
