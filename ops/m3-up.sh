#!/usr/bin/env bash
# M3 试用：启动静态服务 + cloudflared quick tunnel（免账号）。重复运行会先停掉旧进程。
# ⚠️ 2026-11-30 实测：box 出网只放行 HTTP(S) 代理，cloudflared 需要的 7844 端口（QUIC/HTTP2）被拦，quick tunnel 在 box 上建不起来。
# 在 Mac 上用 ops/m3-mac/m3-up-mac.sh，或改走 Cloudflare Pages（见 docs/05-m3-trial-guide.md）。
# 注意：每次重启 quick tunnel，链接都会变；手机上的数据按域名隔离，换链接前先在“我的”里导出 JSON。
set -euo pipefail
cd /workspace/jizhang
pkill -f "node scripts/serve.mjs 4321" || true
pkill -f "cloudflared tunnel" || true
sleep 1
(cd app && setsid nohup node scripts/serve.mjs 4321 > ../ops/logs/serve.log 2>&1 < /dev/null &)
setsid nohup ops/bin/cloudflared tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:4321 > ops/logs/tunnel.log 2>&1 < /dev/null &
for i in $(seq 1 30); do
  url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' ops/logs/tunnel.log | head -1 || true)
  [ -n "${url}" ] && break; sleep 1
done
echo "${url:-未拿到链接，查看 ops/logs/tunnel.log}" | tee ops/logs/url.txt
