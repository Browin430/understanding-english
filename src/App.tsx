import { FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BarChart3, BookMarked, BookOpen,
  Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Download, Eye, EyeOff, FileText, FolderOpen, HardDrive, LogOut,
  Headphones, Home, Keyboard, Library, Link2, ListVideo, MoreHorizontal,
  MessageCircle, Pause, Play, QrCode, RotateCcw, Search, Send, Settings, SkipForward, Sparkles, Sun, Trash2,
  Star, Upload, UserRound, Volume2, X, Zap,
} from 'lucide-react';
import thumbnail from './assets/mock-video-thumbnail.webp';
import appIcon from '../resources/icons/listen-english.png';
import rabbitAvatar from './assets/avatars/rabbit.webp';
import capybaraAvatar from './assets/avatars/capybara.webp';
import foxAvatar from './assets/avatars/fox.webp';
import personAvatar from './assets/avatars/person.webp';
import { AnswerVocabulary } from './AnswerVocabulary';
import { AssistantReply } from './AssistantReply';
import { AI_MODEL_LABEL, AiKeyPrompt, AiKeySettings } from './AiKeySettings';
import { LearningStatisticsPage } from './LearningStatisticsPage';
import { PlayerSubtitleMask } from './PlayerSubtitleMask';
import { RecommendedChannels } from './RecommendedChannels';
import { playbackWindow } from './lib/playback-timing';
import { compareAnswer, normalizeAnswer, passesSpellingCheck } from './lib/text';
import { mockSentenceAnalysis } from './lib/language';
import type { AiStudyContext, AppCapabilities, AppSettings, AvatarChoice, BilibiliLoginPollResult, DownloadProgress, LessonProgress, LessonSummary, SavedWord, SentenceAnalysis, SpellingStrictness, StudySession, UserProfile, VideoInfo } from './types/study';

type Page = 'home' | 'library' | 'review' | 'wordbook' | 'statistics' | 'settings' | 'study' | 'complete';
type Filter = 'All' | 'In Progress' | 'Completed';
type Theme = 'light' | 'dark' | 'system';
type Feedback = 'idle' | 'passed' | 'almost' | 'retry';

interface Segment { id: number; start: number; end: number; text: string; translation?: string; timingSource?: 'speech' | 'manual'; previous?: string; next?: string; }
interface ReviewRecord { id: number; text: string; time: string; errors: number; revealed: boolean; lessonId?: string; lessonTitle?: string; translation?: string; syncId?: string; }
interface SessionStats { firstTry: number; replayed: number; usedAnswer: number; practiced: number; startedAt: number; totalTimeSeconds?: number; }

const desktopApi = typeof window !== 'undefined' ? window.linguaLoop : undefined;
const defaultProfile: UserProfile = { username: 'Hi！', avatarChoice: 'rabbit' };
const avatarOptions = [
  { id: 'rabbit', label: '兔子', image: rabbitAvatar },
  { id: 'capybara', label: '卡皮巴拉', image: capybaraAvatar },
  { id: 'person', label: '人物', image: personAvatar },
  { id: 'fox', label: '狐狸', image: foxAvatar },
] as const;
const defaultSettings: AppSettings = { theme: 'system', playbackSpeed: 1, replayCount: 1, autoPlayNext: true, startPaddingMs: 200, endPaddingMs: 300, subtitlePreference: 'en', spellingStrictness: 'normal' };
const spellingOptions: { value: SpellingStrictness; label: string }[] = [
  { value: 'strict', label: '严格' }, { value: 'normal', label: '正常' }, { value: 'relaxed', label: '宽松' },
];

function savedSentenceId(item: ReviewRecord) {
  return item.syncId || `${item.lessonId || 'mock'}:${item.id}`;
}
function ipcMessage(value: unknown) {
  const text = value instanceof Error ? value.message : String(value);
  return text.replace(/^Error invoking remote method '[^']+': Error:\s*/, '');
}

const segments: Segment[] = [
  { id: 1, start: 5.2, end: 8.6, text: 'You probably understand more English than you think.' },
  { id: 2, start: 9.1, end: 13.4, text: 'But understanding and speaking are two very different skills.' },
  { id: 3, start: 14.0, end: 16.4, text: "And that's completely normal." },
  { id: 4, start: 17.1, end: 21.3, text: 'The problem is not that you need to learn more words.' },
  { id: 5, start: 22.0, end: 26.2, text: 'It is that your brain needs more practice retrieving them.' },
  { id: 6, start: 26.8, end: 30.6, text: 'Think about how quickly people speak in real conversations.' },
  { id: 7, start: 31.2, end: 34.5, text: 'They connect words, reduce sounds, and change their rhythm.' },
  { id: 8, start: 35.1, end: 38.0, text: 'That can make familiar words sound completely new.' },
  { id: 9, start: 38.8, end: 42.9, text: "So don't worry if you miss a sentence the first time." },
  { id: 10, start: 43.4, end: 46.5, text: 'Replay it and pay attention to the stressed words.' },
  { id: 11, start: 47.1, end: 50.9, text: 'Little by little, the sounds will become easier to recognize.' },
  { id: 12, start: 51.6, end: 55.8, text: 'The goal is to notice how English is actually used.' },
].map((item, index, all) => ({ ...item, previous: all[index - 1]?.text, next: all[index + 1]?.text }));

const exampleLessonTitle = "Why You Understand English But Can't Speak It";

function timecode(value: number) {
  const minutes = Math.floor(value / 60);
  return `${String(minutes).padStart(2, '0')}:${(value % 60).toFixed(1).padStart(4, '0')}`;
}

function IconButton({ label, children, onClick, className = '', disabled }: { label: string; children: React.ReactNode; onClick?: () => void; className?: string; disabled?: boolean }) {
  return <button className={`icon-button ${className}`} aria-label={label} title={label} onClick={onClick} disabled={disabled}>{children}</button>;
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <div className="brand"><span className="brand-mark"><img src={appIcon} alt="" /></span>{!compact && <span className="brand-name">听懂口语</span>}</div>;
}

function ProfileAvatar({ profile, large = false }: { profile: UserProfile; large?: boolean }) {
  const image = profile.avatarChoice === 'custom' ? profile.avatarUrl : avatarOptions.find(({ id }) => id === profile.avatarChoice)?.image;
  return <div className={`avatar ${large ? 'large' : ''}`}><img src={image || rabbitAvatar} alt="" /></div>;
}

function Sidebar({ page, profile, reviewCount, importBusy, libraryMoving, onNavigate, onAi, collapsed, onCollapse }: { page: Page; profile: UserProfile; reviewCount: number; importBusy: boolean; libraryMoving: boolean; onNavigate: (page: Page) => void; onAi: () => void; collapsed: boolean; onCollapse: () => void }) {
  const items: { id: Page; label: string; icon: typeof Home }[] = [
    { id: 'home', label: '首页', icon: Home }, { id: 'library', label: '视频库', icon: Library },
    { id: 'review', label: '复习', icon: BookOpen }, { id: 'wordbook', label: '单词本', icon: BookMarked }, { id: 'statistics', label: '统计', icon: BarChart3 },
    { id: 'settings', label: '设置', icon: Settings },
  ];
  return <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
    <div className="sidebar-top"><Brand compact={collapsed} /><IconButton label={collapsed ? '展开侧边栏' : '收起侧边栏'} onClick={onCollapse}>{collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}</IconButton></div>
    <nav aria-label="主导航">{items.map(({ id, label, icon: Icon }) => <button key={id} className={page === id ? 'active' : ''} disabled={libraryMoving} onClick={() => onNavigate(id)} title={collapsed ? label : undefined}><Icon size={18} />{!collapsed && <span>{label}</span>}{!collapsed && id === 'home' && importBusy && <small>导入中</small>}{id === 'review' && !collapsed && reviewCount > 0 && <small>{reviewCount}</small>}</button>)}<button className="ai-nav" onClick={onAi} title={collapsed ? 'AI 英语助教' : undefined}><MessageCircle size={18} />{!collapsed && <span>AI 英语助教</span>}</button></nav>
    <button className="sidebar-bottom" disabled={libraryMoving} onClick={() => onNavigate('settings')} title="编辑个人资料"><ProfileAvatar profile={profile} />{!collapsed && <div><strong>{profile.username}</strong><span>个人资料</span></div>}</button>
  </aside>;
}

