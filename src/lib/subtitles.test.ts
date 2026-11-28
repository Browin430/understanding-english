import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { alignTranslations, parseVtt, prepareCues, splitBilingualCue } = require('../../electron/subtitles.cjs') as {
  parseVtt: (content: string) => Array<{ start: number; end: number; text: string }>;
  prepareCues: (cues: Array<{ start: number; end: number; text: string }>) => Array<{ id: number; start: number; end: number; text: string }>;
  alignTranslations: (english: Array<{ id: number; start: number; end: number; text: string }>, chinese: Array<{ id: number; start: number; end: number; text: string }>) => Array<{ id: number; start: number; end: number; text: string; translation?: string }>;
  splitBilingualCue: (cue: { start: number; end: number; text: string }) => { english: { text: string }; chinese: { text: string } } | null;
};

describe('subtitle pipeline', () => {
  it('parses WebVTT timestamps and removes cue tags', () => {
    const cues = parseVtt('WEBVTT\n\n00:00:01.200 --> 00:00:03.500\n<c.green>Hello &amp; welcome.</c>');
    expect(cues).toEqual([{ start: 1.2, end: 3.5, text: 'Hello & welcome.' }]);
  });

  it('deduplicates rolling auto captions and keeps stable ids', () => {
    const cues = prepareCues([
      { start: 1, end: 2, text: 'You probably understand' },
      { start: 1.5, end: 3, text: 'You probably understand more English.' },
      { start: 3.4, end: 4.4, text: 'That is normal.' },
    ]);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({ id: 1, text: 'You probably understand more English.' });
    expect(cues[1]).toMatchObject({ id: 2, text: 'That is normal.' });
  });

  it('splits a bilingual cue and uses the Chinese line as translation', () => {
    const split = splitBilingualCue({ start: 1, end: 3, text: 'That is completely normal. 这完全正常。' });
    expect(split?.english.text).toBe('That is completely normal.');
    expect(split?.chinese.text).toBe('这完全正常。');
  });

  it('aligns a separate Chinese subtitle track by timestamp overlap', () => {
    const aligned = alignTranslations(
      [{ id: 1, start: 2, end: 5, text: 'You know what I mean.' }],
      [{ id: 1, start: 2.1, end: 5.1, text: '你明白我的意思。' }],
    );
    expect(aligned[0].translation).toBe('你明白我的意思。');
  });
});
