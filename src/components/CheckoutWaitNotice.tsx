import { useEffect, useState } from 'react';
import type { Design } from '../../shared/types';

const LONG_CHECKOUT_WAIT_MS = 12_000;

export function CheckoutWaitNotice({ design }: { design: Design | null }) {
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLongWait(true), LONG_CHECKOUT_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const rateLimited = design?.queue_reason === 'rate_limit';
  if (!rateLimited && !longWait) return null;
  return (
    <p className="small-note" role="status">
      {rateLimited
        ? 'The print service is busy. We’ll retry automatically.'
        : 'This is taking a little longer. We’ll open checkout as soon as it’s ready.'}
    </p>
  );
}
