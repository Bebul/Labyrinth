(() => {
  const $ = id => document.getElementById(id);
  let transport;
  function loadTransport() {
    if (!transport) transport = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'src/vendor/network.min.js';
      script.onload = () => resolve(globalThis.LabyrinthTransport);
      script.onerror = () => { transport = null; script.remove(); reject(new Error('Síťovou knihovnu se nepodařilo načíst.')); };
      document.head.append(script);
    });
    return transport;
  }
  class NetworkUI {
    constructor(show, menu, direction, beep) {
      this.show = show;
      this.menu = menu;
      this.direction = direction;
      this.beep = beep;
      this.generation = 0;
      $('net-start').onclick = () => this.room?.start();
      $('net-copy').onclick = async () => {
        try {
          await navigator.clipboard.writeText($('net-url').value);
          $('net-copy').textContent = 'Zkopírováno';
        } catch { $('net-url').focus(); $('net-url').select(); }
      };
      $('net-share').onclick = async () => {
        try { await navigator.share({title:'Labyrint', url:$('net-url').value}); }
        catch (err) { if (err.name !== 'AbortError') $('net-url').select(); }
      };
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.hasPlayed) this.retire();
      });
      window.addEventListener('pagehide', () => this.room?.close());
    }
    async open(invitation) {
      this.clear();
      const generation = this.generation;
      this.show('netLobby', 'Síťová místnost', 'Navazuji spojení…');
      $('net-invite').hidden = true;
      $('net-players').textContent = '';
      $('net-start').hidden = !!invitation;
      $('net-start').disabled = true;
      $('net-copy').textContent = 'Kopírovat odkaz';
      if (location.protocol === 'file:') return this.end('Pro pozvánky otevřete hru z webové adresy dostupné všem hráčům.');
      try {
        const {Peer, toCanvas} = await loadTransport();
        if (this.generation !== generation) return;
        this.room = new Labyrinth.NetworkRoom(new Peer(Labyrinth.peerOptions || {}), invitation, {
          invite: id => {
            const url = new URL(location.href);
            url.hash = 'room=' + encodeURIComponent(id);
            $('net-url').value = url.href;
            $('net-invite').hidden = false;
            $('net-share').hidden = !navigator.share;
            toCanvas($('net-qr'), url.href, {width:160, margin:4}).catch(() => { $('net-qr').hidden = true; });
          },
          lobby: (ids, local) => {
            $('net-players').textContent = ids.map(id => 'Hráč ' + (id+1) + (id === local ? ' (ty)' : '')).join(' · ');
            $('net-start').disabled = ids.length < 2;
            $('controls').textContent = invitation ? 'Připojeno. Čekáme na start od hostitele.' :
              'Pošli pozvánku spoluhráčům. Hru můžeš spustit ve dvou až čtyřech.';
          },
          preparing: () => { $('net-start').disabled = true; $('controls').textContent = 'Připravujeme společný start…'; },
          start: game => {
            this.hasPlayed = false;
            this.show('netGame', 'Po síti · hráč ' + (game.local+1), 'Hraj šipkami nebo sólovými klávesami. Esc tě převede mezi diváky, po prvním povelu k pohybu také skrytí stránky.');
            this.view = new Labyrinth.NetworkView($('net-board'), game);
            this.next = this.room.startsAt;
          },
          finish: ranking => {
            this.end('Konečné pořadí');
            for (const p of ranking) {
              const row = document.createElement('li');
              row.value = p.place;
              row.textContent = 'Hráč ' + (p.id+1) + ' · ' + p.score + ' b.';
              $('net-results').append(row);
            }
          },
          error: reason => this.end(reason)
        });
      } catch {
        if (generation === this.generation) this.end('Síťovou hru se nepodařilo otevřít. Zkontrolujte připojení a podporu WebRTC.');
      }
    }
    tick(time) {
      if (this.room?.phase !== 'game' || time < this.next) return;
      const direction = this.direction();
      if (direction) this.hasPlayed = true;
      this.room.step(direction, time);
      this.next = (time - this.next > 250 ? time : this.next) + 94;
      if (this.room.game.hits) this.beep(this.room.game.hits);
      this.view.paint();
      if (this.room.phase === 'game' && !this.room.game.players.get(this.room.local).lives) {
        $('controls').textContent = 'Jsi mezi diváky. Ostatní hráči pokračují.';
        $('pause').hidden = document.querySelector('.pad').hidden = true;
      }
    }
    retire() {
      this.room?.retire();
      if (this.room?.phase === 'game') this.view?.paint();
    }
    end(reason) {
      this.show('netEnd', 'Síťová hra skončila', reason);
    }
    clear() {
      ++this.generation;
      this.room?.close();
      this.room = this.view = null;
      $('net-board').replaceChildren();
      $('net-results').replaceChildren();
      $('net-qr').hidden = false;
    }
    leave() {
      this.clear();
      if (location.hash.startsWith('#room=')) history.replaceState(null, '', location.pathname + location.search);
      this.menu();
    }
  }
  Labyrinth.NetworkUI = NetworkUI;
})();
