/* 示例数据（全部为虚构，仅用于样稿） */
window.D = (() => {
  const cats = {
    food:  { name: '餐饮', glyph: '餐', icon: 'utensils',     ios: '#FF9500' },
    shop:  { name: '购物', glyph: '购', icon: 'shopping-bag', ios: '#FF2D55' },
    home:  { name: '居住', glyph: '居', icon: 'house',        ios: '#5856D6' },
    trans: { name: '交通', glyph: '行', icon: 'bus',          ios: '#007AFF' },
    fun:   { name: '娱乐', glyph: '乐', icon: 'gamepad-2',    ios: '#AF52DE' },
    med:   { name: '医疗', glyph: '医', icon: 'heart-pulse',  ios: '#FF3B30' },
    gift:  { name: '人情', glyph: '礼', icon: 'gift',         ios: '#34C759' },
    other: { name: '其他', glyph: '杂', icon: 'circle-ellipsis', ios: '#8E8E93' },
    salary:{ name: '工资', glyph: '薪', icon: 'banknote',     ios: '#34C759' },
  };
  const byCat = [
    ['food', 1182.50], ['shop', 642.00], ['home', 560.00], ['trans', 318.60],
    ['fun', 286.00], ['med', 128.00], ['gift', 100.00], ['other', 69.30],
  ];
  const expense = byCat.reduce((s, [, v]) => s + v, 0); // 3286.40
  const income = 12000;
  const days = [
    { label: '今天', date: '11月18日', week: '周三', items: [
      { cat: 'food',  note: '示例·楼下兰州拉面', acct: '微信',   time: '12:31', amt: -28.00 },
      { cat: 'trans', note: '示例·地铁通勤',     acct: '支付宝', time: '08:52', amt: -4.00 },
      { cat: 'food',  note: '示例·美式咖啡',     acct: '微信',   time: '08:40', amt: -18.00 },
    ]},
    { label: '昨天', date: '11月17日', week: '周二', items: [
      { cat: 'food',  note: '示例·晚饭 黄焖鸡',  acct: '支付宝', time: '19:05', amt: -46.50 },
      { cat: 'trans', note: '示例·打车回家',     acct: '支付宝', time: '22:47', amt: -32.60 },
      { cat: 'shop',  note: '示例·键盘轴体',     acct: '信用卡', time: '14:10', amt: -129.00 },
    ]},
    { label: '', date: '11月16日', week: '周一', items: [
      { cat: 'home',  note: '示例·电费',         acct: '支付宝', time: '09:30', amt: -186.00 },
      { cat: 'food',  note: '示例·食堂午饭',     acct: '饭卡',   time: '12:02', amt: -25.00 },
    ]},
    { label: '', date: '11月15日', week: '周日', items: [
      { cat: 'salary',note: '示例·11月工资',     acct: '银行卡', time: '10:00', amt: 12000.00 },
    ]},
  ];
  days.forEach(d => {
    d.out = -d.items.filter(i => i.amt < 0).reduce((s, i) => s + i.amt, 0);
    d.in = d.items.filter(i => i.amt > 0).reduce((s, i) => s + i.amt, 0);
  });
  const daily = [96.5,142.0,58.3,75.0,452.0,88.6,312.4,166.0,64.5,99.0,286.0,132.8,71.2,215.0,0,211.0,208.1,50.0];
  daily[14] = +(expense - daily.reduce((a, b) => a + b, 0)).toFixed(2);
  const budgetTotal = 5000;
  const budgets = [
    ['food', 1500, 1182.50], ['shop', 800, 642.00], ['home', 600, 560.00],
    ['trans', 400, 318.60], ['fun', 250, 286.00],
  ];
  const today = 18, monthDays = 30, leftDays = monthDays - today + 1;
  const fmt = (n, dp = 2) => Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const pct = (a, b, dp = 1) => (a / b * 100).toFixed(dp);
  return { cats, byCat, expense, income, days, daily, budgetTotal, budgets, today, monthDays, leftDays,
    lastMonthSamePeriod: 3580.20, fmt, pct,
    screen: new URLSearchParams(location.search).get('s') };
})();
/* 只显示指定屏幕：?s=home|add|stats|budget ；不带参数则 4 屏并排预览 */
window.mount = (screens) => {
  const root = document.getElementById('app');
  const keys = D.screen ? [D.screen] : Object.keys(screens);
  root.innerHTML = keys.map(k => `<div class="device" data-screen="${k}">${screens[k]()}</div>`).join('');
  document.body.classList.toggle('single', !!D.screen);
};
