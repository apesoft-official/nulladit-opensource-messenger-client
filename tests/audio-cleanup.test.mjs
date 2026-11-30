import assert from 'node:assert/strict';
import test from 'node:test';
import { attachLocalAudioGridVisualizer } from '../src/audio-grid-visualizer.js';

test('teardown stops every track from a late grant before processing audio', async t => {
  const window = new EventTarget();
  window.matchMedia = () => ({ matches: false });
  let resolveGrant;
  const pending = new Promise(resolve => { resolveGrant = resolve; });
  for (const [name, value] of Object.entries({
    window, navigator: { mediaDevices: { getDisplayMedia: () => pending } },
    cancelAnimationFrame() {}, ResizeObserver: class { observe() {} disconnect() {} },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  }
  const button = new EventTarget();
  button.setAttribute = () => {};
  const canvas = { getContext: () => null, getBoundingClientRect: () => ({}) };
  const dispose = attachLocalAudioGridVisualizer({ root: {}, canvas, button, status: {} });
  button.dispatchEvent(new Event('click'));
  dispose();
  const tracks = ['audio', 'video'].map(() => ({ stop: t.mock.fn() }));
  resolveGrant({ getTracks: () => tracks });
  await pending;
  assert.deepEqual(tracks.map(track => track.stop.mock.callCount()), [1, 1]);
});
