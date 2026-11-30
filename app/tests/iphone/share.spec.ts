// 导出走 navigator.share（mock）：Linux WebKit 没有 Web Share，这里只验证 App 调用了分享、带了正确的文件、在用户点击里同步调用；
// 系统分享面板是否真的弹出测不到（见 docs/09）。
import { setShareMode, shareCalls } from '../qa/share-mock';
import { expect, seed, tab, test } from './fixtures';

test('导出 JSON：在点击里调用 navigator.share，带 .json 文件，提示「已导出 JSON」', async ({ app }) => {
  await seed(app);
  await tab(app, '我的');
  await expect(app.getByTestId('export-status')).toContainText('已准备好');
  await app.getByTestId('export-json').click();
  await expect(app.getByTestId('toast')).toContainText('已导出 JSON');
  const calls = await shareCalls(app);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.files[0]).toMatch(/\.json$/);
  expect(calls[0]!.active, '必须在用户激活（点击）期间调用，否则 iOS 会拒绝').not.toBe(false);
});

test('导出 CSV：带 .csv 文件', async ({ app }) => {
  await seed(app);
  await tab(app, '我的');
  await expect(app.getByTestId('export-status')).toContainText('已准备好');
  await app.getByTestId('export-csv').click();
  await expect(app.getByTestId('toast')).toContainText('CSV');
  expect((await shareCalls(app))[0]!.files[0]).toMatch(/\.csv$/);
});

test('分享被拒（NotAllowedError）→ 改为下载，并给「重试分享」', async ({ app }) => {
  await seed(app);
  await tab(app, '我的');
  await expect(app.getByTestId('export-status')).toContainText('已准备好');
  await setShareMode(app, 'NotAllowedError');
  const dl = app.waitForEvent('download');
  await app.getByTestId('export-json').click();
  expect((await dl).suggestedFilename()).toMatch(/\.json$/);
  await expect(app.getByTestId('toast')).toContainText('分享未完成，已改为下载 JSON');
  await expect(app.getByTestId('export-retry')).toHaveText('重试分享 JSON');
});

test('导出入口只有一个「全部导出」（备忘：导出只有「全部导出」）', async ({ app }) => {
  // 当前是「导出 JSON」「导出 CSV」两个按钮；负责人：前端（以设计稿为准，若设计不改则删掉本条）
  test.fail(true, '「全部导出」未实现（前端）');
  await tab(app, '我的');
  await expect(app.getByRole('button', { name: '全部导出' })).toHaveCount(1, { timeout: 1000 });
  await expect(app.getByRole('button', { name: /^导出 / })).toHaveCount(0);
});
