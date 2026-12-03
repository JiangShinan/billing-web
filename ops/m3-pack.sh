#!/usr/bin/env bash
# 在仓库里打出 Mac 局域网试用包：构建 app → 写入版本号 → 产出带版本号的 tar.gz 与 sha256。
# 只在本地工作，不访问 Cloudflare / GitHub，不读 Token。
# 默认把 Vite 产物写到临时目录，绝不覆盖正在 4321 上提供服务的 app/dist。
# 用法：
#   ./ops/m3-pack.sh [--allow-dirty] [--out-dir ops/mac-trial/out]
#   ./ops/m3-pack.sh --skip-build --dist /path/to/dist --allow-dirty   # 仅装配（测试用）
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "${HERE}/.." && pwd)
OUT_DIR="${REPO}/ops/mac-trial/out"
ALLOW_DIRTY=0
SKIP_BUILD=0
DIST_IN=""

usage() {
  cat <<'USAGE'
用法: ops/m3-pack.sh [选项]

  --out-dir DIR     输出目录（默认 ops/mac-trial/out，已 gitignore）
  --allow-dirty     允许脏工作区，版本号加 -dirty。交给 Jason 的包不要用这个选项
  --skip-build      不构建，改用 --dist 指向的已有产物（会先复制，不改原目录）
  --dist DIR        与 --skip-build 一起用

版本号格式：YYYYMMDDHHMMSS-<git短哈希>，时区 Asia/Shanghai。
脏工作区默认拒绝打包，以免把别人未提交的改动打进试用包。
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out-dir)
      OUT_DIR=$2
      shift 2
      ;;
    --allow-dirty)
      ALLOW_DIRTY=1
      shift
      ;;
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    --dist)
      DIST_IN=$2
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      usage
      exit 2
      ;;
  esac
done

die() { echo "错误: $*" >&2; exit 1; }
info() { echo "$*"; }

cd "${REPO}"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "当前不在 git 仓库内，无法生成可追溯版本号"

DIRTY=0
if ! git diff --quiet || ! git diff --cached --quiet || [[ -n "$(git ls-files --others --exclude-standard)" ]]; then
  DIRTY=1
fi

if [[ "${DIRTY}" -eq 1 && "${ALLOW_DIRTY}" -eq 0 ]]; then
  echo "错误: 工作区不干净，已拒绝打包（避免把未提交改动打进试用包）。" >&2
  git status --short >&2
  echo "若确要打调试包，请加 --allow-dirty（版本号会带 -dirty，不得交给 Jason）。" >&2
  exit 1
fi

SHA=$(git rev-parse HEAD)
SHORT=$(git rev-parse --short=7 HEAD)
# 版本号时间用 Asia/Shanghai。box 时钟已是该时区；若 TZ 被改过，这里显式指定。
STAMP=$(TZ=Asia/Shanghai date '+%Y%m%d%H%M%S')
VER="${STAMP}-${SHORT}"
if [[ "${DIRTY}" -eq 1 ]]; then
  VER="${VER}-dirty"
fi
[[ "${VER}" =~ ^[0-9]{14}-[0-9a-f]{7,12}(-dirty)?$ ]] || die "生成的版本号不合法: ${VER}"

BUILT_AT=$(TZ=Asia/Shanghai date '+%Y-%m-%d %H:%M:%S UTC+8')
info "版本: ${VER}"
info "提交: ${SHA}"
info "构建时间: ${BUILT_AT}"

WORKDIR=$(mktemp -d "${TMPDIR:-/tmp}/m3-pack.XXXXXX")
cleanup() { rm -rf "${WORKDIR}"; }
trap 'cleanup' EXIT

BUILD_DIST="${WORKDIR}/dist"
if [[ "${SKIP_BUILD}" -eq 1 ]]; then
  [[ -n "${DIST_IN}" && -d "${DIST_IN}" ]] || die "--skip-build 需要有效的 --dist 目录"
  [[ -f "${DIST_IN}/index.html" ]] || die "--dist 里没有 index.html: ${DIST_IN}"
  info "跳过构建，复制已有产物: ${DIST_IN}"
  mkdir -p "${BUILD_DIST}"
  cp -a "${DIST_IN}"/. "${BUILD_DIST}"/
