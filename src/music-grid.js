// Only analyse audio from a tab explicitly selected by the user.
export function bindMusicGrid(page) {
  if (!page || !navigator.mediaDevices?.getDisplayMedia || !window.AudioContext ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Sync grid to music';
  page.querySelector('.auth-card').append(button);
  let closed = false, stream, context, frame, canvas;
  function stop() {
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    if (context) void context.close().catch(() => {});
    context = null;
    canvas?.remove();
    button.textContent = 'Sync grid to music';
  }
  button.onclick = async () => {
    if (stream) { stop(); return; }
    button.disabled = true;
    try {
      context = new AudioContext();
      const capture = await navigator.mediaDevices.getDisplayMedia({
        video: {displaySurface: 'browser'}, audio: true, selfBrowserSurface: 'exclude'
      });
      if (closed) { capture.getTracks().forEach(track => track.stop()); return; }
      stream = capture;
      const audio = stream.getAudioTracks()[0];
      const video = stream.getVideoTracks()[0];
      if (!audio || video?.getSettings().displaySurface !== 'browser') throw Error();
      video.stop();
      audio.onended = stop;
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(new MediaStream([audio])).connect(analyser);
      await context.resume();
      if (closed || !stream) return;
      canvas = document.createElement('canvas');
      canvas.className = 'bass-grid';
      canvas.setAttribute('aria-hidden', 'true');
      page.prepend(canvas);
      const ctx = canvas.getContext('2d');
      const bins = new Uint8Array(analyser.frequencyBinCount);
      const hz = context.sampleRate / analyser.fftSize;
      let average = 0, strength = 0, last = 0;
      function draw(time) {
        frame = requestAnimationFrame(draw);
        if (time - last < 32) return;
        last = time;
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        analyser.getByteFrequencyData(bins);
        const bass = bins.slice(Math.ceil(30/hz), Math.floor(150/hz)+1);
        const level = bass.reduce((sum,n) => sum+n, 0) / (255*bass.length);
        average += (level-average)*0.09;
        strength = Math.max(strength*0.89, Math.min(1, Math.max(0,level-average-0.05)*3));
        ctx.clearRect(0,0,w,h);
        if (strength < 0.025) return;
        ctx.globalAlpha = strength*0.8;
        for (let y=0; y<h; y+=24) {
          ctx.beginPath();
          ctx.strokeStyle = y%48 ? '#008f88' : '#bf2026';
          for (let x=0; x<=w+12; x+=12) {
            const offset = Math.sin(x/74+y/120-time/160)*strength*10;
            if (x===0) ctx.moveTo(x,y+offset); else ctx.lineTo(x,y+offset);
          }
          ctx.stroke();
        }
      }
      frame = requestAnimationFrame(draw);
      button.textContent = 'Stop music sync';
    } catch { stop(); button.textContent = 'Retry · select a music tab with audio'; }
    finally { button.disabled = false; }
  };
  return () => { closed = true; stop(); };
}
