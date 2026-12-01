// Analyse the audio track locally. Discard the required display track immediately.
export function bindMusicGrid(page) {
  if (!page || !navigator.mediaDevices?.getDisplayMedia || !window.AudioContext || matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const settings = document.createElement('details');
  settings.className = 'grid-effects';
  settings.innerHTML = '<summary>Grid effects</summary><p>For music in Chrome, choose Chrome Tab, then click the tab playing the music. For a desktop app, choose Entire Screen and click your display. Turn on tab or system audio, then choose Share with Audio. The Share button becomes available after you select a source. If system audio is unavailable, use a music tab. Cancel skips the effect.</p><button type="button">Choose audio source…</button><p role="status"></p>';
  page.querySelector('.auth-card').append(settings);
  const button = settings.querySelector('button');
  const status = settings.querySelector('[role="status"]');
  let closed = false, context, frame, canvas, stream;
  function stop() {
    button.textContent = 'Choose audio source…';
    cancelAnimationFrame(frame);
    canvas?.remove();
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    if (context) void context.close().catch(() => {});
    context = null;
  }
  button.onclick = async () => {
    if (stream) { stop(); status.textContent = 'Audio response off.'; return; }
    button.disabled = true;
    try {
      const capture = await navigator.mediaDevices.getDisplayMedia({
        video: true, audio: true, systemAudio: 'include', selfBrowserSurface: 'exclude'
      });
      capture.getVideoTracks().forEach(track => track.stop());
      if (closed) { capture.getTracks().forEach(track => track.stop()); return; }
      stream = capture;
      const audio = stream.getAudioTracks()[0];
      if (!audio) { stop(); status.textContent = 'Select a source with audio sharing enabled.'; return; }
      audio.onended = () => { stop(); status.textContent = 'Audio sharing ended.'; };
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      context.createMediaStreamSource(new MediaStream([audio])).connect(analyser);
      await context.resume();
      if (closed || stream !== capture || context.state !== "running") return;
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
        if (audio.muted || audio.readyState === "ended" || !samples.some(sample => Math.abs(sample) > 0.002)) {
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
      button.textContent = 'Stop audio response';
      status.textContent = 'Following shared audio.';
    } catch {
      stop();
      status.textContent = 'Audio sharing is off. You can continue signing in or choose a source again.';
    } finally { button.disabled = false; }
  };
  return () => { closed = true; stop(); settings.remove(); };
}
