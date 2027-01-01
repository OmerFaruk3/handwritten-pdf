import { useRef, useState, type PointerEvent } from 'react';
import { densify, type Drawing, type Stroke } from '../hand/ink';
import { drawingPath } from './ink-view';

/** Çizim alanı: 1 em = 100 birim, taban çizgisi y = 0. */
const VIEW = { x: 0, y: -92, width: 150, height: 130 };
const LINES = [
  { y: -68, kind: 'faint' },
  { y: -45, kind: 'dashed' },
  { y: 0, kind: 'base' },
  { y: 22, kind: 'faint' },
];

interface Props {
  drawing: Drawing;
  pen: number;
  /** Harflerde satır çizgileri gösterilir; öbür semboller kendiliğinden yerine oturur. */
  lined: boolean;
  label: string;
  onStroke: (stroke: Stroke) => void;
}

export function Pad({ drawing, pen, lined, label, onStroke }: Props) {
  const [live, setLive] = useState<Stroke>([]);
  const stroke = useRef<Stroke>([]);
  const active = useRef<{ id: number; time: number; pressure: number } | null>(null);
  /** Kalem kullanan birinin ekrana değen avucu çizgi bırakmasın. */
  const penSeen = useRef(false);

  function add(e: PointerEvent<SVGSVGElement>, event: globalThis.PointerEvent) {
    const area = e.currentTarget.getBoundingClientRect();
    const x = (VIEW.x + ((event.clientX - area.left) / area.width) * VIEW.width) / 100;
    const y = (VIEW.y + ((event.clientY - area.top) / area.height) * VIEW.height) / 100;
    const s = stroke.current;
    const state = active.current!;
    if (s.length > 0) {
      const distance = Math.hypot(x - s.at(-3)!, y - s.at(-2)!);
      if (distance < 0.008) return;
      // Parmak ve farede basınç bilgisi yok: hızlı çizilen yer ince, yavaş çizilen kalın sayılır.
      const speed = distance / Math.max(1, event.timeStamp - state.time);
      const now = event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : Math.max(0.25, 0.75 - speed * 70);
      state.pressure += (now - state.pressure) * 0.3;
    }
    state.time = event.timeStamp;
    s.push(x, y, state.pressure);
  }

  return (
    <svg
      className="pad"
      viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`}
      role="img"
      aria-label={label}
      onPointerDown={(e) => {
        if (e.pointerType === 'pen') penSeen.current = true;
        if (active.current || e.button !== 0 || (e.pointerType === 'touch' && penSeen.current)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        active.current = { id: e.pointerId, time: e.timeStamp, pressure: 0.5 };
        stroke.current = [];
        add(e, e.nativeEvent);
        setLive([...stroke.current]);
      }}
      onPointerMove={(e) => {
        if (active.current?.id !== e.pointerId) return;
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const event of events.length > 0 ? events : [e.nativeEvent]) add(e, event);
        setLive([...stroke.current]);
      }}
      onPointerUp={(e) => {
        if (active.current?.id !== e.pointerId) return;
        active.current = null;
        onStroke(densify(stroke.current, 0.05));
        setLive([]);
      }}
      onPointerCancel={() => {
        active.current = null;
        setLive([]);
      }}
    >
      {lined && LINES.map(({ y, kind }) => <line key={y} className={kind} x1={VIEW.x} x2={VIEW.x + VIEW.width} y1={y} y2={y} />)}
      <path d={drawingPath(live.length > 0 ? [...drawing, live] : drawing, pen)} />
    </svg>
  );
}
