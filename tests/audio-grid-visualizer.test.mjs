import test from 'node:test';
import assert from 'node:assert/strict';
import { attachLocalAudioGridVisualizer } from '../src/audio-grid-visualizer.js';

test('shows simulated beat motion without requesting audio permission; denial keeps it moving', async () => {
  let clock = 0;
  let frame = null;
  let permissionRequests = 0;
  let nextFrameId = 0;
  let fillCount = 0;
  let strokeCount = 0;
  let pathPointCount = 0;
  const gradientStops = [];
  const descriptors = new Map();
  for (const key of ['window', 'navigator', 'ResizeObserver', 'requestAnimationFrame',
    'cancelAnimationFrame', 'performance', 'MediaStream']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  Object.defineProperty(globalThis, 'performance', {
    configurable: true, value: { now: () => clock },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true, value: {
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: false }),
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: {
      mediaDevices: {
        async getDisplayMedia() {
          permissionRequests += 1;
          throw Object.assign(new Error('declined'), { name: 'NotAllowedError' });
        },
      },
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
  const handlers = {};
  const button = {
    disabled: false,
    textContent: '',
    attributes: {},
    addEventListener(name, callback) { handlers[name] = callback; },
    setAttribute(name, value) { this.attributes[name] = value; },
  };
  const status = { textContent: '' };
  const root = {};
  let cleanup;
  try {
    cleanup = attachLocalAudioGridVisualizer({ root, canvas, button, status });
    assert.match(status.textContent, /Simulated beat motion is on/);
    assert.equal(permissionRequests, 0, 'mounting the login view must not ask to share audio');
    assert.equal(typeof frame, 'function', 'animation should start without permission');

    clock = 520;
    frame();
    assert.ok(fillCount > 0, 'the default simulated beat should draw grid waves');
    assert.ok(strokeCount >= 15, 'horizontal rows and vertical columns should both be redrawn');
    assert.ok(pathPointCount > strokeCount, 'both grid directions should bend into multi-point waves');
    assert.deepEqual(gradientStops.map(([, color]) => color), [
      '#00b8a9', '#62a39b', '#c26c69', '#c40000',
    ], 'the grid should use a continuous teal-to-red gradient');

    handlers.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(permissionRequests, 1, 'audio sharing is requested only after a click');
    assert.match(status.textContent, /Simulated beat motion continues/);
    assert.equal(typeof frame, 'function', 'declining audio must leave simulated motion running');
  } finally {
    cleanup?.();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
