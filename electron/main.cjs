const { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, safeStorage, shell } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const httpsGet = require('node:https').get;
const path = require('node:path');
const { Readable } = require('node:stream');
const { alignTranslations, parseSubtitleFile, parseSubtitleText, segmentSpokenSentences } = require('./subtitles.cjs');
const { bilibiliVideo, partUrl, getBilibiliVideoDetails, isEnglishSubtitle, isManualBilibiliTrack, subtitleLanguage, bilibiliQrStatus, bilibiliQrRedirectCookies } = require('./bilibili.cjs');
const { generateLocalSubtitle } = require('./local-subtitles.cjs');
const { alignCueTimings, verifySpokenCueTimings, applyCueTimings, readSpeechWords } = require('./speech-alignment.cjs');
const { createTranslator } = require('./translation.cjs');
const { createCollection } = require('./collection.cjs');
const { AI_PROVIDER, describeAiConfig, requestDeepSeek } = require('./ai-config.cjs');
const { migrateLibrary } = require('./library-migration.cjs');
const { executable, resourceBin, whisperModel } = require('./native-tools.cjs');
const APP_NAME = '听懂口语';
const RESOURCE_ROOT = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'resources');
const BIN_ROOT = resourceBin(RESOURCE_ROOT, { packaged: app.isPackaged });
const APP_ICON = path.join(RESOURCE_ROOT, 'icons', 'listen-english.png');
const SAMPLE_LESSON_ID = 'sample-prison-survival';
const SAMPLE_VIDEO_ID = 'BV11yyUzkEpy';

app.setName(APP_NAME);
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const userData = path.join(app.getPath('appData'), 'lingualoop');
  fs.mkdirSync(userData, { recursive: true });
  app.setPath('userData', userData);
}
if (process.platform === 'win32') app.setAppUserModelId('com.lingualoop.desktop');
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
const localTranslator = createTranslator(path.join(BIN_ROOT, 'translation'));
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lingualoop-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

const mediaRegistry = new Map();
const openMediaStreams = new Map();
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.m4v']);
let mainWindow;
let aiWindow;
let aiStudyContext = null;
let libraryMigrating = false;
let libraryOperations = 0;

// Created once the app is ready: the word book, favourite sentences and
// learning log that used to live on the activation server.
let collection;

function getYtDlpPath() {
  const name = executable('yt-dlp');
  const bundled = path.join(BIN_ROOT, name);
  return fs.existsSync(bundled) ? bundled : name;
}

function hasFfmpeg() {
  return spawnSync(getFfmpegPath(), ['-version'], { windowsHide: true, stdio: 'ignore' }).status === 0;
}

function getFfmpegPath() {
  const bundled = path.join(BIN_ROOT, executable('ffmpeg'));
  return fs.existsSync(bundled) ? bundled : 'ffmpeg';
}

function whisperFolder() {
  return path.join(BIN_ROOT, 'whisper');
}

function hasSpeechModel() {
  const folder = whisperFolder();
  return fs.existsSync(path.join(folder, executable('whisper-cli'))) && fs.existsSync(path.join(folder, whisperModel));
}

function ocrTool() {
  if (process.platform === 'darwin') return path.join(BIN_ROOT, 'caption-ocr');
  if (process.platform !== 'win32') return null;
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'read-caption-frames.ps1')
    : path.join(__dirname, 'read-caption-frames.ps1');
}

