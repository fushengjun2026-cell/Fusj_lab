import { weeklyUsage } from './usage-data.js?v=4';

const format = value => value == null ? '—' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(value);
const compact = value => value == null ? '—' : value >= 1e8 ? `${formatCompact(value / 1e8)} 亿` : value >= 1e4 ? `${formatCompact(value / 1e4)} 万` : format(value);
const formatCompact = value => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value);
const el = (tag, text = '') => { const node = document.createElement(tag); node.textContent = text; return node; };
const svgNode = (tag, attributes = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
};

export class TokenUsageChart {
  constructor(root, { weekly = false, range = 30 } = {}) {
    this.root = root; this.weekly = weekly; this.range = range;
    this.selectedDate = null; this.rows = []; this.daily = [];
    for (const button of root.querySelectorAll('[data-range]')) button.addEventListener('click', () => {
      this.range = Number(button.dataset.range); this.render(this.daily);
    });
    this.get('previous').addEventListener('click', () => this.move(-1));
    this.get('next').addEventListener('click', () => this.move(1));
  }
  get(name) { return this.root.querySelector(`[data-chart="${name}"]`); }
  label(row) { return row.endDate ? `${row.date} — ${row.endDate}` : row.date; }
  tableRow(row) {
    const tr = el('tr'), total = el('td', compact(row.tokens));
    total.title = row.tokens == null ? '数据源尚未返回用量' : `${format(row.tokens)} Token`;
    tr.append(el('td', this.label(row)), total);
    return tr;
  }
  select(date, focus = false) {
    const index = this.rows.findIndex(row => row.date === date), row = this.rows[index];
    this.selectedDate = row?.date || null;
    this.get('detail').hidden = !row; this.get('help').hidden = !row;
    this.get('date').textContent = row ? `${this.label(row)} · ${this.weekly ? '当周' : '当日'}用量` : '';
    this.get('tokens').textContent = row ? compact(row.tokens) : '';
    this.get('exact').textContent = row ? `共 ${format(row.tokens)} Token` : '';
    this.get('previous').disabled = !row || index === 0;
    this.get('next').disabled = !row || index === this.rows.length - 1;
    if (this.weekly) {
      this.get('coverage').textContent = row ? `已获取 ${row.recordedDays} / 7 天记录${row.recordedDays < 7 ? ' · 仅汇总已有数据' : ''}` : '';
      this.get('breakdown').replaceChildren(...(row?.daily || []).map(day => {
        const tr = this.tableRow(day);
        if (day.tokens == null) tr.lastChild.textContent = day.date > this.latest ? '待更新' : '未返回';
        return tr;
      }));
    }
    for (const column of this.get('canvas').querySelectorAll('.chart-day')) {
      const selected = column.dataset.date === this.selectedDate;
      column.setAttribute('aria-pressed', String(selected)); column.setAttribute('tabindex', selected ? '0' : '-1');
      if (selected && focus) column.focus({ preventScroll: true });
    }
  }
  move(offset, focus = false) {
    const index = this.rows.findIndex(row => row.date === this.selectedDate);
    const row = this.rows[Math.max(0, Math.min(this.rows.length - 1, index + offset))];
    if (row) this.select(row.date, focus);
  }
  render(daily = []) {
    this.daily = daily; this.latest = daily.at(-1)?.date;
    const records = this.weekly ? weeklyUsage(daily) : daily;
    const last = records.at(-1), period = this.weekly ? 7 : 1;
    const since = last ? new Date(Date.parse(last.date) - (this.range - 1) * period * 86400000).toISOString().slice(0, 10) : '';
    const visible = records.filter(row => row.date >= since), available = visible.filter(row => row.tokens != null);
    const restoreFocus = this.get('canvas').contains(document.activeElement);
    this.rows = available;
    for (const button of this.root.querySelectorAll('[data-range]')) button.setAttribute('aria-pressed', String(Number(button.dataset.range) === this.range));
    this.get('canvas').replaceChildren(); this.get('dates').replaceChildren();
    this.get('table').replaceChildren(...[...visible].reverse().map(row => this.tableRow(row)));
    this.get('table-details').hidden = !visible.length;
    if (!available.length) {
      this.select(null);
      this.get('canvas').append(el('p', `账号暂未返回这段时间的${this.weekly ? '每周' : '每日'}用量记录。`));
      this.get('caption').textContent = '收到每日记录后，这里会显示真实用量。';
      return;
    }
    const total = available.reduce((sum, row) => sum + row.tokens, 0);
    this.get('caption').textContent = `截至 ${this.latest}，近 ${this.range} ${this.weekly ? '周' : '天'}已记录 ${compact(total)} Token · ${available.length} ${this.weekly ? '周' : '天'}有记录`;
    const svg = svgNode('svg', { viewBox: '0 0 900 180', preserveAspectRatio: 'none', role: 'group', 'aria-label': `${this.weekly ? '每周' : '每日'} Token 用量，点选柱子查看明细`, 'aria-describedby': this.get('help').id });
    const peak = Math.max(1, ...available.map(row => row.tokens)), gap = 900 / this.range;
    for (let i = 0; i < 4; i++) svg.append(svgNode('line', { x1: 0, x2: 900, y1: 18 + i * 50, y2: 18 + i * 50, stroke: '#ece4da', 'stroke-width': 1 }));
    for (const row of available) {
      const index = Math.round((Date.parse(row.date) - Date.parse(since)) / (period * 86400000)), height = row.tokens === 0 ? 1 : Math.max(2, row.tokens / peak * 150);
      const column = svgNode('g', { class: 'chart-day', role: 'button', 'aria-controls': this.get('detail').id, 'aria-label': `${this.label(row)}：${compact(row.tokens)} Token，共 ${format(row.tokens)} Token` });
      column.dataset.date = row.date;
      const title = svgNode('title'); title.textContent = `${this.label(row)}：${compact(row.tokens)} Token`;
      const hit = svgNode('rect', { class: 'chart-hit', x: index * gap, y: 0, width: gap, height: 180, rx: 4 });
      const bar = svgNode('rect', { class: 'chart-bar', x: index * gap + gap * .15, y: 168 - height, width: gap * .7, height, rx: Math.min(4, gap * .15) });
      column.append(title, hit, bar);
      column.addEventListener('click', () => this.select(row.date, true));
      column.addEventListener('keydown', event => {
        if (!['Enter', ' ', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') this.move(event.key === 'ArrowLeft' ? -1 : 1, true);
        else this.select(event.key === 'Home' ? available[0].date : event.key === 'End' ? available.at(-1).date : row.date, true);
      });
      svg.append(column);
    }
    this.get('canvas').append(svg);
    this.get('dates').append(el('span', since), el('span', this.weekly ? last.endDate : this.latest));
    this.select(available.some(row => row.date === this.selectedDate) ? this.selectedDate : available.at(-1).date, restoreFocus);
  }
}
