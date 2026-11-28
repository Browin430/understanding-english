const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { executable } = require('./native-tools.cjs');

function createTranslator(directory) {
  const binary = path.join(directory, executable('lingua-translate'));
  const model = path.join(directory, 'en-zh');
  const cache = new Map();
  const ready = () => fs.existsSync(binary) && fs.existsSync(path.join(model, 'model', 'model.bin'));
  const translate = (input) => {
    const text = String(input || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 2000) return Promise.reject(new Error('可翻译的文本长度为 1–2000 个字符。'));
    if (cache.has(text)) return cache.get(text);
    if (!ready()) return Promise.reject(new Error('本地英译中模型未安装，请更新 「听懂口语」。'));

    const request = new Promise((resolve, reject) => {
      const child = spawn(binary, [model], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      let output = '';
      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error('本地翻译超时，请重试。'));
      }, 30000);
      child.stdin.on('error', () => {});
      child.stdout.setEncoding('utf8').on('data', (text) => { output += text; });
      child.once('error', () => {
        clearTimeout(timeout);
        reject(new Error('无法启动本地翻译组件。'));
      });
      child.once('close', (code) => {
        clearTimeout(timeout);
        try {
          const translation = code === 0 && JSON.parse(output).translation?.trim();
          if (translation) { resolve(translation); return; }
        } catch { /* An incomplete response is reported as a failed translation. */ }
        reject(new Error('本地翻译失败，请重试。'));
      });
      child.stdin.end(JSON.stringify({ text }), 'utf8');
    });
    cache.set(text, request);
    request.catch(() => cache.delete(text));
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return request;
  };
  return { ready, translate };
}

module.exports = { createTranslator };
