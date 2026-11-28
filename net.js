// Room networking over free public MQTT-over-WebSocket brokers (works through any NAT, no TURN needed).
// The client connects to several brokers at once and publishes to all of them, so a blocked or down broker does not break the room.
export const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt'
];
const rid = () => Math.random().toString(36).slice(2, 10);

export class Net {
  constructor() {
    this.id = rid();
    this.clients = [];
    this.roster = new Map();   // id -> {id,name,color,t,host,seen}
    this.seq = 0;
    this.lastSeq = new Map();  // sender -> last state seq
    this.seenGo = new Set();
    this.cb = {};
    this.room = null;
    this.me = null;
  }
  on(name, fn) { this.cb[name] = fn; return this; }
  emit(name, ...a) { try { this.cb[name] && this.cb[name](...a); } catch (e) { console.error(e); } }
  get base() { return 'rkrc1/' + this.room; }
  get connectedCount() { return this.clients.filter(c => c.connected).length; }

  // Resolves when at least one broker is connected and subscribed. Rejects after timeout.
  connect(room, me, isHost) {
    this.room = room; this.me = { ...me, id: this.id, host: !!isHost, t: Date.now() };
    this.closed = false;
    const will = { topic: this.base + '/p/' + this.id, payload: '', retain: true, qos: 0 };
    return new Promise((resolve, reject) => {
      let done = false, failed = 0;
      const finishOk = () => { if (!done) { done = true; resolve(); } };
      BROKERS.forEach(url => {
        let c;
        try {
          c = mqtt.connect(url, { clientId: 'rr_' + this.id + '_' + rid().slice(0, 3), clean: true, connectTimeout: 9000, reconnectPeriod: 2500, keepalive: 20, will });
        } catch (e) { if (++failed === BROKERS.length && !done) reject(new Error('no broker')); return; }
        this.clients.push(c);
        c.on('connect', () => {
          c.subscribe(this.base + '/#', { qos: 0 }, (err) => {
            if (err) return;
            this._publishPresence(c);
            this.emit('status', this.connectedCount);
            finishOk();
          });
        });
        c.on('message', (topic, payload) => this._onMsg(topic, payload));
        c.on('close', () => this.emit('status', this.connectedCount));
        c.on('error', () => { });
      });
      setTimeout(() => { if (!done) { done = true; reject(new Error('timeout')); } }, 12000);
      this._hb = setInterval(() => {
        this._publishPresence();
        const now = Date.now();
        let changed = false;
        this.roster.forEach((p, id) => { if (id !== this.id && now - p.seen > 16000) { this.roster.delete(id); changed = true; } });
        if (changed) this.emit('roster', this.list());
      }, 4000);
    });
  }
  list() { return [...this.roster.values()].sort((a, b) => (b.host - a.host) || (a.t - b.t) || (a.id < b.id ? -1 : 1)); }
  _pub(topic, obj, retain = false, only) {
    const payload = obj == null ? '' : JSON.stringify(obj);
    (only ? [only] : this.clients).forEach(c => { if (c.connected) c.publish(topic, payload, { qos: 0, retain }); });
  }
  _publishPresence(only) {
    if (this.closed || !this.me) return;
    const p = { ...this.me, ts: Date.now() };
    this._pub(this.base + '/p/' + this.id, p, true, only);
    this.roster.set(this.id, { ...p, seen: Date.now() });
  }
  setMe(patch) { Object.assign(this.me, patch); this._publishPresence(); this.emit('roster', this.list()); }
  _onMsg(topic, payload) {
    const parts = topic.split('/');            // rkrc1,room,kind,id?
    const kind = parts[2], id = parts[3];
    const txt = payload.toString();
    if (kind === 'p') {
      if (!txt) { if (id !== this.id && this.roster.delete(id)) this.emit('roster', this.list()); return; }
      let p; try { p = JSON.parse(txt); } catch (e) { return; }
      if (id === this.id) return;
      const old = this.roster.get(id);
      this.roster.set(id, { ...p, seen: Date.now() });
      if (!old || old.name !== p.name || old.color !== p.color || old.host !== p.host) this.emit('roster', this.list());
    } else if (kind === 's') {
      if (id === this.id) return;
      let a; try { a = JSON.parse(txt); } catch (e) { return; }
      const last = this.lastSeq.get(id) || 0;
      if (a[0] <= last && last - a[0] < 1000) return;          // duplicate from another broker or out of order
      this.lastSeq.set(id, a[0]);
      { const rp = this.roster.get(id); if (rp) rp.seen = Date.now(); } this.emit('state', id, a);
    } else if (kind === 'go') {
      if (!txt) return;
      let g; try { g = JSON.parse(txt); } catch (e) { return; }
      if (this.seenGo.has(g.n)) return;
      this.seenGo.add(g.n);
      if (Date.now() - g.ts > 15000) return;                    // stale
      this.emit('go', g);
    } else if (kind === 'c') {
      let c = null; if (txt) { try { c = JSON.parse(txt); } catch (e) { } }
      this.roomState = c; this.emit('roomstate', c);
    }
  }
  sendState(arr) { arr[0] = ++this.seq; this._pub(this.base + '/s/' + this.id, arr); }
  sendGo(grid, laps) { const g = { n: rid(), ts: Date.now(), grid, laps }; this.seenGo.add(g.n); this._pub(this.base + '/go', g); this._pub(this.base + '/c', { state: 'racing', ts: Date.now() }, true); return g; }
  setRoomState(state) { this._pub(this.base + '/c', state ? { state, ts: Date.now() } : null, true); }
  leave() {
    this.closed = true; clearInterval(this._hb);
    const t = this.base + '/p/' + this.id;
    this.clients.forEach(c => { try { if (c.connected) c.publish(t, '', { retain: true, qos: 0 }); setTimeout(() => c.end(true), 250); } catch (e) { } });
    this.clients = []; this.roster.clear(); this.lastSeq.clear();
  }
}
