import { useEffect, useRef, useState } from 'react';

export function ParcelImage({
  src,
  srcSet,
  sizes,
  alt,
}: {
  src: string;
  srcSet?: string;
  sizes: string;
  alt: string;
}) {
  const image = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (image.current?.complete) setStatus(image.current.naturalWidth > 0 ? 'ready' : 'error');
  }, [src]);

  return (
    <span className="parcel-image" aria-busy={status === 'loading'}>
      {status === 'loading' ? <span className="parcel-skeleton" aria-hidden="true" /> : null}
      <img
        ref={image}
        src={src}
        srcSet={srcSet}
        sizes={sizes}
        alt={alt}
        loading="lazy"
        className={status === 'ready' ? 'is-ready' : undefined}
        onLoad={() => setStatus('ready')}
        onError={() => setStatus('error')}
      />
      {status === 'error' ? (
        <span className="parcel-image-error" aria-hidden="true">
          preview unavailable
        </span>
      ) : null}
    </span>
  );
}
