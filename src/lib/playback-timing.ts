import type { StudySegment } from '../types/study';

type CueTiming = Pick<StudySegment, 'start' | 'end' | 'timingSource'>;

export function playbackWindow(
  segment: CueTiming,
  mediaDuration: number,
  startPaddingMs: number,
  endPaddingMs: number,
  previous?: CueTiming,
  next?: CueTiming,
) {
  const duration = Number.isFinite(mediaDuration) ? mediaDuration : Infinity;
  let before = segment.timingSource === 'manual' ? 0 : startPaddingMs / 1000;
  let after = segment.timingSource === 'manual' ? 0 : endPaddingMs / 1000;
  if (segment.timingSource === 'speech') {
    if (previous?.timingSource === 'speech') before = Math.min(before, Math.max(0, segment.start - previous.end) / 2);
    if (next?.timingSource === 'speech') after = Math.min(after, Math.max(0, next.start - segment.end) / 2);
  }
  return {
    start: Math.max(0, Math.min(duration - .05, segment.start - before)),
    end: Math.min(duration, segment.end + after),
  };
}
