const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('linguaLoop', {
  importBilibiliVideo: (url) => ipcRenderer.invoke('study:import-bilibili', url),
  importLocalVideo: () => ipcRenderer.invoke('study:import-local'),
  translateText: (text) => ipcRenderer.invoke('study:translate', text),
  listLessons: () => ipcRenderer.invoke('library:list'),
  loadLesson: (lessonId) => ipcRenderer.invoke('library:load', lessonId),
  saveSubtitleMask: (id, value) => ipcRenderer.invoke('library:save-subtitle-mask', id, value),
  saveLessonProgress: (lessonId, progress) => ipcRenderer.invoke('library:save-progress', lessonId, progress),
  deleteLesson: (lessonId) => ipcRenderer.invoke('library:delete', lessonId),
  chooseLibraryFolder: () => ipcRenderer.invoke('library:choose-folder'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  getCapabilities: () => ipcRenderer.invoke('app:capabilities'),
  getProfile: () => ipcRenderer.invoke('profile:get'),
  saveProfile: (profile) => ipcRenderer.invoke('profile:save', profile),
  selectProfileAvatar: (choice) => ipcRenderer.invoke('profile:select-avatar', choice),
  chooseProfileAvatar: () => ipcRenderer.invoke('profile:choose-avatar'),
  biliLoginStart: () => ipcRenderer.invoke('bili:login-start'),
  biliLoginPoll: () => ipcRenderer.invoke('bili:login-poll'),
  biliLogout: () => ipcRenderer.invoke('bili:logout'),
  getAiConfig: () => ipcRenderer.invoke('ai:get-config'),
  saveAiKey: (apiKey) => ipcRenderer.invoke('ai:save-key', apiKey),
  verifyAiConfig: () => ipcRenderer.invoke('ai:verify'),
  clearAiKey: () => ipcRenderer.invoke('ai:clear-key'),
  askAi: (question, context) => ipcRenderer.invoke('ai:ask', question, context),
  openAiWindow: (context) => ipcRenderer.invoke('ai:open-window', context),
  updateAiContext: (context) => ipcRenderer.invoke('ai:update-context', context),
  getAiContext: () => ipcRenderer.invoke('ai:get-context'),
  onAiContext: (listener) => {
    const handler = (_event, context) => listener(context);
    ipcRenderer.on('ai:context-updated', handler);
    return () => ipcRenderer.removeListener('ai:context-updated', handler);
  },
  listWords: () => ipcRenderer.invoke('wordbook:list'),
  exportWordbook: () => ipcRenderer.invoke('wordbook:export'),
  saveWord: (entry) => ipcRenderer.invoke('wordbook:save', entry),
  removeWord: (wordId) => ipcRenderer.invoke('wordbook:remove', wordId),
  listSentences: () => ipcRenderer.invoke('sentences:list'),
  saveSentence: (item) => ipcRenderer.invoke('sentences:save', item),
  removeSentence: (itemId) => ipcRenderer.invoke('sentences:remove', itemId),
  reviewItem: (event) => ipcRenderer.invoke('collection:review', event),
  getLearningStatistics: () => ipcRenderer.invoke('learning:statistics'),
  recordLearningEvent: (item) => ipcRenderer.invoke('learning:record', item),
  openFolder: (folder) => ipcRenderer.invoke('study:open-folder', folder),
  onDownloadProgress: (listener) => {
    const handler = (_event, progress) => listener(progress);
    ipcRenderer.on('study:download-progress', handler);
    return () => ipcRenderer.removeListener('study:download-progress', handler);
  },
});
