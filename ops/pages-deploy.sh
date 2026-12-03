#!/usr/bin/env bash
# 把 app/dist 部署到 Cloudflare Pages（https://<project>.pages.dev）。
# 凭据只从环境变量或 ops/secrets/cloudflare.env 读取，绝不打印 token。
# 用法：CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... PAGES_PROJECT=jizhang ./ops/pages-deploy.sh
# 生产项目是 jizhang（https://jizhang-a8a.pages.dev）。未设 PAGES_PROJECT 时默认 jizhang-trial（历史试用名）。
# /version.json 自检：间隔递增重试，合计约 2 分钟；CDN 仍未生效只打 WARN，部署 API 成功则零退出。
# 本地验证自检（不部署、不读 secrets）：PAGES_DEPLOY_VERSION_CHECK_ONLY=1 \
#   PAGES_DEPLOY_VERSION_CHECK_URL=http://127.0.0.1:<port>/version.json \
#   PAGES_DEPLOY_VERSION_CHECK_LOCAL=/path/to/version.json ./ops/pages-deploy.sh
# 测试可设 PAGES_DEPLOY_VERSION_CHECK_INTERVALS="1 1 1" 缩短间隔。
set -euo pipefail
# 禁止 xtrace，避免 token 进入日志
set +x
export WRANGLER_SEND_METRICS="${WRANGLER_SEND_METRICS:-false}"
# 本机根目录有不可写的 /node_modules，wrangler 会误选它作为缓存目录。
# 显式指定可写路径，避免 pages project create/deploy 在 API 已成功后因写缓存失败。
export WRANGLER_CACHE_DIR="${WRANGLER_CACHE_DIR:-${HOME}/.cache/wrangler}"
mkdir -p "${WRANGLER_CACHE_DIR}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# 固定工作目录，避免从 api/ 调用时 wrangler 误读 api/wrangler.toml（含 D1/R2 占位绑定）
cd "${ROOT}"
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

# 只跑 /version.json 自检时不读 secrets、不校验 token、不部署。
_VERSION_CHECK_ONLY=0
if [[ "${PAGES_DEPLOY_VERSION_CHECK_ONLY:-}" == "1" ]]; then
  _VERSION_CHECK_ONLY=1
fi

if [[ "${_VERSION_CHECK_ONLY}" -eq 0 ]]; then
  if [[ -z "${CLOUDFLARE_API_TOKEN:-}" || -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]]; then
    if [[ -f "${SECRETS_FILE}" ]]; then
      info "从 ops/secrets/cloudflare.env 读取缺失的环境变量（不打印内容）"
      eval "$(load_secrets_file "${SECRETS_FILE}")"
    fi
  fi

  [[ -n "${CLOUDFLARE_API_TOKEN:-}" ]] || die "未设置 CLOUDFLARE_API_TOKEN。请写入环境变量或 ${SECRETS_FILE}（权限 600）。见 docs/ops/pages-deploy.md"
  [[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ]] || die "未设置 CLOUDFLARE_ACCOUNT_ID。请写入环境变量或 ${SECRETS_FILE}。见 docs/ops/pages-deploy.md"

  # 生产项目是 jizhang（地址 https://jizhang-a8a.pages.dev）。默认仍为历史试用名，部署生产必须显式设置 PAGES_PROJECT=jizhang。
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
fi

# 从 index.html 读取构建期注入的 app-version。heredoc 放在函数体内，避免 macOS bash 3.2 解析 $() 内嵌 heredoc 失败。
read_app_version_meta() {
  python3 - "${1}" <<'PY'
import re, sys
html = open(sys.argv[1], encoding="utf-8", errors="replace").read()
m = re.search(r'<meta\s+name=["\']app-version["\']\s+content=["\']([^"\']+)["\']', html, re.I)
print(m.group(1).strip() if m else "")
PY
}

# 普通 pnpm build 不会写 version.json（试用包由 m3-pack.sh 写）。部署前补一份，供 /version.json 健康检查。
# 优先用 JIZHANG_VERSION，其次用 index.html 里的 meta，保证与构建注入的版本一致。
if [[ "${_VERSION_CHECK_ONLY}" -eq 0 ]]; then
APP_META_VERSION="$(read_app_version_meta "${DIST}/index.html")"
if [[ ! -f "${DIST}/version.json" ]]; then
  info "dist 没有 version.json，正在生成…"
  python3 - "${DIST}/version.json" "${ROOT}" "${APP_META_VERSION}" <<'PY'
