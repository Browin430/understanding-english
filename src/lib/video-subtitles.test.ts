import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { playbackWindow } from './playback-timing';

const require = createRequire(import.meta.url);
const { bilibiliVideo, partUrl, getBilibiliVideoDetails, isEnglishSubtitle, isManualEnglishSubtitle, isManualBilibiliTrack, bilibiliQrStatus, bilibiliQrRedirectCookies } = require('../../electron/bilibili.cjs');
const { captionCues, cuesToVtt } = require('../../electron/local-subtitles.cjs');
const { parseVtt, segmentSpokenSentences } = require('../../electron/subtitles.cjs');
const { whisperWords, alignCueTimings, verifySpokenCueTimings, applyCueTimings } = require('../../electron/speech-alignment.cjs');

describe('Bilibili imports', () => {
  it('keeps the BV identifier and selected part separate', () => {
    const video = bilibiliVideo('https://www.bilibili.com/video/BV1ji421Y7y7?vd_source=test', 'BV1ji421Y7y7_p2');
    expect(video).toMatchObject({ id: 'BV1ji421Y7y7', part: 2 });
    expect(partUrl(video, 3)).toBe('https://www.bilibili.com/video/BV1ji421Y7y7?vd_source=test&p=3');
    expect(bilibiliVideo(partUrl(video, 3), 'BV1ji421Y7y7_p2').part).toBe(3);
    expect(isEnglishSubtitle('ai-en')).toBe(true);
    expect(isEnglishSubtitle('danmaku')).toBe(false);
  });

  it('reads part names and caption IDs from the page list when video details are blocked', async () => {
    const video = bilibiliVideo('https://www.bilibili.com/video/BV1ji421Y7y7?p=2');
    const pages = [{ page: 1, cid: 100, part: 'First' }, { page: 2, cid: 200, part: 'Second' }];
    const visited: string[] = [];
    const result = await getBilibiliVideoDetails(video, async (url: string) => {
      visited.push(new URL(url).pathname);
      if (visited.length === 1) throw new Error('412');
      return { code: 0, data: pages };
    });
    expect(result).toEqual({ bvid: video.id, pages });
    expect(visited).toEqual(['/x/web-interface/view', '/x/player/pagelist']);
  });

  it('accepts only confirmed manual English captions', () => {
    expect(isManualBilibiliTrack({ type: 0, lan: 'en-US', lan_doc: '英语' })).toBe(true);
    expect(isManualBilibiliTrack({ type: 1, lan: 'en', lan_doc: '英语' })).toBe(false);
    expect(isManualBilibiliTrack({ type: 0, lan: 'ai-en', lan_doc: '英语' })).toBe(false);
    expect(isManualBilibiliTrack({ type: 0, lan: 'en', lan_doc: '英语（自动生成）' })).toBe(false);
    expect(isManualBilibiliTrack({ lan: 'en', lan_doc: '英语' })).toBe(false);
    expect(isManualEnglishSubtitle({ language: 'en-US', source: 'manual' })).toBe(true);
    expect(isManualEnglishSubtitle({ language: 'zh-Hans', source: 'manual' })).toBe(false);
    expect(isManualEnglishSubtitle({ language: 'en', source: 'automatic' })).toBe(false);
  });

  it('distinguishes a successful QR status request from a confirmed login', () => {
    expect(bilibiliQrStatus({ code: 0, data: { code: 86101 } })).toBe('waiting');
    expect(bilibiliQrStatus({ code: 0, data: { code: 86090 } })).toBe('scanned');
    expect(bilibiliQrStatus({ code: 0, data: { code: 86038 } })).toBe('expired');
    expect(bilibiliQrStatus({ code: 0, data: { code: 0 } })).toBe('ok');
    expect(bilibiliQrStatus({ code: 0 })).toBe('error');
  });

  it('reads a confirmed callback from the Bilibili login service only', () => {
    expect(bilibiliQrRedirectCookies('https://passport.biligame.com/crossDomain?SESSDATA=%61%2Cb&bili_jct=example&unrelated=ignored'))
      .toEqual(['SESSDATA=a%2Cb', 'bili_jct=example']);
    expect(bilibiliQrRedirectCookies('https://passport.biligame.com.example.test/crossDomain?SESSDATA=example')).toEqual([]);
  });
});

describe('OCR caption timings', () => {
  it('bridges a dropped frame, discards isolated text and bounds the last cue', () => {
    const frames = ['', 'Hello!', '', 'Hello!', '', 'Logo', '', 'Goodbye.', 'Goodbye.'];
    const cues = captionCues(frames, 4, 2.2);
    expect(cues).toEqual([
      { start: 0.25, end: 1, text: 'Hello!' },
      { start: 1.75, end: 2.2, text: 'Goodbye.' },
    ]);
    expect(parseVtt(cuesToVtt(cues))).toEqual(cues);
  });
});

