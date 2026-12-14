// 页面几何检查（布局自动化）：在页面里收集「可见 / 可交互 / 带文字」的元素，量 getBoundingClientRect / getClientRects，
// 查重叠、越界、对齐、点击区。失败时给出可读报告（哪两个元素、选择器 / 文字、坐标、重叠面积）和带高亮框的截图。
// 只在测试里使用，不进 bundle（tests/ 不被 vite 打包）。用法见 docs/07f-layout-geometry.md。
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';

/** 报告 / 标注截图 / JSON 的落盘目录（同时也挂到 Playwright 报告的附件里） */
export const EVIDENCE_DIR =
  process.env.LAYOUT_EVIDENCE ?? path.resolve(import.meta.dirname, '../../test-results/layout-evidence');

// ---------- 类型 ----------
export type IssueKind =
  | 'hit-area' // 点击区 < 44×44
  | 'covered' // 可点元素被别的元素盖住（相邻 h1 抢走下缘、被下一行压住、……）
  | 'dock-covers' // 被底部 Dock 盖住
  | 'toast-covers' // 被 toast 盖住
  | 'overlap' // 两个互不包含的元素 / 文字块重叠
  | 'hscroll' // 页面出现横向滚动
  | 'out-of-viewport' // 元素超出视口左右 / 固定层超出视口上下
  | 'overflow' // 子元素 / 文字超出自己的容器、被截断
  | 'short-text-wrapped' // 短文字折成多行（单字折行）
  | 'orphan-char' // 多行文字末行只剩 1 个字
  | 'subtitle' // 流水行副标题（TxRow .s）：必须单行；分类名单行 + 省略号；渠道 / 时间 / 金额不折行、不被截
  | 'safe-area' // 可交互元素落在刘海 / Home 指示条区域
  | 'align'; // 对齐偏差 > 1px

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}
export interface Issue {
  kind: IssueKind;
  /** error 会让用例失败；warn 只进报告（例如 toast 暂时盖住滚动内容里的行） */
  level: 'error' | 'warn';
  message: string;
  boxes: Box[];
}
export interface AlignGroup {
  name: string;
  selector: string;
  /** 比较哪条边：left/right/top/bottom/cx/cy/w/h */
  edge: 'left' | 'right' | 'top' | 'bottom' | 'cx' | 'cy' | 'w' | 'h';
  /** all = 同一容器里的全部元素一条线；row = 按纵向中心分行，行内比较；col = 按横向中心分列，列内比较 */
  cluster: 'all' | 'row' | 'col';
  /** 分组容器选择器（el.closest）；不填 = 整页 */
  within?: string;
  tol?: number;
}
export interface HitInfo {
  el: string;
  box: [number, number, number, number];
  hitW: number | null;
  hitH: number | null;
  coverage: number;
  note?: string;
}
export interface KnownIssue {
  kind: IssueKind;
  /** 对 message 做正则匹配 */
  match: string;
  /** 为什么现在先不修 / 谁在跟（必填） */
  reason: string;
  /** 只在这些 project 上登记（不填 = 所有机型） */
  devices?: string[];
}
export interface LayoutOptions {
  /** 刘海 / Home 指示条高度（和 fixture 注入的 --safe-t / --safe-b 一致） */
  safe?: { top: number; bottom: number };
  /** 额外的对齐规则（追加到默认规则） */
  align?: AlignGroup[];
  /** 不用默认对齐规则 */
  noDefaultAlign?: boolean;
  /** 已确认、暂不修的问题。它们必须仍然出现，消失时用例失败，提醒移除条目 */
  known?: KnownIssue[];
  /** 页面可滚动时，从上到下按 0.8 屏一步各量一遍（合并去重）。默认开；有弹层或 toast 时自动不扫（toast 只有几秒，弹层不滚页面） */
  sweep?: boolean;
  /** 关掉某些检查（几乎不要用；不能用来绕过真问题） */
  skip?: IssueKind[];
}
export interface AuditResult {
  issues: Issue[];
  hits: HitInfo[];
  stats: Record<string, number>;
  viewport: { w: number; h: number };
}

/** 默认对齐规则：只放「应该齐」且当前页面上确实存在的结构。新页面加覆盖时往里加，或用 opts.align 追加 */
export const DEFAULT_ALIGN: AlignGroup[] = [
  { name: '流水行左缘', selector: '[data-testid="tx-row"]', edge: 'left', cluster: 'all' },
  { name: '流水行右缘', selector: '[data-testid="tx-row"]', edge: 'right', cluster: 'all' },
  { name: '流水金额右缘', selector: '[data-testid="tx-row"] .a', edge: 'right', cluster: 'all' },
  { name: '流水印章左缘', selector: '[data-testid="tx-row"] .seal', edge: 'left', cluster: 'all' },
  { name: '流水印章尺寸', selector: '[data-testid="tx-row"] .seal', edge: 'w', cluster: 'all' },
  { name: '日小计右缘', selector: '.day-h .t', edge: 'right', cluster: 'all' },
  { name: '日标题左缘', selector: '.day-h .d', edge: 'left', cluster: 'all' },
  { name: '分类印章顶（同一行）', selector: '.cats .cat .seal', edge: 'top', cluster: 'row', within: '.cats' },
  { name: '分类印章中线（同一列）', selector: '.cats .cat .seal', edge: 'cx', cluster: 'col', within: '.cats' },
  { name: '分类格顶（同一行）', selector: '.cats .cat', edge: 'top', cluster: 'row', within: '.cats' },
  { name: '键盘键顶（同一行）', selector: '.keys .k', edge: 'top', cluster: 'row', within: '.keys' },
  { name: '键盘键左缘（同一列）', selector: '.keys .k', edge: 'cx', cluster: 'col', within: '.keys' },
  { name: 'Dock 按钮顶', selector: 'nav.tab .dock > button:not(.rec)', edge: 'top', cluster: 'all' },
  { name: 'Dock 按钮底', selector: 'nav.tab .dock > button:not(.rec)', edge: 'bottom', cluster: 'all' },
  { name: '我的：键值标签左缘', selector: '.kv > span:first-child', edge: 'left', cluster: 'all' },
  { name: '我的：键值数值右缘', selector: '.kv > span:last-child', edge: 'right', cluster: 'all' },
  { name: '我的：主按钮左缘', selector: 'main.scroll > .btn', edge: 'left', cluster: 'all' },
  { name: '我的：主按钮右缘', selector: 'main.scroll > .btn', edge: 'right', cluster: 'all' },
  { name: '统计：排行金额右缘', selector: '.rk-t > b', edge: 'right', cluster: 'all' },
  { name: '统计：排行印章左缘', selector: '.st-rank li > .seal', edge: 'left', cluster: 'all' },
  { name: '统计：图例占比右缘', selector: '.legend .lp', edge: 'right', cluster: 'all' },
  { name: '统计：分段按钮顶（同一行）', selector: '.seg > button', edge: 'top', cluster: 'row' },
];

