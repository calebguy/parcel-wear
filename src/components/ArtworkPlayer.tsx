import { useEffect, useMemo, useRef, useState } from 'react';
import { artworkDocument } from '../render/document';
import type { PlaybackSnapshot } from '../render/document';
import type { TokenArtwork } from '../../shared/types';
import type { CapturedFrame } from '../lib/print';

export function ArtworkPlayer({
  artwork,
  onCapture,
  disabled = false,
}: {
  artwork: TokenArtwork;
  disabled?: boolean;
  onCapture: (frame: CapturedFrame) => void;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const captureHandler = useRef(onCapture);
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
  function send(type: string) {
    iframe.current?.contentWindow?.postMessage({ channel, type }, '*');
  }
  useEffect(() => {
    const observer = new ResizeObserver((entries) =>
      setScale(Math.min(entries[0].contentRect.width / 388, 1)),
    );
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.data?.channel !== channel) return;
      const data = event.data;
      if (data.type === 'ready') {
        setReady(true);
        if (!data.restored && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
          iframe.current?.contentWindow?.postMessage({ channel, type: 'play' }, '*');
      }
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
  }, [channel]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) send('pause');
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  });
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
      <div className="transport">
        <button
          disabled={!ready || capturing}
          onClick={() => send(paused ? 'play' : 'pause')}
          aria-label={paused ? 'Play animation' : 'Pause animation'}
        >
          {paused ? '▶ Play' : 'Ⅱ Pause'}
        </button>
        <button
          disabled={!ready || capturing || elapsed <= 0}
          onClick={() => send('back')}
          aria-label="Back 0.1 seconds"
        >
          − 0.1 s
        </button>
        <button disabled={!ready || capturing} onClick={() => send('step')}>
          + 0.1 s
        </button>
        <output>{(elapsed / 1000).toFixed(1)} s</output>
        <span className={`status-dot ${paused ? '' : 'live'}`} />
      </div>
      <button
        className="primary capture"
        disabled={!ready || capturing || disabled}
        onClick={() => {
          setCapturing(true);
          setError('');
          send('capture');
        }}
      >
        {capturing ? 'Capturing…' : 'capture'} <span aria-hidden="true">↗</span>
      </button>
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
