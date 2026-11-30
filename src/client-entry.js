if (new URLSearchParams(location.search).get('client') === '1') {
  document.querySelector('header').hidden = true;
  document.querySelector('#landing').hidden = true;
  document.querySelector('#app').hidden = false;

  const loadAsset = (element) => new Promise((resolve, reject) => {
    element.onload = resolve;
    element.onerror = () => reject(new Error('NULLADIT client asset failed to load'));
    document.head.append(element);
  });
  const config = document.createElement('script');
  config.src = '/nulladit-config.js';
  await loadAsset(config);
  for (const href of ['/src/style.css', '/src/console.css']) {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = href;
    await loadAsset(stylesheet);
  }
  await import('/src/main.js');
}
