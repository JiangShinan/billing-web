#!/usr/bin/env bash
# 把 app/dist 部署到 Cloudflare Pages（https://<project>.pages.dev）。
# 凭据只从环境变量或 ops/secrets/cloudflare.env 读取，绝不打印 token。
# 用法：CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... [PAGES_PROJECT=jizhang-trial] ./ops/pages-deploy.sh
set -euo pipefail
# 禁止 xtrace，避免 token 进入日志
set +x
export WRANGLER_SEND_METRICS="${WRANGLER_SEND_METRICS:-false}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OPS_DIR="${ROOT}/ops"
DIST="${ROOT}/app/dist"
SECRETS_FILE="${OPS_DIR}/secrets/cloudflare.env"
WRANGLER_VERSION="4.169.1"
API="https://api.cloudflare.com/client/v4"

die() { echo "错误: $*" >&2; exit 1; }
warn() { echo "警告: $*" >&2; }
info() { echo "$*"; }

# 从管道里抠掉 token 再打印（token 含特殊字符也安全）
redact() {
  python3 -c '
import os, sys
token = os.environ.get("CLOUDFLARE_API_TOKEN") or ""
data = sys.stdin.read()
if token:
    data = data.replace(token, "[REDACTED]")
sys.stdout.write(data)
'
}

