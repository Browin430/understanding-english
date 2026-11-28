const AI_MODEL = 'deepseek-flash';
const AI_PROVIDER = 'deepseek';

function describeAiConfig(apiKey) {
  return { available: Boolean(apiKey), model: AI_MODEL, keyHint: apiKey ? `····${apiKey.slice(-4)}` : '' };
}

async function requestDeepSeek({ apiKey, instructions, input, maxOutputTokens = 700 }) {
  let response;
  try {
    response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [{ role: 'system', content: instructions }, { role: 'user', content: input }],
        thinking: { type: 'disabled' },
        max_tokens: maxOutputTokens,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new Error('AI 助教响应超时，请稍后重试。');
    throw new Error('暂时无法连接 DeepSeek，请检查网络后重试。');
  }

  if (response.status === 401 || response.status === 403) throw new Error('DeepSeek API Key 无效或权限不足，请到设置中检查。');
  if (response.status === 402) throw new Error('DeepSeek 账户余额不足，请检查账户后再试。');
  if (response.status === 429) throw new Error('DeepSeek 请求过于频繁，请稍后重试。');
  if (!response.ok) throw new Error(`DeepSeek 暂时无法回复（HTTP ${response.status}），请稍后重试。`);
  const payload = await response.json().catch(() => null);
  const text = String(payload?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('DeepSeek 没有返回内容，请重试。');
  return text;
}

module.exports = { AI_PROVIDER, describeAiConfig, requestDeepSeek };
