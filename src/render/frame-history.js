(() => {
  const DURATION_MS = 20_000;
  const MAX_FRAMES = 201;
  const MAX_BYTES = 24 * 1024 * 1024;
  const properties = [
    'background-color',
    'color',
    'font',
    'font-feature-settings',
    'font-variation-settings',
    'font-kerning',
    'font-optical-sizing',
    'font-synthesis',
    'letter-spacing',
    'line-height',
    'opacity',
    'text-shadow',
    'text-transform',
    'transform',
    'transform-origin',
    'word-spacing',
  ];
  const entries = [];
  let bytes = 0;
  let selected = null;
  let overlay = null;
  let liveRoot = null;
  let visibility = null;

  function appearance(element) {
    const style = getComputedStyle(element);
    return (
      properties.map((property) => `${property}:${style.getPropertyValue(property)}`).join(';') +
      ';animation:none!important;transition:none!important'
    );
  }
  function snapshot(elapsed) {
    const root = document.querySelector('.r');
    const cells = root?.querySelectorAll('p');
    if (!root || cells.length !== 1024) return null;
    const palette = [];
    const paletteIndices = new Map();
    const indices = new Uint16Array(cells.length);
    for (let index = 0; index < cells.length; index++) {
      const style = appearance(cells[index]);
      if (!paletteIndices.has(style)) {
        paletteIndices.set(style, palette.length);
        palette.push(style);
      }
      indices[index] = paletteIndices.get(style);
    }
    const bounds = root.getBoundingClientRect();
    const frame = {
      elapsed,
      markup: root.outerHTML,
      rootStyle: appearance(root),
      palette,
      indices,
      styles: [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n'),
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      background: getComputedStyle(root).backgroundColor,
    };
    frame.bytes =
      2 *
        (frame.markup.length +
          frame.rootStyle.length +
          frame.styles.length +
          palette.reduce((size, style) => size + style.length, 0)) +
      indices.byteLength;
    return frame;
  }
  function remember(elapsed) {
    if (selected) return;
    const frame = snapshot(elapsed);
    if (!frame) return;
    while (entries.length && entries.at(-1).elapsed >= elapsed - 0.001)
      bytes -= entries.pop().bytes;
    entries.push(frame);
    bytes += frame.bytes;
    while (
      entries.length &&
      (entries.length > MAX_FRAMES ||
        bytes > MAX_BYTES ||
        entries[0].elapsed < elapsed - DURATION_MS)
    )
      bytes -= entries.shift().bytes;
  }
  function materialize(frame) {
    const template = document.createElement('template');
    template.innerHTML = frame.markup;
    const root = template.content.firstElementChild;
    root.style.cssText += ';' + frame.rootStyle;
    const cells = root.querySelectorAll('p');
    cells.forEach(
      (cell, index) => (cell.style.cssText += ';' + frame.palette[frame.indices[index]]),
    );
    return root;
  }
  function clearView() {
    overlay?.remove();
    overlay = null;
    if (liveRoot) {
      if (visibility.value)
        liveRoot.style.setProperty('visibility', visibility.value, visibility.priority);
      else liveRoot.style.removeProperty('visibility');
    }
    liveRoot = null;
    selected = null;
  }
  function show(frame) {
    clearView();
    const root = materialize(frame);
    overlay = document.createElement('div');
    overlay.setAttribute('data-frame-history', '');
    overlay.style.cssText = `all:initial;position:fixed;left:${frame.x}px;top:${frame.y}px;width:${frame.width}px;height:${frame.height}px;z-index:2147483647`;
    const shadow = overlay.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = frame.styles;
    shadow.append(style, root);
    liveRoot = document.querySelector('.r');
    visibility = {
      value: liveRoot.style.getPropertyValue('visibility'),
      priority: liveRoot.style.getPropertyPriority('visibility'),
    };
    liveRoot.style.setProperty('visibility', 'hidden', 'important');
    document.body.append(overlay);
    selected = frame;
  }
  return {
    duration: DURATION_MS,
    remember,
    snapshot,
    materialize,
    clearView,
    show,
    get selected() {
      return selected;
    },
    previous(time) {
      return entries.findLast((frame) => frame.elapsed < time - 0.001);
    },
    at(time) {
      return entries.find((frame) => Math.abs(frame.elapsed - time) < 0.001);
    },
    stats() {
      return { frames: entries.length, bytes, oldest: entries[0]?.elapsed ?? null };
    },
  };
})();
