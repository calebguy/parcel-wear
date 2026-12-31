import type { PrintedItem } from '../shared/printed';
import { PrintedGallery } from './components/PrintedGallery';
import { ParcelExplorer } from './components/ParcelExplorer';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Design,
  Placement,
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
import { ParcelDetails } from './components/ParcelDetails';
import { ParcelViewer } from './components/ParcelViewer';
import { PrintPanel } from './components/PrintPanel';
import { PosterPreview } from './components/PosterPreview';
import { ColorPicker } from './components/ColorPicker';
import { ShirtPreview } from './components/ShirtPreview';
import { ShirtSideControls } from './components/ShirtSideControls';
import { ProductPrice, PriceNotice } from './components/ProductPrice';
import { CheckoutWaitNotice } from './components/CheckoutWaitNotice';
import { MockupGallery } from './components/MockupGallery';
import { api, message, post } from './lib/api';
import { COMFORT_COLORS_TEMPLATE_ID, shirtPreviewMockups } from '../shared/shirt-mockups';
import { capturedBackground, composePrints, DEFAULT_PLACEMENT, FRONT_PLACEMENT } from './lib/print';
import type { CapturedFrame } from './lib/print';
import { getShirtPhoto } from './lib/shirt-photos';
import { useDecodedImage } from './lib/useDecodedImage';
import { MIN_ARTWORK_SCALE, MAX_ARTWORK_SCALE } from './lib/placement';
import './App.css';

