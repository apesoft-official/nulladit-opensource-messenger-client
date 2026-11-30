(() => {
  const landing = document.getElementById('landing');
  const trusted = () => location.origin === 'https://nulladit.org';
  function guard(event) {
    const link = event.target.closest?.('a[href]');
    if (!link || !landing.contains(link)) return;
    if (event.type === 'auxclick' && event.button !== 1) return;
    if (!trusted()) {
      event.preventDefault();
      alert('NULLADIT security warning: This is not https://nulladit.org. Close this page and type https://nulladit.org into your browser address bar yourself.');
      return;
    }
    const destination = new URL(link.href, location.href);
    if (!confirm('NULLADIT — Verify the official website\n\nDouble-check that your browser address bar shows https://nulladit.org before continuing. Do not trust lookalike domains. Before approving any transaction claiming to come from NULLADIT or Apesoft Canada, verify the network, recipient address, amount, and requested action in your wallet against official information from nulladit.org or apesoft.ca. Cancel anything you cannot verify. Never share your wallet recovery phrase.\n\nDestination: ' + destination.href + '\n\nSelect OK only after checking the address, or Cancel to stay here.')) event.preventDefault();
  }
  landing.addEventListener('click', guard, true);
  landing.addEventListener('auxclick', guard, true);
})();