function libraryRoot() {
  const preferred = readJson(path.join(app.getPath('userData'), 'library-location.json'), {})?.folder;
  if (typeof preferred === 'string' && path.isAbsolute(preferred)) return preferred;
  const root = path.join(app.getPath('userData'), 'library');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

function ensureLibraryAvailable() {
  if (libraryMigrating) throw new Error('正在搬运课程，请等待搬运完成。');
}

async function runLibraryOperation(operation) {
  ensureLibraryAvailable();
  libraryOperations += 1;
  try { return await operation(); }
  finally { libraryOperations -= 1; }
}

async function chooseLibraryFolder() {
  ensureLibraryAvailable();
  if (libraryOperations) throw new Error('请等待视频导入或删除完成，再更改课程目录。');
  libraryMigrating = true;
  try {
    const source = libraryRoot();
    if (!fs.existsSync(source)) throw new Error('找不到当前课程目录，请先连接原来的磁盘。');
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择新的课程目录',
      defaultPath: source,
      buttonLabel: '搬运到此文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    await releaseMediaForFolder(source);
    return await migrateLibrary(source, result.filePaths[0],
      (folder) => writeJson(path.join(app.getPath('userData'), 'library-location.json'), { folder }),
      (entry) => shell.trashItem(entry));
  } finally { libraryMigrating = false; }
}

async function discardRetiredYoutubeSettings() {
  const dataFolder = await fs.promises.realpath(app.getPath('userData'));
  await Promise.all([
    ['youtube-cookies.txt', false],
    [path.join('Partitions', 'youtube-verification'), true],
    ['browser-extension', true],
  ].map(async ([location, recursive]) => {
    const target = path.join(dataFolder, location);
    try {
      const parent = await fs.promises.realpath(path.dirname(target));
      if (parent === dataFolder || parent.startsWith(`${dataFolder}${path.sep}`)) {
        await fs.promises.rm(target, { recursive, force: true });
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('无法清理已移除的视频平台设置', error.code);
    }
  }));
}

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function aiConfigPath() { return path.join(app.getPath('userData'), 'ai-config.json'); }
function profilePath() { return path.join(app.getPath('userData'), 'profile.json'); }
const AVATAR_PRESETS = new Set(['rabbit', 'capybara', 'fox', 'person']);

function publicProfile() {
  const profile = readJson(profilePath(), {});
  const username = String(profile.username || '').trim().slice(0, 32) || 'Hi！';
  const avatarFile = profile.avatarFile && fs.existsSync(profile.avatarFile) ? profile.avatarFile : '';
  const avatarUrl = profile.avatarData || (avatarFile ? imageDataUrl(avatarFile) : undefined);
  const avatarChoice = AVATAR_PRESETS.has(profile.avatarChoice) ? profile.avatarChoice : avatarUrl ? 'custom' : 'rabbit';
  return { username, avatarChoice, avatarUrl };
}

function saveProfile(profile) {
  const current = readJson(profilePath(), {});
  const username = String(profile?.username || current.username || '').trim().slice(0, 32);
  if (!username) throw new Error('用户名不能为空。');
  writeJson(profilePath(), { ...current, username });
  return publicProfile();
}

function selectProfileAvatar(avatarChoice) {
  if (!AVATAR_PRESETS.has(avatarChoice) && !(avatarChoice === 'custom' && publicProfile().avatarUrl)) throw new Error('请选择可用的头像。');
  writeJson(profilePath(), { ...readJson(profilePath(), {}), avatarChoice });
  return publicProfile();
}

async function chooseProfileAvatar() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择头像', properties: ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const source = result.filePaths[0];
  if (fs.statSync(source).size > 8 * 1024 * 1024) throw new Error('头像图片不能超过 8 MB。');
  const extension = path.extname(source).toLowerCase() === '.jpeg' ? '.jpg' : path.extname(source).toLowerCase();
  if (!['.png', '.jpg', '.webp'].includes(extension)) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
  let image = nativeImage.createFromPath(source);
  if (image.isEmpty() && extension === '.webp') {
    const temporary = fs.mkdtempSync(path.join(app.getPath('temp'), 'lingualoop-avatar-'));
    const converted = path.join(temporary, 'avatar.png');
    try {
      await runProcess(getFfmpegPath(), ['-nostdin', '-v', 'error', '-i', source, '-frames:v', '1',
        '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=256:256", '-update', '1', converted], undefined, 10000);
      image = nativeImage.createFromPath(converted);
    } catch {
      throw new Error('无法读取这张 WebP 图片，请选择其他文件。');
    } finally {
      fs.rmSync(converted, { force: true });
      fs.rmdirSync(temporary);
    }
  }
  if (image.isEmpty()) throw new Error('无法读取这张图片，请选择其他文件。');
  const { width, height } = image.getSize();
  const size = Math.min(width, height);
  const square = image.crop({ x: Math.floor((width - size) / 2), y: Math.floor((height - size) / 2), width: size, height: size });
  const avatarData = square.resize({ width: 256, height: 256, quality: 'good' }).toDataURL();
  writeJson(profilePath(), { ...readJson(profilePath(), {}), avatarChoice: 'custom', avatarData });
  return publicProfile();
}

function protectSecret(token) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('当前系统无法加密保存 DeepSeek API Key。');
  return `encrypted:${safeStorage.encryptString(token).toString('base64')}`;
}

function revealSecret(value) {
  try {
    const [mode, encoded] = String(value || '').split(':', 2);
    const data = Buffer.from(encoded || '', 'base64');
    return mode === 'encrypted' ? safeStorage.decryptString(data) : '';
  } catch { return ''; }
}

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
  fs.renameSync(temporary, filePath);
}

function resolveLessonFolder(lessonId) {
  const root = path.resolve(libraryRoot());
  const safeId = String(lessonId || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(safeId)) throw new Error('课程编号无效。');
  const folder = path.resolve(root, safeId);
  if (!folder.startsWith(`${root}${path.sep}`)) throw new Error('课程路径无效。');
  return folder;
}

function mediaFileIn(folder, names, extensions) {
  for (const name of names || []) {
    if (!name) continue;
    const candidate = path.join(folder, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  if (!fs.existsSync(folder)) return undefined;
  return fs.readdirSync(folder).map((name) => path.join(folder, name)).find((file) => extensions.has(path.extname(file).toLowerCase()));
}

function isSampleVideo(metadata) {
  try {
    const video = bilibiliVideo(metadata.sourceUrl);
    return video?.id === SAMPLE_VIDEO_ID && video.part === 1;
  } catch { return false; }
}

function seedSampleLesson() {
  const data = app.getPath('userData');
  const marker = path.join(data, 'sample-lesson.json');
  if (fs.existsSync(marker)) return;
  const source = path.join(RESOURCE_ROOT, 'sample-lesson');
  if (!fs.existsSync(source)) {
    if (app.isPackaged) console.warn('安装包缺少示例课程');
    return;
  }
  const root = libraryRoot();
  const alreadyImported = fs.readdirSync(root, { withFileTypes: true }).some((entry) => {
    if (!entry.isDirectory()) return false;
    const folder = path.join(root, entry.name);
    const metadata = readJson(path.join(folder, 'session.json'), {});
    return isSampleVideo(metadata) && Boolean(mediaFileIn(folder, [metadata.videoFile], VIDEO_EXTENSIONS))
      && Boolean(readJson(path.join(folder, 'segments.json'), [])?.length);
  });
  if (!alreadyImported) {
    const files = ['video.mp4', 'video.jpg', 'video.en.vtt', 'segments.json', 'speech-timings.json', 'session.json'];
    const staging = fs.mkdtempSync(path.join(data, 'sample-lesson-'));
    try {
      for (const name of files) fs.copyFileSync(path.join(source, name), path.join(staging, name));
      fs.renameSync(staging, path.join(root, SAMPLE_LESSON_ID));
    } finally {
      if (fs.existsSync(staging)) {
        for (const name of files) fs.rmSync(path.join(staging, name), { force: true });
        fs.rmdirSync(staging);
      }
    }
  }
  writeJson(marker, { added: true });
}

function imageDataUrl(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  const mimeTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  const mimeType = mimeTypes[extension];
  if (!mimeType) return undefined;
  try { return `data:${mimeType};base64,${fs.readFileSync(filePath).toString('base64')}`; }
  catch { return undefined; }
}

function lessonSummary(folder) {
  const metadata = readJson(path.join(folder, 'session.json'), null);
  if (!metadata) return null;
  const progress = readJson(path.join(folder, 'progress.json'), { currentIndex: 0, completed: false, stats: {}, review: [], favorites: [] });
  const thumbnailFile = mediaFileIn(folder, [metadata.thumbnailFile], new Set(['.jpg', '.jpeg', '.png', '.webp']));
  return {
    id: path.basename(folder),
    title: metadata.title || '未命名视频',
    platform: metadata.platform || '网页视频',
    duration: Number(metadata.duration || 0),
    language: metadata.language || 'en',
    subtitleSource: metadata.subtitleSource || 'automatic',
    segmentCount: Number(metadata.segmentCount || 0),
    createdAt: metadata.createdAt,
    updatedAt: progress.updatedAt || metadata.createdAt,
    progress: metadata.segmentCount ? Math.round((Math.min(progress.currentIndex || 0, metadata.segmentCount) / metadata.segmentCount) * 100) : 0,
    completed: Boolean(progress.completed),
    isSample: isSampleVideo(metadata),
    // Thumbnails travel through IPC as self-contained data URLs. Keeping them
    // off the seekable video protocol avoids Chromium rendering valid JPEGs as
    // black frames after a Range request or protocol restart.
    thumbnailUrl: thumbnailFile ? imageDataUrl(thumbnailFile) : undefined,
    reviewCount: Array.isArray(progress.review) ? progress.review.length : 0,
    stats: progress.stats || {},
  };
}

function listLessons() {
  const root = libraryRoot();
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => lessonSummary(path.join(root, entry.name)))
    .filter(Boolean)
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')));
}

function lessonTimings(folder, segments) {
  const timings = readJson(path.join(folder, 'speech-timings.json'), []);
  const aligned = applyCueTimings(segments, timings);
  return {
    segments: applyCueTimings(aligned, readJson(path.join(folder, 'manual-timings.json'), []), 'manual'),
    matched: aligned.filter((segment) => segment.timingSource === 'speech').length,
  };
}

function loadLesson(lessonId) {
  const folder = resolveLessonFolder(lessonId);
  const metadata = readJson(path.join(folder, 'session.json'), null);
  if (!metadata) throw new Error('课程资料不存在或已经损坏。');
  const segments = readJson(path.join(folder, 'segments.json'), []);
  const videoFile = mediaFileIn(folder, [metadata.videoFile], VIDEO_EXTENSIONS);
  if (!segments.length) throw new Error('课程缺少字幕节点，请重新导入。');
  const timing = lessonTimings(folder, segments);
  const playerOptions = readJson(path.join(folder, 'player-options.json'), {});
  return {
    id: path.basename(folder),
    title: metadata.title,
    platform: metadata.platform,
    duration: Number(metadata.duration || 0),
    language: metadata.language,
    subtitleSource: metadata.subtitleSource || 'automatic',
    subtitleMethod: metadata.subtitleMethod,
    videoUrl: videoFile ? mediaUrlFor(videoFile) : '',
    segments: timing.segments,
    alignedSentences: timing.matched,
    subtitleMaskPercent: subtitleMaskPercent(playerOptions?.subtitleMaskPercent),
    folder,
    progress: readJson(path.join(folder, 'progress.json'), { currentIndex: 0, completed: false, stats: {}, review: [], favorites: [] }),
  };
}

async function calibrateTimings(segments, video, duration, onProgress) {
  const words = await readSpeechWords({ video, ffmpeg: getFfmpegPath(), whisperFolder: whisperFolder(), run: runProcess, onProgress });
  return alignCueTimings(segments, words, duration);
}

function subtitleMaskPercent(value) {
  return Number.isFinite(value) ? Math.round(Math.min(65, Math.max(0, value))) : 0;
}

function saveSubtitleMask(lessonId, value) {
  const folder = resolveLessonFolder(lessonId);
  if (!fs.existsSync(path.join(folder, 'session.json'))) throw new Error('课程不存在。');
  const file = path.join(folder, 'player-options.json');
  writeJson(file, { ...readJson(file, {}), subtitleMaskPercent: subtitleMaskPercent(value) });
}

function saveLessonProgress(lessonId, progress) {
  const folder = resolveLessonFolder(lessonId);
  if (!fs.existsSync(path.join(folder, 'session.json'))) throw new Error('课程不存在。');
  const safeProgress = {
    currentIndex: Math.max(0, Number(progress.currentIndex || 0)),
    completed: Boolean(progress.completed),
    stats: progress.stats && typeof progress.stats === 'object' ? progress.stats : {},
    review: Array.isArray(progress.review) ? progress.review.slice(0, 2000) : [],
    favorites: Array.isArray(progress.favorites) ? progress.favorites.slice(0, 2000) : [],
    updatedAt: new Date().toISOString(),
  };
  writeJson(path.join(folder, 'progress.json'), safeProgress);
  return safeProgress;
}

function internalTrashRoot() {
  const root = path.join(app.getPath('userData'), 'deleted-lessons');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

async function releaseMediaForFolder(folder) {
  const target = path.resolve(folder);
  const inFolder = (filePath) => path.resolve(filePath).startsWith(`${target}${path.sep}`);
  for (const [token, filePath] of mediaRegistry.entries()) {
    if (inFolder(filePath)) mediaRegistry.delete(token);
  }
  const closing = [];
  for (const [stream, filePath] of openMediaStreams) {
    if (!inFolder(filePath)) continue;
    closing.push(new Promise((resolve) => stream.once('close', resolve)));
    stream.destroy();
  }
  await Promise.all(closing);
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function deleteLesson(lessonId) {
  const folder = resolveLessonFolder(lessonId);
  if (!fs.existsSync(folder)) return false;
  await releaseMediaForFolder(folder);

  // Windows may reject shell.trashItem while Chromium is releasing a video or
  // thumbnail handle. Rename first so the lesson disappears from the library
  // immediately, then let the OS move the detached folder to the recycle bin.
  const detached = path.join(internalTrashRoot(), `${path.basename(folder)}-${Date.now()}`);
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      fs.renameSync(folder, detached);
      lastError = undefined;
      break;
    } catch (error) {
      // A custom library may live on a different volume from the private trash.
      if (error.code === 'EXDEV') {
        await shell.trashItem(folder);
        return true;
      }
      lastError = error;
      await wait(180 * (attempt + 1));
    }
  }
  if (lastError) {
    throw new Error(`无法释放课程文件，请关闭正在播放该视频的「听懂口语」窗口后重试。${lastError.code ? `（${lastError.code}）` : ''}`);
  }

  try {
    await shell.trashItem(detached);
  } catch {
    // The lesson remains recoverable in LinguaLoop's private deleted-lessons
    // folder when the Windows recycle-bin service is unavailable.
  }
  return true;
}

const defaultSettings = {
  theme: 'system',
  playbackSpeed: 1,
  replayCount: 1,
  autoPlayNext: true,
  startPaddingMs: 200,
  endPaddingMs: 300,
  subtitlePreference: 'en',
  spellingStrictness: 'normal',
};

const spellingLevels = new Set(['strict', 'normal', 'relaxed']);

function getSettings() {
  const settings = { ...defaultSettings, ...readJson(settingsPath(), {}) };
  if (!spellingLevels.has(settings.spellingStrictness)) settings.spellingStrictness = defaultSettings.spellingStrictness;
  return settings;
}

function saveSettings(settings) {
  const current = getSettings();
  const next = {
    ...current,
    theme: ['light', 'dark', 'system'].includes(settings.theme) ? settings.theme : current.theme,
    playbackSpeed: Math.min(2, Math.max(0.5, Number(settings.playbackSpeed || current.playbackSpeed))),
    replayCount: Math.min(3, Math.max(1, Number(settings.replayCount || current.replayCount))),
    autoPlayNext: Boolean(settings.autoPlayNext),
    startPaddingMs: Math.min(1500, Math.max(0, Number(settings.startPaddingMs ?? current.startPaddingMs))),
    endPaddingMs: Math.min(1500, Math.max(0, Number(settings.endPaddingMs ?? current.endPaddingMs))),
    subtitlePreference: String(settings.subtitlePreference || current.subtitlePreference).slice(0, 20),
    spellingStrictness: spellingLevels.has(settings.spellingStrictness) ? settings.spellingStrictness : current.spellingStrictness,
  };
  writeJson(settingsPath(), next);
  return next;
}

function capabilities() {
  const ytDlp = spawnSync(getYtDlpPath(), ['--version'], { windowsHide: true, encoding: 'utf8' });
  const bili = bilibiliLoginStatus();
  const ffmpegAvailable = hasFfmpeg();
  const libraryFolder = libraryRoot();
  return {
    desktop: true,
    ytDlpAvailable: ytDlp.status === 0,
    ytDlpVersion: ytDlp.status === 0 ? String(ytDlp.stdout || '').trim() : '',
    ffmpegAvailable,
    translationAvailable: localTranslator.ready(),
    ocrAvailable: ffmpegAvailable && Boolean(ocrTool() && fs.existsSync(ocrTool())),
    speechAvailable: ffmpegAvailable && hasSpeechModel(),
    libraryFolder,
    libraryAvailable: fs.existsSync(libraryFolder),
    bilibiliLoggedIn: bili.loggedIn,
    bilibiliName: bili.uname,
  };
}

function getAiKey() {
  const saved = readJson(aiConfigPath(), {});
  return saved?.provider === AI_PROVIDER ? revealSecret(saved.apiKey) : '';
}

async function askEnglishAssistant(question, context) {
  const prompt = String(question || '').trim();
  if (!prompt || prompt.length > 2000) throw new Error('问题不能为空或过长。');
  const apiKey = getAiKey();
  if (!apiKey) return { status: 'needs-key' };
  const contextText = String(context || '').trim();
  const text = await requestDeepSeek({
    apiKey,
    instructions: '你是中文母语英语学习者的快速助教。用简体中文回答单词、短语、句子和基础语法问题。先直接回答，再给最多2个简短例句，必要时标注英文原文。整体控制在300个中文字以内。',
    input: contextText ? `学习上下文：${contextText}\n\n问题：${prompt}` : prompt,
  });
  return { status: 'answer', text };
}

async function verifyAiConfig() {
  const apiKey = getAiKey();
  const config = describeAiConfig(apiKey);
  if (!apiKey) return { verified: false, message: '尚未配置 DeepSeek API Key。', config };
  try {
    await requestDeepSeek({ apiKey, instructions: '你是连通性测试助手。', input: '请只回复：连接正常', maxOutputTokens: 16 });
    return { verified: true, message: '连接正常。', config };
  } catch (error) {
    return { verified: false, message: error.message, config };
  }
}

async function saveAiKey(apiKey) {
  const key = String(apiKey || '').trim();
  if (key.length < 8 || key.length > 300 || /\s/.test(key)) throw new Error('API Key 格式不正确，请粘贴完整的 DeepSeek API Key。');
  writeJson(aiConfigPath(), { provider: AI_PROVIDER, apiKey: protectSecret(key), updatedAt: new Date().toISOString() });
  return verifyAiConfig();
}

function clearAiKey() {
  writeJson(aiConfigPath(), {});
  return describeAiConfig('');
}

async function exportWordbook() {
  const { text, count } = collection.exportWordText();
  if (!count) throw new Error('单词本里还没有可导出的单词。');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '导出单词本',
    defaultPath: path.join(app.getPath('documents'), '听懂口语-单词本.txt'),
    filters: [{ name: 'UTF-8 文本', extensions: ['txt'] }],
  });
  if (canceled || !filePath) return null;
  await fs.promises.writeFile(filePath, text, 'utf8');
  return { count };
}