function MainApplication() {
  const [page, setPage] = useState<Page>('home');
  const [videoUrl, setVideoUrl] = useState('');
  const [biliLoginRequested, setBiliLoginRequested] = useState(false);
  const dismissBiliLoginRequest = useCallback(() => setBiliLoginRequested(false), []);
  const [collapsed, setCollapsed] = useState(false);
  const [reviewItems, setReviewItems] = useState<ReviewRecord[]>([]);
  const [theme, setTheme] = useState<Theme>('system');
  const [stats, setStats] = useState<SessionStats>({ firstTry: 0, replayed: 0, usedAnswer: 0, practiced: 0, startedAt: Date.now() });
  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [pendingSession, setPendingSession] = useState<StudySession | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [libraryMoving, setLibraryMoving] = useState(false);
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [capabilities, setCapabilities] = useState<AppCapabilities | null>(null);
  const [profile, setProfile] = useState(defaultProfile);
  const refreshCapabilities = useCallback(async () => { if (desktopApi) setCapabilities(await desktopApi.getCapabilities()); }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const refreshLibrary = async () => {
    if (!desktopApi) return;
    const savedLessons = await desktopApi.listLessons(); setLessons(savedLessons);
    const sessions = await Promise.all(savedLessons.map((lesson) => desktopApi.loadLesson(lesson.id).catch(() => null)));
    const storedFavorites = sessions.flatMap((lesson) => ((lesson?.progress?.favorites || []) as ReviewRecord[]).map((item) => ({ ...item, lessonId: lesson?.id, lessonTitle: lesson?.title })));
    const saved = await desktopApi.listSentences().catch(() => null);
    if (!saved) { setReviewItems(storedFavorites); return; }
    setReviewItems(saved.map((item) => ({ id: Number(item.segmentId) || 0, text: item.text, translation: item.translation, time: item.startTime, errors: 0, revealed: false, lessonId: item.lessonId, lessonTitle: item.videoTitle, syncId: item.id })));
  };
  useEffect(() => {
    if (!desktopApi) return;
    void desktopApi.getProfile().then(setProfile).catch(() => undefined);
    void Promise.all([desktopApi.listLessons(), desktopApi.getSettings(), desktopApi.getCapabilities()]).then(([savedLessons, savedSettings, appCapabilities]) => {
      setLessons(savedLessons); setSettings(savedSettings); setTheme(savedSettings.theme); setCapabilities(appCapabilities);
      void refreshLibrary();
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!pendingSession || page === 'study') return;
    setActiveSession(pendingSession);
    setPendingSession(null);
    setPage('study');
  }, [page, pendingSession]);
  const navigate = (target: Page) => setPage(target);
  const startSession = (session?: StudySession) => { setActiveSession(session || null); setPage('study'); };
  const openLesson = async (lessonId: string) => { if (!desktopApi) return startSession(); const session = await desktopApi.loadLesson(lessonId); startSession(session); };
  const openFavorite = async (item: ReviewRecord) => { if (!desktopApi || !item.lessonId) return startSession(); const session = await desktopApi.loadLesson(item.lessonId); const favoriteIndex = Math.max(0, session.segments.findIndex((segment) => segment.id === item.id)); startSession({ ...session, progress: { ...session.progress, currentIndex: favoriteIndex } }); };
  const removeFavorite = async (id: string) => {
    if (!desktopApi) return;
    await desktopApi.removeSentence(id);
    setReviewItems((current) => current.filter((item) => savedSentenceId(item) !== id));
  };
  const updateSettings = async (next: AppSettings) => { setSettings(next); setTheme(next.theme); if (desktopApi) setSettings(await desktopApi.saveSettings(next)); };
  const openAi = () => { if (desktopApi) void desktopApi.openAiWindow(); else window.open(`${window.location.pathname}#ai`, 'lingualoop-ai', 'width=520,height=720'); };
  const changeLibraryFolder = async () => {
    if (!desktopApi || libraryMoving) return null;
    setLibraryMoving(true);
    try {
      const result = await desktopApi.chooseLibraryFolder();
      if (result) {
        setCapabilities((current) => current && { ...current, libraryFolder: result.folder, libraryAvailable: true });
        void refreshLibrary().catch(() => undefined);
      }
      return result;
    } finally { setLibraryMoving(false); }
  };
  return <><div className="desktop-shell" hidden={page === 'study' || page === 'complete'}><Sidebar page={page} profile={profile} reviewCount={reviewItems.length} importBusy={importBusy} libraryMoving={libraryMoving} onNavigate={navigate} onAi={openAi} collapsed={collapsed} onCollapse={() => setCollapsed((value) => !value)} /><main className="page-area">
    <div hidden={page !== 'home'}><HomePage profile={profile} lessons={lessons} capabilities={capabilities} url={videoUrl} setUrl={setVideoUrl} onStudy={startSession} onImported={(session) => { setPendingSession(session); void refreshLibrary(); }} onBusyChange={setImportBusy} onLibrary={() => navigate('library')} onBiliLogin={() => { setBiliLoginRequested(true); navigate('settings'); }} onBiliChanged={refreshCapabilities} /></div>
    {page === 'library' && <LibraryPage lessons={lessons} onOpen={openLesson} onDeleted={refreshLibrary} onMock={() => startSession()} />}
    {page === 'review' && <ReviewPage items={reviewItems} onStudy={openFavorite} onRemove={removeFavorite} />}
    {page === 'wordbook' && <WordbookPage />}
    {page === 'statistics' && <LearningStatisticsPage />}
    {page === 'settings' && <SettingsPage profile={profile} onProfileChange={setProfile} settings={settings} onChange={updateSettings} capabilities={capabilities} onBiliChanged={refreshCapabilities} biliLoginRequested={biliLoginRequested} onLoginRequestHandled={dismissBiliLoginRequest} libraryMoving={libraryMoving} importBusy={importBusy} onLibraryFolderChange={changeLibraryFolder} />}
  </main></div>
    {page === 'study' && <StudyPage session={activeSession} settings={settings} onExit={() => { void refreshLibrary(); navigate('home'); }} onComplete={(result) => { setStats(result); void refreshLibrary(); navigate('complete'); }} />}
    {page === 'complete' && <CompletePage stats={stats} onHome={() => navigate('home')} onReview={() => navigate('review')} onReplay={() => navigate('study')} />}
  </>;
}

function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return <header className="page-header"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{actions}</header>;
}

function HomePage({ profile, lessons, capabilities, url, setUrl, onStudy, onImported, onBusyChange, onLibrary, onBiliLogin, onBiliChanged }: { profile: UserProfile; lessons: LessonSummary[]; capabilities: AppCapabilities | null; url: string; setUrl: (url: string) => void; onStudy: (session?: StudySession) => void; onImported: (session: StudySession) => void; onBusyChange: (busy: boolean) => void; onLibrary: () => void; onBiliLogin: () => void; onBiliChanged: () => Promise<void> }) {
  const [phase, setPhase] = useState<'idle' | 'importing' | 'choose-part' | 'error'>('idle');
  const [error, setError] = useState('');
  const [info, setInfo] = useState<VideoInfo | null>(null);
  const running = useRef(false);
  const [download, setDownload] = useState<DownloadProgress>({ percent: 0, speed: '', eta: '', message: '正在准备下载…' });
  useEffect(() => {
    const unsubscribe = desktopApi?.onDownloadProgress(setDownload);
    return unsubscribe;
  }, []);
  const busy = phase === 'importing';
  const loggedIn = Boolean(capabilities?.bilibiliLoggedIn);
  const canImportLocal = capabilities?.speechAvailable || capabilities?.ocrAvailable;
  const showError = (caught: unknown) => {
    const message = ipcMessage(caught);
    setError(message);
    setPhase('error');
    if (message.includes('请先在应用内扫码登录 B 站')) {
      setInfo(null);
      void onBiliChanged().catch(() => undefined);
    }
  };
  const beginImport = (message: string) => {
    running.current = true;
    onBusyChange(true);
    setPhase('importing');
    setDownload({ percent: 0, speed: '', eta: '', message });
  };
  const endImport = () => { running.current = false; onBusyChange(false); };
  const finishImport = (session: StudySession) => {
    setPhase('idle');
    setInfo(null);
    setError('');
    setUrl('');
    onImported(session);
  };
  const process = async (event?: FormEvent, selectedUrl = url) => {
    event?.preventDefault();
    if (!desktopApi || !loggedIn || !selectedUrl.trim() || running.current) return;
    beginImport('正在解析 B 站视频…');
    setError(''); setInfo(null);
    try {
      const result = await desktopApi.importBilibiliVideo(selectedUrl.trim());
      if (result.state === 'imported') finishImport(result.session);
      else { setInfo(result.video); setPhase(result.state); }
    } catch (caught) { showError(caught); }
    finally { endImport(); }
  };
  const importLocal = async () => {
    if (!canImportLocal || !desktopApi || running.current) return;
    const previousPhase = phase;
    beginImport('请选择本地视频…');
    try {
      const lesson = await desktopApi.importLocalVideo();
      if (!lesson) { setPhase(previousPhase); return; }
      finishImport(lesson);
    } catch (caught) { setInfo(null); setError(ipcMessage(caught)); setPhase('error'); }
    finally { endImport(); }
  };
  const recent = lessons.slice(0, 3);
  return <div className="page-content home-page">
    <PageHeader title={profile.username === defaultProfile.username ? profile.username : `你好，${profile.username}`} />
    <section className="import-panel" aria-labelledby="import-heading">
      <div className="import-heading">
        <div className="import-copy"><h2 id="import-heading">导入视频</h2><p>{loggedIn ? '粘贴 B 站视频链接，生成逐句听写练习。' : '先登录 B 站，再导入视频。'}</p></div>
        <button className="button subtle" type="button" disabled={busy || !canImportLocal} onClick={() => void importLocal()}><Upload size={15} /> 导入本地视频</button>
      </div>
      <form className="import-form" onSubmit={process}><Link2 size={19} /><input value={url} disabled={busy} onChange={(event) => { setUrl(event.target.value); setPhase('idle'); setInfo(null); }} placeholder="粘贴 B 站视频链接" aria-label="视频链接" />
        {capabilities?.desktop && !loggedIn ? <button type="button" className="button primary" disabled={busy} onClick={onBiliLogin}><QrCode size={17} /> 扫码登录 B 站</button>
          : <button className="button primary" disabled={!loggedIn || busy || !url.trim()}>{busy ? '正在处理…' : '开始解析'}<ArrowRight size={17} /></button>}
      </form>
      {phase === 'choose-part' && info && <div className="ready-status">
        <div className="ready-icon"><Check size={18} /></div>
        <div className="video-import-details">
          <strong>{info.title}</strong>
          <span>{info.platform === 'Bilibili' ? 'B 站' : info.platform} · {formatDuration(info.duration)}</span>
          {info.parts && <select className="track-select" aria-label="选择分 P" value="" onChange={(event) => {
            const part = info.parts?.find((option) => option.number === Number(event.target.value));
            if (part) { setUrl(part.url); void process(undefined, part.url); }
          }}><option value="" disabled>选择要学习的分 P</option>{info.parts.map((part) => <option key={part.number} value={part.number}>P{part.number} · {part.title}</option>)}</select>}
        </div>
      </div>}
      {busy && <div className="download-status" role="status"><div><strong>{download.message}</strong>{download.percent > 0 && <span>{Math.round(download.percent)}%{download.speed ? ` · ${download.speed}` : ''}{download.eta ? ` · 剩余 ${download.eta}` : ''}</span>}</div><div><span style={{ width: `${Math.max(2, download.percent)}%` }} /></div></div>}
      {phase === 'error' && <div className="inline-state warning" role="alert"><AlertCircle size={21} /><div><strong>暂时无法完成导入</strong><p>{error}</p></div>{loggedIn && url.trim() && !info && <button className="button subtle" onClick={() => void process()}>重试解析</button>}</div>}
    </section>
    <div className="home-overview">
      <section className="home-panel" aria-labelledby="recent-heading">
        <header className="home-panel-heading">
          <h2 id="recent-heading">最近学习</h2>
          <button className="text-action" onClick={onLibrary}>查看视频库 <ChevronRight size={15} /></button>
        </header>
        {recent.length || !desktopApi ? <ul className="recent-grid">
          {recent.length ? recent.map((lesson) => <RecentLesson key={lesson.id} lesson={lesson} onOpen={() => desktopApi?.loadLesson(lesson.id).then(onStudy)} />)
            : <RecentLesson onOpen={() => onStudy()} />}
        </ul> : <p className="home-recent-empty">导入视频后，最近学习的课程会显示在这里。</p>}
      </section>
      <RecommendedChannels />
    </div>
  </div>;
}


function RecentLesson({ lesson, onOpen }: { lesson?: LessonSummary; onOpen: () => void }) {
  const title = lesson?.title ?? exampleLessonTitle;
  const progress = lesson?.completed ? '已完成' : lesson?.progress ? `已练 ${lesson.progress}%` : '未开始';
  const platform = lesson?.platform === 'Bilibili' ? 'B 站' : lesson?.platform;
  const detail = lesson ? `${lesson.isSample ? '示例课程' : platform} · ${progress}` : '试一试逐句听写';
  return <li><button className="recent-lesson" aria-label={`${lesson ? '继续学习' : '体验听写'} ${title}`} onClick={onOpen}>
    <span className="recent-cover"><img src={lesson?.thumbnailUrl || thumbnail} alt="" />{lesson && <span>{formatDuration(lesson.duration)}</span>}</span>
    <span className="home-row-copy"><strong title={title}>{lesson ? title : '体验听写'}</strong><small>{detail}</small></span>
    <span className="recent-lesson-play" aria-hidden="true"><Play size={17} fill="currentColor" /></span>
  </button></li>;
}

function formatDuration(seconds: number) { const value = Math.max(0, Math.floor(seconds || 0)); return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`; }

function LibraryPage({ lessons, onOpen, onDeleted, onMock }: { lessons: LessonSummary[]; onOpen: (lessonId: string) => Promise<void>; onDeleted: () => Promise<void>; onMock: () => void }) {
  const [filter, setFilter] = useState<Filter>('All'); const [query, setQuery] = useState(''); const [deleteError, setDeleteError] = useState(''); const [deletingId, setDeletingId] = useState('');
  const sample = lessons.find((lesson) => lesson.isSample);
  const videos = lessons.filter((video) => (filter === 'All' || (filter === 'Completed' ? video.completed : !video.completed)) && video.title.toLowerCase().includes(query.toLowerCase()));
  const filterLabels: Record<Filter, string> = { All: '全部', 'In Progress': '学习中', Completed: '已完成' };
  const remove = async (lesson: LessonSummary) => { if (!desktopApi || !window.confirm(`确定要删除“${lesson.title}”吗？课程文件将移到回收站。`)) return; setDeletingId(lesson.id); setDeleteError(''); try { await desktopApi.deleteLesson(lesson.id); await onDeleted(); } catch (caught) { setDeleteError(caught instanceof Error ? caught.message : String(caught)); } finally { setDeletingId(''); } };
  return <div className="page-content"><PageHeader title="视频库" subtitle="所有已转换为听力练习的视频。" actions={sample || !desktopApi ? <button className="button subtle" onClick={() => sample ? void onOpen(sample.id) : onMock()}><Play size={16} /> 体验示例课程</button> : undefined} />
    <div className="toolbar"><div className="search-field"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索视频" /></div><div className="segmented">{(['All','In Progress','Completed'] as Filter[]).map((item) => <button className={filter === item ? 'active' : ''} key={item} onClick={() => setFilter(item)}>{filterLabels[item]}</button>)}</div></div>
    {deleteError && <div className="inline-state warning library-delete-error"><AlertCircle size={18} /><div><strong>暂时无法删除课程</strong><p>{deleteError}</p></div><button className="icon-button" aria-label="关闭提示" onClick={() => setDeleteError('')}><X size={15} /></button></div>}
    {videos.length ? <div className="library-list">{videos.map((video) => <article className={`library-row ${deletingId === video.id ? 'deleting' : ''}`} key={video.id}><div className="library-thumb"><img src={video.thumbnailUrl || thumbnail} alt="" /><span>{formatDuration(video.duration)}</span></div><div className="library-details"><h3>{video.title}</h3><p>{video.platform} · {video.language} · {video.subtitleSource === 'manual' ? '人工字幕' : '自动字幕'}</p><div className="card-progress"><div><span style={{ width: `${video.progress}%` }} /></div><small>{video.progress}%</small></div></div><span className={`status-chip ${video.completed ? 'complete' : ''}`}>{video.completed ? '已完成' : '学习中'}</span><button className="button subtle" disabled={Boolean(deletingId)} onClick={() => void onOpen(video.id)}>{video.completed ? '再次练习' : '继续学习'}</button><IconButton label={deletingId === video.id ? '正在删除' : '删除课程'} onClick={() => void remove(video)}><Trash2 size={17} /></IconButton></article>)}</div> : <EmptyState icon={<ListVideo size={25} />} title={lessons.length ? '没有匹配的视频' : '还没有导入视频'} text={lessons.length ? '请尝试其他搜索词或筛选条件。' : '在首页粘贴带英文字幕的视频链接，创建第一个听写练习。'} />}
  </div>;
}

function WordExportButton({ disabled = false }: { disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const exportWords = async () => {
    if (!desktopApi || busy) return;
    setBusy(true);
    setStatus('');
    setError('');
    try {
      const result = await desktopApi.exportWordbook();
      if (result) setStatus(`已导出 ${result.count} 项`);
    } catch (caught) { setError(ipcMessage(caught)); }
    finally { setBusy(false); }
  };
  if (!desktopApi) return null;
  return <div className="word-export">
    <button type="button" className="button subtle" disabled={busy || disabled} onClick={() => void exportWords()}><Download size={16} /> {busy ? '正在导出…' : '导出单词 TXT'}</button>
    {status && <small role="status">{status}</small>}
    {error && <small className="analysis-error" role="alert">{error}</small>}
  </div>;
}

function ReviewPage({ items, onStudy, onRemove }: { items: ReviewRecord[]; onStudy: (item: ReviewRecord) => void; onRemove: (id: string) => Promise<void> }) {
  const [removingId, setRemovingId] = useState('');
  const [error, setError] = useState('');
  const remove = async (id: string) => {
    if (removingId) return;
    setRemovingId(id);
    setError('');
    try { await onRemove(id); }
    catch (caught) { setError(ipcMessage(caught)); }
    finally { setRemovingId(''); }
  };
  return <div className="page-content">
    <PageHeader title="复习" subtitle="复习收藏的句子，或导出单词本。" actions={<div className="collection-header-actions">
      <WordExportButton />
      {!!items.length && <button className="button primary" disabled={Boolean(removingId)} onClick={() => onStudy(items[0])}><Headphones size={16} /> 开始复习</button>}
    </div>} />
    {error && <div className="inline-state warning" role="alert"><AlertCircle size={18} /><div><strong>暂时无法移除收藏</strong><p>{error}</p></div></div>}
    {items.length ? <div className="review-layout">
      <section className="review-list"><div className="list-caption"><span>{items.length} 个收藏句子</span><span>来自本地视频课程</span></div>
        {items.map((item) => {
          const id = savedSentenceId(item);
          return <article className="review-item" key={id}>
            <button className="round-play" aria-label="播放句子" disabled={Boolean(removingId)} onClick={() => onStudy(item)}><Play size={15} fill="currentColor" /></button>
            <div><strong>{item.text}</strong><p><Clock3 size={13} /> {item.time}{item.lessonTitle && <><i /> {item.lessonTitle}</>}</p></div>
            <button className="text-action" disabled={Boolean(removingId)} onClick={() => onStudy(item)}>重新练习 <ChevronRight size={15} /></button>
            <IconButton label={removingId === id ? '正在移除' : '移除收藏句子'} disabled={Boolean(removingId)} onClick={() => void remove(id)}><Trash2 size={16} /></IconButton>
          </article>;
        })}
      </section>
      <aside className="review-summary"><span className="section-kicker">已收藏</span><strong>{items.length}</strong><p>个真实语境句子</p></aside>
    </div> : <EmptyState icon={<Star size={25} />} title="还没有收藏句子" text="练习时点击句子右上角的星标，收藏内容会出现在这里。" />}
  </div>;
}

function WordbookPage() {
  const [words, setWords] = useState<SavedWord[]>([]);
  const [query, setQuery] = useState('');
  const load = () => { if (desktopApi) void desktopApi.listWords().then(setWords); };
  useEffect(load, []);
  const remove = async (word: SavedWord) => { if (!desktopApi) return; await desktopApi.removeWord(word.id); load(); };
  const filtered = words.filter((item) => `${item.word} ${item.translation}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="page-content"><PageHeader title="单词本" subtitle="收藏在真实语境里遇到的单词。" actions={<div className="collection-header-actions">
    {!!words.length && <span className="local-pill"><BookMarked size={14} /> {words.length} 个单词</span>}
    <WordExportButton disabled={!words.length} />
  </div>} />
    {words.length ? <><div className="toolbar"><div className="search-field"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索英文或中文" /></div></div><div className="wordbook-list">{filtered.map((item) => <article className="wordbook-item" key={item.id}><div><strong>{item.word}</strong>{item.partOfSpeech && <span>{item.partOfSpeech}</span>}</div><p>{item.translation}</p>{item.sentence && <small>{item.sentence}</small>}<IconButton label="移出单词本" onClick={() => void remove(item)}><Trash2 size={16} /></IconButton></article>)}</div></> : <EmptyState icon={<BookMarked size={25} />} title="单词本还是空的" text="在练习中显示答案后，点击任意英文单词即可查看释义并收藏。" />}
  </div>;
}

function SettingsPage({ profile, onProfileChange, settings, onChange, capabilities, onBiliChanged, biliLoginRequested, onLoginRequestHandled, libraryMoving, importBusy, onLibraryFolderChange }: {
  profile: UserProfile;
  onProfileChange: (profile: UserProfile) => void;
  settings: AppSettings;
  onChange: (settings: AppSettings) => Promise<void>;
  capabilities: AppCapabilities | null;
  onBiliChanged: () => Promise<void>;
  biliLoginRequested: boolean;
  onLoginRequestHandled: () => void;
  libraryMoving: boolean;
  importBusy: boolean;
  onLibraryFolderChange: () => ReturnType<Window['linguaLoop']['chooseLibraryFolder']>;
}) {
  const themeLabels: Record<Theme, string> = { light: '浅色', dark: '深色', system: '跟随系统' };
  const patch = (value: Partial<AppSettings>) => void onChange({ ...settings, ...value });
  const [profileName, setProfileName] = useState(profile.username);
  const [profileMessage, setProfileMessage] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [biliQr, setBiliQr] = useState<{ svg: string; status: BilibiliLoginPollResult['status']; message?: string } | null>(null);
  const [biliLoggingOut, setBiliLoggingOut] = useState(false);
  const [biliError, setBiliError] = useState('');
  const [libraryFeedback, setLibraryFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const qrDialog = useRef<HTMLDialogElement>(null);
  const qrOpen = Boolean(biliQr);
  useEffect(() => {
    if (qrOpen) qrDialog.current?.showModal();
  }, [qrOpen]);
  useEffect(() => setProfileName(profile.username), [profile.username]);
  const saveProfileName = async () => {
    if (!desktopApi || !profileName.trim()) return;
    try { onProfileChange(await desktopApi.saveProfile({ username: profileName.trim() })); setProfileMessage('已保存'); }
    catch (error) { setProfileMessage(ipcMessage(error)); }
  };
  const changeAvatar = async (choice?: AvatarChoice) => {
    if (!desktopApi || avatarBusy || choice === profile.avatarChoice) return;
    setAvatarBusy(true); setProfileMessage('');
    try {
      const updated = choice ? await desktopApi.selectProfileAvatar(choice) : await desktopApi.chooseProfileAvatar();
      if (updated) { onProfileChange(updated); setProfileMessage('头像已更新'); }
    } catch (error) { setProfileMessage(ipcMessage(error)); }
    finally { setAvatarBusy(false); }
  };
  const startBiliLogin = useCallback(async () => {
    if (!desktopApi) return;
    setBiliError('');
    setBiliQr({ svg: '', status: 'waiting', message: '正在获取登录二维码…' });
    try {
      const { qrcodeSvg } = await desktopApi.biliLoginStart();
      setBiliQr((current) => current && { svg: qrcodeSvg, status: 'waiting' });
    } catch (error) { setBiliQr((current) => current && { svg: '', status: 'expired', message: ipcMessage(error) }); }
  }, []);
  useEffect(() => {
    if (!biliLoginRequested) return;
    onLoginRequestHandled();
    void startBiliLogin();
  }, [biliLoginRequested, onLoginRequestHandled, startBiliLogin]);
  const logoutBili = async () => {
    if (!desktopApi || biliLoggingOut) return;
    setBiliLoggingOut(true); setBiliError('');
    try { await desktopApi.biliLogout(); await onBiliChanged(); }
    catch (error) { setBiliError(ipcMessage(error)); }
    finally { setBiliLoggingOut(false); }
  };
  const moveLibrary = async () => {
    setLibraryFeedback(null);
    try {
      const result = await onLibraryFolderChange();
      if (result) setLibraryFeedback({ text: result.retainedOriginals ? '已切换到新目录。无法移入回收站的原文件仍保留在旧目录。' : '课程已搬运，后续导入将保存到新目录。' });
    } catch (error) { setLibraryFeedback({ text: ipcMessage(error), error: true }); }
  };
  const openLibraryDirectory = async () => {
    if (!desktopApi || !capabilities) return;
    try { await desktopApi.openFolder(capabilities.libraryFolder); }
    catch (error) { setLibraryFeedback({ text: ipcMessage(error), error: true }); }
  };
  useEffect(() => {
    if (!biliQr?.svg || biliQr.status === 'ok' || biliQr.status === 'expired' || !desktopApi) return;
    let active = true;
    let polling = false;
    const timer = setInterval(() => {
      if (polling) return;
      polling = true;
      void desktopApi.biliLoginPoll().then((result) => {
        if (!active) return;
        if (result.status === 'ok') {
          setBiliQr((current) => (current ? { ...current, status: 'ok', message: result.uname } : current));
          void onBiliChanged().catch((error) => setBiliError(ipcMessage(error)));
        } else if (result.status === 'expired') {
          setBiliQr((current) => (current ? { ...current, status: 'expired', message: '二维码已过期，请重新获取。' } : current));
        } else {
          setBiliQr((current) => (current ? { ...current, status: result.status, message: undefined } : current));
        }
      }).catch((error) => {
        if (active) setBiliQr((current) => current && { ...current, message: ipcMessage(error) });
      }).finally(() => { polling = false; });
    }, 2000);
    return () => { active = false; clearInterval(timer); };
  }, [biliQr, onBiliChanged]);
  return <div className="page-content settings-page"><PageHeader title="设置" subtitle="根据你的学习习惯调整练习环境。" />
    <SettingsSection title="个人资料">
      <div className="profile-settings"><ProfileAvatar profile={profile} large />
        <div className="profile-name"><label htmlFor="profile-name">用户名</label><div className="profile-name-editor">
          <input id="profile-name" value={profileName} maxLength={32} onChange={(event) => { setProfileName(event.target.value); setProfileMessage(''); }} onKeyDown={(event) => { if (event.key === 'Enter') void saveProfileName(); }} />
          <button className="button subtle" disabled={!desktopApi || !profileName.trim() || profileName.trim() === profile.username} onClick={() => void saveProfileName()}>保存</button>
        </div></div>
      </div>
      <div className="profile-avatar-picker">
        <div className="profile-avatar-heading"><strong>头像</strong><button className="button subtle" disabled={!desktopApi || avatarBusy} onClick={() => void changeAvatar()}><Upload size={15} /> 上传图片</button></div>
        <div className="profile-avatar-options" role="group" aria-label="选择头像">
          {avatarOptions.map(({ id, label, image }) => <button key={id} className="profile-avatar-option" aria-pressed={profile.avatarChoice === id} disabled={!desktopApi || avatarBusy} onClick={() => void changeAvatar(id)}><img src={image} alt="" /><span>{label}</span></button>)}
          {profile.avatarUrl && <button className="profile-avatar-option" aria-pressed={profile.avatarChoice === 'custom'} disabled={!desktopApi || avatarBusy} onClick={() => void changeAvatar('custom')}><img src={profile.avatarUrl} alt="" /><span>自定义</span></button>}
        </div>
        {profileMessage && <p className="profile-feedback" role="status">{profileMessage}</p>}
      </div>
    </SettingsSection>
    <SettingsSection title="外观"><SettingsRow icon={<Sun size={17} />} title="主题" description="选择 「听懂口语」 在此设备上的显示方式。"><div className="segmented">{(['light','dark','system'] as Theme[]).map((item) => <button key={item} className={settings.theme === item ? 'active' : ''} onClick={() => patch({ theme: item })}>{themeLabels[item]}</button>)}</div></SettingsRow></SettingsSection>
    <SettingsSection title="播放"><SettingsRow icon={<Play size={17} />} title="播放速度" description="每个字幕节点的默认播放速度。"><Choice value={`${settings.playbackSpeed}×`} options={['0.75×','0.9×','1×','1.1×','1.25×']} onChange={(value) => patch({ playbackSpeed: Number(value.replace('×','')) })} /></SettingsRow><SettingsRow icon={<RotateCcw size={17} />} title="重复播放次数" description="点击重听后，当前句子的重复次数。"><Choice value={String(settings.replayCount)} options={['1','2','3']} onChange={(value) => patch({ replayCount: Number(value) })} /></SettingsRow><SettingsRow icon={<SkipForward size={17} />} title="自动播放下一句" description="答对后自动开始播放下一个字幕节点。"><Switch checked={settings.autoPlayNext} onChange={(value) => patch({ autoPlayNext: value })} /></SettingsRow><SettingsRow icon={<Clock3 size={17} />} title="播放容错时间" description="当前字幕节点前后额外播放的时间。"><span className="setting-value">−{settings.startPaddingMs} / +{settings.endPaddingMs} 毫秒</span></SettingsRow></SettingsSection>
    <SettingsSection title="听写">
      <SettingsRow icon={<CheckCircle2 size={17} />} title="拼写检查严格程度" description="严格 100%，正常超过 80%，宽松达到 60% 即可通过。">
        <div className="segmented" role="group" aria-label="拼写检查严格程度">{spellingOptions.map(({ value, label }) =>
          <button key={value} className={settings.spellingStrictness === value ? 'active' : ''} aria-pressed={settings.spellingStrictness === value}
            onClick={() => patch({ spellingStrictness: value })}>{label}</button>
        )}</div>
      </SettingsRow>
    </SettingsSection>
    <SettingsSection title="B 站与字幕">
      <div className="settings-feature bili-account">
        <span className="settings-feature-icon"><QrCode size={22} /></span>
        <div className="settings-feature-copy">
          <h3>B 站账号</h3>
          <p>{capabilities?.bilibiliLoggedIn ? capabilities.bilibiliName || '当前账号已连接' : '使用手机 B 站 App 扫码后，即可导入 B 站视频。'}</p>
          <span className={`settings-connection${capabilities?.bilibiliLoggedIn ? ' connected' : ''}`}>{!capabilities ? '正在检查' : capabilities.bilibiliLoggedIn ? '已登录' : '未登录'}</span>
        </div>
        <div className="settings-feature-actions">
          {capabilities?.bilibiliLoggedIn
            ? <button className="button subtle" disabled={biliLoggingOut} onClick={() => void logoutBili()}><LogOut size={17} />{biliLoggingOut ? '正在退出…' : '退出登录'}</button>
            : <button className="button primary" disabled={!capabilities || qrOpen} onClick={() => void startBiliLogin()}><QrCode size={17} />扫码登录</button>}
        </div>
        {biliError && <p className="settings-feature-feedback error" role="alert">{biliError}</p>}
      </div>
      <SettingsRow icon={<FileText size={17} />} title="B 站字幕" description="依次尝试人工英文字幕、B 站自动英文字幕、本机语音转写和画面 OCR。"><span className="setting-value">人工字幕优先</span></SettingsRow>
    </SettingsSection>
    <SettingsSection title="存储">
      <div className="settings-feature library-storage">
        <span className="settings-feature-icon"><HardDrive size={22} /></span>
        <div className="settings-feature-copy">
          <h3>本地课程目录</h3>
          <p>选择空文件夹后，视频、字幕和学习进度会一起搬过去。</p>
          {capabilities?.libraryFolder && <code>{capabilities.libraryFolder}</code>}
        </div>
        <div className="settings-feature-actions">
          <button className="button subtle" disabled={!capabilities?.libraryAvailable || libraryMoving} onClick={() => void openLibraryDirectory()}><FolderOpen size={17} />打开文件夹</button>
          <button className="button primary" disabled={!capabilities?.libraryAvailable || libraryMoving || importBusy} onClick={() => void moveLibrary()}>更改目录</button>
        </div>
        {libraryMoving && <p className="settings-feature-feedback" role="status"><span className="thin-spinner" /> 选定目录后将搬运并校验文件，请保持应用打开。</p>}
        {!libraryMoving && importBusy && <p className="settings-feature-feedback" role="status">视频导入完成后即可更改目录。</p>}
        {capabilities && !capabilities.libraryAvailable && <p className="settings-feature-feedback error" role="alert">找不到课程目录，请连接原来的磁盘后重新打开应用。</p>}
        {libraryFeedback && <p className={`settings-feature-feedback${libraryFeedback.error ? ' error' : ''}`} role={libraryFeedback.error ? 'alert' : 'status'}>{libraryFeedback.text}</p>}
      </div>
    </SettingsSection>
    <SettingsSection title="AI 英语助教"><AiKeySettings /></SettingsSection>
    <SettingsSection title="翻译"><SettingsRow icon={<FileText size={17} />} title="AI 翻译" description="优先显示视频原有的中文字幕。英文句子和词组可以离线翻译。"><span className="setting-value">{capabilities?.translationAvailable ? '模型已就绪' : '模型未就绪'}</span></SettingsRow></SettingsSection>
    <SettingsSection title="键盘"><SettingsRow icon={<Keyboard size={17} />} title="键盘快捷键" description="无需离开键盘即可重听、检查答案和切换句子。"><button className="text-action">查看快捷键 <ChevronRight size={15} /></button></SettingsRow></SettingsSection>
    {biliQr && <dialog ref={qrDialog} className="modal-card bili-dialog" aria-labelledby="bili-dialog-title" onClose={() => setBiliQr(null)}>
      <IconButton label="关闭登录窗口" className="bili-dialog-close" onClick={() => qrDialog.current?.close()}><X size={19} /></IconButton>
      <h3 id="bili-dialog-title">扫码登录 B 站</h3>
      <p className="modal-hint">打开手机 B 站 App 的「扫一扫」，扫码后在手机上确认。</p>
      {biliQr.svg && biliQr.status !== 'ok' && biliQr.status !== 'expired' && <div className="qrcode-box" role="img" aria-label="B 站登录二维码" dangerouslySetInnerHTML={{ __html: biliQr.svg }} />}
      <p role="status" className={`bili-dialog-status${biliQr.status === 'ok' ? ' success' : ''}`}>
        {biliQr.status === 'ok' ? `登录成功${biliQr.message ? `，${biliQr.message}` : ''}` : biliQr.message || (biliQr.status === 'scanned' ? '已扫码，请在手机上确认。' : '等待扫码…')}
      </p>
      <div className="modal-actions">
        {biliQr.status === 'expired' && <button className="button primary" onClick={() => void startBiliLogin()}>重新获取二维码</button>}
        <button className={`button ${biliQr.status === 'ok' ? 'primary' : 'subtle'}`} onClick={() => qrDialog.current?.close()}>{biliQr.status === 'ok' ? '完成' : '关闭'}</button>
      </div>
    </dialog>}
  </div>;
}

function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) { return <section className="settings-section"><h2>{title}</h2><div>{children}</div></section>; }
function SettingsRow({ icon, title, description, children }: { icon: React.ReactNode; title: string; description: string; children: React.ReactNode }) { return <div className="settings-row"><span className="settings-icon">{icon}</span><div><strong>{title}</strong><p>{description}</p></div><aside>{children}</aside></div>; }
function Choice({ value, options, onChange }: { value: string; options: string[]; onChange: (value: string) => void }) { return <select value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option}>{option}</option>)}</select>; }
function Switch({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) { return <button role="switch" aria-checked={checked} className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button>; }
function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) { return <div className="empty-state"><span>{icon}</span><h2>{title}</h2><p>{text}</p></div>; }

