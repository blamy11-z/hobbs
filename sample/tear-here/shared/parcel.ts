// Tear Here: one present, wrapped in layers by different people. The recipient tears the layers off,
// one note under each, and everyone who wrapped can watch it happen live.
// This file is the whole server-side model: parcels, layers, validation and the live opening.

export interface Store {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export const LIMITS = {
  layers: 12,
  name: 32,
  note: 600,
  gift: 300,
  thanks: 300,
  stickers: 24,
  strokes: 80,
  strokePoints: 1200, // numbers (x,y pairs count twice)
  paperPoints: 8000,
  tearPoints: 30000, // per layer, numbers
  createsPerHour: 30,
};

export const PATTERNS = ['kraft', 'stripes', 'dots', 'stars', 'plaid', 'scallop'] as const;
export type Pattern = (typeof PATTERNS)[number];
export const TONES = 4;
export const RIBBONS = 5; // -1 means no ribbon
export const INKS = 5;
export const STICKERS = ['star', 'heart', 'holly', 'snow', 'tree', 'stamp', 'label'] as const;
export type StickerKind = (typeof STICKERS)[number];
export const REACTIONS = 4;

export interface Sticker {
  k: StickerKind;
  x: number; // 0..1000
  y: number;
  r: number; // degrees
}
export interface Stroke {
  c: number; // ink index
  pts: number[]; // x,y,x,y in 0..1000
}
export interface Paper {
  pattern: Pattern;
  tone: number;
  ribbon: number;
  stickers: Sticker[];
  strokes: Stroke[];
}
export interface Layer {
  id: string;
  by: string;
  paper: Paper;
  note: string;
  editKey: string;
  at: number;
}
export interface Tear {
  s: number; // stroke id
  pts: number[];
}
export interface Opening {
  progress: number; // layers torn off, counted from the outside
  startedAt: number;
  doneAt: number;
  tears: Tear[][]; // by opening order (0 = outermost)
  thanks: string;
}
export interface Parcel {
  id: string; // the wrapping link
  ownerKey: string;
  openKey: string; // the recipient's link
  to: string;
  from: string;
  gift: string;
  layers: Layer[]; // wrap order: 0 is the innermost, the last one is on the outside
  sent: boolean;
  opening: Opening;
  createdAt: number;
}

// ---------- validation ----------

const clampInt = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};

