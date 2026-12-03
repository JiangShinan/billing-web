// fix/sw-update 三机型自查：更新提示条、「我的 → 关于」。合成数据（tests/fixtures/demo.json）。
// 用法：先 `E2E_PORT=<端口> npx playwright test --project=sw-update-build`（在 /tmp/jizhang-sw-update-e2e 构建 e2e-v1 / e2e-v2），
//       再 node design/redesign/impl/sw-update/shoot-sw-update.mjs
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import os from "node:os";
import {
  DEVICES,
  launch,
  open,
  runner,
  sampledHit,
  scrollBottom,
  shot,
  tab,
  lastClearOfDock,
  singleLine,
} from "../shoot-lib.mjs";

const ROOT =
  process.env.JZ_SWU_DIR ?? join(os.tmpdir(), "jizhang-sw-update-e2e");
const OUT = new URL("./", import.meta.url).pathname;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
let dir = join(ROOT, "e2e-v1");
const srv = createServer((req, res) => {
  let f = normalize(
    join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname)),
  );
  try {
    if (statSync(f).isDirectory()) f = join(f, "index.html");
    statSync(f);
  } catch {
    f = join(dir, "index.html");
  }
  const nc = /(sw\.js|index\.html|version\.json|manifest\.webmanifest)$/.test(
    f,
  );
  res.writeHead(200, {
    "content-type": TYPES[extname(f)] ?? "application/octet-stream",
    "cache-control": nc ? "no-cache" : "public, max-age=31536000, immutable",
  });
  createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(4642, "127.0.0.1", r));

const { check, done } = runner(OUT);
const browser = await launch();
const foreground = (p) =>
  p.evaluate(() => {
    const set = (v) =>
      Object.defineProperty(document, "visibilityState", {
        value: v,
        configurable: true,
      });
    set("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    set("visible");
    document.dispatchEvent(new Event("visibilitychange"));
  });
const rect = (p, sel) =>
  p.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  }, sel);
const overlap = (a, b) =>
  !!a &&
  !!b &&
  a.left < b.right &&
  b.left < a.right &&
  a.top < b.bottom &&
  b.top < a.bottom;

