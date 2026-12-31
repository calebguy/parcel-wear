import { useState } from 'react';
import type { PrintedItem } from '../../shared/printed';
import { ParcelExplorer } from './ParcelExplorer';
import { GalleryViewer } from './GalleryViewer';
import { ParcelDetails } from './ParcelDetails';
import { ParcelImage } from './ParcelImage';

function printedLocation(item: PrintedItem) {
  return [item.kind, item.level == null ? '' : `lvl ${item.level}`, item.zone ?? '']
    .filter(Boolean)
    .join(' · ');
}

function PrintedViewer({
  item,
  onClose,
  onSelect,
}: {
  item: PrintedItem;
  onClose: () => void;
  onSelect: (id: number) => void;
}) {
  const [view, setView] = useState(0);
  const image = item.images[view];
  return (
    <GalleryViewer
      label={`Viewing printed parcel ${item.parcelId}`}
      closeLabel="Close printed viewer"
      onClose={onClose}
      className="printed-viewer"
    >
      <div className="capture-player">
        <div className="player">
          <div className="printed-photo">
            <ParcelImage
              key={image.url}
              src={image.url}
              sizes="(max-width: 700px) 100vw, 50vw"
              alt={`${item.color} ${item.kind}${image.viewSide ? ` · ${image.viewSide}` : ''}`}
            />
          </div>
          <div className="player-toolbar">
            <ParcelDetails tokenId={item.parcelId} location={printedLocation(item)} />
            <div className="transport">
              {item.images.length > 1 ? (
                <div className="printed-views" role="group" aria-label="Product views">
                  {item.images.map((image, index) => (
                    <button
                      key={image.url}
                      aria-label={item.kind === 'poster' ? `View ${index + 1}` : undefined}
                      aria-pressed={view === index}
                      onClick={() => setView(index)}
                    >
                      {item.kind === 'poster' ? index + 1 : (image.viewSide ?? index + 1)}
                    </button>
                  ))}
                </div>
              ) : null}
              <button className="capture" onClick={() => onSelect(item.parcelId)}>
                make
              </button>
            </div>
          </div>
        </div>
      </div>
    </GalleryViewer>
  );
}

export function PrintedGallery({
  onSelect,
  searchTarget,
  controlsTarget,
  selected,
  onSelectPrinted,
  onClose,
}: {
  onSelect: (id: number) => void;
  searchTarget?: HTMLElement | null;
  controlsTarget?: HTMLElement | null;
  selected: PrintedItem | null;
  onSelectPrinted: (item: PrintedItem) => void;
  onClose: () => void;
}) {
  return (
    <ParcelExplorer
      collection="printed"
      onSelect={onSelect}
      searchTarget={searchTarget}
      controlsTarget={controlsTarget}
      selectedItemId={selected?.id}
      onSelectPrinted={onSelectPrinted}
      viewer={
        selected ? (
          <PrintedViewer key={selected.id} item={selected} onClose={onClose} onSelect={onSelect} />
        ) : null
      }
      viewerDetails={
        selected ? (
          <ParcelDetails tokenId={selected.parcelId} location={printedLocation(selected)} />
        ) : null
      }
    />
  );
}