export function cleanText(v: unknown, max: number) {
  return String(v ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

export function cleanName(v: unknown) {
  return cleanText(v, LIMITS.name).replace(/\s+/g, ' ');
}

function cleanPoints(v: unknown, max: number) {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (let i = 0; i + 1 < v.length && out.length + 2 <= max; i += 2) {
    out.push(clampInt(v[i], -50, 1050, 0), clampInt(v[i + 1], -50, 1050, 0));
  }
  return out;
}

export function cleanPaper(v: unknown): Paper {
  const p = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const pattern = PATTERNS.includes(p.pattern as Pattern) ? (p.pattern as Pattern) : 'stripes';
  const stickers: Sticker[] = [];
  for (const s of Array.isArray(p.stickers) ? p.stickers.slice(0, LIMITS.stickers) : []) {
    if (!s || typeof s !== 'object') continue;
    const k = (s as Sticker).k;
    if (!STICKERS.includes(k)) continue;
    stickers.push({ k, x: clampInt((s as Sticker).x, 0, 1000, 500), y: clampInt((s as Sticker).y, 0, 1000, 500), r: clampInt((s as Sticker).r, -180, 180, 0) });
  }
  const strokes: Stroke[] = [];
  let budget = LIMITS.paperPoints;
  for (const s of Array.isArray(p.strokes) ? p.strokes.slice(0, LIMITS.strokes) : []) {
    if (!s || typeof s !== 'object') continue;
    const pts = cleanPoints((s as Stroke).pts, Math.min(LIMITS.strokePoints, budget));
    if (pts.length < 2) continue;
    budget -= pts.length;
    strokes.push({ c: clampInt((s as Stroke).c, 0, INKS - 1, 0), pts });
    if (budget <= 0) break;
  }
  return { pattern, tone: clampInt(p.tone, 0, TONES - 1, 0), ribbon: clampInt(p.ribbon, -1, RIBBONS - 1, 0), stickers, strokes };
}

// ---------- ids ----------

const ALPHA = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeId(n = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (const b of bytes) s += ALPHA[b % ALPHA.length];
  return s;
}

// ---------- views (what each person is allowed to see) ----------

export interface LayerView {
  id: string;
  by: string;
  paper: Paper;
}
export interface WrapView {
  id: string;
  to: string;
  from: string;
  layers: LayerView[]; // wrap order
  sent: boolean;
  progress: number;
  opened: boolean;
  thanks: string;
  owner?: { gift: string; openKey: string };
  revealed?: Revealed; // once opened, everyone who wrapped can read everything
}
export interface Revealed {
  notes: { by: string; note: string }[]; // opening order
  gift: string;
  tears: Tear[][];
}
export interface OpenLayer extends LayerView {
  note: string;
}
export interface OpenView {
  to: string;
  from: string;
  wrappers: string[];
  layers: OpenLayer[]; // opening order: 0 is the outside
  gift: string;
  progress: number;
  opened: boolean;
  tears: Tear[][];
  thanks: string;
}

export function wrapView(p: Parcel, ownerKey?: string): WrapView {
  const v: WrapView = {
    id: p.id,
    to: p.to,
    from: p.from,
    layers: p.layers.map((l) => ({ id: l.id, by: l.by, paper: l.paper })),
    sent: p.sent,
    progress: p.opening.progress,
    opened: isOpened(p),
    thanks: p.opening.thanks,
  };
  if (ownerKey && ownerKey === p.ownerKey) v.owner = { gift: p.gift, openKey: p.openKey };
  if (v.opened) v.revealed = { notes: revealedNotes(p), gift: p.gift, tears: p.opening.tears };
  return v;
}

export function openingOrder(p: Parcel) {
  return p.layers.slice().reverse();
}

export function openView(p: Parcel): OpenView {
  const order = openingOrder(p);
  return {
    to: p.to,
    from: p.from,
    wrappers: [...new Set(p.layers.map((l) => l.by))],
    layers: order.map((l) => ({ id: l.id, by: l.by, paper: l.paper, note: l.note })),
    gift: p.gift,
    progress: p.opening.progress,
    opened: isOpened(p),
    tears: p.opening.tears,
    thanks: p.opening.thanks,
  };
}

// notes of the layers already torn off, in opening order
export function revealedNotes(p: Parcel) {
  return openingOrder(p)
    .slice(0, p.opening.progress)
    .map((l) => ({ by: l.by, note: l.note }));
}

export function isOpened(p: Parcel) {
  return p.layers.length > 0 && p.opening.progress >= p.layers.length;
}

// ---------- live connections ----------

export interface Socket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

interface Conn {
  sock: Socket;
  parcel: Parcel | null;
  role: 'recipient' | 'watcher' | null;
  name: string;
  alive: boolean;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class Hub {
  parcels = new Map<string, Parcel>();
  byOpen = new Map<string, string>();
  conns = new Set<Conn>();
  dirty = new Set<string>();
  timer: ReturnType<typeof setTimeout> | null = null;
  creates = new Map<string, number[]>();

  store: Store | null;
  now: () => number;
  saveDelay: number;

  constructor(store: Store | null = null, now: () => number = Date.now, saveDelay = 1500) {
    this.store = store;
    this.now = now;
    this.saveDelay = saveDelay;
  }

  // ----- storage -----

  async load(id: string): Promise<Parcel | null> {
    const hit = this.parcels.get(id);
    if (hit) return hit;
    if (!this.store || !/^[A-Za-z0-9]{6,16}$/.test(id)) return null;
    const p = (await this.store.get('p/' + id)) as Parcel | null;
    if (!p || !p.id) return null;
    // another request may have loaded it while we waited
    const again = this.parcels.get(id);
    if (again) return again;
    this.parcels.set(p.id, p);
    this.byOpen.set(p.openKey, p.id);
    return p;
  }

  async loadByOpen(key: string): Promise<Parcel | null> {
    let id = this.byOpen.get(key);
    if (!id && this.store && /^[A-Za-z0-9]{6,16}$/.test(key)) id = ((await this.store.get('o/' + key)) as string | null) ?? undefined;
    return id ? this.load(id) : null;
  }

  touch(p: Parcel) {
    this.dirty.add(p.id);
    if (!this.store || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.saveDelay);
  }

  async flush() {
    if (!this.store) return this.dirty.clear();
    const ids = [...this.dirty];
    this.dirty.clear();
    await Promise.all(
      ids.map(async (id) => {
        const p = this.parcels.get(id);
        if (!p) return;
        try {
          await this.store!.set('p/' + id, p);
        } catch (e) {
          console.error('save failed', id, e);
          this.dirty.add(id);
        }
      }),
    );
  }

  // ----- actions -----

  async create(to: unknown, from: unknown, ip = '') {
    const t = this.now();
    const recent = (this.creates.get(ip) ?? []).filter((x) => t - x < 3600_000);
    if (recent.length >= LIMITS.createsPerHour) throw new HttpError(429, 'Too many parcels from here this hour. Try again later.');
    recent.push(t);
    this.creates.set(ip, recent);
    const toName = cleanName(to);
    const fromName = cleanName(from);
    if (!toName) throw new HttpError(400, 'Who is the present for?');
    if (!fromName) throw new HttpError(400, 'Add your name.');
    const p: Parcel = {
      id: makeId(10),
      ownerKey: makeId(16),
      openKey: makeId(12),
      to: toName,
      from: fromName,
      gift: '',
      layers: [],
      sent: false,
      opening: { progress: 0, startedAt: 0, doneAt: 0, tears: [], thanks: '' },
      createdAt: t,
    };
    this.parcels.set(p.id, p);
    this.byOpen.set(p.openKey, p.id);
    if (this.store) await this.store.set('o/' + p.openKey, p.id);
    this.touch(p);
    return p;
  }

  private canWrap(p: Parcel) {
    if (p.opening.startedAt) throw new HttpError(409, `${p.to} has started opening it, so the wrapping is finished.`);
  }

  addLayer(p: Parcel, by: unknown, paper: unknown, note: unknown) {
    this.canWrap(p);
    if (p.layers.length >= LIMITS.layers) throw new HttpError(409, `This parcel already has ${LIMITS.layers} layers, the most it can hold.`);
    const name = cleanName(by);
    if (!name) throw new HttpError(400, 'Add your name so they know who wrapped this layer.');
    const layer: Layer = { id: makeId(8), by: name, paper: cleanPaper(paper), note: cleanText(note, LIMITS.note), editKey: makeId(16), at: this.now() };
    p.layers.push(layer);
    this.touch(p);
    this.changed(p);
    return layer;
  }

  findLayer(p: Parcel, layerId: string, editKey: unknown) {
    const l = p.layers.find((x) => x.id === layerId);
    if (!l) throw new HttpError(404, 'That layer is not in this parcel any more.');
    if (editKey !== l.editKey && editKey !== p.ownerKey) throw new HttpError(403, 'Only the person who wrapped this layer can change it.');
    return l;
  }

  updateLayer(p: Parcel, layerId: string, editKey: unknown, by: unknown, paper: unknown, note: unknown) {
    this.canWrap(p);
    const l = this.findLayer(p, layerId, editKey);
    const name = cleanName(by);
    if (name) l.by = name;
    l.paper = cleanPaper(paper);
    l.note = cleanText(note, LIMITS.note);
    this.touch(p);
    this.changed(p);
    return l;
  }

  removeLayer(p: Parcel, layerId: string, editKey: unknown) {
    this.canWrap(p);
    const l = this.findLayer(p, layerId, editKey);
    p.layers = p.layers.filter((x) => x !== l);
    this.touch(p);
    this.changed(p);
  }

  setGift(p: Parcel, ownerKey: unknown, gift: unknown) {
    if (ownerKey !== p.ownerKey) throw new HttpError(403, 'Only the person who started this parcel can change what is inside.');
    this.canWrap(p);
    p.gift = cleanText(gift, LIMITS.gift);
    this.touch(p);
  }

  send(p: Parcel, ownerKey: unknown) {
    if (ownerKey !== p.ownerKey) throw new HttpError(403, 'Only the person who started this parcel can send it.');
    if (!p.layers.length) throw new HttpError(409, 'Wrap at least one layer first.');
    p.sent = true;
    this.touch(p);
    this.changed(p);
    return p.openKey;
  }

  // ----- live -----

  connect(sock: Socket) {
    const c: Conn = { sock, parcel: null, role: null, name: '', alive: true };
    this.conns.add(c);
    return {
      onMessage: (raw: string) => {
        let m: Record<string, unknown>;
        try {
          m = JSON.parse(raw);
        } catch {
          return;
        }
        void this.onMessage(c, m).catch((e) => console.error('ws message failed', e));
      },
      onClose: () => {
        c.alive = false;
        this.conns.delete(c);
        if (c.parcel) this.presence(c.parcel);
      },
    };
  }

  private out(c: Conn, msg: unknown) {
    if (!c.alive) return;
    try {
      c.sock.send(JSON.stringify(msg));
    } catch {
      /* closed under us */
    }
  }

  private room(p: Parcel) {
    return [...this.conns].filter((c) => c.parcel === p);
  }

  private broadcast(p: Parcel, msg: unknown, except?: Conn) {
    const s = JSON.stringify(msg);
    for (const c of this.room(p)) {
      if (c === except || !c.alive) continue;
      try {
        c.sock.send(s);
      } catch {
        /* closed */
      }
    }
  }

  // everyone hears who else is here (not themselves)
  presence(p: Parcel) {
    const room = this.room(p);
    const recipient = room.some((c) => c.role === 'recipient');
    for (const c of room) {
      this.out(c, {
        t: 'presence',
        watchers: room.filter((x) => x !== c && x.role === 'watcher').map((x) => x.name || 'Someone'),
        recipient,
      });
    }
  }

  changed(p: Parcel) {
    this.broadcast(p, { t: 'changed' });
  }

  async onMessage(c: Conn, m: Record<string, unknown>) {
    if (m.t === 'hello') {
      const p = typeof m.open === 'string' ? await this.loadByOpen(m.open) : typeof m.wrap === 'string' ? await this.load(m.wrap) : null;
      if (!p) return this.out(c, { t: 'error', message: 'This parcel does not exist.' });
      c.parcel = p;
      c.role = typeof m.open === 'string' ? 'recipient' : 'watcher';
      c.name = c.role === 'recipient' ? p.to : cleanName(m.name);
      const cur = p.opening.progress;
      this.out(c, {
        t: 'hi',
        progress: cur,
        tears: p.opening.tears[cur] ?? [],
        started: !!p.opening.startedAt,
        thanks: p.opening.thanks,
        notes: revealedNotes(p),
        gift: isOpened(p) ? p.gift : undefined,
      });
      this.presence(p);
      return;
    }
    const p = c.parcel;
    if (!p) return;
    if (m.t === 'react') {
      const e = clampInt(m.e, 0, REACTIONS - 1, 0);
      this.broadcast(p, { t: 'react', e, by: c.name || 'Someone' }, c);
      return;
    }
    if (c.role !== 'recipient') return;
    const o = p.opening;
    if (m.t === 'tear') {
      const layer = clampInt(m.layer, 0, LIMITS.layers, 0);
      if (layer !== o.progress || layer >= p.layers.length) return;
      if (!o.startedAt) {
        o.startedAt = this.now();
        this.broadcast(p, { t: 'started' });
      }
      const tears = (o.tears[layer] ??= []);
      const used = tears.reduce((n, t) => n + t.pts.length, 0);
      const s = clampInt(m.s, 0, 1e6, 0);
      const pts = cleanPoints(m.pts, Math.max(0, Math.min(400, LIMITS.tearPoints - used)));
      if (!pts.length) return;
      const last = tears[tears.length - 1];
      if (last && last.s === s) last.pts.push(...pts);
      else tears.push({ s, pts });
      this.broadcast(p, { t: 'tear', layer, s, pts }, c);
      this.touch(p);
      return;
    }
    if (m.t === 'progress') {
      const n = clampInt(m.n, 0, p.layers.length, 0);
      if (n !== o.progress + 1) return;
      if (!o.startedAt) o.startedAt = this.now();
      o.progress = n;
      if (n >= p.layers.length) o.doneAt = this.now();
      const l = openingOrder(p)[n - 1];
      this.broadcast(p, { t: 'progress', n, by: l.by, note: l.note, gift: n >= p.layers.length ? p.gift : undefined }, c);
      this.touch(p);
      return;
    }
    if (m.t === 'thanks') {
      const text = cleanText(m.text, LIMITS.thanks);
      if (!text || !isOpened(p)) return;
      o.thanks = text;
      this.broadcast(p, { t: 'thanks', text });
      this.touch(p);
    }
  }
}

// ---------- HTTP API (shared by Netlify Server and the local dev server) ----------

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function body(req: Request) {
  const text = await req.text();
  if (text.length > 200_000) throw new HttpError(413, 'That is too much for one layer. Remove some drawing and try again.');
  try {
    return (text ? JSON.parse(text) : {}) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'Bad request.');
  }
}

export async function handleApi(hub: Hub, req: Request, ip = ''): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  try {
    if (parts[0] === 'parcels' && parts.length === 1 && req.method === 'POST') {
      const b = await body(req);
      const p = await hub.create(b.to, b.from, ip);
      return json({ id: p.id, ownerKey: p.ownerKey }, 201);
    }
    if (parts[0] === 'parcels' && parts[1]) {
      const p = await hub.load(parts[1]);
      if (!p) throw new HttpError(404, 'This parcel does not exist. Check the link.');
      if (parts.length === 2 && req.method === 'GET') return json(wrapView(p, url.searchParams.get('owner') ?? undefined));
      if (parts[2] === 'layers' && parts.length === 3 && req.method === 'POST') {
        const b = await body(req);
        const l = hub.addLayer(p, b.by, b.paper, b.note);
        return json({ id: l.id, editKey: l.editKey }, 201);
      }
      if (parts[2] === 'layers' && parts[3] && parts.length === 4) {
        if (req.method === 'GET') {
          const l = hub.findLayer(p, parts[3], url.searchParams.get('key'));
          return json({ id: l.id, by: l.by, paper: l.paper, note: l.note });
        }
        if (req.method === 'PUT') {
          const b = await body(req);
          hub.updateLayer(p, parts[3], b.editKey, b.by, b.paper, b.note);
          return json({ ok: true });
        }
        if (req.method === 'DELETE') {
          const b = await body(req);
          hub.removeLayer(p, parts[3], b.editKey);
          return json({ ok: true });
        }
      }
      if (parts[2] === 'gift' && req.method === 'PUT') {
        const b = await body(req);
        hub.setGift(p, b.ownerKey, b.gift);
        return json({ ok: true });
      }
      if (parts[2] === 'send' && req.method === 'POST') {
        const b = await body(req);
        return json({ openKey: hub.send(p, b.ownerKey) });
      }
    }
    if (parts[0] === 'open' && parts[1] && parts.length === 2 && req.method === 'GET') {
      const p = await hub.loadByOpen(parts[1]);
      if (!p) throw new HttpError(404, 'This parcel does not exist. Check the link.');
      return json(openView(p));
    }
    if (parts[0] === 'health') return json({ ok: true, parcels: hub.parcels.size, live: hub.conns.size, store: hub.store ? 'blobs' : 'memory' });
    throw new HttpError(404, 'Not found.');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Something went wrong on our side. Try again.' }, 500);
  }
}
