import { useState } from 'react';
import { Modal } from './Modal';
import type { Mockup } from '../../shared/types';

export function MockupGallery({
  images,
  title = 'Shirt preview',
}: {
  images: Mockup[];
  title?: string;
}) {
  const [enlarged, setEnlarged] = useState(false);
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const image = images[selected] ?? images[0];
  if (!image) return null;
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
            alt={`Fourthwall mockup ${selected + 1}${image.region ? ` · ${image.region.replaceAll('_', ' ')}` : ''}`}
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
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
          >
            <img src={item.url} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <p className="mockup-caption">
        {selected + 1} / {images.length}
      </p>
      {enlarged ? (
        <Modal title={title} onClose={() => setEnlarged(false)}>
          <img className="enlarged-mockup" src={image.url} alt="Enlarged product mockup" />
        </Modal>
      ) : null}
    </div>
  );
}
