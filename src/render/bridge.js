(() => {
  const channel = '__TERRAFORM_CHANNEL__';
  const playback = __TERRAFORM_PLAYBACK__;
  const FRAME_DURATION = 1000 / 60;
  const STEP_DURATION = 100;
  const REPLAY_BATCH_SIZE = 300;
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const nativeNow = performance.now.bind(performance);
  const epoch = playback?.epoch ?? Date.now();
  const nativeRandom = Math.random;
  const random = playback?.random ?? [];
  let randomIndex = 0;
  const interactions = playback?.interactions ?? [];
  let interactionIndex = 0;
  let replayingInteraction = false;
  let capturing = false;
  Math.random = () => {
    if (randomIndex === random.length) random.push(nativeRandom());
    return random[randomIndex++];
  };
  const timers = new Map();
  const frames = new Map();
  let sequence = 0;
  let elapsed = 0;
  let frameIndex = 0;
  let previous = nativeNow();
  let ready = false;
  let paused = true;
  const animations = new Map();
  let lastReport = 0;
  const emit = (type, payload = {}) => parent.postMessage({ channel, type, ...payload }, '*');

  Object.defineProperty(performance, 'now', { value: () => elapsed });
  Date.now = () => epoch + elapsed;
  window.setInterval = (callback, delay = 0, ...args) => {
    const id = ++sequence;
    timers.set(id, {
      callback,
      args,
      delay: Math.max(1, delay),
      due: elapsed + Math.max(1, delay),
      repeat: true,
    });
    return id;
  };
  window.setTimeout = (callback, delay = 0, ...args) => {
    const id = ++sequence;
    timers.set(id, { callback, args, delay, due: elapsed + delay, repeat: false });
    return id;
  };
  window.clearInterval = window.clearTimeout = (id) => timers.delete(id);
  window.requestAnimationFrame = (callback) => {
    const id = ++sequence;
    frames.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id) => frames.delete(id);

  function tick(time) {
    elapsed = time;
    for (const [id, timer] of [...timers]) {
      let ticks = 0;
      while (timers.has(id) && timer.due <= elapsed && ticks++ < 100) {
        if (!timer.repeat) timers.delete(id);
        else timer.due += timer.delay;
        if (typeof timer.callback === 'function') timer.callback(...timer.args);
      }
    }
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(elapsed);
  }
  function syncAnimations(time) {
    const current = new Set(document.getAnimations());
    for (const animation of current) {
      if (!animations.has(animation)) {
        animations.set(animation, time);
        animation.pause();
      }
      animation.currentTime = time - animations.get(animation);
    }
    for (const animation of animations.keys()) {
      if (!current.has(animation)) animations.delete(animation);
    }
  }
  function advanceClock(target) {
    // Fixed ticks let replay restore JavaScript state independently of display refresh rate.
    while ((frameIndex + 1) * FRAME_DURATION <= target + 0.000001) {
      tick(++frameIndex * FRAME_DURATION);
      syncAnimations(elapsed);
    }
    elapsed = target;
    syncAnimations(elapsed);
  }
  function advance(milliseconds) {
    const target = elapsed + milliseconds;
    while (
      interactionIndex < interactions.length &&
      interactions[interactionIndex].elapsed <= target
    ) {
      const interaction = interactions[interactionIndex++];
      advanceClock(interaction.elapsed);
      const element = interaction.target.reduce(
        (parent, index) => parent?.children[index],
        document.documentElement,
      );
      if (!element) continue;
      const EventClass =
        interaction.kind === 'keyboard'
          ? KeyboardEvent
          : interaction.kind === 'pointer'
            ? PointerEvent
            : MouseEvent;
      replayingInteraction = true;
      try {
        element.dispatchEvent(new EventClass(interaction.type, interaction.init));
      } finally {
        replayingInteraction = false;
        syncAnimations(elapsed);
      }
    }
    advanceClock(target);
  }
  function recordInteraction(event) {
    if (replayingInteraction || !event.isTrusted) return;
    if (!ready || capturing) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === 'Escape') {
      if (event.type === 'keydown') emit('escape');
      return;
    }
    const target = [];
    let element = event.target;
    while (element && element !== document.documentElement) {
      const parent = element.parentElement;
      if (!parent) return;
      target.unshift(Array.prototype.indexOf.call(parent.children, element));
      element = parent;
    }
    if (!element) return;
    // A new gesture after rewind branches the session; discard the abandoned future.
    interactions.length = interactionIndex;
    const init = {};
    for (const property of [
      'bubbles',
      'cancelable',
      'composed',
      'clientX',
      'clientY',
      'screenX',
      'screenY',
      'button',
      'buttons',
      'detail',
      'ctrlKey',
      'shiftKey',
      'altKey',
      'metaKey',
      'pointerId',
      'pointerType',
      'isPrimary',
      'pressure',
      'tangentialPressure',
      'width',
      'height',
      'tiltX',
      'tiltY',
      'twist',
      'key',
      'code',
      'location',
      'repeat',
      'isComposing',
      'keyCode',
      'charCode',
      'which',
    ]) {
      if (property in event) init[property] = event[property];
    }
    const kind =
      event instanceof KeyboardEvent
        ? 'keyboard'
        : event instanceof PointerEvent
          ? 'pointer'
          : 'mouse';
    interactions.push({ elapsed, type: event.type, target, kind, init });
    interactionIndex++;
    queueMicrotask(() => syncAnimations(elapsed));
  }
  for (const type of [
    'pointerdown',
    'pointerup',
    'pointermove',
    'pointerenter',
    'pointerleave',
    'pointerover',
    'pointerout',
    'pointercancel',
    'mousedown',
    'mouseup',
    'mousemove',
    'mouseenter',
    'mouseleave',
    'mouseover',
    'mouseout',
    'click',
    'dblclick',
    'contextmenu',
    'keydown',
    'keyup',
  ])
    addEventListener(type, recordInteraction, { capture: true, passive: false });
  // Replayed gestures have no physical pointer to capture; their recorded targets route events.
  for (const method of ['setPointerCapture', 'releasePointerCapture']) {
    const nativeMethod = Element.prototype[method];
    Element.prototype[method] = function (pointerId) {
      if (!replayingInteraction) return nativeMethod.call(this, pointerId);
    };
  }
  async function restore() {
    const target = playback?.elapsed ?? 0;
    advance(0);
    while (elapsed < target) {
      advance(Math.min(REPLAY_BATCH_SIZE * FRAME_DURATION, target - elapsed));
      if (elapsed < target) await new Promise(nativeRaf);
    }
  }
  function state() {
    emit('state', { paused, elapsed });
  }
  function loop(now) {
    if (ready && !paused) advance(Math.min(50, now - previous));
    previous = now;
    if (ready && now - lastReport > 200) {
      state();
      lastReport = now;
    }
    nativeRaf(loop);
  }

  async function capture() {
    paused = true;
    state();
    await new Promise(nativeRaf);
    await document.fonts.ready;
    const root = document.querySelector('.r');
    const elements = [...document.querySelectorAll('.r p')];
    if (!root || elements.length !== 1024)
      throw new Error('This renderer needs a different frame exporter.');
    const bounds = root.getBoundingClientRect();
    const scale = 10;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bounds.width * scale);
    canvas.height = Math.round(bounds.height * scale);
    const context = canvas.getContext('2d');
    context.scale(scale, scale);
    context.fillStyle = getComputedStyle(root).backgroundColor;
    context.fillRect(0, 0, bounds.width, bounds.height);
    const snapshot = root.cloneNode(true);
    const frozenProperties = [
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
    function freezeStyle(element, target) {
      const style = getComputedStyle(element);
      for (const property of frozenProperties)
        target.style.setProperty(property, style.getPropertyValue(property));
      target.style.setProperty('animation', 'none', 'important');
      target.style.setProperty('transition', 'none', 'important');
      return style;
    }
    freezeStyle(root, snapshot);
    const targets = snapshot.querySelectorAll('p');
    const cells = [];
    for (let index = 0; index < elements.length; index++) {
      const style = freezeStyle(elements[index], targets[index]);
      cells.push({ text: elements[index].textContent, font: style.font, color: style.color });
    }
    const wrapper = document.createElement('div');
    wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    for (const style of document.querySelectorAll('style')) wrapper.append(style.cloneNode(true));
    wrapper.append(snapshot);
    const serialized = new XMLSerializer().serializeToString(wrapper);
    const image = new Image();
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${bounds.width}" height="${bounds.height}" viewBox="0 0 ${bounds.width} ${bounds.height}"><foreignObject width="${bounds.width}" height="${bounds.height}">${serialized}</foreignObject></svg>`;
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
    await image.decode();
    context.drawImage(image, 0, 0, bounds.width, bounds.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The frame could not be exported.');
    const bytes = await blob.arrayBuffer();
    const recipe = {
      exporter: 'dom-snapshot-v1',
      elapsed,
      width: bounds.width,
      height: bounds.height,
      background: getComputedStyle(root).backgroundColor,
      cells,
    };
    parent.postMessage(
      {
        channel,
        type: 'capture',
        bytes,
        width: canvas.width,
        height: canvas.height,
        capturedAt: new Date().toISOString(),
        elapsed,
        recipe,
      },
      '*',
      [bytes],
    );
    canvas.width = canvas.height = 0;
  }
  addEventListener('message', (event) => {
    if (event.source !== parent || event.data?.channel !== channel || !ready) return;
    if (event.data.type === 'pause') paused = true;
    if (event.data.type === 'play') paused = false;
    if (event.data.type === 'step') {
      paused = true;
      advance(STEP_DURATION);
    }
    if (event.data.type === 'back') {
      paused = true;
      emit('rewind', {
        playback: { elapsed: Math.max(0, elapsed - STEP_DURATION), epoch, random, interactions },
      });
    }
    if (event.data.type === 'capture' && !capturing) {
      capturing = true;
      capture()
        .catch((error) => emit('error', { message: error.message }))
        .finally(() => {
          capturing = false;
        });
    }
    state();
  });
  addEventListener('DOMContentLoaded', async () => {
    await document.fonts.ready;
    syncAnimations(0);
    await restore();
    previous = nativeNow();
    ready = true;
    emit('ready', { restored: playback !== null });
    state();
  });
  nativeRaf(loop);
})();
