const DIRECTORY = '/music/swc/';
const MUTED_KEY = 'nulladit:swc-muted';
const POSITION_KEY = 'nulladit:swc-position';
const VOLUME = 0.06;
const FADE_SECONDS = 4;

function storage(storageName, key, value) {
  try {
    if (value === undefined) return window[storageName].getItem(key);
    window[storageName].setItem(key, value);
  } catch {
    // The player remains usable with storage disabled.
  }
}

function validName(name) {
  return typeof name === 'string' && /^[^/\\\u0000-\u001f\u007f]+\.mp3$/iu.test(name);
}

function savedPosition() {
  try { return JSON.parse(storage('sessionStorage', POSITION_KEY)); }
  catch { return null; }
}

function createPlayer() {
  const decks = [new Audio(), new Audio()];
  const position = savedPosition();
  let muted = storage('localStorage', MUTED_KEY) === 'true';
  let tracks = [];
  let index = 0;
  let active = 0;
  let playing = false;
  let busy = false;
  let failed = 0;
  let fade = null;
  let fadeAttempted = false;
  let context;
  let analyser;
  let output;
  let gains;
  let update;
  let statusMessage = 'Loading SWC playlist…';

  for (const deck of decks) deck.preload = 'none';

  function sync() {
    update?.({ available: tracks.length > 0, busy, playing, muted, analyser, statusMessage,
      title: tracks[index]?.replace(/\.mp3$/i, '') });
  }

  function rememberPosition() {
    const deck = decks[active];
    if (tracks[index] && deck.readyState > 0) storage('sessionStorage', POSITION_KEY,
      JSON.stringify({ track: tracks[index], time: deck.currentTime }));
  }

  function initializeAudio() {
    if (context) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    context = new AudioContextClass();
    analyser = context.createAnalyser();
    analyser.fftSize = 128;
    output = context.createGain();
    output.gain.value = muted ? 0 : VOLUME;
    analyser.connect(output);
    output.connect(context.destination);
    gains = decks.map((deck, id) => {
      const gain = context.createGain();
      gain.gain.value = id === active ? 1 : 0;
      context.createMediaElementSource(deck).connect(gain);
      gain.connect(analyser);
      return gain;
    });
  }

  function toggleMute() {
    muted = !muted;
    storage('localStorage', MUTED_KEY, String(muted));
    if (output) output.gain.value = muted ? 0 : VOLUME;
    else for (const deck of decks) deck.muted = muted;
    sync();
  }

  function load(deck, track) {
    deck.src = DIRECTORY + encodeURIComponent(tracks[track]);
  }

  function restoreTime(deck) {
    if (position?.track !== tracks[index] || !Number.isFinite(position.time) || position.time <= 0) return;
    deck.currentTime = position.time;
    position.time = 0;
  }

  function stopFade() {
    fade = null;
    if (gains) gains.forEach((gain, id) => {
      gain.gain.cancelScheduledValues(context.currentTime);
      gain.gain.value = id === active ? 1 : 0;
    });
    decks[1 - active].pause();
  }

  async function togglePlay() {
    if (!tracks.length || busy) return;
    if (playing) {
      decks[active].pause();
      stopFade();
      fadeAttempted = false;
      playing = false;
      rememberPosition();
      sync();
      return;
    }
    busy = true;
    statusMessage = '';
    sync();
    try {
      initializeAudio();
      const deck = decks[active];
      if (!output) {
        deck.volume = VOLUME;
        deck.muted = muted;
      }
      if (!deck.hasAttribute('src')) {
        load(deck, index);
        restoreTime(deck);
      }
      await Promise.all([context?.resume(), deck.play()]);
      playing = true;
      failed = 0;
    } catch {
      decks[active].pause();
      statusMessage = 'Could not play this SWC track. Try again.';
      if (tracks.length > 1) {
        index = (index + 1) % tracks.length;
        load(decks[active], index);
      }
    } finally {
      busy = false;
      sync();
    }
  }

  function finishFade() {
    decks[active].pause();
    active = 1 - active;
    index = (index + 1) % tracks.length;
    stopFade();
    fadeAttempted = false;
    failed = 0;
    rememberPosition();
    sync();
  }

  decks.forEach((deck, id) => {
    deck.addEventListener('timeupdate', () => {
      if (id !== active || !playing || tracks.length < 2 || !gains) return;
      const remaining = deck.duration - deck.currentTime;
      if (!fadeAttempted && Number.isFinite(remaining) && deck.duration > FADE_SECONDS * 2 &&
          remaining > 0 && remaining <= FADE_SECONDS) {
        const next = decks[1 - active];
        const transition = { duration: remaining, ready: false };
        fade = transition;
        fadeAttempted = true;
        load(next, (index + 1) % tracks.length);
        void next.play().then(() => {
          if (fade === transition) transition.ready = true;
        }).catch(() => {
          if (fade === transition) stopFade();
        });
      }
      if (fade?.ready) {
        const mix = Math.max(0, Math.min(1, 1 - remaining / fade.duration));
        gains[active].gain.setTargetAtTime(1 - mix, context.currentTime, 0.12);
        gains[1 - active].gain.setTargetAtTime(mix, context.currentTime, 0.12);
      }
    });
    const advance = async (error) => {
      if (id !== active || !playing) return;
      if (fade?.ready) {
        if (!error) finishFade();
        else {
          stopFade();
          playing = false;
          statusMessage = 'The SWC track stopped unexpectedly.';
          sync();
        }
        return;
      }
      stopFade();
      fadeAttempted = false;
      if (!error) failed = 0;
      else if (++failed >= tracks.length) {
        playing = false;
        statusMessage = 'No SWC tracks could be played.';
        sync();
        return;
      }
      index = (index + 1) % tracks.length;
      load(deck, index);
      sync();
      try { await deck.play(); }
      catch (reason) {
        if (reason?.name === 'NotAllowedError') {
          playing = false;
          statusMessage = 'Select Play SWC to continue.';
          sync();
        }
      }
    };
    deck.addEventListener('ended', () => void advance(false));
    deck.addEventListener('error', () => void advance(true));
  });

  window.addEventListener('pagehide', rememberPosition);
  void (async () => {
    try {
      const response = await fetch(DIRECTORY + 'playlist.json', {
        mode: 'same-origin', credentials: 'omit', redirect: 'error',
      });
      if (!response.ok) throw new Error();
      const playlist = await response.json();
      if (!Array.isArray(playlist)) throw new Error();
      tracks = [...new Set(playlist.filter(validName))];
      index = Math.max(0, tracks.indexOf(position?.track));
      statusMessage = tracks.length ? '' : 'SWC soundtrack coming soon.';
    } catch {
      statusMessage = 'SWC playlist unavailable.';
    }
    sync();
  })();

  return {
    bind(render) {
      update = render;
      sync();
      return () => { if (update === render) update = null; };
    },
    togglePlay,
    toggleMute,
  };
}

let player;
export function getSwcPlayer() {
  return player ??= createPlayer();
}
