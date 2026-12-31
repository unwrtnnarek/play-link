// Shared by the local game and the season menu. The modal lives above the
// iframe so that navigation and game controls are both inert during a load.
(() => {
  const systemMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motionKey = 'sveta.fullMotion';
  let fullMotion = new URLSearchParams(location.search).get('motion') === 'on';
  try { fullMotion ||= localStorage.getItem(motionKey) === 'on'; } catch {}
  // The menu and the embedded game must use the same preference.
  const calm = { get matches() { return systemMotion.matches && !fullMotion; } };

  function painter(ctx) {
    return (x, y, width, height, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x), Math.round(y), width, height);
    };
  }
  function randomFrom(seed) {
    return n => {
      seed = (seed * 16807) % 2147483647;
      return Math.floor(seed * n / 2147483647);
    };
  }
  const SUNSET = ['#2a1561','#401b78','#5d2490','#8130a0','#a93fa6','#cf539f','#ec6d93','#fb8b85','#ffaa7c','#ffc67f','#ffdd90','#ffedb0'];

  // A deterministic pixel skyline over Yerevan. Drawn once at low resolution
  // and scaled with nearest-neighbour sampling. It needs no game assets, so it
  // may be shown before the login. Returns the windows that can blink.
  function drawSky(canvas) {
    const ctx = canvas.getContext('2d');
    const w = 360, h = 240;
    canvas.width = w;
    canvas.height = h;
    const rect = painter(ctx);
    const random = randomFrom(30924);
    SUNSET.forEach((color, i) => {
      rect(0, i * 15, w, h, color);
      // A checkered seam blends two bands the way old consoles did.
      if (i) for (let x = i % 2; x < w; x += 2) rect(x, i * 15 - 1, 1, 1, color);
    });
    for (let i=0; i<120; i++) {
      const x=random(w), y=random(74);
      rect(x,y,1,1,['#fff4cb','#ffc6ec','#c9a5ff'][random(3)]);
    }
    for (let y=-19; y<=19; y++) {
      const r=Math.round(Math.sqrt(380-y*y));
      if (y > 3 && y % 5 === 0) continue;
      rect(262-r,122+y,2*r+1,1,y<-6?'#fff8d8':y<6?'#fff0b0':'#ffe08c');
    }
    for (let i=0;i<22;i++) {
      const x=random(w), y=64+random(78);
      const color=y>108?'#ffd9a8':'#f08fc0';
      rect(x,y,8+random(30),1,color);
      rect(x+5,y-1,5+random(14),1,color);
    }
    function ridge(vertices, shade, light, snow) {
      for(let i=1;i<vertices.length;i++) {
        const [ax,ay]=vertices[i-1], [bx,by]=vertices[i];
        for(let x=ax;x<bx;x++) {
          const y=Math.round(ay+(by-ay)*(x-ax)/(bx-ax))+random(2);
          rect(x,y,1,h-y,by<ay?light:shade);
          if (snow && y<145) rect(x,y,1,Math.max(1,Math.floor((145-y)*.5)+random(4)),by<ay?'#fff0e2':'#e7a9cf');
        }
      }
    }
    ridge([[0,154],[21,144],[51,117],[60,117],[112,162],[132,139],[160,168],[218,175],[265,154],[281,160],[333,142],[360,152]],'#8a4aa0','#b362ad',true);
    ridge([[0,156],[45,170],[65,162],[130,186],[190,176],[243,182],[312,166],[360,168]],'#5b2f86','#6f3b98');
    const windows=[];
    for(let layer=0;layer<3;layer++) {
      const color=['#4a2778','#331a5c','#1d1040'][layer];
      const rim=['#8b4a9c','#5a2f84','#3a2168'][layer];
      for (let x=-5;x<w;) {
        const width=7+random(18), y=190+layer*19-random(27);
        rect(x,y,width,h-y,color);
        rect(x,y,width,1,rim);
        rect(x+3,y-2,width-6,2,color);
        if(random(4)===0) rect(x+4,y-8,1,8,color);
        for(let j=y+3;j<h;j+=5) for(let k=x+2;k<x+width-2;k+=4) {
          if(random(5)<2) {
            const glow=['#ffd884','#ff9d9a','#8ff0e0'][random(3)];
            rect(k,j,2,2,glow);
            if (random(6)===0) windows.push([k,j,glow,color]);
          }
        }
        x+=width+random(3);
      }
    }
    // TV tower above the rooftops.
    for(let y=125;y<207;y++) {
      const radius=Math.floor((y-125)/11);
      for(const x of [311-radius,311+radius]) rect(x,y,1,1,'#331a5c');
      if(y%8===0 || (y>143 && y<148)) rect(310-radius,y,3+2*radius,1,'#331a5c');
    }
    rect(310,124,3,2,'#ff4f74');
    rect(0,236,360,4,'#1d1040');
    return windows;
  }
  window.drawSvetaSky = drawSky;

  const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
  function heart(rect, x, y, color, shine) {
    HEART.forEach((row, top) => [...row].forEach((pixel, left) => {
      if (pixel === '#') rect(x + left, y + top, 1, 1, color);
    }));
    if (shine) rect(x + 1, y + 1, 2, 1, shine);
  }

  // The menu picture: two people and a cat on a roof, watching the evening.
  function animateSky(canvas) {
    const still = document.createElement('canvas');
    const windows = drawSky(still);
    canvas.width = still.width;
    canvas.height = still.height;
    const ctx = canvas.getContext('2d');
    const rect = painter(ctx);
    const dark = '#170b33', edge = '#ffb37e';
    const cloud = (x, y, size) => {
      rect(x, y + 5, 34 * size, 4, '#ffd7ea');
      rect(x + 5 * size, y + 2, 21 * size, 3, '#fff1f4');
      rect(x + 11 * size, y, 9 * size, 2, '#ffffff');
      rect(x + 3, y + 9, 27 * size, 1, '#f3a6d2');
    };
    let roofX;
    function rooftop(time) {
      const x = roofX, y = 201;
      rect(x - 24, y, 82, 41, dark);
      rect(x - 27, y - 3, 88, 4, '#3a1c66');
      rect(x - 27, y - 3, 88, 1, '#c46bb4');
      for (let j = 0; j < 5; j++) for (let k = 0; k < 9; k++) {
        if ((j * 5 + k * 7) % 4 === 0) rect(x - 19 + k * 9, y + 9 + j * 7, 4, 4, (j + k) % 3 ? '#ffd884' : '#ff9d9a');
      }
      // Seen from behind: they look at the sunset, and now and then she leans
      // on his shoulder.
      const close = time % 9000 > 4200;
      const breath = Math.floor(time / 700) % 2;
      const him = x - 1, back = y - 16 - breath;
      rect(him - 1, back - 1, 16, 18, dark);
      rect(him, back, 14, 13 + breath, '#7f9be6'); rect(him, back, 14, 2, '#a9bff5'); rect(him + 11, back + 2, 3, 11, '#ffc59c');
      rect(him, back + 6, 2, 1, dark); rect(him + 12, back + 6, 2, 1, dark);
      rect(him - 2, back + 13, 18, 3 + breath, '#3a2c52');
      rect(him + 5, back - 3, 4, 3, '#e9a67c');
      const hx = him + 1 + (close ? 1 : 0), hy = back - 14;
      rect(hx + 1, hy, 10, 12, dark); rect(hx, hy + 2, 12, 8, dark);
      rect(hx + 2, hy + 1, 8, 9, '#5a2f2a'); rect(hx + 1, hy + 3, 10, 5, '#5a2f2a');
      rect(hx + 3, hy + 2, 3, 1, '#8a4a3a'); rect(hx + 7, hy + 4, 3, 1, '#8a4a3a'); rect(hx + 9, hy + 2, 1, 6, '#ffb37e');
      rect(hx, hy + 6, 1, 2, '#e9a67c'); rect(hx + 11, hy + 6, 1, 2, '#e9a67c');
      const her = x + 16, sit = y - 14 - (1 - breath);
      rect(her - 1, sit - 1, 16, 16, dark);
      rect(her, sit, 14, 14, '#b92c49'); rect(her + 11, sit + 1, 3, 10, '#e2596b'); rect(her - 1, sit + 11, 16, 4, '#4a69a8');
      const gx = her + (close ? -2 : 1), gy = sit - 14 + (close ? 1 : 0);
      rect(gx + 1, gy, 11, 13, dark); rect(gx - 1, gy + 3, 15, 18, dark);
      rect(gx + 2, gy + 1, 9, 11, '#6d3527'); rect(gx, gy + 4, 13, 16, '#6d3527');
      for (let curl = 0; curl < 5; curl++) {
        rect(gx + 1 + (curl % 2) * 2, gy + 5 + curl * 3, 3, 1, '#a35a3c'); rect(gx + 7 + (curl % 2) * 2, gy + 6 + curl * 3, 3, 1, '#a35a3c');
      }
      rect(gx + 12, gy + 5, 1, 13, '#ffb37e'); rect(gx + 4, gy + 2, 4, 1, '#a35a3c');
      // The cat keeps them company.
      const c = x + 41;
      rect(c - 1, y - 13, 10, 11, '#231043'); rect(c, y - 19, 8, 7, '#231043'); rect(c, y - 21, 2, 2, '#231043'); rect(c + 6, y - 21, 2, 2, '#231043');
      rect(c + 8, y - 11, 1, 7, edge); rect(c + 7, y - 18, 1, 5, edge);
      const tail = Math.floor(time / 600) % 3;
      rect(c + 9, y - 5, 5, 2, '#231043'); rect(c + 13, y - 8 - tail, 2, 4 + tail, '#231043');
      for (let i = 0; i < 3; i++) {
        const age = (time / 4200 + i / 3) % 1;
        ctx.globalAlpha = Math.min(1, (1 - age) * 2);
        heart(rect, x + 12 + Math.round(Math.sin(age * 9 + i) * 6), y - 38 - age * 44, i % 2 ? '#ff4f74' : '#ff7fa0', '#ffd0d8');
        ctx.globalAlpha = 1;
      }
    }
    function draw(time) {
      ctx.drawImage(still, 0, 0);
      cloud((time / 260) % 440 - 60, 34, 1);
      cloud((time / 170 + 210) % 460 - 70, 62, 1.4);
      cloud((time / 330 + 330) % 440 - 60, 16, 0.8);
      windows.forEach(([x, y, , wall], i) => {
        if (Math.floor(time / 900 + i * 1.7) % 7 === 0) rect(x, y, 2, 2, wall);
      });
      for (let i = 0; i < 16; i++) {
        const step = Math.floor(time / 300 + i * 2.6) % 9;
        const x = (i * 83 + 17) % 352, y = (i * 29 + 5) % 66;
        if (step < 3) { rect(x - step, y, step * 2 + 1, 1, '#fff8dc'); rect(x, y - step, 1, step * 2 + 1, '#fff8dc'); }
      }
      const fall = time % 7600;
      if (fall < 700) for (let i = 0; i < 12; i++) rect(300 - fall / 5 - i * -2, 12 + fall / 11 - i, 2, 1, i < 3 ? '#ffffff' : '#ffc6ec');
      if (Math.floor(time / 700) % 2) rect(309, 123, 5, 4, '#ff4f74');
      rooftop(time);
    }
    let last = -1000;
    let pending;
    function frame(time) {
      if (!canvas.isConnected || calm.matches) return;
      // Eight-bit pictures move at a dozen frames per second.
      if (time - last > 80 && !document.hidden && !document.querySelector('.chapter-game:not([hidden])')) {
        last = time;
        draw(time);
      }
      pending = requestAnimationFrame(frame);
    }
    function refresh() {
      cancelAnimationFrame(pending);
      roofX = window.innerWidth > window.innerHeight * 1.2 ? 40 : 178;
      const menu = document.querySelector('main:not([hidden]) .title-art');
      if (menu && getComputedStyle(menu.parentElement).display === 'grid') {
        // The two heads span pixels 0–30. Centre them under the whole logo.
        const title = menu.getBoundingClientRect();
        const sky = canvas.getBoundingClientRect();
        roofX = Math.round((title.left + title.width / 2 - sky.left) * canvas.width / sky.width) - 15;
      }
      draw(calm.matches ? 0 : performance.now());
      if (!calm.matches) pending = requestAnimationFrame(frame);
    }
    window.addEventListener('resize', refresh);
    const titles = new ResizeObserver(refresh);
    document.querySelectorAll('.title-art').forEach(title => titles.observe(title));
    return refresh;
  }
  const sky = document.getElementById('menu-sky');
  if (sky) {
    const refresh = animateSky(sky);
    const choice = document.createElement('label');
    choice.className = 'motion-choice';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    choice.append(toggle, 'Включить анимацию');
    document.getElementById('unlock-form').append(choice);
    function applyMotion() {
      choice.hidden = !systemMotion.matches;
      toggle.checked = fullMotion;
      document.documentElement.classList.toggle('animated-menu', !calm.matches);
      refresh();
    }
    toggle.addEventListener('change', () => {
      fullMotion = toggle.checked;
      try { localStorage.setItem(motionKey, fullMotion ? 'on' : 'off'); } catch {}
      applyMotion();
    });
    systemMotion.addEventListener('change', applyMotion);
    applyMotion();
  }

  // Loading: the evening bus carries Narek through the city, and a row of
  // hearts fills on its way.
  const face = document.createElement('canvas');
  face.width = 184;
  face.height = 172;
  let hasFace = false;
  const TILE = 240;
  function cityStrip(seed, base, colors, tall) {
    const strip = document.createElement('canvas');
    strip.width = TILE;
    strip.height = 135;
    const rect = painter(strip.getContext('2d'));
    const random = randomFrom(seed);
    for (let x = 0; x < TILE;) {
      const width = Math.min(TILE - x, 14 + random(20));
      const y = base - random(tall);
      rect(x, y, width, 135, colors[0]);
      rect(x, y, width, 1, colors[1]);
      if (random(3) === 0) rect(x + 4, y - 6, 1, 6, colors[0]);
      for (let j = y + 4; j < base + 20; j += 6) for (let k = x + 3; k < x + width - 3; k += 5) {
        if (random(5) < 3) rect(k, j, 2, 3, ['#ffd884', '#ff9d9a', '#8ff0e0'][random(3)]);
      }
      x += width;
    }
    return strip;
  }
  const farCity = cityStrip(77, 78, ['#7a3a97', '#c46bb4'], 26);
  const nearCity = cityStrip(4242, 92, ['#3d1d6b', '#7a3f98'], 24);

  // СВЕТА in whole pixels: canvas text would be smoothed.
  const SIGN = [
    ['.#####', '##....', '##....', '##....', '##....', '##....', '.#####'],
    ['#####.', '##..##', '##..##', '#####.', '##..##', '##..##', '#####.'],
    ['######', '##....', '##....', '#####.', '##....', '##....', '######'],
    ['######', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..'],
    ['..##..', '.####.', '##..##', '##..##', '######', '##..##', '##..##']
  ];

  function drawRide(ctx, time) {
    const rect = painter(ctx);
    SUNSET.forEach((color, i) => rect(0, i * 7, 240, 135, color));
    for (let i = 0; i < 26; i++) if (Math.floor(time / 350 + i) % 6) rect((i * i * 31 + i * 47) % 238, (i * i * 7 + i * 5) % 34, 1, 1, '#fff4cb');
    for (let y = -11; y <= 11; y++) {
      const r = Math.round(Math.sqrt(130 - y * y));
      rect(184 - r, 48 + y, 2 * r, 1, y < 0 ? '#fff8d8' : '#ffe9a0');
    }
    for (const [strip, speed] of [[farCity, 90], [nearCity, 38]]) {
      const shift = Math.floor(time / speed) % TILE;
      ctx.drawImage(strip, -shift, 0);
      ctx.drawImage(strip, TILE - shift, 0);
    }
    rect(0, 104, 240, 5, '#c77f8f'); rect(0, 104, 240, 1, '#ffc3a6'); rect(0, 109, 240, 26, '#33205a');
    const road = Math.floor(time / 13);
    for (let i = 0; i < 8; i++) rect(((i * 34 - road) % 272 + 272) % 272 - 20, 123, 17, 2, '#ffe08c');
    for (let i = 0; i < 3; i++) {
      const x = ((i * 100 - Math.floor(time / 16)) % 300 + 300) % 300 - 30;
      rect(x, 62, 2, 43, '#1d1040'); rect(x - 6, 61, 9, 2, '#1d1040'); rect(x - 8, 63, 5, 2, '#fff2b8');
    }
    const bump = Math.floor(time / 170) % 4 === 0 ? 1 : 0;
    const x = 66, y = 71 + bump;
    // Body, roof sign, windows, doors.
    rect(x - 1, y - 1, 104, 43, '#1d1040'); rect(x + 1, y - 3, 100, 46, '#1d1040');
    rect(x, y, 102, 40, '#19b7c4'); rect(x + 2, y - 2, 98, 3, '#7ff0e6'); rect(x, y + 25, 102, 6, '#fff6e6'); rect(x, y + 31, 102, 9, '#0f8fa6');
    rect(x + 22, y - 12, 58, 11, '#1d1040'); rect(x + 23, y - 11, 56, 9, '#3b1d5e');
    for (let i = 0; i < 4; i++) {
      const wx = x + 5 + i * 19;
      rect(wx - 1, y + 4, 18, 19, '#1d1040'); rect(wx, y + 5, 16, 17, '#ffe2a0'); rect(wx, y + 5, 16, 3, '#fff6d4');
    }
    rect(x + 81, y + 4, 9, 34, '#1d1040'); rect(x + 82, y + 5, 7, 32, '#8fe6f0'); rect(x + 85, y + 5, 1, 32, '#1d1040');
    rect(x + 92, y + 4, 10, 18, '#1d1040'); rect(x + 93, y + 5, 9, 16, '#bdf4f6'); rect(x + 95, y + 6, 2, 10, '#ffffff');
    rect(x + 100, y + 27, 3, 4, '#fff2b8'); rect(x - 1, y + 27, 3, 4, '#ff4f74');
    ctx.globalAlpha = 0.3; rect(x + 103, y + 26, 34, 8, '#fff2b8'); rect(x + 103, y + 28, 50, 8, '#fff2b8'); ctx.globalAlpha = 1;
    // Passengers: he looks out of the second window, a cat sits in the third.
    const nod = Math.floor(time / 480) % 2;
    if (hasFace) {
      ctx.save();
      ctx.beginPath(); ctx.rect(x + 24, y + 5, 16, 17); ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(face, x + 23, y + 6 + nod, 18, 17);
      ctx.restore();
    } else {
      rect(x + 28, y + 9 + nod, 9, 9, '#f0b083'); rect(x + 27, y + 7 + nod, 10, 4, '#4a2622'); rect(x + 27, y + 9 + nod, 3, 6, '#4a2622');
      rect(x + 33, y + 12 + nod, 1, 2, '#2b1c3d'); rect(x + 36, y + 12 + nod, 1, 2, '#2b1c3d'); rect(x + 26, y + 18 + nod, 12, 4 - nod, '#7f9be6');
    }
    const cat = x + 47;
    rect(cat, y + 13, 9, 9, '#5b5470'); rect(cat, y + 10, 2, 3, '#5b5470'); rect(cat + 7, y + 10, 2, 3, '#5b5470');
    if (time % 2600 > 180) { rect(cat + 2, y + 15, 1, 2, '#ffe08c'); rect(cat + 6, y + 15, 1, 2, '#ffe08c'); }
    for (const wheel of [x + 16, x + 68]) {
      const wy = 109;
      rect(wheel, wy, 16, 10, '#1d1040'); rect(wheel + 2, wy - 2, 12, 14, '#1d1040');
      rect(wheel + 5, wy + 1, 6, 7, '#cbb8dc');
      if (Math.floor(time / 90) % 2) rect(wheel + 7, wy + 1, 2, 7, '#5b4a72'); else rect(wheel + 5, wy + 3, 6, 2, '#5b4a72');
    }
    for (let i = 0; i < 4; i++) {
      const age = (time / 1500 + i / 4) % 1;
      ctx.globalAlpha = 1 - age;
      heart(rect, x - 10 - age * 44, y + 27 - age * 20 + Math.sin(age * 8 + i) * 3, i % 2 ? '#ff4f74' : '#ff9ab0', '#ffe3e8');
      ctx.globalAlpha = 1;
    }
    SIGN.forEach((letter, at) => letter.forEach((row, top) => [...row].forEach((pixel, left) => {
      if (pixel === '#') rect(x + 27 + at * 8 + left, y - 10 + top, 1, 1, '#ffd884');
    })));
    heart(rect, x + 68, y - 10 + nod, '#ff4f74', '#ffd0d8');
  }

  const style = document.createElement('style');
  style.textContent = `
    #screen-help { position:fixed; z-index:100; inset:50% auto auto 50%; transform:translate(-50%,-50%);
      width:min(90vw,24rem); padding:1rem; line-height:1.8; box-shadow:0 0 0 100vmax #100e19bb }
    #fullscreen-game::before { content:"⛶"; font: bold 1.25rem/1 sans-serif; vertical-align:middle; margin-right:.35em }
    #loading { box-sizing:border-box; width:100vw; height:100dvh; max-width:none; max-height:none; margin:0; padding:0;
      border:0; color:#fff6e6; background:#33205a; text-align:center; overflow:hidden; outline:0;
      font:.75rem/1.7 "Press Start 2P",monospace }
    #loading[open] { display:flex; flex-direction:column; align-items:center; justify-content:center;
      background:linear-gradient(#2a1561 50%,#33205a 50%) }
    #loading::after { content:""; position:absolute; inset:0; pointer-events:none;
      box-shadow:inset 0 0 0 3px #160d17,inset 0 0 0 8px #91492d,inset 0 0 0 10px #ffcb83,inset 0 0 0 14px #241721 }
    #loading .ride { display:block; width:max(100vw,min(178dvh,150vw)); height:auto; flex:none; image-rendering:pixelated }
    #loading .panel-row { position:absolute; left:0; right:0; bottom:max(6dvh,env(safe-area-inset-bottom));
      display:grid; justify-items:center; gap:12px; padding:0 16px }
    #loading p { margin:0; max-width:34rem; color:#ffe5b8; padding:7px 14px; border:2px solid #dfac73; background:#241a21; box-shadow:0 2px #160d16 }
    #loading .hearts { display:flex; gap:7px }
    #loading .hearts i { width:21px; height:18px; background:#1d1040;
      clip-path:polygon(14% 0,43% 0,43% 17%,57% 17%,57% 0,86% 0,86% 17%,100% 17%,100% 50%,86% 50%,86% 67%,71% 67%,71% 83%,57% 83%,57% 100%,43% 100%,43% 83%,29% 83%,29% 67%,14% 67%,14% 50%,0 50%,0 17%,14% 17%) }
    #loading .hearts i.full { background:linear-gradient(#ff9ab0 30%,#ff4f74 30%) }
    #loading.failed .hearts { display:none }
    #loading button { min-height:48px; padding:0 20px; background:#ffcf8d; color:#2b1932; border:2px solid #fff0c0;
      box-shadow:inset 0 -4px #df835e,0 4px #1d1040; font:inherit; cursor:pointer }
    #loading button[hidden] { display:none }
    @media (orientation:portrait) { #loading .ride { width:190vw; margin-bottom:12dvh } #loading .panel-row { bottom:16dvh } }
    @media (orientation:landscape) { #loading .ride { margin-bottom:15dvh } #loading .panel-row { bottom:4.5dvh } }
    @media (max-height:420px) { #loading .ride { width:max(100vw,150dvh); margin:0; transform:translateY(-13dvh) } #loading .panel-row { bottom:17px; gap:7px } #loading { font-size:.625rem } }
    html:has(#loading[open]) { overflow:hidden }
  `;
  document.head.append(style);
  const modal = document.createElement('dialog');
  modal.id = 'loading';
  modal.setAttribute('aria-labelledby', 'load-message');
  modal.innerHTML = '<canvas class="ride" width="240" height="135" aria-hidden="true"></canvas>' +
    '<div class="panel-row"><div class="hearts" aria-hidden="true">' + '<i></i>'.repeat(7) + '</div>' +
    '<p id="load-message" role="status"></p><button type="button" hidden>Повторить</button></div>';
  document.body.append(modal);
  const ride = modal.querySelector('.ride').getContext('2d');
  const hearts = [...modal.querySelectorAll('.hearts i')];
  const message = modal.querySelector('p');
  const retry = modal.querySelector('button');
  let rideFrame;
  function animateRide() {
    cancelAnimationFrame(rideFrame);
    const started = performance.now();
    let last = -1000;
    const frame = now => {
      if (!modal.open) return;
      if (now - last > 55) {
        last = now;
        drawRide(ride, calm.matches ? 0 : now);
        const full = Math.floor((now - started) / 330) % 9;
        hearts.forEach((item, i) => item.classList.toggle('full', i < full || calm.matches));
      }
      if (!calm.matches || !hasFace) rideFrame = requestAnimationFrame(frame);
    };
    frame(started);
  }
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
    modal.classList.remove('failed');
    message.textContent = text;
    if (modal.open) return;
    modal.showModal();
    animateRide();
  }
  window.svetaLoading = {
    calm,
    show,
    fatal() {
      show('Игра не запустилась. Попробуй обновить страницу.');
      modal.classList.add('failed');
      retry.hidden = false;
      retry.textContent = 'Обновить';
      retry.onclick = () => location.reload();
    },
    hide() { modal.close(); },
    portrait(image, cropped = false) {
      const ctx = face.getContext('2d');
      if (cropped) ctx.drawImage(image, 0, 0);
      else ctx.drawImage(image, 846, 314, 184, 172, 0, 0, 184, 172);
      hasFace = true;
    },
    async untilReady(text, task) {
      for (;;) {
        show(text);
        try {
          const result = await task();
          modal.close();
          return result;
        } catch {
          modal.classList.add('failed');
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
  // iPhones have no full screen for pages, so do not offer what cannot work.
  button.hidden = !native;
  button.onclick = async () => {
    try {
      if (document.fullscreenElement === view) await document.exitFullscreen();
      else await view.requestFullscreen();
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