else
  command -v pnpm >/dev/null 2>&1 || die "需要 pnpm（在 app/ 里构建）"
  [[ -d "${REPO}/app/node_modules" ]] || die "app/node_modules 不存在，请先在 app/ 执行 pnpm install"
  info "在临时目录构建（不会覆盖 app/dist）..."
  (
    cd "${REPO}/app"
    pnpm typecheck
    JIZHANG_VERSION="${VER}" pnpm exec vite build --outDir "${BUILD_DIST}"
  )
fi

# 写入 version.json（包根和 dist 各一份，健康检查读 /version.json）
python3 - "${BUILD_DIST}/version.json" "${VER}" "${SHA}" "${DIRTY}" "${BUILT_AT}" <<'PY'
import json, sys
path, ver, sha, dirty, built = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4] == "1", sys.argv[5]
doc = {"version": ver, "git": sha, "dirty": dirty, "builtAt": built}
with open(path, "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
PY

# 若构建期已注入 meta 则替换为本次版本；否则（--skip-build 或旧 vite 配置）在副本上补写，不改源目录。
python3 - "${BUILD_DIST}/index.html" "${VER}" <<'PY'
import pathlib, re, sys
html_path = pathlib.Path(sys.argv[1])
ver = sys.argv[2]
html = html_path.read_text(encoding="utf-8")
pat = re.compile(
    r'(<meta\s+name=["\']app-version["\']\s+content=["\'])[^"\']*(["\']\s*/?>)',
    re.I,
)
html2, n = pat.subn(lambda m: m.group(1) + ver + m.group(2), html, count=1)
if n == 0:
    if "</head>" not in html:
        raise SystemExit("index.html 没有 </head>，无法写入版本 meta")
    html2 = html.replace("</head>", f'    <meta name="app-version" content="{ver}" />\n  </head>', 1)
html_path.write_text(html2, encoding="utf-8")
PY

grep -q "app-version" "${BUILD_DIST}/index.html" || die "index.html 未写入 app-version meta"
grep -q "${VER}" "${BUILD_DIST}/index.html" || die "index.html 未包含本次版本号 ${VER}"
[[ -f "${BUILD_DIST}/version.json" ]] || die "未写出 dist/version.json"

# 装配包
PKGNAME="jizhang-mac-trial-${VER}"
STAGING="${WORKDIR}/${PKGNAME}"
mkdir -p "${STAGING}/dist"
cp -a "${BUILD_DIST}"/. "${STAGING}/dist/"
cp "${STAGING}/dist/version.json" "${STAGING}/version.json"
cp "${REPO}/app/scripts/serve.mjs" "${STAGING}/serve.mjs"
for s in m3-update.sh m3-rollback.sh m3-up-mac.sh lib.sh; do
  [[ -f "${REPO}/ops/mac-trial/${s}" ]] || die "缺少脚本 ops/mac-trial/${s}"
  cp "${REPO}/ops/mac-trial/${s}" "${STAGING}/${s}"
  chmod +x "${STAGING}/${s}"
done

mkdir -p "${OUT_DIR}"
OUT_DIR=$(cd "${OUT_DIR}" && pwd)
TAR="${OUT_DIR}/${PKGNAME}.tar.gz"
SUM="${OUT_DIR}/${PKGNAME}.tar.gz.sha256"
rm -f "${TAR}" "${SUM}"

# 在 Linux 上打包；不带属主信息，方便对端校验。
tar -C "${WORKDIR}" --owner=0 --group=0 --numeric-owner -czf "${TAR}" "${PKGNAME}"

(
  cd "${OUT_DIR}"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$(basename "${TAR}")" > "$(basename "${SUM}")"
  else
    shasum -a 256 "$(basename "${TAR}")" > "$(basename "${SUM}")"
  fi
)

# 顺手在输出目录放一份更新/回滚脚本，避免「先解压才能校验」的鸡生蛋问题。
cp "${REPO}/ops/mac-trial/m3-update.sh" "${REPO}/ops/mac-trial/m3-rollback.sh" "${REPO}/ops/mac-trial/lib.sh" "${OUT_DIR}/"
chmod +x "${OUT_DIR}/m3-update.sh" "${OUT_DIR}/m3-rollback.sh"

info
info "打包完成（这不是最终交付包，除非 PM 明确要求发出）："
info "  ${TAR}"
info "  ${SUM}"
info "  版本 ${VER}"
info "安装示例："
info "  ./m3-update.sh --root ~/jizhang-trial ${TAR}"
