const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { executable, whisperModel } = require('./native-tools.cjs');

const numberWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function wordsIn(text) {
  const cleaned = String(text).toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/(?<=[a-z])['’](?=[a-z])/g, '');
  return (cleaned.match(/[a-z0-9]+/g) || []).map((word) => numberWords.indexOf(word) < 0 ? word : String(numberWords.indexOf(word)));
}

function whisperWords(transcript) {
  const words = [];
  let current = null;
  const flush = () => {
    if (current && current.end >= current.start) {
      for (const word of wordsIn(current.text)) words.push({ word, start: current.start, end: current.end });
    }
    current = null;
  };
  for (const segment of transcript.transcription || []) {
    flush();
    for (const token of segment.tokens || []) {
      const { text, offsets } = token;
      if (typeof text !== 'string' || /^\[_/.test(text) || !Number.isFinite(offsets?.from) || !Number.isFinite(offsets?.to)) continue;
      if (/^\s/.test(text)) flush();
      if (current) {
        current.text += text;
        if (/[a-z0-9]/i.test(text)) current.end = Math.max(current.end, offsets.to / 1000);
      } else if (/[a-z0-9]/i.test(text)) {
        current = { text, start: offsets.from / 1000, end: offsets.to / 1000 };
      }
    }
  }
  flush();
  return words;
}

function matchCue(cue, speech, duration, from = -Infinity, to = Infinity, strict = false) {
  const target = wordsIn(cue.text);
  if (!target.length || target.length > 150) return null;
  const nearby = speech.filter((word) => word.start >= Math.max(from, cue.start - 9) && word.end <= Math.min(to, cue.end + 9));
  if (!nearby.length) return null;
  const width = nearby.length + 1;
  const scores = new Float32Array((target.length + 1) * width);
  const paths = new Uint8Array(scores.length);
  for (let column = 0; column < width; column += 1) {
    scores[column] = Math.abs((nearby[column]?.start ?? cue.end) - cue.start) * 0.07;
  }
  for (let row = 1; row <= target.length; row += 1) {
    scores[row * width] = scores[0] + row;
    paths[row * width] = 2;
    for (let column = 1; column < width; column += 1) {
      const cell = row * width + column;
      const equal = target[row - 1] === nearby[column - 1].word;
      const replace = scores[cell - width - 1] + (equal ? -1.6 : 1.1);
      const skipTarget = scores[cell - width] + 1;
      const skipSpeech = scores[cell - 1] + 0.85;
      scores[cell] = Math.min(replace, skipTarget, skipSpeech);
      paths[cell] = scores[cell] === Math.fround(replace) ? 1 : skipTarget <= skipSpeech ? 2 : 3;
    }
  }
  let best = Infinity;
  let column = 0;
  for (let end = 1; end < width; end += 1) {
    const score = scores[target.length * width + end] + Math.abs(nearby[end - 1].end - cue.end) * 0.05;
    if (score < best) { best = score; column = end; }
  }
  const matched = [];
  let row = target.length;
  while (row > 0) {
    const move = paths[row * width + column];
    if (move === 1) {
      if (target[row - 1] === nearby[column - 1].word) matched.push({ row, column });
      row -= 1;
      column -= 1;
    } else if (move === 2) row -= 1;
    else column -= 1;
  }
  if (matched.length < Math.ceil(target.length * 0.72)) return null;
  const first = matched.at(-1);
  const last = matched[0];
  if (first.row > 2 || last.row < target.length - 1) return null;
  if (strict && (first.row !== 1 || last.row !== target.length)) return null;
  const start = nearby[Math.max(0, first.column - first.row)].start;
  const end = Math.min(duration || Infinity, nearby[Math.min(nearby.length - 1, last.column - 1 + target.length - last.row)].end);
  if (end <= start || end - start > Math.max(15, cue.end - cue.start + 6)) return null;
  if (strict && end - start < Math.max(.12, target.length * .045)) return null;
  return { id: cue.id, text: cue.text, start, end };
}

function alignCueTimings(cues, speech, duration) {
  return cues.map((cue) => matchCue(cue, speech, duration)).filter(Boolean);
}

function alignSpokenCueTimings(cues, speech, duration) {
  const tentative = cues.map((cue) => matchCue(cue, speech, duration, -Infinity, Infinity, true));
  let end = 0;
  return tentative.flatMap((timing, index) => {
    const nextStart = tentative[index + 1]?.start ?? Infinity;
    if (timing && (timing.start < end || timing.end > nextStart)) {
      timing = matchCue(cues[index], speech, duration, end, nextStart, true);
    }
    if (!timing) return [];
    end = timing.end;
    return [timing];
  });
}

async function verifySpokenCueTimings(cues, words, duration, readRange) {
  const timings = alignSpokenCueTimings(cues, words, duration);
  if (!readRange || !words.length) return timings;
  const byId = new Map(timings.map((timing) => [timing.id, timing]));
  const windows = [];
  for (const [index, cue] of cues.entries()) {
    if (byId.has(cue.id)) continue;
    const first = Math.max(0, index - 1);
    const last = Math.min(cues.length - 1, index + 1);
    const previous = windows.at(-1);
    if (previous && first <= previous.last && cues[last].end - cues[previous.first].start < 22) previous.last = last;
    else windows.push({ first, last });
  }

  // Retry a bounded number of doubtful boundaries with a shorter audio context.
  for (const { first, last } of windows.slice(0, 12)) {
    const group = cues.slice(first, last + 1);
    const before = byId.get(cues[first - 1]?.id)?.end ?? 0;
    const after = byId.get(cues[last + 1]?.id)?.start ?? (duration || Infinity);
    const start = Math.max(0, group[0].start - 3);
    const end = Math.min(duration || Infinity, group.at(-1).end + 3);
    if (end <= start || end - start > 30) continue;
    const localWords = await readRange({ start, end }).catch(() => []);
    const local = alignSpokenCueTimings(group, localWords, duration).filter((timing) => timing.start >= before && timing.end <= after);
    const verifiedIds = new Set(local.map((timing) => timing.id));
    if (local.some((timing) => !byId.has(timing.id)) && group.every((cue) => !byId.has(cue.id) || verifiedIds.has(cue.id))) {
      for (const timing of local) byId.set(timing.id, timing);
    }
  }
  return cues.flatMap((cue) => byId.has(cue.id) ? [byId.get(cue.id)] : []);
}

function applyCueTimings(cues, timings, source = 'speech') {
  if (!Array.isArray(timings)) return cues;
  const byId = new Map(timings.filter(Boolean).map((timing) => [timing.id, timing]));
  return cues.map((cue) => {
    const timing = byId.get(cue.id);
    return timing && (source === 'manual' || timing.text === cue.text)
      && Number.isFinite(timing.start) && Number.isFinite(timing.end) && timing.start >= 0 && timing.end > timing.start
      ? { ...cue, start: timing.start, end: timing.end, timingSource: source } : cue;
  });
}

async function readSpeechWords({ video, ffmpeg, whisperFolder, run, onProgress, range }) {
  const whisper = path.join(whisperFolder, executable('whisper-cli'));
  const model = path.join(whisperFolder, whisperModel);
  if (!fs.existsSync(whisper) || !fs.existsSync(model)) throw new Error('本地语音模型未安装。');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lingualoop-align-'));
  const audio = path.join(temp, 'audio.wav');
  const output = path.join(temp, 'words');
  try {
    await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...(range ? ['-ss', String(range.start)] : []), '-i', video,
      ...(range ? ['-t', String(range.end - range.start)] : []), '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', audio]);
    await run(whisper, ['-m', model, '-f', audio, '-l', 'en', '-ng', '-t', '8', '-dtw', 'small.en', '-ojf', '-of', output, '-np', '-pp'], (line) => {
      const progress = /progress\s*=\s*(\d+)%/.exec(line);
      if (progress) onProgress?.(Number(progress[1]));
    });
    const words = whisperWords(JSON.parse(fs.readFileSync(`${output}.json`, 'utf8')));
    return range ? words.map((word) => ({ ...word, start: word.start + range.start, end: word.end + range.start })) : words;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

module.exports = { whisperWords, alignCueTimings, alignSpokenCueTimings, verifySpokenCueTimings, applyCueTimings, readSpeechWords };
