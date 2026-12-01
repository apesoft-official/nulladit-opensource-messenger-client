// React to media played by this page. No screen or microphone capture.
export function bindMusicGrid(page) {
  if (!page || !window.AudioContext || matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  let closed = false, current, context, frame, canvas, stream;
  function stop() {
    current = null;
    cancelAnimationFrame(frame);
    canvas?.remove();
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    if (context) void context.close().catch(() => {});
    context = null;
  }
  async function start(media) {
    if (!(media instanceof HTMLMediaElement) || media.paused || media === current || !media.captureStream) return;
    stop();
    current = media;
    try {
      stream = media.captureStream();
      const audio = stream.getAudioTracks()[0];
      if (!audio) { stop(); return; }
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      context.createMediaStreamSource(new MediaStream([audio])).connect(analyser);
      await context.resume();
      if (closed || current !== media || context.state !== "running") return;
      canvas = document.createElement('canvas');
      canvas.className = 'bass-grid';
      canvas.setAttribute('aria-hidden', 'true');
      page.prepend(canvas);
      const ctx = canvas.getContext('2d');
      const bins = new Uint8Array(analyser.frequencyBinCount);
      const samples = new Float32Array(analyser.fftSize);
      const hz = context.sampleRate / analyser.fftSize;
      let average = 0, strength = 0, last = 0;
      function draw(time) {
        frame = requestAnimationFrame(draw);
        if (time - last < 32) return;
        last = time;
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        ctx.clearRect(0,0,w,h);
        analyser.getFloatTimeDomainData(samples);
        if (media.muted || media.paused || media.ended || !samples.some(sample => Math.abs(sample) > 0.002)) {
          average = strength = 0;
          return;
        }
        analyser.getByteFrequencyData(bins);
        const bass = bins.slice(Math.ceil(30/hz), Math.floor(150/hz)+1);
        const level = bass.reduce((sum,n) => sum+n, 0) / (255*bass.length);
        average += (level-average)*0.09;
        strength = Math.max(strength*0.72, Math.min(1, Math.max(0,level-0.22)*0.8 + Math.max(0,level-average)*2));
        if (strength < 0.025) return;
        ctx.globalAlpha = Math.min(0.95, strength*1.4);
        for (let y=0; y<h; y+=24) {
          ctx.beginPath();
          ctx.strokeStyle = y%48 ? '#008f88' : '#bf2026';
          ctx.lineWidth = y%48 ? 2.5 : 1.5;
          for (let x=0; x<=w+12; x+=12) {
            const offset = Math.sin(x/74+y/120-time/160)*strength*17;
            if (x===0) ctx.moveTo(x,y+offset); else ctx.lineTo(x,y+offset);
          }
          ctx.stroke();
        }
      }
      frame = requestAnimationFrame(draw);
    } catch { if (current === media) stop(); }
  }
  const play = event => void start(event.target);
  const pause = event => { if (event.target === current) stop(); };
  document.addEventListener('playing', play, true);
  document.addEventListener('pause', pause, true);
  document.addEventListener('ended', pause, true);
  for (const media of document.querySelectorAll('audio, video')) void start(media);
  return () => {
    closed = true;
    document.removeEventListener('playing', play, true);
    document.removeEventListener('pause', pause, true);
    document.removeEventListener('ended', pause, true);
    stop();
  };
}
