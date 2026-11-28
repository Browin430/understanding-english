import { useEffect, useState } from 'react';
import { BookOpen, CalendarDays, ChevronLeft, ChevronRight, Headphones, RefreshCw, Sparkles } from 'lucide-react';
import type { LearningStatistics } from './types/study';

const dateFormatter = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const weekdayFormatter = new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'UTC' });
const numberFormatter = new Intl.NumberFormat('zh-CN');
const dayMs = 86400000;

export function LearningStatisticsPage() {
  const [stats, setStats] = useState<LearningStatistics | null>(null);
  const [error, setError] = useState('');
  const [monthly, setMonthly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState('');
  const load = async () => {
    setBusy(true); setError('');
    try {
      if (!window.linguaLoop) throw new Error('请在「听懂口语」桌面应用内查看学习统计。');
      setStats(await window.linguaLoop.getLearningStatistics());
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  useEffect(() => { void load(); }, []);
  const now = new Date(Date.now() + 8 * 3600000);
  const today = now.toISOString().slice(0, 10);
  const start = monthly ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (now.getUTCDay() + 6) % 7 + offset * 7));
  const length = monthly ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate() : 7;
  const records = new Map(stats?.days.map((day) => [day.date, day]));
  const days = Array.from({ length }, (_, i) => {
    const date = new Date(start.getTime() + i * dayMs).toISOString().slice(0, 10);
    return records.get(date) ?? { date, words: 0, sentences: 0, newWords: 0 };
  });
  const lastDate = days[length - 1].date;
  const period = monthly ? '月' : '周';
  const range = monthly ? `${start.getUTCFullYear()} 年 ${start.getUTCMonth() + 1} 月`
    : `${start.getUTCFullYear()} 年 ${dateFormatter.format(start)} – ${dateFormatter.format(new Date(lastDate))}`;
  const selected = days.find((day) => day.date === selectedDate)
    ?? (offset === 0 ? days.find((day) => day.date === today) : undefined) ?? days[0];
  const count = days.reduce((sum, day) => ({ words: sum.words + day.words, sentences: sum.sentences + day.sentences }), { words: 0, sentences: 0 });
  const peak = Math.max(1, ...days.flatMap((day) => [day.words, day.sentences]));
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, peak / 4)));
  const interval = Math.ceil(peak / (4 * magnitude)) * magnitude;
  const ceiling = interval * 4;
  const changeOffset = (value: number) => { setOffset(value); setSelectedDate(''); };
  const changePeriod = (value: boolean) => { setMonthly(value); changeOffset(0); };

  return <div className="page-content statistics-page">
    <header className="page-header">
      <div><h1>学习统计</h1><p>查看每天练过的句子和单词。</p></div>
      <button className="button subtle" disabled={busy} onClick={() => void load()}><RefreshCw size={15} />{busy ? '读取中…' : '刷新'}</button>
    </header>
    {error && <p className="statistics-status" role="alert">{error}{stats && ' 下方显示上次读取的数据。'}</p>}
    {!stats && !error && <p className="statistics-status" role="status">正在读取学习记录…</p>}
    {stats && <>
      <section aria-labelledby="statistics-overview">
        <h2 className="statistics-overview-title" id="statistics-overview">累计学习</h2>
        <div className="statistics-metrics">{[
          { value: stats.totals.sentences, label: '学习句子', icon: Headphones },
          { value: stats.totals.newWords, label: '新认识单词', icon: Sparkles },
          { value: stats.totals.words, label: '学习单词', icon: BookOpen },
          { value: stats.days.length, label: '学习天数', icon: CalendarDays },
        ].map(({ value, label, icon: Icon }) => <article key={label}><div><Icon size={19} aria-hidden="true" /></div><strong>{numberFormatter.format(value)}</strong><span>{label}</span></article>)}</div>
      </section>
      <section className="statistics-trend" aria-labelledby="trend-title">
        <header className="statistics-trend-heading">
          <div><h2 id="trend-title">学习趋势</h2><p>所选时段学习 {numberFormatter.format(count.words)} 个单词、{numberFormatter.format(count.sentences)} 个句子</p></div>
          <div className="statistics-period" role="group" aria-label="趋势周期">
            <button aria-pressed={!monthly} onClick={() => changePeriod(false)}>按周</button>
            <button aria-pressed={monthly} onClick={() => changePeriod(true)}>按月</button>
          </div>
        </header>
        <div className="statistics-range">
          <div className="statistics-range-picker">
            <button className="icon-button" onClick={() => changeOffset(offset - 1)} aria-label={`上一${period}`} title={`上一${period}`}><ChevronLeft size={19} /></button>
            <strong aria-live="polite">{range}</strong>
            <button className="icon-button" disabled={offset === 0} onClick={() => changeOffset(offset + 1)} aria-label={`下一${period}`} title={`下一${period}`}><ChevronRight size={19} /></button>
            {offset !== 0 && <button className="text-action" onClick={() => changeOffset(0)}>回到本{period}</button>}
          </div>
          <div className="statistics-legend"><span><i />单词</span><span><i />句子</span></div>
        </div>
        <div className={`statistics-chart${monthly ? ' monthly' : ''}`}>
          <div className="statistics-axis" aria-hidden="true">{[4, 3, 2, 1, 0].map((tick) => <span key={tick}>{numberFormatter.format(tick * interval)}</span>)}</div>
          <div className="statistics-plot">
            <div className="statistics-gridlines" aria-hidden="true">{[0, 1, 2, 3, 4].map((tick) => <i key={tick} />)}</div>
            <div className="statistics-days" role="group" aria-label="选择日期查看学习详情">{days.map((day, index) => {
              const value = Number(day.date.slice(8));
              const date = new Date(day.date);
              return <button key={day.date} className="statistics-day" aria-pressed={day.date === selected.date}
                aria-label={`${dateFormatter.format(date)}，${day.words} 个单词，${day.sentences} 个句子`}
                title={`${dateFormatter.format(date)} · ${day.words} 个单词 · ${day.sentences} 个句子`}
                tabIndex={day.date === selected.date ? 0 : -1}
                onClick={() => setSelectedDate(day.date)}
                onKeyDown={(event) => {
                  const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
                  if (!delta || !days[index + delta]) return;
                  event.preventDefault();
                  setSelectedDate(days[index + delta].date);
                  const neighbor = delta < 0 ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
                  if (neighbor instanceof HTMLElement) neighbor.focus();
                }}>
                <span className="statistics-bars" aria-hidden="true"><i style={{ height: `${day.words / ceiling * 100}%` }} /><i style={{ height: `${day.sentences / ceiling * 100}%` }} /></span>
                <span className="statistics-day-label" aria-hidden="true">{monthly ? (value === 1 || value % 5 === 0 ? value : '') : <>{weekdayFormatter.format(date)}<small>{value} 日</small></>}</span>
              </button>;
            })}</div>
          </div>
        </div>
        <div className="statistics-day-summary" aria-live="polite">
          <strong><CalendarDays size={17} />{selected.date === today ? '今天 · ' : ''}{dateFormatter.format(new Date(selected.date))}</strong>
          <span>{selected.words} 个单词</span><span>{selected.sentences} 个句子</span><span>新认识 {selected.newWords} 个单词</span>
        </div>
      </section>
      <p className="statistics-note">按北京时间汇总。同一天重复练习同一项只计一次，删除收藏也会保留历史统计。</p>
    </>}
  </div>;
}
