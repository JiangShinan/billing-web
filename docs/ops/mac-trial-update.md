# Mac 局域网试用版：一键更新与回滚

> 日期：2026-11-30（Asia/Shanghai，UTC+8）  
> 给 PM / Jason 看的短操作说明。设计决策见 [ADR-0017](../adr/0017-mac试用版一键更新与回滚.md)。

## 顶尖 SRE 对照（摘要）

产物可追溯（版本号=日期时间+git 短哈希，脏工作区默认拒绝）→ 先 sha256 再解压 → `releases/` + `current` 软链原子切换 → 健康检查失败自动回滚 → 只用 pidfile，不 `pkill`，不碰 4321 → 构建不覆盖正在服务的 `app/dist` → 脚本兼容 macOS bash 3.2、无需 root。完整 10 条见 ADR-0017。

## 1. Jason：第一次安装

前置：本机已装 Node.js ≥18 和 curl。不需要 root，不需要连公司内网。

1. PM 传来一个目录，里面有 `jizhang-mac-trial-<版本>.tar.gz`、同名的 `.sha256`，以及 `m3-update.sh` / `lib.sh`。
2. 在 Mac 上执行：

```bash
chmod +x m3-update.sh
./m3-update.sh --root ~/jizhang-trial --port 4321 ./jizhang-mac-trial-<版本>.tar.gz
```

3. 打开 <http://127.0.0.1:4321/> 。在 App「我的」页应能看到同一版本号。
4. 若还要用 quick tunnel 给手机访问：`~/jizhang-trial/m3-up-mac.sh --tunnel`（需 `brew install cloudflared`）。重启隧道后域名会变，换链接前先在「我的」里导出 JSON。可用 `caffeinate -dims` 防止合盖断开。
5. Mac 重启后，在试用根目录执行 `./m3-up-mac.sh` 即可重新拉起本地服务。

不要再把包解压进旧的扁平 `m3-mac/` 目录里覆盖；新旧两套不要抢同一个 4321 端口。

## 2. Jason：更新到新版本

把新的 `tar.gz` 和 `.sha256` 放到同一目录，执行：

```bash
~/jizhang-trial/m3-update.sh --root ~/jizhang-trial ./jizhang-mac-trial-<新版本>.tar.gz
```

脚本会：校验 sha256 → 解压到 `releases/<版本>` → 切换 `current` → 重启本地服务 → 请求 `/version.json` 核对版本。若新版本起不来或版本号不对，会**自动回到上一成功版本**并提示失败。

默认保留最近 3 个成功版本。

## 3. Jason：手动回滚到上一版

```bash
~/jizhang-trial/m3-rollback.sh --root ~/jizhang-trial
```

会切到再上一成功版本，重启服务，并核对版本号。

## 4. 运维：打包（给 PM，不要先发给 Jason）

在仓库根目录：

```bash
cd /workspace/jizhang
./ops/m3-pack.sh
# 产出：ops/mac-trial/out/jizhang-mac-trial-<版本>.tar.gz
#        ops/mac-trial/out/jizhang-mac-trial-<版本>.tar.gz.sha256
#        以及同目录下的 m3-update.sh / m3-rollback.sh / lib.sh
```

约束：

- 工作区必须干净。调试才用 `./ops/m3-pack.sh --allow-dirty`（版本号带 `-dirty`，不得交给 Jason）。
- 构建写到临时目录，**不会覆盖** `app/dist`，因此不会打乱 box 上 4321 的试用静态服务。
- **不要运行** `ops/m3-up.sh`（它会杀掉 4321）。
- 本脚本不读 Token、不访问 Cloudflare。
- 最终交付包等 PM 通知再打，不要自行把 `ops/m3-mac.tar.gz` 当成新交付物覆盖发出。

本地演练（临时目录 + 仅 127.0.0.1:4500）：

```bash
./ops/mac-trial/drill.sh
```

## 5. 出了问题可以看哪里

- 试用根目录 `logs/update.log`、`logs/serve.log`
- 本机健康检查：`curl -sS http://127.0.0.1:4321/version.json`
- 版本约定与目录布局：[ADR-0017](../adr/0017-mac试用版一键更新与回滚.md)

## 6. box 演练记录（2026-11-30 11:53 UTC+8）

在临时目录跑 `ops/mac-trial/drill.sh`，静态服务只绑 `127.0.0.1:4500`：

| 步骤 | 结果 |
|---|---|
| `m3-pack.sh` 默认拒绝脏工作区 | 通过 |
| `--skip-build --allow-dirty` 产出 tar.gz + sha256，并可安装 | 通过（产物随演练目录删除，不当交付包） |
| 安装 v1 `20260101000001-aaa0001` | 通过 |
| 升级到 v2 `20260101000002-bbb0002` | 通过 |
| 升级损坏的 v3，启动失败后自动回滚到 v2 | 通过 |
| 手动回滚到 v1 | 通过 |
| 试用静态服务 4321 仍为原进程 pid 250376，演练结束后 4500 已释放 | 通过 |

shellcheck 0.10.0 对 `ops/m3-pack.sh` 与 `ops/mac-trial/*.sh` 退出码 0。
