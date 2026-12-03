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
await new Promise((r) => srv.listen(4643, "127.0.0.1", r));


const { check, done } = runner(join(OUT, "banner-report")); // 报告单独放，不覆盖 shoot.mjs 的 geometry-report.json
const browser = await launch();
const foreground = (p) =>
  p.evaluate(() => {
    const set = (v) => Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
    set("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    set("visible");
    document.dispatchEvent(new Event("visibilitychange"));
  });
const rect = (p, sel) =>
  p.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r && { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10, left: r.left, right: r.right };
  }, sel);
const big = (h) => h.w >= 43.5 && h.h >= 43.5 && !h.covered; // 采样步长 0.5px，容差 0.5

for (const dev of DEVICES) {
  const D = dev[0];
  const safeT = dev[3];
  dir = join(ROOT, "e2e-v1");
  const p = await open(browser, dev, 4643);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForSelector("h1");
  await p.waitForTimeout(1500);
  dir = join(ROOT, "e2e-v2"); // 部署新版
  await foreground(p);
  await p.getByTestId("update-banner").waitFor({ timeout: 8000 });
  await tab(p, "我的");
  await p.waitForTimeout(700);
  const bn = await rect(p, "[data-testid=update-banner]");

  // ① 「我的」带提示条：顶部，备份提醒 / 记账入口不被盖
  await p.evaluate(() => (document.querySelector("main.scroll").scrollTop = 0));
  await p.waitForTimeout(200);
  await shot(p, OUT, D, "10-me-banner-top");
  const h1 = await rect(p, "h1");
  const h1hit = await sampledHit(p.locator("h1"));
  check(D, "「我的」h1 在提示条下沿之下且点得到", h1.top >= bn.bottom && !h1hit.covered, { h1, bannerBottom: bn.bottom });
  const catHit = await sampledHit(p.getByRole("button", { name: "分类管理" }));
  check(D, "「分类管理」入口点击区 ≥44 且不被提示条盖", big(catHit), catHit);

  // ② 「我的」滚到底（带提示条）：恢复说明、关于、版本行都在 Dock 上方，导出入口可滚到
  await scrollBottom(p);
  await p.waitForTimeout(300);
  await shot(p, OUT, D, "11-me-bottom-banner");
  const ver = await lastClearOfDock(p, "[data-testid=app-version]");
  check(D, "「我的」滚到底：版本行在 Dock 上方且点得到", ver.clear && ver.hit, ver);
  const hint = await p.evaluate(() => {
    const r = document.querySelector("[data-testid=restore-hint]").getBoundingClientRect();
    const dock = document.querySelector(".dock").getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, dockTop: dock.top };
  });
  check(D, "「我的」滚到底：恢复说明在提示条下沿与 Dock 之间", hint.top >= bn.bottom && hint.bottom <= hint.dockTop, { hint, bannerBottom: bn.bottom });
  const rs = await singleLine(p, "[data-testid=restore-hint]");
  check(D, "恢复说明行数（多行允许，只记录）", true, rs);
  const exp = p.getByTestId("export-all");
  await exp.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(250);
  const eh = await sampledHit(exp);
  const eb = await rect(p, "[data-testid=export-all]");
  const dockTop = (await rect(p, ".dock")).top;
  check(D, "「全部导出」按钮点击区 ≥44，在提示条与 Dock 之间，没被盖", big(eh) && eb.top >= bn.bottom && eb.bottom <= dockTop, { eh, eb, bannerBottom: bn.bottom, dockTop });

  // ③ 导出页（有提示条）：5a
  await exp.click();
  await p.getByRole("heading", { level: 1, name: "导出" }).waitFor();
  await p.waitForTimeout(450);
  await shot(p, OUT, D, "12-5a-with-banner");
  const geo = await p.evaluate(() => {
    const xp = document.querySelector(".xp").getBoundingClientRect();
    const b = document.querySelector("[data-testid=update-banner]").getBoundingClientRect();
    const mid = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    const h = document.querySelector(".xp-hd h1").getBoundingClientRect();
    const back = document.querySelector(".xpg-back").getBoundingClientRect();
    return { xpTop: xp.top, xpBottom: xp.bottom, innerH: innerHeight, bannerCentreInsideXp: !!mid?.closest(".xp"), h1Top: h.top, backTop: back.top };
  });
  check(D, "导出页：全屏盖住提示条（提示条中心点命中的是导出页），页头在刘海区下方", geo.xpTop === 0 && geo.xpBottom === geo.innerH && geo.bannerCentreInsideXp && geo.backTop >= safeT, geo);
  for (const [name, loc] of [["返回「我的」", p.locator(".xpg-back")], ["标题「导出」", p.locator(".xp-hd h1")], ["主按钮", p.locator(".xpg-foot .btn.primary")]]) {
    const h = await sampledHit(loc);
    check(D, `导出页（有提示条）：${name} 没被盖住${name === "标题「导出」" ? "" : "，点击区 ≥44"}`, name === "标题「导出」" ? !h.covered : big(h), h);
  }
  const rad = await p.locator(".xpg-radio").evaluateAll((ls) => ls.map((l) => Math.round(l.getBoundingClientRect().height)));
  check(D, "导出页（有提示条）：单选整行 ≥44", rad.every((x) => x >= 44), rad);
  const sl = await singleLine(p, ".xp-hd h1, .xpg-kv b, .xpg-radio b, .xpg-foot .btn");
  const backLines = await p.evaluate(() => {
    const tn = [...document.querySelector(".xpg-back").childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    const r = document.createRange();
    r.selectNodeContents(tn);
    return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
  });
  check(D, "导出页（有提示条）：标题 / 摘要 / 按钮 / 返回键不折行", sl.every((x) => x.ok) && backLines === 1, { sl, backLines });
  const fb = await rect(p, ".xpg-foot .btn.primary");
  const dockR = await rect(p, ".dock");
  const dockHit = await p.evaluate(() => { const d = document.querySelector(".dock").getBoundingClientRect(); return !!document.elementFromPoint(d.left + 20, d.top + d.height / 2)?.closest(".xpg"); });
  check(D, "导出页：主按钮在 Home 指示条上方，Dock 被盖住", fb.bottom <= dev[2] - dev[4] && dockHit, { fb, dockTop: dockR.top });

  // ④ 5g：toast 锚点在导出页的底栏，带提示条时也不挡「复制全部」
  await p.getByText("CSV 表格").click();
  await p.getByRole("button", { name: "生成 CSV 文件" }).click();
  await p.getByTestId("export-status").waitFor();
  await p.getByRole("button", { name: "下载没反应？查看并复制内容" }).click();
  await p.getByRole("heading", { level: 1, name: "导出数据" }).waitFor();
  await p.getByRole("button", { name: "复制全部" }).click();
  await p.getByTestId("toast").waitFor();
  await p.waitForTimeout(500);
  await shot(p, OUT, D, "13-5g-toast-with-banner");
  const ov = await p.evaluate(() => {
    const a = document.querySelector("[data-testid=toast]").getBoundingClientRect();
    const b = document.querySelector("[data-testid=export-copy-all]").getBoundingClientRect();
    const clear = getComputedStyle(document.documentElement).getPropertyValue("--toast-bottom");
    return { toastTop: Math.round(a.top), toastBottom: Math.round(a.bottom), btnTop: Math.round(b.top), toastBottomVar: clear.trim(), overlap: !(a.bottom <= b.top || b.bottom <= a.top) };
  });
  check(D, "5g（有提示条）：toast 在「复制全部」之上、不重叠", !ov.overlap && ov.toastBottom <= ov.btnTop + 0.5, ov);
  await p.getByRole("button", { name: "关闭" }).click();
  await p.getByRole("button", { name: "返回我的" }).click();
  await p.waitForTimeout(3000); // toast 消失

  // ⑤ 点「稍后」收起提示条 → 同一个导出页（无提示条）
  await p.evaluate(() => (document.querySelector("main.scroll").scrollTop = 0));
  await p.getByTestId("update-later").click();
  await p.waitForTimeout(700);
  await tab(p, "我的");
  await scrollBottom(p);
  await p.getByTestId("export-all").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.getByTestId("export-all").click();
  await p.getByRole("heading", { level: 1, name: "导出" }).waitFor();
  await p.waitForTimeout(450);
  await shot(p, OUT, D, "14-5a-no-banner");
  for (const [name, loc] of [["返回「我的」", p.locator(".xpg-back")], ["主按钮", p.locator(".xpg-foot .btn.primary")]]) {
    const h = await sampledHit(loc);
    check(D, `导出页（无提示条）：${name}点击区 ≥44`, big(h), h);
  }
  const g2 = await p.evaluate(() => ({ h1Top: Math.round(document.querySelector(".xp-hd h1").getBoundingClientRect().top * 10) / 10, backTop: Math.round(document.querySelector(".xpg-back").getBoundingClientRect().top * 10) / 10 }));
  check(D, "导出页：有 / 无提示条时页头位置一致（导出页不随提示条移动）", g2.h1Top === geo.h1Top && g2.backTop === geo.backTop, { with: { h1Top: geo.h1Top, backTop: geo.backTop }, without: g2 });
  await p.context().close();
}
await browser.close();
srv.close();
process.exit(done() ? 1 : 0);