// Each lesson keeps its own copy of its starred sentences in progress.json.
// Removing a sentence from the collection clears that copy too, so the star in
// the lesson and the review page cannot drift apart.
function removeSentence(itemId) {
  const id = String(itemId || '');
  const saved = collection.listSentences().find((item) => item.id === id);
  const split = id.lastIndexOf(':');
  const lessonId = saved?.lessonId || (split > 0 ? id.slice(0, split) : '');
  const segmentId = saved?.segmentId || (split > 0 ? id.slice(split + 1) : '');
  if (/^[a-zA-Z0-9._-]+$/.test(lessonId) && lessonId !== '.' && lessonId !== '..' && segmentId) {
    const file = path.join(resolveLessonFolder(lessonId), 'progress.json');
    const progress = readJson(file, null);
    if (Array.isArray(progress?.favorites)) {
      const favorites = progress.favorites.filter((item) => String(item.id) !== segmentId);
      if (favorites.length !== progress.favorites.length) writeJson(file, { ...progress, favorites });
    }
  }
  return collection.removeSentence(id);
}

// Releases up to 0.4.x kept favourite sentences on the activation server and
// only a copy inside each lesson's progress.json. When the local sentence
// store is created for the first time, seed it from those copies so existing
// favourites stay on the review page.
function seedSentenceStore() {
  if (collection.hasSentenceStore()) return;
  const seeds = [];
  for (const lesson of listLessons()) {
    const progress = readJson(path.join(resolveLessonFolder(lesson.id), 'progress.json'), {});
    for (const favorite of Array.isArray(progress?.favorites) ? progress.favorites : []) {
      if (!favorite?.text || favorite.id === undefined || favorite.id === null) continue;
      seeds.push({
        id: `${lesson.id}:${favorite.id}`,
        text: String(favorite.text),
        translation: String(favorite.translation || ''),
        videoTitle: lesson.title,
        startTime: String(favorite.time || ''),
        lessonId: lesson.id,
        segmentId: String(favorite.id),
        savedAt: progress.updatedAt || lesson.createdAt,
      });
    }
  }
  collection.importSentences(seeds);
}

