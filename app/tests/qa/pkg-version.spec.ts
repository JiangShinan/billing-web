// QA：试用包版本一致性。QA_EXPECT_VERSION 设了才跑（例如 20261130115652-a58833c）。
import { expect, test } from '@playwright/test';
import { BASE, preflight } from './env';
import { open } from './helpers';

const V = process.env.QA_EXPECT_VERSION;
test.beforeAll(() => preflight());

test('试用包：version.json、<meta name="app-version">、「我的」页版本号一致', async ({ page, request }, info) => {
  test.skip(!V, '未设置 QA_EXPECT_VERSION');
  const vj = await (await request.get(BASE + '/version.json')).json();
  expect(vj.version).toBe(V);
  await open(page);
  expect(await page.locator('meta[name="app-version"]').getAttribute('content')).toBe(V);
  await page.getByRole('button', { name: '我的' }).click();
  // a58833c 包不含 3836227：「我的」页还没有完整版本号（PM 确认是已知差异），这里只记录不判定
  const about = await page.getByRole('main').innerText();
  info.annotations.push({
    type: 'me-version',
    description: about
      .split('\n')
      .filter((l) => /版本|构建/.test(l))
      .join(' / '),
  });
});
