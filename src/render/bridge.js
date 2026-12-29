(() => {
  const channel = '__TERRAFORM_CHANNEL__';
  const playback = __TERRAFORM_PLAYBACK__;
  const history = __TERRAFORM_HISTORY__;
  const FRAME_DURATION = 1000 / 60;
  const STEP_DURATION = 100;
  const FINE_STEP_DURATION = 50;
  const REPLAY_TIME_BUDGET_MS = 16;
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const nativeNow = performance.now.bind(performance);
  const nativeTimeout = window.setTimeout.bind(window);
  const epoch = playback?.epoch ?? Date.now();
  const nativeRandom = Math.random;
  const random = playback?.random ?? [];
  let randomIndex = 0;
  const interactions = playback?.interactions ?? [];
  let interactionIndex = 0;
  let replayingInteraction = false;
  let capturing = false;
  let seeking = false;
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
  function advanceTimeline(milliseconds) {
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
  function advance(milliseconds) {
    const target = elapsed + milliseconds;
    let boundary = (Math.floor((elapsed + 0.001) / STEP_DURATION) + 1) * STEP_DURATION;
    while (boundary <= target + 0.001) {
      advanceTimeline(boundary - elapsed);
      if (boundary >= (playback?.elapsed ?? 0) - history.duration) history.remember(elapsed);
      boundary += STEP_DURATION;
    }
    if (elapsed < target) advanceTimeline(target - elapsed);
  }
  function seek(target, resume) {
    paused = true;
    seeking = true;
    emit('rewind', { playback: { elapsed: target, epoch, random, interactions, resume } });
  }
  function recordInteraction(event) {
    if (replayingInteraction || !event.isTrusted) return;
    if (event.key === 'Escape') {
      if (event.type === 'keydown') emit('escape');
      return;
    }
    if (!ready || capturing || history.selected) {
      event.preventDefault();
      event.stopImmediatePropagation();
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
    let batchStarted = nativeNow();
    const target = playback?.elapsed ?? 0;
    advanceTimeline(0);
    while (elapsed < target) {
      advance(Math.min(STEP_DURATION, target - elapsed));
      if (elapsed < target && nativeNow() - batchStarted >= REPLAY_TIME_BUDGET_MS) {
        await new Promise((resolve) => nativeTimeout(resolve, 0));
        batchStarted = nativeNow();
      }
    }
  }
  function state() {
    emit('state', {
      paused,
      elapsed: history.selected?.elapsed ?? elapsed,
      cached: Boolean(history.selected),
      seeking,
      history: history.stats(),
    });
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
    const frame = history.selected ?? history.snapshot(elapsed);
    if (!frame) throw new Error('This renderer needs a different frame exporter.');
    const snapshot = history.materialize(frame);
    const scale = 10;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(frame.width * scale);
    canvas.height = Math.round(frame.height * scale);
    const context = canvas.getContext('2d');
    context.scale(scale, scale);
    context.fillStyle = frame.background;
    context.fillRect(0, 0, frame.width, frame.height);
    const cells = [...snapshot.querySelectorAll('p')].map((cell) => ({
      text: cell.textContent,
      font: cell.style.font,
      color: cell.style.color,
    }));
    const wrapper = document.createElement('div');
    wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    const style = document.createElement('style');
    style.textContent = frame.styles;
    wrapper.append(style);
    wrapper.append(snapshot);
    const serialized = new XMLSerializer().serializeToString(wrapper);
    const image = new Image();
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}"><foreignObject width="${frame.width}" height="${frame.height}">${serialized}</foreignObject></svg>`;
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
    await image.decode();
    context.drawImage(image, 0, 0, frame.width, frame.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The frame could not be exported.');
    const bytes = await blob.arrayBuffer();
    const recipe = {
      exporter: 'dom-snapshot-v1',
      elapsed: frame.elapsed,
      width: frame.width,
      height: frame.height,
      background: frame.background,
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
        elapsed: frame.elapsed,
        recipe,
      },
      '*',
      [bytes],
    );
    canvas.width = canvas.height = 0;
  }
  addEventListener('message', (event) => {
    if (event.source !== parent || event.data?.channel !== channel || !ready) return;
    seeking = false;
    if (event.data.type === 'pause') {
      paused = true;
      history.remember(elapsed);
    }
    if (event.data.type === 'play') {
      if (history.selected) seek(history.selected.elapsed, 'play');
      else {
        history.remember(elapsed);
        paused = false;
      }
    }
    const stepDurations = {
      step: STEP_DURATION,
      back: -STEP_DURATION,
      'step-fine': FINE_STEP_DURATION,
      'back-fine': -FINE_STEP_DURATION,
    };
    const stepDuration = stepDurations[event.data.type];
    if (typeof stepDuration === 'number') {
      paused = true;
      const time = history.selected?.elapsed ?? elapsed;
      const target = Math.max(0, time + stepDuration);
      history.remember(elapsed);
      const cached =
        history.at(target) ??
        (event.data.type === 'back' && !history.selected ? history.previous(time) : null);
      if (Math.abs(target - elapsed) < 0.001) history.clearView();
      else if (cached) history.show(cached);
      else if (target > elapsed) {
        history.clearView();
        advance(target - elapsed);
        history.remember(elapsed);
      } else seek(target);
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
  let startupError = null;
  addEventListener('error', (event) => {
    if (!ready) startupError = event.error || new Error(event.message);
  });
  addEventListener('DOMContentLoaded', async () => {
    try {
      await document.fonts.ready;
      if (startupError) throw startupError;
      syncAnimations(0);
      await restore();
      if (startupError) throw startupError;
      await new Promise(nativeRaf);
      history.remember(elapsed);
      previous = nativeNow();
      ready = true;
      emit('ready', { restored: playback !== null, elapsed, resume: playback?.resume });
      state();
    } catch {
      emit('load-error');
    }
  });
  nativeRaf(loop);
})();
