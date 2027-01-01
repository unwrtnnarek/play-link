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

  // A slow connection is fine as long as it moves. Give up only after a long
  // pause without a single byte. A complete older release shortens the wait.
  let patience = 30000;
  async function download(filename, options) {
    const controller = new AbortController();
    let timer;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), patience);
    };
    wait();
    try {
      const response = await fetch(filename, { ...options, signal: controller.signal });
      if (!response.ok) throw new Error('File download failed.');
      if (filename === 'manifest.bin') listIsSaved = response.headers.has('X-Saved');
      const reader = response.body.getReader();
      const parts = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        wait();
        parts.push(value);
      }
      return new Uint8Array(await new Blob(parts).arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
  }

  // Encrypted files never change under the same name. One copy on the phone is
  // enough, and the season opens without a network as well. Everything still
  // works, only from the network, when the browser offers no storage.
  const DATA = 'sveta-data';
  const SHELL = 'sveta-shell';
  const phone = {
    async read(filename) {
      try {
        const saved = await caches.match(filename, { cacheName: DATA });
        return saved && new Uint8Array(await saved.arrayBuffer());
      } catch {
        return undefined;
      }
    },
    async save(filename, bytes, cacheName = DATA) {
      try {
        await (await caches.open(cacheName)).put(filename, new Response(bytes));
        return true;
      } catch {
        return false;
      }
    },
    async remove(filename) {
      try { await (await caches.open(DATA)).delete(filename); } catch {}
    },
    async names() {
      return (await (await caches.open(DATA)).keys()).map(({ url }) => url.slice(url.lastIndexOf('/data/') + 1));
    }
  };
  let manifestBytes;
  let listIsSaved = false;

  const decryptFile = (filename, bytes, key) => crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(filename)
  }, key, bytes.subarray(12));
  const sameBytes = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);

  async function readEncrypted(filename, key) {
    const decrypt = bytes => decryptFile(filename, bytes, key);
    // Only the entry manifest has a stable URL.
    if (filename === 'manifest.bin') {
      manifestBytes = await download(filename, { cache: 'no-store' });
      return decrypt(manifestBytes);
    }
    const saved = await phone.read(filename);
    if (saved) {
      try {
        return await decrypt(saved);
      } catch {
        await phone.remove(filename);
      }
    }
    const bytes = await download(filename);
    const data = await decrypt(bytes);
    phone.save(filename, bytes);
    return data;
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

  // Download the whole release in advance, so that later visits do not depend
  // on the connection. Mobile data is used only when the player asks for it.
  const offlineStatus = document.getElementById('offline-status');
  const offlineSave = document.getElementById('offline-save');
  let release = { files: [] };
  let saving = false;
  let allowed = false;

  async function keepOnPhone() {
    if (saving || !release.files.length || !('caches' in window)) return;
    saving = true;
    const started = release;
    const { files, bytes } = release;
    try {
      const saved = new Set(await phone.names());
      const missing = files.filter(([name]) => !saved.has(name));
      const total = files.reduce((sum, [, size]) => sum + size, 0);
      let left = missing.reduce((sum, [, size]) => sum + size, 0);
      const link = navigator.connection;
      if (left && !allowed && (link?.saveData || link?.type === 'cellular')) {
        offlineStatus.textContent = '';
        offlineSave.textContent = 'Сохранить для игры без интернета · ' + Math.ceil(left / 1048576) + ' МБ';
        offlineSave.hidden = false;
        // The menu still opens without a network, even if the season does not.
        if (!await savedList()) await phone.save('manifest.bin', bytes, SHELL);
        return;
      }
      offlineSave.hidden = true;
      if (left) navigator.storage?.persist?.().catch(() => {});
      const queue = missing.slice();
      const show = () => { offlineStatus.textContent = 'Сохраняю игру на устройство… ' + Math.floor(100 * (1 - left / total)) + '%'; };
      if (left) show();
      await Promise.all([0, 1].map(async () => {
        while (queue.length) {
          const [name, size] = queue.shift();
          // The game may have needed this file first.
          if (!await phone.read(name) && !await phone.save(name, await download(name, { priority: 'low' }))) {
            throw new Error('No space');
          }
          left -= size;
          show();
        }
      }));
      // From now on this list answers when the site does not. Files of an
      // older release are not needed any more.
      if (release !== started) return;
      await phone.save('manifest.bin', bytes, SHELL);
      const current = new Set(files.map(([name]) => name));
      for (const name of await phone.names()) if (!current.has(name)) await phone.remove(name);
      offlineStatus.textContent = 'Игра сохранена и откроется даже без интернета';
    } catch {
      offlineStatus.textContent = navigator.onLine ? 'Игра сохранится полностью, когда интернет станет лучше' : '';
    } finally {
      saving = false;
      if (release !== started) keepOnPhone();
    }
  }

  async function savedList() {
    try {
      const saved = await caches.match('manifest.bin', { cacheName: SHELL });
      return saved && new Uint8Array(await saved.arrayBuffer());
    } catch {
      return undefined;
    }
  }

  async function readList(bytes) {
    const key = await crypto.subtle.importKey('raw', dateKey, 'AES-GCM', false, ['decrypt']);
    return JSON.parse(decoder.decode(await decryptFile('manifest.bin', bytes, key)));
  }

  function showRelease(manifest, bytes) {
    release = { files: manifest.files ?? [], bytes };
    chapters = manifest.chapters;
    if (player.paused) renderVoices(manifest.voices ?? []);
    renderChapters();
    keepOnPhone();
  }

  // The menu opened from the saved list because the site was slow. Look for a
  // newer one without hurry and show it while the menu is still in front.
  async function lookForNewRelease() {
    if (!listIsSaved) return;
    try {
      const bytes = await download('manifest.bin?live', { cache: 'no-store' });
      listIsSaved = false;
      if (sameBytes(bytes, release.bytes)) return;
      const manifest = await readList(bytes);
      if (!menu.hidden && !question.open && !opening) showRelease(manifest, bytes);
    } catch { /* The saved release stays. */ }
  }
  window.addEventListener('online', lookForNewRelease);

  // A new release is announced, but its files do not get through. The complete
  // older one is still on the phone.
  async function olderChapter(chapter) {
    const bytes = await savedList();
    if (!bytes || sameBytes(bytes, release.bytes)) return undefined;
    const older = (await readList(bytes)).chapters.find(({ id }) => id === chapter.id);
    return older?.payload && older.payload !== chapter.payload ? older : undefined;
  }

  offlineSave.addEventListener('click', () => {
    allowed = true;
    offlineSave.hidden = true;
    keepOnPhone();
  });
  window.addEventListener('online', keepOnPhone);
  navigator.connection?.addEventListener?.('change', keepOnPhone);

  function renderVoices(voices) {
    recordings.clear();
    playing = undefined;
    player.removeAttribute('src');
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
      dateInput.value = '';
      dateGate.hidden = true;
      menu.hidden = false;
      showRelease(manifest, manifestBytes);
      lookForNewRelease();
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
      let chapter = selected;
      const raw = await seasonKey(chapter, answer);
      const older = await olderChapter(chapter);
      if (older) patience = 12000;
      const unlocked = await readManifest(chapter.payload, raw).catch(async (error) => {
        if (!older || error.name === 'OperationError') throw error;
        chapter = older;
        return readManifest(older.payload, await seasonKey(older, answer));
      }).finally(() => { patience = 30000; });
      await openSeason(unlocked, chapter, answerStatus);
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
    if (!document.hidden) keepOnPhone();
  });

  // The entry page itself. See sw.js.
  navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
})();
