import bridge from './bridge.js?raw';

export function artworkDocument(html: string, channel: string) {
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
  control.textContent = bridge.replace('__TERRAFORM_CHANNEL__', channel);
  document.head.prepend(control);
  document.head.prepend(policy);
  const style = document.createElement('style');
  style.textContent =
    'html,body{width:388px!important;height:560px!important;margin:0!important;overflow:hidden!important}svg{width:388px!important;height:560px!important}body{pointer-events:none}';
  document.head.append(style);
  return '<!doctype html>' + document.documentElement.outerHTML;
}
