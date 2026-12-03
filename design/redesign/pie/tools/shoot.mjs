// 古风环形图预览截图：WebKit，手机页 390×844 @2x，总览 1210×920 @2x
import { webkit } from '/workspace/jizhang/app/node_modules/@playwright/test/index.mjs';
const dir = new URL('..', import.meta.url).pathname;
const jobs = [
  { file: 'a-tongqian.html', out: 'a-tongqian.png', w: 390, h: 844 },
  { file: 'b-yinni.html', out: 'b-yinni.png', w: 390, h: 844 },
  { file: 'c-quandian.html', out: 'c-quandian.png', w: 390, h: 844 },
  { file: 'overview.html', out: 'overview.png', w: 1210, h: 920 },
];
const b = await webkit.launch();
for (const j of jobs) {
  const ctx = await b.newContext({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const p = await ctx.newPage();
  await p.goto(`file://${dir}${j.file}#still`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${dir}${j.out}` });
  console.log('shot', j.out);
  await ctx.close();
}
await b.close();
