import { useState } from 'react';
import { Modal } from './Modal';
import type { Mockup } from '../../shared/types';

export function MockupGallery({
  images,
  title = 'Shirt preview',
  printedSide,
}: {
  images: Mockup[];
  title?: string;
  printedSide?: 'front' | 'back';
}) {
  const [enlarged, setEnlarged] = useState(false);
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const image = images[selected] ?? images[0];
  if (!image) return null;
  function viewLabel(mockup: Mockup) {
    if (!printedSide) return '';
    if (!mockup.viewSide) return `shirt detail · ${printedSide} print only`;
    return `${mockup.viewSide} · ${mockup.viewSide === printedSide ? 'printed' : 'blank'}`;
  }
  const label = viewLabel(image);
  return (
    <div className="mockup-gallery">
      <div className="mockup-main">
        <button
          className="mockup-zoom"
          aria-label="Enlarge mockup"
          onClick={() => setEnlarged(true)}
        >
          <img
            src={image.url}
            alt={`Fourthwall mockup ${selected + 1}${label ? ` · ${label}` : ''}`}
            onError={() => setFailed(image.url)}
          />
        </button>
        {failed === image.url ? (
          <p role="status">This image could not load. Choose another view.</p>
        ) : null}
      </div>
      <div className="mockup-thumbnails" role="group" aria-label="Mockup views">
        {images.map((item, index) => (
          <button
            type="button"
            key={item.url}
            aria-label={`View mockup ${index + 1}`}
            aria-description={viewLabel(item) || undefined}
            title={viewLabel(item) || undefined}
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
          >
            <img src={item.url} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <p className="mockup-caption">
        {label ? <span className="mockup-view-label">{label}</span> : null}
        <span>
          {selected + 1} / {images.length}
        </span>
      </p>
      {enlarged ? (
        <Modal title={title} onClose={() => setEnlarged(false)}>
          <img
            className="enlarged-mockup"
            src={image.url}
            alt={`Enlarged product mockup${label ? ` · ${label}` : ''}`}
          />
          {label ? <p className="enlarged-mockup-label">{label}</p> : null}
        </Modal>
      ) : null}
    </div>
  );
}
