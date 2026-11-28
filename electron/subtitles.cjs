const fs = require('node:fs');
const path = require('node:path');

function parseTimestamp(value) {
  const normalized = value.trim().replace(',', '.');
  const parts = normalized.split(':').map(Number);
  if (parts.some(Number.isNaN)) return Number.NaN;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0];
}

function decodeEntities(text) {
  const entities = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&nbsp;': ' ',
  };
  return text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (match) => entities[match] || match);
}

function cleanText(text) {
  const decoded = decodeEntities(
    text
      .replace(/<\d{2}:\d{2}(?::\d{2})?[.,]\d{3}>/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\{\\[^}]+}/g, '')
      .replace(/\\N/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  // 自动字幕里的 ">>" 是换人说话标记。
  return decoded.replace(/(^|\s)>>+\s*/g, '$1').replace(/\s+/g, ' ').trim();
}

function parseVtt(content) {
  const blocks = content.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((line) => line.trimEnd());
    const timingIndex = lines.findIndex((line) => line.includes('-->'));
    if (timingIndex < 0) continue;
    const [rawStart, rawEnd] = lines[timingIndex].split('-->');
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd.split(/\s+/)[1] || rawEnd);
    const text = cleanText(lines.slice(timingIndex + 1).join(' '));
    if (Number.isFinite(start) && Number.isFinite(end) && text) cues.push({ start, end, text });
  }
  return cues;
}

function parseSrt(content) {
  return parseVtt(content);
}

function parseAss(content) {
  const cues = [];
  let format = [];
  for (const line of content.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (/^Format:/i.test(line)) {
      format = line.slice(line.indexOf(':') + 1).split(',').map((item) => item.trim().toLowerCase());
      continue;
    }
    if (!/^Dialogue:/i.test(line)) continue;
    const raw = line.slice(line.indexOf(':') + 1).trim();
    const fields = raw.split(',');
    const startIndex = Math.max(1, format.indexOf('start'));
    const endIndex = Math.max(2, format.indexOf('end'));
    const textIndex = format.indexOf('text') >= 0 ? format.indexOf('text') : 9;
    const start = parseTimestamp(fields[startIndex] || '');
    const end = parseTimestamp(fields[endIndex] || '');
    const text = cleanText(fields.slice(textIndex).join(','));
    if (Number.isFinite(start) && Number.isFinite(end) && text) cues.push({ start, end, text });
  }
  return cues;
}

function parseJson3(content) {
  const data = JSON.parse(content);
  const cues = [];
  for (const event of data.events || []) {
    const start = Number(event.tStartMs || 0) / 1000;
    const end = start + Number(event.dDurationMs || 0) / 1000;
    const text = cleanText((event.segs || []).map((segment) => segment.utf8 || '').join(''));
    if (end > start && text) cues.push({ start, end, text });
  }
  return cues;
}

function normalizeCueText(text) {
  return text.toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ' ').trim();
}

function hasChinese(text) {
  return /\p{Script=Han}/u.test(text);
}

function hasEnglish(text) {
  return /[A-Za-z]/.test(text);
}

function splitBilingualCue(cue) {
  if (!hasChinese(cue.text) || !hasEnglish(cue.text)) return null;
  const firstChinese = cue.text.search(/\p{Script=Han}/u);
  const firstEnglish = cue.text.search(/[A-Za-z]/);
  const englishFirst = firstEnglish >= 0 && firstEnglish < firstChinese;
  const boundary = englishFirst ? firstChinese : firstEnglish;
  const english = cleanText(englishFirst ? cue.text.slice(0, boundary) : cue.text.slice(boundary));
  const translation = cleanText(englishFirst ? cue.text.slice(boundary) : cue.text.slice(0, boundary));
  return english && translation ? { english: { ...cue, text: english }, chinese: { ...cue, text: translation } } : null;
}

function alignTranslations(englishCues, chineseCues) {
  if (!chineseCues.length) return englishCues;
  return englishCues.map((cue) => {
    let matches = chineseCues.filter((translation) => Math.min(cue.end, translation.end) - Math.max(cue.start, translation.start) > 0.08);
    if (!matches.length) {
      const midpoint = (cue.start + cue.end) / 2;
      const nearest = [...chineseCues].sort((left, right) => Math.abs((left.start + left.end) / 2 - midpoint) - Math.abs((right.start + right.end) / 2 - midpoint))[0];
      if (nearest && Math.abs((nearest.start + nearest.end) / 2 - midpoint) <= 1) matches = [nearest];
    }
    const translation = [...new Set(matches.map((item) => item.text.trim()).filter(Boolean))].join(' ').trim();
    return translation ? { ...cue, translation } : cue;
  });
}

