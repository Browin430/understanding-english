const fs = require('node:fs');
const path = require('node:path');

// Everything the retired activation service used to store for an account now
// lives in the app's own data folder: the word book, the favourite sentences,
// their spaced-repetition schedule and the learning log behind the statistics
// page. Plain JSON files, written atomically, no network.

const REVIEW_INTERVALS = [1, 2, 4, 7, 15, 30, 60, 90];
const DAY_MS = 24 * 60 * 60 * 1000;
const KINDS = ['word', 'sentence'];
const WORD_PATTERN = /^[A-Za-z]+(?:['’][A-Za-z]+)*(?: [A-Za-z]+(?:['’][A-Za-z]+)*)*$/;

const round = (value) => Math.round(value * 100) / 100;
const clip = (value, limit) => String(value ?? '').trim().slice(0, limit);
// Days are counted in Beijing time, as every LinguaLoop statistic always was.
const beijingDay = (now) => new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  const temporary = `${filePath}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), 'utf8');
  if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true });
  fs.renameSync(temporary, filePath);
}

// A fresh item is due immediately and has never been reviewed.
function initialSchedule(at) {
  return { repetitions: 0, intervalDays: 0, ease: 2.5, lapses: 0, dueAt: at, lastResult: null };
}

// One step along the interval ladder for a remembered item, a ten-minute
// retry for a forgotten one. This is the schedule the activation service
// applied, kept identical so plans carried over from it stay comparable.
function scheduleReview(item, remembered, at) {
  const repetitions = Number(item.repetitions) || 0;
  const ease = Number(item.ease) || 2.5;
  const lapses = Number(item.lapses) || 0;
  if (!remembered) {
    return {
      repetitions: Math.max(0, repetitions - 1),
      intervalDays: 0,
      ease: Math.max(1.3, round(ease - 0.2)),
      lapses: lapses + 1,
      dueAt: new Date(at.getTime() + 10 * 60 * 1000).toISOString(),
      lastResult: 'unknown',
    };
  }
  const next = repetitions + 1;
  const intervalDays = REVIEW_INTERVALS[Math.min(next, REVIEW_INTERVALS.length) - 1];
  return {
    repetitions: next,
    intervalDays,
    ease: Math.min(3, round(ease + 0.05)),
    lapses,
    dueAt: new Date(at.getTime() + intervalDays * DAY_MS).toISOString(),
    lastResult: 'known',
  };
}

function createCollection(dataDir, { now = () => new Date() } = {}) {
  const files = {
    words: path.join(dataDir, 'wordbook.json'),
    sentences: path.join(dataDir, 'sentences.json'),
    events: path.join(dataDir, 'learning-events.json'),
  };
  const readList = (file) => {
    const list = readJson(file, []);
    return Array.isArray(list) ? list : [];
  };

  function listWords() {
    return readList(files.words);
  }

  function exportWordText() {
    const entries = new Map();
    for (const { word } of listWords().filter(Boolean)) {
      if (typeof word !== 'string') continue;
      const term = word.trim().replace(/\s+/g, ' ').replace(/[’‘]/g, "'");
      const key = term.toLowerCase();
      if (term && !entries.has(key)) entries.set(key, term);
    }
    return { text: entries.size ? `${[...entries.values()].join('\r\n')}\r\n` : '', count: entries.size };
  }

  function saveWord(entry) {
    const word = clip(entry?.word, 120).replace(/\s+/g, ' ');
    const translation = clip(entry?.translation, 200);
    if (word.length > 120 || !WORD_PATTERN.test(word) || !translation) throw new Error('单词、短语或翻译内容无效。');
    const id = word.toLowerCase().replaceAll('’', "'");
    const fields = {
      id,
      word,
      translation,
      partOfSpeech: clip(entry?.partOfSpeech, 40),
      note: clip(entry?.note, 200),
      sentence: clip(entry?.sentence, 1000),
    };
    const words = listWords();
    const existing = words.find((item) => item.id === id);
    const at = now().toISOString();
    // Newest first. Re-saving keeps the original savedAt and review plan.
    const stored = existing
      ? { ...existing, ...fields, updatedAt: at }
      : { ...fields, savedAt: at, updatedAt: at, ...initialSchedule(at) };
    writeJson(files.words, [stored, ...words.filter((item) => item.id !== id)]);
    return stored;
  }

  function removeWord(wordId) {
    const id = String(wordId || '').toLowerCase();
    const words = listWords();
    const remaining = words.filter((item) => item.id !== id);
    if (remaining.length !== words.length) writeJson(files.words, remaining);
    return true;
  }

  function listSentences() {
    return readList(files.sentences);
  }

  function hasSentenceStore() {
    return fs.existsSync(files.sentences);
  }

  function normalizeSentence(item) {
    const id = clip(item?.id, 160);
    const text = clip(item?.text, 3000);
    if (!id || !text) throw new Error('句子数据不完整。');
    return {
      id,
      text,
      translation: clip(item.translation, 3000),
      videoTitle: clip(item.videoTitle, 500),
      startTime: clip(item.startTime, 50),
      lessonId: clip(item.lessonId, 160),
      segmentId: clip(item.segmentId, 160),
    };
  }

  // An item that is saved again keeps its original savedAt and review plan.
  function upsertSentence(item, savedAt, updatedAt) {
    const sentences = listSentences();
    const existing = sentences.find((candidate) => candidate.id === item.id);
    const stored = existing
      ? { ...existing, ...item, updatedAt }
      : { ...item, savedAt: savedAt || updatedAt, updatedAt, ...initialSchedule(updatedAt) };
    writeJson(files.sentences, [stored, ...sentences.filter((candidate) => candidate.id !== item.id)]);
    return stored;
  }

  function saveSentence(item) {
    return upsertSentence(normalizeSentence(item), clip(item?.savedAt, 50), now().toISOString());
  }

  function removeSentence(itemId) {
    const id = String(itemId || '');
    const sentences = listSentences();
    const remaining = sentences.filter((item) => item.id !== id);
    if (remaining.length !== sentences.length) writeJson(files.sentences, remaining);
    return true;
  }

  // Adds only ids the store does not have yet, skipping entries it cannot
  // read. Used once to seed the store from older data; it always leaves the
  // store in place, even when there was nothing to import.
  function importSentences(items) {
    const sentences = listSentences();
    const known = new Set(sentences.map((item) => item.id));
    const at = now().toISOString();
    const added = [];
    for (const raw of Array.isArray(items) ? items : []) {
      let item;
      try {
        item = normalizeSentence(raw);
      } catch {
        continue;
      }
      if (known.has(item.id)) continue;
      known.add(item.id);
      added.push({ ...item, savedAt: clip(raw.savedAt, 50) || at, updatedAt: at, ...initialSchedule(at) });
    }
    writeJson(files.sentences, [...sentences, ...added]);
    return added.length;
  }

  // The statistics only ever ask which items were practised on a day, so one
  // record per item, day and outcome is enough; dropping the repeats keeps
  // the log from growing with every replay.
  function appendEvent(event) {
    const events = readList(files.events);
    const duplicate = events.some((item) => (
      item.kind === event.kind && item.id === event.id && item.day === event.day && item.remembered === event.remembered
    ));
    if (!duplicate) writeJson(files.events, [...events, event]);
  }

  function recordLearningEvent(event) {
    const kind = String(event?.kind || '');
    const id = String(event?.id || '').trim().slice(0, 160);
    if (!KINDS.includes(kind) || !id) throw new Error('学习记录无效。');
    const at = now();
    appendEvent({ kind, id, remembered: event.remembered === true, day: beijingDay(at) });
    return true;
  }

  function reviewItem(event) {
    const kind = String(event?.kind || '');
    const id = String(event?.id || '');
    if (!KINDS.includes(kind)) throw new Error('复习数据无效。');
    const items = kind === 'word' ? listWords() : listSentences();
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) throw new Error('该学习内容已不存在。');
    const at = now();
    items[index] = { ...items[index], ...scheduleReview(items[index], event.remembered === true, at), updatedAt: at.toISOString() };
    writeJson(kind === 'word' ? files.words : files.sentences, items);
    appendEvent({ kind, id, remembered: event.remembered === true, day: beijingDay(at) });
    return items[index];
  }

  function learningStatistics() {
    const days = new Map();
    const dayEntry = (date) => {
      if (!days.has(date)) days.set(date, { date, words: 0, sentences: 0, newWords: 0 });
      return days.get(date);
    };
    const counted = new Set();
    const firstKnown = new Map();
    for (const event of readList(files.events)) {
      if (!KINDS.includes(event.kind) || typeof event.id !== 'string' || typeof event.day !== 'string') continue;
      const key = `${event.day}\u0000${event.kind}\u0000${event.id}`;
      if (!counted.has(key)) {
        counted.add(key);
        dayEntry(event.day)[event.kind === 'word' ? 'words' : 'sentences'] += 1;
      }
      // A word counts as newly learned on the first day it was remembered.
      if (event.kind === 'word' && event.remembered === true && (!firstKnown.has(event.id) || event.day < firstKnown.get(event.id))) {
        firstKnown.set(event.id, event.day);
      }
    }
    for (const day of firstKnown.values()) dayEntry(day).newWords += 1;
    const list = [...days.values()].sort((left, right) => left.date.localeCompare(right.date));
    const totals = { words: 0, sentences: 0, newWords: 0 };
    for (const day of list) {
      totals.words += day.words;
      totals.sentences += day.sentences;
      totals.newWords += day.newWords;
    }
    return { days: list, totals };
  }

  return {
    listWords,
    exportWordText,
    saveWord,
    removeWord,
    listSentences,
    hasSentenceStore,
    saveSentence,
    removeSentence,
    importSentences,
    recordLearningEvent,
    reviewItem,
    learningStatistics,
  };
}

module.exports = { createCollection };
