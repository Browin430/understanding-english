import type { SpellingStrictness } from '../types/study';

export function normalizeAnswer(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(left: string, right: string): number {
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  const current = new Array<number>(right.length + 1);
  for (let i = 1; i <= left.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    for (let j = 0; j <= right.length; j += 1) previous[j] = current[j];
  }
  return previous[right.length];
}

export function compareAnswer(input: string, answer: string) {
  const normalizedInput = normalizeAnswer(input);
  const normalizedAnswer = normalizeAnswer(answer);
  const maximum = Math.max(normalizedInput.length, normalizedAnswer.length, 1);
  const distance = levenshteinDistance(normalizedInput, normalizedAnswer);
  const accuracy = ((maximum - distance) * 100) / maximum;
  return {
    exact: normalizedInput === normalizedAnswer,
    score: Math.round(accuracy),
    accuracy,
    normalizedInput,
    normalizedAnswer,
  };
}


export function passesSpellingCheck(result: ReturnType<typeof compareAnswer>, strictness: SpellingStrictness) {
  if (!result.normalizedInput || !result.normalizedAnswer) return false;
  if (strictness === 'strict') return result.exact;
  if (strictness === 'relaxed') return result.accuracy >= 60;
  return result.accuracy > 80;
}
