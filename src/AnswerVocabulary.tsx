import { useEffect, useMemo, useState } from 'react';
import { Bookmark, RotateCcw, X } from 'lucide-react';
import { splitSentence, normalizeWord } from './lib/language';
import type { SentenceAnalysis } from './types/study';

export function AnswerVocabulary({ sentence, analysis }: { sentence: string; analysis: SentenceAnalysis | null }) {
  const tokens = useMemo(() => splitSentence(sentence), [sentence]);
  const [selected, setSelected] = useState<number[]>([]);
  const [translation, setTranslation] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [source, setSource] = useState<'AI 翻译' | '词典释义' | ''>('');
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [retry, setRetry] = useState(0);
  const phrase = [...selected].sort((a,b) => a-b).map(i => tokens[i]).join(' ');
  const multiple = selected.length > 1;
  const dictionaryTranslation = !multiple ? analysis?.words.find(item => normalizeWord(item.word) === normalizeWord(phrase))?.translation : '';
  useEffect(() => { let active = true; window.linguaLoop?.listWords().then(items => { if (active) setSaved(new Set(items.map(item => item.id))); }).catch(() => {}); return () => { active = false; }; }, []);
  useEffect(() => {
    let active = true;
    setTranslation(''); setSource(''); setMessage(''); setBusy(false);
    if (!phrase) return;
    if (dictionaryTranslation) { setTranslation(dictionaryTranslation); setSource('词典释义'); return; }
    if (!window.linguaLoop) { setMessage('请输入中文释义后收藏。'); return; }
    setBusy(true);
    const timer = window.setTimeout(() => {
      window.linguaLoop.translateText(phrase)
        .then(answer => { if (active) { setTranslation(answer.trim()); setSource('AI 翻译'); } })
        .catch(() => { if (active) setMessage('释义获取失败，可以重试或手动填写。'); })
        .finally(() => { if (active) setBusy(false); });
    }, 450);
    return () => { active = false; window.clearTimeout(timer); };
  }, [phrase, dictionaryTranslation, retry]);
  const save = async () => {
    if (!window.linguaLoop || !phrase || !translation.trim() || saving) return;
    setSaving(true); setMessage('');
    try {
      const item = await window.linguaLoop.saveWord({ word: phrase, translation: translation.trim(), partOfSpeech: multiple ? '短语' : analysis?.words.find(item => normalizeWord(item.word) === normalizeWord(phrase))?.partOfSpeech || '', note: '', sentence });
      setSaved(previous => new Set([...previous, item.id]));
      setMessage(multiple ? '已作为一条短语收藏到单词本。' : '已收藏到单词本。');
    } catch (error) { setMessage(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error:\s*/, '') : '收藏失败，请重试。'); }
    finally { setSaving(false); }
  };
  return <>
    <p className="clickable-answer">{tokens.map((token, i) => /^[A-Za-z]/.test(token) ? <button key={i} aria-pressed={selected.includes(i)} disabled={saving} className={selected.includes(i) ? 'selected-token' : ''} onClick={() => setSelected(previous => previous.includes(i) ? previous.filter(index => index !== i) : [...previous, i])}>{token}</button> : <span key={i}>{token}</span>)}</p>
    {!!selected.length && <section className="word-popover" aria-label={multiple ? '短语释义' : '单词释义'}>
      <header className="word-popover-header">
        <div><strong lang="en">{phrase}</strong><span>{multiple ? `短语 · ${selected.length} 个词` : '单词'}</span></div>
        <button type="button" className="word-popover-close" aria-label="清空选择" title="清空选择" disabled={saving} onClick={() => setSelected([])}><X size={17} /></button>
      </header>
      <label className="phrase-translation-label">
        <span>中文释义 {source && <small>{source}</small>}</span>
        <input aria-label="所选内容的中文释义" maxLength={200} value={translation} disabled={busy || saving} placeholder={busy ? '正在 AI 翻译…' : '输入中文释义'}
          onChange={event => { setTranslation(event.target.value); setSource(''); }} />
      </label>
      <footer className="word-popover-actions">
        <button type="button" className="button primary" disabled={!window.linguaLoop || saving || busy || !translation.trim() || phrase.length > 120} onClick={() => void save()}>
          <Bookmark size={14} /> {saving ? '正在收藏…' : saved.has(normalizeWord(phrase)) ? '更新收藏释义' : '收藏到单词本'}
        </button>
        {window.linguaLoop && source !== '词典释义' && <button type="button" className="button subtle" disabled={saving || busy} onClick={() => setRetry(value => value + 1)}><RotateCcw size={14} /> 重新翻译</button>}
      </footer>
      {(message || phrase.length > 120) && <small className="word-popover-message" role="status">{phrase.length > 120 ? '所选内容过长，请减少选词。' : message}</small>}
    </section>}
  </>;
}