# 只导入白名单变量，不 source，避免文件里的命令被执行
load_secrets_file() {
  python3 - "$1" <<'PY'
import os, sys, shlex
path = sys.argv[1]
allowed = {"CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "PAGES_PROJECT"}
for raw in open(path, encoding="utf-8"):
    line = raw.strip()
    if not line or line.startswith("#"):
        continue
    if line.startswith("export "):
        line = line[len("export "):].strip()
    if "=" not in line:
        print("警告: 忽略 secrets 文件中的未知行（内容不打印）", file=sys.stderr)
        continue
    key, _, val = line.partition("=")
    key = key.strip()
    if key not in allowed:
        print("警告: 忽略 secrets 文件中的未知键（内容不打印）", file=sys.stderr)
        continue
    val = val.strip()
    if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
        val = val[1:-1]
    if key not in os.environ or not os.environ.get(key):
        print(f"export {key}={shlex.quote(val)}")
PY
}

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" || -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]]; then
  if [[ -f "${SECRETS_FILE}" ]]; then
    info "从 ops/secrets/cloudflare.env 读取缺失的环境变量（不打印内容）"
    eval "$(load_secrets_file "${SECRETS_FILE}")"
  fi
fi

[[ -n "${CLOUDFLARE_API_TOKEN:-}" ]] || die "未设置 CLOUDFLARE_API_TOKEN。请写入环境变量或 ${SECRETS_FILE}（权限 600）。见 docs/ops/pages-deploy.md"
[[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ]] || die "未设置 CLOUDFLARE_ACCOUNT_ID。请写入环境变量或 ${SECRETS_FILE}。见 docs/ops/pages-deploy.md"

PAGES_PROJECT="${PAGES_PROJECT:-jizhang-trial}"
if [[ ! "${PAGES_PROJECT}" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]]; then
  die "PAGES_PROJECT 非法（只允许小写字母、数字、中间连字符）：已拒绝（不打印原值）"
fi
if [[ ! "${CLOUDFLARE_ACCOUNT_ID}" =~ ^[a-fA-F0-9]{32}$ ]]; then
  die "CLOUDFLARE_ACCOUNT_ID 格式不像 Cloudflare Account ID（32 位十六进制）。已拒绝（不打印原值）"
fi

export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID

if [[ ! -d "${DIST}" || ! -f "${DIST}/index.html" ]]; then
  die "找不到 ${DIST}/index.html，请先在 app/ 构建试用版"
fi

if [[ ! -f "${DIST}/_headers" ]]; then
  warn "${DIST}/_headers 不存在。前端请按 docs/ops/pages-deploy.md 把文件放入 app/public/ 后重新构建（在 app/ 执行 pnpm build）。本次仍继续部署。"
fi
if [[ ! -f "${DIST}/_redirects" ]]; then
  warn "${DIST}/_redirects 不存在。前端请按 docs/ops/pages-deploy.md 把文件放入 app/public/ 后重新构建。本次仍继续部署。"
fi

if [[ -x "${OPS_DIR}/node_modules/.bin/wrangler" ]]; then
  WRANGLER=("${OPS_DIR}/node_modules/.bin/wrangler")
  ver="$("${WRANGLER[@]}" --version 2>/dev/null || true)"
  info "使用本地 wrangler：${ver:-wrangler@${WRANGLER_VERSION}}"
else
  WRANGLER=(npx --yes "wrangler@${WRANGLER_VERSION}")
  info "本地未缓存 wrangler，将使用 npx wrangler@${WRANGLER_VERSION}"
fi

# 用 /user/tokens/verify 校验：任意有效 User API Token 均可，不需要 User Details / Memberships。
# 不默认跑 wrangler whoami（缺上述权限时信息不完整，且可能把次要失败放大）。
verify_token() {
  local tmp code
  tmp="$(mktemp)"
  code="$(curl -sS --max-time 30 -o "${tmp}" -w "%{http_code}" \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    -H "Content-Type: application/json" \
    "${API}/user/tokens/verify" || true)"
  python3 - "${tmp}" "${code}" <<'PY'
import json, os, sys
path, code = sys.argv[1], sys.argv[2]
token = os.environ.get("CLOUDFLARE_API_TOKEN") or ""
raw = open(path, encoding="utf-8", errors="replace").read()
if token and token in raw:
    raw = raw.replace(token, "[REDACTED]")
os.remove(path)
try:
    data = json.loads(raw)
except Exception:
    print(f"错误: token 校验失败，无法解析 API 响应（HTTP {code}）", file=sys.stderr)
    sys.exit(1)
if data.get("success") and (data.get("result") or {}).get("status") == "active":
    print("token 校验通过（GET /user/tokens/verify status=active）")
    sys.exit(0)
msgs = []
for e in data.get("errors") or []:
    msg = str(e.get("message") or e.get("code") or "error")
    if token:
        msg = msg.replace(token, "[REDACTED]")
    msgs.append(msg)
detail = (": " + "; ".join(msgs)) if msgs else ""
print(f"错误: token 校验失败（HTTP {code}）{detail}", file=sys.stderr)
sys.exit(1)
PY
}

cf_api() {
  # usage: cf_api METHOD PATH out_file  → 打印 HTTP 状态码
  local method="$1" path="$2" out="$3"
  curl -sS --max-time 30 -o "${out}" -w "%{http_code}" \
    -X "${method}" \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    -H "Content-Type: application/json" \
    "${API}${path}" || true
}

info "正在校验 token…"
verify_token

proj_json="$(mktemp)"
cleanup() { rm -f "${proj_json}"; }
trap cleanup EXIT

http="$(cf_api GET "/accounts/${CLOUDFLARE_ACCOUNT_ID}/pages/projects/${PAGES_PROJECT}" "${proj_json}")"
case "${http}" in
  200)
    info "Pages 项目已存在，跳过 create：${PAGES_PROJECT}"
    ;;
  404)
    info "Pages 项目不存在，正在创建：${PAGES_PROJECT}（production-branch=main）"
    if ! "${WRANGLER[@]}" pages project create "${PAGES_PROJECT}" --production-branch main 2>&1 | redact; then
      die "wrangler pages project create 失败（输出已脱敏）"
    fi
    ;;
  403)
    die "查询 Pages 项目被拒绝（HTTP 403）。请确认 token 具有 Account 级 Cloudflare Pages:Edit，且 Account Resources 包含该账号。"
    ;;
  *)
    die "查询 Pages 项目失败（HTTP ${http}）。请确认 Account ID 与 token 权限。"
    ;;
esac

info "正在部署 ${DIST} → 项目 ${PAGES_PROJECT} …"
if ! "${WRANGLER[@]}" pages deploy "${DIST}" \
    --project-name="${PAGES_PROJECT}" \
    --branch=main \
    --commit-dirty=true 2>&1 | redact; then
  die "wrangler pages deploy 失败（输出已脱敏）"
