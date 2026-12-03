import test from 'node:test';
import assert from 'node:assert/strict';
import { attachLocalAudioGridVisualizer } from '../src/audio-grid-visualizer.js';
import { getSwcPlayer } from '../src/swc-player.js';

test('recovers when the incoming SWC track fails during a crossfade', async t => {
  const decks = [];
  const gains = [];
  class Deck extends EventTarget {
    duration = 12;
    currentTime = 0;
    readyState = 4;
    paused = true;
    constructor() {
      super();
      decks.push(this);
    }
    hasAttribute() { return Boolean(this.src); }
    async play() { this.paused = false; }
    pause() { this.paused = true; }
  }
  const connect = () => {};
  class AudioContext {
    currentTime = 0;
    createAnalyser() { return { connect }; }
    createMediaElementSource() { return { connect }; }
    createGain() {
      const gain = {
        value: 0,
        cancelScheduledValues() {},
        setTargetAtTime(value) { this.value = value; },
      };
      gains.push(gain);
      return { connect, gain };
    }
    async resume() {}
  }
  const globals = { Audio: Deck, window: { AudioContext, addEventListener() {} } };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true, json: async () => ['1.mp3', '2.mp3', '3.mp3'],
  }));
  const player = getSwcPlayer();
  let state;
  player.bind(value => { state = value; });
  await new Promise(resolve => setImmediate(resolve));
  await player.play();
  decks[0].currentTime = 9;
  decks[0].dispatchEvent(new Event('timeupdate'));
  await Promise.resolve();
  assert.equal(decks[1].paused, false);
  decks[0].currentTime = 10;
  decks[0].dispatchEvent(new Event('timeupdate'));
  assert.ok(gains[1].value < 1);
  assert.ok(gains[2].value > 0);
  decks[1].pause();
  decks[1].dispatchEvent(new Event('error'));
  assert.equal(gains[1].value, 1);
  assert.equal(gains[2].value, 0);
  assert.equal(decks[0].paused, false);

  decks[0].pause();
  decks[0].dispatchEvent(new Event('ended'));
  decks[0].dispatchEvent(new Event('error'));
  await Promise.resolve();
  assert.equal(decks[0].src, '/music/swc/3.mp3');
  assert.equal(decks[0].paused, false);
  assert.equal(state.playing, true);
});

test('draws simulated beat motion when the soundtrack is idle', async () => {
  let clock = 0;
  let frame = null;
  let nextFrameId = 0;
  let fillCount = 0;
  let strokeCount = 0;
  let pathPointCount = 0;
  const gradientStops = [];
  const descriptors = new Map();
  for (const key of ['window', 'ResizeObserver', 'requestAnimationFrame',
    'cancelAnimationFrame', 'performance']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  Object.defineProperty(globalThis, 'performance', {
    configurable: true, value: { now: () => clock },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true, value: {
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    },
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true, value: class {
      observe() {}
      disconnect() {}
    },
  });
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true, value: callback => {
      frame = callback;
      nextFrameId += 1;
      return nextFrameId;
    },
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {
    configurable: true, value: () => { frame = null; },
  });

  const context = {
    clearRect() {},
    setTransform() {},
    fillRect() { fillCount += 1; },
    beginPath() {},
    moveTo() {},
    lineTo() { pathPointCount += 1; },
    stroke() { strokeCount += 1; },
    createLinearGradient() {
      return { addColorStop(position, color) { gradientStops.push([position, color]); } };
    },
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    getBoundingClientRect: () => ({ width: 240, height: 120 }),
  };
  let grid;
  try {
    grid = attachLocalAudioGridVisualizer({ root: {}, canvas });
    assert.equal(typeof frame, 'function', 'animation should start without permission');

    clock = 520;
    frame();
    assert.ok(fillCount > 0, 'the default simulated beat should draw grid waves');
    assert.ok(strokeCount >= 15, 'horizontal rows and vertical columns should both be redrawn');
    assert.ok(pathPointCount > strokeCount, 'both grid directions should bend into multi-point waves');
    assert.deepEqual(gradientStops.map(([, color]) => color), [
      '#00b8a9', '#62a39b', '#c26c69', '#c40000',
    ], 'the grid should use a continuous teal-to-red gradient');

    grid.cleanup();
    assert.equal(frame, null);
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('draws the supplied analyser and settles during quiet pauses', async () => {
  const descriptors = new Map();
  for (const key of ['window', 'ResizeObserver', 'requestAnimationFrame',
    'cancelAnimationFrame', 'performance']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  let frameId = 0;
  let frameCallback = null;
  let clock = 500;
  let audioLevel = 96;
  const strokeWidths = [];
  const pillarHeights = [];
  const pillarTops = [];
  const gridCoordinates = [];
  const horizontalWobbles = [];
  let pathStart = null;
  const analyser = { frequencyBinCount: 64, getByteFrequencyData(data) { data.fill(audioLevel); } };
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } });
  Object.defineProperty(globalThis, 'window', {
    configurable: true, value: { devicePixelRatio: 1,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) },
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true, value: class { observe() {} disconnect() {} },
  });
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true, value: callback => { frameCallback = callback; return ++frameId; },
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, value() {} });

  const makeView = () => {
    const drawingContext = {
      clearRect() {},
      setTransform() {},
      beginPath() {},
      moveTo(x, y) { pathStart = [x, y]; gridCoordinates.push([x, y]); },
      lineTo(x, y) {
        gridCoordinates.push([x, y]);
        if (pathStart?.[0] === 0 && x > 0) {
          horizontalWobbles.push(Math.abs(y - pathStart[1]));
        }
      },
      stroke() { strokeWidths.push(this.lineWidth); },
      fillRect(x, y, width, height) {
        if (height === 5) { pillarHeights.push(154 - y); pillarTops.push(y); }
      },
    };
    const canvas = {
      getContext: () => drawingContext,
      getBoundingClientRect: () => ({ width: 300, height: 160 }),
    };
    return attachLocalAudioGridVisualizer({ root: {}, canvas });
  };

  const grid = makeView();
  try {
    grid.setAnalyser(analyser);
    clock += 100;
    frameCallback?.();
    assert.ok(Math.max(...strokeWidths) > 1,
      'detected beat hits should increase the drawn grid-line stroke');
    const horizontalLineWobble = Math.max(...horizontalWobbles);
    assert.ok(horizontalLineWobble > 3.5,
      'dampened beat response should still visibly displace the drawn grid lines');
    assert.ok(Math.max(...pillarHeights) > 10,
      'responsive spectrum pillars should rise several segments on shared audio');
    audioLevel = 255;
    clock += 100;
    pillarHeights.length = 0;
    pillarTops.length = 0;
    frameCallback?.();
    assert.ok(Math.min(...pillarTops) <= 8,
      'very loud music should still be able to drive dampened spectrum pillars to the top');
    audioLevel = 0;
    for (let quietFrame = 0; quietFrame < 10; quietFrame += 1) {
      clock += 100;
      gridCoordinates.length = 0;
      horizontalWobbles.length = 0;
      pillarHeights.length = 0;
      pillarTops.length = 0;
      frameCallback?.();
    }
    const quietGridWobble = Math.max(...horizontalWobbles);
    assert.ok(quietGridWobble < 1,
      'grid lines should settle into a calm, straight grid during an audio pause');
    assert.equal(pillarHeights.length, 0,
      'spectrum pillars should drop out during an audio pause');

  } finally {
    grid.cleanup();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