// ---- B 站扫码登录 ----
// B 站的字幕轨（CC 字幕）只对登录用户开放，未登录时 yt-dlp 拿到的字幕列表恒为空。
// 通过官方扫码登录接口获取 Cookie，保存为 Netscape 格式供 yt-dlp 使用。
// 注意：这里用 node:https 而不是 fetch——Electron 主进程 fetch 的 Headers
// 对 Set-Cookie 的暴露行为不一致，原生 http 响应的 headers['set-cookie']
// 永远是字符串数组，登录 Cookie 不会丢。
const BILI_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const BILIBILI_LOGIN_REQUIRED = '请先在应用内扫码登录 B 站，再解析视频。';
let biliLoginSession = null;

function bilibiliCookiePath() { return path.join(app.getPath('userData'), 'bilibili-cookies.txt'); }
function bilibiliAccountPath() { return path.join(app.getPath('userData'), 'bilibili-account.json'); }

function bilibiliCookieArgs() {
  return fs.existsSync(bilibiliCookiePath()) ? ['--cookies', bilibiliCookiePath()] : [];
}

function biliRequest(url, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const request = httpsGet(url, { headers: { 'User-Agent': BILI_UA, ...extraHeaders } }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ statusCode: response.statusCode, headers: response.headers, body }));
    });
    request.on('error', reject);
    request.setTimeout(15000, () => request.destroy(new Error('网络请求超时')));
  });
}

function writeBilibiliCookies(setCookieHeaders) {
  const lines = ['# Netscape HTTP Cookie File'];
  const fallbackExpiry = Math.floor(Date.now() / 1000) + 180 * 24 * 3600;
  for (const raw of setCookieHeaders) {
    const segments = String(raw).split(';');
    const eq = segments[0].indexOf('=');
    if (eq < 1) continue;
    const name = segments[0].slice(0, eq).trim();
    const value = segments[0].slice(eq + 1).trim();
    if (!name || !value) continue;
    const expiresAttr = segments.slice(1).map((part) => part.trim().toLowerCase()).find((part) => part.startsWith('expires='));
    let expiry = expiresAttr ? Math.floor(new Date(expiresAttr.slice(8)).getTime() / 1000) : NaN;
    if (!Number.isFinite(expiry) || expiry <= 0) expiry = fallbackExpiry;
    lines.push(`.bilibili.com\tTRUE\t/\tTRUE\t${expiry}\t${name}\t${value}`);
  }
  if (!lines.some((line) => line.includes('\tSESSDATA\t'))) throw new Error('B 站没有返回可用的登录信息，请重新扫码。');
  fs.writeFileSync(bilibiliCookiePath(), `${lines.join('\n')}\n`, 'utf8');
}

