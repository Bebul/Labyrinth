// Optional real WebRTC integration test. Requires playwright, peer and express.
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const {fork} = require('node:child_process');
const {once} = require('node:events');

if (process.argv[2] === 'signal') {
  const app = require('express')();
  const server = http.createServer(app);
  app.use('/signal', require('peer').ExpressPeerServer(server, {path:'/'}));
  app.use(require('express').static(path.join(__dirname,'..')));
  server.listen(0,'127.0.0.1',() => process.send(server.address().port));
} else run().catch(err => {console.error(err); process.exitCode = 1;});

async function checkAppearance(page) {
  const {local, sprites, borders, ownSpriteOnTop} = await page.evaluate(() => {
    const view = window.testView;
    const game = view.game;
    const local = game.local;
    const players = [...game.players.values()];
    const own = game.players.get(local);
    const saved = players.map(({pos,lives,energy}) => ({pos,lives,energy}));
    const enemyStart = game.actors[0].pos;
    const ctx = view.cards.get(local).ctx;
    const atlas = Labyrinth.decode('tiles');
    const readTile = player => {
      const offset = player.pos - (own.pos - 9 * 126);
      return ctx.getImageData(8 * (offset % 125), 8 * Math.floor(offset / 125), 8, 8).data;
    };
    try {
      players.forEach(p => { p.lives = 0; });
      view.paint();
      const background = players.map(readTile);
      players.forEach((p,i) => { p.lives = saved[i].lives; });
      const sprites = [17,16].map(tile => {
        players.forEach(p => { p.energy = tile === 16 ? 70 : 0; });
        view.paint();
        return players.map((player,i) => {
          const pixels = readTile(player);
          const ink = [...pixels.slice(12,15)];
          const rgba = [...ink,255];
          const valid = pixels.every((value,j) => {
            const pixel = j >> 2;
            const on = atlas[9 * tile + (pixel >> 3)] & (128 >> (pixel % 8));
            return value === (on ? rgba[j % 4] : background[i][j]);
          });
          return {ink,valid};
        });
      });
      const guest = players.find(p => p.id !== local);
      const ownSprite = readTile(own);
      guest.pos = own.pos;
      game.actors[0].pos = own.pos;
      view.paint();
      const ownSpriteOnTop = readTile(own).every((value,i) => value === ownSprite[i]);
      const canvas = view.cards.get(guest.id).ctx.canvas;
      function borderAt(dx,dy,alive = true) {
        guest.pos = own.pos + dx + 125 * dy;
        guest.lives = alive ? 20 : 0;
        view.paint();
        const {borderTopColor, borderTopWidth, boxShadow} = getComputedStyle(canvas);
        const {x,y,width,height} = canvas.getBoundingClientRect();
        return {colour:borderTopColor, thickness:borderTopWidth, glow:boxShadow !== 'none', bounds:[x,y,width,height]};
      }
      const borders = [
        borderAt(10,0), borderAt(9,0), borderAt(9,9), borderAt(9,10),
        borderAt(-9,-9), borderAt(-10,-9), borderAt(-9,-9,false)
      ];
      return {local,sprites,borders,ownSpriteOnTop};
    } finally {
      game.actors[0].pos = enemyStart;
      players.forEach((p,i) => Object.assign(p,saved[i]));
      view.paint();
    }
  });
  assert.ok(ownSpriteOnTop,'the local powered sprite covers both the enemy and the other player');
  const others = [[97,237,119],[151,182,255],[117,244,255]];
  for (const pose of sprites) {
    let other = 0;
    assert.deepEqual(pose,pose.map((_,i) => ({ink:i === local ? [0,0,0] : others[other++],valid:true})));
  }
  assert.deepEqual(borders.map(b => b.glow),[false,true,true,false,true,false,false]);
  assert.equal(borders[0].colour,'rgb(72, 88, 77)');
  assert.equal(borders[1].colour,'rgb(97, 237, 119)');
  assert.ok(borders.every(b => b.thickness === '2px'));
  assert.ok(borders.every(b => b.bounds.every((value,i) => value === borders[0].bounds[i])));
}

