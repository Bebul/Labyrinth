(() => {
  const protocol = 'labyrint-8';
  const clock = () => performance.now();
  const validIds = ids => Array.isArray(ids) && ids.length >= 2 && ids.length <= 4 &&
    ids[0] === 0 && ids.every((id,i) => Number.isInteger(id) && id >= 0 && id < 4 && (!i || ids[i-1] < id));

  class NetworkRoom {
    constructor(peer, invitation, name, events) {
      this.name = name;
      this.round = 0;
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
      this.names = Object.fromEntries(ids.map(id => [id, id === 0 ? this.name : this.links.get(id).name]));
      this.broadcast({type:'roster', ids, names:this.names});
      this.events.lobby(ids, 0, this.names);
    }
    message(link, msg) {
      if (this.host) {
        if (msg.type === 'ready' && !link.ready) {
          if (msg.protocol !== protocol || this.phase !== 'lobby') {
            this.send(link, {type:'reject', reason:'Hra již začala nebo se liší verze hry.'});
            return;
          }
          if (typeof msg.name !== 'string' || !msg.name.trim() || msg.name.length > 24) {
            this.send(link, {type:'reject', reason:'Zadej jméno do 24 znaků.'});
            return;
          }
          link.name = msg.name.trim();
          link.ready = true;
          link.delay = Math.max(0, (clock() - link.welcomeAt) / 2);
          this.roster();
        } else if (link.ready && msg.type === 'prepared' && this.phase === 'preparing' && msg.round === this.round) {
          link.prepared = true;
          this.launchWhenPrepared();
        } else if (link.ready && msg.type === 'frame' && this.phase === 'game' && msg.round === this.round) {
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
          this.send(link, {type:'ready', protocol, name:this.name});
          break;
        case 'roster':
          if (this.phase === 'lobby') {
            this.names = msg.names;
            this.events.lobby(msg.ids, this.local, this.names);
          }
          break;
        case 'prepare':
          if (this.phase !== 'lobby' || !validIds(msg.ids) || !msg.ids.includes(this.local)) return;
          this.prepare(msg.ids, msg.round);
          this.send(link, {type:'prepared', round:this.round});
          break;
        case 'go':
          if (this.phase === 'preparing') this.begin(msg.wait);
          break;
        case 'frame':
          if (this.phase === 'game' && msg.round === this.round) this.game.receive(msg.id, msg.frame);
          break;
        case 'duels':
          if (this.phase === 'game' && msg.round === this.round) this.game.applyDuels(msg.duels);
          break;
        case 'refill':
          if (this.phase === 'game') this.game.refill(msg.epoch);
          break;
        case 'retire':
          this.game?.retire(msg.id);
          break;
        case 'finish':
          if (this.phase === 'game') this.finish(msg.ranking);
          break;
      }
    }
    start() {
      if (!this.host || this.phase !== 'lobby' || !validIds(this.ids)) return;
      this.prepare(this.ids, this.round + 1);
      this.broadcast({type:'prepare', ids:this.ids, round:this.round});
    }
    prepare(ids, round) {
      this.round = round;
      for (const link of this.links.values()) link.prepared = false;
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
      else this.send(this.links.get(0), {type:'frame', round:this.round, frame});
    }
    step(input, time) {
      if (this.phase !== 'game' || time < this.startsAt) return;
      const frame = this.game.tick(input);
      if (frame) this.submit(frame);
    }
    retire() {
      if (this.phase !== 'game' || !this.game.remainingLives(this.game.players.get(this.local))) return;
      this.game.retire(this.local);
      this.submit(this.game.snapshot());
    }
    hostFrame(id, frame) {
      if (id !== this.local && !this.game.receive(id, frame)) return;
      const {state, pickup, epoch, enemies} = frame;
      this.broadcast({type:'frame', id, round:this.round, frame:{state, pickup, epoch, enemies}}, id);
      const duels = this.game.resolveDuels();
      if (duels.length) {
        this.game.applyDuels(duels);
        this.broadcast({type:'duels', round:this.round, duels});
      }
      const total = [...this.game.players.values()].reduce((sum,p) => sum + this.game.totalScore(p), 0);
      if (total >= (this.game.epoch + 1) * 6500) {
        const nextEpoch = this.game.epoch + 1;
        this.game.refill(nextEpoch);
        this.broadcast({type:'refill', epoch:nextEpoch});
      }
      this.checkFinish();
    }
    checkFinish() {
      const alive = [...this.game.players.values()].filter(p => this.game.remainingLives(p) > 0);
      if (alive.length > 1) return;
      const ranking = this.game.ranking().map(p => ({...p, name:this.names[p.id]}));
      if (alive.length && (ranking[0].id !== alive[0].id || ranking[1]?.place === 1)) return;
      this.broadcast({type:'finish', ranking});
      this.finish(ranking);
      this.roster();
    }
    finish(ranking) {
      this.phase = 'lobby';
      this.events.finish(ranking);
    }
    checkLinks() {
      if (this.closed || document.hidden) return;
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