function bilibiliCookieHeader() {
  if (!fs.existsSync(bilibiliCookiePath())) return '';
  const now = Date.now() / 1000;
  return fs.readFileSync(bilibiliCookiePath(), 'utf8').split(/\r?\n/)
    .map((line) => line.replace(/^#HttpOnly_/, ''))
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('\t'))
    .filter((parts) => parts.length >= 7 && parts[6] && (parts[4] === '0' || Number(parts[4]) > now))
    .map((parts) => `${parts[5]}=${parts[6]}`)
    .join('; ');
}

function hasBilibiliSession(cookie) {
  return /(?:^|; )SESSDATA=[^;]+/.test(cookie);
}

async function requireBilibiliLogin() {
  const cookie = bilibiliCookieHeader();
  if (!hasBilibiliSession(cookie)) throw new Error(BILIBILI_LOGIN_REQUIRED);
  let reply;
  try {
    const { body } = await biliRequest('https://api.bilibili.com/x/web-interface/nav', { Cookie: cookie, Referer: 'https://www.bilibili.com/' });
    reply = JSON.parse(body);
  } catch { throw new Error('暂时无法确认 B 站登录状态，请检查网络后重试。'); }
  if (reply?.code === -101 || reply?.data?.isLogin === false) {
    bilibiliLogout();
    throw new Error(BILIBILI_LOGIN_REQUIRED);
  }
  if (reply?.code !== 0 || reply.data?.isLogin !== true) throw new Error('暂时无法确认 B 站登录状态，请稍后重试。');
}

async function fetchBilibiliUname() {
  try {
    const cookie = bilibiliCookieHeader();
    if (!cookie) return '';
    const { body } = await biliRequest('https://api.bilibili.com/x/web-interface/nav', { Cookie: cookie });
    const payload = JSON.parse(body);
    return payload?.data?.isLogin ? String(payload.data.uname || '') : '';
  } catch {
    return '';
  }
}

async function startBilibiliLogin() {
  const { body } = await biliRequest('https://passport.bilibili.com/x/passport-login/web/qrcode/generate');
  const payload = JSON.parse(body);
  if (payload?.code !== 0 || !payload?.data?.url) throw new Error('获取登录二维码失败，请稍后重试。');
  const QRCode = require('qrcode');
  const qrcodeSvg = await QRCode.toString(payload.data.url, { type: 'svg', margin: 1 });
  biliLoginSession = { qrcodeKey: String(payload.data.qrcode_key), startedAt: Date.now() };
  return { qrcodeSvg };
}

async function pollBilibiliLogin() {
  if (!biliLoginSession) throw new Error('请先获取登录二维码。');
  const url = `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(biliLoginSession.qrcodeKey)}&rnd=${Date.now()}`;
  const { body, headers } = await biliRequest(url);
  const payload = JSON.parse(body);
  const status = bilibiliQrStatus(payload);
  if (status === 'error') throw new Error('B 站暂时无法确认扫码状态，请稍后重试。');
  if (status === 'ok') {
    const setCookies = Array.isArray(headers['set-cookie']) ? headers['set-cookie'] : [headers['set-cookie']].filter(Boolean);
    const cookies = setCookies.some((value) => /^SESSDATA=[^;]/.test(value))
      ? setCookies : [...setCookies, ...bilibiliQrRedirectCookies(payload.data.url)];
    writeBilibiliCookies(cookies);
    const uname = await fetchBilibiliUname();
    writeJson(bilibiliAccountPath(), { uname, savedAt: new Date().toISOString() });
    biliLoginSession = null;
    return { status: 'ok', uname };
  }
  if (status === 'expired') biliLoginSession = null;
  return { status };
}

function bilibiliLoginStatus() {
  if (!hasBilibiliSession(bilibiliCookieHeader())) return { loggedIn: false, uname: '' };
  const account = readJson(bilibiliAccountPath(), {});
  return { loggedIn: true, uname: String(account.uname || '') };
}

function bilibiliLogout() {
  fs.rmSync(bilibiliCookiePath(), { force: true });
  fs.rmSync(bilibiliAccountPath(), { force: true });
  biliLoginSession = null;
  return true;
}

// ---- B 站字幕直连 ----
// yt-dlp 的 B 站解析器拿不到 CC 字幕轨（wbi 接口限制），但官方 player API
// 带登录 Cookie 可以正常返回。这里在 B 站视频上绕过 yt-dlp 直接拉字幕。
async function biliApiJson(url) {
  const cookie = bilibiliCookieHeader();
  const { body } = await biliRequest(url, { ...(cookie ? { Cookie: cookie } : {}), Referer: 'https://www.bilibili.com/' });
  return JSON.parse(body);
}

async function biliSubtitleTracks(video, details) {
  if (!details || !bilibiliCookieHeader()) return [];
  const page = details.pages?.find((entry) => Number(entry.page) === video.part);
  const cid = page?.cid || (video.part === 1 ? details.cid : null);
  if (!cid) return [];
  const key = details.bvid ? `bvid=${details.bvid}` : `aid=${video.id.slice(2)}`;
  const responses = await Promise.allSettled(['v2', 'wbi/v2'].map((endpoint) =>
    biliApiJson(`https://api.bilibili.com/x/player/${endpoint}?${key}&cid=${cid}`)));
  const tracks = new Map();
  for (const response of responses) {
    if (response.status !== 'fulfilled' || response.value?.code !== 0) continue;
    const subtitles = response.value.data?.subtitle?.subtitles;
    if (!Array.isArray(subtitles)) continue;
    for (const item of subtitles) {
      if (!item?.subtitle_url || !/^[a-z0-9_-]{1,80}$/i.test(item.lan || '')) continue;
      if (!URL.canParse(item.subtitle_url, 'https://www.bilibili.com')) continue;
      const source = isManualBilibiliTrack(item) ? 'manual' : 'automatic';
      const subtitleUrl = new URL(item.subtitle_url, 'https://www.bilibili.com');
      if (subtitleUrl.protocol !== 'https:' || subtitleUrl.username || subtitleUrl.password || subtitleUrl.port
        || !/\.(bilibili\.com|hdslb\.com|bilivideo\.com|biliapi\.net)$/.test(subtitleUrl.hostname)) continue;
      const trackId = `${source}:${item.lan.toLowerCase()}`;
      if (!tracks.has(trackId)) tracks.set(trackId, { language: item.lan, source, subtitleUrl: subtitleUrl.href });
    }
  }
  return [...tracks.values()];
}

function vttTimestamp(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) * 1000));
  const h = Math.floor(total / 3600000);
  const m = Math.floor(total / 60000) % 60;
  const s = Math.floor(total / 1000) % 60;
  const ms = total % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

async function downloadBilibiliSubtitle(track) {
  const { body } = await biliRequest(track.subtitleUrl, { Referer: 'https://www.bilibili.com/' });
  const payload = JSON.parse(body);
  const entries = Array.isArray(payload?.body) ? payload.body : [];
  if (!entries.length) return null;
  const valid = entries
    .filter((entry) => entry?.content && Number.isFinite(Number(entry.from)) && Number.isFinite(Number(entry.to)));
  const cues = valid
    .filter((entry) => Number(entry.to) > Number(entry.from) && String(entry.content).trim())
    .map((entry, index) => `${index + 1}\n${vttTimestamp(entry.from)} --> ${vttTimestamp(entry.to)}\n${String(entry.content).trim()}`);
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

function assertBilibiliUrl(value) {
  // 用户常直接粘贴「【标题】https://…」这类分享文本，先提取其中的 URL：
  // 从 http(s):// 开始，到空白、中文或全角字符为止（保留查询参数，B 站链接
  // 去掉 vd_source 等参数会触发 412 风控）。
  const candidate = String(value || '').match(/https?:\/\/[^\s　-〿一-鿿＀-￯]+/i)?.[0] || String(value || '').trim();
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('请粘贴完整的 B 站视频链接。');
  }
  const host = parsed.hostname;
  const isBilibili = host === 'b23.tv' || host === 'bilibili.com' || host.endsWith('.bilibili.com');
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port || !isBilibili) {
    throw new Error('链接导入支持 B 站视频。已保存的视频可以从本地导入。');
  }
  return parsed.toString();
}