async function run() {
  const signaling = fork(__filename,['signal']);
  let browser;
  try {
    const [port] = await once(signaling,'message');
    const url = 'http://127.0.0.1:' + port + '/';
    browser = await require('playwright').chromium.launch({
      executablePath:process.env.CHROME_PATH, headless:true
    });
    const errors = [];
    async function open(address, mobile) {
      const page = await browser.newPage(mobile ? {viewport:{width:390,height:844},hasTouch:true,isMobile:true} : {});
      page.setDefaultTimeout(10000);
      page.on('pageerror', err => errors.push(err.message));
      // Override signaling in the test document only. Every game message uses a real RTCDataChannel.
      await page.route('**/src/network-room.js*',async route => {
        const response = await route.fetch();
        const testConfig = `
          Labyrinth.peerOptions = {host:'127.0.0.1', port:${port},path:'/signal',secure:false,config:{iceServers:[]}};
          const beginRoom = Labyrinth.NetworkRoom.prototype.begin;
          Labyrinth.NetworkRoom.prototype.begin = function(wait) {
            if (!window.testView) {
              const paint = Labyrinth.NetworkView.prototype.paint;
              Labyrinth.NetworkView.prototype.paint = function() {
                window.testView = this;
                paint.call(this);
              };
            }
            window.testRoom = this;
            beginRoom.call(this,wait);
          };`;
        await route.fulfill({response,body:await response.text()+testConfig});
      });
      await page.goto(address);
      return page;
    }
    const names = ['Jana','Jiří Novák','Anna','Petr'];
    async function join(page, name) {
      await page.locator('#net-name').fill(name);
      await page.locator('#net-join').click();
    }
    for (const count of [2,3,4]) {
      const host = await open(url,false);
      await host.locator('#online').click();
      await host.locator('#net-name').fill(names[0]);
      await host.locator('#net-create').click();
      await host.locator('#net-qr').waitFor();
      assert.ok(await host.locator('#net-start').isDisabled());
      const invite = await host.locator('#net-url').inputValue();
      assert.match(invite, /#room=.+/);
      const pages = [host];
      for (let i=1;i<count;i++) {
        const page = await open(i === 1 ? url : invite, i===1);
        if (i === 1) {
          await page.locator('#online').click();
          await page.locator('#net-room').fill(count === 3 ? invite : (await host.locator('#net-code').textContent()).toLowerCase());
        }
        await join(page,names[i]);
        pages.push(page);
        await host.waitForFunction(name => document.querySelector('#net-players').textContent.includes(name), names[i]);
      }
      async function rejectExtra() {
        const extra = await open(invite,false);
        await join(extra,'Pátý hráč');
        await extra.waitForFunction(() => /plná|začala/.test(document.querySelector('#controls').textContent));
        await extra.close();
      }
      if (count === 4) await rejectExtra();
      // A guest can open the invitation and switch back to chat before the host starts.
      const guest = pages[1];
      if (count === 2) await guest.evaluate(()=>{
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await host.locator('#net-start').click();
      for (const page of pages) {
        await page.locator('#net-board canvas').first().waitFor();
        assert.equal(await page.locator('#net-board canvas').count(),count);
        await checkAppearance(page);
        const sizes = await page.locator('#net-board canvas').evaluateAll(nodes=>nodes.map(c=>({
          w:c.width,x:c.getBoundingClientRect().x,y:c.getBoundingClientRect().y,
          right:c.getBoundingClientRect().right, rgb:[...c.getContext('2d').getImageData(0,0,c.width,c.height).data]
            .filter((_,i)=>i%4===0).some(v=>v>0)
        })));
        assert.deepEqual(sizes.map(c=>c.w),[152,...Array(count-1).fill(104)]);
        assert.ok(sizes[0].right < sizes[1].x);
        assert.ok(sizes.every(c=>c.rgb));
        for (let i=2;i<count;i++) assert.ok(sizes[i].y > sizes[i-1].y);
      }
      if (count === 2) {
        assert.equal(await guest.evaluate(()=>window.testRoom.game.players.get(1).lives),20,
          'a guest waiting in a background tab must start with twenty lives');
        await guest.evaluate(()=>{
          delete document.hidden;
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await guest.keyboard.press('p');
        await host.waitForFunction(()=>window.testRoom.game.players.get(1).score > 0);
        await guest.keyboard.press('ArrowLeft');
        await host.waitForFunction(()=>window.testRoom.game.players.get(1).direction === 2);
      }
      const mobile = pages[1];
      assert.ok(await mobile.locator('.pad').isVisible());
      assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
      await mobile.waitForFunction(()=>window.testRoom.game.players.get(1).seq > 0);
      if (count === 2) {
        // Delay outbound state only; the player's next step must already show
        // the turn while their first moved frame is still in flight.
        await mobile.evaluate(()=>{
          const room = window.testRoom;
          const send = room.send.bind(room);
          window.movements = [];
          room.send = (link,msg) => {
            if (msg.type !== 'frame') return send(link,msg);
            const moved = msg.frame.state.direction === 1;
            if (moved) window.movements.push(['local',msg.frame.state.seq,performance.now()]);
            setTimeout(()=>{
              if (moved) window.movements.push(['sent',msg.frame.state.seq,performance.now()]);
              if (!room.closed) send(link,msg);
            },250);
          };
        });
        await mobile.locator('[data-dir="1"]').tap();
        await mobile.waitForFunction(()=>window.movements.some(e=>e[0]==='sent'));
        const log = await mobile.evaluate(()=>window.movements);
        assert.equal(log[0][0],'local');
        assert.ok(log.find(e=>e[0]==='sent')[2] - log[0][2] >= 240);
        await host.waitForFunction(()=>window.testRoom.game.players.get(1).direction===1);
        await host.close();
        await mobile.waitForFunction(()=>document.querySelector('#controls').textContent.includes('hostitelem'));
      } else {
        if (count === 3) await rejectExtra();
        await host.evaluate(()=>{
          const host = window.testRoom.game.players.get(0);
          host.score = 125;
          host.energy = 70;
        });
        await mobile.waitForFunction(()=>window.testRoom.game.players.get(0).energy > 0);
        await mobile.evaluate(()=>{
          const player = window.testRoom.game.players.get(1);
          player.pos = 0xb942;
          player.energy = 70;
        });
        await mobile.keyboard.press('p');
        for (const page of pages) await page.waitForFunction(()=>{
          const game = window.testRoom.game;
          const [host, guest] = game.players.values();
          return host.pos === guest.pos && host.energy > 0 && guest.energy > 0 && game.totalScore(guest) === 0 &&
            game.remainingLives(host) === 20 && game.remainingLives(guest) === 20;
        });
        await host.evaluate(()=>{window.testRoom.game.players.get(0).energy = 0;});
        for (const page of pages) await page.waitForFunction(()=>{
          const game = window.testRoom.game;
          const host = game.players.get(0);
          return game.totalScore(game.players.get(1)) === 100 && game.remainingLives(host) === 19 &&
            host.energy > 0 && host.energy <= 20;
        });
        await host.waitForFunction(()=>window.testRoom.game.players.get(0).energy === 0);
        // Exercise both voluntary retirement and an actual final enemy contact.
        if (count === 3) await host.keyboard.press('Escape');
        else await host.evaluate(()=>{
          const game = window.testRoom.game;
          const host = game.players.get(0);
          host.lives = host.duelDamage + 1;
          game.actors[0].pos = host.pos;
        });
        await mobile.waitForFunction(()=>{
          const game = window.testRoom.game;
          return !game.remainingLives(game.players.get(0));
        });
        if (count === 4) {
          const hidden = pages[3];
          await hidden.keyboard.press('o');
          await hidden.waitForFunction(()=>window.testRoom.game.players.get(3).direction === 2);
          await hidden.evaluate(()=>{
            Object.defineProperty(document,'hidden',{configurable:true,value:true});
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await mobile.waitForFunction(()=>!window.testRoom.game.players.get(3).lives);
        }
        await pages[2].close();
        await mobile.waitForFunction(()=>!window.testRoom.game.players.get(2).lives);
        const seq = await mobile.evaluate(()=>window.testRoom.game.players.get(1).seq);
        await mobile.waitForFunction(n=>window.testRoom.game.players.get(1).seq > n, seq);
        // A tie leaves the survivor playing. A strict lead ends the round.
        await mobile.evaluate(()=>{window.testRoom.game.players.get(1).score = 25;});
        await host.waitForFunction(()=>{
          const room = window.testRoom;
          return room.phase === 'game' && room.game.totalScore(room.game.players.get(1)) === 125;
        });
        await mobile.evaluate(()=>{window.testRoom.game.players.get(1).score++;});
        for (const page of pages.filter(p=>!p.isClosed())) {
          await page.locator('#net-results tbody tr').first().waitFor();
          assert.equal(await page.locator('#net-results tbody tr').count(),count);
          assert.deepEqual(await page.locator('#net-results tbody tr').allTextContents(),await host.locator('#net-results tbody tr').allTextContents());
        }
        assert.equal(await host.locator('#net-winner').textContent(),'Vyhrává '+names[1]);
        assert.equal(await host.locator('#net-results tbody tr').first().locator('td').nth(1).textContent(),names[1]);
        // A new guest takes the freed seat. The completed scoreboard keeps the old name.
        const replacement = await open(invite,false);
        await join(replacement,'Zuzana');
        pages.push(replacement);
        await host.waitForFunction(()=>document.querySelector('#net-players').textContent.includes('Zuzana'));
        assert.ok((await host.locator('#net-results tbody').textContent()).includes('Anna'));
        const survivors = pages.filter(p=>!p.isClosed());
        await host.getByRole('button',{name:'Spustit další partii'}).click();
        for (const page of survivors) {
          await page.locator('#net-board canvas').first().waitFor();
          assert.equal(await page.locator('#net-board canvas').count(),count);
          assert.deepEqual(await page.evaluate(()=>{
            const game = window.testRoom.game;
            return [...game.players.values()].map(p=>[game.remainingLives(p),game.totalScore(p)]);
          }),Array(count).fill([20,0]));
        }
        for (const page of survivors) await page.keyboard.press('Escape');
        await host.locator('#net-results tbody tr').first().waitFor();
        assert.equal(await host.locator('#net-results tbody tr').count(),count);
        assert.equal(await host.locator('#net-results tbody tr.winner').count(),count);
        assert.match(await host.locator('#net-winner').textContent(),/První místo sdílejí.*Zuzana/);
        assert.equal(await host.locator('#net-url').inputValue(),invite);
      }
      for (const page of pages) if (!page.isClosed()) await page.close();
      console.log(count + ' players: real WebRTC, lobby, views and end of session passed.');
    }
    assert.deepEqual(errors,[]);
  } finally {
    if (browser) await browser.close();
    signaling.kill();
  }
}
