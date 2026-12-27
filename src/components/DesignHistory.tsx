import { useEffect, useState } from 'react';
import type { DesignHistoryPage, DesignSummary } from '../../shared/types';
import { api, message } from '../lib/api';

const DESIGN_STATUS_LABELS = {
  saved: 'saved',
  preview_queued: 'checkout queued',
  rendering: 'preparing checkout',
  preview_ready: 'ready to continue checkout',
  queued: 'checkout queued',
  creating: 'preparing checkout',
  ready: 'ready to order',
  review: 'needs attention',
  preview_busy: 'checkout busy · retry available',
  checkout_busy: 'checkout busy · retry available',
};

type Props = { disabled: boolean; onSelect: (id: string) => void };

export function DesignHistory({ disabled, onSelect }: Props) {
  const [designs, setDesigns] = useState<DesignSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const path = cursor ? `/api/designs?cursor=${encodeURIComponent(cursor)}` : '/api/designs';
    void api<DesignHistoryPage>(path, { signal: controller.signal })
      .then((page) => {
        if (controller.signal.aborted) return;
        setDesigns((previous) => (cursor ? [...previous, ...page.designs] : page.designs));
        setNextCursor(page.cursor);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(message(failure));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [cursor, retry]);

  return (
    <div className="design-history" aria-busy={loading}>
      {designs.map((design) => (
        <button
          className="design-card"
          key={design.id}
          disabled={disabled}
          onClick={() => onSelect(design.id)}
        >
          {design.thumbnail_url ? (
            <img src={design.thumbnail_url} alt="" loading="lazy" />
          ) : (
            <span className="design-placeholder" aria-hidden="true">{`{${design.token_id}}`}</span>
          )}
          <span>
            <strong>parcel #{design.token_id}</strong>
            <small>
              {[design.product_kind, design.color, design.size].filter(Boolean).join(' · ')}
            </small>
            <small>
              {new Date(design.created_at).toLocaleDateString()} ·{' '}
              {DESIGN_STATUS_LABELS[design.status]}
            </small>
          </span>
          <span aria-hidden="true">↗</span>
        </button>
      ))}
      {loading ? (
        <p className="small-note" role="status">
          loading designs…
        </p>
      ) : null}
      {!loading && !error && designs.length === 0 ? (
        <p className="small-note">
          Your prepared designs will appear here. Capture a frame and choose Checkout to save your
          first design.
        </p>
      ) : null}
      {error ? (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          <button
            className="text-button"
            disabled={loading}
            onClick={() => {
              setError('');
              setLoading(true);
              setRetry((value) => value + 1);
            }}
          >
            Retry designs
          </button>
        </>
      ) : nextCursor && !loading ? (
        <button
          className="text-button"
          onClick={() => {
            setLoading(true);
            setCursor(nextCursor);
          }}
        >
          Load more designs
        </button>
      ) : null}
    </div>
  );
}