function StudyPage({ session, settings, onExit, onComplete }: { session: StudySession | null; settings: AppSettings; onExit: () => void; onComplete: (stats: SessionStats, mistakes: ReviewRecord[]) => void }) {
  const [maskPercent, setMaskPercent] = useState(session?.subtitleMaskPercent ?? 0);
  const lessonSegments = session?.segments || segments;
  const matched = session?.alignedSentences ?? 0;
  const savedStats = session?.progress?.stats || {};
  const [index, setIndex] = useState(Math.min(session?.progress?.currentIndex || 0, lessonSegments.length - 1)); const [input, setInput] = useState(''); const [playing, setPlaying] = useState(false); const [playProgress, setPlayProgress] = useState(0);
  const [revealed, setRevealed] = useState(false); const [answerWasShown, setAnswerWasShown] = useState(false); const [feedback, setFeedback] = useState<Feedback>('idle'); const [score, setScore] = useState(0); const [attempts, setAttempts] = useState(0);
  const [explain, setExplain] = useState(false); const [volume, setVolume] = useState(72);
  const rates = [.75, .9, 1, 1.1, 1.25];
  const [rate, setRate] = useState(rates.includes(settings.playbackSpeed) ? settings.playbackSpeed : 1);
  const [videoReady, setVideoReady] = useState(!session);
  const [analysis, setAnalysis] = useState<SentenceAnalysis | null>(null); const [analysisLoading, setAnalysisLoading] = useState(false); const [analysisError, setAnalysisError] = useState('');
  const translationRequest = useRef(0);
  const [heardIndex, setHeardIndex] = useState(-1);
  const canAnswer = heardIndex === index && !playing;
  const activePlayback = useRef<{ index: number; start: number; end: number } | null>(null);
  const advanceTimer = useRef<number | undefined>(undefined);
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(new Set((session?.progress?.favorites || []).map((item) => item.id)));
  const [stats, setStats] = useState<SessionStats>({ firstTry: Number(savedStats.firstTry || 0), replayed: Number(savedStats.replayed || 0), usedAnswer: Number(savedStats.usedAnswer || 0), practiced: Number(savedStats.practiced || 0), startedAt: Date.now() });
  const mistakesRef = useRef<ReviewRecord[]>((session?.progress?.review || []) as ReviewRecord[]); const favoritesRef = useRef<ReviewRecord[]>((session?.progress?.favorites || []) as ReviewRecord[]); const inputRef = useRef<HTMLTextAreaElement>(null); const videoRef = useRef<HTMLVideoElement>(null); const repeatRemaining = useRef(0); const seekTokenRef = useRef(0); const baseTimeSeconds = useRef(Number(savedStats.totalTimeSeconds || 0)); const segment = lessonSegments[index];
  const studyAiContext = useMemo<AiStudyContext>(() => ({ videoTitle: session?.title || exampleLessonTitle, previous: lessonSegments[index - 1]?.text || '', current: segment.text, next: lessonSegments[index + 1]?.text || '' }), [session?.title, lessonSegments, index, segment.text]);
  const duration = Math.max(1, (segment.end - segment.start) / rate);
  const withElapsedTime = (nextStats: SessionStats): SessionStats => ({ ...nextStats, totalTimeSeconds: baseTimeSeconds.current + Math.max(0, Math.round((Date.now() - nextStats.startedAt) / 1000)) });
  const persist = (currentIndex: number, completed: boolean, nextStats: SessionStats) => { if (!session || !desktopApi) return; const storedStats = withElapsedTime(nextStats); const progress: LessonProgress = { currentIndex, completed, stats: storedStats as unknown as Record<string, number>, review: mistakesRef.current, favorites: favoritesRef.current }; void desktopApi.saveLessonProgress(session.id, progress); };
  const playRealNode = () => {
    const video = videoRef.current; if (!video || !videoReady) return;
    const { start: target, end } = playbackWindow(segment, video.duration, settings.startPaddingMs, settings.endPaddingMs,
      lessonSegments[index - 1], lessonSegments[index + 1]);
    const token = ++seekTokenRef.current;
    activePlayback.current = null;
    video.pause(); video.playbackRate = rate; video.volume = volume / 100; setPlayProgress(0); setPlaying(false);
    const seekAndPlay = (attempt = 0) => {
      if (token !== seekTokenRef.current) return;
      if (!video.seeking && Math.abs(video.currentTime - target) <= .04) {
        activePlayback.current = { index, start: target, end };
        void video.play().catch(() => { if (token === seekTokenRef.current) setPlaying(false); });
        return;
      }
      if (attempt >= 7) { video.pause(); setPlaying(false); return; }
      let fallback = 0;
      const onSeeked = () => { window.clearTimeout(fallback); video.removeEventListener('seeked', onSeeked); window.setTimeout(() => seekAndPlay(attempt + 1), 20); };
      video.addEventListener('seeked', onSeeked);
      try { video.currentTime = target; } catch { /* Media metadata can still be settling; the timed retry handles it. */ }
      fallback = window.setTimeout(() => { video.removeEventListener('seeked', onSeeked); seekAndPlay(attempt + 1); }, 320);
    };
    seekAndPlay();
  };

  useEffect(() => { if (desktopApi) void desktopApi.updateAiContext(studyAiContext); }, [studyAiContext]);
  const replay = (count = true) => {
    if (feedback === 'passed') return;
    setHeardIndex(-1); setFeedback('idle');
    repeatRemaining.current = count ? Math.max(0, settings.replayCount - 1) : 0;
    if (count) setStats((value) => ({ ...value, replayed: value.replayed + 1 }));
    if (session) playRealNode();
    else { setPlaying(true); setPlayProgress(0); }
  };
  const togglePlayback = () => {
    if (feedback === 'passed') return;
    const video = videoRef.current;
    if (session && !video) return;
    if (!video) { if (playProgress >= 1) replay(false); else setPlaying((value) => !value); return; }
    if (!video.paused) { video.pause(); return; }
    const active = activePlayback.current;
    if (active?.index === index && video.currentTime >= active.start - .04 && video.currentTime < active.end) {
      void video.play().catch(() => setPlaying(false));
    } else replay(false);
  };
  useEffect(() => {
    setInput(''); setRevealed(false); setAnswerWasShown(false); setFeedback('idle'); setAttempts(0);
    setExplain(false); setAnalysis(null); setAnalysisError(''); setAnalysisLoading(false); setHeardIndex(-1);
    const timer = videoReady ? window.setTimeout(() => {
      repeatRemaining.current = 0;
      if (session) playRealNode();
      else { setPlaying(true); setPlayProgress(0); }
    }, 80) : undefined;
    return () => {
      translationRequest.current += 1;
      seekTokenRef.current += 1;
      activePlayback.current = null;
      videoRef.current?.pause();
      window.clearTimeout(timer);
      window.clearTimeout(advanceTimer.current);
    };
  }, [index, videoReady, lessonSegments]);
  useEffect(() => { if (session || !playing) return; const started = performance.now() - playProgress * duration * 1000; const timer = window.setInterval(() => { const next = Math.min(1, (performance.now() - started) / (duration * 1000)); setPlayProgress(next); if (next >= 1) { setPlaying(false); setHeardIndex(index); window.clearInterval(timer); } }, 40); return () => window.clearInterval(timer); }, [playing, duration, session, index]);
  useEffect(() => { if (canAnswer && feedback !== 'passed') inputRef.current?.focus(); }, [canAnswer, feedback]);
  useEffect(() => { const handler = (event: globalThis.KeyboardEvent) => { const typing = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement; if (event.key === 'Escape') { setRevealed(false); setExplain(false); return; } if (typing) return; if (event.code === 'Space') { event.preventDefault(); togglePlayback(); } else if (event.key.toLowerCase() === 'r') replay(); else if (event.key === 'ArrowUp') { event.preventDefault(); previous(); } else if (event.key === 'ArrowDown') { event.preventDefault(); skip(); } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler); });
  const finishCurrentCue = () => {
    activePlayback.current = null;
    if (repeatRemaining.current > 0) { repeatRemaining.current -= 1; playRealNode(); return; }
    videoRef.current?.pause();
    setPlaying(false);
    setPlayProgress(1);
    setHeardIndex(index);
  };
  const finishAtCueEnd = (video: HTMLVideoElement) => {
    const active = activePlayback.current;
    if (!active || active.index !== index || video.seeking || (video.currentTime < active.end && !video.ended)) return;
    finishCurrentCue();
  };
  const handleTimeUpdate = () => {
    const video = videoRef.current;
    const active = activePlayback.current;
    if (!video || !active || active.index !== index || video.seeking) return;
    setPlayProgress(Math.max(0, Math.min(1, (video.currentTime - active.start) / Math.max(.05, active.end - active.start))));
    finishAtCueEnd(video);
  };
  useEffect(() => {
    if (!session || !playing) return;
    let frame = 0;
    const checkPlaybackEnd = () => {
      const video = videoRef.current;
      if (video && !video.paused) finishAtCueEnd(video);
      frame = requestAnimationFrame(checkPlaybackEnd);
    };
    frame = requestAnimationFrame(checkPlaybackEnd);
    return () => cancelAnimationFrame(frame);
  }, [session, playing, index, lessonSegments, rate, volume]);
  const recordMistake = (usedAnswer = false) => { const record = { id: segment.id, text: segment.text, time: timecode(segment.start), errors: Math.max(1, attempts + 1), revealed: usedAnswer || answerWasShown }; mistakesRef.current = [record, ...mistakesRef.current.filter((item) => item.id !== record.id)]; };
  const advance = (baseStats = stats) => { window.clearTimeout(advanceTimer.current); const nextStats = withElapsedTime({ ...baseStats, practiced: baseStats.practiced + 1 }); setStats(nextStats); if (index === lessonSegments.length - 1) { persist(lessonSegments.length, true, nextStats); onComplete(nextStats, mistakesRef.current); } else { persist(index + 1, false, nextStats); setIndex((value) => value + 1); } };
  const check = () => {
    if (!input.trim() || !canAnswer || feedback === 'passed') return;
    const result = compareAnswer(input, segment.text);
    setScore(Math.floor(result.accuracy * 100) / 100);
    if (!passesSpellingCheck(result, settings.spellingStrictness)) {
      setAttempts((value) => value + 1);
      setFeedback(result.accuracy >= 78 ? 'almost' : 'retry');
      recordMistake();
      return;
    }
    if (session && desktopApi) void desktopApi.recordLearningEvent({ kind: 'sentence', id: `${session.id}:${segment.id}`, remembered: !answerWasShown }).catch(() => undefined);
    const nextStats = attempts === 0 && !answerWasShown ? { ...stats, firstTry: stats.firstTry + 1 } : stats;
    setStats(nextStats);
    setFeedback('passed');
    if (settings.autoPlayNext) advanceTimer.current = window.setTimeout(() => advance(nextStats), 760);
  };
  const loadAnalysis = async () => {
    if (analysis?.translation || analysisLoading) return;
    const request = ++translationRequest.current;
    const localAnalysis = mockSentenceAnalysis(segment.text);
    localAnalysis.translation = segment.translation || (session ? '' : localAnalysis.translation);
    setAnalysis(localAnalysis);
    setAnalysisError('');
    if (localAnalysis.translation || !desktopApi) return;
    setAnalysisLoading(true);
    try {
      const translation = await desktopApi.translateText(segment.text);
      if (request === translationRequest.current) setAnalysis({ ...localAnalysis, translation });
    } catch (error) {
      if (request === translationRequest.current) setAnalysisError(ipcMessage(error));
    } finally {
      if (request === translationRequest.current) setAnalysisLoading(false);
    }
  };
  const toggleAnswer = () => { if (!canAnswer || feedback === 'passed') return; if (revealed) { setRevealed(false); setExplain(false); window.setTimeout(() => inputRef.current?.focus(), 50); return; } if (!answerWasShown) { setStats((value) => ({ ...value, usedAnswer: value.usedAnswer + 1 })); setAnswerWasShown(true); recordMistake(true); } setRevealed(true); setFeedback('idle'); void loadAnalysis(); window.setTimeout(() => inputRef.current?.focus(), 50); };

  const [maskError, setMaskError] = useState('');
  const saveMask = (value: number) => {
    setMaskPercent(value);
    setMaskError('');
    if (session && desktopApi) void desktopApi.saveSubtitleMask(session.id, value).catch((error) => setMaskError(ipcMessage(error)));
  };

  const toggleFavorite = async () => {
    const nextIds = new Set(favoriteIds);
    const syncId = `${session?.id || 'mock'}:${segment.id}`;
    if (nextIds.has(segment.id)) {
      nextIds.delete(segment.id);
      favoritesRef.current = favoritesRef.current.filter((item) => item.id !== segment.id);
      if (desktopApi) await desktopApi.removeSentence(syncId).catch(() => false);
    } else {
      nextIds.add(segment.id);
      const favorite = { id: segment.id, text: segment.text, translation: segment.translation || analysis?.translation || '', time: timecode(segment.start), errors: attempts, revealed: answerWasShown };
      favoritesRef.current = [favorite, ...favoritesRef.current.filter((item) => item.id !== segment.id)];
      if (desktopApi) await desktopApi.saveSentence({ id: syncId, text: segment.text, translation: favorite.translation, videoTitle: session?.title || exampleLessonTitle, startTime: favorite.time, lessonId: session?.id || '', segmentId: String(segment.id), savedAt: new Date().toISOString() }).catch(() => undefined);
    }
    setFavoriteIds(nextIds);
    persist(index, false, stats);
  };
  const next = () => advance();
  const skip = () => { recordMistake(true); const nextStats = !answerWasShown ? { ...stats, usedAnswer: stats.usedAnswer + 1 } : stats; setStats(nextStats); advance(nextStats); };
  const previous = () => { if (index > 0) { window.clearTimeout(advanceTimer.current); persist(index - 1, false, stats); setIndex((value) => value - 1); } };
  const leave = () => { persist(index, false, stats); videoRef.current?.pause(); onExit(); };
  const inputKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); check(); } else if (event.key === 'Tab') { event.preventDefault(); toggleAnswer(); } };
  const comparison = useMemo(() => wordComparison(input, segment.text), [input, segment.text]);
  const title = session?.title || exampleLessonTitle;
  const subtitleSource = session?.subtitleMethod === 'ocr' ? '画面字幕 OCR'
    : session?.subtitleMethod === 'speech' ? '本机语音转写'
    : session?.subtitleSource === 'manual' ? '人工字幕' : '自动字幕';
  return <div className="study-page"><header className="study-topbar"><button className="back-link" onClick={leave}><ArrowLeft size={17} /> 退出练习</button><div className="study-video-title"><strong>{title}</strong><span>英语 · {subtitleSource}</span></div><div className="study-actions"><button className="shortcut-button"><Keyboard size={16} /> 快捷键</button></div></header><div className="lesson-progress"><span style={{ width: `${((index + (feedback === 'passed' ? 1 : 0)) / lessonSegments.length) * 100}%` }} /></div>
    <main className="study-layout"><section className="player-side"><div className="player-title"><div><span className="section-kicker">当前视频</span><h1>{title}</h1></div><span>{index + 1} / {lessonSegments.length}</span></div>
      <div className="mock-player">
          {session?.videoUrl ? <video ref={videoRef} src={session.videoUrl} preload="auto" onLoadedMetadata={() => setVideoReady(true)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={handleTimeUpdate} onEnded={handleTimeUpdate} /> : <img src={thumbnail} alt="" />}
        <div className="player-shade" />
        {session && <PlayerSubtitleMask value={maskPercent} onChange={setMaskPercent} onSave={saveMask} />}
        <button className="center-play" aria-label={playing ? '暂停' : '播放'} disabled={Boolean(session && !session.videoUrl)} onClick={togglePlayback}>{playing ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}</button>
        <div className="node-badge"><Headphones size={14} /> {playing ? '正在听…' : heardIndex === index ? '本句已播完' : '当前句待播放'}</div>
        <div className="player-bottom">
          <button aria-label={playing ? '暂停' : '播放'} onClick={togglePlayback}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button>
          <span>{timecode(segment.start + playProgress * (segment.end - segment.start))}</span>
          <div className="video-track">{lessonSegments.map((item, itemIndex) => <i key={item.id} className={itemIndex === index ? 'active' : itemIndex < index ? 'passed' : ''} />)}<b style={{ left: `${playProgress * 100}%` }} /></div>
          <span>{timecode(segment.end)}</span><Volume2 size={16} />
          <input type="range" value={volume} onChange={(event) => { const next = Number(event.target.value); setVolume(next); if (videoRef.current) videoRef.current.volume = next / 100; }} aria-label="音量" />
        </div>
      </div>
      {session && !session.videoUrl && <div className="inline-state warning" role="status"><AlertCircle size={19} /><div><strong>没有可播放的本地视频</strong><p>课程字幕和听写进度已保留。</p></div></div>}
      <div className="playback-controls">
        <button className="button subtle" disabled={!videoReady} onClick={() => replay()}><RotateCcw size={16} /> 重听 <kbd>R</kbd></button>
        <div className="speed-picker">{rates.map((value) => <button className={rate === value ? 'active' : ''} key={value} onClick={() => { setRate(value); if (videoRef.current) videoRef.current.playbackRate = value; }}>{value}×</button>)}</div>
        <span>{timecode(segment.start)} – {timecode(segment.end)}</span>
      </div>
      {(maskError || matched > 0) && <small className="subtitle-timing-status" role="status">{maskError || `已自动校准 ${matched} / ${lessonSegments.length} 句`}</small>}
      <InlineStudyAssistant context={studyAiContext} />
    </section>
    <section className="trainer-side"><div className="trainer-heading"><div><span className="section-kicker">第 {String(index + 1).padStart(2,'0')} 句，共 {String(lessonSegments.length).padStart(2,'0')} 句</span><h2>听一句，写下你听到的内容。</h2></div><IconButton className={favoriteIds.has(segment.id) ? 'favorite-active' : ''} label={favoriteIds.has(segment.id) ? '取消收藏当前句' : '收藏当前句'} onClick={toggleFavorite}><Star size={18} fill={favoriteIds.has(segment.id) ? 'currentColor' : 'none'} /></IconButton></div>
      <div className="sentence-meta"><span><Clock3 size={14} /> {timecode(segment.start)} – {timecode(segment.end)}</span>{canAnswer && <span className="ready-dot"><i /> 可以开始作答</span>}</div>
      {revealed && <div className="revealed-answer"><div className="revealed-answer-heading"><span>正确答案 · 点词查看释义</span>{session?.subtitleSource !== 'manual' && <small>自动字幕可能有误</small>}</div><AnswerVocabulary key={`${session?.id}:${segment.id}`} sentence={segment.text} analysis={analysis} />
        <p className="answer-translation" aria-live="polite">{analysis?.translation || (analysisLoading ? '正在 AI 翻译…' : '')}{analysis?.translation && session && <small> · {segment.translation ? '原字幕' : 'AI 翻译'}</small>}</p>
        {analysisError && <><small className="analysis-error">{analysisError}</small><button className="text-action" onClick={() => void loadAnalysis()}>重试翻译</button></>}
        <button className="text-action" onClick={() => setExplain((value) => !value)}>查看解析 <ChevronRight size={15} /></button>{explain && <div className="explain-panel"><strong>真实用法</strong><p>结合上下文理解语气与搭配；有疑问可在侧边栏打开 AI 英语助教。</p></div>}
      </div>}
      <label className={`dictation-input ${feedback}`}><span>{answerWasShown ? '已查看答案，请重新输入' : '你的答案'}</span><textarea ref={inputRef} value={input} onChange={(event) => { setInput(event.target.value); if (feedback !== 'idle') setFeedback('idle'); }} onKeyDown={inputKey} placeholder={canAnswer ? '输入你听到的英文…' : '请先听完整句子…'} disabled={!canAnswer || feedback === 'passed'} spellCheck={false} /><small>{input.length} 个字符</small></label>
      {feedback !== 'idle' && <div className={`answer-feedback ${feedback}`}><div className="feedback-title">{feedback === 'passed' ? <><CheckCircle2 size={18} /> {score === 100 ? '完全正确' : `已通过 · ${score}%`}</> : feedback === 'almost' ? <><Zap size={18} /> 很接近了 · {score}%</> : <><RotateCcw size={18} /> 再试一次 · {score}%</>}</div>{score < 100 && <div className="word-comparison">{comparison.map((part,index) => <span className={part.ok ? '' : 'miss'} key={`${part.word}-${index}`}>{part.word}</span>)}</div>}{feedback !== 'passed' && <p>{feedback === 'almost' ? '还有几个词需要注意。重听一次，留意高亮部分的声音。' : '再听一次，检查答案前先留意句子中的重读词。'}</p>}</div>}
      <div className="trainer-actions"><button className="button ghost" onClick={toggleAnswer} disabled={!canAnswer || feedback === 'passed'}>{revealed ? <EyeOff size={16} /> : <Eye size={16} />} {revealed ? '隐藏答案' : '显示答案'} <kbd>Tab</kbd></button><button className="button primary" onClick={feedback === 'passed' ? next : check} disabled={!canAnswer || !input.trim()}>{feedback === 'passed' ? '继续' : answerWasShown ? '检查拼写' : '检查'} <kbd>Enter</kbd></button></div>
      <div className="sentence-nav"><button onClick={previous} disabled={index === 0}><ArrowUp size={15} /> 上一句</button><span><button onClick={() => replay()}><RotateCcw size={15} /> 重听</button><i /><button onClick={skip}>跳过 <ArrowDown size={15} /></button></span><button onClick={skip}>下一句 <ArrowDown size={15} /></button></div>
    </section></main>
  </div>;
}

