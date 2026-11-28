import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Sparkles, X } from 'lucide-react';
import type { AiConfig, AiKeyCheck } from './types/study';

export const AI_MODEL_LABEL = 'DeepSeek V4.1 Flash';

function ipcMessage(value: unknown) {
  return (value instanceof Error ? value.message : String(value)).replace(/^Error invoking remote method '[^']+': Error:\s*/, '');
}

export function AiKeySettings({ focusInput = false }: { focusInput?: boolean }) {
  const api = window.linguaLoop;
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => { void api?.getAiConfig().then(setConfig).catch(() => undefined); }, []);

  const status = !config ? '正在读取配置…'
    : config.available ? `${AI_MODEL_LABEL} · ${config.keyHint}` : '尚未配置 API Key。';

  const finish = (check: AiKeyCheck, prefix: string) => {
    setConfig(check.config);
    setResult({ tone: check.verified ? 'ok' : 'error', text: `${prefix}${check.message}` });
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setResult(null);
    try { await action(); }
    catch (caught) { setResult({ tone: 'error', text: ipcMessage(caught) }); }
    finally { setBusy(false); }
  };

  const save = () => run(async () => {
    const trimmed = key.trim();
    if (!api || !trimmed) return;
    finish(await api.saveAiKey(trimmed), '已保存。');
    setKey('');
  });
  const verify = () => run(async () => { if (api) finish(await api.verifyAiConfig(), '验证结果：'); });
  const clear = () => run(async () => {
    if (!api) return;
    setConfig(await api.clearAiKey());
    setResult({ tone: 'info', text: '已清除手动输入的 Key。' });
  });

  return <div className="settings-row">
    <span className="settings-icon"><Sparkles size={17} /></span>
    <div>
      <strong>DeepSeek API Key</strong>
      <p>在 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">DeepSeek 开放平台</a>创建 API Key，粘贴后保存。密钥会在这台电脑上加密保存。</p>
      <p className={`api-key-status ${config && !config.available ? 'warn' : ''}`}>{status}</p>
      {result && <p className={`api-key-status ${result.tone}`} role="status">{result.tone === 'ok' ? <CheckCircle2 size={14} /> : result.tone === 'error' ? <AlertCircle size={14} /> : null} {result.text}</p>}
    </div>
    <aside className="api-key-editor">
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <input type="password" aria-label="DeepSeek API Key" autoFocus={focusInput} autoComplete="off" spellCheck={false} maxLength={300} value={key} disabled={busy} onChange={(event) => setKey(event.target.value)} placeholder="粘贴 DeepSeek API Key" />
        <button className="button subtle" disabled={busy || !key.trim()}>{busy ? '处理中…' : '保存'}</button>
      </form>
      <div className="api-key-editor-actions">
        {config?.available && <button className="text-action" disabled={busy} onClick={() => void verify()}>验证连接</button>}
        {config?.available && <button className="text-action" disabled={busy} onClick={() => void clear()}>清除已保存的 Key</button>}
      </div>
    </aside>
  </div>;
}

export function AiKeyPrompt() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <div className="ai-key-prompt" role="status">
      <AlertCircle size={15} />
      <span>填写自己的 DeepSeek API Key 后，助教才能回复。</span>
      <button className="text-action" onClick={() => { setOpen(true); dialog.current?.showModal(); }}>填写 API Key</button>
    </div>
    <dialog className="ai-key-dialog" aria-label="设置 AI 英语助教" ref={dialog} onClose={() => setOpen(false)} onKeyDown={(event) => event.stopPropagation()}>
      <header><h2>设置 AI 英语助教</h2><button className="icon-button" aria-label="关闭设置" onClick={() => dialog.current?.close()}><X size={18} /></button></header>
      {open && <AiKeySettings focusInput />}
    </dialog>
  </>;
}
