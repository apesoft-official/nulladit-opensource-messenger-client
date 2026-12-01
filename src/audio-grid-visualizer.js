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
 * Local login-screen grid. A simulated beat animates by default without opening
 * a microphone, display-capture prompt, or other audio input. True audio
 * response is opt-in and analyzes only the shared tab/system audio in memory.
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
  let destroyed = false;
  let beatPeriod = 520;
  let lastBeat = performance.now() - beatPeriod;
  let beatStrength = 0.65;

  function clearCanvas() {
    if (!context2d) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width && rect.height) context2d.clearRect(0, 0, rect.width, rect.height);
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

  function stopAudio(message) {
    if (source) source.disconnect();
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }
    if (audioContext && audioContext.state !== 'closed') void audioContext.close();
    source = null;
    analyser = null;
    stream = null;
    audioContext = null;
    button.textContent = 'Enable music response (optional)';
    button.setAttribute('aria-pressed', 'false');
    if (message) status.textContent = message;
  }

  function draw() {
    if (destroyed || motionPreference.matches || !context2d) return;
    const size = resizeCanvas();
    if (!size) return;
    const now = performance.now();
    let bins = null;
    if (analyser) {
      bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
    } else if (now - lastBeat >= beatPeriod) {
      lastBeat = now;
      beatPeriod = 360 + Math.random() * 480;
      beatStrength = 0.35 + Math.random() * 0.65;
    }

    context2d.clearRect(0, 0, size.width, size.height);
    const cell = 24;
    const columns = Math.max(1, Math.ceil(size.width / cell));
    const rows = Math.max(1, Math.ceil(size.height / cell));
    const beatAge = (now - lastBeat) / beatPeriod;
    const decay = Math.exp(-Math.max(0, beatAge) * 4.2);

    for (let column = 0; column < columns; column += 1) {
      const wave = (Math.sin(column * 0.54 - beatAge * Math.PI * 2) + 1) / 2;
      const magnitude = bins
        ? (bins[Math.min(bins.length - 1,
            Math.floor((column / columns) * bins.length))] || 0) / 255
        : decay * beatStrength * (0.18 + wave * 0.82);
      if (magnitude < 0.018) continue;
      const shift = Math.round(magnitude * 7);
      const row = (column * 7 + Math.floor(wave * 13)) % rows;
      const x = column * cell;
      const y = row * cell;
      context2d.fillStyle = `rgba(196, 0, 0, ${0.04 + magnitude * 0.18})`;
      context2d.fillRect(x + shift, y, cell - 2, 2);
      context2d.fillStyle = `rgba(0, 184, 169, ${0.03 + magnitude * 0.13})`;
      context2d.fillRect(x - shift, y + 4, cell - 2, 1);
    }
    animationFrame = requestAnimationFrame(draw);
  }

  async function enableAudioResponse() {
    if (motionPreference.matches) {
      status.textContent = 'Reduced motion is enabled, so the grid stays still. No audio is captured.';
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      status.textContent = 'The simulated beat animation remains on. This browser cannot share system audio.';
      return;
    }

    button.disabled = true;
    status.textContent = 'Choose a tab or screen and include audio in the browser prompt. Audio stays on this device.';
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(CAPTURE_OPTIONS);
      const audioTrack = stream.getAudioTracks()[0];
      for (const track of stream.getVideoTracks()) track.stop();
      if (!audioTrack || audioTrack.readyState !== 'live') {
        stopAudio('No audio was shared. The simulated beat animation continues; nothing is being captured.');
        return;
      }

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        stopAudio('Web Audio is unavailable. The simulated beat animation continues.');
        return;
      }
      audioContext = new AudioContextClass();
      await audioContext.resume();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 128;
      source = audioContext.createMediaStreamSource(new MediaStream([audioTrack]));
      source.connect(analyser);
      audioTrack.onended = () => stopAudio(
        'Audio sharing ended. Simulated beat motion continues; no audio is being captured.'
      );
      button.textContent = 'Stop music response';
      button.setAttribute('aria-pressed', 'true');
      status.textContent = 'Responding to shared audio locally. Audio is not recorded or sent.';
    } catch (error) {
      stopAudio(error?.name === 'NotAllowedError'
        ? 'Audio was not shared. Simulated beat motion continues; no audio is being captured.'
        : 'Audio sharing is unavailable. Simulated beat motion continues.');
    } finally {
      button.disabled = false;
    }
  }

  button.addEventListener('click', () => {
    if (analyser) {
      stopAudio('Music response stopped. Simulated beat motion continues; no audio is being captured.');
      return;
    }
    void enableAudioResponse();
  });
  const observer = new ResizeObserver(resizeCanvas);
  observer.observe(root);
  button.textContent = 'Enable music response (optional)';
  button.setAttribute('aria-pressed', 'false');

  if (motionPreference.matches) {
    status.textContent = 'Reduced motion is enabled, so the grid stays still. No audio is captured.';
  } else {
    status.textContent = 'Simulated beat motion is on. No audio is captured. Share tab or system audio to respond to music.';
    animationFrame = requestAnimationFrame(draw);
  }

  return () => {
    destroyed = true;
    cancelAnimationFrame(animationFrame);
    observer.disconnect();
    stopAudio();
    clearCanvas();
  };
}
