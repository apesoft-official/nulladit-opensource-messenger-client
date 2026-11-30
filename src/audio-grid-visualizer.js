const CAPTURE_OPTIONS = Object.freeze({
  video: true,
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
  systemAudio: 'include',
  selfBrowserSurface: 'exclude',
  surfaceSwitching: 'exclude',
});

/**
 * Optional, local-only login-screen visualizer.
 * The browser requires a user gesture and a screen/tab share choice. Only the
 * selected audio track is read; video is stopped immediately and never used.
 */
export function attachLocalAudioGridVisualizer({ root, canvas, button, status }) {
  if (!root || !canvas || !button || !status) return () => {};

  const context2d = canvas.getContext('2d', { alpha: true });
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let stream = null;
  let audioContext = null;
  let source = null;
  let analyser = null;
  let animationFrame = 0;
  let stopped = false;
  const handlePageHide = () => stop();

  function clearCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (context2d && rect.width && rect.height) {
      context2d.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function resizeCanvas() {
    if (!context2d) return null;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * ratio));
    const height = Math.max(1, Math.round(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context2d.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { width: rect.width, height: rect.height };
  }

  function stop(message = 'Visualizer off. No audio is stored or sent.') {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(animationFrame);
    if (source) source.disconnect();
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }
    if (audioContext && audioContext.state !== 'closed') {
      void audioContext.close();
    }
    source = null;
    analyser = null;
    stream = null;
    audioContext = null;
    clearCanvas();
    button.textContent = 'Enable local audio visualizer';
    button.setAttribute('aria-pressed', 'false');
    status.textContent = message;
  }

  function draw() {
    if (stopped || !analyser || !context2d) return;
    const size = resizeCanvas();
    if (!size) return;
    const bins = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(bins);
    context2d.clearRect(0, 0, size.width, size.height);

    // Low-opacity cell shifts create the pixel-grid effect. Audio magnitudes
    // stay in this function and are never exposed to storage or network APIs.
    const cell = 24;
    const columns = Math.max(1, Math.ceil(size.width / cell));
    const rows = Math.max(1, Math.ceil(size.height / cell));
    for (let column = 0; column < columns; column += 1) {
      const binIndex = Math.min(bins.length - 1,
        Math.floor((column / columns) * bins.length));
      const magnitude = (bins[binIndex] || 0) / 255;
      if (magnitude < 0.025) continue;
      const shift = Math.round(magnitude * 5);
      const row = (column * 7 + Math.floor(magnitude * 19)) % rows;
      const x = column * cell;
      const y = row * cell;
      context2d.fillStyle = `rgba(196, 0, 0, ${0.05 + magnitude * 0.19})`;
      context2d.fillRect(x + shift, y, cell - 2, 2);
      context2d.fillStyle = `rgba(0, 184, 169, ${0.035 + magnitude * 0.12})`;
      context2d.fillRect(x - shift, y + 4, cell - 2, 1);
    }
    animationFrame = requestAnimationFrame(draw);
  }

  async function enable() {
    if (motionPreference.matches) {
      stopped = true;
      status.textContent = 'Visualizer remains off because reduced motion is enabled.';
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      stopped = true;
      status.textContent = 'This browser does not support permission-based system-audio capture.';
      return;
    }

    button.disabled = true;
    status.textContent = 'Choose a screen or tab and explicitly include audio in the browser share prompt.';
    try {
      const granted = await navigator.mediaDevices.getDisplayMedia(CAPTURE_OPTIONS);
      if (stopped) {
        for (const track of granted.getTracks()) track.stop();
        return;
      }
      stream = granted;
      const audioTrack = stream.getAudioTracks()[0];
      for (const track of stream.getVideoTracks()) track.stop();
      if (!audioTrack || audioTrack.readyState !== 'live') {
        stop('No audio track was shared. The visualizer is off; no audio was stored or sent.');
        return;
      }

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        stop('Web Audio is unavailable in this browser. The visualizer is off.');
        return;
      }
      audioContext = new AudioContextClass();
      await audioContext.resume();
      if (stopped) return;
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 128;
      source = audioContext.createMediaStreamSource(new MediaStream([audioTrack]));
      // Intentionally connect only to the analyser, never to audioContext.destination.
      source.connect(analyser);
      audioTrack.onended = () => stop('Audio sharing ended. The visualizer is off.');
      stopped = false;
      button.textContent = 'Stop local audio visualizer';
      button.setAttribute('aria-pressed', 'true');
      status.textContent = 'On for this page only. Audio is analyzed locally, not recorded or sent.';
      animationFrame = requestAnimationFrame(draw);
    } catch (error) {
      stop(error?.name === 'NotAllowedError'
        ? 'Audio sharing was not approved. The visualizer is off.'
        : 'Audio sharing is unavailable. The visualizer is off.');
    } finally {
      button.disabled = false;
    }
  }

  function toggle() {
    if (stopped) {
      stopped = false;
      void enable();
    } else {
      stop();
    }
  }
  button.addEventListener('click', toggle);
  window.addEventListener('pagehide', handlePageHide);
  const observer = new ResizeObserver(resizeCanvas);
  observer.observe(root);

  // Initially off. Use an explicit initial state separate from stop()'s teardown.
  stopped = true;
  button.setAttribute('aria-pressed', 'false');
  return () => {
    observer.disconnect();
    button.removeEventListener('click', toggle);
    window.removeEventListener('pagehide', handlePageHide);
    stop();
  };
}
