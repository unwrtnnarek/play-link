(() => {
  const dateGate = document.getElementById('date-gate');
  const dateForm = document.getElementById('unlock-form');
  const dateInput = document.getElementById('game-key');
  const dateStatus = document.getElementById('unlock-status');
  const menu = document.getElementById('chapter-menu');
  const chapterHeading = document.getElementById('chapter-heading');
  const chapterList = document.getElementById('chapter-list');
  const chapterStatus = document.getElementById('chapter-status');
  const question = document.getElementById('chapter-question');
  const chapterForm = document.getElementById('chapter-form');
  const answerInput = document.getElementById('chapter-answer');
  const answerStatus = document.getElementById('answer-status');
  const cancel = document.getElementById('cancel-chapter');
  const gameView = document.getElementById('chapter-game');
  const back = document.getElementById('back-to-chapters');
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const calendar = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Yerevan', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const token = location.hash.slice(1);
  let dateKey;
  let chapters;
  let selected;
  let gameFrame;
  let disposeAssets;

  async function deriveKey(bytes, context) {
    const material = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits']);
    return crypto.subtle.deriveBits({
      name: 'HKDF', hash: 'SHA-256',
      salt: encoder.encode('sveta-release-v2'),
      info: encoder.encode(context)
    }, material, 128);
  }

  async function readEncrypted(filename, key) {
    const response = await fetch(filename, { cache: 'no-store' });
    if (!response.ok) throw new Error('File download failed.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    return crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(filename)
    }, key, bytes.subarray(12));
  }

  async function readManifest(filename, rawKey) {
    const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
    const manifest = JSON.parse(decoder.decode(await readEncrypted(filename, key)));
    return { key, manifest };
  }

  function canOpen(chapter) {
    return Boolean(chapter.payload && (chapter.alwaysOpen
      || (chapter.opensOn && calendar.format(new Date()) >= chapter.opensOn)));
  }

  function dateLabel(chapter) {
    if (chapter.alwaysOpen) return 'Открыт всегда';
    if (!chapter.opensOn) return 'Дата пока не назначена';
    const [year, month, day] = chapter.opensOn.split('-');
    return (canOpen(chapter) ? 'Открыт с ' : 'Откроется ') + [day, month, year].join('.');
  }

  function renderChapters() {
    const items = chapters.map((chapter) => {
      const item = document.createElement('li');
      const available = canOpen(chapter);
      const card = document.createElement(available ? 'button' : 'div');
      card.className = 'chapter-card';
      for (const [kind, value] of [
        ['number', 'Сезон ' + chapter.id],
        ['name', chapter.title],
        ['date', dateLabel(chapter)]
      ]) {
        const part = document.createElement('span');
        part.className = 'chapter-' + kind;
        part.textContent = value;
        card.append(part);
      }
      if (available) {
        card.type = 'button';
        card.addEventListener('click', () => {
          if (!canOpen(chapter)) return;
          selected = chapter;
          document.getElementById('question-title').textContent = chapter.title;
          chapterStatus.textContent = '';
          answerInput.value = '';
          answerStatus.textContent = '';
          question.showModal();
          answerInput.focus();
        });
      }
      item.append(card);
      return item;
    });
    chapterList.replaceChildren(...items);
  }

  function assetLoader(assets, key) {
    const urls = new Map();
    function load(path) {
      if (!urls.has(path)) {
        const asset = assets[path];
        if (!asset) return Promise.reject(new Error('Missing game asset: ' + path));
        const url = readEncrypted(asset.name, key).then((bytes) => (
          URL.createObjectURL(new Blob([bytes], { type: asset.type }))
        )).catch((error) => {
          urls.delete(path);
          throw error;
        });
        urls.set(path, url);
      }
      return urls.get(path);
    }

    disposeAssets = () => {
      for (const url of urls.values()) url.then((value) => URL.revokeObjectURL(value), () => {});
      urls.clear();
    };
    return load;
  }

  function closeGame(completed = false) {
    gameFrame?.remove();
    gameFrame = undefined;
    disposeAssets?.();
    disposeAssets = undefined;
    gameView.hidden = true;
    menu.hidden = false;
    renderChapters();
    chapterStatus.textContent = completed ? 'Сезон пройден.' : '';
    chapterHeading.focus();
  }

  async function startGame(manifest, key, chapter) {
    const parsed = new DOMParser().parseFromString(manifest.html, 'text/html');
    parsed.querySelectorAll('script, link[rel="stylesheet"]').forEach((node) => node.remove());
    parsed.getElementById('preview-jump').hidden = true;
    const load = assetLoader(manifest.assets, key);
    const [scriptUrls, fontUrls, styleBytes] = await Promise.all([
      Promise.all(manifest.scripts.map(load)),
      Promise.all(manifest.fonts.map(load)),
      readEncrypted(manifest.assets['style.css'].name, key)
    ]);
    let css = decoder.decode(styleBytes);
    for (const [index, path] of manifest.fonts.entries()) css = css.replaceAll(path, fontUrls[index]);
    for (const image of parsed.querySelectorAll('img[data-game-src]')) {
      image.setAttribute('src', await load(image.dataset.gameSrc));
    }
    const stylesheet = parsed.createElement('style');
    stylesheet.textContent = css;
    parsed.head.append(stylesheet);

    gameFrame = document.createElement('iframe');
    gameFrame.title = chapter.title;
    gameFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    const loaded = new Promise((resolve) => gameFrame.addEventListener('load', resolve, { once: true }));
    gameFrame.srcdoc = '<!doctype html>' + parsed.documentElement.outerHTML;
    menu.hidden = true;
    gameView.hidden = false;
    gameView.append(gameFrame);
    await loaded;

    const gameWindow = gameFrame.contentWindow;
    gameWindow.svetaAssetUrl = load;
    gameWindow.svetaSeason = { id: chapter.id, finish: () => closeGame(true) };
    for (const url of scriptUrls) {
      await new Promise((resolve, reject) => {
        const script = gameWindow.document.createElement('script');
        script.src = url;
        script.onload = resolve;
        script.onerror = reject;
        gameWindow.document.head.append(script);
      });
    }
  }

  const validLink = /^[A-Za-z0-9_-]{22}$/.test(token);
  const linkMessage = 'Открой полную ссылку из QR-кода.';
  if (!validLink) dateStatus.textContent = linkMessage;

  dateForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!validLink) {
      dateStatus.textContent = linkMessage;
      return;
    }
    const digits = dateInput.value.replace(/\D/g, '');
    if (digits.length !== 8) {
      dateStatus.textContent = 'Введи 8 цифр без точек.';
      return;
    }
    if (!globalThis.crypto?.subtle) {
      dateStatus.textContent = 'Открой страницу по HTTPS в браузере.';
      return;
    }

    const submit = dateForm.querySelector('button');
    submit.disabled = true;
    dateStatus.textContent = 'Проверяю дату…';
    try {
      const date = digits.slice(0, 2) + '.' + digits.slice(2, 4) + '.' + digits.slice(4);
      const tokenBytes = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/') + '=='),
        (char) => char.charCodeAt(0));
      const derived = await deriveKey(tokenBytes, 'date:' + date);
      const { manifest } = await readManifest('manifest.bin', derived);
      dateKey = derived;
      chapters = manifest.chapters;
      dateInput.value = '';
      dateGate.hidden = true;
      menu.hidden = false;
      renderChapters();
      chapterHeading.focus();
    } catch (error) {
      dateStatus.textContent = error.name === 'OperationError'
        ? 'Дата не подошла. Попробуй ещё раз.'
        : 'Не удалось загрузить список сезонов. Попробуй ещё раз.';
    } finally {
      submit.disabled = false;
    }
  });

  cancel.addEventListener('click', () => question.close());
  question.addEventListener('cancel', (event) => {
    if (cancel.disabled) event.preventDefault();
  });
  back.addEventListener('click', () => closeGame());

  chapterForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selected || !canOpen(selected)) return;
    const submit = chapterForm.querySelector('button[type="submit"]');
    const answer = answerInput.value.trim().toLowerCase();
    if (!answer) return;
    submit.disabled = true;
    cancel.disabled = true;
    answerStatus.textContent = 'Проверяю ответ…';
    try {
      const raw = await deriveKey(dateKey, 'chapter:' + selected.id + ':' + answer);
      const { key, manifest } = await readManifest(selected.payload, raw);
      answerStatus.textContent = 'Загружаю сезон…';
      await startGame(manifest, key, selected);
      answerInput.value = '';
      question.close();
      gameFrame.contentWindow.focus();
    } catch (error) {
      if (gameFrame || disposeAssets) closeGame();
      answerStatus.textContent = error.name === 'OperationError'
        ? 'Ответ не подошёл. Напиши цвет одним словом на английском.'
        : 'Не удалось загрузить сезон. Попробуй ещё раз.';
    } finally {
      submit.disabled = false;
      cancel.disabled = false;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && chapters && !menu.hidden && !question.open) renderChapters();
  });
})();
