import test from 'node:test';
import assert from 'node:assert/strict';
import { attachLocalAudioGridVisualizer } from '../src/audio-grid-visualizer.js';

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