function InlineStudyAssistant({ context }: { context: AiStudyContext }) {
  const [question, setQuestion] = useState(''); const [answer, setAnswer] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [needsKey, setNeedsKey] = useState(false);
  const ask = async (event?: FormEvent, suggestedQuestion?: string) => {
    event?.preventDefault(); const prompt = (suggestedQuestion || question).trim(); if (!prompt || busy) return;
    setBusy(true); setError(''); setAnswer(''); setNeedsKey(false); if (suggestedQuestion) setQuestion(suggestedQuestion);
    const contextText = `视频：${context.videoTitle}\n上一句：${context.previous || '无'}\n当前句：${context.current}\n下一句：${context.next || '无'}`;
    try {
      if (!desktopApi) throw new Error('请在「听懂口语」桌面应用中使用 AI 助教。');
      const reply = await desktopApi.askAi(prompt, contextText);
      if (reply.status === 'needs-key') setNeedsKey(true);
      else setAnswer(reply.text);
    } catch (caught) { setError(ipcMessage(caught)); }
    finally { setBusy(false); }
  };
  return <section className="inline-ai" aria-labelledby="inline-assistant-heading">
    <header className="assistant-header">
      <span className="assistant-mark" aria-hidden="true"><MessageCircle size={19} /></span>
      <div><h2 id="inline-assistant-heading">AI 英语助教</h2><small>可直接提问当前句</small></div>
      <small className="assistant-model">{AI_MODEL_LABEL}</small>
    </header>
    {answer && <div className="inline-ai-answer" aria-live="polite"><AssistantReply text={answer} /></div>}
    {busy && <p className="assistant-status" role="status"><span className="thin-spinner" /> 正在生成回答…</p>}
    {needsKey && <AiKeyPrompt />}
    {error && <div className="ai-error" role="alert"><AlertCircle size={16} /> {error}</div>}
    <div className="assistant-quick-questions">{['这句话什么意思？', '这里是什么语法？', '怎么自然地使用？'].map((item) => <button key={item} disabled={busy} onClick={() => void ask(undefined, item)}>{item}</button>)}</div>
    <form className="assistant-composer" onSubmit={ask}>
      <input aria-label="向助教提问" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="输入你的问题…" />
      <button className="button primary" disabled={!question.trim() || busy}><Send size={16} /> 发送</button>
    </form>
  </section>;
}

