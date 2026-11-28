import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { createCollection } = require('../../electron/collection.cjs') as {
  createCollection: (dataDir: string, options?: { now?: () => Date }) => {
    listWords: () => Item[]; saveWord: (entry: object) => Item; removeWord: (id: string) => boolean;
    exportWordText: () => { text: string; count: number };
    listSentences: () => Item[]; saveSentence: (item: object) => Item; removeSentence: (id: string) => boolean;
    hasSentenceStore: () => boolean; importSentences: (items: object[]) => number;
    reviewItem: (event: { kind: string; id: string; remembered: boolean }) => Item;
    recordLearningEvent: (event: { kind: string; id: string; remembered: boolean }) => boolean;
    learningStatistics: () => Statistics;
  };
};

interface Item { id: string; savedAt: string; updatedAt?: string; dueAt: string; repetitions: number; [key: string]: unknown; }
interface Statistics {
  days: Array<{ date: string; words: number; sentences: number; newWords: number }>;
  totals: { words: number; sentences: number; newWords: number };
}

const folders: string[] = [];
afterEach(() => { while (folders.length) rmSync(folders.pop()!, { recursive: true, force: true }); });

// The clock starts at 10:00 Beijing time on 26 November 2026.
function setup(start = '2026-11-26T02:00:00.000Z') {
  const dir = mkdtempSync(join(tmpdir(), 'lingualoop-collection-'));
  folders.push(dir);
  let clock = Date.parse(start);
  const collection = createCollection(dir, { now: () => new Date(clock) });
  const advance = (hours: number) => { clock += hours * 3600 * 1000; };
  return { dir, collection, advance };
}

describe('local word book', () => {
  it('stores a phrase once, newest first, and keeps the original saved time when re-saved', () => {
    const { collection, advance } = setup();
    collection.saveWord({ word: 'Kind of', translation: '有点', partOfSpeech: '短语' });
    advance(1);
    const updated = collection.saveWord({ word: 'kind Of', translation: '稍微；有点', sentence: 'It is kind of odd.' });
    collection.saveWord({ word: 'hello', translation: '你好' });
    expect(updated).toMatchObject({ id: 'kind of', word: 'kind Of', translation: '稍微；有点', sentence: 'It is kind of odd.' });
    expect(updated.savedAt).toBe('2026-11-26T02:00:00.000Z');
    expect(updated.dueAt).toBe(updated.savedAt);
    expect(collection.listWords().map((item) => item.word)).toEqual(['hello', 'kind Of']);
    expect(collection.removeWord('KIND OF')).toBe(true);
    expect(collection.listWords().map((item) => item.word)).toEqual(['hello']);
  });

  it('rejects anything that is not English words with a translation', () => {
    const { collection } = setup();
    expect(() => collection.saveWord({ word: 'kind; of', translation: '有点' })).toThrow('单词、短语或翻译内容无效。');
    expect(() => collection.saveWord({ word: 'hello', translation: '' })).toThrow('单词、短语或翻译内容无效。');
    expect(collection.listWords()).toEqual([]);
  });

  it('exports one word or phrase per line, without definitions or duplicate terms', () => {
    const { collection } = setup();
    expect(collection.exportWordText()).toEqual({ text: '', count: 0 });
    collection.saveWord({ word: 'Take   care', translation: '保重' });
    collection.saveWord({ word: 'take care', translation: '当心' });
    collection.saveWord({ word: 'don’t', translation: '不要' });
    expect(collection.exportWordText()).toEqual({ text: "don't\r\ntake care\r\n", count: 2 });
  });
});

describe('favourite sentences', () => {
  it('upserts by id and keeps the first saved time and review plan', () => {
    const { collection, advance } = setup();
    const first = collection.saveSentence({ id: 'lesson-1:7', text: 'Hello there.', videoTitle: 'Lesson' });
    advance(3);
    collection.reviewItem({ kind: 'sentence', id: 'lesson-1:7', remembered: true });
    const again = collection.saveSentence({ id: 'lesson-1:7', text: 'Hello there.', translation: '你好。', videoTitle: 'Renamed' });
    expect(again.savedAt).toBe(first.savedAt);
    expect(again.updatedAt).not.toBe(first.updatedAt);
    expect(again).toMatchObject({ translation: '你好。', videoTitle: 'Renamed', repetitions: 1 });
    expect(collection.listSentences()).toHaveLength(1);
    expect(() => collection.saveSentence({ id: '', text: 'Hello there.' })).toThrow('句子数据不完整。');
    expect(collection.removeSentence('lesson-1:7')).toBe(true);
    expect(collection.listSentences()).toEqual([]);
  });

  it('imports only ids the store lacks and creates the store even so', () => {
    const { collection } = setup();
    expect(collection.hasSentenceStore()).toBe(false);
    expect(collection.importSentences([{ id: 'a:1', text: 'One.' }, { id: '', text: 'unreadable' }])).toBe(1);
    expect(collection.importSentences([{ id: 'a:1', text: 'Changed.' }, { id: 'a:2', text: 'Two.' }])).toBe(1);
    expect(collection.listSentences().map((item) => [item.id, item.text])).toEqual([['a:1', 'One.'], ['a:2', 'Two.']]);
    expect(collection.hasSentenceStore()).toBe(true);
  });
});

