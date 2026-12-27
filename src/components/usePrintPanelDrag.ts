import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

const MIN_PANEL_HEIGHT = 30;
const MAX_PANEL_HEIGHT = 95;
const DEFAULT_PANEL_HEIGHT = MAX_PANEL_HEIGHT;
const KEYBOARD_STEP = 5;

function clampHeight(height: number) {
  return Math.max(MIN_PANEL_HEIGHT, Math.min(MAX_PANEL_HEIGHT, height));
}

export function usePrintPanelDrag() {
  const [height, setHeight] = useState(DEFAULT_PANEL_HEIGHT);
  const drag = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    viewportHeight: number;
  } | null>(null);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: height,
      viewportHeight: window.innerHeight,
    };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const distance = ((active.startY - event.clientY) / active.viewportHeight) * 100;
    setHeight(clampHeight(active.startHeight + distance));
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const nextHeight = {
      ArrowUp: height + KEYBOARD_STEP,
      ArrowDown: height - KEYBOARD_STEP,
      Home: MIN_PANEL_HEIGHT,
      End: MAX_PANEL_HEIGHT,
    }[event.key];
    if (nextHeight === undefined) return;
    event.preventDefault();
    setHeight(clampHeight(nextHeight));
  }

  return {
    height,
    handleProps: {
      role: 'slider',
      tabIndex: 0,
      'aria-label': 'Print panel height',
      'aria-orientation': 'vertical' as const,
      'aria-valuemin': MIN_PANEL_HEIGHT,
      'aria-valuemax': MAX_PANEL_HEIGHT,
      'aria-valuenow': Math.round(height),
      'aria-valuetext': `${Math.round(height)}% of screen height`,
      onPointerDown: startDrag,
      onPointerMove: moveDrag,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onKeyDown: resizeWithKeyboard,
    },
  };
}
