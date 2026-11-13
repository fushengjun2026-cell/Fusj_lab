import { NOTES_API_URL } from './notes-config.js';
import { normalizeUsage, quotaView } from './usage-data.js?v=4';
import { TokenUsageChart } from './usage-chart.js?v=1';

const $ = id => document.getElementById(id);
const el = (tag, className = '', text = '') => { const node = document.createElement(tag); node.className = className; node.textContent = text; return node; };
let snapshot = null, busy = false, networkError = '';
const dailyChart = new TokenUsageChart($('daily-usage-chart'));
const weeklyChart = new TokenUsageChart($('weekly-usage-chart'), { weekly: true, range: 12 });
let refreshState = null, agentSeenAt = null;
const format = (value, maximumFractionDigits = 1) => value == null ? '—' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits }).format(value);
const compact = value => value == null ? '—' : value >= 1e8 ? `${format(value / 1e8, 2)} 亿` : value >= 1e4 ? `${format(value / 1e4, 2)} 万` : format(value);
const dateTime = value => new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(new Date(value));
async function usageRequest(path = '/api/codex-usage', method = 'GET') {
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${NOTES_API_URL}${path}`, { method, signal: controller.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.message || '暂时无法读取用量，请稍后重试。'), { code: result.code || 'network' });
    return result;
  } catch (error) {
    if (typeof error.code === 'string') throw error;
    throw Object.assign(new Error('连接暂时失败，请检查网络后重试。'), { code: 'network' });
  } finally { clearTimeout(timeout); }
}
function notice(text) { $('usage-error').textContent = text; $('usage-error').hidden = !text; }
function fresh() { return snapshot && Date.now() - Date.parse(snapshot.limitsSampledAt) <= 180000; }
function runningStatus(detail = false) {
  if (refreshState?.updatedSections?.includes('limits')) return detail ? '额度已显示最新结果，每日 Token 明细仍在读取中。' : '额度已更新，正在读取每日明细…';
  if (refreshState?.updatedSections?.includes('daily')) return detail ? '每日 Token 明细已显示最新结果，额度仍在读取中。' : '每日明细已更新，正在读取额度…';
  return detail ? '正在从账号读取额度和每日 Token，请稍候。' : '正在读取账号最新数据…';
}
function freshness() {
  const pending = ['pending', 'running'].includes(refreshState?.status);
  $('sync-status').textContent = networkError ? '连接暂时中断' : pending ? refreshState.status === 'running' ? runningStatus() : '等待电脑处理刷新…' : refreshState?.status === 'failed' ? '上次刷新未完成' : refreshState?.status === 'partial' ? '部分数据未返回' : refreshState?.status === 'success' ? '手动刷新已完成' : snapshot ? '显示上次保存的记录' : '点击刷新，读取账号用量';
  $('sync-badge').classList.toggle('is-stale', !!networkError || ['failed', 'partial'].includes(refreshState?.status));
  if (!snapshot) { $('sync-time').textContent = '尚无成功读取记录'; return; }
  const age = Math.max(0, Math.floor((Date.now() - Date.parse(snapshot.sampledAt)) / 60000));
  $('sync-time').textContent = `最近读取：${dateTime(snapshot.sampledAt)}（北京时间） · ${age < 1 ? '刚刚' : age < 60 ? `${age} 分钟前` : `${format(age / 60)} 小时前`}`;
}
function countdown(timestamp) {
  if (timestamp == null) return '暂未提供';
  const minutes = Math.max(0, Math.ceil((timestamp * 1000 - Date.now()) / 60000));
  if (!minutes) return '等待新周期数据';
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} 天 ${Math.floor(minutes % 1440 / 60)} 小时后`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟后` : `${minutes} 分钟后`;
}
function quotaTitle(window, secondary) {
  const duration = window?.windowDurationMins;
  return duration === 10080 ? '每周额度' : duration == null ? secondary ? '长周期额度' : '短周期额度' : duration >= 1440 ? `${format(duration / 1440)} 天额度` : duration >= 60 ? `${format(duration / 60)} 小时额度` : `${format(duration)} 分钟额度`;
}
function quotaCard(group, window, secondary) {
  const view = quotaView(window), card = el('article', `quota-card${view.remaining != null && view.remaining < 20 ? ' is-low' : ''}`);
  const top = el('div', 'quota-topline'); top.append(el('span', '', quotaTitle(window, secondary)), el('span', '', group.name || (group.id === 'codex' ? 'Codex' : group.id)));
  const count = el('div', 'quota-number'); count.append(el('strong', '', view.remaining == null ? '—' : `${format(view.remaining)}%`), el('span', '', fresh() ? '剩余' : '上次剩余'));
  card.append(top, count);
  if (view.remaining != null) { const progress = el('progress'); progress.max = 100; progress.value = view.remaining; progress.setAttribute('aria-label', `${quotaTitle(window, secondary)}剩余 ${format(view.remaining)}%`); card.append(progress); }
  else card.append(el('p', 'quota-pending', view.expired ? '上次记录的周期已结束，等待本机同步。' : '账号暂未返回这个周期的剩余额度。'));
  const detail = el('dl', 'quota-detail');
  for (const [key, value] of [[fresh() && !view.expired ? '已使用' : '上次已使用', window?.usedPercent == null ? '暂未提供' : `${format(window.usedPercent)}%`], ['重置时间', window?.resetsAt == null ? '暂未提供' : `${dateTime(window.resetsAt * 1000)}（北京）`], ['距离重置', countdown(window?.resetsAt)]]) {
    const row = el('div'); row.append(el('dt', '', key), el('dd', '', value)); detail.append(row);
  }
  card.append(detail); return card;
}
function renderQuotas() {
  $('quota-grid').replaceChildren(...snapshot.limits.flatMap(group => [quotaCard(group, group.primary, false), ...(group.secondary ? [quotaCard(group, group.secondary, true)] : [])]));
  $('usage-extras').replaceChildren();
  const first = snapshot.limits.find(group => group.id === 'codex') || snapshot.limits[0];
  const plans = { plus: 'Plus', pro: 'Pro', business: 'Business', enterprise: 'Enterprise', edu: 'Edu', free: 'Free' };
  $('usage-plan').textContent = first.plan ? `Codex · ${plans[first.plan] || first.plan}` : 'Codex';
  const extras = [];
  if (first.credits) extras.push(['账户点数余额', first.credits.unlimited ? '不限量' : first.credits.balance == null ? '暂未提供' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 }).format(Number(first.credits.balance))]);
  if (snapshot.resetsAvailable != null) extras.push(['可用额度重置次数', `${format(snapshot.resetsAvailable)} 次`]);
  for (const [label, value] of extras) { const item = el('div', 'usage-extra'); item.append(el('span', '', label), el('strong', '', value)); $('usage-extras').append(item); }
  $('usage-extras').hidden = !extras.length;
}
function renderActivity() {
  const summary = snapshot.activity?.summary;
  $('activity-updated').textContent = snapshot.activity?.dailySampledAt ? `手动更新 · 明细最近获取：${dateTime(snapshot.activity.dailySampledAt)}（北京时间）` : '手动更新 · 尚未获取每日明细';
  const values = [['累计 Token', compact(summary?.lifetimeTokens), summary?.lifetimeTokens == null ? '账号暂未提供' : `${format(summary.lifetimeTokens)} Token`], ['单日最高 Token', compact(summary?.peakDailyTokens), summary?.peakDailyTokens == null ? '账号暂未提供' : `${format(summary.peakDailyTokens)} Token`], ['当前连续使用', summary?.currentStreakDays == null ? '—' : `${format(summary.currentStreakDays)} 天`, '按账号活动记录统计'], ['最长连续使用', summary?.longestStreakDays == null ? '—' : `${format(summary.longestStreakDays)} 天`, '保持自己的节奏']];
  $('activity-summary').replaceChildren(...values.map(([name, value, help]) => { const item = el('div', 'activity-stat'); item.append(el('span', '', name), el('strong', '', value), el('small', '', help)); return item; }));
  dailyChart.render(snapshot.activity?.daily || []);
  weeklyChart.render(snapshot.activity?.daily || []);
}
async function refresh(manual = false) {
  if (busy) return;
  busy = true; $('refresh-usage').disabled = true;
  $('refresh-usage').textContent = manual ? '刷新中…' : '读取记录…';
  try {
    let requestId = null;
    if (manual) {
      const requested = await usageRequest('/api/codex-usage/refresh', 'POST');
      requestId = requested.refresh.id; refreshState = requested.refresh; agentSeenAt = requested.agentSeenAt;
      networkError = ''; freshness();
    }
    const started = Date.now();
    for (;;) {
      let result;
      try { result = await usageRequest(); }
      catch (error) {
        if (error.code !== 'network' || (!requestId && !['pending', 'running'].includes(refreshState?.status)) || Date.now() - started > 125000) throw error;
        notice('读取刷新结果时网络暂时中断，正在继续等待本次结果，无需重复点击。');
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }
      const changed = result.snapshot?.sampledAt !== snapshot?.sampledAt;
      snapshot = result.snapshot ? normalizeUsage(result.snapshot) : null;
      refreshState = result.refresh || null; agentSeenAt = result.agentSeenAt;
      networkError = ''; $('usage-empty').hidden = !!snapshot; $('usage-values').hidden = !snapshot;
      if (snapshot && changed) { renderQuotas(); renderActivity(); }
      freshness();
      if (requestId && refreshState?.id !== requestId) throw new Error('刷新请求已被替换，请查看最新记录或重新刷新。');
      if (!['pending', 'running'].includes(refreshState?.status)) {
        notice(['partial', 'failed'].includes(refreshState?.status) ? refreshState.message : ''); break;
      }
      $('refresh-usage').textContent = '刷新中…';
      const online = agentSeenAt && Date.now() - Date.parse(agentSeenAt) < 45000;
      notice(refreshState.status === 'running' ? runningStatus(true) : online ? '已通知电脑读取最新数据，请稍候。' : '等待电脑响应，请确认同步电脑已开机联网。电脑休眠时无法读取账号。');
      if (Date.now() - started > 125000) throw new Error('电脑未及时响应，请确认电脑开机联网后再点刷新。');
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  } catch (error) {
    networkError = error.message; notice(error.message); freshness();
  } finally { busy = false; $('refresh-usage').disabled = false; $('refresh-usage').textContent = '刷新数据 ↻'; }
}
$('refresh-usage').addEventListener('click', () => refresh(true));
setInterval(() => { if (snapshot && !document.hidden) { freshness(); renderQuotas(); } }, 60000);
await refresh();