function wordComparison(input: string, answer: string) { const given = normalizeAnswer(input).split(' '); return normalizeAnswer(answer).split(' ').map((word, index) => ({ word, ok: given[index] === word })); }

interface AiMessage { role: 'user' | 'assistant'; text: string; }
function AiAssistantWindow() {
  const [messages, setMessages] = useState<AiMessage[]>([{ role: 'assistant', text: '你好，我是你的 AI 英语助教。可以问我单词含义、短语用法或基础语法问题。' }]);
  const [question, setQuestion] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [studyContext, setStudyContext] = useState<AiStudyContext | null>(null); const endRef = useRef<HTMLDivElement>(null);
  const [needsKey, setNeedsKey] = useState(false);
  useEffect(() => { if (!desktopApi) return; void desktopApi.getAiContext().then(setStudyContext); return desktopApi.onAiContext(setStudyContext); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, busy, needsKey]);
  const ask = async (event?: FormEvent) => {
    event?.preventDefault(); const prompt = question.trim(); if (!prompt || busy) return;
    setBusy(true); setError(''); setNeedsKey(false);
    const contextText = studyContext ? `视频：${studyContext.videoTitle}\n上一句：${studyContext.previous || '无'}\n当前句：${studyContext.current}\n下一句：${studyContext.next || '无'}` : '';
    try {
      if (!desktopApi) throw new Error('请在「听懂口语」桌面应用中使用 AI 助教。');
      const reply = await desktopApi.askAi(prompt, contextText);
      if (reply.status === 'needs-key') setNeedsKey(true);
      else {
        setMessages((current) => [...current, { role: 'user', text: prompt }, { role: 'assistant', text: reply.text }]);
        setQuestion((current) => current.trim() === prompt ? '' : current);
      }
    } catch (caught) { setError(ipcMessage(caught)); }
    finally { setBusy(false); }
  };
  return <div className="ai-window">
    <header className="assistant-header"><Brand compact /><div><h1>AI 英语助教</h1><small>{AI_MODEL_LABEL}</small></div></header>
    <main>
      {studyContext?.current && <aside className="ai-context-card"><span>当前学习句子</span><strong>{studyContext.current}</strong></aside>}
      <div className="ai-messages" role="log" aria-label="助教对话">
        {messages.map((message, index) => <div className={`ai-message ${message.role}`} key={index}>
          {message.role === 'assistant' ? <AssistantReply text={message.text} /> : message.text}
        </div>)}
        {busy && <p className="assistant-status" role="status"><span className="thin-spinner" /> 正在生成回答…</p>}
        {needsKey && <AiKeyPrompt />}
        {error && <div className="ai-error" role="alert"><AlertCircle size={16} /> {error}</div>}
        <div ref={endRef} />
      </div>
    </main>
    <footer className="assistant-footer">
      <div className="assistant-quick-questions">{['这句话是什么意思？', '这里用了什么语法？', '这个表达自然吗？'].map((item) => <button key={item} disabled={busy} onClick={() => setQuestion(item)}>{item}</button>)}</div>
      <form className="assistant-composer" onSubmit={ask}>
        <textarea aria-label="向助教提问" rows={2} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(); }
        }} placeholder="输入你的问题…" />
        <button className="button primary" disabled={!question.trim() || busy}><Send size={16} /> 发送</button>
      </form>
    </footer>
  </div>;
}