import json, os, subprocess, sys
from datetime import datetime, timezone, timedelta
path, root, meta = sys.argv[1], sys.argv[2], sys.argv[3]
def git(*args):
    return subprocess.check_output(["git", "-C", root, *args], text=True).strip()
sha = git("rev-parse", "HEAD")
short = git("rev-parse", "--short=7", "HEAD")
dirty = bool(git("status", "--porcelain", "--untracked-files=no"))
tz = timezone(timedelta(hours=8))
now = datetime.now(tz)
env_ver = (os.environ.get("JIZHANG_VERSION") or "").strip()
if env_ver:
    ver = env_ver
elif meta:
    ver = meta
else:
    ver = now.strftime("%Y%m%d%H%M%S") + "-" + short
    if dirty:
        ver += "-dirty"
doc = {
    "version": ver,
    "git": sha,
    "dirty": dirty,
    "builtAt": now.strftime("%Y-%m-%d %H:%M:%S UTC+8"),
}
with open(path, "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
src = "JIZHANG_VERSION" if env_ver else ("index.html meta" if meta else "git HEAD")
print(f"已写入 {path} version={ver}（来源 {src}）")
PY
fi

if [[ -n "${APP_META_VERSION}" ]]; then
  python3 - "${DIST}/version.json" "${APP_META_VERSION}" <<'PY'
import json, sys
path, meta = sys.argv[1], sys.argv[2]
try:
    ver = (json.load(open(path, encoding="utf-8")).get("version") or "").strip()
except Exception:
    print(f"警告: 无法解析 {path}", file=sys.stderr)
    raise SystemExit(0)
if ver and ver != meta:
    print(
        f"警告: dist/version.json 的 version={ver} 与 index.html meta app-version={meta} 不一致。"
        "请用同一 JIZHANG_VERSION 重新构建后再部署。",
        file=sys.stderr,
    )
PY
fi

if [[ -x "${OPS_DIR}/node_modules/.bin/wrangler" ]]; then
  WRANGLER=("${OPS_DIR}/node_modules/.bin/wrangler")
  ver="$("${WRANGLER[@]}" --version 2>/dev/null || true)"
  case "${ver}" in
    *"${WRANGLER_VERSION}"*)
      info "使用本地 wrangler：${ver}"
      ;;
    *)
      warn "本地 wrangler 版本是 ${ver:-未知}，与钉死的 ${WRANGLER_VERSION} 不一致，改用 npx wrangler@${WRANGLER_VERSION}"
      WRANGLER=(npx --yes "wrangler@${WRANGLER_VERSION}")
      ;;
  esac
else
  WRANGLER=(npx --yes "wrangler@${WRANGLER_VERSION}")
  info "本地未缓存 wrangler，将使用 npx wrangler@${WRANGLER_VERSION}"
fi
fi

# 用 /user/tokens/verify 校验 User API Token（不需要 User Details / Memberships）。
# Account API Token 调该接口会 401 Invalid API Token，这不是失败：再查 Pages 项目列表，
# 能列出即可继续。不默认跑 wrangler whoami（缺 User 读权限时信息不完整）。
cf_api() {
  # usage: cf_api METHOD PATH out_file  → 打印 HTTP 状态码
  local method="$1" path="$2" out="$3"
  curl -sS --max-time 30 -o "${out}" -w "%{http_code}" \
    -X "${method}" \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    -H "Content-Type: application/json" \
    "${API}${path}" || true
}

verify_user_token() {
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
    sys.exit(2)
if data.get("success") and (data.get("result") or {}).get("status") == "active":
    print("token 校验通过（GET /user/tokens/verify status=active）")
    sys.exit(0)
sys.exit(2)
PY
}

verify_pages_access() {
  local tmp http
  tmp="$(mktemp)"
  http="$(cf_api GET "/accounts/${CLOUDFLARE_ACCOUNT_ID}/pages/projects" "${tmp}")"
  python3 - "${tmp}" "${http}" <<'PY'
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
    print(f"错误: 查询 Pages 项目列表失败，无法解析 API 响应（HTTP {code}）", file=sys.stderr)
    sys.exit(1)
if str(code) == "200" and data.get("success"):
    print("token 可通过 Pages API 校验（GET /accounts/.../pages/projects HTTP 200；User Token 校验已跳过）")
    sys.exit(0)
msgs = []
for e in data.get("errors") or []:
    msg = str(e.get("message") or e.get("code") or "error")
    if token:
        msg = msg.replace(token, "[REDACTED]")
    msgs.append(msg)
detail = (": " + "; ".join(msgs)) if msgs else ""
print(f"错误: 查询 Pages 项目列表失败（HTTP {code}）{detail}", file=sys.stderr)
sys.exit(1)
PY
}

