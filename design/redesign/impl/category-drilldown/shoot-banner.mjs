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
await new Promise((r) => srv.listen(4660, "127.0.0.1", r));



const { check, done } = runner(join(OUT, "banner-report"));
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
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10 };
  }, sel);
const big = (h) => h.w >= 43.5 && h.h >= 43.5 && !h.covered;

const T0 = Date.parse("2026-11-30T12:00:00+08:00");
const cat = (id, type, name, icon, sort, deleted) => ({
  id, type, name, icon, color: null, sort_order: sort, hidden: 0, is_system: 0,
  created_at: 1, updated_at: 2, deleted_at: deleted ? 3 : null, device_id: "DEMO",
});
const tx = (i, catId, cents, dayOffset, note, type = "expense") => {
  const t = T0 - dayOffset * 86_400_000 - (i % 5) * 3_600_000;
  return {
    id: `01DRILL${String(i).padStart(19, "0")}`, type, amount_cents: cents, category_id: catId,
    occurred_at: t, note, channel: i % 2 ? "wechat" : "alipay", exclude_from_stats: 0, source: "manual",
    external_id: null, counterparty: null, raw_channel: null, refund_of: null, import_batch_id: null,
    raw: null, created_at: t, updated_at: t, deleted_at: null, device_id: "DEMO",
  };
};
function extra() {
  const transactions = [
    ...Array.from({ length: 25 }, (_, i) =>
      tx(100 + i, "cat_exp_food", 1500 + i * 137, Math.floor(i * 0.9), `示例·第${i + 1}笔 工作日午饭和同事拼单的外卖`),
    ),
  ];
  return Buffer.from(JSON.stringify({ app: "jizhang", schema: 2, exported_at: T0, device_id: "DEMO", transactions, categories: [] }));
}

