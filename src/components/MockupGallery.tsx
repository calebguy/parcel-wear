import { useState } from 'react';
import type { Mockup } from '../../shared/types';

export function MockupGallery({ images }: { images: Mockup[] }) {
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const image = images[selected] ?? images[0];
  if (!image) return null;
  return (
    <div className="mockup-gallery">
      <div className="mockup-main">
        <img
          src={image.url}
          alt={`Fourthwall mockup ${selected + 1}${image.region ? ` · ${image.region.replaceAll('_', ' ')}` : ''}`}
          onError={() => setFailed(image.url)}
        />
        {failed === image.url ? (
          <p role="status">This image could not load. Choose another view or retry.</p>
        ) : null}
        <a href={image.url} target="_blank" rel="noreferrer" className="mockup-enlarge">
          Open full size ↗
        </a>
      </div>
      <div className="mockup-thumbnails" role="group" aria-label="Mockup views">
        {images.map((item, index) => (
          <button
            type="button"
            key={item.url}
            aria-label={`View mockup ${index + 1}`}
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
          >
            <img src={item.url} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <p className="mockup-caption">
        Fourthwall mockup · {selected + 1} / {images.length}
      </p>
    </div>
  );
}
