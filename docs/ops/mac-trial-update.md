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
6. 若要用局域网 IP 给手机访问（例如 `http://192.168.x.x:4321`），启动或更新时加上 `--host 0.0.0.0`（默认仍只绑 `127.0.0.1`）：

```bash
./m3-update.sh --root ~/jizhang-trial --port 4321 --host 0.0.0.0 ./jizhang-mac-trial-<版本>.tar.gz
# 或只重启：
~/jizhang-trial/m3-up-mac.sh --host 0.0.0.0
```

`--host` / `--port` 会记在试用根的 `run/host`、`run/port` 里，之后省略参数会沿用上次。也可直接跑 `node serve.mjs --host 0.0.0.0 4321`（位置参数端口的旧用法仍然有效）。注意：裸 HTTP 局域网 IP 不是安全上下文，Service Worker / 离线不完整，数据按 origin 隔离。

不要再把包解压进旧的扁平 `m3-mac/` 目录里覆盖；新旧两套不要抢同一个 4321 端口。

## 2. 从旧版 m3-mac 迁移（Jason 现在这套）

适用：Mac 上正在跑 `/Users/jason/jizhang-m3/m3-mac`（仓库里旧的扁平包 `ops/m3-mac`），由旧的 `m3-up-mac.sh` 启动 `serve.mjs`（`127.0.0.1:4321`）和 cloudflared quick tunnel。

### 需要 PM / Jason 先确认的一件事

iPhone 上的试用链接，到底是 `https://*.trycloudflare.com`，还是局域网地址（例如 `http://192.168.x.x:4321` 或 `http://<Mac 的 IP>:4321`）？**请先确认再换包。**

- IndexedDB 和加到主屏的 PWA 都绑定 **origin**（协议 + 主机 + 端口）。对手机来说，origin 就是地址栏里的那一组，跟 Mac 本机的 `127.0.0.1:4321` 不是一回事。
- 若走的是 **trycloudflare 域名**：只要 **不要重启 cloudflared**、域名不变，只更换后面的静态文件，手机上的数据就不会丢。隧道一旦重启，域名会变，等于换了一个 origin；旧数据还在旧域名下，新链接里看不到。
- 若走的是 **局域网 IP：端口**（`http://<IP>:4321`）：这不是安全上下文（Secure Context），**Service Worker 和离线都不能用**，主屏 PWA 的体验也不完整。数据仍然按这个 `http://<IP>:4321` origin 隔离。换包时不要改 IP 或端口，否则同样会「看不到旧账」。更稳妥的做法仍是先导出 JSON。

`m3-update.sh` / `m3-rollback.sh` 只会重启本试用根目录的静态服务（pidfile 里的 `serve.mjs`），**不会**停止或重启已有的 cloudflared。迁移时 **不要运行** `m3-up-mac.sh`，尤其不要加 `--tunnel`，否则会另开一条隧道、域名立刻变掉。

本次交付包 `jizhang-mac-trial-20261130115652-a58833c` 含 **F1 种子分类迁移**。第一次用新版打开时，会做 IndexedDB 升级（旧包是 Dexie v1，新包会升到 v4，其中包括 F1 对未改过的种子分类的处理）。升级是加表 + 规范化种子，已记账的流水应保留；尽管如此，**第 0 步的 JSON 备份是强制的**。若之后要退回旧版扁平包，回滚前也必须再导出一份 JSON（旧版读不了新版升过级的库结构）。

### 第 0 步（强制，先做完再换包）

在手机上、**当前仍在用的那条试用链接**里：

1. 打开 App，进入「我的」（设置）。
2. 走 **设置 → 导出**，点「导出 JSON」（完整备份），存到「文件」或隔空投送到 Mac。
3. **确认文件确实在**（能打开、体积不是 0 字节）之后，才进行下面的换包。没有这份备份，不要换包。

### 换包步骤（可照做）

1. 在备忘录或纸上记下当前试用链接（整段 URL，含 `https://`）。
2. **只停旧的静态服务，不要动 cloudflared。** 在 Mac 终端执行：

```bash
lsof -nP -iTCP:4321 -sTCP:LISTEN
# 记下 PID 后：
kill <PID>
# 再确认 4321 已经没人听：
lsof -nP -iTCP:4321 -sTCP:LISTEN
```

不要 `pkill cloudflared`，也不要再跑旧的 `m3-up-mac.sh`（它会 pkill 隧道，域名会变）。

3. 把新包和校验文件放到同一目录，安装到新的试用根（不要覆盖旧的 `m3-mac/`）：

```bash
chmod +x m3-update.sh
./m3-update.sh --root ~/jizhang-trial --port 4321 ./jizhang-mac-trial-20261130115652-a58833c.tar.gz
```

脚本会校验 sha256、把文件放到 `~/jizhang-trial/releases/…`、把 `current` 指过去、在 `127.0.0.1:4321` 拉起新的 `serve.mjs`。原来的 cloudflared 仍指向 4321，域名可以不变。

