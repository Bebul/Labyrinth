(() => {
  const protocol = 'labyrint-1';
  const clock = () => performance.now();
  const validIds = ids => Array.isArray(ids) && ids.length >= 2 && ids.length <= 4 &&
    ids[0] === 0 && ids.every((id,i) => Number.isInteger(id) && id >= 0 && id < 4 && (!i || ids[i-1] < id));

  class NetworkRoom {
    constructor(peer, invitation, events) {
      this.peer = peer;
      this.host = !invitation;
      this.local = this.host ? 0 : null;
      this.events = events;
      this.links = new Map();
      this.phase = 'lobby';
      this.openedAt = clock();
      this.heartbeat = setInterval(() => this.checkLinks(), 2000);
      peer.on('open', id => {
        if (this.closed) return;
        this.opened = true;
        if (this.host) {
          events.invite(id);
          this.roster();
        } else this.attach(peer.connect(invitation, {reliable:true, serialization:'json'}), 0);
      });
      peer.on('connection', channel => {
        const slot = [1,2,3].find(id => !this.links.has(id));
        if (this.host && this.phase === 'lobby' && slot) this.attach(channel, slot);
        else channel.on('open', () => {
          channel.send({type:'reject', reason:'Místnost je plná nebo hra už začala.'});
          // Let the guest receive the reason and close its side first.
          setTimeout(() => channel.close(), 1500);
        });
      });
      peer.on('error', () => {
        if (this.phase === 'lobby' || !this.opened) this.fail('Spojení se nepodařilo. Ověřte pozvánku a dostupnost sítě.');
      });
    }
    attach(channel, id) {
      const link = {channel, id, created:clock(), seen:clock(), ready:false, delay:0};
      this.links.set(id, link);
      channel.on('open', () => {
        link.seen = clock();
        if (this.host) {
          link.welcomeAt = clock();
          this.send(link, {type:'welcome', protocol, id});
        }
      });
      channel.on('data', msg => {
        if (this.closed || this.links.get(id) !== link || !msg || typeof msg.type !== 'string') return;
        link.seen = clock();
        if (msg.type === 'ping') this.send(link, {type:'pong'});
        else if (msg.type !== 'pong') this.message(link, msg);
      });
      channel.on('close', () => this.drop(link));
      channel.on('error', () => this.drop(link));
    }
    send(link, msg) {
      if (!link.channel.open) return;
      try { link.channel.send(msg); }
      catch { queueMicrotask(() => this.drop(link)); }
    }
    broadcast(msg, except) {
      for (const link of this.links.values()) if (link.ready && link.id !== except) this.send(link, msg);
    }
    roster() {
      const ids = [0, ...[...this.links.values()].filter(link => link.ready).map(link => link.id)].sort();
      this.ids = ids;
      this.broadcast({type:'roster', ids});
      this.events.lobby(ids, 0);
    }
    message(link, msg) {
      if (this.host) {
        if (msg.type === 'ready' && !link.ready) {
          if (msg.protocol !== protocol || this.phase !== 'lobby') {
            this.send(link, {type:'reject', reason:'Hra již začala nebo se liší verze hry.'});
            return;
          }
          link.ready = true;
          link.delay = Math.max(0, (clock() - link.welcomeAt) / 2);
          this.roster();
        } else if (link.ready && msg.type === 'prepared' && this.phase === 'preparing') {
          link.prepared = true;
          this.launchWhenPrepared();
        } else if (link.ready && msg.type === 'frame' && this.phase === 'game') {
          this.hostFrame(link.id, msg.frame);
        }
        return;
      }
      switch (msg.type) {
        case 'reject': return this.fail(msg.reason);
        case 'welcome':
          if (msg.protocol !== protocol) return this.fail('Verze síťové hry se liší. Obnovte stránku.');
          this.local = msg.id;
          link.ready = true;
          this.send(link, {type:'ready', protocol});
          break;
        case 'roster':
          if (this.phase === 'lobby') this.events.lobby(msg.ids, this.local);
          break;
        case 'prepare':
          if (this.phase !== 'lobby' || !validIds(msg.ids) || !msg.ids.includes(this.local)) return;
          this.prepare(msg.ids);
          this.send(link, {type:'prepared'});
          break;
        case 'go':
          if (this.phase === 'preparing') this.begin(msg.wait);
          break;
        case 'frame':
          if (this.phase === 'game') this.game.receive(msg.id, msg.frame);
          break;
        case 'reset':
          if (this.phase === 'game') this.game.confirmReset(msg.reset);
          break;
        case 'refill':
          if (this.phase === 'game') this.game.refill(msg.epoch);
          break;
        case 'retire':
          this.game?.retire(msg.id);
          break;
        case 'finish':
          if (this.phase === 'game') this.finish();
          break;
      }
    }
    start() {
      if (!this.host || this.phase !== 'lobby' || !validIds(this.ids)) return;
      this.prepare(this.ids);
      this.broadcast({type:'prepare', ids:this.ids});
    }
    prepare(ids) {
      this.phase = 'preparing';
      this.ids = ids;
      this.game = new Labyrinth.NetworkGame(ids, this.local);
      this.preparedAt = clock();
      this.events.preparing();
    }
    launchWhenPrepared() {
      const ready = [...this.links.values()].filter(link => link.ready);
      if (ready.some(link => !link.prepared)) return;
      const delay = Math.max(500, ...ready.map(link => link.delay * 2 + 150));
      for (const link of this.links.values()) if (link.prepared) {
        this.send(link, {type:'go', wait:Math.max(0, delay - link.delay)});
      }
      this.begin(delay);
    }
    begin(wait) {
      this.startsAt = clock() + wait;
      this.phase = 'game';
      this.events.start(this.game);
    }
    submit(frame) {
      if (this.host) this.hostFrame(this.local, frame);
      else this.send(this.links.get(0), {type:'frame', frame});
    }
    step(input, time) {
      if (this.phase !== 'game' || time < this.startsAt) return;
      const alive = this.game.players.get(this.local).lives > 0;
      const frame = this.game.tick(input);
      if (alive) this.submit(frame);
    }
    retire() {
      if (this.phase !== 'game' || !this.game.players.get(this.local).lives) return;
      this.game.retire(this.local);
      this.submit(this.game.snapshot());
    }
    hostFrame(id, frame) {
      if (id !== this.local && !this.game.receive(id, frame)) return;
      this.broadcast({type:'frame', id, frame:{state:frame.state, pickup:frame.pickup, epoch:frame.epoch}}, id);
      for (const reset of Array.isArray(frame.resets) ? frame.resets : []) {
        if (this.game.confirmReset(reset)) this.broadcast({type:'reset', reset});
      }
      const total = [...this.game.players.values()].reduce((sum,p) => sum + p.score, 0);
      if (total >= (this.game.epoch + 1) * 6500) {
        const epoch = this.game.epoch + 1;
        this.game.refill(epoch);
        this.broadcast({type:'refill', epoch});
      }
      this.checkFinish();
    }
    checkFinish() {
      if ([...this.game.players.values()].every(p => !p.lives)) {
        this.broadcast({type:'finish'});
        this.finish();
      }
    }
    finish() {
      this.phase = 'finished';
      this.events.finish(this.game.ranking());
      // Let the final reliable messages drain. Peers close on leaving results.
    }
    checkLinks() {
      if (this.closed || document.hidden || this.phase === 'finished') return;
      const now = clock();
      if ((!this.opened && now - this.openedAt > 120000) ||
          (this.phase === 'preparing' && now - this.preparedAt > 15000)) {
        return this.fail('Čas pro připojení vypršel. Založte novou hru.');
      }
      for (const link of this.links.values()) {
        if (link.ready ? now - link.seen > 15000 : now - link.created > 120000) this.drop(link);
        else this.send(link, {type:'ping'});
      }
    }
    drop(link) {
      if (this.closed || this.links.get(link.id) !== link) return;
      this.links.delete(link.id);
      link.channel.close();
      if (this.phase === 'finished') return;
      if (!this.host) return this.fail('Spojení s hostitelem se přerušilo. Partie skončila.');
      if (this.phase === 'lobby') this.roster();
      else if (link.ready && this.game) {
        this.game.retire(link.id);
        this.broadcast({type:'retire', id:link.id});
        if (this.phase === 'preparing') this.launchWhenPrepared();
        else this.checkFinish();
      }
    }
    fail(reason) {
      if (this.closed) return;
      this.close();
      this.events.error(reason);
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.phase = 'closed';
      clearInterval(this.heartbeat);
      this.peer.destroy();
    }
  }
  Labyrinth.NetworkRoom = NetworkRoom;
})();
