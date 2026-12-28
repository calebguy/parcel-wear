import { useEffect, useState } from 'react';

const IMAGE_TIMEOUT_MS = 20_000;
type ImageStatus = 'loading' | 'ready' | 'error';

export function useDecodedImage(source: string | undefined, attempt = 0): ImageStatus {
  const [result, setResult] = useState<{
    source: string;
    attempt: number;
    status: ImageStatus;
  } | null>(null);

  useEffect(() => {
    if (!source) return;
    let active = true;
    const image = new Image();
    const finish = (status: ImageStatus) => {
      if (!active) return;
      active = false;
      window.clearTimeout(timeout);
      setResult({ source, attempt, status });
    };
    const timeout = window.setTimeout(() => finish('error'), IMAGE_TIMEOUT_MS);
    image.src = source;
    void image.decode().then(
      () => finish('ready'),
      () => finish('error'),
    );
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [source, attempt]);

  if (!source) return 'ready';
  return result?.source === source && result.attempt === attempt ? result.status : 'loading';
}
