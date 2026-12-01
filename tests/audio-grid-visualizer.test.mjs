import test from 'node:test';
import assert from 'node:assert/strict';
import { attachLocalAudioGridVisualizer, stopLocalAudioGridResponse } from '../src/audio-grid-visualizer.js';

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

    cleanup();
    let resolveCapture;
    navigator.mediaDevices.getDisplayMedia = () => new Promise(resolve => { resolveCapture = resolve; });
    const pendingHandlers = {};
    const pendingButton = {
      disabled: false,
      textContent: '',
      attributes: {},
      addEventListener(name, callback) { pendingHandlers[name] = callback; },
      setAttribute(name, value) { this.attributes[name] = value; },
    };
    cleanup = attachLocalAudioGridVisualizer({ root, canvas, button: pendingButton, status });
    pendingHandlers.click();
    let stoppedTracks = 0;
    const audioTrack = { readyState: 'live', stop() { stoppedTracks += 1; } };
    stopLocalAudioGridResponse();
    resolveCapture({
      getAudioTracks: () => [audioTrack],
      getVideoTracks: () => [],
      getTracks: () => [audioTrack],
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(stoppedTracks, 1, 'a late permission result after logout must stop its audio track');
    assert.equal(pendingButton.attributes['aria-pressed'], 'false');
  } finally {
    cleanup?.();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('keeps explicitly shared audio local and active across view changes until stopped', async () => {
  const descriptors = new Map();
  for (const key of ['window', 'navigator', 'ResizeObserver', 'requestAnimationFrame',
    'cancelAnimationFrame', 'performance', 'MediaStream']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  let frameId = 0;
  let frameCallback = null;
  let clock = 500;
  let stopCount = 0;
  let closeCount = 0;
  let audioLevel = 96;
  const listeners = [];
  const strokeWidths = [];
  const pillarHeights = [];
  const pillarTops = [];
  const gridCoordinates = [];
  const horizontalWobbles = [];
  let pathStart = null;
  const track = { readyState: 'live', stop() { stopCount += 1; this.readyState = 'ended'; }, onended: null };
  const stream = { getAudioTracks: () => [track], getVideoTracks: () => [], getTracks: () => [track] };
  class AudioContextMock {
    state = 'running';
    sampleRate = 48000;
    async resume() {}
    createAnalyser() {
      return { frequencyBinCount: 64, fftSize: 0, getByteFrequencyData(data) { data.fill(audioLevel); } };
    }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    async close() { closeCount += 1; this.state = 'closed'; }
  }
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } });
  Object.defineProperty(globalThis, 'window', {
    configurable: true, value: { devicePixelRatio: 1, AudioContext: AudioContextMock,
      matchMedia: () => ({ matches: false }) },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { mediaDevices: { async getDisplayMedia() { return stream; } } },
  });
  Object.defineProperty(globalThis, 'MediaStream', {
    configurable: true, value: class { constructor(tracks) { this.tracks = tracks; } },
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true, value: class { observe() {} disconnect() {} },
  });
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true, value: callback => { frameCallback = callback; return ++frameId; },
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, value() {} });

  const makeView = () => {
    const handlers = {};
    const button = {
      textContent: '', disabled: false, addEventListener(name, fn) { handlers[name] = fn; },
      setAttribute() {},
    };
    const status = { textContent: '' };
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
    const root = {};
    const cleanup = attachLocalAudioGridVisualizer({
      root, canvas, button, status, simulateWhenIdle: false,
    });
    return { cleanup, button, status, click: handlers.click };
  };

  try {
    const login = makeView();
    await login.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(login.status.textContent, /Responding to shared audio locally/);
    clock += 100;
    frameCallback?.();
    assert.match(login.status.textContent, /settle during quiet pauses/);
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
    assert.equal(stopCount, 0);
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
    assert.equal(stopCount, 0);

    login.cleanup();
    const authenticated = makeView();
    assert.equal(authenticated.button.textContent, 'Stop music response');
    assert.match(authenticated.status.textContent, /Audio is not recorded or sent/);
    assert.equal(stopCount, 0, 'changing views must preserve the user-approved stream');

    stopLocalAudioGridResponse();
    assert.equal(stopCount, 1, 'session end explicitly stops the shared track');
    assert.equal(closeCount, 1, 'session end closes the local analyser context');
    assert.equal(authenticated.button.getAttribute?.('aria-pressed') ?? 'false', 'false');
    authenticated.cleanup();
  } finally {
    stopLocalAudioGridResponse();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
