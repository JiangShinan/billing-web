// QA：构建产物检查（不开浏览器）。首包（入口 JS 及其 modulepreload 依赖）里不能有 zod（搜 $ZodType），
// zod 只能在懒加载块里（a749e5c：shared/schema 动态 import）。
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { QA_DIST } from './env';

test('首包里没有 zod（$ZodType 只出现在懒加载块）', async ({}, info) => {
  test.skip(info.project.name !== 'iphone14-webkit', '只跑一次');
  const html = fs.readFileSync(path.join(QA_DIST, 'index.html'), 'utf8');
  const entry = [...html.matchAll(/<script[^>]+type="module"[^>]+src="\/([^"]+)"/g)].map((m) => m[1]!);
  const preload = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/([^"]+)"/g)].map((m) => m[1]!);
  const first = [...entry, ...preload];
  expect(entry.length).toBeGreaterThan(0);
  // 入口块里静态 import 的其他块也算首包
  const staticImports = (f: string) =>
    [
      ...fs
        .readFileSync(path.join(QA_DIST, f), 'utf8')
        .matchAll(/import\s*(?:[^'"()]*?from\s*)?["']\.\/([^"']+\.js)["']/g),
    ].map((m) => path.posix.join(path.posix.dirname(f), m[1]!));
  const seen = new Set<string>();
  const walk = (f: string) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const g of staticImports(f)) walk(g);
  };
  first.forEach(walk);
  const withZod = [...seen].filter((f) => fs.readFileSync(path.join(QA_DIST, f), 'utf8').includes('$ZodType'));
  info.annotations.push({ type: 'first-load', description: [...seen].join(', ') });
  expect(withZod, '首包里出现了 zod').toEqual([]);
  const all = fs.readdirSync(path.join(QA_DIST, 'assets')).filter((f) => f.endsWith('.js'));
  const lazy = all.filter((f) => fs.readFileSync(path.join(QA_DIST, 'assets', f), 'utf8').includes('$ZodType'));
  info.annotations.push({ type: 'zod-chunks', description: lazy.join(', ') });
  expect(lazy.length, 'zod 应该在某个懒加载块里').toBeGreaterThan(0);
});