function CompletePage({ stats, onHome, onReview, onReplay }: { stats: SessionStats; onHome: () => void; onReview: () => void; onReplay: () => void }) {
  const accuracy = Math.round((stats.firstTry / Math.max(1, stats.practiced || segments.length)) * 100); const minutes = Math.max(1, Math.round((stats.totalTimeSeconds || (Date.now() - stats.startedAt) / 1000) / 60));
  return <div className="complete-page"><header><Brand /><button className="icon-button" aria-label="关闭" onClick={onHome}><X size={18} /></button></header><main><div className="completion-mark"><Check size={25} /></div><span className="section-kicker">练习完成</span><h1>完整听完了一个视频。</h1><p>本次听写练习已经完成</p><div className="completion-stats"><div><strong>{stats.practiced}</strong><span>练习句子</span></div><div><strong>{stats.firstTry}</strong><span>首次通过</span></div><div><strong>{stats.replayed}</strong><span>重听次数</span></div><div><strong>{stats.usedAnswer}</strong><span>查看答案</span></div></div><div className="completion-detail"><div><span>首次通过率</span><strong>{accuracy}%</strong></div><div><span>总用时</span><strong>{minutes} 分钟</strong></div></div><div className="completion-actions"><button className="button subtle" onClick={onReplay}><RotateCcw size={16} /> 重新练习</button><button className="button subtle" onClick={onHome}>返回首页</button><button className="button primary" onClick={onReview}>复习收藏 <ArrowRight size={16} /></button></div></main></div>;
}

function App() { return window.location.hash === '#ai' ? <AiAssistantWindow /> : <MainApplication />; }

export default App;