for (const dev of DEVICES) {
  const D = dev[0];
  const safeT = dev[3];
  dir = join(ROOT, "e2e-v1");
  const p = await open(browser, dev, 4660);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForSelector("h1");
  await p.waitForTimeout(1500);
  dir = join(ROOT, "e2e-v2");
  await foreground(p);
  await p.getByTestId("update-banner").waitFor({ timeout: 8000 });
  await tab(p, "我的");
  await p.getByTestId("import-json").setInputFiles({ name: "extra.json", mimeType: "application/json", buffer: extra() });
  await p.getByTestId("toast").filter({ hasText: "已恢复" }).waitFor();
  await p.waitForTimeout(800);
  // toast 消失后再量，避免挡排行
  await p.getByTestId("toast").waitFor({ state: "hidden", timeout: 6000 }).catch(() => {});
  await tab(p, "统计");
  await p.getByTestId("rank-row").first().waitFor();
  await p.evaluate(() => (document.querySelector("main.stats").scrollTop = 0));
  await p.waitForTimeout(200);
  const bn = await rect(p, "[data-testid=update-banner]");
  await shot(p, OUT, D, "8-stats-banner");
  const h1 = await rect(p, "main.stats h1");
  check(D, "带提示条：统计 h1 在提示条下沿之下且点得到", h1.top >= bn.bottom && !(await sampledHit(p.locator("main.stats h1"))).covered, { h1, bannerBottom: bn.bottom });
  await p.locator(".st-rank").scrollIntoViewIfNeeded();
  await p.evaluate(() => document.querySelector("main.stats").scrollBy(0, 80));
  await p.waitForTimeout(200);
  await shot(p, OUT, D, "8b-rank-banner");
  // 排行可能在提示条下方较远；确认提示条不盖住可见的排行行
  const rankHit = await p.evaluate((bottom) => {
    const rows = [...document.querySelectorAll('[data-testid=rank-row]')];
    const vis = rows.filter((r) => {
      const b = r.getBoundingClientRect();
      return b.bottom > bottom && b.top < document.querySelector(".dock").getBoundingClientRect().top;
    });
    return vis.map((r) => {
      const b = r.getBoundingClientRect();
      const mid = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { top: Math.round(b.top), covered: !(mid && r.contains(mid)), h: Math.round(b.height) };
    });
  }, bn.bottom);
  check(D, "带提示条：可见的排行行不被提示条盖住，行高 ≥44", rankHit.length > 0 && rankHit.every((x) => !x.covered && x.h >= 44 && x.top >= bn.bottom), { rankHit, bannerBottom: bn.bottom });

  await p.locator(".st-rank .rk", { hasText: "餐饮" }).evaluate((e) => e.click());
  await p.getByTestId("drill-page").waitFor();
  await p.waitForTimeout(450);
  await shot(p, OUT, D, "9-drill-banner-top");
  const back = await rect(p, "[data-testid=drill-back]");
  const title = await rect(p, "#drill-title");
  const backHit = await sampledHit(p.getByTestId("drill-back"));
  check(D, "带提示条：下钻页「‹ 统计」在提示条下沿之下，点击区 ≥44，没被盖", back.top >= bn.bottom && big(backHit), { back, bannerBottom: bn.bottom, backHit });
  check(D, "带提示条：下钻页标题在提示条下沿之下且点得到", title.top >= bn.bottom && !(await sampledHit(p.locator("#drill-title"))).covered, { title, bannerBottom: bn.bottom });
  const sl = await singleLine(p, ".dr-n, .dr-m, .dr-sum, .dr-back span");
  check(D, "带提示条：下钻页标题 / 概要 / 返回键不折行", sl.every((x) => x.ok), sl);

  await scrollBottom(p, "main.drill");
  await p.waitForTimeout(250);
  await shot(p, OUT, D, "10-drill-banner-bottom");
  const last = await lastClearOfDock(p, ".drill .item:last-child");
  check(D, "带提示条：滚到底最后一行在 Dock 上方且点得到", last.clear && last.hit, last);

  await p.locator(".drill .item").last().evaluate((e) => e.click());
  await p.getByRole("button", { name: "删除这笔" }).waitFor();
  await p.waitForTimeout(400);
  const bannerWhileSheet = await p.evaluate(() => {
    const w = document.querySelector(".upd-wrap");
    const r = w && w.getBoundingClientRect();
    return { h: r ? Math.round(r.height * 10) / 10 : -1 };
  });
  check(D, "带提示条：下钻页打开行操作面板时提示条收起让路", bannerWhileSheet.h < 8, bannerWhileSheet);
  await p.getByRole("button", { name: "删除这笔" }).click();
  await p.getByTestId("toast").waitFor();
  // 面板关掉后提示条展开要 320ms，等收完再滚到底，否则最后一行会压在 toast 下
  await p.waitForTimeout(500);
  await scrollBottom(p, "main.drill");
  await p.waitForTimeout(250);
  await shot(p, OUT, D, "10b-drill-banner-toast");
  const toastG = await p.evaluate(() => {
    const t = document.querySelector("[data-testid=toast]").getBoundingClientRect();
    const row = [...document.querySelectorAll(".drill .item")].at(-1).getBoundingClientRect();
    const b = document.querySelector("[data-testid=update-banner]").getBoundingClientRect();
    return { toastTop: Math.round(t.top), lastBottom: Math.round(row.bottom), bannerBottom: Math.round(b.bottom), overlapToast: !(t.bottom <= row.top || row.bottom <= t.top), overlapBanner: !(b.bottom <= row.top || row.bottom <= b.top) };
  });
  const lastHit = await sampledHit(p.locator(".drill .item").last());
  check(D, "带提示条：toast 出现时最后一行不被 toast / 提示条盖住，且点得到", !toastG.overlapToast && !toastG.overlapBanner && big(lastHit), { toastG, lastHit });
  // 行操作面板打开时提示条应收起（让路），关掉面板后提示条回来。上面点行会开面板，点「删除」后面板已关，提示条应还在
  const bannerStill = await p.getByTestId("update-banner").isVisible();
  check(D, "带提示条：关掉行操作面板后提示条仍在（下钻页不收起提示条）", bannerStill, { bannerStill });
  await p.context().close();
}
await browser.close();
srv.close();
process.exit(done() ? 1 : 0);
