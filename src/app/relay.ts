/**
 * Fallback link between the tablet and OBS when a direct WebRTC connection can't be made (Windows
 * firewall, router isolating Wi-Fi from cable, mDNS blocked…): the same messages go through public
 * MQTT brokers over WebSocket (port 443-like TLS, outbound only, works wherever web pages work).
 *
 * Privacy: the topic is a hash of the room and every message is AES-GCM encrypted with a key derived
 * from the room, so the broker (and anyone listening on it) sees only noise.
 *
 * Both sides use every broker at once (the messages are numbered, OBS keeps the first copy): one
 * broker stalling or going down changes nothing. A tiny MQTT 3.1.1 client (QoS 0 only) keeps this
 * dependency-free.
 */
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker-cn.emqx.io:8084/mqtt'];

/* ------------------------------------------------------------------ crypto */
const enc = new TextEncoder(),
  dec = new TextDecoder();
async function sha(s: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
type Keys = { key: CryptoKey; up: string; down: string };
async function keysFor(room: string): Promise<Keys> {
  const key = await crypto.subtle.importKey('raw', await sha(`mcr-relay-key:${room}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const t = hex(await sha(`mcr-relay-topic:${room}`)).slice(0, 32);
  // down: tablet → OBS, up: OBS → tablet
  return { key, down: `mcr-obs-v1/${t}/d`, up: `mcr-obs-v1/${t}/u` };
}
const canZip = typeof CompressionStream === 'function';
async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
async function seal(key: CryptoKey, msg: unknown): Promise<Uint8Array> {
  let body: Uint8Array = enc.encode(JSON.stringify(msg));
  const zip = canZip && body.length > 512;
  if (zip) body = await pipe(body, new CompressionStream('deflate'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body as BufferSource));
  const out = new Uint8Array(13 + ct.length);
  out[0] = zip ? 1 : 0;
  out.set(iv, 1);
  out.set(ct, 13);
  return out;
}
async function open(key: CryptoKey, data: Uint8Array): Promise<unknown> {
  let body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(1, 13) }, key, data.slice(13)));
  if (data[0] === 1) body = await pipe(body, new DecompressionStream('deflate'));
  return JSON.parse(dec.decode(body));
}

/* ------------------------------------------------------------------ MQTT 3.1.1, QoS 0 */
const str = (s: string) => {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
};
function packet(type: number, body: ArrayLike<number>) {
  const len: number[] = [];
  let n = body.length;
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    len.push(d);
  } while (n > 0);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = type;
  out.set(len, 1);
  out.set(body, 1 + len.length);
  return out;
}

/** one broker connection that keeps itself up and re-subscribes */
class Broker {
  ws: WebSocket | null = null;
  up = false;
  closed = false;
  private buf = new Uint8Array(0);
  private ping: ReturnType<typeof setInterval> | null = null;
  private tries = 0;
  private again: ReturnType<typeof setTimeout> | null = null;
  constructor(
    readonly url: string,
    private topic: string,
    private onData: (b: Uint8Array) => void,
    private onState: () => void,
  ) {
    this.connect();
  }
  private connect() {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url, ['mqtt']);
    } catch {
      this.retry();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.buf = new Uint8Array(0);
    const id = 'mcr' + hex(crypto.getRandomValues(new Uint8Array(8)));
    ws.onopen = () => ws.send(packet(0x10, [...str('MQTT'), 4, 0x02, 0, 30, ...str(id)]));
    ws.onmessage = (e) => this.feed(new Uint8Array(e.data as ArrayBuffer));
    ws.onclose = ws.onerror = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.drop();
      this.retry();
    };
  }
  private drop() {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    if (this.up) {
      this.up = false;
      this.onState();
    }
  }
  private retry() {
    if (this.closed) return;
    this.tries++;
    if (this.again) clearTimeout(this.again);
    this.again = setTimeout(() => {
      this.again = null;
      this.connect();
    }, Math.min(10000, 1000 * this.tries));
  }
  /** back from sleep / network back: reconnect now instead of waiting for the back-off */
  kick() {
    if (this.closed || this.ws) return;
    if (this.again) clearTimeout(this.again);
    this.again = null;
    this.tries = 0;
    this.connect();
  }
  private rx = 0;
  private feed(chunk: Uint8Array) {
    this.rx = Date.now();
    const all = new Uint8Array(this.buf.length + chunk.length);
    all.set(this.buf);
    all.set(chunk, this.buf.length);
    let at = 0;
    for (;;) {
      if (all.length - at < 2) break;
      let len = 0,
        mul = 1,
        i = at + 1,
        done = false;
      while (i < all.length && i < at + 5) {
        const d = all[i++];
        len += (d & 127) * mul;
        mul *= 128;
        if (!(d & 128)) {
          done = true;
          break;
        }
      }
      if (!done || all.length < i + len) break;
      this.handle(all[at], all.subarray(i, i + len));
      at = i + len;
    }
    this.buf = all.slice(at);
  }
  private handle(type: number, body: Uint8Array) {
    const kind = type >> 4;
    if (kind === 2) {
      // CONNACK
      if (body[1] !== 0) {
        this.ws?.close();
        return;
      }
      this.tries = 0;
      this.ws?.send(packet(0x82, [0, 1, ...str(this.topic), 0]));
      // keep-alive every 10 s; a socket that went silent (half-open after sleep or a network
      // change) is dropped and reconnected instead of hanging there
      this.rx = Date.now();
      this.ping = setInterval(() => {
        if (Date.now() - this.rx > 25000) {
          // don't wait for a close handshake that may never come
          const dead = this.ws;
          this.ws = null;
          this.drop();
          dead?.close();
          this.retry();
          return;
        }
        if (this.ws?.readyState === 1) this.ws.send(new Uint8Array([0xc0, 0]));
      }, 10000);
    } else if (kind === 9) {
      // SUBACK: ready to talk
      this.up = true;
      this.onState();
    } else if (kind === 3) {
      const tl = (body[0] << 8) | body[1],
        qos = (type >> 1) & 3;
      this.onData(body.slice(2 + tl + (qos ? 2 : 0)));
    }
  }
  publish(topic: string, payload: Uint8Array) {
    if (!this.up || this.ws?.readyState !== 1) return false;
    const t = str(topic),
      body = new Uint8Array(t.length + payload.length);
    body.set(t);
    body.set(payload, t.length);
    this.ws.send(packet(0x30, body));
    return true;
  }
  close() {
    this.closed = true;
    if (this.again) clearTimeout(this.again);
    this.drop();
    this.ws?.close();
    this.ws = null;
  }
}

export type Relay = {
  /** sends to the other side (tablet: to OBS; OBS: to the tablet) */
  send: (m: unknown) => void;
  /** at least one broker is connected */
  online: () => boolean;
  /** reconnect the brokers that are down, right now */
  kick: () => void;
  close: () => void;
};

/**
 * Joins the room's relay. `side`: the tablet ("host") listens on every broker and answers on the
 * one OBS spoke on; OBS ("viewer") talks on the first broker that is up.
 */
export async function joinRelay(room: string, side: 'host' | 'viewer', onMsg: (m: unknown) => void, onState?: () => void): Promise<Relay | null> {
  if (typeof WebSocket !== 'function' || !crypto?.subtle) return null;
  const k = await keysFor(room);
  const listen = side === 'host' ? k.up : k.down,
    speak = side === 'host' ? k.down : k.up;
  // tablet: where OBS was last heard from, per broker (answers go there only)
  const heard = new Map<Broker, number>();
  let queue = Promise.resolve();
  const brokers: Broker[] = BROKERS.map(
    (url) =>
      new Broker(
        url,
        listen,
        (data) => {
          heard.set(b(url), Date.now());
          // decrypt in arrival order
          queue = queue.then(() =>
            open(k.key, data)
              .then(onMsg)
              .catch(() => {}),
          );
        },
        () => onState?.(),
      ),
  );
  const b = (url: string) => brokers.find((x) => x.url === url)!;
  let sendQueue = Promise.resolve();
  return {
    send(m) {
      sendQueue = sendQueue.then(async () => {
        const data = await seal(k.key, m).catch(() => null);
        if (!data) return;
        if (side === 'viewer') {
          // every broker that is up: the tablet answers on each, so one stalling changes nothing
          for (const x of brokers) x.publish(speak, data);
          return;
        }
        const now = Date.now();
        for (const x of brokers) if (now - (heard.get(x) ?? 0) < 15000) x.publish(speak, data);
      });
    },
    online: () => brokers.some((x) => x.up),
    kick: () => brokers.forEach((x) => x.kick()),
    close: () => brokers.forEach((x) => x.close()),
  };
}
