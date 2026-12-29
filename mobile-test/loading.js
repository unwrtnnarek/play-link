// Shared by the local game and the season menu. The modal lives above the
// iframe so that navigation and game controls are both inert during a load.
(() => {
  const style = document.createElement('style');
  style.textContent = `
    #screen-help { position:fixed; z-index:100; inset:50% auto auto 50%; transform:translate(-50%,-50%);
      width:min(90vw,24rem); padding:1rem; line-height:1.8; box-shadow:0 0 0 100vmax #100e19bb }
    #fullscreen-game::before { content:"⛶"; font: bold 1.25rem/1 sans-serif; vertical-align:middle; margin-right:.35em }
    #loading { color:#f6e4ce; background:#241e35; border:2px solid #b88899;
      padding:clamp(8px,3vh,24px) 16px; text-align:center; width:min(19rem,78vw);
      box-shadow:5px 5px #100e19; font:1rem/1.45 "Courier New",monospace }
    #loading::backdrop { background:#181527 }
    #loading p { margin:.7em 0 0 }
    #loading button { margin-top:.75rem }
    #loading .thought { position:relative; width:11em; margin:auto;
      font-size:clamp(10px,5vh,18px); padding-top:2.8em }
    #loading canvas { display:block; margin:auto; width:6em; image-rendering:pixelated;
      border:3px solid #f0c19b; border-radius:50%; background:#352844; transform:rotate(-15deg) }
    #loading canvas[hidden] { display:none }
    #loading i { position:absolute; left:var(--x); top:.8em; color:#f0c19b;
      font: .84em "Press Start 2P",monospace }
    #loading i:nth-child(even) { color:#f494aa; top:.1em }
    @media (prefers-reduced-motion:no-preference) {
      #loading i { animation:float-letter 1.8s steps(8) var(--delay) infinite alternate }
      #loading canvas { animation:ponder 2.5s steps(5) infinite alternate }
    }
    @keyframes float-letter { to { transform:translate(.35em,.8em) rotate(18deg) } }
    @keyframes ponder { to { transform:translateY(.2em) rotate(-24deg) } }
    html:has(#loading[open]) { overflow:hidden }
  `;
  document.head.append(style);
  const modal = document.createElement('dialog');
  modal.id = 'loading';
  modal.setAttribute('aria-labelledby', 'load-message');
  modal.innerHTML = '<div class="thought" aria-hidden="true"><canvas hidden width="184" height="172"></canvas></div>' +
    '<p id="load-message" role="status"></p><button type="button" hidden>Повторить</button>';
  document.body.append(modal);
  const art = modal.querySelector('.thought');
  const canvas = art.querySelector('canvas');
  const message = modal.querySelector('p');
  const retry = modal.querySelector('button');
  [...'СВЕТА♥'].forEach((letter, i) => {
    const item = document.createElement('i');
    item.style.setProperty('--x', (4 + i * 17) + '%');
    item.style.setProperty('--delay', (-i * .5) + 's');
    item.textContent = letter;
    art.append(item);
  });
  modal.addEventListener('cancel', event => event.preventDefault());
  window.addEventListener('keydown', event => {
    if (modal.open) {
      if (!retry.hidden && event.target === retry && ['Enter', 'Space', 'Tab'].includes(event.code)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  function show(text) {
    retry.hidden = true;
    message.textContent = text;
    if (!modal.open) modal.showModal();
  }
  window.svetaLoading = {
    show,
    fatal() {
      show('Игра не запустилась. Попробуй обновить страницу.');
      retry.hidden = false;
      retry.textContent = 'Обновить';
      retry.onclick = () => location.reload();
    },
    hide() { modal.close(); },
    portrait(image, cropped = false) {
      const ctx = canvas.getContext('2d');
      if (cropped) ctx.drawImage(image, 0, 0);
      else ctx.drawImage(image, 846, 314, 184, 172, 0, 0, 184, 172);
      // Raise the gaze within the two pixel eyes of the dialogue sprite.
      for (const [x, width] of [[113, 13], [151, 10]]) {
        ctx.fillStyle = '#fff7ed';
        ctx.fillRect(x, 103, width, 10);
        ctx.fillStyle = '#1b1418';
        ctx.fillRect(x, 90, width, 15);
        ctx.fillStyle = '#fff7ed';
        ctx.fillRect(x + 2, 92, 3, 3);
      }
      canvas.hidden = false;
    },
    async untilReady(text, task) {
      for (;;) {
        show(text);
        try {
          const result = await task();
          modal.close();
          return result;
        } catch {
          message.textContent = 'Не удалось загрузить сцену. Проверь соединение и попробуй ещё раз.';
          retry.hidden = false;
          retry.focus();
          await new Promise(resolve => retry.addEventListener('click', resolve, { once: true }));
        }
      }
    }
  };

  const button = document.getElementById('fullscreen-game');
  const view = document.getElementById('chapter-game') || document.documentElement;
  const help = document.getElementById('screen-help');
  help.onclick = () => help.hidden = true;
  const native = document.fullscreenEnabled && view.requestFullscreen;
  function sync() {
    const active = document.fullscreenElement === view;
    button.textContent = active ? 'Свернуть' : 'Во весь экран';
    button.setAttribute('aria-label', active ? 'Выйти из полного экрана' : 'Во весь экран');
    button.setAttribute('aria-pressed', String(active));
  }
  button.hidden = false;
  button.onclick = async () => {
    try {
      if (document.fullscreenElement === view) await document.exitFullscreen();
      else if (native) await view.requestFullscreen();
      else throw new Error();
    } catch {
      help.hidden = !help.hidden;
    }
  };
  document.addEventListener('fullscreenchange', sync);
  sync();
  if (view === document.documentElement) {
    show('Загружаю игру…');
    window.addEventListener('error', event => {
      if (modal.open && (event.target instanceof HTMLScriptElement || event.error)) {
        window.svetaLoading.fatal();
      }
    }, true);
  }
})();
