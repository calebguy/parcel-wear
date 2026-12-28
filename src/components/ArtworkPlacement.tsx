import { useRef, type PointerEvent } from 'react';
import type { Placement } from '../../shared/types';
import { clampPosition, clampScale, placementAt, type ArtworkBounds } from '../lib/placement';

export type PlacementEditor = {
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  onChange: (placement: Placement) => void;
};
type Point = { x: number; y: number };
type Gesture = {
  points: Map<number, Point>;
  start: Point;
  bounds: ArtworkBounds;
  placement: Placement;
  corner?: Point;
  distance?: number;
};

export function ArtworkPlacement({
  region,
  bounds,
  placement,
  editor,
}: {
  region: ArtworkBounds;
  bounds: ArtworkBounds;
  placement: Placement;
  editor: PlacementEditor;
}) {
  const gesture = useRef<Gesture | null>(null);
  const group = useRef<SVGGElement>(null);
  function point(event: PointerEvent<SVGElement>) {
    const matrix = group.current?.getScreenCTM();
    return matrix
      ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      : null;
  }
  function begin(event: PointerEvent<SVGElement>, corner?: Point) {
    if (editor.disabled || event.button !== 0 || (gesture.current?.points.size ?? 0) >= 2) return;
    const position = point(event);
    if (!position) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    editor.onSelect();
    if (!gesture.current) {
      gesture.current = { points: new Map(), start: position, bounds, placement, corner };
    }
    const current = gesture.current;
    current.points.set(event.pointerId, position);
    if (current.points.size === 2) {
      const [first, second] = [...current.points.values()];
      current.distance = Math.hypot(second.x - first.x, second.y - first.y);
      current.start = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
      current.bounds = bounds;
      current.placement = placement;
    }
  }
  function move(event: PointerEvent<SVGElement>) {
    const current = gesture.current;
    const position = point(event);
    if (!current || !position || editor.disabled || !current.points.has(event.pointerId)) return;
    event.preventDefault();
    current.points.set(event.pointerId, position);
    let scale = current.placement.scale;
    let next = { ...current.bounds };
    if (current.points.size === 2 && current.distance) {
      const [first, second] = [...current.points.values()];
      scale = clampScale(
        (current.placement.scale * Math.hypot(second.x - first.x, second.y - first.y)) /
          current.distance,
      );
      const ratio = scale / current.placement.scale;
      next.width *= ratio;
      next.height *= ratio;
      next.x = (first.x + second.x) / 2 + (current.bounds.x - current.start.x) * ratio;
      next.y = (first.y + second.y) / 2 + (current.bounds.y - current.start.y) * ratio;
    } else if (current.corner) {
      const { x, y } = current.corner;
      const dx = (position.x - current.start.x) * x;
      const dy = (position.y - current.start.y) * y;
      const change = (dx * next.width + dy * next.height) / (next.width ** 2 + next.height ** 2);
      scale = clampScale(current.placement.scale * (1 + change));
      const ratio = scale / current.placement.scale;
      next.width *= ratio;
      next.height *= ratio;
      if (x < 0) next.x += current.bounds.width - next.width;
      if (y < 0) next.y += current.bounds.height - next.height;
    } else {
      next.x += position.x - current.start.x;
      next.y += position.y - current.start.y;
    }
    editor.onChange(placementAt({ bounds: next, region, scale, fallback: current.placement }));
  }
  function end(event: PointerEvent<SVGElement>) {
    const current = gesture.current;
    if (!current || !current.points.delete(event.pointerId)) return;
    if (!current.points.size) gesture.current = null;
    else {
      current.start = [...current.points.values()][0];
      current.bounds = bounds;
      current.placement = placement;
      current.distance = undefined;
      current.corner = undefined;
    }
  }
  const events = {
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  };
  const handleSize = region.width * 0.045;
  if (editor.disabled) return null;
  return (
    <g ref={group} className="placement-interactive">
      {editor.selected ? (
        <g className="placement-guides" pointerEvents="none" aria-hidden="true">
          <rect {...region} className="placement-boundary" />
          {placement.x === 0.5 ? (
            <path d={`M${region.x + region.width / 2} ${region.y}v${region.height}`} />
          ) : null}
          {placement.y === 0.5 ? (
            <path d={`M${region.x} ${region.y + region.height / 2}h${region.width}`} />
          ) : null}
        </g>
      ) : null}
      <rect
        {...bounds}
        className={`placement-hitbox${editor.selected ? ' is-selected' : ''}`}
        fill="transparent"
        role="button"
        tabIndex={0}
        aria-label="Move artwork"
        aria-pressed={editor.selected}
        onFocus={editor.onSelect}
        onPointerDown={(event) => begin(event)}
        {...events}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            editor.onSelect();
            return;
          }
          const direction = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
          }[event.key];
          if (!direction) return;
          event.preventDefault();
          const step = event.shiftKey ? 0.1 : 0.02;
          editor.onChange({
            ...placement,
            x: clampPosition(placement.x + direction[0] * step),
            y: clampPosition(placement.y + direction[1] * step),
          });
        }}
      />
      {editor.selected
        ? [-1, 1].flatMap((x) =>
            [-1, 1].map((y) => (
              <rect
                key={`${x}:${y}`}
                className={`placement-handle ${x === y ? 'diagonal-down' : 'diagonal-up'}`}
                x={bounds.x + (x > 0 ? bounds.width : 0) - handleSize / 2}
                y={bounds.y + (y > 0 ? bounds.height : 0) - handleSize / 2}
                width={handleSize}
                height={handleSize}
                aria-hidden="true"
                onPointerDown={(event) => begin(event, { x, y })}
                {...events}
              />
            )),
          )
        : null}
    </g>
  );
}