function runProcess(binary, args, onLine, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    let stdout = '';
    let stderr = '';
    let stdoutBuffer = '';
    let stderrBuffer = '';
    let timedOut = false;
    const timeout = timeoutMs && setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);

    const consume = (kind, chunk) => {
      const text = chunk.toString('utf8');
      if (kind === 'stdout') stdout += text;
      else stderr += text;
      let buffer = (kind === 'stdout' ? stdoutBuffer : stderrBuffer) + text;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      if (kind === 'stdout') stdoutBuffer = buffer;
      else stderrBuffer = buffer;
      for (const line of lines) onLine?.(line.trim());
    };

    child.stdout.setEncoding('utf8').on('data', (chunk) => consume('stdout', chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => consume('stderr', chunk));
    child.on('error', (error) => { clearTimeout(timeout); reject(new Error(`无法启动下载组件：${error.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (stdoutBuffer) onLine?.(stdoutBuffer.trim());
      if (stderrBuffer) onLine?.(stderrBuffer.trim());
      if (timedOut) reject(new Error('等待视频平台响应超时，请重试。'));
      else if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(toFriendlyDownloadError(stderr || stdout)));
    });
  });
}

function toFriendlyDownloadError(output) {
  const lower = output.toLowerCase();
  if (lower.includes('429') || lower.includes('too many requests')) return '视频平台暂时限制了访问频率，请稍后重试。';
  if (lower.includes('unsupported url')) return '暂不支持这个链接，或链接不是可播放的视频页面。';
  if (/http error (403|412)|sign in|login|cookies/.test(lower)) {
    return '视频平台暂时限制了链接读取。可以保存视频后导入本地文件。';
  }
  if (lower.includes('subtitles') && lower.includes('not available')) return '检测到的字幕暂时无法下载，请更换字幕语言后重试。';
  if (lower.includes('private video') || lower.includes('not available') || lower.includes('unavailable')) {
    return '视频不可访问，可能是私密、已删除、地区限制或链接已失效。';
  }
  const concise = output.split(/\r?\n/).filter(Boolean).slice(-3).join(' ');
  return concise ? `视频处理失败：${concise.slice(0, 360)}` : '视频处理失败，请检查网络和链接后重试。';
}

function safeFilePart(value) {
  return String(value || 'video')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 80) || 'video';
}

function mediaUrlFor(filePath) {
  const token = crypto.randomUUID();
  mediaRegistry.set(token, filePath);
  return `lingualoop-media://asset/${token}`;
}

const MEDIA_TYPES = {
  '.mp4': 'video/mp4', '.m4v': 'video/x-m4v', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
};

function openMediaBody(filePath, range) {
  const stream = fs.createReadStream(filePath, range);
  openMediaStreams.set(stream, filePath);
  stream.once('close', () => openMediaStreams.delete(stream));
  return Readable.toWeb(stream);
}

function localMediaResponse(filePath, request) {
  const size = fs.statSync(filePath).size;
  const extension = path.extname(filePath).toLowerCase();
  const type = MEDIA_TYPES[extension] || 'application/octet-stream';
  const commonHeaders = { 'Accept-Ranges': 'bytes', 'Content-Type': type, 'Cache-Control': 'no-store' };
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(extension)) {
    const headers = { 'Content-Type': type, 'Content-Length': String(size), 'Cache-Control': 'private, max-age=3600' };
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(fs.readFileSync(filePath), { status: 200, headers });
  }
  const range = request.headers.get('range');
  if (!range) {
    const headers = { ...commonHeaders, 'Content-Length': String(size) };
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(openMediaBody(filePath), { status: 200, headers });
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
  if (!match) return new Response(null, { status: 416, headers: { ...commonHeaders, 'Content-Range': `bytes */${size}` } });
  let start;
  let end;
  if (!match[1] && match[2]) {
    const suffixLength = Math.min(size, Number(match[2]));
    start = size - suffixLength;
    end = size - 1;
  } else {
    start = Number(match[1] || 0);
    end = match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
    return new Response(null, { status: 416, headers: { ...commonHeaders, 'Content-Range': `bytes */${size}` } });
  }
  const headers = { ...commonHeaders, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) };
  if (request.method === 'HEAD') return new Response(null, { status: 206, headers });
  return new Response(openMediaBody(filePath, { start, end }), { status: 206, headers });
}

async function inspectVideo(rawUrl) {
  const url = assertBilibiliUrl(rawUrl);
  await requireBilibiliLogin();
  const { stdout } = await runProcess(getYtDlpPath(), [
    '--dump-single-json',
    '--no-playlist',
    '--skip-download',
    '--no-progress',
    '--no-warnings',
    '--socket-timeout', '12',
    ...bilibiliCookieArgs(), '--no-write-subs', '--no-write-auto-subs', '--simulate',
    url,
  ], undefined, 35_000);
  const jsonStart = stdout.indexOf('{');
  if (jsonStart < 0) throw new Error('没有读到视频信息，请确认链接可以在浏览器中正常播放。');
  let metadata;
  try {
    metadata = JSON.parse(stdout.slice(jsonStart));
  } catch {
    throw new Error('视频信息解析失败，请稍后重试。');
  }
  const sourceUrl = metadata.webpage_url ? assertBilibiliUrl(metadata.webpage_url) : url;
  const video = bilibiliVideo(sourceUrl, metadata.id);
  const details = video ? await getBilibiliVideoDetails(video, biliApiJson) : null;
  const parts = details?.pages?.length > 1 ? details.pages.map((page) => ({
    number: Number(page.page), title: String(page.part), url: partUrl(video, page.page),
  })) : undefined;
  const info = {
    id: String(metadata.id || crypto.randomUUID()),
    title: metadata.title || '未命名视频',
    duration: Number(metadata.duration || 0),
    thumbnail: metadata.thumbnail || undefined,
    uploader: metadata.uploader || metadata.channel || undefined,
    platform: 'Bilibili',
    sourceUrl: video && parts ? partUrl(video, video.part) : sourceUrl,
    parts,
    part: parts ? video.part : undefined,
  };
  const explicitPart = [url, sourceUrl].some((address) => /^[1-9]\d*$/.test(new URL(address).searchParams.get('p') || ''));
  return { info, video, details, explicitPart };
}

async function importBilibiliVideo(event, url) {
  const { info, video, details, explicitPart } = await inspectVideo(url);
  if (info.parts && !explicitPart) return { state: 'choose-part', video: info };
  const tracks = video && details ? await biliSubtitleTracks(video, details) : [];
  const preferred = String(getSettings().subtitlePreference || 'en').toLowerCase();
  const englishTracks = tracks.filter((track) => isEnglishSubtitle(track.language)).sort((a, b) =>
    Number(b.source === 'manual') - Number(a.source === 'manual')
    || Number(subtitleLanguage(b.language) === preferred) - Number(subtitleLanguage(a.language) === preferred));
  const chinese = tracks.filter((track) => /^(zh|chi|zho)([-_]|$)/i.test(subtitleLanguage(track.language)));
  const translationTrack = chinese.find((track) => track.source === 'manual' && /^zh-(hans|cn)$/i.test(track.language))
    || chinese.find((track) => track.source === 'manual');
  const session = await downloadVideo(event, { ...info, englishTracks, translationTrack });
  return { state: 'imported', session };
}

async function importLocalVideo(event) {
  const selection = await dialog.showOpenDialog(mainWindow, {
    title: '导入本地视频', properties: ['openFile'],
    filters: [{ name: '视频', extensions: [...VIDEO_EXTENSIONS].map((extension) => extension.slice(1)) }],
  });
  if (selection.canceled || !selection.filePaths[0]) return null;
  const video = selection.filePaths[0];
  const extension = path.extname(video).toLowerCase();
  if (!VIDEO_EXTENSIONS.has(extension) || !fs.statSync(video).isFile()) throw new Error('请选择 MP4、WebM、MKV、MOV 或 M4V 视频。');
  return downloadVideo(event, { id: 'local', title: path.basename(video, path.extname(video)), localVideo: video });
}

async function downloadVideo(event, { id, title, duration: sourceDuration, sourceUrl = '', localVideo, englishTracks = [], translationTrack }) {
  let language = 'en';
  let subtitleSource = 'automatic';
  let method = 'track';
  const ffmpegAvailable = hasFfmpeg();
  const ffmpegBinary = getFfmpegPath();

  const root = libraryRoot();
  if (!fs.existsSync(root)) throw new Error('找不到课程目录，请检查磁盘连接。');
  const folder = fs.mkdtempSync(path.join(root, `${safeFilePart(id)}-`));
  const folderName = path.basename(folder);
  const report = (percent, message) => {
    if (!event.sender.isDestroyed()) event.sender.send('study:download-progress', { percent, speed: '', eta: '', message });
  };
  const format = ffmpegAvailable
    ? 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[height<=720]/best'
    : 'b[height<=720][vcodec!=none][acodec!=none]/best[vcodec!=none][acodec!=none]';
  const args = [
    '--no-playlist',
    '--newline',
    ...bilibiliCookieArgs(),
    '--write-thumbnail',
    '--no-write-subs',
    '--no-write-auto-subs',
    '--format',
    format,
    '--output',
    path.join(folder, 'video.%(ext)s'),
    '--progress-template',
    'download:__LINGUALOOP_PROGRESS__%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
  ];
  if (ffmpegAvailable) {
    if (path.isAbsolute(ffmpegBinary)) args.push('--ffmpeg-location', path.dirname(ffmpegBinary));
    args.push('--merge-output-format', 'mp4', '--convert-subs', 'vtt', '--convert-thumbnails', 'jpg');
  }
  args.push(sourceUrl);

  const listFiles = () => fs.readdirSync(folder).map((name) => path.join(folder, name));
  try {
    let subtitleFile;
    let segments;
    let translationSubtitleFile;
    if (englishTracks.length) {
      report(0, '正在读取 B 站英文字幕…');
      for (const track of englishTracks) {
        const english = await downloadBilibiliSubtitle(track).catch(() => null);
        if (!english) continue;
        const parsed = parseSubtitleText(english, '.vtt').filter((cue) => /[A-Za-z]/.test(cue.text));
        if (!parsed.length) continue;
        segments = parsed;
        language = track.language;
        subtitleSource = track.source;
        subtitleFile = path.join(folder, `video.${language}.vtt`);
        fs.writeFileSync(subtitleFile, english, 'utf8');
        break;
      }
      if (segments && translationTrack) {
        const translation = await downloadBilibiliSubtitle(translationTrack).catch(() => null);
        if (translation) {
          translationSubtitleFile = path.join(folder, `video.${translationTrack.language}.vtt`);
          fs.writeFileSync(translationSubtitleFile, translation, 'utf8');
        }
      }
    }

    if (!segments && !ffmpegAvailable) throw new Error('没有读到可用的英文字幕轨，本机字幕识别需要 FFmpeg。');

    if (localVideo) {
      report(0, '正在复制本地视频…');
      await fs.promises.copyFile(localVideo, path.join(folder, `video${path.extname(localVideo).toLowerCase()}`));
    } else await runProcess(getYtDlpPath(), args, (line) => {
      const marker = '__LINGUALOOP_PROGRESS__';
      const index = line.indexOf(marker);
      if (index < 0) return;
      const [rawPercent, speed = '', eta = ''] = line.slice(index + marker.length).split('|');
      const percent = Number.parseFloat(rawPercent.replace('%', '').trim());
      if (!event.sender.isDestroyed()) event.sender.send('study:download-progress', {
        percent: Number.isFinite(percent) ? percent : 0,
        speed: speed.trim(),
        eta: eta.trim(),
        message: '正在下载视频与字幕…',
      });
    });

    const videoFile = listFiles().find((file) => VIDEO_EXTENSIONS.has(path.extname(file).toLowerCase()));
    if (!videoFile) throw new Error('没有找到可播放的视频文件。');
    let duration = Number(sourceDuration) || 0;
    if (localVideo) {
      const probe = path.isAbsolute(ffmpegBinary) ? path.join(path.dirname(ffmpegBinary), executable('ffprobe')) : 'ffprobe';
      const result = await runProcess(probe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nk=1:nw=1', videoFile])
        .catch(() => null);
      duration = Number(result?.stdout.trim()) || 0;
    }
    let timings = [];
    if (!segments) {
      const ocrScript = ocrTool();
      const output = path.join(folder, 'video.en.vtt');
      const methods = [];
      if (hasSpeechModel()) methods.push('speech');
      if (ocrScript && fs.existsSync(ocrScript)) methods.push('ocr');
      let lastError;
      for (const candidate of methods) {
        try {
          const words = await generateLocalSubtitle({
            method: candidate, video: videoFile, folder, duration,
            ffmpeg: ffmpegBinary, whisperFolder: whisperFolder(), ocrScript, run: runProcess, progress: report,
          });
          const cues = parseSubtitleFile(output).filter((cue) => /[A-Za-z]/.test(cue.text));
          let generated = cues;
          if (candidate === 'speech') {
            generated = segmentSpokenSentences(cues);
            const status = '正在检查整句和首尾单词…';
            report(0, status);
            timings = await verifySpokenCueTimings(generated, words, duration, (range) => readSpeechWords({
              video: videoFile, ffmpeg: ffmpegBinary, whisperFolder: whisperFolder(), run: runProcess, range,
            }));
            const verified = new Set(timings.map((timing) => timing.id));
            generated = generated.filter((cue) => verified.has(cue.id));
          }
          if (!generated.length) throw new Error('没有识别到可用于听写的英文。');
          segments = generated;
          subtitleFile = output;
          method = candidate;
          break;
        } catch (error) {
          lastError = error;
          fs.rmSync(output, { force: true });
        }
      }
      if (!segments) throw new Error('没有获取到可用于听写的英文字幕，请试试其他英文视频。', { cause: lastError });
    }
    const thumbnailFile = listFiles().find((file) => ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(file).toLowerCase()));
    if (translationSubtitleFile && translationSubtitleFile !== subtitleFile) {
      const translationSegments = parseSubtitleFile(translationSubtitleFile);
      segments = alignTranslations(segments, translationSegments);
    }
    if (!duration) duration = segments.reduce((end, cue) => Math.max(end, cue.end), 0);
    if (method !== 'speech' && ffmpegAvailable) {
      const status = '正在用原声校准字幕时间…';
      report(0, status);
      timings = await calibrateTimings(segments, videoFile, duration, (percent) => report(percent, status)).catch(() => []);
    }
    if (timings.length) writeJson(path.join(folder, 'speech-timings.json'), timings);

    writeJson(path.join(folder, 'segments.json'), segments);
    writeJson(path.join(folder, 'session.json'), {
      title,
      sourceUrl,
      language,
      platform: localVideo ? '本地视频' : 'Bilibili',
      duration,
      subtitleSource,
      subtitleMethod: method,
      translationLanguage: translationSubtitleFile ? translationTrack.language : undefined,
      videoFile: path.basename(videoFile),
      subtitleFile: path.basename(subtitleFile),
      translationSubtitleFile: translationSubtitleFile ? path.basename(translationSubtitleFile) : undefined,
      thumbnailFile: thumbnailFile ? path.basename(thumbnailFile) : undefined,
      segmentCount: segments.length,
      createdAt: new Date().toISOString(),
    });
    writeJson(path.join(folder, 'progress.json'), { currentIndex: 0, completed: false, stats: {}, review: [], favorites: [], updatedAt: new Date().toISOString() });

    return loadLesson(folderName);
  } catch (error) {
    if (fs.existsSync(folder)) fs.rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

function externalBrowser({ url }) {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url).catch(() => {});
  return { action: 'deny' };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#f5f5f0',
    icon: APP_ICON,
    title: APP_NAME,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(externalBrowser);
  if (process.env.VITE_DEV_SERVER_URL) mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function normalizeAiContext(context) {
  if (!context || typeof context !== 'object') return null;
  const safe = (value) => String(value || '').trim().slice(0, 1200);
  return { videoTitle: safe(context.videoTitle), previous: safe(context.previous), current: safe(context.current), next: safe(context.next) };
}

function updateAiContext(context) {
  aiStudyContext = normalizeAiContext(context);
  if (aiWindow && !aiWindow.isDestroyed()) aiWindow.webContents.send('ai:context-updated', aiStudyContext);
  return aiStudyContext;
}

function createAiWindow(context) {
  if (context) updateAiContext(context);
  if (aiWindow && !aiWindow.isDestroyed()) {
    aiWindow.show();
    aiWindow.focus();
    return;
  }
  aiWindow = new BrowserWindow({
    width: 570,
    height: 720,
    minWidth: 440,
    minHeight: 560,
    backgroundColor: '#f5f5f0',
    icon: APP_ICON,
    title: `${APP_NAME} · AI 英语助教`,
    autoHideMenuBar: true,
    parent: mainWindow,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  aiWindow.webContents.setWindowOpenHandler(externalBrowser);
  if (process.env.VITE_DEV_SERVER_URL) aiWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}/#ai`);
  else aiWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: 'ai' });
  aiWindow.webContents.once('did-finish-load', () => aiWindow?.webContents.send('ai:context-updated', aiStudyContext));
  aiWindow.on('closed', () => { aiWindow = undefined; });
}

app.whenReady().then(() => {
  if (!primaryInstance) return;
  void discardRetiredYoutubeSettings().catch((error) => console.warn('无法清理已移除的视频平台设置', error.code));
  collection = createCollection(app.getPath('userData'));
  try { seedSampleLesson(); }
  catch (error) { console.warn('无法准备示例课程', error.code || error.message); }
  seedSentenceStore();
  protocol.handle('lingualoop-media', (request) => {
    const address = new URL(request.url);
    const token = address.pathname.split('/').filter(Boolean).pop();
    const filePath = token ? mediaRegistry.get(token) : undefined;
    if (!filePath || !fs.existsSync(filePath)) return new Response('Media not found', { status: 404 });
    try { return localMediaResponse(filePath, request); }
    catch { return new Response('Media unavailable', { status: 500 }); }
  });

  ipcMain.handle('study:import-bilibili', (event, url) => runLibraryOperation(() => importBilibiliVideo(event, url)));
  ipcMain.handle('study:import-local', (event) => runLibraryOperation(() => importLocalVideo(event)));
  ipcMain.handle('library:list', () => listLessons());
  ipcMain.handle('library:load', (_event, lessonId) => { ensureLibraryAvailable(); return loadLesson(lessonId); });
  ipcMain.handle('library:save-subtitle-mask', (_event, id, value) => runLibraryOperation(() => saveSubtitleMask(id, value)));
  ipcMain.handle('library:save-progress', (_event, lessonId, progress) => runLibraryOperation(() => saveLessonProgress(lessonId, progress)));
  ipcMain.handle('library:delete', (_event, lessonId) => runLibraryOperation(() => deleteLesson(lessonId)));
  ipcMain.handle('library:choose-folder', () => chooseLibraryFolder());
  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('settings:save', (_event, settings) => saveSettings(settings || {}));
  ipcMain.handle('app:capabilities', () => capabilities());
  ipcMain.handle('profile:get', () => publicProfile());
  ipcMain.handle('profile:save', (_event, profile) => saveProfile(profile));
  ipcMain.handle('profile:select-avatar', (_event, avatarChoice) => selectProfileAvatar(avatarChoice));
  ipcMain.handle('profile:choose-avatar', () => chooseProfileAvatar());
  ipcMain.handle('bili:login-start', () => startBilibiliLogin());
  ipcMain.handle('bili:login-poll', () => pollBilibiliLogin());
  ipcMain.handle('bili:logout', () => bilibiliLogout());
  ipcMain.handle('study:translate', (_event, text) => localTranslator.translate(text));
  ipcMain.handle('ai:ask', (_event, question, context) => askEnglishAssistant(question, context));
  ipcMain.handle('ai:open-window', (_event, context) => { createAiWindow(context); return true; });
  ipcMain.handle('ai:update-context', (_event, context) => updateAiContext(context));
  ipcMain.handle('ai:get-context', () => aiStudyContext);
  ipcMain.handle('ai:get-config', () => describeAiConfig(getAiKey()));
  ipcMain.handle('ai:save-key', (_event, apiKey) => saveAiKey(apiKey));
  ipcMain.handle('ai:verify', () => verifyAiConfig());
  ipcMain.handle('ai:clear-key', () => clearAiKey());
  ipcMain.handle('wordbook:list', () => collection.listWords());
  ipcMain.handle('wordbook:export', () => exportWordbook());
  ipcMain.handle('wordbook:save', (_event, entry) => collection.saveWord(entry));
  ipcMain.handle('wordbook:remove', (_event, wordId) => collection.removeWord(wordId));
  ipcMain.handle('sentences:list', () => collection.listSentences());
  ipcMain.handle('sentences:save', (_event, item) => collection.saveSentence(item));
  ipcMain.handle('sentences:remove', (_event, itemId) => runLibraryOperation(() => removeSentence(itemId)));
  ipcMain.handle('learning:statistics', () => collection.learningStatistics());
  ipcMain.handle('learning:record', (_event, item) => collection.recordLearningEvent(item));
  // Not wired to the desktop interface yet; ready for the redesigned review flow.
  ipcMain.handle('collection:review', (_event, event) => collection.reviewItem(event));
  ipcMain.handle('study:open-folder', async (_event, folder) => {
    const root = path.resolve(libraryRoot());
    const target = path.resolve(String(folder || ''));
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
      throw new Error('不能打开学习资料目录以外的位置。');
    }
    const error = await shell.openPath(target);
    if (error) throw new Error('无法打开课程目录，请检查磁盘连接。');
  });

  createWindow();
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
