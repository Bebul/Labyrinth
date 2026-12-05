(() => {
  const $ = id => document.getElementById(id);
  const prefix = 'labyrint-';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function newRoomId() {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return prefix + Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
  }
  function parseRoom(value) {
    let code = value.trim();
    if (/^https?:\/\//i.test(code)) {
      try { code = new URLSearchParams(new URL(code).hash.slice(1)).get('room') || ''; }
      catch { return null; }
    }
    const short = code.replace(/^labyrint-/i, '').toUpperCase();
    if (short.length === 8 && [...short].every(c => alphabet.includes(c))) return prefix + short;
    // Earlier invitation links contained the full PeerJS UUID.
    return /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(code) ? code.toLowerCase() : null;
  }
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
      $('net-entry').onsubmit = e => { e.preventDefault(); this.enter(false); };
      $('net-create').onclick = () => this.enter(true);
      for (const id of ['net-name','net-room']) $(id).oninput = () => $(id).setCustomValidity('');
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
    entry(invitation = '') {
      this.show('netEntry', 'Po síti · 2–4 hráči', 'Založ místnost nebo zadej kód od hostitele.');
      const field = $('net-room');
      field.value = invitation.replace(/^labyrint-/i, '');
      field.setCustomValidity('');
      $('net-name').setCustomValidity('');
      try { $('net-name').value = localStorage.getItem('labyrint.networkName') || ''; } catch {}
      $('net-name').focus();
    }
    enter(host) {
      const field = $('net-name');
      const name = field.value.trim();
      field.setCustomValidity(name ? '' : 'Zadej své jméno.');
      if (!field.reportValidity()) return;
      const code = $('net-room');
      const invitation = host ? null : parseRoom(code.value);
      code.setCustomValidity(!host && !invitation ? 'Zadej osmiznakový kód místnosti nebo celý odkaz z pozvánky.' : '');
      if (!code.reportValidity()) return;
      try { localStorage.setItem('labyrint.networkName', name); } catch {}
      this.open(invitation, name);
    }
    async open(invitation, name) {
      this.clear();
      const generation = this.generation;
      this.show('netLobby', 'Síťová místnost', 'Navazuji spojení…');
      $('net-invite').hidden = $('net-room-label').hidden = true;
      $('net-count').textContent = '';
      $('net-start').textContent = 'Spustit síťovou hru';
      $('net-players').textContent = '';
      $('net-start').hidden = !!invitation;
      $('net-start').disabled = true;
      $('net-copy').textContent = 'Kopírovat odkaz';
      if (location.protocol === 'file:') return this.end('Pro pozvánky otevřete hru z webové adresy dostupné všem hráčům.');
      try {
        const {Peer, toCanvas} = await loadTransport();
        if (this.generation !== generation) return;
        const options = Labyrinth.peerOptions || {};
        const peer = invitation ? new Peer(options) : new Peer(newRoomId(), options);
        this.room = new Labyrinth.NetworkRoom(peer, invitation, name, {
          invite: id => {
            const url = new URL(location.href);
            url.hash = 'room=' + encodeURIComponent(id);
            $('net-url').value = url.href;
            $('net-invite').hidden = false;
            $('net-share').hidden = !navigator.share;
            toCanvas($('net-qr'), url.href, {width:160, margin:4}).catch(() => { $('net-qr').hidden = true; });
          },
          lobby: (ids, local, names) => {
            this.show('netLobby', 'Síťová místnost', invitation ? 'Čekáme na start od hostitele.' :
              'Pošli spoluhráčům kód nebo pozvánku. Hru můžeš spustit ve dvou až čtyřech.');
            $('net-code').textContent = (invitation || peer.id).replace(/^labyrint-/, '');
            $('net-room-label').hidden = false;
            $('net-count').textContent = ids.length + ' / 4';
            const players = $('net-players');
            players.replaceChildren();
            const colours = Labyrinth.playerColours(ids, local);
            for (const id of ids) {
              const row = document.createElement('li');
              const badge = document.createElement('b');
              badge.textContent = id + 1;
              badge.style.setProperty('--player-colour', colours.get(id));
              const roles = [id === 0 && 'hostitel', id === local && 'ty'].filter(Boolean);
              row.append(badge, names[id] + (roles.length ? ' (' + roles.join(', ') + ')' : ''));
              players.append(row);
            }
            $('net-start').disabled = ids.length < 2;
          },
          preparing: () => { $('net-start').disabled = true; $('controls').textContent = 'Připravujeme společný start…'; },
          start: game => {
            this.hasPlayed = false;
            this.show('netGame', 'Po síti · hráč ' + (game.local+1), 'Hraj šipkami nebo sólovými klávesami. Se srdcem získáš 20 bodů za zabijáka a 100 za zásah nenabitého soupeře. Zásah od hráče tě nabije na 20 kroků. Esc tě převede mezi diváky, po prvním povelu k pohybu také skrytí stránky.');
            this.view = new Labyrinth.NetworkView($('net-board'), game, this.room.names);
            this.next = this.room.startsAt;
          },
          finish: ranking => {
            const displayName = p => ranking.some(other => other.id !== p.id && other.name === p.name)
              ? p.name + ' (hráč ' + (p.id+1) + ')' : p.name;
            const winners = ranking.filter(p => p.place === 1).map(displayName);
            $('net-winner').textContent = (winners.length === 1 ? 'Vyhrává ' : 'První místo sdílejí ') + winners.join(' a ');
            const body = $('net-results').querySelector('tbody');
            body.replaceChildren();
            for (const p of ranking) {
              const row = body.insertRow();
              row.classList.toggle('winner', p.place === 1);
              for (const value of [p.place + '.', displayName(p), p.score]) row.insertCell().textContent = value;
            }
            $('net-results').hidden = false;
            $('net-start').textContent = 'Spustit další partii';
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
      const {game, local} = this.room;
      if (this.room.phase === 'game' && !game.remainingLives(game.players.get(local))) {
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
      $('net-results').hidden = true;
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