for (const dev of DEVICES) {
  const name = dev[0];
  dir = join(ROOT, "e2e-v1");
  const p = await open(browser, dev, 4642);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForSelector("h1");
  await p.waitForTimeout(1500);
  dir = join(ROOT, "e2e-v2"); // 部署新版
  await foreground(p);
  await p.waitForTimeout(2500);
  await p.getByTestId("update-banner").waitFor({ timeout: 5000 });
  await shot(p, OUT, name, "1-banner-ledger");
  for (const id of ["update-now", "update-later"]) {
    const h = await sampledHit(p.getByTestId(id));
    check(name, `${id} 实际点击区 ≥44×44`, h.w >= 44 && h.h >= 44, h);
  }
  const bn = await rect(p, "[data-testid=update-banner]");
  const dock = await rect(p, ".dock");
  check(
    name,
    "提示条在 Dock 之上、不重叠",
    bn.bottom < dock.top && !overlap(bn, dock),
    { bn, dock },
  );
  const one = await p.evaluate(() => {
    const t = document.querySelector(".upd-text");
    return t.getBoundingClientRect().height;
  });
  check(name, "提示文字行数", true, {
    textHeight: Math.round(one),
    note: one > 24 ? "两行" : "单行",
  });

  // ---- 带提示条的四个页面：提示条占位置，内容整体下移，h1 / 切月 / 导出都不被挡，不折行 ----
  const bnPg = await rect(p, "[data-testid=update-banner]");
  const pageChecks = async (label, extra) => {
    const h1 = await p.evaluate(() => {
      const r = document.querySelector("h1").getBoundingClientRect();
      return { top: Math.round(r.top * 10) / 10, bottom: r.bottom };
    });
    const hit = await sampledHit(p.locator("h1"));
    check(
      name,
      `${label}：h1 不被提示条压住（h1.top ≥ 提示条.bottom，中心点点得到）`,
      h1.top >= bnPg.bottom && !hit.covered,
      { h1, bannerBottom: bnPg.bottom, hit },
    );
    const sl = await singleLine(p, "h1, .upd-text");
    check(
      name,
      `${label}：h1 与提示文字不折行`,
      sl.every((x) => x.ok),
      sl,
    );
    if (extra) await extra();
  };
  const PAGES = [
    ["明细", "5-pg-ledger"],
    ["统计", "6-pg-stats"],
    ["预算", "7-pg-budget"],
    ["我的", "8-pg-me"],
  ];
  for (const [label, file] of PAGES) {
    await tab(p, label);
    await p.waitForTimeout(450);
    await pageChecks(label, async () => {
      if (label !== "统计") return;
      for (const n of ["上个月", "下个月"]) {
        const b = p.getByRole("button", { name: n });
        const h = await sampledHit(b);
        const disabled = await b.isDisabled();
        check(
          name,
          `统计：「${n}」点击区 ≥44×44（采样容差 0.5px），没被提示条盖住${disabled ? "（本月不可点，仅量几何）" : ""}`,
          h.visualW >= 44 &&
            h.visualH >= 44 &&
            (disabled || (h.w >= 43.5 && h.h >= 43.5 && !h.covered)),
          h,
        );
      }
    });
    await shot(p, OUT, name, file);
  }
  // 「我的」滚到底（提示条仍在）：导出按钮、提示文字、恢复按钮完整露出，不被 Dock / 提示条挡
  await scrollBottom(p);
  await p.waitForTimeout(300);
  await shot(p, OUT, name, "9-pg-me-bottom");
  // 导出区：14 / 15PM 滚到底时就完整露出（在提示条下沿与 Dock 上沿之间）；SE 屏矮，滚到底时导出区本来就在可视区之上，
  // 改为滚到居中后量——都要求不被提示条 / Dock 盖住、中心点点得到
  const exportGeo = (id) =>
    p.evaluate((i) => {
      const r = document
        .querySelector(`[data-testid="${i}"]`)
        .getBoundingClientRect();
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        dockTop: Math.round(
          document.querySelector(".dock").getBoundingClientRect().top,
        ),
      };
    }, id);
  for (const id of ["export-json", "export-csv", "export-status"]) {
    let geo = await exportGeo(id);
    const atBottom = geo.top >= bnPg.bottom && geo.bottom <= geo.dockTop;
    let mode = "滚到底";
    if (!atBottom && name === "SE") {
      await p
        .getByTestId(id)
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
      await p.waitForTimeout(250);
      geo = await exportGeo(id);
      mode = "滚到居中（SE 屏矮，滚到底时在可视区之上）";
    }
    const hit = await sampledHit(p.getByTestId(id));
    const inView = geo.top >= bnPg.bottom && geo.bottom <= geo.dockTop;
    check(
      name,
      `我的：${id} 完整露出且点得到（${mode}）`,
      inView &&
        !hit.covered &&
        (id === "export-status" || (hit.w >= 44 && hit.h >= 44)),
      { ...geo, bannerBottom: bnPg.bottom, atBottomVisible: atBottom, hit },
    );
  }
  await scrollBottom(p);
  await p.waitForTimeout(250);
  const lastRow = await lastClearOfDock(p, "[data-testid=app-version]");
  check(
    name,
    "我的（滚到底）：版本行在 Dock 上方",
    lastRow.clear && lastRow.hit,
    lastRow,
  );
  await p.evaluate(() => {
    document.querySelector("main.scroll").scrollTop = 0;
  });
  await tab(p, "明细");
  await p.waitForTimeout(300);

  // 我的页 + toast 同时出现：互不遮挡
  await tab(p, "我的");
  await p.waitForTimeout(500);
  await p.locator("[data-testid=app-version]").focus();
  await p.keyboard.press("Enter");
  await p.getByTestId("toast").waitFor();
  await shot(p, OUT, name, "2-banner-me-toast");
  const tt = await rect(p, "[data-testid=toast]");
  const bn2 = await rect(p, "[data-testid=update-banner]");
  check(name, "提示条与 toast 不重叠", !overlap(tt, bn2), { tt, bn2 });
  const h2 = await sampledHit(p.getByTestId("update-now"));
  check(name, "toast 在时 update-now 仍点得到", h2.w >= 44 && h2.h >= 44, h2);
  await p.waitForTimeout(2600);
  await p.evaluate(() => { document.querySelector('main.scroll').scrollTop = 0; });
  await p.waitForTimeout(200);

  // 「关于」：滚到底
  // 点「稍后」：提示条收起、内容回位——逐帧记 [rAF 时间戳, h1.top]，按 px/ms 判（高负载下帧间隔会变长，单帧位移不可靠）
  await p.evaluate(() => {
    const h = document.querySelector("h1");
    window.__tops = [];
    let t0 = 0;
    const f = (t) => {
      t0 ||= t;
      window.__tops.push([t, Math.round(h.getBoundingClientRect().top * 10) / 10]);
      if (t - t0 < 900) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await p.getByTestId("update-later").click();
  await p.waitForTimeout(1100);
  const fr = await p.evaluate(() => window.__tops);
  const tops = fr.map((x) => x[1]);
  const steps = fr.slice(1).map((x, i) => ({ dy: x[1] - fr[i][1], dt: Math.max(x[0] - fr[i][0], 1) }));
  const maxSpeed = Math.max(...steps.map((x) => Math.abs(x.dy) / x.dt));
  const s0 = fr.findIndex((x) => x[1] < tops[0] - 1);
  const e0 = fr.findIndex((x) => Math.abs(x[1] - tops.at(-1)) < 1);
  const dur = s0 > 0 && e0 >= 0 ? fr[e0][0] - fr[s0 - 1][0] : 0;
  check(
    name,
    "点「稍后」：内容平滑回位（最大速度 <1.5px/ms，过渡 ≥200ms，单调上移，终点 = 无提示条位置）",
    maxSpeed < 1.5 && dur >= 200 && steps.every((x) => x.dy <= 0.5) && tops[0] - tops.at(-1) > 20,
    { first: tops[0], last: tops.at(-1), frames: tops.length, maxSpeed: Math.round(maxSpeed * 100) / 100, durMs: Math.round(dur) },
  );
  await scrollBottom(p);
  await p.waitForTimeout(300);
  await shot(p, OUT, name, "3-about");
  for (const id of ["check-update"]) {
    const h = await sampledHit(p.getByTestId(id));
    check(name, `${id} 实际点击区 ≥44×44（滚到底）`, h.w >= 44 && h.h >= 44, h);
  }
  const rem = await p.getByTestId("about-remote").textContent();
  check(name, "线上版本取到 /version.json", rem === "e2e-v2", {
    rem,
    cur: await p.getByTestId("about-current").textContent(),
  });
  await p.getByTestId("check-update").click();
  await p
    .getByTestId("update-status")
    .filter({ hasText: "发现新版本" })
    .waitFor({ timeout: 8000 });
  await scrollBottom(p);
  await p.waitForTimeout(400);
  await shot(p, OUT, name, "4-about-ready");
  for (const id of ["check-update", "update-apply"]) {
    const h = await sampledHit(p.getByTestId(id));
    check(
      name,
      `${id} 实际点击区 ≥44×44（发现新版本后）`,
      h.w >= 44 && h.h >= 44,
      h,
    );
  }
  const last = await lastClearOfDock(p, ".scroll > *:last-child");
  check(
    name,
    "滚到底：最后一行（版本行）在 Dock 上方且点得到",
    last.clear && last.hit,
    last,
  );
  const ver = await lastClearOfDock(p, "[data-testid=app-version]");
  check(name, "滚到底：app-version 在 Dock 上方", ver.clear && ver.hit, ver);
  await p.context().close();
}
await browser.close();
srv.close();
process.exit(done() ? 1 : 0);
