import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { PrintProduct } from '../../shared/types';

type ShirtColor = PrintProduct['colors'][number];
const MENU_GAP = 8;
const VIEWPORT_INSET = 12;

export function ColorPicker({
  colors,
  selected,
  disabled,
  onSelect,
}: {
  colors: ShirtColor[];
  selected: ShirtColor | undefined;
  disabled: boolean;
  onSelect: (color: ShirtColor) => void;
}) {
  const picker = useRef<HTMLDetailsElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    if (!open || !picker.current || !menu.current) return;
    const element = picker.current;
    const dropdown = menu.current;
    const container = element.closest('.print-panel-content');
    const options = element.parentElement!;
    const updatePosition = () => {
      const trigger = element.querySelector('summary')!.getBoundingClientRect();
      const bounds = container?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const top = Math.max(bounds?.top ?? 0, viewportTop) + VIEWPORT_INSET;
      const bottom =
        Math.min(bounds?.bottom ?? window.innerHeight, viewportBottom) - VIEWPORT_INSET;
      const above = Math.max(0, trigger.top - top - MENU_GAP);
      const below = Math.max(0, bottom - trigger.bottom - MENU_GAP);
      const menuHeight = dropdown.scrollHeight + 2;
      const preferAbove = window.matchMedia('(max-width: 700px)').matches;
      const opensAbove =
        (preferAbove && above >= menuHeight) || (below < menuHeight && above > below);
      const parent = options.getBoundingClientRect();
      setPosition({
        top: opensAbove ? 'auto' : trigger.bottom - parent.top + MENU_GAP,
        bottom: opensAbove ? parent.bottom - trigger.top + MENU_GAP : 'auto',
        maxHeight: opensAbove ? above : below,
      });
    };
    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(options);
    if (container) observer.observe(container);
    container?.addEventListener('scroll', updatePosition);
    window.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('resize', updatePosition);
    return () => {
      observer.disconnect();
      container?.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('resize', updatePosition);
    };
  }, [open, colors]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [open]);

  return (
    <details
      ref={picker}
      className="color-picker"
      open={open}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          picker.current?.querySelector('summary')?.focus({ preventScroll: true });
        }
      }}
    >
      <summary
        aria-label={`Shirt color: ${selected?.name ?? 'choose color'}`}
        title={selected?.name}
        aria-disabled={disabled}
        onClick={(event) => {
          event.preventDefault();
          if (!disabled) setOpen(!open);
        }}
      >
        <i style={{ background: selected?.hex }} />
        <svg
          className="color-chevron"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </summary>
      <div ref={menu} className="color-row" style={position}>
        <div className="swatches" role="group" aria-label="Shirt color">
          {colors.map((color) => (
            <button
              key={color.name}
              className={selected?.name === color.name ? 'selected' : ''}
              disabled={disabled}
              aria-label={color.name}
              aria-pressed={selected?.name === color.name}
              onClick={() => {
                setOpen(false);
                picker.current?.querySelector('summary')?.focus({ preventScroll: true });
                onSelect(color);
              }}
            >
              <i style={{ background: color.hex }} />
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
