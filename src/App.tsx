import { ParcelExplorer } from './components/ParcelExplorer';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Design,
  PrintProduct,
  PrintRegion,
  ProductKind,
  Session,
  ShopConfig,
  TokenArtwork,
} from '../shared/types';
import { MAX_TOKEN_ID } from '../shared/types';
import { POSTER_TEMPLATE_ID, posterRegion } from '../shared/posters';
import { Modal } from './components/Modal';
import { DesignHistory } from './components/DesignHistory';
import { ParcelViewer } from './components/ParcelViewer';
import { PrintPanel } from './components/PrintPanel';
import { PosterPreview } from './components/PosterPreview';
import { ShirtPreview } from './components/ShirtPreview';
import { PrintSideControl } from './components/PrintSideControl';
import { PriceOverview } from './components/PriceOverview';
import { MockupGallery } from './components/MockupGallery';
import { api, message, post } from './lib/api';
import { COMFORT_COLORS_TEMPLATE_ID, shirtPreviewMockups } from '../shared/shirt-mockups';
import { capturedBackground, composePrint, DEFAULT_PLACEMENT } from './lib/print';
import type { CapturedFrame } from './lib/print';
import './App.css';

const STUDY_REGIONS: PrintRegion[] = [
  { id: 'front_large', side: 'front', width: 2250, height: 2700 },
  { id: 'back_large', side: 'back', width: 2250, height: 2700 },
];
const POSTER_REGION = posterRegion('5" x 7"')!;
const POSTER_COLORS = [{ name: 'Printed', hex: '#ffffff', sizes: ['5" x 7"'] }];
const STUDY_COLORS = [
  { name: 'Ink', hex: '#222321', sizes: [] },
  { name: 'Natural', hex: '#e5e0d4', sizes: [] },
  { name: 'White', hex: '#faf9f4', sizes: [] },
];
const DESIGN_ACTION_LABELS: Partial<Record<Design['status'], string>> = {
  preview_queued: 'checkout queued…',
  rendering: 'preparing checkout…',
  queued: 'checkout queued…',
  creating: 'preparing checkout…',
  preview_busy: 'retry checkout',
  checkout_busy: 'retry checkout',
  preview_ready: 'Checkout',
  review: 'needs review',
};
function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function parcelFromUrl() {
  const value = new URLSearchParams(window.location.search).get('parcel');
  return value && /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_TOKEN_ID
    ? Number(value)
    : null;
}

