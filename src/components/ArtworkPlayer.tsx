import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { artworkDocument } from '../render/document';
import type { TokenArtwork } from '../../shared/types';
import type { CapturedFrame } from '../lib/print';

const RENDER_TIMEOUT_MS = 20_000;
type RenderDocument = { channel: string; source: string };

export function ArtworkPlayer({
  artwork,
  onCapture,
  onDownload,
  disabled = false,
  preparingCapture = false,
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
  preparingCapture?: boolean;
  onCapture: (frame: CapturedFrame) => void;
  onDownload?: () => void;
}) {
  const iframes = useRef(new Map<string, HTMLIFrameElement>());
  const container = useRef<HTMLDivElement>(null);
  const captureHandler = useRef(onCapture);
  const escapeHandler = useRef(onEscape);
  useEffect(() => {
    escapeHandler.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    captureHandler.current = onCapture;
  }, [onCapture]);
  const [visibleChannel, setVisibleChannel] = useState<string>(() => crypto.randomUUID());
  const [documents, setDocuments] = useState<RenderDocument[]>(() => [
    { channel: visibleChannel, source: artworkDocument(artwork.html, visibleChannel) },
  ]);
  const restoring = documents.length > 1;
  const [scale, setScale] = useState(1);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const capturePending = capturing || preparingCapture;
  const captureDisabled = !ready || capturePending || disabled;
  const [captureHintDismissed, setCaptureHintDismissed] = useState(false);
  const dismissCaptureHint = () => setCaptureHintDismissed(true);
  const [error, setError] = useState('');
  const send = useCallback(
    (type: string) => {
      iframes.current
        .get(visibleChannel)
        ?.contentWindow?.postMessage({ channel: visibleChannel, type }, '*');
    },
    [visibleChannel],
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
      const renderer = documents.find(
        (item) =>
          item.channel === event.data?.channel &&
          iframes.current.get(item.channel)?.contentWindow === event.source,
      );
      if (!renderer) return;
      const data = event.data;
      const isVisible = renderer.channel === visibleChannel;
      if (restoring && isVisible) return;
      if (data.type === 'ready') {
        setReady(true);
        setError('');
        if (!isVisible) {
          setVisibleChannel(renderer.channel);
          setDocuments([renderer]);
          setElapsed(Number(data.elapsed) || 0);
        }
        if (
          active &&
          !disabled &&
          (data.resume === 'play' ||
            (!data.restored && !window.matchMedia('(prefers-reduced-motion: reduce)').matches))
        )
          iframes.current
            .get(renderer.channel)
            ?.contentWindow?.postMessage({ channel: renderer.channel, type: 'play' }, '*');
      }
      if (data.type === 'escape') escapeHandler.current?.();
      if (data.type === 'rewind') {
        setReady(false);
        setPaused(true);
        setError('');
        const channel = crypto.randomUUID();
        setDocuments([
          renderer,
          { channel, source: artworkDocument(artwork.html, channel, data.playback) },
        ]);
      }
      if (data.type === 'load-error') {
        setError(
          isVisible
            ? 'The artwork could not load. Close this parcel and reopen it.'
            : 'Could not rewind. Your current frame is still available; try stepping back again.',
        );
        if (!isVisible) {
          setDocuments((current) => current.filter((item) => item.channel === visibleChannel));
          setReady(true);
        }
      }
      if (data.type === 'state' && isVisible) {
        if (!restoring && !data.seeking) setReady(true);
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
    return () => window.removeEventListener('message', receive);
  }, [active, disabled, artwork.html, documents, restoring, visibleChannel]);
  useEffect(() => {
    if (ready || error) return;
    const timeout = window.setTimeout(() => {
      if (restoring) {
        setDocuments((current) => current.filter((item) => item.channel === visibleChannel));
        setReady(true);
        setError('Rewinding took too long. Your current frame is still available; try again.');
      } else {
        setError('The artwork could not load. Close this parcel and reopen it.');
      }
    }, RENDER_TIMEOUT_MS);
    return () => window.clearTimeout(timeout);
  }, [ready, restoring, visibleChannel, error]);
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
          {documents.map((renderer) => (
            <iframe
              key={renderer.channel}
              ref={(element) => {
                if (element) iframes.current.set(renderer.channel, element);
                else iframes.current.delete(renderer.channel);
              }}
              title={`Live artwork for Terraform ${artwork.id}`}
              sandbox="allow-scripts"
              srcDoc={renderer.source}
              width="388"
              height="560"
              aria-hidden={renderer.channel !== visibleChannel}
              inert={!ready || renderer.channel !== visibleChannel}
              style={{
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
                visibility: renderer.channel === visibleChannel ? 'visible' : 'hidden',
              }}
            />
          ))}
        </div>
      </div>
      <div className="player-toolbar">
        {active ? details : null}
        <div
          className="transport"
          onPointerDownCapture={dismissCaptureHint}
          onFocusCapture={dismissCaptureHint}
        >
          <button
            disabled={captureDisabled}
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
          {[
            {
              command: 'back',
              label: 'Back 0.1 seconds',
              backwards: true,
              path: 'm9 4-5 5 5 5m6-10-5 5 5 5',
            },
            {
              command: 'back-fine',
              label: 'Back 0.05 seconds',
              backwards: true,
              path: 'm11 4-5 5 5 5',
            },
            {
              command: 'step-fine',
              label: 'Forward 0.05 seconds',
              backwards: false,
              path: 'm7 4 5 5-5 5',
            },
            {
              command: 'step',
              label: 'Forward 0.1 seconds',
              backwards: false,
              path: 'm3 4 5 5-5 5m6-10 5 5-5 5',
            },
          ].map((control) => (
            <button
              key={control.command}
              disabled={captureDisabled || (control.backwards && elapsed <= 0)}
              aria-label={control.label}
              title={control.label}
              onClick={() => {
                setError('');
                if (control.backwards) setReady(false);
                send(control.command);
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
                focusable="false"
              >
                <path d={control.path} stroke="currentColor" strokeWidth="1.25" />
              </svg>
            </button>
          ))}
          <button
            className="capture"
            data-hint={active && !captureDisabled && !captureHintDismissed ? 'pulse' : undefined}
            onPointerEnter={dismissCaptureHint}
            onAnimationEnd={dismissCaptureHint}
            title="Capture this frame for a shirt or poster"
            aria-busy={capturePending}
            disabled={captureDisabled}
            onClick={() => {
              dismissCaptureHint();
              setCapturing(true);
              setError('');
              send('capture');
            }}
          >
            <span className="capture-symbol" aria-hidden="true">
              {capturePending ? (
                <span className="checkout-spinner" />
              ) : (
                <svg width="28" height="28" viewBox="0 0 28 28" focusable="false">
                  <circle
                    className="capture-ring"
                    cx="14"
                    cy="14"
                    r="11"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                  />
                  <circle cx="14" cy="14" r="8" fill="currentColor" />
                </svg>
              )}
            </span>
            <span>print</span>
          </button>
          {onDownload ? (
            <button
              aria-label="Download artwork"
              title="Download captured frame"
              disabled={capturePending}
              onClick={onDownload}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M10 2v16m-6-6 6 6 6-6" stroke="currentColor" strokeWidth="1.25" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>
      {restoring ? (
        <span className="sr-only" role="status">
          Rewinding artwork
        </span>
      ) : null}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
