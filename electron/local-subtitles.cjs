const fs = require('node:fs');
const path = require('node:path');
const { whisperWords } = require('./speech-alignment.cjs');
const { executable, whisperModel } = require('./native-tools.cjs');

const FRAMES_PER_SECOND = 4;

function toVttTime(seconds) {
  const milliseconds = Math.round(seconds * 1000);
  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor(milliseconds / 60000) % 60;
  const wholeSeconds = Math.floor(milliseconds / 1000) % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(milliseconds % 1000).padStart(3, '0')}`;
}

function cuesToVtt(cues) {
  return 'WEBVTT\n\n' + cues.map(({ start, end, text }) =>
    `${toVttTime(start)} --> ${toVttTime(end)}\n${text}\n\n`).join('');
}

function captionKey(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function captionCues(frames, fps, duration) {
  const texts = frames.map((value) => {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return /[a-z]{2}/i.test(text) ? text : '';
  });
  for (let index = 1; index < texts.length - 1; index += 1) {
    if (!texts[index] && captionKey(texts[index - 1]) === captionKey(texts[index + 1])) texts[index] = texts[index - 1];
  }
  const cues = [];
  for (let start = 0; start < texts.length;) {
    const first = texts[start];
    const key = captionKey(first);
    let end = start + 1;
    while (end < texts.length && captionKey(texts[end]) === key) end += 1;
    if (key && end - start >= 2) {
      const variants = new Map();
      for (const text of texts.slice(start, end)) variants.set(text, (variants.get(text) || 0) + 1);
      const [text] = [...variants.entries()].sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)[0];
      const from = start / fps;
      const to = Math.min(end / fps, duration || Infinity);
      if (to > from) cues.push({ start: from, end: to, text });
    }
    start = end;
  }
  return cues;
}

async function generateLocalSubtitle({ method, video, folder, duration, ffmpeg, whisperFolder, ocrScript, run, progress }) {
  const output = path.join(folder, 'video.en.vtt');
  if (method === 'speech') {
    const whisper = path.join(whisperFolder, executable('whisper-cli'));
    const model = path.join(whisperFolder, whisperModel);
    if (!fs.existsSync(whisper) || !fs.existsSync(model)) throw new Error('本地语音模型未安装，请更新 「听懂口语」。');
    const audio = path.join(folder, 'speech.wav');
    const outputPrefix = output.slice(0, -4);
    const wordFile = `${outputPrefix}.json`;
    progress(0, '正在提取音频…');
    try {
      await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...(/^https:\/\//.test(video) ? ['-rw_timeout', '15000000'] : []),
        '-i', video, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', audio]).catch((error) => {
        throw Object.assign(new Error('暂时无法读取视频音频。', { cause: error }), { code: 'ASR_AUDIO' });
      });
      progress(0, '正在本机转写英文…');
      await run(whisper, ['-m', model, '-f', audio, '-l', 'en', '-ng', '-t', '8', '-dtw', 'small.en', '-ovtt', '-ojf', '-of', outputPrefix, '-pp'], (line) => {
        const match = /progress\s*=\s*(\d+)%/.exec(line);
        if (match) progress(Number(match[1]), '正在本机转写英文…');
      });
      return fs.existsSync(wordFile) ? whisperWords(JSON.parse(fs.readFileSync(wordFile, 'utf8'))) : [];
    } finally {
      fs.rmSync(audio, { force: true });
      fs.rmSync(wordFile, { force: true });
    }
  }

  if (!ocrScript || !fs.existsSync(ocrScript)) throw new Error('当前系统未安装画面字幕识别组件。');
  const frames = path.join(folder, 'caption-frames');
  const json = path.join(frames, 'captions.json');
  fs.mkdirSync(frames);
  try {
    progress(0, '正在提取画面字幕区域…');
    await run(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-i', video,
      '-vf', `fps=${FRAMES_PER_SECOND}:start_time=0,crop=iw:trunc(ih/5/2)*2:0:ih-oh,scale=1600:-2`,
      '-q:v', '3', path.join(frames, '%09d.jpg'),
    ]);
    progress(0, '正在识别画面英文字幕…');
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const windows = process.platform === 'win32';
    const command = windows ? powershell : ocrScript;
    const args = windows ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ocrScript, '-Frames', frames, '-Output', json] : [frames, json];
    await run(command, args, (line) => {
      const match = /^LINGUALOOP_OCR_PROGRESS=(\d+)$/.exec(line);
      if (match) progress(Number(match[1]), '正在识别画面英文字幕…');
    }).catch((error) => {
      if (error.message.includes('LINGUALOOP_OCR_NO_ENGLISH')) throw new Error('Windows 尚未安装英语 OCR 语言包。');
      throw error;
    });
    const cues = captionCues(JSON.parse(fs.readFileSync(json, 'utf8')), FRAMES_PER_SECOND, duration);
    if (!cues.length) throw new Error('画面底部没有检测到英文字幕。');
    fs.writeFileSync(output, cuesToVtt(cues), 'utf8');
  } finally {
    // This directory is created in the current lesson and contains only generated frames.
    fs.rmSync(frames, { recursive: true, force: true });
  }
}

module.exports = { captionCues, cuesToVtt, generateLocalSubtitle };
