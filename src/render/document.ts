import bridge from './bridge.js?raw';
import frameHistory from './frame-history.js?raw';

export type RecordedInteraction = {
  elapsed: number;
  type: string;
  target: number[];
  kind: 'pointer' | 'mouse' | 'keyboard';
  init: PointerEventInit & KeyboardEventInit;
};
export type PlaybackSnapshot = {
  elapsed: number;
  epoch: number;
  random: number[];
  interactions: RecordedInteraction[];
  resume?: 'play';
};

export function artworkDocument(
  html: string,
  channel: string,
  playback: PlaybackSnapshot | null = null,
) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  document
    .querySelectorAll('base, iframe, object, embed, link, meta[http-equiv], form')
    .forEach((element) => element.remove());
  document.querySelectorAll('script[src]').forEach((element) => element.remove());
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const control = document.createElement('script');
  control.textContent = bridge
    .replace('__TERRAFORM_HISTORY__', () => frameHistory)
    .replace('__TERRAFORM_CHANNEL__', channel)
    .replace('__TERRAFORM_PLAYBACK__', () => JSON.stringify(playback));
  document.head.prepend(control);
  document.head.prepend(policy);
  const style = document.createElement('style');
  style.textContent =
    'html,body{width:388px!important;height:560px!important;margin:0!important;overflow:hidden!important}svg{width:388px!important;height:560px!important}';
  document.head.append(style);
  return '<!doctype html>' + document.documentElement.outerHTML;
}

export function nativeArtworkDocument(html: string, channel?: string) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  document.head.prepend(policy);
  if (channel) {
    const keyboard = document.createElement('script');
    keyboard.textContent = `addEventListener('keydown', (event) => {
      if (event.key === 'Escape') parent.postMessage({ channel: ${JSON.stringify(channel)}, type: 'escape' }, '*');
    });`;
    document.head.append(keyboard);
  }
  return '<!doctype html>' + document.documentElement.outerHTML;
}
