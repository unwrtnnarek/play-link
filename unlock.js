(() => {
  const form = document.getElementById('unlock-form');
  const input = document.getElementById('game-key');
  const statusLine = document.getElementById('unlock-status');
  const submit = form.querySelector('button');
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  async function readEncrypted(filename, key) {
    const response = await fetch(filename);
    if (!response.ok) throw new Error('Не удалось загрузить игру. Попробуй ещё раз.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    return crypto.subtle.decrypt({
      name: 'AES-GCM',
      iv: bytes.subarray(0, 12),
      additionalData: encoder.encode(filename)
    }, key, bytes.subarray(12));
  }

  function assetLoader(assets, key) {
    const urls = new Map();
    const waiting = [];
    let active = 0;

    function next() {
      while (active < 5 && waiting.length) {
        active += 1;
        waiting.shift()().finally(() => {
          active -= 1;
          next();
        });
      }
    }

    function load(path) {
      if (!urls.has(path)) {
        const asset = assets[path];
        if (!asset) return Promise.reject(new Error('Не найден файл игры: ' + path));
        urls.set(path, new Promise((resolve, reject) => {
          waiting.push(async () => {
            try {
              const bytes = await readEncrypted(asset.name, key);
              resolve(URL.createObjectURL(new Blob([bytes], { type: asset.type })));
            } catch (error) {
              urls.delete(path);
              reject(error);
            }
          });
          next();
        }));
      }
      return urls.get(path);
    }

    return load;
  }

  async function startGame(manifest, key) {
    const parsed = new DOMParser().parseFromString(manifest.html, 'text/html');
    parsed.querySelectorAll('script, link[rel="stylesheet"]').forEach((node) => node.remove());
    const load = assetLoader(manifest.assets, key);
    const images = [...parsed.querySelectorAll('img[src]')];
    const scriptUrls = await Promise.all(manifest.scripts.map(load));
    const fontUrls = await Promise.all(manifest.fonts.map(load));
    let css = decoder.decode(await readEncrypted(manifest.assets['style.css'].name, key));
    for (const [index, path] of manifest.fonts.entries()) css = css.replaceAll(path, fontUrls[index]);
    for (const image of images) image.setAttribute('src', await load(image.getAttribute('src')));

    globalThis.svetaAssetUrl = load;
    document.title = parsed.title;
    const stylesheet = document.createElement('style');
    stylesheet.textContent = css;
    document.getElementById('unlock-style').replaceWith(stylesheet);
    document.body.replaceChildren(...parsed.body.childNodes);

    for (const url of scriptUrls) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.onload = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        script.onerror = reject;
        document.head.append(script);
      });
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!/^[A-Za-z0-9_-]{22}$/.test(value)) {
      statusLine.textContent = 'Вставь ключ целиком.';
      return;
    }
    if (!globalThis.crypto?.subtle) {
      statusLine.textContent = 'Открой страницу по HTTPS в браузере.';
      return;
    }

    submit.disabled = true;
    statusLine.textContent = 'Открываю игру…';
    try {
      const raw = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '=='), (char) => char.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      const manifest = JSON.parse(decoder.decode(await readEncrypted('manifest.bin', key)));
      input.value = '';
      await startGame(manifest, key);
    } catch (error) {
      statusLine.textContent = error.name === 'OperationError'
        ? 'Ключ не подошёл. Проверь, что скопирован целиком.'
        : 'Игра не загрузилась. Попробуй ещё раз.';
    } finally {
      submit.disabled = false;
    }
  });
})();
