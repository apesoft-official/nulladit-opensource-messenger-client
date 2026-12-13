// Installed once at client startup. Chat elements are replaced on each console render.
export function watchChatViewport() {
  const mobile = matchMedia('(max-width: 950px)');
  const viewport = window.visualViewport;
  let frame;
  function fitConversation(reveal = false) {
    const panel = document.querySelector('.message-layout .chat-panel');
    if (!panel || !mobile.matches || (viewport && viewport.scale !== 1)) return;
    const body = panel.querySelector('.chat-body');
    const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight <= 2;
    // iOS can resize only the visual viewport, leaving dvh unchanged.
    panel.parentElement.style.setProperty('--chat-height', (viewport?.height ?? innerHeight) + 'px');
    if (atEnd) {
      body.scrollTop = body.scrollHeight;
      // A container query may settle one frame after the viewport resize.
      // Do not drag a reader back down if they have scrolled up meanwhile.
      const position = body.scrollTop;
      requestAnimationFrame(() => {
        if (body.isConnected && body.scrollTop === position) body.scrollTop = body.scrollHeight;
      });
    }
    if (reveal || panel.querySelector('.composer:focus-within')) {
      const delta = panel.getBoundingClientRect().top - (viewport?.offsetTop ?? 0);
      if (Math.abs(delta) > 1) window.scrollBy(0, delta);
    }
  }
  function resized() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      fitConversation();
      // WebKit may pan the focused input after the resize frame.
      if (document.querySelector('.composer:focus-within')) {
        frame = requestAnimationFrame(() => fitConversation());
      }
    });
  }
  window.addEventListener('resize', resized);
  viewport?.addEventListener('resize', resized);
  viewport?.addEventListener('scroll', resized);
  document.addEventListener('focusin', event => {
    if (event.target.matches('.composer input')) resized();
  });
  document.addEventListener('click', event => {
    if (!mobile.matches) return;
    if (event.target.closest('.message-layout .contact, [data-tab="messages"]')) {
      // Let the existing selection handler render the new conversation first.
      requestAnimationFrame(() => {
        if (document.querySelector('.chat-head [data-chat-peer]:not([data-chat-peer=""])')) fitConversation(true);
        else document.querySelector('.message-layout .contact-panel')?.scrollIntoView();
      });
    }
  });
}