if [[ "${_VERSION_CHECK_ONLY}" -eq 0 ]]; then
info "正在校验 token…"
if ! verify_user_token; then
  info "GET /user/tokens/verify 未通过（常见于 Account API Token），改为校验 Pages 权限…"
  verify_pages_access
fi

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

# 项目名被占用时，Cloudflare 会分配带后缀的子域（如 jizhang-a8a.pages.dev），
# 不能假定一定是 https://<project>.pages.dev。
read_pages_base() {
  python3 - "${1}" "${2}" "${PAGES_PROJECT}" <<'PY'
import json, os, sys
path, code, project = sys.argv[1], sys.argv[2], sys.argv[3]
token = os.environ.get("CLOUDFLARE_API_TOKEN") or ""
raw = open(path, encoding="utf-8", errors="replace").read()
if token and token in raw:
    raw = raw.replace(token, "[REDACTED]")
os.remove(path)
fallback = f"https://{project}.pages.dev"
if str(code) != "200":
    print(f"警告: 查询 Pages 项目子域失败（HTTP {code}），回退 {fallback}", file=sys.stderr)
    print(fallback)
    raise SystemExit(0)
try:
    data = json.loads(raw)
except Exception:
    print(f"警告: 无法解析 Pages 项目响应，回退 {fallback}", file=sys.stderr)
    print(fallback)
    raise SystemExit(0)
sub = ((data.get("result") or {}).get("subdomain") or "").strip()
if sub and "/" not in sub and " " not in sub:
    print(f"https://{sub}")
else:
    print(f"警告: 项目响应里没有可用 subdomain，回退 {fallback}", file=sys.stderr)
    print(fallback)
PY
}

