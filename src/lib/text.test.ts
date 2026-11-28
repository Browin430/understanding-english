import { describe, expect, it } from 'vitest';
import { compareAnswer, levenshteinDistance, normalizeAnswer, passesSpellingCheck } from './text';

describe('answer comparison', () => {
  it('ignores case, surrounding punctuation and repeated whitespace', () => {
    expect(normalizeAnswer('  Hello,   WORLD! ')).toBe('hello world');
    expect(compareAnswer('Hello world', 'Hello, world!').exact).toBe(true);
  });

  it('normalizes curly apostrophes', () => {
    expect(compareAnswer("I don't know", 'I don’t know.').exact).toBe(true);
  });

  it('returns a useful similarity score', () => {
    expect(levenshteinDistance('cat', 'cut')).toBe(1);
    expect(compareAnswer('I like it', 'I liked it').score).toBeGreaterThan(80);
  });

  it('applies each threshold without rounding up answers that miss it', () => {
    const exactly80 = compareAnswer('abcdx', 'abcde');
    const above80 = compareAnswer('abcdex', 'abcdef');
    const exactly60 = compareAnswer('abcxy', 'abcde');
    const rounded100 = compareAnswer('a'.repeat(200), `${'a'.repeat(200)}b`);
    expect(passesSpellingCheck(exactly80, 'normal')).toBe(false);
    expect(passesSpellingCheck(above80, 'normal')).toBe(true);
    expect(passesSpellingCheck(exactly60, 'relaxed')).toBe(true);
    expect(passesSpellingCheck(compareAnswer('abxyz', 'abcde'), 'relaxed')).toBe(false);
    expect(rounded100.score).toBe(100);
    expect(passesSpellingCheck(rounded100, 'strict')).toBe(false);
    expect(passesSpellingCheck(compareAnswer('Hello WORLD!', 'hello world'), 'strict')).toBe(true);
    expect(passesSpellingCheck(compareAnswer('...', 'hello'), 'relaxed')).toBe(false);
  });
});
