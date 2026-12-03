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
            window.testRoom = this;
            beginRoom.call(this,wait);
            const self = this.game.players.get(this.local);
            const ctx = document.querySelector('#net-board canvas').getContext('2d');
            const xy = pos => [(pos-0x9cbe)%125,Math.floor((pos-0x9cbe)/125)];
            const [sx,sy] = xy(self.pos);
            window.openingColours = [...this.game.players.values()].map(p => {
              const [x,y] = xy(p.pos);
              return [...ctx.getImageData((9+x-sx)*8+3,(9+y-sy)*8,1,1).data].slice(0,3);
            });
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
        const colours = [[255,255,0],[0,255,255],[255,0,255],[0,255,0]];
        assert.deepEqual(await page.evaluate(()=>window.openingColours),colours.slice(0,count));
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
        assert.equal(await guest.evaluate(()=>window.testRoom.game.players.get(1).lives),5,
          'a guest waiting in a background tab must start with five lives');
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
        // Exercise both voluntary retirement and an actual final enemy contact.
        if (count === 3) await host.keyboard.press('Escape');
        else await host.evaluate(()=>{
          const game = window.testRoom.game;
          game.players.get(0).lives = 1;
          game.actors.get(0).pos = game.players.get(0).pos;
        });
        await mobile.waitForFunction(()=>!window.testRoom.game.players.get(0).lives);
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
        // Give the surviving player a clear lead and propagate it through their ordinary frame.
        await mobile.evaluate(()=>{window.testRoom.game.players.get(1).score += 25;});
        await host.waitForFunction(()=>window.testRoom.game.players.get(1).score >= 25);
        await mobile.locator('#pause').click();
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
          assert.deepEqual(await page.evaluate(()=>[...window.testRoom.game.players.values()].map(p=>[p.lives,p.score])),Array(count).fill([5,0]));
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