proj_info="$(mktemp)"
http="$(cf_api GET "/accounts/${CLOUDFLARE_ACCOUNT_ID}/pages/projects/${PAGES_PROJECT}" "${proj_info}")"
BASE="$(read_pages_base "${proj_info}" "${http}")"
info "生产地址：${BASE}"
MANIFEST_PATH="$(read_manifest_path "${DIST}/index.html")"
case "${MANIFEST_PATH}" in
  http*) die "index.html 里的 manifest 不是站内路径，已中止校验" ;;
  /*) ;;
  *) MANIFEST_PATH="/${MANIFEST_PATH}" ;;
esac
fi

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

# 校验公网 /version.json：必须 200、可解析为 JSON，且 version/git 与本地 dist 一致。
# heredoc 放在函数体内，兼容 macOS bash 3.2。
check_version_json() {
  local url="$1" local_path="$2"
  local hdr body code
  hdr="$(mktemp)"; body="$(mktemp)"
  code="$(curl -sS --max-time 30 -o "${body}" -D "${hdr}" -w "%{http_code}" "${url}" || true)"
  python3 - "${url}" "${code}" "${hdr}" "${body}" "${local_path}" <<'PY'
import json, os, sys
url, code, hdr_path, body_path, local_path = sys.argv[1:6]
ctype = ""
for line in open(hdr_path, encoding="utf-8", errors="replace"):
    if line.lower().startswith("content-type:"):
        ctype = line.split(":", 1)[1].strip()
raw = open(body_path, encoding="utf-8", errors="replace").read()
os.remove(hdr_path)
os.remove(body_path)

def fail(msg):
    print(msg)
    raise SystemExit(1)

if code != "200":
    fail(f"FAIL {url} → HTTP {code} content-type={ctype or '?'}")
try:
    remote = json.loads(raw)
except Exception:
    fail(f"FAIL {url} → HTTP {code} 但正文不是合法 JSON，无法与本地 version.json 核对")
try:
    local = json.load(open(local_path, encoding="utf-8"))
except Exception:
    fail(f"FAIL 无法读取本地 {local_path}，无法核对版本")
rv = str(remote.get("version") or "").strip()
lv = str(local.get("version") or "").strip()
rg = str(remote.get("git") or "").strip()
lg = str(local.get("git") or "").strip()
if not lv:
    fail(f"FAIL 本地 {local_path} 缺少 version 字段")
if rv != lv or (lg and rg != lg):
    fail(
        f"FAIL {url} 与本地构建不一致：远端 version={rv or '?'} git={rg or '?'}；"
        f"本地 version={lv} git={lg or '?'}"
    )
suffix = f" content-type={ctype or '?'}"
if ctype and "json" not in ctype.lower():
    print(f"WARN {url} → HTTP {code} version={rv} 与本地一致{suffix}（期望包含 json）")
    raise SystemExit(2)
print(f"OK   {url} → HTTP {code} version={rv} 与本地一致{suffix}")
raise SystemExit(0)
PY
}

# 给 URL 加 cache-bust 查询参数（已有 query 则用 &）。
append_cache_bust() {
  python3 - "${1}" <<'PY'
import sys, time
url = sys.argv[1]
bust = str(int(time.time() * 1000))
sep = "&" if "?" in url else "?"
print(url + sep + "t=" + bust)
PY
}

# 间隔递增重试公网 /version.json，默认合计约 2 分钟。
# 本地文件问题仍返回 1；远端未与本地一致（CDN 未生效等）耗尽重试后打 WARN 并返回 2，
# 不把部署 API 已成功的发布判失败。
check_version_json_retry() {
  local url="$1" local_path="$2"
  local i=0 out rc bust_url total=0 s n
  local -a intervals
  if [[ -n "${PAGES_DEPLOY_VERSION_CHECK_INTERVALS:-}" ]]; then
    IFS=' ' read -r -a intervals <<< "${PAGES_DEPLOY_VERSION_CHECK_INTERVALS}"
  else
    intervals=(3 5 8 12 18 24 30 20)
  fi
  n=${#intervals[@]}
  for s in "${intervals[@]}"; do
    total=$((total + s))
  done
  while true; do
    bust_url="$(append_cache_bust "${url}")"
    set +e
    out="$(check_version_json "${bust_url}" "${local_path}")"
    rc=$?
    set -e
    if [[ ${rc} -eq 0 || ${rc} -eq 2 ]]; then
      echo "${out}"
      return "${rc}"
    fi
    # 本地文件读失败 / 缺字段：不是 CDN 延迟，立刻失败
    case "${out}" in
      *"无法读取本地"*|*"缺少 version 字段"*)
        echo "${out}"
        return 1
        ;;
    esac
    if [[ ${i} -ge ${n} ]]; then
      echo "${out}" | python3 -c 'import sys; sys.stdout.write(sys.stdin.read().replace("FAIL ", "WARN ", 1))'
      warn "公网 /version.json 在约 ${total} 秒内仍未与本地一致（CDN 可能尚未生效）。部署 API 已成功，本次自检记为告警，不视为部署失败。"
      return 2
    fi
    echo "第 $((i + 1)) 次：/version.json 尚未与本地一致，${intervals[i]}s 后重试…"
    echo "${out}"
    sleep "${intervals[i]}"
    i=$((i + 1))
  done
}

# 本地假服务验证自检逻辑：不读 secrets、不部署，只对给定 URL 做 /version.json 重试核对。
if [[ "${_VERSION_CHECK_ONLY}" -eq 1 ]]; then
  [[ -n "${PAGES_DEPLOY_VERSION_CHECK_URL:-}" ]] || die "PAGES_DEPLOY_VERSION_CHECK_ONLY=1 时需要 PAGES_DEPLOY_VERSION_CHECK_URL"
  [[ -n "${PAGES_DEPLOY_VERSION_CHECK_LOCAL:-}" ]] || die "PAGES_DEPLOY_VERSION_CHECK_ONLY=1 时需要 PAGES_DEPLOY_VERSION_CHECK_LOCAL"
  set +e
  out="$(check_version_json_retry "${PAGES_DEPLOY_VERSION_CHECK_URL}" "${PAGES_DEPLOY_VERSION_CHECK_LOCAL}")"
  rc=$?
  set -e
  echo "${out}"
  if [[ ${rc} -eq 1 ]]; then
    die "version.json 自检失败（本地文件不可用或未通过核对）"
  fi
  if [[ ${rc} -eq 2 ]]; then
    warn "version.json 自检记为告警（见上）。"
  fi
  exit 0
fi

info "部署命令已结束，开始对 ${BASE} 做 HTTP 自检（含短暂重试；/version.json 间隔递增，约 2 分钟）…"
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

set +e
out="$(check_version_json_retry "${BASE}/version.json" "${DIST}/version.json")"
rc=$?
set -e
echo "${out}"
# rc=1 仅本地文件问题；远端 CDN 未生效时 retry 已转为 2（WARN），不把部署判失败。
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
