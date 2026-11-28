import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { describeAiConfig, requestDeepSeek } = require('../../electron/ai-config.cjs');
const request = { apiKey: 'test-deepseek-key', instructions: 'Explain English', input: 'What does this mean?' };

afterEach(() => vi.unstubAllGlobals());

describe('DeepSeek English assistant', () => {
  it('shows the model and a masked key without exposing the credential', () => {
    expect(describeAiConfig('')).toEqual({ available: false, model: 'deepseek-flash', keyHint: '' });
    expect(describeAiConfig('sk-test-012345')).toEqual({ available: true, model: 'deepseek-flash', keyHint: '····2345' });
  });

  it('calls the official Flash chat endpoint and reads the visible reply', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ choices: [{ message: { content: ' A short answer. ' } }] }));
    vi.stubGlobal('fetch', fetch);
    expect(await requestDeepSeek(request)).toBe('A short answer.');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-deepseek-key' });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'deepseek-flash',
      thinking: { type: 'disabled' },
      messages: [{ role: 'system', content: request.instructions }, { role: 'user', content: request.input }],
    });
  });

  it('offers a key-specific error for authentication and handles empty replies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(Response.json({ choices: [] })));
    await expect(requestDeepSeek(request)).rejects.toThrow('API Key 无效');
    await expect(requestDeepSeek(request)).rejects.toThrow('没有返回内容');
  });
});
