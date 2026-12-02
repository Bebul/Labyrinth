(() => {
  const $ = id => document.getElementById(id);
  const ctx = $('screen').getContext('2d');
  const held = new Set();
  const tune = Labyrinth.decode('tune');
  const records = [
    [2089, 'HONZAA'], [1500, 'JAKUB SIMEK'], [500, 'GARGAMEL'], [150, 'SMOULA'], [100, 'BOB A BOBEK']
  ];
  const defaultKeys = ['KeyO', 'KeyP', 'KeyQ', 'KeyA', 'KeyR'];
  const layouts = {
    2: [['KeyZ','KeyX','KeyQ','KeyA'], ['Enter','KeyP','KeyK','KeyL']],
    3: [['KeyZ','KeyX','KeyQ','KeyA'], ['KeyM','ShiftRight','KeyU','KeyJ']],
    4: [['KeyA','KeyS','Digit1','KeyQ'], ['KeyL','Enter','Digit9','KeyO']]
  };
  const labels = ['vlevo', 'vpravo', 'nahoru', 'dolů', 'návrat do menu'];
  const directions = [2, 1, 3, 4];
  function drawLegend() {
    const icons = document.querySelectorAll('canvas[data-tile]');
    const tiles = Labyrinth.decode('tiles');
    const display = new Labyrinth.Display('menu');
    const sheet = document.createElement('canvas');
    sheet.width = 256;
    sheet.height = 192;
    icons.forEach((canvas, column) => {
      const start = Number(canvas.dataset.tile) * 9;
      display.glyph(column, 0, tiles, start, tiles[start + 8]);
    });
    display.paint(sheet.getContext('2d'));
    icons.forEach((canvas, column) => {
      canvas.getContext('2d').drawImage(sheet, column * 8, 0, 8, 8, 0, 0, 8, 8);
    });
  }
  let keys = defaultKeys.slice();
  let scene, game, view, resumeScene, remap, padDirection, soundContext;
  let next = 0, nextNote = 0, note = 23, ring = 0, digit = 3, colour = 7, pendingScore;
  let gamepad = false, previousFlash;
  function show(sceneName, status, help) {
    scene = sceneName;
    $('status').textContent = status;
    $('controls').textContent = help;
    const menu = scene === 'menu';
    const setup = scene === 'setup';
    for (const id of ['solo','duo','menuOptions']) $(id).hidden = !menu;
    for (const id of ['presetLabel','playDuo']) $(id).hidden = !setup;
    $('pause').hidden = !['game','pause'].includes(scene);
    $('pause').textContent = scene === 'pause' ? 'Pokračovat' : 'Pauza';
    $('menu').hidden = menu || scene === 'record';
    $('record').hidden = scene !== 'record';
    document.querySelector('.pad').hidden = scene !== 'game' || game.duo;
    held.clear();
    padDirection = 0;
    if (scene === 'game') $('screen').focus({preventScroll: true});
  }
  function audioOn() {
    if (!$('sound').checked) return;
    if (!soundContext) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (Context) soundContext = new Context();
    }
    soundContext?.resume().catch(() => {});
  }
  function tone(delay, count, repeats = 1) {
    const frequency = 3500000 / (2 * (delay * 4 + 118));
    const duration = (count + 1) / frequency;
    if (soundContext?.state === 'running' && $('sound').checked) {
      const begin = soundContext.currentTime;
      for (let i = 0; i < repeats; i++) {
        const osc = soundContext.createOscillator(), gain = soundContext.createGain();
        osc.type = 'square';
        osc.frequency.value = frequency;
        gain.gain.value = 0.045;
        osc.connect(gain).connect(soundContext.destination);
        const start = begin + i * (duration + .001);
        osc.start(start);
        osc.stop(start + duration);
        osc.onended = () => { osc.disconnect(); gain.disconnect(); };
      }
    }
    return repeats * (duration * 1000 + 1);
  }
  function keyName(code) {
    return code.replace(/^Key|^Digit/, '').replace('Arrow','').replace('ShiftRight','Shift');
  }
  function renderMenu() {
    view = new Labyrinth.Display('menu');
    records.forEach(([score, name], i) => {
      const y = 17 + i;
      const attr = view.bytes[6144 + 32*y + 7];
      view.text(7, y, name.padEnd(12), attr);
      view.text(2, y, String(score).padEnd(5), view.bytes[6144 + 32*y + 2]);
    });
    keys.forEach((code, i) => {
      const {glyph} = Labyrinth.spectrumKey(code);
      const y = 17 + i;
      const attr = view.bytes[6144 + y * 32 + 28];
      if (glyph >= 0x90) view.glyph(28, y, Labyrinth.keyGlyphs, (glyph - 0x90) * 8, attr);
      else view.text(28, y, String.fromCharCode(glyph), attr);
    });
    view.paint(ctx);
  }
  function menu(score = 0) {
    if (score >= records[4][0]) {
      pendingScore = score;
      show('record', 'Nový rekord', score + ' bodů');
      $('name').value = '';
      $('name').focus();
      return;
    }
    renderMenu();
    show('menu', 'Hlavní menu', 'Sbírej body. Se srdcem můžeš na chvíli chytat pronásledovatele. R mění klávesy, J zapne gamepad.');
    next = nextNote = performance.now() + 80;
  }
  function selection() {
    audioOn();
    view = new Labyrinth.Display('controls');
    view.paint(ctx);
    show('setup', 'Dva hráči', 'Vyber ovládání obou hráčů, nebo stiskni číslo 1 až 4.');
  }
  function help() {
    return game.duo ? $('preset').selectedOptions[0].textContent + '. Esc pozastaví hru.' :
      'Pohyb šipkami nebo ' + keys.slice(0, 4).map(keyName).join(' / ') + '. Postava jde dál i po uvolnění klávesy.';
  }
  function start(duo) {
    audioOn();
    game = new Labyrinth.Game(duo, game);
    view = new Labyrinth.Display(duo ? 'duo' : 'solo');
    if (duo) run();
    else {
      digit = 3;
      show('count', 'Jeden hráč', help());
      next = performance.now();
    }
  }
  function run() {
    show('game', game.duo ? 'Dva hráči' : 'Jeden hráč', help());
    game.start(view);
    view.paint(ctx);
    next = performance.now() + (game.duo ? 47 : 88);
  }
  function joystick() {
    const pad = navigator.getGamepads?.()[0];
    if (!pad) return 0;
    if (pad.buttons[15]?.pressed || pad.axes[0] > .45) return 1;
    if (pad.buttons[14]?.pressed || pad.axes[0] < -.45) return 2;
    if (pad.buttons[12]?.pressed || pad.axes[1] < -.45) return 3;
    if (pad.buttons[13]?.pressed || pad.axes[1] > .45) return 4;
    return 0;
  }
  function direction() {
    const side = game.active, preset = Number($('preset').value);
    if (game.duo && preset === 1 && side === 1) return joystick();
    if (!game.duo && gamepad) {
      const joy = joystick();
      if (joy) return joy;
    }
    if (!game.duo) {
      if (padDirection) return padDirection;
      for (const [i, arrow] of ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].entries()) {
        if (held.has(arrow)) return directions[i];
      }
    }
    const binds = game.duo && preset !== 1 ? layouts[preset][side] : keys;
    for (let i = 0; i < 4; i++) if (held.has(binds[i])) return directions[i];
    return 0;
  }
  function pause() {
    if (scene === 'pause') {
      show(resumeScene, game.duo ? 'Dva hráči' : 'Jeden hráč', help());
      next = performance.now() + 80;
    } else if (scene === 'game') {
      resumeScene = scene;
      show('pause', 'Pauza', 'Pokračuj tlačítkem nebo klávesou Esc.');
    }
  }
  function ringFrame() {
    const palette = labyrinthData.frameColours;
    function perimeter(start, width, height, attr) {
      let p = start;
      for (const [count, step] of [[width,1],[height,32],[width,-1],[height-1,-32]]) {
        for (let i=0; i<count; i++) {
          view.bytes[p-0x4000] = attr;
          if (i+1<count) p += step;
        }
      }
    }
    perimeter(0x5822, 28, 15, palette[ring]);
    const inner = palette[(ring+1)%palette.length];
    perimeter(0x5843, 26, 13, inner);
    perimeter(0x5a13, 11, 7, inner);
    ring = (ring + 2) % palette.length;
  }
  function finish() {
    const score = game.duo ? Math.max(...game.savedScore) : game.players[0].score;
    tone(1642, 21);
    menu(score);
  }
  // Keep the game clock between animation frames. After a background stall
  // resume at normal speed instead of replaying a backlog of unseen moves.
  function advanceDeadline(deadline, time, duration) {
    if (time - deadline > 250) return time + duration;
    return deadline + duration;
  }
  function tick(time) {
    if (document.hidden) { requestAnimationFrame(tick); return; }
    let dirty = false;
    if (scene === 'menu' && time >= nextNote) {
      const i = note * 4;
      const duration = tone(tune[i]*256+tune[i+1], tune[i+2]*256+tune[i+3]);
      nextNote = advanceDeadline(nextNote, time, duration);
      note = (note + 1) % (tune.length / 4);
    }
    if (time >= next) {
      if (scene === 'menu') {
        ringFrame(); next = advanceDeadline(next, time, 80); dirty = true;
      } else if (scene === 'count') {
        if (digit < 0) run();
        else {
          view = new Labyrinth.Display('solo');
          view.large(String(digit--), 7, 6, 109);
          next = advanceDeadline(next, time, tone(1642, 21, 4)); dirty = true;
        }
      } else if (scene === 'game') {
        game.next(direction(), view);
        const length = game.beeps ? tone(1642, 21, game.beeps) : 0;
        next = advanceDeadline(next, time, (game.duo ? 47 : 88) + length);
        dirty = true;
        if (game.finished) {
          show('over', 'Konec hry', 'Po nápisu GAMEOVER se klávesou vrať do menu.');
          colour = 7;
        }
      } else if (scene === 'over') {
        if (colour >= 0) {
          const attr = 64 + 9 * colour--;
          [...'GAMEOVER'].forEach((ch, i) => view.large(ch, (i%4)*8, 4+8*Math.floor(i/4), attr));
          next = advanceDeadline(next, time, tone(1642, 21, 4) + (colour < 0 ? 1750 : 0));
          dirty = true;
        } else show('ended', 'Konec hry', 'Stiskni klávesu nebo zvol Do menu.');
      }
    }
    const flash = Boolean(Math.floor(time / 320) % 2);
    if (view && (dirty || previousFlash !== flash)) view.paint(ctx, flash);
    previousFlash = flash;
    requestAnimationFrame(tick);
  }
  const goBack = () => {
    if (scene === 'ended' || scene === 'over') finish();
    else menu(scene === 'game' || scene === 'pause' ? game.players[game.active].score : 0);
  };
  function redefine() {
    audioOn();
    remap = [];
    show('redef', 'Vlastní klávesy', 'Stiskni klávesu pro pohyb vlevo.');
  }
  function selectJoystick() {
    audioOn();
    gamepad = true;
    tone(1642, 65);
    $('controls').textContent = 'Gamepad zapnut. Stiskni 1 pro start.';
  }
  function saveTape() {
    const bytes = Labyrinth.createTape(records, keys, gamepad);
    const url = URL.createObjectURL(new Blob([bytes], {type: 'application/octet-stream'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'LABYRINT.tap';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    $('controls').textContent = 'Kazeta LABYRINT.tap obsahuje sedm původních bloků, aktuální rekordy a nastavení kláves.';
  }
  $('solo').onclick = () => start(false);
  $('duo').onclick = selection;
  $('playDuo').onclick = () => start(true);
  $('pause').onclick = pause;
  $('menu').onclick = goBack;
  $('redefine').onclick = redefine;
  $('joystick').onclick = selectJoystick;
  $('saveTape').onclick = saveTape;
  $('sound').onchange = () => $('sound').checked ? audioOn() : soundContext?.suspend();
  $('record').onsubmit = e => {
    e.preventDefault();
    const name = $('name').value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').slice(0, 11);
    records.unshift([pendingScore, name]); records.sort((a,b) => b[0]-a[0]); records.length = 5;
    menu();
  };
  for (const button of document.querySelectorAll('[data-dir]')) {
    button.onpointerdown = e => { button.setPointerCapture(e.pointerId); padDirection = Number(button.dataset.dir); };
    button.onlostpointercapture = () => { padDirection = 0; };
  }
  window.addEventListener('keydown', e => {
    if (scene === 'record' || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return;
    if (scene !== 'redef' && e.target.matches?.('button, summary, input[type="checkbox"]') &&
        (e.code === 'Space' || e.code === 'Enter')) return;
    if (scene === 'setup' && (e.target.tagName === 'SELECT' || e.key === 'Enter' && e.target.tagName === 'BUTTON')) return;
    if (e.key.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    held.add(e.code);
    if (e.repeat) return;
    audioOn();
    if (scene === 'menu') {
      if (e.code === 'Digit1') start(false);
      if (e.code === 'Digit2') selection();
      if (e.code === 'KeyJ') selectJoystick();
      if (e.code === 'KeyR') redefine();
      if (e.code === 'KeyS') saveTape();
    } else if (scene === 'redef') {
      if (!Labyrinth.spectrumKey(e.code)) {
        $('controls').textContent = 'Pro „' + labels[remap.length] + '“ použij písmeno, číslici, Shift, mezerník nebo Enter.';
        return;
      }
      remap.push(e.code); tone(1642,65);
      if (remap.length === 5) { keys = remap; gamepad = false; menu(); }
      else $('controls').textContent = 'Stiskni klávesu pro ' + labels[remap.length] + '.';
    } else if (scene === 'setup' && /^Digit[1-4]$/.test(e.code)) {
      $('preset').value = e.code.slice(-1); start(true);
    } else if (scene === 'ended') finish();
    else if (e.code === 'Escape') pause();
    else if (scene === 'game' && e.code === keys[4]) goBack();
  });
  window.addEventListener('keyup', e => held.delete(e.code));
  window.addEventListener('blur', () => { held.clear(); padDirection = 0; if (scene === 'game') pause(); });
  drawLegend();
  menu();
  requestAnimationFrame(tick);
})();
