import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../styles/app.css'), 'utf8');

function rule(selector: string): string {
  const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]+)\\}', 'm');
  const m = css.match(re);
  const body = m?.[1];
  if (!body) throw new Error(`missing rule ${selector}`);
  return body;
}

describe('点击区 CSS 不低于 44（QA P2）', () => {
  it('支出/收入切换 min-width、min-height 均为 44', () => {
    const b = rule('.seg button');
    expect(b).toMatch(/min-height:\s*44px/);
    expect(b).toMatch(/min-width:\s*44px/);
  });

  it('渠道 chip 视觉 36，::before 与 select 扩到 44', () => {
    expect(rule('.chip')).toMatch(/min-height:\s*36px/);
    expect(rule('.chip::before')).toMatch(/height:\s*44px/);
    expect(rule('.chip select')).toMatch(/height:\s*44px/);
  });

  it('备注输入框 min-height 44', () => {
    expect(rule('.note')).toMatch(/min-height:\s*44px/);
  });

  it('toast 撤销按钮 min-height 44、min-width 至少 44', () => {
    const b = rule('.toast button');
    expect(b).toMatch(/min-height:\s*44px/);
    expect(b).toMatch(/min-width:\s*56px/);
  });
});
