import { useEffect, useMemo, useRef, useState } from 'react';
import type { TokenArtwork } from '../../shared/types';
import { nativeArtworkDocument } from '../render/document';

export function NativeArtwork({
  artwork,
  fit = 'width',
  onEscape,
}: {
  artwork: TokenArtwork;
  fit?: 'width' | 'contain';
  onEscape?: () => void;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [channel] = useState(() => crypto.randomUUID());
  const container = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [enabled, setEnabled] = useState(
    () => !matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const source = useMemo(
    () => nativeArtworkDocument(artwork.html, channel),
    [artwork.html, channel],
  );
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.source === iframe.current?.contentWindow &&
        event.data?.channel === channel &&
        event.data?.type === 'escape'
      )
        onEscape?.();
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [channel, onEscape]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setScale(fit === 'contain' ? Math.min(width / 388, height / 560) : width / 388);
    });
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, [fit]);
  return (
    <div ref={container} className="artwork-container">
      <div className="artwork-mount" style={{ width: 388 * scale, height: 560 * scale }}>
        {enabled ? (
          <iframe
            ref={iframe}
            title={`Native artwork for Terraform ${artwork.id}`}
            sandbox="allow-scripts"
            srcDoc={source}
            width="388"
            height="560"
            style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
          />
        ) : (
          <button onClick={() => setEnabled(true)}>view live artwork</button>
        )}
      </div>
    </div>
  );
}
