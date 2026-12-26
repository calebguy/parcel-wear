import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { artworkDocument } from '../render/document';
import type { PlaybackSnapshot } from '../render/document';
import type { TokenArtwork } from '../../shared/types';
import type { CapturedFrame } from '../lib/print';

export function ArtworkPlayer({
  artwork,
  onCapture,
  disabled = false,
  fit = 'width',
  active = true,
  onEscape,
  details,
}: {
  artwork: TokenArtwork;
  fit?: 'width' | 'contain';
  active?: boolean;
  onEscape?: () => void;
  details?: ReactNode;
  disabled?: boolean;
  onCapture: (frame: CapturedFrame) => void;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const captureHandler = useRef(onCapture);
  const escapeHandler = useRef(onEscape);
  useEffect(() => {
    escapeHandler.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    captureHandler.current = onCapture;
  }, [onCapture]);
  const [channel] = useState(() => crypto.randomUUID());
  const [scale, setScale] = useState(1);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState('');
  const [playback, setPlayback] = useState<PlaybackSnapshot | null>(null);
  const source = useMemo(
    () => artworkDocument(artwork.html, channel, playback),
    [artwork.html, channel, playback],
  );
  const send = useCallback(
    (type: string) => {
      iframe.current?.contentWindow?.postMessage({ channel, type }, '*');
    },
    [channel],
  );
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0)
        setScale(fit === 'contain' ? Math.min(width / 388, height / 560) : width / 388);
    });
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, [fit]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.data?.channel !== channel) return;
      const data = event.data;
      if (data.type === 'ready') {
        setReady(true);
        if (
          active &&
          !data.restored &&
          !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        )
          iframe.current?.contentWindow?.postMessage({ channel, type: 'play' }, '*');
      }
      if (data.type === 'escape') escapeHandler.current?.();
      if (data.type === 'rewind') {
        setReady(false);
        setPaused(true);
        setPlayback(data.playback);
      }
      if (data.type === 'state') {
        setPaused(Boolean(data.paused));
        setElapsed(Number(data.elapsed) || 0);
      }
      if (data.type === 'error') {
        setError(String(data.message));
        setCapturing(false);
      }
      if (data.type === 'capture' && data.bytes instanceof ArrayBuffer) {
        if (data.bytes.byteLength > 16 * 1024 * 1024) {
          setError('This frame is too large to export. Please try another frame.');
          setCapturing(false);
          return;
        }
        const blob = new Blob([data.bytes], { type: 'image/png' });
        captureHandler.current({
          id: crypto.randomUUID(),
          blob,
          url: URL.createObjectURL(blob),
          width: data.width,
          height: data.height,
          capturedAt: data.capturedAt,
          elapsed: data.elapsed,
          recipe: data.recipe,
        });
        setCapturing(false);
      }
    };
    window.addEventListener('message', receive);
    const timeout = window.setTimeout(
      () => setError('If the artwork stays blank, reload it or try another browser.'),
      20_000,
    );
    return () => {
      window.removeEventListener('message', receive);
      window.clearTimeout(timeout);
    };
  }, [channel, active]);
  useEffect(() => {
    if (!active || disabled) send('pause');
  }, [active, disabled, send]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) send('pause');
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [send]);
  return (
    <div className="player">
      <div ref={container} className="artwork-container">
        <div className="artwork-mount" style={{ width: 388 * scale, height: 560 * scale }}>
          <iframe
            ref={iframe}
            title={`Live artwork for Terraform ${artwork.id}`}
            sandbox="allow-scripts"
            srcDoc={source}
            width="388"
            height="560"
            style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
          />
        </div>
      </div>
      <div className="player-toolbar">
        {active ? details : null}
        <div className="transport">
          <button
            disabled={!ready || capturing || disabled}
            onClick={() => send(paused ? 'play' : 'pause')}
            aria-label={paused ? 'Play animation' : 'Pause animation'}
            title={paused ? 'Play' : 'Pause'}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              {paused ? (
                <path d="M4 2.5 13 8 4 13.5Z" fill="currentColor" />
              ) : (
                <path d="M5 3v10M11 3v10" stroke="currentColor" strokeWidth="2" />
              )}
            </svg>
          </button>
          <button
            disabled={!ready || capturing || disabled || elapsed <= 0}
            onClick={() => send('back')}
            aria-label="Back 0.1 seconds"
            title="Step back 0.1 seconds"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              aria-hidden="true"
              focusable="false"
            >
              <path d="m9 4-5 5 5 5m6-10-5 5 5 5" stroke="currentColor" strokeWidth="1.25" />
            </svg>
          </button>
          <button
            disabled={!ready || capturing || disabled}
            onClick={() => send('step')}
            aria-label="Forward 0.1 seconds"
            title="Step forward 0.1 seconds"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              aria-hidden="true"
              focusable="false"
            >
              <path d="m3 4 5 5-5 5m6-10 5 5-5 5" stroke="currentColor" strokeWidth="1.25" />
            </svg>
          </button>
          <output>{(elapsed / 1000).toFixed(1)} s</output>
          <button
            className="capture"
            aria-label="capture"
            title="Capture frame"
            aria-busy={capturing}
            disabled={!ready || capturing || disabled}
            onClick={() => {
              setCapturing(true);
              setError('');
              send('capture');
            }}
          >
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
              <circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" strokeWidth="1" />
              <circle cx="14" cy="14" r="8" fill="currentColor" />
            </svg>
          </button>
        </div>
      </div>
      {error && !ready ? (
        <p role="status" className="error">
          {error}
        </p>
      ) : null}
      {error && ready && !error.startsWith('If the artwork') ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