const STUDY_REGIONS: PrintRegion[] = [
  { id: 'front_large', side: 'front', width: 2250, height: 2700 },
  { id: 'back_large', side: 'back', width: 2250, height: 2700 },
];
const CHECKOUT_POLL_MS = 1000;
const CHECKOUT_SLOW_POLL_MS = 3000;
const CHECKOUT_FAST_POLL_WINDOW_MS = 30_000;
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
  const [galleryView, setGalleryView] = useState(() =>
    new URLSearchParams(window.location.search).get('view') === 'printed' ? 'printed' : 'explore',
  );
  const [selectedPrinted, setSelectedPrinted] = useState<PrintedItem | null>(null);
  const printedSelections = useRef(new Map<string, PrintedItem>());
  function selectPrinted(item: PrintedItem) {
    printedSelections.current.set(item.id, item);
    window.history.pushState({ printedItemId: item.id }, '', '/?view=printed');
    setSelectedPrinted(item);
  }
  function closePrinted() {
    window.history.pushState({}, '', '/?view=printed');
    setSelectedPrinted(null);
  }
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
  const viewerOpen = hasParcel || (galleryView === 'printed' && selectedPrinted !== null);
  const [printMode, setPrintMode] = useState(false);
  const [revealedFrameId, setRevealedFrameId] = useState<string | null>(null);
  const [imageAttempt, setImageAttempt] = useState(0);
  const [artwork, setArtwork] = useState<TokenArtwork | null>(null);
  const [artError, setArtError] = useState('');
  const [reload, setReload] = useState(0);
  const [frame, setFrame] = useState<CapturedFrame | null>(null);
  const [productKind, setProductKind] = useState<ProductKind>('shirt');
  const [products, setProducts] = useState<Partial<Record<ProductKind, PrintProduct>>>({});
  const [productErrors, setProductErrors] = useState<Partial<Record<ProductKind, string>>>({});
  const garment = products[productKind] ?? null;
  const isPoster = productKind === 'poster';
  const productReady =
    config !== null && (!(config.ordering || config.demo || config.preview) || garment !== null);
  const catalogError = configError || productErrors[productKind];
  const [color, setColor] = useState('Ink');
  const [size, setSize] = useState('');
  const [regionId, setRegionId] = useState('front_large');
  const [placements, setPlacements] = useState<Record<string, Placement>>({});
  const [printedSides, setPrintedSides] = useState({ front: true, back: false });
  const [editingPlacement, setEditingPlacement] = useState(false);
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
  const regions = garment?.regions ?? (isPoster ? [POSTER_REGION] : STUDY_REGIONS);
  const colors = garment?.colors ?? (isPoster ? POSTER_COLORS : STUDY_COLORS);
  const chosenColor = colors.find((item) => item.name === color) ?? colors[0];
  const chosenSize = chosenColor?.sizes.includes(size) ? size : (chosenColor?.sizes[0] ?? '');
  const region =
    (isPoster && garment?.sizeRegions?.[chosenSize]) ||
    regions.find((item) => item.id === regionId) ||
    regions[0];
  const shirtSide = region.side === 'back' ? 'back' : 'front';
  const hasCurrentPrint = isPoster || printedSides[shirtSide];
  const activePrints = (
    isPoster ? [region] : regions.filter((item) => item.side !== 'print' && printedSides[item.side])
  ).map((item) => ({
    region: item,
    placement:
      placements[`${productKind}:${item.id}`] ??
      (item.side === 'front' ? FRONT_PLACEMENT : DEFAULT_PLACEMENT),
  }));
  const shirtPhoto =
    !isPoster && garment?.id === COMFORT_COLORS_TEMPLATE_ID
      ? getShirtPhoto(chosenColor?.name, shirtSide)
      : undefined;
  const photoStatus = useDecodedImage(hasParcel ? shirtPhoto : undefined, imageAttempt);
  const frameStatus = useDecodedImage(frame?.url, imageAttempt);
  const previewLoading =
    (!productReady && !catalogError) || photoStatus === 'loading' || frameStatus === 'loading';
  const previewImageError = photoStatus === 'error' || frameStatus === 'error';
  const placementKey = `${productKind}:${region.id}`;
  const defaultPlacement = region.side === 'front' ? FRONT_PLACEMENT : DEFAULT_PLACEMENT;
  const placement = placements[placementKey] ?? defaultPlacement;
  const designId = design?.id;
  const designStatus = design?.status;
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
    (savedMockups.length > 0 || designStatus === 'preview_ready' || designStatus === 'ready') &&
    mockups.length === 0;
  const redirecting = Boolean(
    designStatus === 'ready' &&
    design?.id === checkoutIntent &&
    design?.checkout_url &&
    !unavailableMockups,
  );
  const pending =
    busy ||
    redirecting ||
    ['preview_queued', 'rendering', 'queued', 'creating'].includes(designStatus ?? '');
  const actionLabel = pending
    ? 'preparing checkout…'
    : (designStatus && DESIGN_ACTION_LABELS[designStatus]) || 'Checkout';

  const showProductPanel =
    printMode && Boolean(frame ? revealedFrameId === frame.id : design || previewNeedsUpdate);
  const preparingCapture = printMode && Boolean(frame) && !showProductPanel;

  useEffect(() => {
    if (printMode && frame && !previewLoading) {
      // Keep an opened panel in place when the buyer changes product options.
      // oxlint-disable-next-line react/set-state-in-effect
      setRevealedFrameId(frame.id);
    }
  }, [printMode, frame, previewLoading]);

  const invalidatePreview = useCallback(() => {
    if (design) setPreviewNeedsUpdate(true);
    setDesign(null);
    cancelCheckout();
    setOrderError('');
  }, [design, cancelCheckout]);

  useEffect(() => {
    if (!editingPlacement) return;
    const deselect = (event: PointerEvent) => {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest('.placement-interactive, .placement-controls')
      )
        setEditingPlacement(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setEditingPlacement(false);
    };
    document.addEventListener('pointerdown', deselect);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', deselect);
      document.removeEventListener('keydown', escape, true);
    };
  }, [editingPlacement]);
  function changePlacement(next: Placement) {
    if (pending) return;
    if (next.scale === placement.scale && next.x === placement.x && next.y === placement.y) return;
    setPlacements((previous) => ({ ...previous, [placementKey]: next }));
    invalidatePreview();
  }
  const placementEditor = {
    selected: editingPlacement,
    disabled: pending || !frame || !hasCurrentPrint,
    onSelect: () => setEditingPlacement(true),
    onChange: changePlacement,
  };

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
    const observer = new ResizeObserver(([entry]) => {
      document.documentElement.style.setProperty(
        '--masthead-height',
        `${entry.target.getBoundingClientRect().height}px`,
      );
    });
    if (header.current) observer.observe(header.current, { box: 'border-box' });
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
      setGalleryView(
        new URLSearchParams(window.location.search).get('view') === 'printed'
          ? 'printed'
          : 'explore',
      );
      setSelectedPrinted(
        printedSelections.current.get(window.history.state?.printedItemId) ?? null,
      );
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
    if (!(config?.ordering || config?.demo || config?.preview) || !hasParcel) return;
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
  }, [config?.ordering, config?.posters, config?.demo, config?.preview, catalogReload, hasParcel]);
  useEffect(() => {
    const controller = new AbortController();
    // Reset captures when the onchain source changes; old frames belong to a different parcel.
    // oxlint-disable-next-line react/set-state-in-effect
    setArtwork(null);
    setArtError('');
    setFrame(null);
    setPlacements({});
    setPrintedSides({ front: true, back: false });
    setEditingPlacement(false);
    setOrderError('');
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
      if (frame) URL.revokeObjectURL(frame.url);
    },
    [frame],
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
    const started = Date.now();
    const controller = new AbortController();
    const poll = async () => {
      let delay = CHECKOUT_POLL_MS;
      try {
        const next = await api<Design>(`/api/designs/${designId}`, { signal: controller.signal });
        if (active) {
          setDesign(next);
          setOrderError('');
        }
      } catch (error) {
        if (active) setOrderError(message(error));
        delay = CHECKOUT_SLOW_POLL_MS;
      }
      if (Date.now() - started >= CHECKOUT_FAST_POLL_WINDOW_MS) delay = CHECKOUT_SLOW_POLL_MS;
      if (active) timer = window.setTimeout(() => void poll(), delay);
    };
    timer = window.setTimeout(() => void poll(), CHECKOUT_POLL_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [designId, designStatus]);

  const capture = useCallback(
    (next: CapturedFrame) => {
      setFrame(next);
      setPrintedSides({ front: true, back: false });
      setRegionId(productKind === 'poster' ? 'default' : 'front_large');
      setEditingPlacement(false);
      setPrintMode(true);
      invalidatePreview();
    },
    [invalidatePreview, productKind],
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
    if (!frame || !garment || !chosenColor || !chosenSize || !artwork || !activePrints.length)
      return;
    const version = checkoutVersion.current;
    setBusy(true);
    setOrderError('');
    try {
      const key = JSON.stringify([
        frame.id,
        garment.id,
        chosenColor.name,
        chosenSize,
        activePrints,
        isPoster ? capturedBackground(frame) : null,
      ]);
      if (submission.current?.key !== key) submission.current = { key, id: crypto.randomUUID() };
      const id = submission.current.id;
      productRequested.current = null;
      setCheckoutIntent(id);
      const [prints] = await Promise.all([
        composePrints(
          frame,
          activePrints.map((print) => ({
            ...print,
            region: {
              ...print.region,
              background: isPoster ? capturedBackground(frame) : undefined,
            },
          })),
        ),
        post('/api/preview-session', {}),
      ]);
      if (version !== checkoutVersion.current) return;
      const primary = activePrints[0];
      let body: Blob | FormData = prints[0];
      if (prints.length > 1) {
        const form = new FormData();
        form.set(
          'prints',
          JSON.stringify(
            activePrints.map((print) => ({
              region: print.region.id,
              placement: print.placement,
            })),
          ),
        );
        prints.forEach((print, index) => form.set(`print-${index}`, print, `print-${index}.png`));
        body = form;
      }
      const saved = await api<Design>('/api/designs', {
        method: 'POST',
        body,
        headers: {
          ...(body instanceof Blob ? { 'content-type': 'image/png' } : {}),
          'x-token-id': String(tokenId),
          'x-design-id': id,
          'x-captured-at': frame.capturedAt,
          'x-template-id': garment.id,
          'x-region-id': primary.region.id,
          'x-print-size': chosenSize,
          'x-placement': JSON.stringify(primary.placement),
        },
      });
      if (version !== checkoutVersion.current) return;
      const prepared = {
        ...saved,
        color: chosenColor.name,
        size: chosenSize,
        region: primary.region.id,
      };
      setDesign(prepared);
      await prepareCheckout(prepared);
      if (version !== checkoutVersion.current) return;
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
  function checkout() {
    if (pending) return;
    if (
      design &&
      ['saved', 'preview_busy', 'preview_ready', 'checkout_busy'].includes(design.status)
    ) {
      productRequested.current = null;
      setCheckoutIntent(design.id);
      return void prepareCheckout({
        ...design,
        color: design.color ?? chosenColor?.name,
        size: design.size ?? chosenSize,
      });
    }
    void startCheckout();
  }
  function changeProduct(kind: ProductKind) {
    if (kind === productKind) return;
    setProductKind(kind);
    setEditingPlacement(false);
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
      setFrame(null);
      setEditingPlacement(false);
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
  const selectedPrintSides: ('front' | 'back')[] = isPoster
    ? []
    : design
      ? (design.prints?.map((print) => (print.region.startsWith('back') ? 'back' : 'front')) ?? [
          design.region?.startsWith('back') ? 'back' : 'front',
        ])
      : activePrints.map((print) => (print.region.side === 'back' ? 'back' : 'front'));
  const printSideSummary =
    selectedPrintSides.length === 2
      ? 'front + back'
      : selectedPrintSides.length === 1
        ? `${selectedPrintSides[0]} only`
        : 'no print added';
  const pricing = {
    estimate: garment?.prices?.find(
      (price) => price.color === chosenColor?.name && price.size === chosenSize,
    ),
    status: design?.id === checkoutIntent ? undefined : design?.status,
    additionalPrint: selectedPrintSides.length > 1,
  };

  const productPanel = (
    <section className="garment" aria-label={`Preview your ${productKind}`}>
      <div className="product-preview">
        {mockups.length && !(frame && checkoutIntent === design?.id) ? (
          <MockupGallery
            key={design?.id}
            images={mockups}
            title={isPoster ? 'Poster preview' : 'Shirt preview'}
            printedSides={isPoster ? undefined : selectedPrintSides}
          />
        ) : unavailableMockups ? (
          <div className="shirt-stage">
            <p className="small-note" role="status">
              Product-only previews are unavailable for this design.
            </p>
          </div>
        ) : (
          <div className="shirt-stage">
            {previewImageError ? (
              <div className="catalog-status">
                <p className="error" role="alert">
                  Could not load the print preview.
                </p>
                <button
                  className="text-button"
                  onClick={() => setImageAttempt((value) => value + 1)}
                >
                  Retry preview
                </button>
              </div>
            ) : previewLoading || catalogError ? (
              <span className="checkout-spinner" role="status" aria-label="Loading print preview" />
            ) : isPoster ? (
              <PosterPreview
                key={placementKey}
                frame={frame}
                region={region}
                placement={placement}
                editor={placementEditor}
              />
            ) : (
              <ShirtPreview
                key={placementKey}
                editor={placementEditor}
                frame={hasCurrentPrint ? frame : null}
                color={chosenColor?.hex ?? '#222321'}
                photo={shirtPhoto}
                ratio={region.width / region.height}
                placement={placement}
                side={shirtSide}
              />
            )}
          </div>
        )}
        {frame && !isPoster && !mockups.length && !catalogError ? (
          <ShirtSideControls
            side={shirtSide}
            canFlip={regions.some((item) => item.side !== shirtSide)}
            hasPrint={hasCurrentPrint}
            addsSecondPrint={activePrints.length > 0}
            additionalPrintCost={pricing.estimate?.additionalPrintCost}
            disabled={pending || previewLoading || previewImageError}
            onFlip={() => {
              const next = regions.find((item) => item.side !== shirtSide);
              if (next) setRegionId(next.id);
              setEditingPlacement(false);
            }}
            onAdd={() => {
              setPrintedSides((previous) => ({ ...previous, [shirtSide]: true }));
              invalidatePreview();
              setEditingPlacement(true);
            }}
          />
        ) : null}
        {frame && hasCurrentPrint && !previewLoading && !previewImageError && !catalogError ? (
          <div className={`placement-controls${editingPlacement ? ' is-editing' : ''}`}>
            {editingPlacement ? (
              <>
                <label className="placement-slider artwork-scale">
                  <input
                    type="range"
                    aria-label="Artwork scale"
                    min={MIN_ARTWORK_SCALE}
                    max={MAX_ARTWORK_SCALE}
                    step="0.01"
                    value={placement.scale}
                    aria-valuetext={`${Math.round(placement.scale * 100)}%`}
                    disabled={pending}
                    onChange={(event) =>
                      changePlacement({ ...placement, scale: Number(event.target.value) })
                    }
                  />
                </label>
                <output className="placement-scale-value" aria-label="Artwork scale percentage">
                  {Math.round(placement.scale * 100)}%
                </output>
                <button
                  className="text-button placement-icon"
                  aria-label="Center artwork"
                  title="Center artwork"
                  disabled={pending}
                  onClick={() => changePlacement({ ...DEFAULT_PLACEMENT, scale: placement.scale })}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                    <path
                      d="M12 2v5m0 10v5M2 12h5m10 0h5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z"
                      stroke="currentColor"
                    />
                  </svg>
                </button>
                <button
                  className="text-button placement-icon"
                  aria-label="Reset artwork"
                  title="Reset artwork"
                  disabled={pending}
                  onClick={() => changePlacement(defaultPlacement)}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                    <path d="M3 10a9 9 0 1 1 2.6 8.4M3 4v6h6" stroke="currentColor" />
                  </svg>
                </button>
                {!isPoster ? (
                  <button
                    className="text-button placement-icon"
                    aria-label={`Remove ${shirtSide} artwork`}
                    title="Remove artwork"
                    disabled={pending}
                    onClick={() => {
                      setPrintedSides((previous) => ({ ...previous, [shirtSide]: false }));
                      setEditingPlacement(false);
                      invalidatePreview();
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                      <path
                        d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"
                        stroke="currentColor"
                      />
                    </svg>
                  </button>
                ) : null}
                <button
                  className="text-button placement-icon"
                  aria-label="Done adjusting artwork"
                  title="Done"
                  onClick={() => setEditingPlacement(false)}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                    <path d="m3 12 6 6L21 4" stroke="currentColor" />
                  </svg>
                </button>
              </>
            ) : (
              <button
                className="text-button placement-icon"
                aria-label="adjust artwork"
                title="Adjust artwork"
                disabled={pending}
                onClick={() => {
                  if (mockups.length) invalidatePreview();
                  setEditingPlacement(true);
                }}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                  <path
                    d="m15 5 4 4M4 20l4-1L20 7a2.83 2.83 0 0 0-4-4L4 15v5Z"
                    stroke="currentColor"
                  />
                </svg>
              </button>
            )}
          </div>
        ) : null}
      </div>
      <div className="shirt-controls">
        {productReady ? (
          <>
            <div className="product-summary">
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
              {isPoster && garment && (config?.ordering || config?.preview) ? (
                <ProductPrice {...pricing} />
              ) : null}
            </div>
            <div className="product-options">
              {!isPoster && (
                <ColorPicker
                  colors={colors}
                  selected={chosenColor}
                  disabled={pending}
                  onSelect={(item) => {
                    if (chosenColor?.name === item.name) return;
                    setColor(item.name);
                    setSize(item.sizes.includes(size) ? size : (item.sizes[0] ?? ''));
                    invalidatePreview();
                  }}
                />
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
          {!isPoster && productReady && (frame || design) ? (
            <div className="print-order-summary" role="group" aria-label="Print summary">
              <span>{printSideSummary}</span>
              {selectedPrintSides.length > 0 && (config?.ordering || config?.preview) ? (
                <ProductPrice {...pricing} />
              ) : null}
            </div>
          ) : null}
          {unavailableMockups || (!frame && !design) ? null : !redirecting &&
            design?.status === 'ready' &&
            design.checkout_url ? (
            <a className="primary" href={design.checkout_url}>
              Checkout
            </a>
          ) : (
            <button
              className="primary"
              aria-busy={pending}
              disabled={
                pending ||
                !config?.ordering ||
                !garment ||
                (!design && activePrints.length === 0) ||
                design?.status === 'review' ||
                (!['saved', 'preview_ready', 'preview_busy', 'checkout_busy'].includes(
                  design?.status ?? '',
                ) &&
                  !frame)
              }
              onClick={checkout}
            >
              {pending ? (
                <>
                  <span className="sr-only">{actionLabel}</span>
                  <span className="checkout-spinner" aria-hidden="true" />
                </>
              ) : (
                actionLabel
              )}
            </button>
          )}
          {garment && (config?.ordering || config?.preview) ? <PriceNotice {...pricing} /> : null}
          {pending ? (
            <CheckoutWaitNotice key={design?.id ?? checkoutIntent ?? 'preparing'} design={design} />
          ) : null}
          {config?.ordering === false ? (
            <p className="small-note">
              {config.preview
                ? 'PR preview: checkout is disabled. You can capture artwork, customize products, and download your print.'
                : config.demo
                  ? 'Demo mode: sample artwork and product options. Checkout is unavailable; you can download your capture.'
                  : 'Ordering opens soon. You can still download your artwork.'}
            </p>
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
    <div className={viewerOpen ? 'app-shell viewer-open' : 'app-shell'}>
      <header ref={header} className="masthead gallery-masthead">
        <a
          className="wordmark"
          href="/"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            setGalleryView('explore');
            setSelectedPrinted(null);
            closeViewer();
          }}
        >
          {'{parcel, wear}'}
        </a>
        <div className="header-search" ref={setGallerySearchTarget} />
        {!viewerOpen ? (
          <nav className="gallery-views" aria-label="Galleries">
            {(['explore', 'printed'] as const).map((view) => (
              <button
                key={view}
                aria-label={view}
                title={view === 'explore' ? 'Explore' : 'Printed'}
                aria-pressed={galleryView === view}
                onClick={() => {
                  setGalleryView(view);
                  window.history.pushState({}, '', view === 'printed' ? '/?view=printed' : '/');
                }}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 32 32"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1"
                  aria-hidden="true"
                  focusable="false"
                >
                  {view === 'explore' ? (
                    <path
                      d="M11 4H4v7m17-7h7v7M4 21v7h7m17-7v7h-7"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : (
                    <path d="M7 3h12l6 6v20H7ZM19 3v6h6" vectorEffect="non-scaling-stroke" />
                  )}
                </svg>
              </button>
            ))}
          </nav>
        ) : null}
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
        {config?.demo || config?.preview ? (
          <p className="demo-notice" role="status">
            {config.preview
              ? 'PR preview · live artwork · checkout disabled'
              : 'Local demo · synthetic sample artwork · checkout unavailable'}
          </p>
        ) : null}
      </header>
      <main className={`studio explore-home${viewerOpen ? ' parcel-view' : ''}`}>
        {galleryView === 'printed' && !hasParcel ? (
          <PrintedGallery
            selected={selectedPrinted}
            onSelectPrinted={selectPrinted}
            onClose={closePrinted}
            searchTarget={gallerySearchTarget}
            controlsTarget={galleryControlsTarget}
            onSelect={(id) => {
              setGalleryView('explore');
              setSelectedPrinted(null);
              selectParcel(id);
            }}
          />
        ) : null}
        <ParcelExplorer
          hidden={galleryView === 'printed' && !hasParcel}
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
          viewerDetails={
            hasParcel ? (
              <ParcelDetails
                tokenId={tokenId}
                location={artwork?.id === tokenId ? artwork.location : undefined}
              />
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
                onEscape={printMode ? () => setPrintMode(false) : closeViewer}
                onRetry={() => setReload((value) => value + 1)}
                frame={frame}
                pending={pending}
                preparingCapture={preparingCapture}
                onCapture={capture}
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