export default function App() {
  const header = useRef<HTMLElement>(null);
  const [gallerySearchTarget, setGallerySearchTarget] = useState<HTMLDivElement | null>(null);
  const [galleryControlsTarget, setGalleryControlsTarget] = useState<HTMLDivElement | null>(null);
  const [config, setConfig] = useState<ShopConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [catalogReload, setCatalogReload] = useState(0);
  const [address, setAddress] = useState<string | null>(null);
  const [designsOpen, setDesignsOpen] = useState(false);
  const restoreRequest = useRef<AbortController | null>(null);
  const [checkoutIntent, setCheckoutIntent] = useState<string | null>(null);
  const productRequested = useRef<string | null>(null);
  const checkoutVersion = useRef(0);
  const [tokenId, setTokenId] = useState<number | null>(parcelFromUrl);
  const hasParcel = tokenId !== null;
  const [printMode, setPrintMode] = useState(false);
  const [artwork, setArtwork] = useState<TokenArtwork | null>(null);
  const [artError, setArtError] = useState('');
  const [reload, setReload] = useState(0);
  const [frames, setFrames] = useState<CapturedFrame[]>([]);
  const frameResources = useRef<CapturedFrame[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [productKind, setProductKind] = useState<ProductKind>('shirt');
  const [products, setProducts] = useState<Partial<Record<ProductKind, PrintProduct>>>({});
  const [productErrors, setProductErrors] = useState<Partial<Record<ProductKind, string>>>({});
  const garment = products[productKind] ?? null;
  const isPoster = productKind === 'poster';
  const productReady = config !== null && (!config?.ordering || garment !== null);
  const catalogError = configError || productErrors[productKind];
  const [color, setColor] = useState('Ink');
  const [size, setSize] = useState('');
  const [regionId, setRegionId] = useState('front_large');
  const placement = DEFAULT_PLACEMENT;
  const [design, setDesign] = useState<Design | null>(null);
  const [previewNeedsUpdate, setPreviewNeedsUpdate] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelCheckout = useCallback(() => {
    checkoutVersion.current++;
    productRequested.current = null;
    setCheckoutIntent(null);
    setBusy(false);
  }, []);
  const [orderError, setOrderError] = useState('');
  const submission = useRef<{ key: string; id: string } | null>(null);
  const frame = frames.find((item) => item.id === selected) ?? null;
  const regions = garment?.regions ?? (isPoster ? [POSTER_REGION] : STUDY_REGIONS);
  const colors = garment?.colors ?? (isPoster ? POSTER_COLORS : STUDY_COLORS);
  const chosenColor = colors.find((item) => item.name === color) ?? colors[0];
  const chosenSize = chosenColor?.sizes.includes(size) ? size : (chosenColor?.sizes[0] ?? '');
  const region =
    (isPoster && garment?.sizeRegions?.[chosenSize]) ||
    regions.find((item) => item.id === regionId) ||
    regions[0];
  const designId = design?.id;
  const designStatus = design?.status;
  const pending =
    busy || ['preview_queued', 'rendering', 'queued', 'creating'].includes(design?.status ?? '');
  const savedMockups = design?.mockups?.length
    ? design.mockups
    : design?.mockup_url
      ? [{ url: design.mockup_url }]
      : [];
  const mockups = isPoster
    ? savedMockups
    : shirtPreviewMockups(
        savedMockups,
        design?.template_id ?? garment?.id,
        design?.region?.startsWith('back') ? 'back' : 'front',
      );
  const unavailableMockups =
    (savedMockups.length > 0 || designStatus === 'preview_ready') && mockups.length === 0;
  const actionLabel = pending
    ? designStatus === 'queued' || designStatus === 'preview_queued'
      ? 'checkout queued…'
      : 'preparing checkout…'
    : (designStatus && DESIGN_ACTION_LABELS[designStatus]) || 'Checkout';

  const showProductPanel = printMode && Boolean(frame || design || previewNeedsUpdate);

  const invalidatePreview = useCallback(() => {
    if (design) setPreviewNeedsUpdate(true);
    setDesign(null);
    cancelCheckout();
    setOrderError('');
  }, [design, cancelCheckout]);

  const prepareCheckout = useCallback(async (prepared: Design) => {
    if (productRequested.current === prepared.id) return;
    productRequested.current = prepared.id;
    const version = checkoutVersion.current;
    setBusy(true);
    setOrderError('');
    try {
      const next = await post<Design>(`/api/designs/${prepared.id}/product`, {
        color: prepared.color,
        size: prepared.size,
        region: prepared.region,
      });
      if (version === checkoutVersion.current) setDesign(next);
    } catch (error) {
      if (version === checkoutVersion.current) {
        setCheckoutIntent(null);
        setOrderError(message(error));
      }
    } finally {
      if (version === checkoutVersion.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (
      design?.id === checkoutIntent &&
      design?.status === 'preview_ready' &&
      !busy &&
      mockups.length > 0
    ) {
      // Continue the checkout requested by the buyer when asynchronous rendering finishes.
      // oxlint-disable-next-line react/set-state-in-effect
      void prepareCheckout(design);
    }
  }, [design, checkoutIntent, busy, mockups.length, prepareCheckout]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      document.documentElement.style.setProperty(
        '--masthead-height',
        `${entry.target.getBoundingClientRect().height}px`,
      );
    });
    if (header.current) observer.observe(header.current);
    return () => observer.disconnect();
  }, []);

  const closeViewer = useCallback(() => {
    if (pending) return;
    window.history.pushState({}, '', '/');
    setTokenId(null);
    setPreviewNeedsUpdate(false);
    setPrintMode(false);
    setDesign(null);
    cancelCheckout();
  }, [pending, cancelCheckout]);

  useEffect(() => {
    const back = () => {
      cancelCheckout();
      setTokenId(parcelFromUrl());
      setPreviewNeedsUpdate(false);
      setPrintMode(false);
      setDesign(null);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [cancelCheckout]);
  useEffect(() => () => restoreRequest.current?.abort(), [address]);
  useEffect(() => {
    if (
      design?.status === 'ready' &&
      design.id === checkoutIntent &&
      design.checkout_url &&
      !unavailableMockups
    )
      window.location.assign(design.checkout_url);
  }, [design, checkoutIntent, unavailableMockups]);

  useEffect(() => {
    let active = true;
    void api<ShopConfig>('/api/config')
      .then((configuration) => {
        if (active) setConfig(configuration);
      })
      .catch((error) => {
        if (active) setConfigError(message(error));
      });
    return () => {
      active = false;
    };
  }, [catalogReload]);
  useEffect(() => {
    let active = true;
    void api<Session>('/api/session')
      .then((session) => {
        if (active) setAddress(session.address);
      })
      .catch(() => {
        if (active) setAddress(null);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!config?.ordering || !printMode) return;
    let active = true;
    for (const kind of ['shirt', 'poster'] as const) {
      if (kind === 'poster' && !config?.posters) continue;
      const path = kind === 'shirt' ? '/api/garment' : '/api/garment?product=poster';
      void api<PrintProduct>(path)
        .then((value) => {
          if (active) setProducts((previous) => ({ ...previous, [kind]: value }));
        })
        .catch((error) => {
          if (active) setProductErrors((previous) => ({ ...previous, [kind]: message(error) }));
        });
    }
    return () => {
      active = false;
    };
  }, [config?.ordering, config?.posters, catalogReload, printMode]);
  useEffect(() => {
    const controller = new AbortController();
    // Reset captures when the onchain source changes; old frames belong to a different parcel.
    // oxlint-disable-next-line react/set-state-in-effect
    setArtwork(null);
    setArtError('');
    setFrames([]);
    setSelected(null);
    setOrderError('');
    for (const item of frameResources.current) URL.revokeObjectURL(item.url);
    frameResources.current = [];
    if (tokenId === null) return;
    api<TokenArtwork>(`/api/tokens/${tokenId}`, { signal: controller.signal })
      .then((next) => {
        if (!controller.signal.aborted) setArtwork(next);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setArtError(message(error));
      });
    return () => controller.abort();
  }, [tokenId, reload]);
  useEffect(
    () => () => {
      for (const item of frameResources.current) URL.revokeObjectURL(item.url);
    },
    [],
  );
  useEffect(() => {
    if (
      !designId ||
      !designStatus ||
      !['preview_queued', 'rendering', 'queued', 'creating'].includes(designStatus)
    )
      return;
    let active = true;
    let timer: number;
    const poll = async () => {
      try {
        const next = await api<Design>(`/api/designs/${designId}`);
        if (active) {
          setDesign(next);
          setOrderError('');
        }
      } catch (error) {
        if (active) setOrderError(message(error));
      }
      if (active) timer = window.setTimeout(() => void poll(), 3000);
    };
    timer = window.setTimeout(() => void poll(), 1500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [designId, designStatus]);

  const capture = useCallback(
    (next: CapturedFrame) => {
      if (frameResources.current.length === 0) setPrintMode(true);
      const updated = [...frameResources.current, next].slice(-5);
      for (const removed of frameResources.current.filter((item) => !updated.includes(item)))
        URL.revokeObjectURL(removed.url);
      frameResources.current = updated;
      setFrames(updated);
      setSelected(next.id);
      invalidatePreview();
    },
    [invalidatePreview],
  );
  async function disconnect() {
    try {
      await post('/api/auth/logout', {});
      setAddress(null);
      cancelCheckout();
      setDesign(null);
      setDesignsOpen(false);
    } catch (error) {
      setOrderError(message(error));
    }
  }
  async function startCheckout() {
    if (!frame || !garment || !chosenColor || !chosenSize || !artwork) return;
    const version = checkoutVersion.current;
    setBusy(true);
    setOrderError('');
    try {
      const key = JSON.stringify([
        frame.id,
        garment.id,
        chosenColor.name,
        chosenSize,
        region.id,
        placement,
        isPoster ? capturedBackground(frame) : null,
      ]);
      if (submission.current?.key !== key) submission.current = { key, id: crypto.randomUUID() };
      const id = submission.current.id;
      productRequested.current = null;
      setCheckoutIntent(id);
      const print = await composePrint(
        frame,
        { ...region, background: isPoster ? capturedBackground(frame) : undefined },
        placement,
      );
      if (version !== checkoutVersion.current) return;
      await post('/api/preview-session', {});
      await api<Design>('/api/designs', {
        method: 'POST',
        body: print,
        headers: {
          'content-type': 'image/png',
          'x-token-id': String(tokenId),
          'x-design-id': id,
          'x-captured-at': frame.capturedAt,
          'x-template-id': garment.id,
          'x-region-id': region.id,
          'x-print-size': chosenSize,
          'x-placement': JSON.stringify(placement),
        },
      });
      if (version !== checkoutVersion.current) return;
      const next = await post<Design>(`/api/designs/${id}/preview`, {
        color: chosenColor.name,
        size: chosenSize,
      });
      if (version !== checkoutVersion.current) return;
      setDesign(next);
      setPreviewNeedsUpdate(false);
    } catch (error) {
      if (version === checkoutVersion.current) {
        setCheckoutIntent(null);
        setOrderError(message(error));
      }
    } finally {
      if (version === checkoutVersion.current) setBusy(false);
    }
  }
  async function retryPreview() {
    if (!design || design.status !== 'preview_busy') return;
    const version = checkoutVersion.current;
    productRequested.current = null;
    setCheckoutIntent(design.id);
    setBusy(true);
    setOrderError('');
    try {
      const next = await post<Design>(`/api/designs/${design.id}/preview`, {
        color: design.color,
        size: design.size,
      });
      if (version === checkoutVersion.current) setDesign(next);
    } catch (error) {
      if (version === checkoutVersion.current) {
        setCheckoutIntent(null);
        setOrderError(message(error));
      }
    } finally {
      if (version === checkoutVersion.current) setBusy(false);
    }
  }
  function checkout() {
    if (pending) return;
    if (design?.status === 'preview_busy') return void retryPreview();
    if (design && ['preview_ready', 'checkout_busy'].includes(design.status)) {
      productRequested.current = null;
      setCheckoutIntent(design.id);
      return void prepareCheckout(design);
    }
    void startCheckout();
  }
  function changeProduct(kind: ProductKind) {
    if (kind === productKind) return;
    setProductKind(kind);
    invalidatePreview();
    submission.current = null;
    setColor('');
    setSize('');
    setRegionId(kind === 'poster' ? 'default' : 'front_large');
  }
  async function restoreDesign(id: string) {
    if (!address) return;
    restoreRequest.current?.abort();
    cancelCheckout();
    const controller = new AbortController();
    restoreRequest.current = controller;
    setBusy(true);
    setOrderError('');
    try {
      const restored = await api<Design>(`/api/designs/${id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setDesignsOpen(false);
      setTokenId(restored.token_id);
      window.history.pushState({}, '', `/?parcel=${restored.token_id}`);
      setPrintMode(true);
      setProductKind(restored.product_kind ?? 'shirt');
      setCheckoutIntent(null);
      setDesign(restored);
      setPreviewNeedsUpdate(false);
      if (restored.color) setColor(restored.color);
      if (restored.size) setSize(restored.size);
      if (restored.region) setRegionId(restored.region);
      setOrderError('');
    } catch (error) {
      if (controller.signal.aborted) return;
      setOrderError(message(error));
    } finally {
      setBusy(false);
    }
  }
  function selectParcel(id: number) {
    if (pending) return;
    if (id !== tokenId) window.history.pushState({}, '', `/?parcel=${id}`);
    setPrintMode(false);
    if (id === tokenId) return;
    setTokenId(id);
    setDesign(null);
    setPreviewNeedsUpdate(false);
    cancelCheckout();
    setOrderError('');
  }
  const productSelector = (
    <div className="product-selector" role="group" aria-label="Product">
      {(['shirt', 'poster'] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          aria-pressed={productKind === kind}
          disabled={pending || (kind === 'poster' && !config?.posters)}
          onClick={() => changeProduct(kind)}
        >
          {kind === 'shirt' ? 'Shirt' : 'Poster'}
        </button>
      ))}
    </div>
  );
  const productPanel = (
    <section className="garment" aria-label={`Preview your ${productKind}`}>
      {mockups.length ? (
        <MockupGallery
          key={`${design?.id}:${design?.status}`}
          images={mockups}
          title={isPoster ? 'Poster preview' : 'Shirt preview'}
          printedSide={isPoster ? undefined : design?.region?.startsWith('back') ? 'back' : 'front'}
        />
      ) : unavailableMockups ? (
        <div className="shirt-stage">
          <p className="small-note" role="status">
            Product-only previews are unavailable for this design.
          </p>
        </div>
      ) : (
        <div className="shirt-stage">
          {isPoster ? (
            <PosterPreview frame={frame} region={region} placement={placement} />
          ) : (
            <ShirtPreview
              frame={frame}
              color={chosenColor?.hex ?? '#222321'}
              photoColor={
                garment?.id === COMFORT_COLORS_TEMPLATE_ID ? chosenColor?.name : undefined
              }
              ratio={region.width / region.height}
              placement={placement}
              side={region.side === 'back' ? 'back' : 'front'}
            />
          )}
        </div>
      )}
      <div className="shirt-controls">
        {productReady ? (
          <>
            {garment?.id === COMFORT_COLORS_TEMPLATE_ID ? (
              <p className="product-materials">
                100% ring-spun cotton · 6.1 oz heavyweight fabric. Garment-dyed for a soft feel,
                with a relaxed fit.
              </p>
            ) : null}
            {garment?.id === POSTER_TEMPLATE_ID ? (
              <p className="product-materials">
                189 g/m² matte paper · 0.26 mm thick. Printed with water-based inks.
              </p>
            ) : null}
            <div className="product-options">
              {!isPoster && (
                <details className="color-picker">
                  <summary
                    aria-label={`Shirt color: ${chosenColor?.name ?? 'choose color'}`}
                    title={chosenColor?.name}
                  >
                    <i style={{ background: chosenColor?.hex }} />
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
                  <div className="color-row">
                    <div className="swatches" role="group" aria-label="Shirt color">
                      {colors.map((item) => (
                        <button
                          key={item.name}
                          className={chosenColor?.name === item.name ? 'selected' : ''}
                          disabled={pending}
                          onClick={(event) => {
                            event.currentTarget.closest('details')?.removeAttribute('open');
                            if (chosenColor?.name === item.name) return;
                            setColor(item.name);
                            setSize(item.sizes.includes(size) ? size : (item.sizes[0] ?? ''));
                            invalidatePreview();
                          }}
                          aria-label={item.name}
                          aria-pressed={chosenColor?.name === item.name}
                        >
                          <i style={{ background: item.hex }} />
                        </button>
                      ))}
                    </div>
                  </div>
                </details>
              )}
              {garment ? (
                <div
                  className="sizes"
                  role="group"
                  aria-label={isPoster ? 'Poster size' : 'Shirt size'}
                >
                  {chosenColor?.sizes.map((value) => (
                    <button
                      disabled={pending}
                      key={value}
                      className={chosenSize === value ? 'selected' : ''}
                      aria-pressed={chosenSize === value}
                      onClick={() => {
                        if (chosenSize === value) return;
                        setSize(value);
                        invalidatePreview();
                      }}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <PrintSideControl
              regions={regions}
              region={region}
              disabled={pending}
              onRegion={(id) => {
                if (region.id === id) return;
                setRegionId(id);
                invalidatePreview();
              }}
            />
          </>
        ) : catalogError ? (
          <div className="catalog-status">
            <p className="error" role="alert">
              Could not load product options.
            </p>
            <button
              className="text-button"
              onClick={() => {
                setConfigError('');
                setProductErrors({});
                setCatalogReload((value) => value + 1);
              }}
            >
              Retry product options
            </button>
          </div>
        ) : (
          <p className="small-note" role="status">
            Loading product options…
          </p>
        )}
        <div className="shirt-action" aria-live="polite">
          {garment && config?.ordering ? (
            <PriceOverview
              estimate={garment.prices?.find(
                (price) => price.color === chosenColor?.name && price.size === chosenSize,
              )}
              status={design?.status}
            />
          ) : null}
          {unavailableMockups || (!frame && !design) ? null : design?.status === 'ready' &&
            design.checkout_url ? (
            <a className="primary" href={design.checkout_url}>
              Checkout <span aria-hidden="true">↗</span>
            </a>
          ) : (
            <button
              className="primary"
              disabled={
                pending ||
                !config?.ordering ||
                !garment ||
                design?.status === 'review' ||
                (!['preview_ready', 'preview_busy', 'checkout_busy'].includes(
                  design?.status ?? '',
                ) &&
                  !frame)
              }
              onClick={checkout}
            >
              {actionLabel} <span aria-hidden="true">↗</span>
            </button>
          )}
          {design?.status === 'preview_queued' ||
          design?.status === 'queued' ||
          (pending && design?.queue_reason === 'rate_limit') ? (
            <p className="small-note" role="status">
              {design.queue_reason === 'rate_limit'
                ? 'The print service is busy. We’ll retry automatically.'
                : 'Waiting for a print slot.'}{' '}
              Queue waits are limited to five minutes. Your design is saved.
            </p>
          ) : null}
          {config?.ordering === false ? (
            <p className="small-note">Ordering opens soon. You can still download your artwork.</p>
          ) : design?.status !== 'preview_ready' &&
            design?.status !== 'ready' &&
            hasParcel &&
            !frame ? (
            <p className="small-note">Capture a frame to preview your {productKind}.</p>
          ) : null}
          {design?.error ? (
            <p className="error" role="alert">
              {design.error}
            </p>
          ) : null}
        </div>
        {orderError ? (
          <p role="alert" className="error">
            {orderError}
          </p>
        ) : null}
      </div>
    </section>
  );
  return (
    <div className={hasParcel ? 'app-shell viewer-open' : 'app-shell'}>
      <header ref={header} className="masthead gallery-masthead">
        <a
          className="wordmark"
          href="/"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            closeViewer();
          }}
        >
          {'{parcel, wear}'}
        </a>
        <div className="header-search" ref={setGallerySearchTarget} />
        <div className="header-gallery-controls" ref={setGalleryControlsTarget} />
        {address ? (
          <div className="header-actions">
            <button
              className="designs-link"
              aria-haspopup="dialog"
              disabled={pending}
              onClick={() => {
                setOrderError('');
                setDesignsOpen(true);
              }}
            >
              saved designs
            </button>
            <button
              className="connected-wallet"
              onClick={() => void disconnect()}
              title="Disconnect wallet"
            >
              {shortAddress(address)} <span>×</span>
            </button>
          </div>
        ) : null}
      </header>
      <main className={`studio explore-home${hasParcel ? ' parcel-view' : ''}`}>
        <ParcelExplorer
          onSelect={selectParcel}
          searchTarget={gallerySearchTarget}
          controlsTarget={galleryControlsTarget}
          selectedId={tokenId}
          printing={hasParcel}
          navigationLocked={pending}
          panel={
            showProductPanel ? (
              <PrintPanel header={productSelector} onClose={() => setPrintMode(false)}>
                {productPanel}
              </PrintPanel>
            ) : null
          }
          viewer={
            hasParcel ? (
              <ParcelViewer
                key={`${tokenId}:${reload}`}
                tokenId={tokenId}
                artwork={artwork?.id === tokenId ? artwork : null}
                error={artError}
                onClose={closeViewer}
                onEscape={showProductPanel ? () => setPrintMode(false) : closeViewer}
                onRetry={() => setReload((value) => value + 1)}
                frames={frames}
                frame={frame}
                pending={pending}
                showingPrint={showProductPanel}
                hasDraft={Boolean(design || previewNeedsUpdate) && !frames.length}
                onCapture={capture}
                onPrint={() => setPrintMode(true)}
                onSelectFrame={(id) => {
                  if (id !== selected) {
                    setSelected(id);
                    invalidatePreview();
                  }
                  setPrintMode(true);
                }}
              />
            ) : null
          }
        />
      </main>
      {address && designsOpen ? (
        <Modal title="saved designs" onClose={() => setDesignsOpen(false)}>
          <DesignHistory
            key={address}
            disabled={pending}
            onSelect={(id) => void restoreDesign(id)}
          />
          {orderError ? (
            <p className="error" role="alert">
              {orderError}
            </p>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}
