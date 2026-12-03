/**
 * 统计页古风环形图预览（仅设计稿）。三套画法共用数据与无障碍结构，只用 SVG/CSS。
 * 宋体只用于子集里有的字（金额、百分比、「支出 / 收入 / 统计」、印章字）；方向名用 sans。
 */
(function (global) {
  const CATS = [
    ['居住', '居', 280000],
    ['餐饮', '餐', 164250],
    ['购物', '购', 98600],
    ['娱乐', '乐', 42800],
    ['日用', '日', 35680],
    ['交通', '行', 23400],
    ['订阅', '订', 10500],
  ];
  const SINGLE = [['工资', '薪', 1200000]];
  const STYLES = {
    current: {
      colors: ['#B3261E', '#1E1B16', '#8C5A2B', '#3E6A7A', '#C59A2E', '#5E7D57', '#8A8273', '#C9BFA8'],
      strokeLight: true,
    },
    tongqian: {
      colors: ['#B3261E', '#1E1B16', '#8C5A2B', '#3E6A7A', '#C59A2E', '#5E7D57', '#8A8273', '#C9BFA8'],
      strokeLight: true,
    },
    yinni: {
      // 矿物色：藤黄、石绿加深，保证图形块对纸面 ≥ 3:1；藤黄现 4.39，仍加墨线以求稳
      colors: ['#B3261E', '#1E1B16', '#8C5A2B', '#2C5868', '#8F6A14', '#3D5F3A', '#3A4F6A', '#C9BFA8'],
      names: ['朱砂', '墨', '赭石', '石青', '藤黄', '石绿', '花青', '蛤粉'],
      strokeLight: true,
    },
    quandian: {
      colors: ['#B3261E', '#1E1B16', '#8C5A2B', '#3E6A7A', '#8F6A14', '#3D5F3A', '#2D5B57', '#C9BFA8'],
      strokeLight: false,
    },
  };

  const yuan = (c) =>
    (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (n, t) => ((n / t) * 100).toFixed(1).replace(/\.0$/, '') + '%';
  const TAU = Math.PI * 2;
  const polar = (cx, cy, r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const hexRgb = (hex) => {
    const h = hex.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const mix = (hex, t, paper = [246, 241, 228]) => {
    const rgb = hexRgb(hex);
    const out = rgb.map((c, i) => Math.round(c * (1 - t) + paper[i] * t));
    return '#' + out.map((n) => n.toString(16).padStart(2, '0')).join('');
  };
  const needStroke = (hex) => {
    const p = [246, 241, 228];
    const h = hex.replace('#', '');
    const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    const lin = (c) => {
      c /= 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const [l1, l2] = [L(rgb), L(p)].sort((a, b) => b - a);
    return (l1 + 0.05) / (l2 + 0.05) < 3;
  };

  function sector(cx, cy, r0, r1, a0, a1) {
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (r, a) => polar(cx, cy, r, a).map((n) => n.toFixed(2)).join(' ');
    return `M${p(r1, a0)}A${r1} ${r1} 0 ${large} 1 ${p(r1, a1)}L${p(r0, a1)}A${r0} ${r0} 0 ${large} 0 ${p(r0, a0)}Z`;
  }

  function patterns(id, colors) {
    const hatches = [
      '', // 0 实底
      `<pattern id="${id}-p1" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#F6F1E4" stroke-width="1.2" opacity=".55"/></pattern>`,
      `<pattern id="${id}-p2" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.15" fill="#F6F1E4" opacity=".7"/></pattern>`,
      `<pattern id="${id}-p3" width="6" height="6" patternUnits="userSpaceOnUse"><line x1="0" y1="3" x2="6" y2="3" stroke="#F6F1E4" stroke-width="1.15" opacity=".55"/></pattern>`,
      `<pattern id="${id}-p4" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0M-2 2L2 -2M6 10L10 6" stroke="#F6F1E4" stroke-width="1.1" opacity=".5"/></pattern>`,
      `<pattern id="${id}-p5" width="6" height="6" patternUnits="userSpaceOnUse"><line x1="3" y1="0" x2="3" y2="6" stroke="#F6F1E4" stroke-width="1.2" opacity=".55"/></pattern>`,
      `<pattern id="${id}-p6" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M1 1h2v2h-2zM5 5h2v2h-2z" fill="#F6F1E4" opacity=".6"/></pattern>`,
    ];
    return hatches.join('');
  }

  function grainFilter(id, kind) {
    if (kind === 'yinni') {
      return `<filter id="${id}-grain" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3" result="n"/>
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .28 0" result="g"/>
        <feComposite in="g" in2="SourceGraphic" operator="in" result="c"/>
        <feBlend in="SourceGraphic" in2="c" mode="multiply"/>
      </filter>
      <filter id="${id}-rough" x="-4%" y="-4%" width="108%" height="108%">
        <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" result="t"/>
        <feDisplacementMap in="SourceGraphic" in2="t" scale="1.4" xChannelSelector="R" yChannelSelector="G"/>
      </filter>`;
    }
    if (kind === 'tongqian') {
      return `<filter id="${id}-metal" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency=".04" numOctaves="2" result="n"/>
        <feColorMatrix in="n" values="0 0 0 0 .62  0 0 0 0 .48  0 0 0 0 .28  0 0 0 .18 0" result="g"/>
        <feBlend in="SourceGraphic" in2="g" mode="overlay"/>
      </filter>`;
    }
    return '';
  }

  function svgText(cls, x, y, size, text, extra = '', sans = false) {
    const ff = sans
      ? '-apple-system, BlinkMacSystemFont, PingFang SC, Noto Sans CJK SC, sans-serif'
      : 'JZ Serif, Songti SC, STSong, Noto Serif CJK SC, serif';
    const w = sans ? 500 : 700;
    return `<text class="${cls}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="${ff}" font-weight="${w}" font-size="${size}" fill="currentColor" writing-mode="lr" style="writing-mode:horizontal-tb;direction:ltr;letter-spacing:0"${extra}>${text}</text>`;
  }

  function legendHtml(rows, colors, selected, mineral) {
    const tot = rows.reduce((s, x) => s + x[2], 0);
    return rows
      .map((c, i) => {
        const on = i === selected;
        const min = mineral && mineral[i] ? ` title="${mineral[i]}"` : '';
        return `<li><button type="button" data-i="${i}" aria-pressed="${on}"${min}>
          <span class="chip" style="--c:${colors[i]}" data-p="${i % 7}"></span>
          <span class="ln">${c[0]}</span>
          <span class="lp num">${pct(c[2], tot)}</span>
        </button></li>`;
      })
      .join('');
  }

  function draw(el, opts) {
    const kind = opts.kind;
    const rows = opts.rows;
    const selected = opts.selected;
    const cfg = STYLES[kind];
    const colors = cfg.colors;
    const total = rows.reduce((s, c) => s + c[2], 0);
    const id = el.id || 'g' + Math.random().toString(36).slice(2, 7);
    const cx = 100,
      cy = 100;
    const isSingle = rows.length === 1;
    const top3 = rows
      .slice(0, 3)
      .map((c) => `${c[0]} ${pct(c[2], total)}`)
      .join('，');
    const label = opts.centerLabel || '支出';

    // geometry
    let r1, r0, rim;
    if (kind === 'tongqian') {
      rim = 97;
      r1 = 90;
      r0 = 62;
    } else if (kind === 'yinni') {
      r1 = 88;
      r0 = 58;
    } else {
      r1 = 86;
      r0 = 58;
    }

    const parts = [];
    let acc = 0;
    const angles = rows.map((c) => {
      const a0 = (acc / total) * TAU;
      acc += c[2];
      const a1 = (acc / total) * TAU;
      return { a0, a1, mid: (a0 + a1) / 2, share: c[2] / total };
    });

    let svg = `<svg viewBox="0 0 200 200" role="img" aria-label="${label} ${yuan(total)} 元。${top3}${rows.length > 3 ? '等' : ''}">
      <defs>${patterns(id, colors)}${grainFilter(id, kind)}</defs>`;

    if (kind === 'tongqian') {
      // 外廓：双线圆郭 + 浅齿边 + 四出短纹（克制，不抢扇区）
      svg += `<g class="coin-rim" filter="url(#${id}-metal)">
        <circle cx="${cx}" cy="${cy}" r="${rim}" fill="#C4A36A" stroke="#5A3E22" stroke-width="1.25"/>
        <circle cx="${cx}" cy="${cy}" r="94.2" fill="none" stroke="#E8D5A8" stroke-width="1"/>
        <circle cx="${cx}" cy="${cy}" r="92.6" fill="none" stroke="#5A3E22" stroke-width=".7" opacity=".7"/>`;
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * TAU;
        const [x1, y1] = polar(cx, cy, 96.2, a);
        const [x2, y2] = polar(cx, cy, 94.6, a);
        svg += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#5A3E22" stroke-width=".55" opacity=".55"/>`;
      }
      [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].forEach((a) => {
        const [x1, y1] = polar(cx, cy, 91.6, a);
        const [x2, y2] = polar(cx, cy, 88.8, a);
        svg += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#5A3E22" stroke-width="1.4" stroke-linecap="round"/>`;
      });
      svg += `</g>`;
    }

    if (kind === 'yinni') {
      svg += `<circle cx="${cx}" cy="${cy}" r="${r1 + 4.5}" fill="none" stroke="var(--ink)" stroke-width="1.35"/>
              <circle cx="${cx}" cy="${cy}" r="${r1 + 2.2}" fill="none" stroke="var(--ink)" stroke-width=".65" opacity=".45"/>
              <circle cx="${cx}" cy="${cy}" r="${r0 - 4.5}" fill="none" stroke="var(--ink)" stroke-width="1.35"/>
              <circle cx="${cx}" cy="${cy}" r="${r0 - 2.2}" fill="none" stroke="var(--ink)" stroke-width=".65" opacity=".45"/>`;
    }
    if (kind === 'quandian') {
      svg += `<circle cx="${cx}" cy="${cy}" r="${r1 + 3}" fill="none" stroke="var(--ink)" stroke-width="1.35"/>
              <circle cx="${cx}" cy="${cy}" r="${r0 - 3}" fill="none" stroke="var(--ink)" stroke-width="1.35"/>`;
    }

    const sliceGroup = kind === 'yinni' ? ` filter="url(#${id}-rough)"` : '';
    svg += `<g class="slices"${sliceGroup}>`;
    if (isSingle) {
      const mid = (r0 + r1) / 2;
      const sw = r1 - r0;
      const c = colors[0];
      if (kind === 'quandian') {
        svg += `<circle cx="${cx}" cy="${cy}" r="${mid}" fill="none" stroke="${mix(c, 0.45)}" stroke-width="${sw}"/>`;
      } else {
        svg += `<circle class="sl on" data-i="0" cx="${cx}" cy="${cy}" r="${mid}" fill="none" stroke="${c}" stroke-width="${sw}"/>`;
        svg += `<circle cx="${cx}" cy="${cy}" r="${mid}" fill="none" stroke="url(#${id}-p1)" stroke-width="${sw}" opacity=".85" style="pointer-events:none"/>`;
      }
    } else {
      angles.forEach((an, i) => {
        const on = i === selected;
        const gap = kind === 'quandian' ? 0.012 : 0.018;
        const a0 = an.a0 + gap;
        const a1 = an.a1 - gap;
        const [dx, dy] = on ? polar(0, 0, 4, an.mid) : [0, 0];
        const d = sector(cx, cy, r0, r1, a0, Math.max(a1, a0 + 0.04));
        const light = needStroke(colors[i]) || cfg.strokeLight && (i === 4 || i === 7);
        const edge = kind === 'quandian' ? 'none' : light ? 'var(--ink-2)' : 'var(--paper-hi)';
        const sw = kind === 'quandian' ? 0 : on ? 1.5 : light ? 1 : 1.2;
        const sc = on && kind !== 'quandian' ? 'var(--ink)' : edge;
        const fill = kind === 'quandian' ? mix(colors[i], on ? 0.28 : 0.58) : colors[i];
        const fillOp = 1;
        const grain = kind === 'yinni' ? ` filter="url(#${id}-grain)"` : '';
        svg += `<g class="sl${on ? ' on' : ''}" data-i="${i}" transform="translate(${dx.toFixed(2)} ${dy.toFixed(2)})" style="cursor:pointer">
          <path d="${d}" fill="${fill}" fill-opacity="${fillOp}" stroke="${sc}" stroke-width="${sw}"${grain}/>
          ${kind === 'quandian' ? '' : `<path d="${d}" fill="url(#${id}-p${i % 7})" opacity=".9" style="pointer-events:none"/>`}
        </g>`;
      });
    }
    svg += `</g>`;

    if (kind === 'quandian' && !isSingle) {
      // 每段中点一颗朱圈（圈点在条目上，不在缝上，小分类也不会两圈粘连）
      const midR = (r0 + r1) / 2;
      angles.forEach((an, i) => {
        const [x, y] = polar(cx, cy, midR, an.mid);
        const on = i === selected;
        svg += `<circle class="qd" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${on ? 5 : 3.2}" fill="var(--paper-hi)" stroke="var(--zhu)" stroke-width="${on ? 1.7 : 1.35}"/>`;
        if (on) {
          const [x2, y2] = polar(cx, cy, r1 + 7, an.mid);
          svg += `<line x1="${x.toFixed(2)}" y1="${y.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="var(--zhu)" stroke-width="1.2"/>
                  <circle cx="${x2.toFixed(2)}" cy="${y2.toFixed(2)}" r="2.1" fill="var(--zhu)"/>`;
        }
      });
    } else if (kind === 'quandian' && isSingle) {
      const [x, y] = polar(cx, cy, (r0 + r1) / 2, 0);
      svg += `<circle class="qd-on" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="5.2" fill="var(--paper-hi)" stroke="var(--zhu)" stroke-width="1.6"/>`;
    }

    if (kind === 'tongqian') {
      // 内方孔：略圆角的方穿，双线；孔内是纸色，四缘放「支出记账」（皆在宋体子集内）
      const s = 22,
        rr = 3.2;
      const sq = (k) =>
        `M${cx - k},${cy - k + rr}v${2 * k - 2 * rr}a${rr} ${rr} 0 0 0 ${rr} ${rr}h${2 * k - 2 * rr}a${rr} ${rr} 0 0 0 ${rr}-${rr}v-${2 * k - 2 * rr}a${rr} ${rr} 0 0 0-${rr}-${rr}h-${2 * k - 2 * rr}a${rr} ${rr} 0 0 0-${rr} ${rr}z`;
      svg += `<path d="${sq(s + 2.2)}" fill="var(--paper)" stroke="#5A3E22" stroke-width="1.6"/>
              <path d="${sq(s)}" fill="var(--paper)" stroke="#C4A36A" stroke-width="1"/>
              <path d="${sq(s - 1.4)}" fill="var(--paper-hi)" stroke="#5A3E22" stroke-width=".7"/>`;
      const charR = 41;
      const chars = [
        ['支', 0],
        ['出', Math.PI],
        ['记', Math.PI / 2],
        ['账', (3 * Math.PI) / 2],
      ];
      chars.forEach(([ch, a]) => {
        const [x, y] = polar(cx, cy, charR, a);
        svg += svgText('coin-ch', x.toFixed(2), y.toFixed(2), 14, ch, ' fill="#5A3E22"');
      });
    }

    if (kind !== 'tongqian') {
      const picked = selected != null && rows[selected] ? rows[selected] : null;
      const lb = picked ? picked[0] : label;
      const val = picked ? pct(picked[2], total) : '¥' + yuan(total);
      const sz = !picked && val.length > 9 ? 15 : 18;
      svg += `<foreignObject x="${cx - 52}" y="${cy - 32}" width="104" height="64">
        <div xmlns="http://www.w3.org/1999/xhtml" class="ctr-fo">
          <div class="ctr-lb">${lb}</div>
          <div class="ctr-v" style="font-size:${sz}px">${val}</div>
        </div>
      </foreignObject>`;
    }
    svg += `</svg>`;

    const mineral = kind === 'yinni' ? cfg.names : null;
    const host = el;
    const svgBox = host.querySelector('.donut');
    const legend = host.querySelector('.legend');
    const caption = host.querySelector('.coin-cap');
    svgBox.innerHTML = svg;
    if (legend) legend.innerHTML = legendHtml(rows, colors, selected, mineral);
    if (caption) {
      const picked = selected != null && rows[selected] ? rows[selected] : null;
      caption.innerHTML = picked
        ? `<span class="lb">${picked[0]}</span><span class="v num">${pct(picked[2], total)}</span>`
        : `<span class="lb">${label}</span><span class="v num">¥${yuan(total)}</span>`;
    }
    if (legend) {
      legend.onclick = (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const i = Number(btn.dataset.i);
        draw(host, { ...opts, selected: opts.selected === i ? null : i });
      };
    }
    svgBox.querySelectorAll('[data-i], circle.sl').forEach((node) => {
      node.addEventListener('click', () => {
        const idx = isSingle ? 0 : Number(node.getAttribute('data-i') ?? 0);
        draw(host, { ...opts, selected: opts.selected === idx ? null : idx });
      });
    });
  }

  global.PiePreview = { CATS, SINGLE, yuan, pct, draw };
})(window);