// ---------- 页面内的检查（整段在浏览器里执行，不能引用外部变量） ----------
interface PageOpts {
  safe: { top: number; bottom: number };
  align: AlignGroup[];
  skip: IssueKind[];
}

function pageAudit(o: PageOpts): AuditResult {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const issues: Issue[] = [];
  const hits: HitInfo[] = [];
  const stats: Record<string, number> = {};
  const bump = (k: string, n = 1) => void (stats[k] = (stats[k] ?? 0) + n);
  const skip = new Set(o.skip);
  type R = { left: number; right: number; top: number; bottom: number };
  const add = (kind: IssueKind, level: 'error' | 'warn', message: string, boxes: Box[]) => {
    if (skip.has(kind)) return;
    issues.push({ kind, level, message, boxes });
  };
  const rect = (el: Element): R => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  };
  const box = (r: R, label?: string): Box => ({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top, label });
  const inter = (a: R, b: R): R | null => {
    const l = Math.max(a.left, b.left);
    const r = Math.min(a.right, b.right);
    const t = Math.max(a.top, b.top);
    const bt = Math.min(a.bottom, b.bottom);
    return r > l && bt > t ? { left: l, right: r, top: t, bottom: bt } : null;
  };
  const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
  const rs = (r: R) => `x ${f1(r.left)}–${f1(r.right)}，y ${f1(r.top)}–${f1(r.bottom)}`;
  const label = (el: Element, n = 12) =>
    (
      el.getAttribute('aria-label') ||
      (el as HTMLElement).innerText ||
      el.textContent ||
      el.getAttribute('placeholder') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);
  const desc = (el: Element) => {
    let s = el.tagName.toLowerCase();
    const tid = el.getAttribute('data-testid');
    const key = el.getAttribute('data-key');
    if (tid) s += `[data-testid=${tid}]`;
    else if (key) s += `[data-key=${key}]`;
    else if (el.id) s += `#${el.id}`;
    else {
      const c = [...el.classList].slice(0, 2).join('.');
      if (c) s += `.${c}`;
    }
    const t = label(el);
    return t ? `${s}「${t}」` : s;
  };
  const shown = (el: Element) => {
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.02) return false;
    }
    return true;
  };
  // 左滑删除（SwipeRow）：.swipe-body 被 translateX 推向左，露出右侧「删除」，行内容超出左缘的部分被外层 .swipe（overflow:hidden）裁掉——这是设计。
  // 只对「正在左滑 / 已停驻」的行放宽三件事：行内容的 out-of-viewport、金额右缘对齐、拖动中「删除」键被行内容盖住（手指还没松，点不了）。
  // 停驻后的「删除」键与行不重叠、点击区、Dock / toast 遮挡等其余规则照常检查。
  const swipedRow = (el: Element) => {
    const b = el.closest('.swipe-body');
    if (!b) return false;
    const t = getComputedStyle(b).transform;
    return !!t && t !== 'none' && Math.abs(new DOMMatrixReadOnly(t).m41) > 0.5;
  };
  const dragging = (el: Element) => !!el.closest('.swipe.dragging');
  const clipOf = (el: Element, r0: R): R | null => {
    let r: R | null = inter(r0, { left: 0, top: 0, right: vw, bottom: vh });
    if (getComputedStyle(el).position === 'fixed') return r;
    for (
      let p = el.parentElement;
      p && r && p !== document.body && p !== document.documentElement;
      p = p.parentElement
    ) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const pr = p.getBoundingClientRect();
      r = inter(r, {
        left: cs.overflowX !== 'visible' ? pr.left : -1e9,
        right: cs.overflowX !== 'visible' ? pr.right : 1e9,
        top: cs.overflowY !== 'visible' ? pr.top : -1e9,
        bottom: cs.overflowY !== 'visible' ? pr.bottom : 1e9,
      });
    }
    return r;
  };

  /** 圆角元素（FAB 的圆形热区等）：点 (x,y) 落在圆角外面时，浏览器本来就不把它算作该元素 */
  const outsideRound = (el: Element, r: R, x: number, y: number) => {
    const cs = getComputedStyle(el);
    const w = r.right - r.left;
    const h = r.bottom - r.top;
    const rad = (v: string): [number, number] => {
      const parts = v
        .split(' ')
        .map((p) => (p.endsWith('%') ? (parseFloat(p) / 100) * (p === v.split(' ')[1] ? h : w) : parseFloat(p)));
      return [Math.min(parts[0] || 0, w / 2), Math.min(parts[1] ?? parts[0] ?? 0, h / 2)];
    };
    const corners: [string, number, number, number, number][] = [
      [cs.borderTopLeftRadius, r.left, r.top, 1, 1],
      [cs.borderTopRightRadius, r.right, r.top, -1, 1],
      [cs.borderBottomRightRadius, r.right, r.bottom, -1, -1],
      [cs.borderBottomLeftRadius, r.left, r.bottom, 1, -1],
    ];
    for (const [v, ox, oy, sx, sy] of corners) {
      const [rx, ry] = rad(v);
      if (rx <= 0 || ry <= 0) continue;
      const dx = (x - ox) * sx;
      const dy = (y - oy) * sy;
      if (dx < rx && dy < ry && ((rx - dx) / rx) ** 2 + ((ry - dy) / ry) ** 2 > 1) return true;
    }
    return false;
  };

  // ---- 层与范围 ----
  // alertdialog（ConfirmSheet：放弃修改 / 删除确认）叠在别的面板上时它才是最上层；按文档顺序取最后一个
  const dlgs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter(shown);
  const dlg = dlgs[dlgs.length - 1] ?? null;
  // toast 刚出现时 opacity 从 0 起步，所以只看 display / visibility，不看 opacity
  const toastEl =
    [...document.querySelectorAll('[data-testid="toast"]')].find((e) => {
      const cs = getComputedStyle(e);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && e.getBoundingClientRect().height > 0;
    }) ?? null;
  const dock = document.querySelector('nav.tab');
  const scroller =
    [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
      (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
    ) ?? null;
  const atEnd = !scroller || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1.5;
  const inScope = (el: Element) => !dlg || dlg.contains(el) || !!toastEl?.contains(el);
  const inToast = (el: Element | null) => !!el && !!toastEl?.contains(el);
  const inDock = (el: Element | null) => !!el && !!dock?.contains(el);
  /** 在滚动区里、且不是固定 / 吸顶元素：随内容滚动，被 Dock / toast 暂时盖住不算缺陷 */
  const scrolls = (el: Element) => {
    if (!scroller || !scroller.contains(el) || dlg) return false;
    for (let n: Element | null = el; n && n !== scroller; n = n.parentElement) {
      const pos = getComputedStyle(n).position;
      if (pos === 'fixed' || pos === 'sticky') return false;
    }
    return true;
  };
  const layerOf = (el: Element | null) => (inToast(el) ? 'toast' : inDock(el) ? 'dock' : 'page');
  const allowOverlap = (el: Element) => !!el.closest('[data-layout-allow-overlap]');
  bump('dialogOpen', dlg ? 1 : 0);
  bump('toastShown', toastEl ? 1 : 0);

  // ---- 可交互元素 ----
  const INTERACTIVE =
    'button, a[href], input, select, textarea, summary, label, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="link"], [role="menuitem"], [tabindex]:not([tabindex="-1"]), [data-testid="tx-row"]';
  interface UI {
    el: Element;
    ctrl: Element | null; // 透明的原生控件（点 label 等于点它）
    clip: R;
    raw: R;
  }
  const uis: UI[] = [];
  /** 整个被滚动区 / 视口裁掉的元素（被推出屏幕外），裁剪前就要记下来，否则「超出视口」会漏检 */
  const escapes: { el: Element; raw: R }[] = [];
  const escaped = (raw: R) => (raw.left < -0.5 || raw.right > vw + 0.5) && raw.bottom > 0 && raw.top < vh;
  const seen = new Set<Element>();
  for (const cand of document.querySelectorAll(INTERACTIVE)) {
    let el: Element = cand;
    let ctrl: Element | null = null;
    if (cand.matches('input, select, textarea') && Number(getComputedStyle(cand).opacity) < 0.05) {
      const lb = cand.closest('label');
      if (!lb) continue;
      el = lb;
      ctrl = cand;
    } else if (cand.matches('label')) {
      const c = (cand as HTMLLabelElement).control;
      if (!c) continue;
      ctrl = c;
    }
    if (seen.has(el) || !inScope(el)) continue;
    seen.add(el);
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') {
      bump('skippedDisabled');
      continue;
    }
    if (!shown(el)) continue;
    const raw = rect(el);
    if (raw.right - raw.left <= 2 || raw.bottom - raw.top <= 2) {
      bump('skippedSrOnly'); // 读屏专用的 1px 元素
      continue;
    }
    const clip = clipOf(el, raw);
    if (!clip || clip.right - clip.left < 1 || clip.bottom - clip.top < 1) {
      if (escaped(raw)) escapes.push({ el, raw });
      bump('offscreen');
      continue;
    }
    uis.push({ el, ctrl, clip, raw });
  }
  bump('interactive', uis.length);

  // ---- 规则 1：点击区 ≥44×44 且不被遮挡（网格采样 + 中线探测） ----
  const MIN = 44;
  interface Cov {
    kind: IssueKind;
    who: string;
    whoBox: R;
    el: Element;
    raw: R;
    pct: number;
    missed: R;
  }
  const covs: Cov[] = [];
  const STRIP = 12;
  for (const u of uis) {
    const { el, ctrl, clip, raw } = u;
    if (dragging(el) && el.matches('.swipe-del')) continue; // 拖动中：「删除」键在行内容下面，手指没松
    const owns = (h: Element | null) =>
      !!h &&
      (h === el ||
        el.contains(h) ||
        (!!ctrl && (h === ctrl || ctrl.contains(h))) ||
        (h.closest('label') === el && !!ctrl));
    const cw = clip.right - clip.left;
    const ch = clip.bottom - clip.top;
    // 滚动扫描时一行只露出滚动区边缘 <12px 的一条（原为 8px：150 行的压力矩阵里 8.5px 的一条仍被邻行抢走 1/3 样本）（其余已滚出）：这条边按设备像素取整后会被邻行 / 边缘抢走，
    // 样本只有 3 行，一行被抢就报 67% 被盖。露出这么一条本来也点不了，等它滚进来时会按完整样本再量。
    if (scrolls(el) && (ch < STRIP || cw < STRIP) && (ch < raw.bottom - raw.top - 1 || cw < raw.right - raw.left - 1))
      continue;
    const nx = Math.min(24, Math.max(3, Math.ceil(cw / 6)));
    const ny = Math.min(24, Math.max(3, Math.ceil(ch / 6)));
    const natural = scrolls(el);
    let total = 0;
    let counted = 0; // 计入遮挡的样本数
    const thieves = new Map<Element, { n: number; box: R }>();
    const missed: R = { left: 1e9, right: -1e9, top: 1e9, bottom: -1e9 };
    let naturalMiss = 0;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const x = clip.left + ((i + 0.5) / nx) * cw;
        const y = clip.top + ((j + 0.5) / ny) * ch;
        total++;
        const h = document.elementFromPoint(x, y);
        if (owns(h)) continue;
        if (!h || h.contains(el)) continue; // 圆角外露出的祖先背景，不算别人抢
        if (outsideRound(el, raw, x, y)) continue; // 圆角外面本来就不是它的点击区
        const layer = layerOf(h);
        if (natural && ((layer === 'dock' && !atEnd) || layer === 'toast')) {
          naturalMiss++; // 滚动内容暂时在 Dock / toast 下面
          const t = thieves.get(h) ?? { n: 0, box: rect(h) };
          t.n++;
          thieves.set(h, t);
          continue;
        }
        counted++;
        const t = thieves.get(h) ?? { n: 0, box: rect(h) };
        t.n++;
        thieves.set(h, t);
        missed.left = Math.min(missed.left, x - cw / nx / 2);
        missed.right = Math.max(missed.right, x + cw / nx / 2);
        missed.top = Math.min(missed.top, y - ch / ny / 2);
        missed.bottom = Math.max(missed.bottom, y + ch / ny / 2);
      }
    const cover = counted / total;
    const topThief = [...thieves.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    const clippedX = clip.left > raw.left + 0.5 || clip.right < raw.right - 0.5;
    const clippedY = clip.top > raw.top + 0.5 || clip.bottom < raw.bottom - 0.5;
    // 中线探测：从中心向四个方向每 1px 走一步，数连续命中的长度（含 ::before 之类扩出盒子的热区）
    const cx = (clip.left + clip.right) / 2;
    const cy = (clip.top + clip.bottom) / 2;
    const centerOk = owns(document.elementFromPoint(cx, cy));
    let hitW: number | null = null;
    let hitH: number | null = null;
    let hitNote = '';
    if (centerOk) {
      let stopNatural = false;
      const run = (dx: number, dy: number) => {
        let d = 0;
        let stop: Element | null = null;
        while (d < 200) {
          const x = cx + dx * (d + 0.5);
          const y = cy + dy * (d + 0.5);
          if (x < 0 || y < 0 || x >= vw || y >= vh) break;
          const h = document.elementFromPoint(x, y);
          if (!owns(h)) {
            stop = h;
            break;
          }
          d++;
        }
        if (stop && natural && ((layerOf(stop) === 'dock' && !atEnd) || layerOf(stop) === 'toast')) stopNatural = true;
        return d;
      };
      const l = run(-1, 0);
      const r = run(1, 0);
      const t = run(0, -1);
      const b = run(0, 1);
      hitW = l + r;
      hitH = t + b;
      if (stopNatural) hitNote = '被 Dock/toast 暂时遮住的滚动内容，高度不计';
      if (clippedX || stopNatural) hitW = clippedX ? null : hitW;
      if (clippedY || stopNatural) hitH = null;
    }
    hits.push({
      el: desc(el),
      box: [raw.left, raw.top, raw.right - raw.left, raw.bottom - raw.top].map(f1).map(Number) as HitInfo['box'],
      hitW: hitW == null ? null : Math.round(hitW),
      hitH: hitH == null ? null : Math.round(hitH),
      coverage: Math.round((1 - cover) * 100) / 100,
      note: hitNote || undefined,
    });
    if (cover > 0.08 && topThief) {
      const [th, info] = topThief;
      const layer = layerOf(th);
      const kind: IssueKind = layer === 'dock' ? 'dock-covers' : layer === 'toast' ? 'toast-covers' : 'covered';
      const who = layer === 'dock' ? 'Dock' : layer === 'toast' ? 'toast' : desc(th);
      covs.push({ kind, who, whoBox: info.box, el, raw, pct: Math.round(cover * 100), missed });
    } else if (centerOk) {
      if ((hitW != null && hitW < MIN - 0.5) || (hitH != null && hitH < MIN - 0.5)) {
        add(
          'hit-area',
          'error',
          `点击区不足 44×44：${desc(el)} 实际点击区 ${hitW == null ? '—' : Math.round(hitW)}×${hitH == null ? '—' : Math.round(hitH)}（盒子 ${f1(raw.right - raw.left)}×${f1(raw.bottom - raw.top)}，${rs(raw)}）`,
          [box(raw, '点击区不足')],
        );
      }
    } else if (!natural || naturalMiss === 0) {
      add(
        'covered',
        'error',
        `可点元素 ${desc(el)} 的中心点被别的元素盖住（${topThief ? desc(topThief[0]) : '视口外'}）`,
        [box(raw, '被盖元素'), ...(topThief ? [box(topThief[1].box, '遮挡者')] : [])],
      );
    }
    if (naturalMiss > 0 && natural && toastEl && thieves.size) {
      const tt = [...thieves.keys()].find((h) => layerOf(h) === 'toast');
      if (tt)
        add('toast-covers', 'warn', `toast 暂时盖住滚动内容里的 ${desc(el)}（滚动内容，不算缺陷，仅提示）`, [
          box(raw),
          box(rect(toastEl)),
        ]);
    }
  }

  // ---- 规则 2：toast 在视觉上不得盖住固定层里的可交互元素（含点击穿透的 toast） ----
  if (toastEl) {
    const tr = rect(toastEl);
    for (const u of uis) {
      if (inToast(u.el) || u.el.contains(toastEl)) continue;
      const x = inter(tr, u.clip);
      if (!x || x.right - x.left < 3 || x.bottom - x.top < 3) continue;
      if (scrolls(u.el)) continue; // 滚动内容：上面已按 warn 处理
      if (!covs.some((c) => c.el === u.el && c.kind === 'toast-covers')) {
        const area = (x.right - x.left) * (x.bottom - x.top);
        const full = Math.max(1, (u.raw.right - u.raw.left) * (u.raw.bottom - u.raw.top));
        covs.push({
          kind: 'toast-covers',
          who: 'toast',
          whoBox: tr,
          el: u.el,
          raw: u.raw,
          pct: Math.round((area / full) * 100),
          missed: x,
        });
      }
    }
  }
  // 同一个遮挡者盖住的多个元素合并成一条
  const byThief = new Map<string, Cov[]>();
  for (const c of covs) byThief.set(`${c.kind}|${c.who}`, [...(byThief.get(`${c.kind}|${c.who}`) ?? []), c]);
  for (const list of byThief.values()) {
    const c0 = list[0]!;
    const msg =
      list.length === 1
        ? `可点元素 ${desc(c0.el)}（盒子 ${f1(c0.raw.right - c0.raw.left)}×${f1(c0.raw.bottom - c0.raw.top)}）被 ${c0.who} 盖住 ${c0.pct}%，被盖区域 ${rs(c0.missed)}`
        : `${c0.who} 盖住了 ${list.length} 个可点元素：${list.map((c) => `${desc(c.el)}（盖 ${c.pct}%）`).join('、')}；被盖范围 ${rs(
            {
              left: Math.min(...list.map((c) => c.missed.left)),
              right: Math.max(...list.map((c) => c.missed.right)),
              top: Math.min(...list.map((c) => c.missed.top)),
              bottom: Math.max(...list.map((c) => c.missed.bottom)),
            },
          )}`;
    add(c0.kind, 'error', msg, [...list.map((c) => box(c.raw, '被盖元素')), box(c0.whoBox, '遮挡者')]);
  }

  // ---- 文字块（直接文字节点的 Range 矩形，被祖先 overflow 裁掉的部分不算） ----
  interface TX {
    el: Element;
    u: R;
    u0: R;
    /** 用于「超出视口」判断：自己 overflow:hidden（省略号）时只算自己的盒子 */
    edge: R;
    text: string;
    nodes: Text[];
  }
  const texts: TX[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  const range = document.createRange();
  for (let n = walker.nextNode() as Element | null; n; n = walker.nextNode() as Element | null) {
    if (['SCRIPT', 'STYLE', 'OPTION', 'SELECT', 'SVG', 'svg'].includes(n.tagName) || n.closest('svg')) continue;
    const direct = [...n.childNodes].filter((c): c is Text => c.nodeType === 3 && !!c.textContent?.trim());
    if (!direct.length || !inScope(n) || !shown(n)) continue;
    const rects: DOMRect[] = [];
    for (const t of direct) {
      range.selectNodeContents(t);
      rects.push(...[...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5));
    }
    if (!rects.length) continue;
    const u: R = {
      left: Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    const u0: R = { ...u };
    // 字体内容区比字形高，行高紧的两行文字（大号数字上下）矩形会互相蹭到 2~3px；取字形大致范围（上下各收 12%）
    const shrink = (u.bottom - u.top) * 0.12;
    u.top += shrink;
    u.bottom -= shrink;
    let vis = clipOf(n, u);
    const ncs = getComputedStyle(n);
    const nr0 = rect(n);
    const u0e: R =
      ncs.overflowX !== 'visible'
        ? { ...u0, left: Math.max(u0.left, nr0.left), right: Math.min(u0.right, nr0.right) }
        : u0;
    if (vis && (ncs.overflowX !== 'visible' || ncs.overflowY !== 'visible')) {
      const nr = rect(n); // 元素自己 overflow:hidden（省略号）时，超出自身盒子的部分看不见
      vis = inter(vis, {
        left: ncs.overflowX !== 'visible' ? nr.left : -1e9,
        right: ncs.overflowX !== 'visible' ? nr.right : 1e9,
        top: ncs.overflowY !== 'visible' ? nr.top : -1e9,
        bottom: ncs.overflowY !== 'visible' ? nr.bottom : 1e9,
      });
    }
    if (!vis || vis.right - vis.left < 1 || vis.bottom - vis.top < 1) {
      if (escaped(u0e)) escapes.push({ el: n, raw: u0e });
      continue;
    }
    texts.push({
      el: n,
      u: vis,
      u0,
      edge: u0e,
      text: direct
        .map((t) => t.textContent)
        .join('')
        .trim(),
      nodes: direct,
    });
  }
  bump('textBlocks', texts.length);

  // ---- 规则 3：重叠（可交互 + 文字块，两两比较；父子 / 白名单层除外） ----
  interface Item {
    el: Element;
    r: R;
    raw: R;
    ui: boolean;
    text: string;
  }
  const items: Item[] = [
    ...uis.map((u) => ({ el: u.el, r: u.clip, raw: u.raw, ui: true, text: label(u.el) })),
    ...texts.map((t) => ({ el: t.el, r: t.u, raw: t.edge, ui: false, text: t.text.slice(0, 12) })),
  ];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (allowOverlap(a.el) || allowOverlap(b.el)) continue;
      if (
        (a.el.matches('.swipe-del') &&
          dragging(a.el) &&
          swipedRow(b.el) &&
          a.el.closest('.swipe') === b.el.closest('.swipe')) ||
        (b.el.matches('.swipe-del') &&
          dragging(b.el) &&
          swipedRow(a.el) &&
          a.el.closest('.swipe') === b.el.closest('.swipe'))
      )
        continue;
      const la = layerOf(a.el);
      const lb = layerOf(b.el);
      if (la !== lb) {
        // 悬浮层之间的关系：toast 只查可交互元素（规则 2）；Dock 与滚动内容未滚到底时本来就会叠
        if (la === 'toast' || lb === 'toast') continue;
        const other = la === 'dock' ? b.el : a.el;
        if (scrolls(other) && !atEnd) continue;
        if (scrolls(other) && a.ui && b.ui) continue; // 可点元素的 Dock 遮挡由规则 1 报
      }
      const x = inter(a.r, b.r);
      if (!x || x.right - x.left <= 1.5 || x.bottom - x.top <= 1.5) continue;
      const w = x.right - x.left;
      const h = x.bottom - x.top;
      add(
        'overlap',
        'error',
        `${a.ui ? '可点元素' : '文字'} ${desc(a.el)}${a.ui ? '' : `「${a.text}」`} 与 ${b.ui ? '可点元素' : '文字'} ${desc(b.el)}${b.ui ? '' : `「${b.text}」`} 重叠 ${f1(w)}×${f1(h)}（${f1(w * h)} px²），${rs(x)}`,
        [box(a.r, 'A'), box(b.r, 'B')],
      );
    }

  // ---- 规则 4：越界 / 截断 / 横向滚动 / 单字折行 / 安全区 ----
  const de = document.documentElement;
  if (de.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1)
    add(
      'hscroll',
      'error',
      `页面出现横向滚动：scrollWidth ${Math.max(de.scrollWidth, document.body.scrollWidth)} > 视口 ${vw}`,
      [],
    );
  const edgeItems = [...items.map((i) => ({ el: i.el, raw: i.raw })), ...escapes];
  for (const it of edgeItems) {
    const raw = it.raw;
    const hs = it.el.closest('[data-layout-allow-offscreen]');
    // 专门的横向滚动容器（只横向滚、竖向不滚）里的内容允许在视口外；竖向滚动的页面容器不算
    const sx = (() => {
      for (let p: Element | null = it.el.parentElement; p; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (
          (cs.overflowX === 'auto' || cs.overflowX === 'scroll') &&
          (cs.overflowY === 'visible' || cs.overflowY === 'hidden')
        )
          return true;
      }
      return false;
    })();
    if (!hs && !sx && !inToast(it.el) && !swipedRow(it.el) && (raw.left < -0.5 || raw.right > vw + 0.5))
      add('out-of-viewport', 'error', `${desc(it.el)} 超出视口左右：${rs(raw)}（视口宽 ${vw}）`, [box(raw)]);
    if (!hs && !scrolls(it.el)) {
      if ((raw.top < -3 || raw.bottom > vh + 3) && !(dlg && dlg.scrollHeight > dlg.clientHeight))
        add('out-of-viewport', 'error', `${desc(it.el)}（固定层）超出视口上下：${rs(raw)}（视口高 ${vh}）`, [box(raw)]);
    }
  }
  for (const it of items) {
    // 安全区：刘海 / Home 指示条区域里不应放可点元素或文字
    if (!inToast(it.el)) {
      const top = { left: -1e9, right: 1e9, top: -1e9, bottom: o.safe.top - 1 };
      const bot = { left: -1e9, right: 1e9, top: vh - o.safe.bottom + 1, bottom: 1e9 };
      for (const [band, name] of [
        [top, '刘海'],
        [bot, 'Home 指示条'],
      ] as const) {
        const x = inter(it.r, band);
        if (
          x &&
          x.bottom - x.top > 1 &&
          !(scrolls(it.el) && name === 'Home 指示条' && !atEnd) &&
          !(scrolls(it.el) && name === '刘海' && (scroller?.scrollTop ?? 0) > 1)
        )
          add('safe-area', 'error', `${desc(it.el)} 进入${name}区域 ${f1(x.bottom - x.top)}px：${rs(x)}`, [box(it.r)]);
      }
    }
  }
  // 横向可滚动的区域（除非标了 data-layout-allow-overflow）
  for (const el of document.querySelectorAll('body *')) {
    if (!inScope(el) || el.closest('svg') || !shown(el) || el.closest('[data-layout-allow-overflow]')) continue;
    const cs = getComputedStyle(el);
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1)
      add('overflow', 'error', `${desc(el)} 横向可滚动（内容 ${el.scrollWidth} > 容器 ${el.clientWidth}）`, [
        box(rect(el)),
      ]);
  }
  // 文字超出自己的容器 / 被祖先的 overflow:hidden 截断（用文字的真实范围量，不看 scrollWidth，避免透明控件撑大 scrollWidth 误报）
  for (const t of texts) {
    const el = t.el;
    if (el.closest('[data-layout-allow-overflow]')) continue;
    const cs = getComputedStyle(el);
    const clampV = (cs as CSSStyleDeclaration & { webkitLineClamp?: string }).webkitLineClamp;
    const clipsX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
    if (cs.textOverflow === 'ellipsis' && clipsX) {
      if (t.u0.right > rect(el).right + 1) bump('ellipsisTruncated'); // 刻意的单行省略
      continue;
    }
    const er = rect(el);
    if (
      cs.display !== 'inline' &&
      cs.display !== 'contents' &&
      (t.u0.right > er.right + 1 || t.u0.left < er.left - 1)
    ) {
      add(
        'overflow',
        'error',
        `文字 ${desc(el)}「${t.text.slice(0, 12)}」超出自身容器${clipsX ? '并被截断' : ''}：文字 x ${f1(t.u0.left)}–${f1(t.u0.right)}，容器 x ${f1(er.left)}–${f1(er.right)}（超出 ${f1(Math.max(t.u0.right - er.right, er.left - t.u0.left))}px）`,
        [box(er, '容器'), box(t.u0, '文字')],
      );
      continue;
    }
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const acs = getComputedStyle(a);
      const hx = acs.overflowX === 'hidden' || acs.overflowX === 'clip';
      const hy = acs.overflowY === 'hidden' || acs.overflowY === 'clip';
      if (!hx && !hy) continue;
      const ar = rect(a);
      const ex = hx ? Math.max(t.u0.right - ar.right, ar.left - t.u0.left) : 0;
      const ey = hy && !(clampV && clampV !== 'none') ? Math.max(t.u0.bottom - ar.bottom, ar.top - t.u0.top) : 0;
      if (ex > 1 || ey > 1) {
        add(
          'overflow',
          'error',
          `文字 ${desc(el)}「${t.text.slice(0, 12)}」被 ${desc(a)} 截断：文字 ${rs(t.u0)}，容器 ${rs(ar)}`,
          [box(ar, '容器'), box(t.u0, '文字')],
        );
        break;
      }
    }
  }
  // 单字折行：逐字按 top 分行
  for (const t of texts) {
    const cs = getComputedStyle(t.el);
    if (cs.whiteSpace === 'nowrap' || t.text.length > 400) continue;
    const fs = parseFloat(cs.fontSize) || 14;
    const lines: { top: number; n: number; chars: string }[] = [];
    for (const n of t.nodes) {
      const s = n.textContent ?? '';
      for (let k = 0; k < s.length; k++) {
        if (!s[k]!.trim()) continue;
        range.setStart(n, k);
        range.setEnd(n, k + 1);
        const r = range.getClientRects()[0];
        if (!r || r.width < 0.5) continue;
        let L = lines.find((l) => Math.abs(l.top - r.top) < fs * 0.5);
        if (!L) lines.push((L = { top: r.top, n: 0, chars: '' }));
        L.n++;
        L.chars += s[k];
      }
    }
    if (lines.length < 2) continue;
    lines.sort((p, q) => p.top - q.top);
    const total = lines.reduce((p, l) => p + l.n, 0);
    const last = lines[lines.length - 1]!;
    if (total <= 8)
      add(
        'short-text-wrapped',
        'error',
        `短文字折成 ${lines.length} 行：${desc(t.el)}「${lines.map((l) => l.chars).join(' / ')}」`,
        [box(t.u)],
      );
    else if (last.n === 1)
      add('orphan-char', 'error', `${desc(t.el)} 末行只剩 1 个字：${lines.map((l) => l.chars.slice(-6)).join(' / ')}`, [
        box(t.u),
      ]);
    else bump('multiLineText');
  }

  // ---- 规则 6：流水行副标题（明细 / 下钻共用的 TxRow）单行 ----
  // 副标题 = 分类名（.s-n）+ 渠道 + 时间（.s-r）。PM 口径：副标题折成多行就算失败。
  //  ① .s 整体只占一行；② 分类名单行，放不下时必须是「nowrap + overflow:hidden + text-overflow:ellipsis」的省略，不是折行；
  //  ③ 渠道 / 时间（.s-r）与金额（.a）单行、不被截断，且金额不压到文字列。
  const lineTops = (el: Element) => {
    const tops: number[] = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const s = n.textContent ?? '';
      for (let k = 0; k < s.length; k++) {
        if (!s[k]!.trim()) continue;
        range.setStart(n, k);
        range.setEnd(n, k + 1);
        const r = range.getClientRects()[0];
        if (!r || r.width < 0.5) continue;
        if (!tops.some((t) => Math.abs(t - r.top) < 3)) tops.push(r.top);
      }
    }
    return tops.length;
  };
  for (const row of document.querySelectorAll('[data-testid="tx-row"]')) {
    if (!inScope(row) || !shown(row)) continue;
    const sub = row.querySelector<HTMLElement>('.s');
    if (!sub) continue;
    bump('subtitleRows');
    const nm = sub.querySelector<HTMLElement>('.s-n');
    const rest = sub.querySelector<HTMLElement>('.s-r');
    const amt = row.querySelector<HTMLElement>('.a');
    const main = row.querySelector<HTMLElement>('.m');
    const text = (sub.textContent ?? '').replace(/\s+/g, ' ').trim();
    const nLines = lineTops(sub);
    if (nLines !== 1) {
      add('subtitle', 'error', `${desc(row)} 副标题折成 ${nLines} 行：「${text}」`, [box(rect(sub), '副标题')]);
      continue;
    }
    if (!nm || !rest) {
      // 旧结构（未拆 .s-n / .s-r）：已通过上面的「单行」检查，只再查整条没被截
      if (sub.scrollWidth > sub.clientWidth + 0.5)
        add('subtitle', 'error', desc(row) + ' 副标题被截断（未拆分结构，无省略号）：「' + text + '」', [
          box(rect(sub), '副标题'),
        ]);
    } else {
      const cn = getComputedStyle(nm);
      if (nm.scrollWidth > nm.clientWidth + 0.5) {
        bump('subtitleEllipsis');
        if (cn.textOverflow !== 'ellipsis' || cn.overflowX === 'visible' || cn.whiteSpace !== 'nowrap')
          add(
            'subtitle',
            'error',
            desc(row) +
              ' 分类名放不下时没有用省略号（text-overflow:' +
              cn.textOverflow +
              ' / overflow-x:' +
              cn.overflowX +
              ' / white-space:' +
              cn.whiteSpace +
              '）',
            [box(rect(nm), '分类名')],
          );
      }
      // 名字被挤得只剩省略号：规则只要求「省略而不是折行」，所以只进报告（warn）不算失败；PM 要更严时把它改成 error
      if (nm.clientWidth < 12)
        add(
          'subtitle',
          'warn',
          desc(row) + ' 分类名只剩 ' + f1(nm.clientWidth) + 'px，几乎看不见：「' + nm.textContent + '」',
          [box(rect(nm), '分类名')],
        );
      const rr = rect(rest);
      const sr = rect(sub);
      if (rest.scrollWidth > rest.clientWidth + 0.5 || rr.right > sr.right + 0.5)
        add(
          'subtitle',
          'error',
          desc(row) +
            ' 渠道 / 时间被截断：「' +
            rest.textContent?.trim() +
            '」右缘 ' +
            f1(rr.right) +
            ' > 副标题右缘 ' +
            f1(sr.right),
          [box(rr, '渠道+时间'), box(sr, '副标题')],
        );
    }
    if (amt) {
      const ar = rect(amt);
      const lines = lineTops(amt);
      if (lines !== 1)
        add('subtitle', 'error', `${desc(row)} 金额折成 ${lines} 行：「${amt.textContent}」`, [box(ar, '金额')]);
      if (amt.scrollWidth > amt.clientWidth + 0.5 || ar.right > vw + 0.5 || ar.left < -0.5)
        add('subtitle', 'error', `${desc(row)} 金额被截断或出屏：「${amt.textContent}」 ${rs(ar)}`, [box(ar, '金额')]);
      if (main && rect(main).right > ar.left + 0.5)
        add('subtitle', 'error', `${desc(row)} 文字列（右缘 ${f1(rect(main).right)}）压到金额（左缘 ${f1(ar.left)}）`, [
          box(rect(main), '文字列'),
          box(ar, '金额'),
        ]);
    }
  }

  // ---- 规则 5：对齐 ----
  for (const g of o.align) {
    const tol = g.tol ?? 1;
    const els = [...document.querySelectorAll(g.selector)].filter((el) => {
      if (!inScope(el) || !shown(el) || swipedRow(el)) return false;
      const r = rect(el);
      const c = clipOf(el, r);
      if (!c) return false;
      // 被滚动区 / 视口裁掉一部分时，对应方向的边不可信
      const cl = c.left > r.left + 0.5 || c.right < r.right - 0.5;
      const ct = c.top > r.top + 0.5 || c.bottom < r.bottom - 0.5;
      if (
        (['left', 'right', 'cx', 'w'].includes(g.edge) && cl) ||
        (['top', 'bottom', 'cy', 'h'].includes(g.edge) && ct)
      )
        return false;
      return true;
    });
    const groups = new Map<Element | Document, Element[]>();
    for (const el of els) {
      const key = g.within ? (el.closest(g.within) ?? document) : document;
      groups.set(key, [...(groups.get(key) ?? []), el]);
    }
    const val = (el: Element) => {
      const r = rect(el);
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2,
        w: r.right - r.left,
        h: r.bottom - r.top,
      }[g.edge];
    };
    for (const list of groups.values()) {
      const clusters: Element[][] = [];
      if (g.cluster === 'all') clusters.push(list);
      else
        for (const el of list) {
          const r = rect(el);
          const c = g.cluster === 'row' ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2;
          const hit = clusters.find((cl) => {
            const q = rect(cl[0]!);
            const qc = g.cluster === 'row' ? (q.top + q.bottom) / 2 : (q.left + q.right) / 2;
            return Math.abs(qc - c) < 6;
          });
          if (hit) hit.push(el);
          else clusters.push([el]);
        }
      for (const cl of clusters) {
        if (cl.length < 2) continue;
        bump('alignChecked');
        const vs = cl.map(val);
        const sorted = [...vs].sort((a, b) => a - b);
        const med = sorted[Math.floor(sorted.length / 2)]!;
        const bad = cl.filter((_, i) => Math.abs(vs[i]! - med) > tol);
        if (!bad.length) continue;
        add(
          'align',
          'error',
          `${g.name} 不齐（${g.edge}，容差 ${tol}px）：${bad
            .slice(0, 3)
            .map((el) => `${desc(el)} = ${f1(val(el))}`)
            .join('；')}，同组基准 ${f1(med)}（共 ${cl.length} 个）`,
          bad.map((el) => box(rect(el), '偏离')),
        );
      }
    }
  }

  return { issues, hits, stats, viewport: { w: vw, h: vh } };
}

