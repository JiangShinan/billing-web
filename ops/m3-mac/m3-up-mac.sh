#!/usr/bin/env bash
# 在 Mac 上跑 M3 试用版：本地静态服务 + cloudflared quick tunnel（免账号、免费）
# 前置：已装 Node（≥18）和 cloudflared（brew install cloudflared）
set -euo pipefail
cd "$(dirname "$0")"
pkill -f "node serve.mjs 4321" || true
pkill -f "cloudflared tunnel --no-autoupdate --url http://127.0.0.1:4321" || true
nohup node serve.mjs 4321 > serve.log 2>&1 &
nohup cloudflared tunnel --no-autoupdate --url http://127.0.0.1:4321 > tunnel.log 2>&1 &
for i in $(seq 1 30); do
  url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' tunnel.log | head -1 || true)
  [ -n "${url}" ] && break; sleep 1
done
echo "试用链接：${url:-没拿到，看 tunnel.log}"
echo "Mac 合盖/睡眠会断开；可用 caffeinate -dims 保持唤醒。"
