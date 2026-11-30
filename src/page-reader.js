(() => {
  const readButton = document.getElementById('read-page-button');
  const stopButton = document.getElementById('stop-reading-button');
  const status = document.getElementById('read-status');
  const controlPanel = document.getElementById('read-controls');
  if (!readButton || !stopButton || !status || !controlPanel) return;

  let pageText = '';
  let textOffsets = new WeakMap();
  let textSegments = [];
  let pendingStart = null;
  let reading = false;
  let generation = 0;
  let cursor = 0;

  function collectPageText() {
    pageText = '';
    textOffsets = new WeakMap();
    textSegments = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || parent.closest('#read-controls,script,style,[hidden]') || !node.nodeValue.trim()) continue;

      if (pageText && !/\s$/.test(pageText)) pageText += ' ';
      const raw = node.nodeValue;
      const offsets = new Array(raw.length + 1);
      for (let i = 0; i <= raw.length; i += 1) {
        offsets[i] = pageText.length;
        if (i === raw.length) break;
        const char = raw[i];
        if (/\s/.test(char)) {
          if (pageText && !/\s$/.test(pageText)) pageText += ' ';
        } else {
          pageText += char;
        }
      }
      textOffsets.set(node, offsets);
      textSegments.push({ node, offsets });
    }
    pageText = pageText.replace(/\s+/g, ' ').trim();
  }

  function getWordStart(offset) {
    const wordChar = (char) => char && /[\p{L}\p{N}_]/u.test(char);
    let at = Math.max(0, Math.min(offset, pageText.length - 1));
    while (at < pageText.length && !wordChar(pageText[at])) at += 1;
    if (at >= pageText.length) return 0;
    while (at > 0 && wordChar(pageText[at - 1])) at -= 1;
    return at;
  }

  function pageLocation(offset) {
    for (const segment of textSegments) {
      const rawOffset = segment.offsets.findIndex((pageOffset) => pageOffset >= offset);
      if (rawOffset >= 0) return { node: segment.node, offset: rawOffset };
    }
    const last = textSegments[textSegments.length - 1];
    return last ? { node: last.node, offset: last.offsets.length - 1 } : null;
  }

  let currentWordRange = null;
  let currentWordOutline = null;

  function syncCurrentWordOutline() {
    if (!currentWordRange || !currentWordOutline) return;
    const rect = currentWordRange.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      currentWordOutline.hidden = true;
      return;
    }
    currentWordOutline.hidden = false;
    Object.assign(currentWordOutline.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
  }

  function clearCurrentWordHighlight() {
    window.CSS?.highlights?.delete('nulladit-current-word');
    currentWordRange = null;
    if (currentWordOutline) currentWordOutline.hidden = true;
  }

  function highlightCurrentWord(offset) {
    if (!window.CSS?.highlights || typeof window.Highlight !== 'function') return;
    const start = getWordStart(offset);
    const wordChar = (char) => char && /[\p{L}\p{N}_]/u.test(char);
    let end = start;
    while (end < pageText.length && wordChar(pageText[end])) end += 1;
    if (end <= start) return;
    const from = pageLocation(start), to = pageLocation(end);
    if (!from || !to) return;
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    clearCurrentWordHighlight();
    window.CSS.highlights.set('nulladit-current-word', new window.Highlight(range));
    currentWordRange = range;
    const bounds = range.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
      from.node.parentElement?.scrollIntoView({ block: 'center' });
    }
    syncCurrentWordOutline();
  }

  currentWordOutline = document.createElement('span');
  currentWordOutline.setAttribute('aria-hidden', 'true');
  currentWordOutline.hidden = true;
  Object.assign(currentWordOutline.style, {
    position: 'fixed',
    pointerEvents: 'none',
    border: '2px solid #00b8a9',
    borderRadius: '3px',
    boxSizing: 'border-box',
    zIndex: '2147483647',
  });
  document.body.append(currentWordOutline);
  window.addEventListener('scroll', () => requestAnimationFrame(syncCurrentWordOutline), { passive: true });
  window.addEventListener('resize', syncCurrentWordOutline);

  function positionAtPoint(x, y) {
    let node = null;
    let offset = 0;
    if (document.caretPositionFromPoint) {
      const caret = document.caretPositionFromPoint(x, y);
      if (caret) { node = caret.offsetNode; offset = caret.offset; }
    } else if (document.caretRangeFromPoint) {
      const caret = document.caretRangeFromPoint(x, y);
      if (caret) { node = caret.startContainer; offset = caret.startOffset; }
    }
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    const map = textOffsets.get(node);
    if (!map) return null;
    return map[Math.max(0, Math.min(offset, map.length - 1))] ?? null;
  }

  function speakFrom(offset) {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      status.textContent = 'Read-aloud is not supported by this browser.';
      return;
    }
    generation += 1;
    const thisGeneration = generation;
    window.speechSynthesis.cancel();
    clearCurrentWordHighlight();
    cursor = getWordStart(offset);
    reading = true;
    stopButton.disabled = false;
    status.textContent = 'Reading. Click a word to jump to it; use Stop reading to finish.';
    speakNext(thisGeneration);
  }

  function speakNext(thisGeneration) {
    if (!reading || thisGeneration !== generation) return;
    if (cursor >= pageText.length) {
      reading = false;
      stopButton.disabled = true;
      clearCurrentWordHighlight();
      status.textContent = 'Finished reading the page.';
      return;
    }
    let end = Math.min(cursor + 220, pageText.length);
    if (end < pageText.length) {
      const boundary = pageText.lastIndexOf(' ', end);
      if (boundary > cursor + 80) end = boundary;
    }
    const spokenText = pageText.slice(cursor, end).trim();
    const nextCursor = end + 1;
    if (!spokenText) { cursor = nextCursor; speakNext(thisGeneration); return; }
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.onboundary = (event) => {
      if (thisGeneration !== generation || (event.name && event.name !== 'word') || !Number.isInteger(event.charIndex)) return;
      highlightCurrentWord(cursor + event.charIndex);
    };
    utterance.onend = () => {
      if (thisGeneration !== generation || !reading) return;
      cursor = nextCursor;
      speakNext(thisGeneration);
    };
    utterance.onerror = (event) => {
      if (thisGeneration !== generation) return;
      reading = false;
      stopButton.disabled = true;
      clearCurrentWordHighlight();
      status.textContent = event.error === 'canceled' ? 'Reading stopped.' : 'The browser could not continue reading this page.';
    };
    window.speechSynthesis.speak(utterance);
  }

  readButton.addEventListener('click', () => {
    document.querySelectorAll('details').forEach((section) => { section.open = true; });
    collectPageText();
    if (!pageText) {
      status.textContent = 'There is no page text available to read.';
      return;
    }
    const start = pendingStart === null ? 0 : pendingStart;
    pendingStart = null;
    speakFrom(start);
  });

  stopButton.addEventListener('click', () => {
    generation += 1;
    reading = false;
    window.speechSynthesis?.cancel();
    clearCurrentWordHighlight();
    stopButton.disabled = true;
    status.textContent = 'Reading stopped.';
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('#read-controls,button,a,summary,input,textarea,select')) return;
    if (!pageText) collectPageText();
    const offset = positionAtPoint(event.clientX, event.clientY);
    if (offset === null) return;
    const wordStart = getWordStart(offset);
    pendingStart = wordStart;
    if (reading) speakFrom(wordStart);
    else status.textContent = 'Starting word selected. Press “Read page aloud” to begin there.';
  }, true);
})();