// ---------- Node 侧 ----------
/** 等字体加载完、入场动画（有限次）结束，再等两帧 */
export async function settle(page: Page, maxMs = 3000) {
  await page.evaluate(async (limit) => {
    await document.fonts.ready;
    const running = () =>
      document.getAnimations().filter((a) => {
        const end = a.effect?.getComputedTiming().endTime;
        return a.playState !== 'finished' && a.playState !== 'idle' && typeof end === 'number' && Number.isFinite(end);
      });
    const t0 = performance.now();
    while (running().length && performance.now() - t0 < limit) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, maxMs);
}

export async function auditLayout(page: Page, opts: LayoutOptions = {}): Promise<AuditResult> {
  await settle(page);
  const align = [...(opts.noDefaultAlign ? [] : DEFAULT_ALIGN), ...(opts.align ?? [])];
  const run = () =>
    page.evaluate(pageAudit, { safe: opts.safe ?? { top: 0, bottom: 0 }, align, skip: opts.skip ?? [] });
  const first = await run();
  const scroll = await page.evaluate(() => {
    const s =
      [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
        (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
      ) ?? null;
    const busy = document.querySelector('[role="dialog"], [role="alertdialog"], [data-testid="toast"]');
    return s && !busy ? { top: s.scrollTop, max: s.scrollHeight - s.clientHeight, h: s.clientHeight } : null;
  });
  if (opts.sweep === false || !scroll || scroll.max < 2) return first;
  // 滚动扫描：每步 0.8 屏，最后一步到底；合并去重（坐标不同的同一问题只留第一次）
  const merged: AuditResult = { ...first, issues: [...first.issues], hits: [...first.hits], stats: { ...first.stats } };
  const seen = new Set(first.issues.map((i) => `${i.kind}|${i.message.replace(/[\d.]+/g, 'N')}`));
  const positions: number[] = [];
  for (let y = scroll.h * 0.8; y < scroll.max; y += scroll.h * 0.8) positions.push(Math.round(y));
  positions.push(Math.round(scroll.max));
  for (const y of positions) {
    if (Math.abs(y - scroll.top) < 2) continue;
    await page.evaluate((v) => {
      const s =
        [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
          (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
        ) ?? null;
      if (s) s.scrollTop = v;
    }, y);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const r = await run();
    for (const i of r.issues) {
      const key = `${i.kind}|${i.message.replace(/[\d.]+/g, 'N')}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.issues.push(i);
      }
    }
    merged.hits.push(...r.hits);
    for (const [k, v] of Object.entries(r.stats)) merged.stats[k] = (merged.stats[k] ?? 0) + v;
    merged.stats.sweepSteps = (merged.stats.sweepSteps ?? 0) + 1;
  }
  await page.evaluate((v) => {
    const s =
      [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
        (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
      ) ?? null;
    if (s) s.scrollTop = v;
  }, scroll.top);
  return merged;
}

/** 在页面上叠一层高亮框并截图（视口大小），截完立刻移除 */
export async function annotatedShot(page: Page, groups: { issues: Issue[]; color: string }[]): Promise<Buffer> {
  await page.evaluate((gs) => {
    const root = document.createElement('div');
    root.id = '__layout-overlay';
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    let n = 0;
    for (const g of gs)
      for (const is of g.issues) {
        n++;
        for (const b of is.boxes) {
          const d = document.createElement('div');
          d.style.cssText = `position:fixed;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;border:2px solid ${g.color};background:${g.color}22;box-sizing:border-box`;
          const tag = document.createElement('span');
          tag.textContent = `${n}${b.label ? ' ' + b.label : ''}`;
          tag.style.cssText = `position:absolute;left:-2px;top:-16px;font:700 11px/14px sans-serif;color:#fff;background:${g.color};padding:0 3px;white-space:nowrap`;
          if (b.y < 18) tag.style.top = '0px';
          d.appendChild(tag);
          root.appendChild(d);
        }
      }
    document.body.appendChild(root);
  }, groups);
  try {
    return await page.screenshot({ animations: 'allow' });
  } finally {
    await page.evaluate(() => document.getElementById('__layout-overlay')?.remove());
  }
}

export function formatReport(
  label: string,
  errors: Issue[],
  known: Issue[],
  warns: Issue[],
  extra: string[] = [],
): string {
  const lines = [`布局检查：${label}`];
  let n = 0;
  const sect = (title: string, list: Issue[]) => {
    if (!list.length) return;
    lines.push(`── ${title}（${list.length}）`);
    for (const i of list) lines.push(`  ${++n}. [${i.kind}] ${i.message}`);
  };
  sect('失败', errors);
  sect('已知问题（已登记，不让用例失败）', known);
  sect('提示（不算失败）', warns);
  lines.push(...extra);
  return lines.join('\n');
}

/**
 * 跑一次检查并按结果处理：
 * - 有未登记的 error → 附带标注截图 + JSON，抛出可读报告让用例失败
 * - 已登记（known）的问题必须仍然出现；消失了说明已修好，用例失败提醒移除条目
 */
export async function expectLayoutClean(
  page: Page,
  info: TestInfo,
  label: string,
  opts: LayoutOptions = {},
): Promise<AuditResult> {
  const res = await auditLayout(page, opts);
  const device = info.project.name;
  const errors: Issue[] = [];
  const knownHit: Issue[] = [];
  const used = new Set<KnownIssue>();
  for (const is of res.issues.filter((i) => i.level === 'error')) {
    const k = (opts.known ?? []).find(
      (q) => q.kind === is.kind && new RegExp(q.match).test(is.message) && (!q.devices || q.devices.includes(device)),
    );
    if (k) {
      used.add(k);
      knownHit.push(is);
    } else errors.push(is);
  }
  const stale = (opts.known ?? []).filter((q) => (!q.devices || q.devices.includes(device)) && !used.has(q));
  const warns = res.issues.filter((i) => i.level === 'warn');
  const extra = stale.map(
    (q) => `已登记的已知问题没有再出现（可能已修好）：[${q.kind}] /${q.match}/（${q.reason}）→ 请从 known 里移除这条`,
  );
  const failing = errors.length > 0 || stale.length > 0;
  const tag = `${device}-${label}`.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_');
  // 覆盖证据：每个状态都落一份统计（量了多少可点元素 / 文字块 / 对齐组），证明检查真的跑了
  fs.mkdirSync(path.join(EVIDENCE_DIR, 'coverage'), { recursive: true });
  fs.writeFileSync(
    path.join(EVIDENCE_DIR, 'coverage', `${tag}.json`),
    JSON.stringify(
      { label, device, viewport: res.viewport, stats: res.stats, hits: res.hits, issues: res.issues.length },
      null,
      1,
    ),
  );
  if (errors.length || knownHit.length || warns.length || stale.length) {
    const report = formatReport(
      `${label} @ ${device}（视口 ${res.viewport.w}×${res.viewport.h}）`,
      errors,
      knownHit,
      warns,
      extra,
    );
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    fs.writeFileSync(path.join(EVIDENCE_DIR, `${tag}.txt`), report);
    await info.attach(`layout-report-${tag}.txt`, { body: report, contentType: 'text/plain' });
    if (errors.length || knownHit.length) {
      const png = await annotatedShot(page, [
        { issues: errors, color: '#e11d48' },
        { issues: knownHit, color: '#f59e0b' },
      ]);
      fs.writeFileSync(path.join(EVIDENCE_DIR, `${tag}.png`), png);
      await info.attach(`layout-${tag}.png`, { body: png, contentType: 'image/png' });
    }
    const json = JSON.stringify(res, null, 1);
    fs.writeFileSync(path.join(EVIDENCE_DIR, `${tag}.json`), json);
    await info.attach(`layout-${tag}.json`, { body: json, contentType: 'application/json' });
    if (failing) throw new Error(report);
  }
  expect(failing).toBe(false);
  return res;
}
