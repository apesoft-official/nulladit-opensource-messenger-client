// Keep 35% of the original audio-driven visual intensity after the requested
// 50% dampening plus a further 15 percentage points.
const AUDIO_RESPONSE_GAIN = 0.35;

export function attachLocalAudioGridVisualizer({ root, canvas }) {
  if (!root || !canvas) return null;

  const context2d = canvas.getContext('2d', { alpha: true });
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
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
  let audioActivity = 0;
  let smoothedBass = 0;
  let visualPulse = 0;
  let visualTime = 0;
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
      const bassLimit = Math.min(9, frequencyData.length);
      for (let i = 1; i < bassLimit; i += 1) energy += frequencyData[i] / 255;
      energy /= Math.max(1, bassLimit - 1);
      const rise = energy - previousEnergy;
      if (now - lastBeat > 220 && energy > 0.075 && rise > 0.018) {
        const interval = now - lastBeat;
        lastBeat = now;
        beatPeriod = Math.max(300, Math.min(900, interval));
        beatStrength = Math.min(0.72, 0.38 + rise * 2.8 + energy * 0.3);
      }
      previousEnergy = energy;
      let smoothEnergy = 0;
      let smoothBass = 0;
      const attack = 1 - Math.exp(-deltaMs / 28);
      const release = 1 - Math.exp(-deltaMs / 110);
      for (let i = 0; i < frequencyData.length; i += 1) {
        const value = frequencyData[i] / 255;
        const easing = value > smoothedFrequencyData[i] ? attack : release;
        smoothedFrequencyData[i] += (value - smoothedFrequencyData[i]) * easing;
        if (i > 0) {
          smoothEnergy += smoothedFrequencyData[i];
          if (i < bassLimit) smoothBass += smoothedFrequencyData[i];
        }
      }
      smoothedEnergy = smoothEnergy / Math.max(1, frequencyData.length - 1);
      smoothedBass = smoothBass / Math.max(1, bassLimit - 1);
      const rawActivity = Math.max(smoothedBass * 1.2, smoothedEnergy * 3.2);
      const gatedActivity = rawActivity < 0.035 ? 0 : Math.min(1, (rawActivity - 0.035) * 2.2);
      const activityRelease = gatedActivity > audioActivity ? 35 : 95;
      audioActivity += (gatedActivity - audioActivity) * (1 - Math.exp(-deltaMs / activityRelease));
    } else if (now - lastBeat >= beatPeriod) {
      lastBeat = now;
      beatPeriod = 360 + Math.random() * 480;
      beatStrength = 0.22 + Math.random() * 0.3;
    }

    context2d.clearRect(0, 0, size.width, size.height);
    const cell = 24;
    const columns = Math.max(1, Math.ceil(size.width / cell));
    const rows = Math.max(1, Math.ceil(size.height / cell));
    const pulseTarget = Math.exp(-Math.max(0, now - lastBeat) / (analyser ? 320 : 650)) *
      beatStrength * 0.65 * (analyser ? audioActivity : 1);
    const pulseTime = pulseTarget > visualPulse ? 55 : (analyser ? 135 : 480);
    visualPulse += (pulseTarget - visualPulse) * (1 - Math.exp(-deltaMs / pulseTime));
    const pulse = Math.max(0, visualPulse);
    const renderedPulse = analyser ? pulse * AUDIO_RESPONSE_GAIN : pulse;
    const distortionIntensity = analyser
      ? Math.max(audioActivity, Math.min(1, smoothedBass * 0.7 + pulse * 0.8))
      : 0;
    visualTime += deltaMs / 1000 * (1 - distortionIntensity * AUDIO_RESPONSE_GAIN * 0.72);
    const animationTime = analyser ? visualTime : now / 1000;

    let graphGradient = null;
    if (typeof context2d.createLinearGradient === 'function') {
      graphGradient = context2d.createLinearGradient(0, 0, size.width, 0);
      graphGradient.addColorStop(0, '#00b8a9');
      graphGradient.addColorStop(0.42, '#62a39b');
      graphGradient.addColorStop(0.58, '#c26c69');
      graphGradient.addColorStop(1, '#c40000');
    }
    if (typeof context2d.beginPath === 'function' &&
        typeof context2d.lineTo === 'function' && typeof context2d.stroke === 'function') {
      const sampleEnergy = (index, count, phase) => analyser
        ? ((smoothedFrequencyData[Math.min(smoothedFrequencyData.length - 1,
            Math.floor(index / Math.max(1, count) * smoothedFrequencyData.length))] || 0) * 0.38 +
            smoothedBass * 0.34 + smoothedEnergy * 0.2) * audioActivity
        : 0.3 + 0.22 * ((Math.sin(index * 0.47 + phase - animationTime * 0.7) + 1) / 2);
      const displacement = analyser
        ? (pulse * 7 + smoothedBass * 12 + smoothedEnergy * 6) * audioActivity
        : 1.2 + pulse * 7 + 0.8 + pulse * 3;
      // Give detected transients a fast oscillation so the drawn grid lines
      // visibly shiver on the hit, in both the horizontal and vertical axes.
      const hitVibration = Math.sqrt(pulse) *
        (analyser ? 6 + smoothedBass * 22 + smoothedEnergy * 10 : 5) *
        (analyser ? audioActivity : 1);
      const stride = Math.max(5, Math.floor(cell / 4));

      // Each horizontal row ripples up and down while each vertical column
      // sweeps left and right, both driven by the same local beat/audio data.
      for (let row = 0; row <= rows; row += 1) {
        const magnitude = sampleEnergy(row, rows, 0);
        context2d.beginPath();
        for (let x = 0; x <= size.width; x += stride) {
          const ripple = Math.sin(x / cell * 0.38 - animationTime * 1.2 + row * 0.28);
          const hitWave = Math.sin(animationTime * 38 + x / cell * 1.7 + row * 2.1);
          const offset = ripple * displacement * magnitude +
            hitWave * hitVibration * (0.45 + magnitude * 0.9);
          const y = row * cell + (analyser ? offset * AUDIO_RESPONSE_GAIN : offset);
          if (x === 0) context2d.moveTo(x, y);
          else context2d.lineTo(x, y);
        }
        context2d.strokeStyle = graphGradient || `rgba(0, 184, 169, ${0.045 + magnitude * 0.25})`;
        context2d.lineWidth = 0.9 + renderedPulse * 1.1;
        context2d.globalAlpha = 0.2 + magnitude * 0.27 *
          (analyser ? AUDIO_RESPONSE_GAIN : 1);
        context2d.stroke();
        context2d.globalAlpha = 1;
      }
      for (let column = 0; column <= columns; column += 1) {
        const magnitude = sampleEnergy(column, columns, Math.PI / 2);
        context2d.beginPath();
        for (let y = 0; y <= size.height; y += stride) {
          const ripple = Math.sin(y / cell * 0.38 - animationTime * 1.2 + column * 0.28);
          const hitWave = Math.sin(animationTime * 38 + y / cell * 1.7 + column * 2.1);
          const offset = ripple * displacement * magnitude +
            hitWave * hitVibration * (0.45 + magnitude * 0.9);
          const x = column * cell + (analyser ? offset * AUDIO_RESPONSE_GAIN : offset);
          if (y === 0) context2d.moveTo(x, y);
          else context2d.lineTo(x, y);
        }
        context2d.strokeStyle = graphGradient || `rgba(0, 184, 169, ${0.045 + magnitude * 0.25})`;
        context2d.lineWidth = 0.8 + renderedPulse * 0.35;
        context2d.globalAlpha = 0.2 + magnitude * 0.27 *
          (analyser ? AUDIO_RESPONSE_GAIN : 1);
        context2d.stroke();
        context2d.globalAlpha = 1;
      }
    }

    for (let column = 0; column < columns; column += 1) {
      const wave = (Math.sin(column * 0.54 - animationTime * 1.15) + 1) / 2;
      const magnitude = analyser
        ? Math.max(smoothedEnergy * 0.8, smoothedFrequencyData[Math.min(smoothedFrequencyData.length - 1,
            Math.floor((column / columns) * smoothedFrequencyData.length))] || 0)
        : 0.08 + wave * 0.12;
      const shift = magnitude * (2 + pulse * 5) *
        (analyser ? AUDIO_RESPONSE_GAIN : 1);
      const y = ((column * 7) % rows) * cell + wave * (cell - 3);
      const x = column * cell;
      context2d.fillStyle = graphGradient || '#00b8a9';
      context2d.globalAlpha = 0.08 + magnitude * 0.18 *
        (analyser ? AUDIO_RESPONSE_GAIN : 1);
      context2d.fillRect(x + shift, y, cell - 2, 2);
      context2d.globalAlpha = 1;
    }

    // Soft segmented spectrum bars give the backdrop a familiar 1990s player
    // feel. Smoothed FFT values keep them visibly responsive without flashing.
    const barCount = Math.max(12, Math.min(64, Math.ceil(size.width / 20)));
    const barSlot = size.width / barCount;
    const barWidth = Math.max(2, barSlot * 0.42);
    const barMaxHeight = Math.max(0, size.height - 6);
    const baseline = size.height - 6;
    for (let bar = 0; bar < barCount; bar += 1) {
      const ratio = bar / Math.max(1, barCount - 1);
      const frequencyIndex = analyser
        ? Math.min(smoothedFrequencyData.length - 1,
            Math.floor(ratio * ratio * smoothedFrequencyData.length))
        : 0;
      const level = analyser
        ? Math.min(1, (((smoothedFrequencyData[frequencyIndex] || 0) * 1.8 + smoothedBass * 0.35) * audioActivity + pulse * 0.18) * AUDIO_RESPONSE_GAIN)
        : 0.12 + 0.28 * ((Math.sin(bar * 0.5 - animationTime * 1.7) + 1) / 2);
      const barHeight = analyser
        ? Math.min(barMaxHeight, barMaxHeight * (level * 1.5 + renderedPulse * 0.2))
        : Math.min(barMaxHeight, barMaxHeight * (0.12 + level * 1.5 + pulse * 0.24));
      if (analyser && barHeight < 2) continue;
      const segments = Math.max(1, Math.floor(barHeight / 8));
      const x = bar * barSlot + (barSlot - barWidth) / 2;
      context2d.fillStyle = graphGradient || '#00b8a9';
      context2d.globalAlpha = 0.28 + Math.min(level, 0.8) * 0.22;
      for (let segment = 0; segment < segments; segment += 1) {
        context2d.fillRect(x, baseline - segment * 8 - 5, barWidth, 5);
      }
    }
    context2d.globalAlpha = 1;
    animationFrame = requestAnimationFrame(draw);
  }

  function updateMotion() {
    cancelAnimationFrame(animationFrame);
    if (motionPreference.matches) clearCanvas();
    else animationFrame = requestAnimationFrame(draw);
  }

  const observer = new ResizeObserver(resizeCanvas);
  observer.observe(root);
  motionPreference.addEventListener('change', updateMotion);
  updateMotion();

  return {
    setAnalyser(next) {
      if (analyser === next) return;
      analyser = next;
      frequencyData = null;
      smoothedFrequencyData = null;
      smoothedEnergy = audioActivity = smoothedBass = previousEnergy = 0;
    },
    cleanup() {
      destroyed = true;
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      motionPreference.removeEventListener('change', updateMotion);
      clearCanvas();
    },
  };
}
