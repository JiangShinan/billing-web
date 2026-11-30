/* 简单 SVG 图表工具（样稿用） */
window.donut = ({ data, colors, size = 180, stroke = 26, gap = 1.2, bg = 'transparent', round = false }) => {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, total = data.reduce((s, d) => s + d[1], 0);
  let off = 0;
  const segs = data.map(([k, v], i) => {
    const len = v / total * c, g = Math.min(gap, len / 2);
    const s = `<circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${colors[i]}" stroke-width="${stroke}" stroke-dasharray="${Math.max(len - g, 0.1)} ${c}" stroke-dashoffset="${-off}" ${round ? 'stroke-linecap="round"' : ''}/>`;
    off += len; return s;
  }).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform:rotate(-90deg)"><circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${bg}" stroke-width="${stroke}"/>${segs}</svg>`;
};
/* 按日柱状：values 长度 n，total 天数 days */
window.bars = ({ values, days, w = 342, h = 110, color, todayColor, emptyColor, avg, avgColor, radius = 1, gapRatio = .35 }) => {
  const max = Math.max(...values) * 1.08, bw = w / days, inner = bw * (1 - gapRatio);
  let out = '';
  for (let i = 0; i < days; i++) {
    const x = i * bw + (bw - inner) / 2;
    if (i < values.length) {
      const bh = Math.max(values[i] / max * h, 2);
      out += `<rect x="${x.toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${inner.toFixed(1)}" height="${bh.toFixed(1)}" rx="${radius}" fill="${i === values.length - 1 ? todayColor : color}"/>`;
    } else out += `<rect x="${x.toFixed(1)}" y="${h - 2}" width="${inner.toFixed(1)}" height="2" rx="1" fill="${emptyColor}"/>`;
  }
  if (avg) { const y = (h - avg / max * h).toFixed(1); out += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" stroke="${avgColor}" stroke-width="1" stroke-dasharray="3 3"/>`; }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${out}</svg>`;
};
