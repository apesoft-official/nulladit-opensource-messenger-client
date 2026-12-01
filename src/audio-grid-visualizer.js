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
  let previousEnergy = 0;
  let frequencyData = null;
  let smoothedFrequencyData = null;
  let smoothedEnergy = 0;
  let visualPulse = 0;
  let lastDrawTime = performance.now();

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
    frequencyData = null;
    smoothedFrequencyData = null;
    smoothedEnergy = 0;
    previousEnergy = 0;
    button.textContent = 'Enable music response (optional)';
    button.setAttribute('aria-pressed', 'false');
    if (message) status.textContent = message;
  }

  function draw() {
    if (destroyed || motionPreference.matches || !context2d) return;
    const size = resizeCanvas();
    if (!size) return;
    const now = performance.now();
    const deltaMs = Math.min(100, Math.max(0, now - lastDrawTime));
    lastDrawTime = now;
    let energy = 0;
    if (analyser) {
      if (!frequencyData) {
        frequencyData = new Uint8Array(analyser.frequencyBinCount);
        smoothedFrequencyData = new Float32Array(analyser.frequencyBinCount);
      }
      analyser.getByteFrequencyData(frequencyData);
      const limit = Math.min(10, frequencyData.length);
      for (let i = 1; i < limit; i += 1) energy += frequencyData[i] / 255;
      energy /= Math.max(1, limit - 1);
      const rise = energy - previousEnergy;
      if (now - lastBeat > 220 && energy > 0.075 && rise > 0.018) {
        const interval = now - lastBeat;
        lastBeat = now;
        beatPeriod = Math.max(300, Math.min(900, interval));
        beatStrength = Math.min(1, 0.62 + rise * 5.5 + energy * 0.6);
      }
      previousEnergy = energy;
      let smoothEnergy = 0;
      const attack = 1 - Math.exp(-deltaMs / 48);
      const release = 1 - Math.exp(-deltaMs / 145);
      for (let i = 0; i < frequencyData.length; i += 1) {
        const value = frequencyData[i] / 255;
        const easing = value > smoothedFrequencyData[i] ? attack : release;
        smoothedFrequencyData[i] += (value - smoothedFrequencyData[i]) * easing;
        if (i > 0 && i < limit) smoothEnergy += smoothedFrequencyData[i];
      }
      smoothedEnergy = smoothEnergy / Math.max(1, limit - 1);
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
    const pulseTarget = Math.exp(-Math.max(0, now - lastBeat) / 250) * beatStrength;
    const pulseTime = pulseTarget > visualPulse ? 72 : 220;
    visualPulse += (pulseTarget - visualPulse) * (1 - Math.exp(-deltaMs / pulseTime));
    const pulse = Math.max(0, visualPulse);
    const decay = Math.exp(-Math.max(0, now - lastBeat) / 300);
    const animationTime = now / 1000;

    // Broad expanding teal rings make every beat read clearly across the page.
    if (pulse > 0.015 && typeof context2d.save === 'function' &&
        typeof context2d.createRadialGradient === 'function') {
      const centerX = size.width * 0.5;
      const centerY = size.height * 0.5;
      const reach = Math.hypot(size.width, size.height) * 0.58;
      context2d.save();
      context2d.globalCompositeOperation = 'screen';
      const wash = context2d.createRadialGradient(centerX, centerY, 0, centerX, centerY, reach * 0.82);
      wash.addColorStop(0, `rgba(0, 184, 169, ${0.15 * pulse})`);
      wash.addColorStop(0.48, `rgba(0, 184, 169, ${0.075 * pulse})`);
      wash.addColorStop(1, 'rgba(0, 184, 169, 0)');
      context2d.fillStyle = wash;
      context2d.fillRect(0, 0, size.width, size.height);
      for (let ring = 0; ring < 3; ring += 1) {
        const progress = (beatAge * 0.9 + ring / 3) % 1;
        const radius = progress * reach;
        const fade = pulse * (1 - progress) * (0.34 - ring * 0.055);
        context2d.beginPath();
        context2d.arc(centerX, centerY, radius, 0, Math.PI * 2);
        context2d.lineWidth = 2 + pulse * 5 * (1 - progress);
        context2d.strokeStyle = `rgba(0, 184, 169, ${fade})`;
        context2d.shadowColor = '#00b8a9';
        context2d.shadowBlur = 18 * pulse;
        context2d.stroke();
      }
      context2d.shadowBlur = 0;
      context2d.restore();
    }

    if (typeof context2d.beginPath === 'function' &&
        typeof context2d.lineTo === 'function' && typeof context2d.stroke === 'function') {
      const sampleEnergy = (index, count, phase) => analyser
        ? smoothedFrequencyData[Math.min(smoothedFrequencyData.length - 1,
            Math.floor(index / Math.max(1, count) * smoothedFrequencyData.length))] || 0
        : decay * beatStrength * (0.22 + 0.78 *
            ((Math.sin(index * 0.47 + phase - animationTime * 2.4) + 1) / 2));
      const displacement = 3 + pulse * 20;
      const stride = Math.max(5, Math.floor(cell / 4));

      // Each horizontal row ripples up and down while each vertical column
      // sweeps left and right, both driven by the same local beat/audio data.
      for (let row = 0; row <= rows; row += 1) {
        const magnitude = sampleEnergy(row, rows, 0);
        context2d.beginPath();
        for (let x = 0; x <= size.width; x += stride) {
          const ripple = Math.sin(x / cell * 0.58 - animationTime * 4.5 + row * 0.42);
          const y = row * cell + ripple * displacement * magnitude;
          if (x === 0) context2d.moveTo(x, y);
          else context2d.lineTo(x, y);
        }
        context2d.strokeStyle = `rgba(0, 184, 169, ${0.12 + magnitude * 0.46})`;
        context2d.lineWidth = 1 + pulse * 1.8;
        context2d.stroke();
      }
      for (let column = 0; column <= columns; column += 1) {
        const magnitude = sampleEnergy(column, columns, Math.PI / 2);
        context2d.beginPath();
        for (let y = 0; y <= size.height; y += stride) {
          const ripple = Math.sin(y / cell * 0.58 - animationTime * 4.5 + column * 0.42);
          const x = column * cell + ripple * displacement * magnitude;
          if (y === 0) context2d.moveTo(x, y);
          else context2d.lineTo(x, y);
        }
        context2d.strokeStyle = `rgba(0, 184, 169, ${0.12 + magnitude * 0.46})`;
        context2d.lineWidth = 1 + pulse * 1.8;
        context2d.stroke();
      }
    }

    for (let column = 0; column < columns; column += 1) {
      const wave = (Math.sin(column * 0.54 - animationTime * 3) + 1) / 2;
      const magnitude = analyser
        ? Math.max(smoothedEnergy * 1.8, smoothedFrequencyData[Math.min(smoothedFrequencyData.length - 1,
            Math.floor((column / columns) * smoothedFrequencyData.length))] || 0)
        : decay * beatStrength * (0.18 + wave * 0.82);
      if (magnitude < 0.018) continue;
      const shift = Math.round(magnitude * (12 + pulse * 26));
      const row = (column * 7 + Math.floor(wave * 13) + Math.floor(beatAge * 14)) % rows;
      const x = column * cell;
      const y = row * cell;
      context2d.fillStyle = `rgba(196, 0, 0, ${0.08 + magnitude * 0.25})`;
      context2d.fillRect(x + shift, y, cell - 2, 3);
      context2d.fillStyle = `rgba(0, 184, 169, ${0.09 + magnitude * 0.22})`;
      context2d.fillRect(x - shift, y + 5, cell - 2, 2);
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
