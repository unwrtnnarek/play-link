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
  const loading = window.svetaLoading;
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
  let layoutObserver;
  let modalObserver;

  // A srcdoc iframe has its own viewport and may report zero safe insets.
  // Read them in the outer page and align its navigation with the story.
  function syncGameLayout() {
    const play = gameFrame?.contentDocument?.getElementById('play');
    if (!play || play.hidden) return;
    const host = getComputedStyle(gameView);
    for (const edge of ['left', 'right', 'bottom']) {
      const key = '--device-' + edge;
      play.style.setProperty(key, host.getPropertyValue(key).trim());
    }
    const panel = play.querySelector('.story-panel');
    const gutter = parseFloat(gameFrame.contentWindow.getComputedStyle(panel).marginLeft);
    const width = play.clientWidth - panel.getBoundingClientRect().left + gutter;
    gameView.style.setProperty('--story-width', width + 'px');
  }
  let disposeAssets;
  let opening = false;

  // The scene where the player stopped. It survives a closed or reloaded tab.
  // Without storage the season simply starts from the beginning.
  const place = {
    key: id => 'sveta.place.' + id,
    read(id) {
      try { return JSON.parse(localStorage.getItem(this.key(id))) ?? undefined; } catch { return undefined; }
    },
    save(id, scene) {
      try { localStorage.setItem(this.key(id), JSON.stringify(scene)); } catch {}
    },
    clear(id) {
      try { localStorage.removeItem(this.key(id)); } catch {}
    }
  };

  function askWhereToStart() {
    const dialog = document.getElementById('continue-game');
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(resolve => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    });
  }
  const unlockedSeasons = new Map();

  async function deriveKey(bytes, context) {
    const material = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits']);
    return crypto.subtle.deriveBits({
      name: 'HKDF', hash: 'SHA-256',
      salt: encoder.encode('sveta-release-v2'),
      info: encoder.encode(context)
    }, material, 128);
  }

  async function readEncrypted(filename, key) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    let bytes;
    try {
      // Release asset names are random. Only the entry manifest has a stable URL.
      const response = await fetch(filename, {
        cache: filename === 'manifest.bin' ? 'no-store' : 'default',
        signal: controller.signal
      });
      if (!response.ok) throw new Error('File download failed.');
      bytes = new Uint8Array(await response.arrayBuffer());
    } finally {
      clearTimeout(timeout);
    }
    return crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(filename)
    }, key, bytes.subarray(12));
  }

  // Every accepted answer has its own encrypted copy of the season key.
  async function seasonKey(chapter, answer) {
    const raw = await deriveKey(dateKey, 'chapter:' + chapter.id + ':' + answer);
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    for (const copy of chapter.keys) {
      const bytes = Uint8Array.from(atob(copy), (char) => char.charCodeAt(0));
      try {
        return await crypto.subtle.decrypt({
          name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(chapter.payload)
        }, key, bytes.subarray(12));
      } catch { /* This copy belongs to another answer. */ }
    }
    throw new DOMException('Wrong answer.', 'OperationError');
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

  // A season without a playable chapter shows only its planned day.
  function dateLabel(chapter) {
    if (!chapter.opensOn) return chapter.alwaysOpen ? 'Открыт всегда' : 'Дата пока не назначена';
    const day = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
      .format(new Date(chapter.opensOn + 'T00:00:00Z'));
    if (canOpen(chapter)) return 'Открыт с ' + day;
    return calendar.format(new Date()) >= chapter.opensOn ? 'Скоро откроется' : day;
  }

  function renderChapters() {
    const items = chapters.map((chapter) => {
      const item = document.createElement('li');
      const available = canOpen(chapter);
      const card = document.createElement(available ? 'button' : 'div');
      card.className = 'chapter-card';
      for (const [kind, value] of [
        ['number', 'Сезон ' + chapter.id],
        ['name', /^\?+$/.test(chapter.title) ? '' : chapter.title],
        ['date', dateLabel(chapter)]
      ]) {
        if (!value) continue;
        const part = document.createElement('span');
        part.className = 'chapter-' + kind;
        part.textContent = value;
        card.append(part);
      }
      if (available) {
        card.type = 'button';
        card.addEventListener('click', async () => {
          if (!canOpen(chapter) || opening) return;
          chapterStatus.textContent = '';
          const unlocked = unlockedSeasons.get(chapter.id);
          if (unlocked) {
            await openSeason(unlocked, chapter, chapterStatus);
            return;
          }
          selected = chapter;
          document.getElementById('question-title').textContent = chapter.title;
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

  // Voice letters: a tab beside the seasons. One recording plays at a time.
  const tabs = [document.getElementById('tab-seasons'), document.getElementById('tab-voices')];
  const voiceStatus = document.getElementById('voice-status');
  const player = new Audio();
  const recordings = new Map();
  let playing;

  function showTab(tab) {
    for (const button of tabs) {
      const active = button === tab;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      document.getElementById(button.getAttribute('aria-controls')).classList.toggle('inactive', !active);
    }
    if (tab !== tabs[1]) player.pause();
  }
  tabs.forEach((button, index) => {
    button.addEventListener('click', () => showTab(button));
    button.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      tabs[1 - index].focus();
      showTab(tabs[1 - index]);
    });
  });

  const clock = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  function showPlayer() {
    for (const [voice, { card, time }] of recordings) {
      const current = voice === playing;
      const started = current && player.currentTime > 0 && !player.ended;
      card.classList.toggle('sounding', current && !player.paused);
      card.setAttribute('aria-pressed', String(current && !player.paused));
      card.style.setProperty('--heard', started ? (100 * player.currentTime / (player.duration || voice.seconds)) + '%' : '0%');
      time.textContent = clock(started ? player.currentTime : voice.seconds);
    }
  }
  for (const type of ['play', 'pause', 'timeupdate', 'ended']) player.addEventListener(type, showPlayer);

  async function toggleVoice(voice) {
    voiceStatus.textContent = '';
    if (playing === voice && player.src) {
      if (!player.paused) {
        player.pause();
        return;
      }
    } else {
      player.pause();
      playing = voice;
      player.removeAttribute('src');
      showPlayer();
    }
    const recording = recordings.get(voice);
    try {
      recording.url ??= await (async () => {
        recording.card.classList.add('waiting');
        const key = await crypto.subtle.importKey('raw', dateKey, 'AES-GCM', false, ['decrypt']);
        return URL.createObjectURL(new Blob([await readEncrypted(voice.name, key)], { type: 'audio/mp4' }));
      })();
      // Another letter may have been chosen during the download.
      if (playing !== voice) return;
      if (!player.src) player.src = recording.url;
      await player.play();
    } catch (error) {
      if (playing !== voice || error.name === 'AbortError') return;
      voiceStatus.textContent = error.name === 'NotAllowedError' ? 'Нажми ещё раз, чтобы послушать.'
        : 'Не удалось загрузить запись. Проверь интернет и нажми ещё раз.';
    } finally {
      recording.card.classList.remove('waiting');
    }
  }

  function renderVoices(voices) {
    tabs[1].hidden = !voices.length;
    document.getElementById('voice-list').replaceChildren(...voices.map(voice => {
      const item = document.createElement('li');
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'voice-card';
      const title = document.createElement('span');
      title.className = 'voice-title';
      title.textContent = '…' + voice.title;
      const time = document.createElement('span');
      time.className = 'voice-time';
      card.append(title, time);
      card.addEventListener('click', () => toggleVoice(voice));
      item.append(card);
      recordings.set(voice, { card, time });
      return item;
    }));
    showPlayer();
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
    if (document.fullscreenElement === gameView) document.exitFullscreen().catch(() => {});
    document.getElementById('screen-help').hidden = true;
    layoutObserver?.disconnect();
    layoutObserver = undefined;
    modalObserver?.disconnect();
    modalObserver = undefined;
    gameView.querySelector('.game-header').style.visibility = '';
    gameFrame?.remove();
    gameFrame = undefined;
    disposeAssets?.();
    disposeAssets = undefined;
    gameView.classList.remove('playing');
    gameView.hidden = true;
    menu.hidden = false;
    // Drop the entry that caught the system Back button.
    if (history.state?.svetaGame) history.back();
    renderChapters();
    chapterStatus.textContent = completed ? 'Сезон пройден.' : '';
    chapterHeading.focus();
  }

  async function startGame(manifest, key, chapter, resume) {
    const parsed = new DOMParser().parseFromString(manifest.html, 'text/html');
    parsed.querySelectorAll('script, link[rel="stylesheet"]').forEach((node) => node.remove());
    parsed.getElementById('local-screen').remove();
    if (manifest.portrait) {
      const face = new Image();
      face.onload = () => loading.portrait(face, true);
      face.src = 'data:image/webp;base64,' + manifest.portrait;
    }
    parsed.getElementById('preview-jump').hidden = true;
    const load = assetLoader(manifest.assets, key);
    // Start fetching the first shot alongside the engine.
    load('private/game/narek-prologue.png').catch(() => {});
    const [scriptUrls, fontUrls, styleBytes] = await Promise.all([
      Promise.all(manifest.scripts.map(load)),
      Promise.all(manifest.fonts.map(load)),
      readEncrypted(manifest.assets['style.css'].name, key)
    ]);
    let css = decoder.decode(styleBytes);
    for (const [index, path] of manifest.fonts.entries()) css = css.replaceAll(path, fontUrls[index]);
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
    layoutObserver = new ResizeObserver(syncGameLayout);
    layoutObserver.observe(gameFrame);
    layoutObserver.observe(gameWindow.document.querySelector('.story-panel'));
    // The host navigation otherwise sits above modal dialogs inside the frame.
    const header = gameView.querySelector('.game-header');
    modalObserver = new MutationObserver(() => {
      header.style.visibility = gameWindow.document.querySelector('dialog[open]') ? 'hidden' : '';
    });
    modalObserver.observe(gameWindow.document.body, { subtree:true, attributes:true, attributeFilter:['open'] });
    gameWindow.svetaAssetUrl = load;
    gameWindow.svetaLoading = loading;
    gameWindow.drawSvetaSky = window.drawSvetaSky;
    gameWindow.svetaSeason = {
      id: chapter.id,
      resume,
      remember: scene => place.save(chapter.id, scene),
      hasPortrait: Boolean(manifest.portrait),
      setPlaying(active) {
        gameView.classList.toggle('playing', active);
        if (active) syncGameLayout();
      },
      finish() {
        place.clear(chapter.id);
        closeGame(true);
      }
    };
    for (const url of scriptUrls) {
      await new Promise((resolve, reject) => {
        const script = gameWindow.document.createElement('script');
        script.src = url;
        script.onload = resolve;
        script.onerror = reject;
        gameWindow.document.head.append(script);
      });
    }
    if (!gameWindow.svetaReady) throw new Error('Game did not start');
    await gameWindow.svetaReady;
  }

  async function openSeason(unlocked, chapter, status) {
    let resume = place.read(chapter.id);
    if (resume) {
      unlockedSeasons.set(chapter.id, unlocked);
      loading.hide();
      if (question.open) question.close();
      const choice = await askWhereToStart();
      if (!choice) return;
      if (choice === 'restart') resume = undefined;
    }
    opening = true;
    player.pause();
    loading.show('Загружаю игру…');
    back.disabled = true;
    status.textContent = 'Загружаю сезон…';
    try {
      await startGame(unlocked.manifest, unlocked.key, chapter, resume);
      unlockedSeasons.set(chapter.id, unlocked);
      answerInput.value = '';
      if (question.open) question.close();
      loading.hide();
      if (!history.state?.svetaGame) history.pushState({ svetaGame: true }, '');
      gameFrame.focus({ preventScroll: true });
    } catch (error) {
      if (gameFrame || disposeAssets) closeGame();
      console.error('Season failed to load.', error);
      status.textContent = 'Не удалось загрузить игру. Попробуй ещё раз.';
    } finally {
      loading.hide();
      opening = false;
      back.disabled = false;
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
    loading.show('Проверяю дату…');
    dateStatus.textContent = 'Проверяю дату…';
    try {
      const date = digits.slice(0, 2) + '.' + digits.slice(2, 4) + '.' + digits.slice(4);
      const tokenBytes = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/') + '=='),
        (char) => char.charCodeAt(0));
      const derived = await deriveKey(tokenBytes, 'date:' + date);
      const { manifest } = await readManifest('manifest.bin', derived);
      dateKey = derived;
      chapters = manifest.chapters;
      renderVoices(manifest.voices ?? []);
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
      loading.hide();
      submit.disabled = false;
    }
  });

  cancel.addEventListener('click', () => question.close());
  question.addEventListener('cancel', (event) => {
    if (cancel.disabled) event.preventDefault();
  });
  const leave = document.getElementById('leave-game');
  back.addEventListener('click', () => {
    if (!opening) leave.showModal();
  });
  // The phone's Back button asks first instead of closing the whole game.
  window.addEventListener('popstate', () => {
    if (!gameFrame) return;
    history.pushState({ svetaGame: true }, '');
    if (!opening && !leave.open) leave.showModal();
  });
  leave.addEventListener('close', () => {
    if (leave.returnValue === 'leave') closeGame();
    else gameFrame?.focus({ preventScroll: true });
    leave.returnValue = '';
  });
  document.addEventListener('fullscreenchange', () => gameFrame?.focus({ preventScroll: true }));
  chapterForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selected || !canOpen(selected) || opening) return;
    const submit = chapterForm.querySelector('button[type="submit"]');
    const answer = answerInput.value.toLowerCase().replaceAll('ё', 'е').replace(/[.,!?]/g, '').trim().replace(/\s+/g, ' ');
    if (!answer || submit.disabled) return;
    submit.disabled = true;
    cancel.disabled = true;
    loading.show('Проверяю ответ…');
    answerStatus.textContent = 'Проверяю ответ…';
    try {
      const raw = await seasonKey(selected, answer);
      const unlocked = await readManifest(selected.payload, raw);
      await openSeason(unlocked, selected, answerStatus);
    } catch (error) {
      answerStatus.textContent = error.name === 'OperationError'
        ? 'Ответ не подошёл. Напиши только цвет, одним словом.'
        : 'Не удалось загрузить сезон. Попробуй ещё раз.';
    } finally {
      loading.hide();
      submit.disabled = false;
      cancel.disabled = false;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && chapters && !menu.hidden && !question.open) renderChapters();
  });
})();
