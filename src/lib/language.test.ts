import { describe, expect, it } from 'vitest';
import { mockSentenceAnalysis, normalizeWord, splitSentence } from './language';

describe('language helpers', () => {
  it('keeps contractions as a clickable word', () => {
    expect(splitSentence("I don't know.")).toEqual(['I', ' ', "don't", ' ', 'know', '.']);
    expect(normalizeWord('Don’t')).toBe("don't");
  });

  it('provides mock Chinese translation and unique words', () => {
    const result = mockSentenceAnalysis('You probably understand more English than you think.');
    expect(result.translation).toContain('英语');
    expect(result.words.filter((item) => item.word.toLowerCase() === 'you')).toHaveLength(1);
  });

  it('leaves unknown words available to the offline translator', () => {
    const result = mockSentenceAnalysis('Watching the video.');
    expect(result.words.find((word) => word.word === 'Watching')?.translation).toBe('');
  });
});
