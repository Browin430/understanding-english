import type { SentenceAnalysis } from '../types/study';

export function splitSentence(text: string) {
  return text.match(/[A-Za-z]+(?:['’][A-Za-z]+)*|[^A-Za-z]+/g) || [];
}

export function normalizeWord(word: string) {
  return word.toLowerCase().replaceAll('’', "'");
}

const mockTranslations: Record<string, string> = {
  'You probably understand more English than you think.': '你对英语的理解可能比自己以为的更多。',
  'But understanding and speaking are two very different skills.': '但理解和口语是两种截然不同的技能。',
  "And that's completely normal.": '而且这完全正常。',
  'The problem is not that you need to learn more words.': '问题并不是你需要学习更多单词。',
  'It is that your brain needs more practice retrieving them.': '而是你的大脑需要更多提取这些单词的练习。',
  'Think about how quickly people speak in real conversations.': '想想人们在真实对话中说得有多快。',
  'They connect words, reduce sounds, and change their rhythm.': '他们会连读、弱化声音，并改变说话节奏。',
  'That can make familiar words sound completely new.': '这会让熟悉的单词听起来完全陌生。',
  "So don't worry if you miss a sentence the first time.": '所以第一次没听懂一句话时，不必担心。',
  'Replay it and pay attention to the stressed words.': '重新播放，并留意重读的单词。',
  'Little by little, the sounds will become easier to recognize.': '渐渐地，这些声音会变得更容易辨认。',
  'The goal is to notice how English is actually used.': '目标是留意英语在现实中究竟是怎样使用的。',
};

const commonWords: Record<string, string> = {
  you: '你；你们', probably: '很可能；大概', understand: '理解；听懂', more: '更多', english: '英语', than: '比', think: '认为；思考',
  but: '但是', understanding: '理解', and: '和；并且', speaking: '说话；口语', are: '是', two: '两个', very: '非常', different: '不同的', skills: '技能',
  that: '那；那个', completely: '完全地', normal: '正常的', the: '这个；该', problem: '问题', is: '是', not: '不；不是', need: '需要', to: '去；向', learn: '学习', words: '单词',
  it: '它；这', your: '你的', brain: '大脑', needs: '需要', practice: '练习', retrieving: '提取；回想', them: '它们', about: '关于；大约', how: '如何；多么', quickly: '快速地', people: '人们', speak: '说话', in: '在……中', real: '真实的', conversations: '对话',
  they: '他们；它们', connect: '连接；连读', reduce: '减少；弱化', sounds: '声音', change: '改变', their: '他们的', rhythm: '节奏', can: '能够', make: '使；制作', familiar: '熟悉的', sound: '听起来；声音', new: '新的',
  so: '所以', "don't": '不要', worry: '担心', if: '如果', miss: '错过；没听懂', a: '一个', sentence: '句子', first: '第一次；第一', time: '次；时间', replay: '重新播放', pay: '给予；支付', attention: '注意', stressed: '重读的；强调的', little: '少量；小的', by: '通过；逐渐', will: '将会', become: '变得', easier: '更容易的', recognize: '辨认；识别', goal: '目标', notice: '注意到', actually: '实际上；真正地', used: '被使用的', "that's": '那是；这是',
};

export function mockSentenceAnalysis(sentence: string): SentenceAnalysis {
  const seen = new Set<string>();
  const words = splitSentence(sentence).filter((token) => /^[A-Za-z]/.test(token)).flatMap((token) => {
    const key = normalizeWord(token);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ word: token, translation: commonWords[key] || '', partOfSpeech: '', note: '' }];
  });
  return { translation: mockTranslations[sentence] || '', words };
}
