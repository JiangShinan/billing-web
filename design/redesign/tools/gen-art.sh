#!/usr/bin/env bash
# 只在 box 上运行。密钥从 ops/secrets/minimax.env 读成环境变量，不打印、不落盘到任何输出。
set -euo pipefail
set -a; . /workspace/jizhang/ops/secrets/minimax.env; set +a
OUT="$(cd "$(dirname "$0")/.." && pwd)/assets/raw"
BASE='traditional Chinese ink line drawing, sumi-e brush strokes, hand-drawn journal illustration, monochrome ink on warm off-white paper background, minimal composition, lots of negative space, flat, no text, no letters, no Chinese characters, no watermark, no seal, no stamp, no red color, no 3D, no photorealism'
gen() { # name aspect prompt n
  python3 - "$1" "$2" "$3" "$4" "$OUT" <<'PY'
import sys, os, json, base64, urllib.request
name, ar, subject, n, out = sys.argv[1:6]
body = {"model":"image-01","prompt":subject,"aspect_ratio":ar,"n":int(n),"response_format":"base64","prompt_optimizer":False,"aigc_watermark":False}
req = urllib.request.Request("https://api.minimax.cn/v1/image_generation", data=json.dumps(body).encode(),
  headers={"Authorization":"Bearer "+os.environ["MINIMAX_API_KEY"],"Content-Type":"application/json"})
try:
    r = json.load(urllib.request.urlopen(req, timeout=180))
except Exception as e:
    print(name, "HTTP/网络失败:", type(e).__name__); sys.exit(0)
st = r.get("base_resp",{})
imgs = (r.get("data") or {}).get("image_base64") or []
print(name, "status", st.get("status_code"), st.get("status_msg"), "images", len(imgs))
for i,b in enumerate(imgs):
    open(f"{out}/{name}-c{i+1}.jpg","wb").write(base64.b64decode(b))
PY
}
gen wash 16:9 "Subject: distant layered misty mountains in Chinese shan-shui ink wash style, soft pale grey ink gradients, drifting mist, a few tiny pine silhouettes, large empty sky, calm and quiet. $BASE" 2
gen ledger 1:1 "Subject: a traditional Chinese thread-bound blank notebook (xian zhuang shu) with stitched spine lying slightly open, blank pages, a calligraphy brush resting across it, a small ceramic brush rest beside it, fine thin ink lines. $BASE" 3
gen stats 1:1 "Subject: a Chinese inkstone with a rectangular ink stick and a single round drop of ink, a small sprig of bamboo leaves beside it, fine thin ink lines, quiet still life. $BASE" 3
gen budget 1:1 "Subject: a small drawstring cloth coin pouch tied with a cord and one ancient round copper coin with a square hole next to it, fine thin ink lines, quiet still life. $BASE" 3
