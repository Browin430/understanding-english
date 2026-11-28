import { useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { GripHorizontal } from 'lucide-react';

const maxHeight = 65;
const clamp = (value: number) => Math.round(Math.min(maxHeight, Math.max(0, value)));

export function PlayerSubtitleMask({ value, onChange, onSave }: {
  value: number;
  onChange: (value: number) => void;
  onSave: (value: number) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; startY: number; startValue: number; latest: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== event.pointerId || !layer.current) return;
    const height = layer.current.getBoundingClientRect().height;
    if (!height) return;
    const next = clamp(drag.current.startValue + (drag.current.startY - event.clientY) * 100 / height);
    drag.current.latest = next;
    onChange(next);
  };
  const finish = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== event.pointerId) return;
    const next = drag.current.latest;
    drag.current = null;
    setDragging(false);
    onSave(next);
  };

  return <div ref={layer} className={`subtitle-mask-layer${dragging ? ' dragging' : ''}`} style={{ '--mask-height': `${value}%` } as CSSProperties}>
    {value > 0 && <div className="subtitle-mask-glass" aria-hidden="true" />}
    <div className="subtitle-mask-handle" role="slider" tabIndex={0} aria-label="字幕遮挡高度" aria-orientation="vertical"
      aria-valuemin={0} aria-valuemax={maxHeight} aria-valuenow={value} aria-valuetext={value ? `遮挡底部 ${value}%` : '已收起'}
      title="上下拖动调整字幕遮挡，拖到底收起"
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, startY: event.clientY, startValue: value, latest: value };
        setDragging(true);
      }}
      onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onKeyDown={(event) => {
        const changes: Record<string, number> = { ArrowUp: value + 3, ArrowDown: value - 3, Home: 0, End: maxHeight };
        if (!Object.hasOwn(changes, event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const next = clamp(changes[event.key]);
        onChange(next);
        onSave(next);
      }}>
      <GripHorizontal size={15} aria-hidden="true" /><span>遮挡字幕</span>
    </div>
  </div>;
}
