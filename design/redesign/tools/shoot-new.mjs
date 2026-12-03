// 新稿截图：WebKit，390x844 @2x
import { webkit } from '/workspace/jizhang/app/node_modules/@playwright/test/index.mjs';
const dir = new URL('..', import.meta.url).pathname;
const jobs = process.argv.slice(2).length ? process.argv.slice(2) : [
  '01-ledger', '01-ledger?hero=paper', '02-record', '03-stats', '03-stats#scrolled', '04-empty?v=ledger', '04-empty?v=stats', '04-empty?v=budget'];
const b = await webkit.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
for (const j of jobs) {
  const [jn, hash = 'still'] = j.split('#'); const [name, q] = jn.split('?');
  const p = await ctx.newPage();
  await p.goto(`file://${dir}${name}.html${q ? '?' + q : ''}#still${hash === 'still' ? '' : ',' + hash}`);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500);
  const out = (q ? `${name}-${q.split('=')[1]}` : name) + (hash === 'still' ? '' : '-' + hash);
  await p.screenshot({ path: `${dir}${out}.png` });
  console.log('shot', out);
  await p.close();
}
await b.close();
