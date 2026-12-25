import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Design,
  PrintProduct,
  Parcel,
  Placement,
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
import { ArtworkPlayer } from './components/ArtworkPlayer';
import { PosterPreview } from './components/PosterPreview';
import { ShirtPreview } from './components/ShirtPreview';
import { PlacementControls } from './components/PlacementControls';
import { PriceOverview } from './components/PriceOverview';
import { MockupGallery } from './components/MockupGallery';
import { WalletDialog } from './components/WalletDialog';
import { api, message, post } from './lib/api';
import { COMFORT_COLORS_TEMPLATE_ID, productOnlyShirtMockups } from '../shared/shirt-mockups';
import {
  capturedBackground,
  composePrint,
  downloadFile,
  DEFAULT_PLACEMENT,
  POSTER_PLACEMENT,
} from './lib/print';
import type { CapturedFrame } from './lib/print';
import type { Wallet } from './lib/wallet';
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
  preview_queued: 'preview queued…',
  rendering: 'generating preview…',
  queued: 'checkout queued…',
  creating: 'preparing checkout…',
  preview_busy: 'retry preview',
  checkout_busy: 'retry checkout',
  preview_ready: 'Checkout',
  review: 'needs review',
};
function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export default function App() {
  const [config, setConfig] = useState<ShopConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [catalogReload, setCatalogReload] = useState(0);
  const [address, setAddress] = useState<string | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [parcelPickerOpen, setParcelPickerOpen] = useState(false);
  const [designsOpen, setDesignsOpen] = useState(false);
  const restoreRequest = useRef<AbortController | null>(null);
  const [checkoutIntent, setCheckoutIntent] = useState<string | null>(null);
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [galleryError, setGalleryError] = useState('');
  const [tokenId, setTokenId] = useState<number | null>(null);
  const hasParcel = tokenId !== null;
  const [tokenInput, setTokenInput] = useState('');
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
  const [placement, setPlacement] = useState<Placement>({ ...DEFAULT_PLACEMENT });
  const [design, setDesign] = useState<Design | null>(null);
  const [previewNeedsUpdate, setPreviewNeedsUpdate] = useState(false);
  const [busy, setBusy] = useState(false);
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
  const owned = address && artwork?.owner.toLowerCase() === address.toLowerCase();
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
    : productOnlyShirtMockups(savedMockups, design?.template_id ?? garment?.id);
  const unavailableMockups = savedMockups.length > 0 && mockups.length === 0;
  const needsOwnerWallet = Boolean(frame && !owned && !design);
  const actionLabel = pending
    ? designStatus === 'queued' || designStatus === 'preview_queued'
      ? DESIGN_ACTION_LABELS[designStatus]
      : designStatus === 'creating' || checkoutIntent === designId
        ? 'preparing checkout…'
        : 'generating preview…'
    : needsOwnerWallet
      ? address
        ? 'connect owner wallet'
        : 'connect wallet to preview'
      : (designStatus && DESIGN_ACTION_LABELS[designStatus]) ||
        (previewNeedsUpdate ? 'update preview' : 'preview');

  const invalidatePreview = useCallback(() => {
    if (design) setPreviewNeedsUpdate(true);
    setDesign(null);
    setCheckoutIntent(null);
    setOrderError('');
  }, [design]);

  useEffect(() => () => restoreRequest.current?.abort(), [address]);
  useEffect(() => {
    if (
      address &&
      design?.status === 'ready' &&
      design.id === checkoutIntent &&
      design.checkout_url
    )
      window.location.assign(design.checkout_url);
  }, [address, design, checkoutIntent]);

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
        if (active)
          setGalleryError('Could not restore your wallet session. Reconnect to continue.');
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!config?.ordering) return;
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
  }, [config?.ordering, config?.posters, catalogReload]);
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
    // The session is the gallery resource key; clear results when it changes.
    if (!address) {
      // oxlint-disable-next-line react/set-state-in-effect
      setParcels([]);
      setCursor(null);
      return;
    }
    const controller = new AbortController();
    setGalleryBusy(true);
    setGalleryError('');
    setParcels([]);
    api<{ parcels: Parcel[]; cursor: string | null }>('/api/parcels', { signal: controller.signal })
      .then((page) => {
        if (controller.signal.aborted) return;
        setParcels(page.parcels);
        setCursor(page.cursor);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setGalleryError(message(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setGalleryBusy(false);
      });
    return () => controller.abort();
  }, [address]);
  useEffect(() => {
    if (!wallet) return;
    const changed = () => {
      void post('/api/auth/logout', {}).catch(() => undefined);
      setAddress(null);
      setWallet(null);
      setDesign(null);
      setDesignsOpen(false);
      setGalleryError('Your wallet account changed. Reconnect to continue.');
    };
    wallet.provider.on?.('accountsChanged', changed);
    wallet.provider.on?.('disconnect', changed);
    return () => {
      wallet.provider.removeListener?.('accountsChanged', changed);
      wallet.provider.removeListener?.('disconnect', changed);
    };
  }, [wallet]);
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
  async function loadMore() {
    if (!cursor) return;
    setGalleryBusy(true);
    try {
      const page = await api<{ parcels: Parcel[]; cursor: string | null }>(
        `/api/parcels?cursor=${encodeURIComponent(cursor)}`,
      );
      setParcels((previous) => [
        ...new Map([...previous, ...page.parcels].map((item) => [item.id, item])).values(),
      ]);
      setCursor(page.cursor);
    } catch (error) {
      setGalleryError(message(error));
    } finally {
      setGalleryBusy(false);
    }
  }
  async function disconnect() {
    try {
      await post('/api/auth/logout', {});
      setAddress(null);
      setWallet(null);
      setDesign(null);
      setDesignsOpen(false);
    } catch (error) {
      setOrderError(message(error));
    }
  }
  async function generatePreview() {
    if (!address) {
      setWalletOpen(true);
      return;
    }
    if (!frame || !garment || !chosenColor || !chosenSize || !artwork) return;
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
      const print = await composePrint(
        frame,
        { ...region, background: isPoster ? capturedBackground(frame) : undefined },
        placement,
      );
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
      setDesign(
        await post<Design>(`/api/designs/${id}/preview`, {
          color: chosenColor.name,
          size: chosenSize,
        }),
      );
      setPreviewNeedsUpdate(false);
    } catch (error) {
      setOrderError(message(error));
    } finally {
      setBusy(false);
    }
  }
  async function retryPreview() {
    if (!design || design.status !== 'preview_busy') return;
    setBusy(true);
    setOrderError('');
    try {
      setDesign(
        await post<Design>(`/api/designs/${design.id}/preview`, {
          color: design.color,
          size: design.size,
        }),
      );
    } catch (error) {
      setOrderError(message(error));
    } finally {
      setBusy(false);
    }
  }
  async function prepareCheckout() {
    if (!design || !['preview_ready', 'checkout_busy'].includes(design.status)) return;
    setBusy(true);
    setCheckoutIntent(design.id);
    setOrderError('');
    try {
      setDesign(
        await post<Design>(`/api/designs/${design.id}/product`, {
          color: design.color,
          size: design.size,
          region: design.region,
        }),
      );
    } catch (error) {
      setCheckoutIntent(null);
      setOrderError(message(error));
    } finally {
      setBusy(false);
    }
  }
  function changeProduct(kind: ProductKind) {
    if (kind === productKind) return;
    setProductKind(kind);
    invalidatePreview();
    submission.current = null;
    setColor('');
    setSize('');
    setRegionId(kind === 'poster' ? 'default' : 'front_large');
    setPlacement({ ...(kind === 'poster' ? POSTER_PLACEMENT : DEFAULT_PLACEMENT) });
  }
  function changePlacement(next: Placement) {
    setPlacement(next);
    invalidatePreview();
  }
  async function restoreDesign(id: string) {
    if (!address) return;
    restoreRequest.current?.abort();
    const controller = new AbortController();
    restoreRequest.current = controller;
    setBusy(true);
    setOrderError('');
    try {
      const restored = await api<Design>(`/api/designs/${id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setParcelPickerOpen(false);
      setDesignsOpen(false);
      setTokenId(restored.token_id);
      setProductKind(restored.product_kind ?? 'shirt');
      setCheckoutIntent(null);
      setDesign(restored);
      setPreviewNeedsUpdate(false);
      if (restored.color) setColor(restored.color);
      if (restored.size) setSize(restored.size);
      if (restored.region) setRegionId(restored.region);
      if (restored.placement) setPlacement(restored.placement);
      setOrderError('');
    } catch (error) {
      if (controller.signal.aborted) return;
      setOrderError(message(error));
      setGalleryError(message(error));
    } finally {
      setBusy(false);
    }
  }
  function selectParcel(id: number) {
    setTokenId(id);
    setDesign(null);
    setPreviewNeedsUpdate(false);
    setCheckoutIntent(null);
    setOrderError('');
    setParcelPickerOpen(false);
    setTokenInput('');
    setGalleryError('');
  }
  function openToken(event: React.FormEvent) {
    event.preventDefault();
    const input = tokenInput.trim();
    const value = Number(input);
    if (!/^\d+$/.test(input) || !Number.isInteger(value) || value < 1 || value > MAX_TOKEN_ID) {
      setGalleryError(`Enter a token ID from 1 to ${MAX_TOKEN_ID}.`);
      return;
    }
    selectParcel(value);
  }
  const parcelPicker = (
    <div className="parcel-picker">
      {!address ? (
        <button
          className={hasParcel ? 'connect-card' : 'primary entry-connect'}
          onClick={() => {
            setParcelPickerOpen(false);
            setWalletOpen(true);
          }}
        >
          {hasParcel ? (
            <>
              <strong>Find your Parcels</strong>
              <span>Connect your wallet ↗</span>
            </>
          ) : (
            <>
              Connect wallet <span aria-hidden="true">↗</span>
            </>
          )}
        </button>
      ) : null}
      {address ? (
        <>
          <div className="list-heading">
            {galleryBusy ? 'Finding parcels…' : `${parcels.length} loaded`}
          </div>
          {parcels.map((parcel) => (
            <button
              className={`parcel-card ${tokenId === parcel.id ? 'selected' : ''}`}
              key={parcel.id}
              onClick={() => selectParcel(parcel.id)}
              disabled={pending}
            >
              {parcel.image ? (
                <img src={parcel.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <span className="parcel-placeholder">
                  <img src="/favicon.svg?v=braces" alt="" />
                </span>
              )}
              <span>
                <strong>#{parcel.id}</strong>
                <small>{parcel.name}</small>
              </span>
              <span aria-hidden="true">↗</span>
            </button>
          ))}
          {!galleryBusy && !parcels.length && !galleryError ? (
            <p className="empty-note">No parcels found in this wallet. Try another account.</p>
          ) : null}
          {cursor ? (
            <button className="text-button" onClick={() => void loadMore()} disabled={galleryBusy}>
              Load more
            </button>
          ) : null}
        </>
      ) : null}
      {!hasParcel && !address ? (
        <div className="entry-divider" aria-hidden="true">
          or
        </div>
      ) : null}
      <div className="explore">
        {hasParcel ? <div className="list-heading">Explore a parcel</div> : null}
        <form onSubmit={openToken}>
          <input
            aria-label="Token ID"
            placeholder="Token ID"
            inputMode="numeric"
            value={tokenInput}
            onChange={(event) => setTokenInput(event.target.value)}
            disabled={pending}
          />
          <button aria-label="Open parcel" disabled={pending}>
            ↗
          </button>
        </form>
      </div>
      <p className="small-note parcel-access-note">
        Explore any parcel. Connect its owner’s wallet for print previews and checkout.
      </p>
      {galleryError ? (
        <p className="error" role="status">
          {galleryError}
        </p>
      ) : null}
    </div>
  );
  return (
    <>
      <header className="masthead">
        <a className="wordmark" href="/">
          {'{parcel, wear}'}
        </a>
        <div className="header-actions">
          {address ? (
            <>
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
            </>
          ) : (
            <button onClick={() => setWalletOpen(true)}>
              Connect wallet <span aria-hidden="true">↗</span>
            </button>
          )}
        </div>
      </header>
      <main className="studio">
        <section
          className={`moment${frame || design ? ' has-selection' : ''}`}
          aria-label="Choose an artwork frame"
        >
          {!hasParcel ? (
            <>
              <div className="moment-heading">
                <h1 className="entry-title">Choose a parcel</h1>
              </div>
              <div className="parcel-entry">
                <div className="entry-panel">
                  {parcelPicker}
                  {artError ? (
                    <p className="error" role="alert">
                      {artError}
                    </p>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="moment-heading">
                <button
                  className="parcel-selector"
                  disabled={pending}
                  onClick={() => setParcelPickerOpen(true)}
                  aria-label={`Choose parcel, current #${tokenId}`}
                  aria-haspopup="dialog"
                >
                  Parcel #{tokenId} <span>⌄</span>
                </button>
                {artwork?.location ? (
                  <span className="parcel-location">{artwork.location}</span>
                ) : null}
              </div>
              {artwork ? (
                <ArtworkPlayer
                  key={`${artwork.id}:${reload}`}
                  artwork={artwork}
                  onCapture={capture}
                  disabled={pending}
                />
              ) : (
                <div className="art-loading">
                  {artError ? (
                    <>
                      <p role="alert">{artError}</p>
                      <button
                        onClick={() => {
                          setDesign(null);
                          setReload((value) => value + 1);
                        }}
                      >
                        Try again
                      </button>
                    </>
                  ) : (
                    <>
                      <img
                        className="loading-glyph"
                        src="/favicon.svg?v=braces"
                        alt=""
                        aria-hidden="true"
                      />
                      <span>Loading artwork…</span>
                    </>
                  )}
                </div>
              )}
              <div className="frames-heading">
                <span>YOUR FRAMES</span>
                <div className="frame-actions">
                  {frame ? (
                    <button
                      className="frame-download"
                      aria-label="Download artwork"
                      title="Download selected frame"
                      onClick={() =>
                        downloadFile(
                          frame.blob,
                          `terraform-${tokenId}-${Math.round(frame.elapsed)}ms.png`,
                        )
                      }
                    >
                      <span aria-hidden="true">↓</span>
                    </button>
                  ) : null}
                  <span>{frames.length} / 5</span>
                </div>
              </div>
              <div className="frame-strip">
                {frames.map((item, index) => (
                  <button
                    key={item.id}
                    className={selected === item.id ? 'selected' : ''}
                    onClick={() => {
                      if (selected === item.id) return;
                      setSelected(item.id);
                      invalidatePreview();
                    }}
                    disabled={pending}
                    aria-label={`Select captured frame ${index + 1}`}
                    aria-pressed={selected === item.id}
                  >
                    <img
                      src={item.url}
                      alt={`Captured at ${(item.elapsed / 1000).toFixed(1)} seconds`}
                    />
                    <span>{(item.elapsed / 1000).toFixed(1)}s</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
        <section className="garment" aria-label={`Preview your ${productKind}`}>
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
          {mockups.length ? (
            <MockupGallery
              key={`${design?.id}:${design?.status}`}
              images={mockups}
              title={isPoster ? 'Poster preview' : 'Shirt preview'}
              printedSide={
                isPoster ? undefined : design?.region?.startsWith('back') ? 'back' : 'front'
              }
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
                <div className="shirt-name">
                  <h2>
                    {garment?.name ?? (isPoster ? 'Enhanced Matte Paper Poster' : 'Terraform tee')}
                  </h2>
                  {garment?.id === COMFORT_COLORS_TEMPLATE_ID ? (
                    <p className="product-materials">
                      100% ring-spun cotton · 6.1 oz heavyweight fabric. Garment-dyed for a soft
                      feel, with a relaxed fit.
                    </p>
                  ) : null}
                  {garment?.id === POSTER_TEMPLATE_ID ? (
                    <p className="product-materials">
                      189 g/m² matte paper · 0.26 mm thick. Printed with water-based inks.
                    </p>
                  ) : null}
                </div>
                {!isPoster && (
                  <details className="color-picker">
                    <summary>
                      <i style={{ background: chosenColor?.hex }} />
                      {chosenColor?.name}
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
                <PlacementControls
                  regions={regions}
                  region={region}
                  placement={placement}
                  disabled={pending}
                  onRegion={(id) => {
                    if (region.id === id) return;
                    setRegionId(id);
                    invalidatePreview();
                  }}
                  onPlacement={changePlacement}
                  defaultPlacement={isPoster ? POSTER_PLACEMENT : DEFAULT_PLACEMENT}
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
                  onClick={() =>
                    void (needsOwnerWallet
                      ? setWalletOpen(true)
                      : design?.status === 'preview_busy'
                        ? retryPreview()
                        : ['preview_ready', 'checkout_busy'].includes(design?.status ?? '')
                          ? prepareCheckout()
                          : generatePreview())
                  }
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
                <p className="small-note">
                  Ordering opens soon. You can still download your artwork.
                </p>
              ) : design?.status === 'preview_ready' || design?.status === 'ready' ? (
                <p className="small-note">
                  {design.color} · {design.size} ·{' '}
                  {isPoster
                    ? 'Poster'
                    : design.region?.startsWith('back')
                      ? 'Back only'
                      : 'Front only'}{' '}
                  · Shipping and taxes at checkout.
                </p>
              ) : hasParcel && !frame ? (
                <p className="small-note">Capture a frame to preview your {productKind}.</p>
              ) : null}
              {design?.error ? (
                <p className="error" role="alert">
                  {design.error}
                </p>
              ) : null}
            </div>
            {address && artwork && !owned ? (
              <p className="small-note">
                This wallet doesn’t own this parcel. You can still explore and capture frames.
              </p>
            ) : null}
            {orderError ? (
              <p role="alert" className="error">
                {orderError}
              </p>
            ) : null}
          </div>
        </section>
      </main>
      <footer>
        <a href="https://terraforms.art/terraforms" target="_blank" rel="noreferrer">
          explore parcels ↗
        </a>
        <a href="https://mathcastles.xyz" target="_blank" rel="noreferrer">
          Terraforms by Mathcastles ↗
        </a>
      </footer>
      {parcelPickerOpen ? (
        <Modal title="Choose a Parcel" onClose={() => setParcelPickerOpen(false)}>
          {parcelPicker}
        </Modal>
      ) : null}
      {walletOpen ? (
        <WalletDialog
          onClose={() => setWalletOpen(false)}
          onConnect={(nextAddress, nextWallet) => {
            setAddress(nextAddress);
            setWallet(nextWallet);
            setWalletOpen(false);
          }}
        />
      ) : null}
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
    </>
  );
}