describe('alignment with the original audio', () => {
  it('joins a sentence split across Whisper cues and keeps its actual last word', () => {
    const cues = segmentSpokenSentences([
      { start: 0, end: 4, text: 'Are you ready? I left the keys in' },
      { start: 4, end: 8, text: 'my coat. Could you get them?' },
    ]);
    expect(cues.map((cue: { text: string }) => cue.text)).toEqual(['Are you ready?', 'I left the keys in my coat.', 'Could you get them?']);
    const words = ['i', 'left', 'the', 'keys', 'in', 'my', 'coat'].map((word, index) => ({ word, start: 2.4 + index * .4, end: 2.6 + index * .4 }));
    const [timing] = alignCueTimings([cues[1]], words, 8);
    expect(timing.end).toBeCloseTo(5);
    expect(timing.end).toBeGreaterThan(4);
  });

  it('keeps a mid-sentence pause longer than three seconds and splits at the sentence end', () => {
    const cues = segmentSpokenSentences([
      { start: 0, end: 2, text: 'I thought you would' },
      { start: 5.1, end: 7, text: 'remember to call.' },
      { start: 9, end: 10, text: 'Hello again.' },
    ]);
    expect(cues).toEqual([
      { id: 1, start: 0, end: 7, text: 'I thought you would remember to call.' },
      { id: 2, start: 9, end: 10, text: 'Hello again.' },
    ]);
  });

  it('skips clipped and abandoned sentences and keeps a question with its attribution', () => {
    const cues = segmentSpokenSentences([
      { start: 0, end: 2, text: 'here for another practice session.' },
      { start: 2, end: 5, text: '"What are you doing?" says Bob.' },
      { start: 5, end: 6, text: 'Well, I was going to...' },
      { start: 6, end: 7, text: 'Let me start again.' },
      { start: 7, end: 8, text: 'And now I have to' },
    ]);
    expect(cues.map((cue: { text: string }) => cue.text)).toEqual(['"What are you doing?" says Bob.', 'Let me start again.']);
  });

  it('rechecks a collapsed timestamp and skips a sentence whose last word cannot be verified', async () => {
    const cues = [
      { id: 1, start: 1, end: 2, text: 'We can talk.' },
      { id: 2, start: 2, end: 3, text: 'We can leave.' },
    ];
    const words = [
      { word: 'we', start: 1, end: 1 }, { word: 'can', start: 1, end: 1 }, { word: 'talk', start: 1, end: 1 },
      { word: 'we', start: 2, end: 2.1 }, { word: 'can', start: 2.1, end: 2.3 }, { word: 'wait', start: 2.4, end: 2.8 },
    ];
    const recovered = [
      { word: 'we', start: 1, end: 1.1 }, { word: 'can', start: 1.1, end: 1.3 }, { word: 'talk', start: 1.3, end: 1.7 },
      ...words.slice(3),
    ];
    expect(await verifySpokenCueTimings(cues, words, 4, async () => recovered)).toEqual([
      { ...cues[0], end: 1.7 },
    ]);
  });

  it('extends a short OCR cue across all its matched spoken words', () => {
    const original = { id: 5, text: 'Thanks for watching my videos.', start: 15, end: 16.5 };
    const words = whisperWords({ transcription: [{ tokens: [
      { text: ' Thanks', offsets: { from: 12610, to: 14000 } },
      { text: ' for', offsets: { from: 14000, to: 15000 } },
      { text: ' watching', offsets: { from: 15000, to: 16500 } },
      { text: ' my', offsets: { from: 17000, to: 18000 } },
      { text: ' videos', offsets: { from: 18100, to: 19450 } },
      { text: '.', offsets: { from: 19450, to: 19500 } },
    ] }] });
    const timings = alignCueTimings([original], words, 40);
    expect(applyCueTimings([original], timings)).toEqual([{ ...original, start: 12.61, end: 19.45, timingSource: 'speech' }]);
    expect(original.end).toBe(16.5);
  });

  it('retains the original timing when the audio words cannot match', () => {
    const original = { id: 6, text: 'This phrase is missing.', start: 5, end: 6 };
    const speech = [{ word: 'unrelated', start: 5, end: 6 }];
    expect(applyCueTimings([original], alignCueTimings([original], speech, 20))).toEqual([original]);
  });

  it('keeps a manual correction after automatic calibration', () => {
    const original = { id: 4, text: 'A complete line.', start: 7, end: 8 };
    const aligned = applyCueTimings([original], [{ ...original, start: 5, end: 8 }]);
    expect(applyCueTimings(aligned, [{ id: 4, start: 5.2, end: 8.15 }], 'manual')).toEqual([
      { ...original, start: 5.2, end: 8.15, timingSource: 'manual' },
    ]);
  });
});

describe('dictation playback', () => {
  it('leaves room for the first and last word within the gaps between sentences', () => {
    const cue = { start: 6, end: 12.36, timingSource: 'speech' } as const;
    const { start, end } = playbackWindow(cue, 510, 200, 300,
      { ...cue, end: 5.7 }, { ...cue, start: 12.76 });
    expect(start).toBeCloseTo(5.85);
    expect(end).toBeCloseTo(12.56);
    const isolated = playbackWindow(cue, 510, 200, 300);
    expect(isolated.start).toBeCloseTo(5.8);
    expect(isolated.end).toBeCloseTo(12.66);
  });

  it('honors a hand-adjusted boundary exactly within the media duration', () => {
    expect(playbackWindow({ start: 8.1, end: 10.2, timingSource: 'manual' }, 10, 200, 300))
      .toEqual({ start: 8.1, end: 10 });
  });
});
