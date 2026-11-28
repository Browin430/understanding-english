export type SubtitleSource = 'manual' | 'automatic';
export type SubtitleMethod = 'track' | 'ocr' | 'speech';

export interface VideoInfo {
  id: string;
  title: string;
  duration: number;
  thumbnail?: string;
  uploader?: string;
  platform: string;
  sourceUrl: string;
  parts?: Array<{ number: number; title: string; url: string }>;
  part?: number;
}

export interface StudySegment {
  id: number;
  start: number;
  end: number;
  text: string;
  translation?: string;
  timingSource?: 'speech' | 'manual';
}

export interface DownloadProgress {
  percent: number;
  speed: string;
  eta: string;
  message: string;
}

export interface StudySession {
  id: string;
  title: string;
  platform: string;
  duration: number;
  language: string;
  subtitleSource: SubtitleSource;
  subtitleMethod?: SubtitleMethod;
  alignedSentences?: number;
  subtitleMaskPercent?: number;
  videoUrl: string;
  segments: StudySegment[];
  folder: string;
  progress: LessonProgress;
}

export interface LessonProgress {
  currentIndex: number;
  completed: boolean;
  stats: Record<string, number>;
  review: Array<{ id: number; text: string; time: string; errors: number; revealed: boolean }>;
  favorites: Array<{ id: number; text: string; time: string; errors: number; revealed: boolean }>;
  updatedAt?: string;
}

export interface LessonSummary {
  id: string;
  title: string;
  platform: string;
  duration: number;
  language: string;
  subtitleSource: SubtitleSource;
  segmentCount: number;
  createdAt: string;
  updatedAt: string;
  progress: number;
  completed: boolean;
  thumbnailUrl?: string;
  isSample?: boolean;
  reviewCount: number;
  stats: Record<string, number>;
}

export type SpellingStrictness = 'strict' | 'normal' | 'relaxed';

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  playbackSpeed: number;
  replayCount: number;
  autoPlayNext: boolean;
  startPaddingMs: number;
  endPaddingMs: number;
  subtitlePreference: string;
  spellingStrictness: SpellingStrictness;
}

export interface AppCapabilities {
  desktop: boolean;
  ytDlpAvailable: boolean;
  ytDlpVersion: string;
  ffmpegAvailable: boolean;
  ocrAvailable: boolean;
  speechAvailable: boolean;
  translationAvailable: boolean;
  libraryFolder: string;
  libraryAvailable: boolean;
  bilibiliLoggedIn: boolean;
  bilibiliName: string;
}

export type AvatarChoice = 'rabbit' | 'capybara' | 'fox' | 'person' | 'custom';
export interface UserProfile { username: string; avatarChoice: AvatarChoice; avatarUrl?: string; }

export interface BilibiliLoginPollResult { status: 'waiting' | 'scanned' | 'ok' | 'expired'; uname?: string; }

export interface WordAnalysis { word: string; translation: string; partOfSpeech: string; note: string; }
export interface SentenceAnalysis { translation: string; words: WordAnalysis[]; }
// Spaced-repetition state kept with every saved word and sentence.
export interface ReviewSchedule { dueAt?: string; repetitions?: number; intervalDays?: number; ease?: number; lapses?: number; lastResult?: string | null; }
export interface SavedWord extends WordAnalysis, ReviewSchedule { id: string; sentence: string; savedAt: string; }
export interface SavedSentence extends ReviewSchedule {
  id: string; text: string; translation: string; videoTitle: string; startTime: string;
  lessonId: string; segmentId: string; savedAt: string; updatedAt?: string;
}
export type ReviewKind = 'word' | 'sentence';
export type ReviewItem = SavedWord | SavedSentence;
export interface AiStudyContext { videoTitle: string; previous: string; current: string; next: string; }
export interface AiConfig { available: boolean; model: string; keyHint: string; }
export interface AiKeyCheck { verified: boolean; message: string; config: AiConfig; }
export type AiAnswer = { status: 'answer'; text: string } | { status: 'needs-key' };

export interface SessionStats {
  total: number;
  firstTryCorrect: number;
  replays: number;
  reveals: number;
}

export interface LinguaLoopApi {
  getLearningStatistics: () => Promise<LearningStatistics>;
  recordLearningEvent: (event: { kind: ReviewKind; id: string; remembered: boolean }) => Promise<boolean>;
  importBilibiliVideo: (url: string) => Promise<{ state: 'choose-part'; video: VideoInfo } | { state: 'imported'; session: StudySession }>;
  importLocalVideo: () => Promise<StudySession | null>;
  translateText: (text: string) => Promise<string>;
  listLessons: () => Promise<LessonSummary[]>;
  loadLesson: (lessonId: string) => Promise<StudySession>;
  saveSubtitleMask: (id: string, value: number) => Promise<void>;
  saveLessonProgress: (lessonId: string, progress: LessonProgress) => Promise<LessonProgress>;
  deleteLesson: (lessonId: string) => Promise<boolean>;
  chooseLibraryFolder: () => Promise<{ folder: string; retainedOriginals: boolean } | null>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (settings: AppSettings) => Promise<AppSettings>;
  getCapabilities: () => Promise<AppCapabilities>;
  getProfile: () => Promise<UserProfile>;
  saveProfile: (profile: Pick<UserProfile, 'username'>) => Promise<UserProfile>;
  selectProfileAvatar: (choice: AvatarChoice) => Promise<UserProfile>;
  chooseProfileAvatar: () => Promise<UserProfile | null>;
  biliLoginStart: () => Promise<{ qrcodeSvg: string }>;
  biliLoginPoll: () => Promise<BilibiliLoginPollResult>;
  biliLogout: () => Promise<boolean>;
  askAi: (question: string, context?: string) => Promise<AiAnswer>;
  openAiWindow: (context?: AiStudyContext) => Promise<boolean>;
  updateAiContext: (context: AiStudyContext) => Promise<AiStudyContext>;
  getAiContext: () => Promise<AiStudyContext | null>;
  onAiContext: (listener: (context: AiStudyContext | null) => void) => () => void;
  getAiConfig: () => Promise<AiConfig>;
  saveAiKey: (apiKey: string) => Promise<AiKeyCheck>;
  verifyAiConfig: () => Promise<AiKeyCheck>;
  clearAiKey: () => Promise<AiConfig>;
  listWords: () => Promise<SavedWord[]>;
  exportWordbook: () => Promise<{ count: number } | null>;
  saveWord: (entry: Omit<SavedWord, 'id' | 'savedAt' | keyof ReviewSchedule>) => Promise<SavedWord>;
  removeWord: (wordId: string) => Promise<boolean>;
  listSentences: () => Promise<SavedSentence[]>;
  saveSentence: (item: SavedSentence) => Promise<SavedSentence>;
  removeSentence: (itemId: string) => Promise<boolean>;
  reviewItem: (event: { kind: ReviewKind; id: string; remembered: boolean }) => Promise<ReviewItem>;
  onDownloadProgress: (listener: (progress: DownloadProgress) => void) => () => void;
  openFolder: (folder: string) => Promise<void>;
}

export interface LearningDay { date: string; words: number; sentences: number; newWords: number; }
export interface LearningStatistics { days: LearningDay[]; totals: { words: number; sentences: number; newWords: number }; }

declare global {
  interface Window {
    linguaLoop: LinguaLoopApi;
  }
}