4. 在 iPhone 上用**原来的那条链接**打开（已加到主屏就从主屏进）。
   - 第一次刷新可能还是旧版：`registerType` 是 `prompt`，新 Service Worker 会等着，并出现「有新版本 · 刷新」。点「刷新」就会切到新版。
   - 如果没点、只是普通刷新，可能仍是旧资源；把 App 划掉再打开一次，新版就会生效。
   - 核对：「我的」或页面里的版本号、以及刚才的记账还在。本包构建时把版本写进了 `version.json` 和 HTML meta（`20261130115652-a58833c`）。首次打开会跑 IndexedDB 迁移，稍等片刻即可。
5. 旧目录 `/Users/jason/jizhang-m3/m3-mac` **先留着**，不要删，以备回退。

### 若隧道已经断了、链接已经变了

旧 origin 上的数据还在，但新的 trycloudflare 域名是新 origin，里面是空的。这时：

1. 用**新链接**打开 App（不要指望自动出现旧账）。
2. 「我的」→ 从 JSON 恢复（合并），选第 0 步导出的那份备份。
3. 确认记录回来之后，以后换链接前都先导出。

### 回退到旧的扁平包

回退前也要先在**当前新版链接**里再导出一份 JSON，并确认文件在。原因：新版已经做过 IndexedDB 迁移，旧包的 Dexie v1 不一定能正确读升级后的库；有备份才能进旧包后重新导入。

然后：

```bash
# 只停新试用根的静态服务（不要杀 cloudflared）
kill "$(cat ~/jizhang-trial/run/serve.pid)"
# 若 pidfile 不在，用 lsof -nP -iTCP:4321 -sTCP:LISTEN 找 serve.mjs 再 kill

cd /Users/jason/jizhang-m3/m3-mac
node serve.mjs 4321
# 原来的 cloudflared 仍指向 127.0.0.1:4321，不要重新跑带 tunnel 的脚本
```

手机仍用原来的链接刷新。若回退后数据异常，用刚才导出的 JSON 恢复。

## 3. Jason：更新到新版本

把新的 `tar.gz` 和 `.sha256` 放到同一目录，执行：

```bash
~/jizhang-trial/m3-update.sh --root ~/jizhang-trial ./jizhang-mac-trial-<新版本>.tar.gz
# 若要用局域网访问且尚未保存过 --host：再加 --host 0.0.0.0
```

脚本会：校验 sha256 → 解压到 `releases/<版本>` → 切换 `current` → 重启本地服务 → 请求 `/version.json` 核对版本。若新版本起不来或版本号不对，会**自动回到上一成功版本**并提示失败。

默认保留最近 3 个成功版本。

## 4. Jason：手动回滚到上一版（新试用根里的上一成功版本）

```bash
~/jizhang-trial/m3-rollback.sh --root ~/jizhang-trial
```

会切到再上一成功版本，重启服务，并核对版本号。这只适用于已经用 `m3-update.sh` 装进 `~/jizhang-trial` 的版本。若要退回更早的扁平 `m3-mac` 目录，请按第 2 节「回退到旧的扁平包」，并且回退前先导出 JSON。

## 5. 运维：打包（给 PM，不要先发给 Jason）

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

## 6. 出了问题可以看哪里

- 试用根目录 `logs/update.log`、`logs/serve.log`
- 本机健康检查：`curl -sS http://127.0.0.1:4321/version.json`
- 版本约定与目录布局：[ADR-0017](../adr/0017-mac试用版一键更新与回滚.md)

## 7. box 演练记录（2026-11-30 11:53 UTC+8）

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

## 8. 数据保留实测（2026-11-30 12:05–12:06 UTC+8）

在 box 上用 `ops/mac-trial/migrate-data-retention.sh` 复现「旧扁平包 → 本包 `20261130115652-a58833c`」，只绑 `127.0.0.1:4500` / `4501`，不碰 4321（全程仍为 pid 250376）。WebKit 与 Chromium 都用持久化 userDataDir，同一浏览器配置文件跨换包复用。

| 浏览器 | 旧包记一笔 | 换新包后 | IndexedDB 迁移 | Service Worker | 换到 4501（新 origin） |
|---|---|---|---|---|---|
| WebKit | 有流水，¥35.00 餐饮（id 保持到升级后） | 同一条还在，页面可见 −35.00；HTML meta 为 `20261130115652-a58833c` | Dexie v1（IDB 10，四张表）→ v4（IDB 40，新增 category_rules / import_batches / budget_alerts / outbox） | 约 2 秒后出现「有新版本 · 刷新」，点「刷新」后切到新版（旧 hashed 资源离开缓存） | 空状态，流水 0 条 |
| Chromium（系统 Chrome） | 同上，另有一条独立流水 | 同一条还在，meta 同样是新版本 | 同样 10 → 40，新表齐全 | 自动化里未及时点到提示，改为 skipWaiting 后刷新，新资源就绪 | 空状态，流水 0 条 |

「我的」页仍显示「M3 试用版 0.3.0」：这份 `a58833c` 包打出时，JS 里的 `__APP_VERSION__` 还没有注入成功（随后已在 `3836227` 恢复构建期注入）。版本号以 `version.json` 和 `<meta name="app-version">` 为准。下一份官方包会在「我的」页显示日期+哈希。

换端口后看不到旧账，印证数据绑定的是 origin（协议+主机+端口），不是「整台机器一份库」。测完已释放 4500 / 4501。