describe('learning log', () => {
  it('counts each item once per Beijing day and outcome, however often it is replayed', () => {
    const { dir, collection, advance } = setup();
    collection.recordLearningEvent({ kind: 'sentence', id: 'lesson-1:1', remembered: true });
    collection.recordLearningEvent({ kind: 'sentence', id: 'lesson-1:1', remembered: true });
    collection.recordLearningEvent({ kind: 'sentence', id: 'lesson-1:2', remembered: false });
    collection.recordLearningEvent({ kind: 'word', id: 'hello', remembered: true });
    // 23:30 on the 26th, still the same day; an hour later it is the 27th.
    advance(13.5);
    collection.recordLearningEvent({ kind: 'sentence', id: 'lesson-1:1', remembered: true });
    advance(1);
    collection.recordLearningEvent({ kind: 'sentence', id: 'lesson-1:1', remembered: true });
    const expected = {
      days: [
        { date: '2026-11-26', words: 1, sentences: 2, newWords: 1 },
        { date: '2026-11-27', words: 0, sentences: 1, newWords: 0 },
      ],
      totals: { words: 1, sentences: 3, newWords: 1 },
    };
    expect(collection.learningStatistics()).toEqual(expected);
    expect(JSON.parse(readFileSync(join(dir, 'learning-events.json'), 'utf8'))).toHaveLength(4);
    // Removing a favourite never rewrites history.
    collection.saveWord({ word: 'hello', translation: '你好' });
    collection.removeWord('hello');
    expect(collection.learningStatistics()).toEqual(expected);
  });

  it('rejects unknown kinds and blank ids', () => {
    const { collection } = setup();
    expect(() => collection.recordLearningEvent({ kind: 'lesson', id: 'x', remembered: true })).toThrow('学习记录无效。');
    expect(() => collection.recordLearningEvent({ kind: 'word', id: ' ', remembered: true })).toThrow('学习记录无效。');
    expect(collection.learningStatistics()).toEqual({ days: [], totals: { words: 0, sentences: 0, newWords: 0 } });
  });
});

describe('review schedule', () => {
  it('steps a remembered item along the interval ladder and sends a forgotten one to a ten-minute retry', () => {
    const { collection, advance } = setup();
    collection.saveWord({ word: 'hello', translation: '你好' });
    let item = collection.reviewItem({ kind: 'word', id: 'hello', remembered: true });
    expect(item).toMatchObject({ repetitions: 1, intervalDays: 1, ease: 2.55, lapses: 0, dueAt: '2026-11-27T02:00:00.000Z', lastResult: 'known' });
    advance(2);
    item = collection.reviewItem({ kind: 'word', id: 'hello', remembered: true });
    expect(item).toMatchObject({ repetitions: 2, intervalDays: 2, ease: 2.6 });
    item = collection.reviewItem({ kind: 'word', id: 'hello', remembered: false });
    expect(item).toMatchObject({ repetitions: 1, intervalDays: 0, ease: 2.4, lapses: 1, dueAt: '2026-11-26T04:10:00.000Z', lastResult: 'unknown' });
    for (let step = 0; step < 10; step += 1) collection.reviewItem({ kind: 'word', id: 'hello', remembered: true });
    expect(collection.listWords()[0]).toMatchObject({ repetitions: 11, intervalDays: 90 });
    expect(collection.learningStatistics().totals.words).toBe(1);
    expect(() => collection.reviewItem({ kind: 'word', id: 'missing', remembered: true })).toThrow('该学习内容已不存在。');
    expect(() => collection.reviewItem({ kind: 'lesson', id: 'hello', remembered: true })).toThrow('复习数据无效。');
  });
});