function prepareCues(rawCues) {
  const sorted = rawCues
    .filter((cue) => cue.end > cue.start && cue.text)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const deduped = [];

  for (const cue of sorted) {
    const current = { ...cue, text: cleanText(cue.text) };
    if (!current.text || /^\[[^\]]+\]$/.test(current.text) || /^\([^\)]+\)$/.test(current.text)) continue;
    const previous = deduped[deduped.length - 1];
    if (!previous) {
      deduped.push(current);
      continue;
    }

    const previousText = normalizeCueText(previous.text);
    const currentText = normalizeCueText(current.text);
    const overlaps = current.start <= previous.end + 0.25;
    if (currentText === previousText && current.start <= previous.end + 1) {
      previous.end = Math.max(previous.end, current.end);
      continue;
    }
    if (overlaps && currentText.startsWith(previousText) && currentText.length > previousText.length) {
      previous.text = current.text;
      previous.end = Math.max(previous.end, current.end);
      continue;
    }
    if (overlaps && previousText.startsWith(currentText)) {
      previous.end = Math.max(previous.end, current.end);
      continue;
    }
    deduped.push(current);
  }

  const grouped = [];
  for (const cue of deduped) {
    const previous = grouped[grouped.length - 1];
    const previousEndsSentence = previous && /[.!?。！？][\"'’”)]?$/.test(previous.text);
    const closeTogether = previous && cue.start - previous.end <= 0.45;
    const combinedDuration = previous ? cue.end - previous.start : 0;
    const combinedLength = previous ? `${previous.text} ${cue.text}`.length : 0;
    if (previous && !previousEndsSentence && closeTogether && combinedDuration <= 12 && combinedLength <= 150) {
      previous.text = `${previous.text} ${cue.text}`.replace(/\s+/g, ' ').trim();
      previous.end = cue.end;
    } else {
      grouped.push({ ...cue });
    }
  }

  return grouped.map((cue, index) => ({ id: index + 1, ...cue }));
}

const englishSentences = new Intl.Segmenter('en', { granularity: 'sentence' });
const sentenceEnd = /[.!?]["'’”)]*$/;
const interruptedEnd = /(?:\.{2,}|…)["'’”)]*$/;
const attribution = /^(?:(?:he|she|they|I)\s+)?(?:says?|said|asks?|asked|repl(?:y|ies|ied)|added|answered)\b/i;
const danglingEnd = /\b(?:a|an|the|my|your|our|their|of|and|or|but)\.$/i;
const namedAttribution = /^[A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){0,2}\s+(?:says|said|asks|asked)\b/u;

function segmentSpokenSentences(cues) {
  const sentences = [];
  let text = '';
  let spans = [];

  function emitSentences() {
    const ranges = [];
    for (const { segment, index } of englishSentences.segment(text)) {
      const value = segment.trim();
      const first = index + segment.indexOf(value);
      const last = first + value.length;
      if (!/[A-Za-z]/.test(value)) continue;
      const previous = ranges.at(-1);
      if (previous && (/^[A-Z]\.$/.test(previous.text) && namedAttribution.test(value)
        || /[?!]["”]$/.test(previous.text) && attribution.test(value))) {
        previous.text += ` ${value}`;
        previous.last = last;
      } else if (previous && danglingEnd.test(previous.text)) {
        previous.text = `${previous.text.slice(0, -1)} ${value}`;
        previous.last = last;
      } else {
        ranges.push({ text: value, first, last });
      }
    }
    let cursor = 0;
    for (const { text: sentence, first, last } of ranges) {
      if (!sentenceEnd.test(sentence) || interruptedEnd.test(sentence) || danglingEnd.test(sentence)) continue;
      if (/^["'“‘(]*[a-z]/.test(sentence) && (first === 0 || attribution.test(sentence))) continue;
      while (cursor < spans.length - 1 && spans[cursor].to <= first) cursor += 1;
      const start = cueTime(spans[cursor], first);
      while (cursor < spans.length - 1 && spans[cursor].to < last) cursor += 1;
      const end = cueTime(spans[cursor], last);
      if (end > start) sentences.push({ id: sentences.length + 1, start, end, text: sentence });
    }
    text = '';
    spans = [];
  }

  // Ordinary pauses can occur between a clause and its continuation.
  for (const cue of cues) {
    const words = cue.text.trim();
    if (!words || cue.end <= cue.start) continue;
    if (spans.length && cue.start - spans.at(-1).cue.end > 12) emitSentences();
    if (text) text += ' ';
    spans.push({ from: text.length, to: text.length + words.length, cue });
    text += words;
  }
  emitSentences();
  return sentences;
}

function cueTime(span, offset) {
  const { start, end } = span.cue;
  return start + (end - start) * ((offset - span.from) / (span.to - span.from));
}

function parseSubtitleFile(filePath) {
  return parseSubtitleText(fs.readFileSync(filePath, 'utf8'), path.extname(filePath).toLowerCase());
}

function parseSubtitleText(content, extension) {
  let cues;
  if (extension === '.vtt') cues = parseVtt(content);
  else if (extension === '.srt') cues = parseSrt(content);
  else if (extension === '.ass' || extension === '.ssa') cues = parseAss(content);
  else if (extension === '.json' || extension === '.json3') cues = parseJson3(content);
  else throw new Error(`不支持的字幕格式：${extension || '未知格式'}`);
  const englishCues = [];
  const chineseCues = [];
  let bilingual = false;
  for (const cue of cues) {
    const split = splitBilingualCue(cue);
    if (split) { bilingual = true; englishCues.push(split.english); chineseCues.push(split.chinese); }
    else if (hasChinese(cue.text) && !hasEnglish(cue.text)) chineseCues.push(cue);
    else englishCues.push(cue);
  }
  if (bilingual && englishCues.length && chineseCues.length) return alignTranslations(prepareCues(englishCues), prepareCues(chineseCues));
  return prepareCues(cues);
}

module.exports = {
  cleanText,
  parseVtt,
  parseSrt,
  parseAss,
  parseJson3,
  prepareCues,
  segmentSpokenSentences,
  alignTranslations,
  splitBilingualCue,
  parseSubtitleFile,
  parseSubtitleText,
};