fi

# 从 index.html 解析 manifest href。heredoc 必须放在函数体内：
# macOS bash 3.2 无法解析 $() 命令替换里嵌套的 heredoc（bash -n 报 unexpected EOF）。
read_manifest_path() {
  python3 - "${1}" <<'PY'
import re, sys
html = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'rel=["\']manifest["\'][^>]*href=["\']([^"\']+)["\']', html, re.I)
if not m:
    m = re.search(r'href=["\']([^"\']*manifest[^"\']*)["\']', html, re.I)
print(m.group(1) if m else "/manifest.webmanifest")
PY
}

BASE="https://${PAGES_PROJECT}.pages.dev"
MANIFEST_PATH="$(read_manifest_path "${DIST}/index.html")"
case "${MANIFEST_PATH}" in
  http*) die "index.html 里的 manifest 不是站内路径，已中止校验" ;;
  /*) ;;
  *) MANIFEST_PATH="/${MANIFEST_PATH}" ;;
esac

# 从 curl -D 头文件读取 Content-Type。同样避免 $() 内嵌 heredoc。
read_content_type() {
  python3 - "${1}" <<'PY'
import sys
ctype = ""
for line in open(sys.argv[1], encoding="utf-8", errors="replace"):
    if line.lower().startswith("content-type:"):
        ctype = line.split(":", 1)[1].strip()
print(ctype)
PY
}

check_url() {
  local url="$1" expect_ctype="${2:-}"
  local hdr body code ctype
  hdr="$(mktemp)"; body="$(mktemp)"
  code="$(curl -sS --max-time 30 -o "${body}" -D "${hdr}" -w "%{http_code}" "${url}" || true)"
  ctype="$(read_content_type "${hdr}")"
  rm -f "${hdr}" "${body}"
  if [[ "${code}" != "200" ]]; then
    echo "FAIL ${url} → HTTP ${code} content-type=${ctype:-?}"
    return 1
  fi
  if [[ -n "${expect_ctype}" && "${ctype}" != *"${expect_ctype}"* ]]; then
    echo "WARN ${url} → HTTP ${code} content-type=${ctype:-?}（期望包含 ${expect_ctype}）"
    return 2
  fi
  echo "OK   ${url} → HTTP ${code} content-type=${ctype:-?}"
  return 0
}

info "部署命令已结束，开始对 ${BASE} 做 HTTP 自检（含短暂重试）…"
ok=0
warns=0
fails=0
for i in $(seq 1 12); do
  set +e
  out="$(check_url "${BASE}/" "text/html")"
  rc=$?
  set -e
  if [[ ${rc} -eq 0 || ${rc} -eq 2 ]]; then
    echo "${out}"
    ok=1
    if [[ ${rc} -eq 2 ]]; then warns=1; fi
    break
  fi
  echo "第 ${i} 次：首页尚未 200，2s 后重试…"
  sleep 2
done
if [[ "${ok}" -ne 1 ]]; then
  die "公网首页未在约 24s 内返回 200：${BASE}/"
fi

set +e
out="$(check_url "${BASE}${MANIFEST_PATH}" "application/manifest+json")"
rc=$?
set -e
echo "${out}"
if [[ ${rc} -eq 1 ]]; then fails=1; elif [[ ${rc} -eq 2 ]]; then warns=1; fi

set +e
out="$(check_url "${BASE}/sw.js" "javascript")"
rc=$?
set -e
echo "${out}"
if [[ ${rc} -eq 1 ]]; then fails=1; elif [[ ${rc} -eq 2 ]]; then warns=1; fi

if [[ "${fails}" -ne 0 ]]; then
  die "自检未通过。链接（若 DNS 已生效）：${BASE}"
fi

info ""
info "部署成功：${BASE}"
if [[ "${warns}" -ne 0 ]]; then
  warn "存在 content-type 告警。请确认 app/dist 已包含 docs/ops/pages-deploy.md 中的 _headers。"
fi
info "回滚：Cloudflare Dashboard → Workers & Pages → 该项目 → Deployments → 目标版本菜单 → Rollback to this deployment"
