// 共享工具：按“实际点击区”量热区（以后并入 iPhone 回归套件复用）。
// 做法：以元素中心为起点，沿水平、竖直方向每 0.5px 用 elementFromPoint 探测，命中本元素（或其子孙）的连续范围
// 就是实际可点的宽和高。所以 ::before/::after 扩出来的区域会算进去，被别的元素盖住的部分不算。
import type { Page } from '@playwright/test';

export interface Hit {
  el: string;
  label: string;
  visualW: number;
  visualH: number;
  hitW: number;
  hitH: number;
}

export function measureHits(page: Page, selector = 'button, a[href], input, select, [role="button"]'): Promise<Hit[]> {
  return page.evaluate((sel) => {
    const out: Hit[] = [];
    const seen = new Set<Element>();
    for (const raw of document.querySelectorAll<HTMLElement>(sel)) {
      // 透明的 input/select 叠在 label 上时，点击区以 label 为准
      const cs = getComputedStyle(raw);
      const el = (raw.matches('input, select') && cs.opacity === '0' ? raw.closest('label') : raw) ?? raw;
      if (seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
      if ((el as HTMLButtonElement).disabled) continue;
      const hits = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
        const t = document.elementFromPoint(x, y);
        return !!t && (t === el || el.contains(t) || raw === t || raw.contains(t));
      };
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (!hits(cx, cy)) {
        out.push({
          el: el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0],
          label: (raw.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 16),
          visualW: Math.round(r.width),
          visualH: Math.round(r.height),
          hitW: 0,
          hitH: 0,
        });
        continue;
      }
      const span = (dx: number, dy: number) => {
        let d = 0;
        while (d < 200 && hits(cx + dx * (d + 0.5), cy + dy * (d + 0.5))) d += 0.5;
        return d;
      };
      out.push({
        el: el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0],
        label: (raw.getAttribute('aria-label') || el.textContent || raw.getAttribute('placeholder') || '')
          .trim()
          .slice(0, 16),
        visualW: Math.round(r.width * 10) / 10,
        visualH: Math.round(r.height * 10) / 10,
        hitW: Math.round((span(-1, 0) + span(1, 0)) * 10) / 10,
        hitH: Math.round((span(0, -1) + span(0, 1)) * 10) / 10,
      });
    }
    return out;
  }, selector);
}

/** 中心点被别的层盖住（例如弹层下面的页面），当前状态不可点，不算热区不达标 */
export const obscured = (hits: Hit[]) => hits.filter((h) => h.hitW === 0 && h.hitH === 0);
/** 当前可点、但实际点击区宽或高 < 44 */
export const under44 = (hits: Hit[]) =>
  hits.filter((h) => !(h.hitW === 0 && h.hitH === 0) && (h.hitW < 44 || h.hitH < 44));
