import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

type PinchOptions = {
  enabled: boolean;
  columns: number;
  min: number;
  max: number;
  onChange: (columns: number) => void;
};
type Point = { x: number; y: number };
const WHEEL_SENSITIVITY = 0.005;
const WHEEL_GESTURE_GAP_MS = 180;
const TOUCH_CLICK_GUARD_MS = 500;

export function useGalleryPinch(grid: RefObject<HTMLDivElement | null>, options: PinchOptions) {
  const latest = useRef(options);
  const anchor = useRef<{ element: Element; fraction: number; y: number } | null>(null);

  useLayoutEffect(() => {
    latest.current = options;
    const pending = anchor.current;
    anchor.current = null;
    if (pending?.element.isConnected) {
      const rect = pending.element.getBoundingClientRect();
      const scrollPane = grid.current?.closest('.is-viewing .explorer');
      const offset = rect.top + rect.height * pending.fraction - pending.y;
      if (scrollPane) scrollPane.scrollBy(0, offset);
      else window.scrollBy(0, offset);
    }
  });

  useEffect(() => {
    const element = grid.current;
    if (!element || !options.enabled) return;
    let touchPinch: { distance: number; columns: number } | null = null;
    let nativeColumns: number | null = null;
    let wheel: { columns: number; time: number } | null = null;
    let suppressClickUntil = 0;

    function applyColumns(value: number, point: Point) {
      const settings = latest.current;
      const columns = Math.max(settings.min, Math.min(settings.max, Math.round(value)));
      if (columns === settings.columns) return;
      const card = document.elementFromPoint(point.x, point.y)?.closest('.explore-card');
      if (card && element?.contains(card)) {
        const rect = card.getBoundingClientRect();
        anchor.current = {
          element: card,
          fraction: Math.max(0, Math.min(1, (point.y - rect.top) / rect.height)),
          y: point.y,
        };
      }
      latest.current = { ...settings, columns };
      settings.onChange(columns);
    }

    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey || !event.cancelable) return;
      event.preventDefault();
      if (touchPinch || nativeColumns !== null) return;
      const now = performance.now();
      if (!wheel || now - wheel.time > WHEEL_GESTURE_GAP_MS)
        wheel = { columns: latest.current.columns, time: now };
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element!.clientHeight : 1;
      wheel.columns = Math.max(
        latest.current.min,
        Math.min(
          latest.current.max,
          wheel.columns * Math.exp(event.deltaY * unit * WHEEL_SENSITIVITY),
        ),
      );
      wheel.time = now;
      applyColumns(wheel.columns, { x: event.clientX, y: event.clientY });
    }

    function touchGeometry(event: TouchEvent) {
      const touches = Array.from(event.touches).filter(
        (touch) => touch.target instanceof Node && element?.contains(touch.target),
      );
      if (touches.length !== 2) return null;
      const [first, second] = touches;
      return {
        distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
        point: { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 },
      };
    }

    function onTouchStart(event: TouchEvent) {
      const geometry = touchGeometry(event);
      if (!geometry || geometry.distance === 0) return;
      if (event.cancelable) event.preventDefault();
      touchPinch = { distance: geometry.distance, columns: latest.current.columns };
      wheel = null;
      nativeColumns = null;
      suppressClickUntil = performance.now() + TOUCH_CLICK_GUARD_MS;
    }

    function onTouchMove(event: TouchEvent) {
      const geometry = touchGeometry(event);
      if (!touchPinch || !geometry || geometry.distance === 0) return;
      if (event.cancelable) event.preventDefault();
      suppressClickUntil = performance.now() + TOUCH_CLICK_GUARD_MS;
      applyColumns((touchPinch.columns * touchPinch.distance) / geometry.distance, geometry.point);
    }

    function onTouchEnd(event: TouchEvent) {
      if (!touchPinch || touchGeometry(event)) return;
      touchPinch = null;
      suppressClickUntil = performance.now() + TOUCH_CLICK_GUARD_MS;
    }

    function onGestureStart(event: Event) {
      if (event.cancelable) event.preventDefault();
      if (touchPinch) return;
      nativeColumns = latest.current.columns;
      wheel = null;
    }

    function onGestureChange(event: Event) {
      if (event.cancelable) event.preventDefault();
      if (
        nativeColumns === null ||
        !('scale' in event) ||
        typeof event.scale !== 'number' ||
        !Number.isFinite(event.scale) ||
        event.scale <= 0
      )
        return;
      const rect = element!.getBoundingClientRect();
      const point =
        event instanceof MouseEvent
          ? { x: event.clientX, y: event.clientY }
          : {
              x: rect.left + rect.width / 2,
              y: Math.max(0, rect.top) + Math.min(rect.height, innerHeight) / 2,
            };
      applyColumns(nativeColumns / event.scale, point);
    }

    function onGestureEnd(event: Event) {
      if (event.cancelable) event.preventDefault();
      nativeColumns = null;
    }

    function onClick(event: MouseEvent) {
      if (performance.now() >= suppressClickUntil || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    }

    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('touchstart', onTouchStart, { passive: false });
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    element.addEventListener('touchend', onTouchEnd);
    element.addEventListener('touchcancel', onTouchEnd);
    element.addEventListener('gesturestart', onGestureStart, { passive: false });
    element.addEventListener('gesturechange', onGestureChange, { passive: false });
    element.addEventListener('gestureend', onGestureEnd);
    element.addEventListener('click', onClick, true);
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('touchend', onTouchEnd);
      element.removeEventListener('touchcancel', onTouchEnd);
      element.removeEventListener('gesturestart', onGestureStart);
      element.removeEventListener('gesturechange', onGestureChange);
      element.removeEventListener('gestureend', onGestureEnd);
      element.removeEventListener('click', onClick, true);
    };
  }, [grid, options.enabled]);
}
