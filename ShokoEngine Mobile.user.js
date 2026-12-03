// ==UserScript==
// @name         ShokoEngine Mobile
// @namespace    shokoengine
// @version      0.1
// @description  Practice and analysis board
// @match        *://*.chess.com/*
// @match        *://lichess.org/*
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// ==/UserScript==
// ===== חלק 1א: לוח ומהלכים =====
const SK_START =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// אותיות גדולות = לבן. שורה 0 = דרגה 8
let SK_NOISE = 6; // 0 = דטרמיניסטי, 6 = גיוון קל, 15 = הרבה גיוון (כמו באפליקציה)
function skIsWhite(p) {
  return p !== ' ' && p === p.toUpperCase();
}

class SkPos {
  constructor() {
    this.b = [];
    for (let r = 0; r < 8; r++) this.b.push(new Array(8).fill(' '));
    this.whiteTurn = true;
    this.cas = { K: false, Q: false, k: false, q: false };
    this.epRow = -1;
    this.epCol = -1;
    this.halfmove = 0;
    this.fullmove = 1;
  }

  static fromFen(fen) {
    const p = new SkPos();
    const parts = fen.trim().split(/\s+/);
    const rows = parts[0].split('/');
    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') c += +ch;
        else p.b[r][c++] = ch;
      }
    }
    p.whiteTurn = (parts[1] || 'w') === 'w';
    const cs = parts[2] || '-';
    p.cas = {
      K: cs.includes('K'), Q: cs.includes('Q'),
      k: cs.includes('k'), q: cs.includes('q')
    };
    if (parts[3] && parts[3] !== '-') {
      p.epCol = parts[3].charCodeAt(0) - 97;
      p.epRow = 8 - +parts[3][1];
    }
    p.halfmove = +(parts[4] || 0);
    p.fullmove = +(parts[5] || 1);
    return p;
  }

  copy() {
    const p = new SkPos();
    p.b = this.b.map(row => row.slice());
    p.whiteTurn = this.whiteTurn;
    p.cas = { ...this.cas };
    p.epRow = this.epRow;
    p.epCol = this.epCol;
    p.halfmove = this.halfmove;
    p.fullmove = this.fullmove;
      this.fullmove;
    return p;
  }

  // מהלכים "כמעט חוקיים": לא בודקים אם המלך נשאר בשח (זה בחלק 1ב)
  pseudoMoves() {
    const out = [];
    const w = this.whiteTurn;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.b[r][c];
        if (p === ' ' || skIsWhite(p) !== w) continue;
        this._gen(out, r, c, p.toLowerCase(), w);
      }
    }
    return out;
  }

  _add(out, fr, fc, tr, tc, promo) {
    out.push({ fr, fc, tr, tc, promo: promo || '' });
  }

  _gen(out, r, c, t, w) {
    const b = this.b;
    const inb = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;

    if (t === 'p') {
      const dir = w ? -1 : 1;
      const start = w ? 6 : 1;
      const last = w ? 0 : 7;
      const push = (tr, tc) => {
        if (tr === last) {
          for (const q of ['q', 'r', 'b', 'n']) this._add(out, r, c, tr, tc, q);
        } else this._add(out, r, c, tr, tc);
      };
      if (inb(r + dir, c) && b[r + dir][c] === ' ') {
        push(r + dir, c);
        if (r === start && b[r + 2 * dir][c] === ' ') {
          this._add(out, r, c, r + 2 * dir, c);
        }
      }
      for (const dc of [-1, 1]) {
        const tr = r + dir, tc = c + dc;
        if (!inb(tr, tc)) continue;
        const v = b[tr][tc];
        if (v !== ' ' && skIsWhite(v) !== w) push(tr, tc);
        else if (v === ' ' && tr === this.epRow && tc === this.epCol) {
          this._add(out, r, c, tr, tc);
        }
      }
      return;
    }

    let steps, slide;
    if (t === 'n') {
      steps = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      slide = false;
    } else if (t === 'k') {
      steps = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
      slide = false;
    } else {
      const diag = [[-1,-1],[-1,1],[1,-1],[1,1]];
      const line = [[-1,0],[1,0],[0,-1],[0,1]];
      steps = t === 'b' ? diag : t === 'r' ? line : diag.concat(line);
      slide = true;
    }

    for (const [dr, dc] of steps) {
      let tr = r + dr, tc = c + dc;
      while (inb(tr, tc)) {
        const v = b[tr][tc];
        if (v === ' ') this._add(out, r, c, tr, tc);
        else {
          if (skIsWhite(v) !== w) this._add(out, r, c, tr, tc);
          break;
        }
        if (!slide) break;
        tr += dr;
        tc += dc;
      }
    }
  }
}
// ===== חלק 1ב: חוקיות, שח, מט, פט =====
SkPos.prototype.findKing = function (white) {
  const k = white ? 'K' : 'k';
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++)
      if (this.b[r][c] === k) return [r, c];
  return null;
};

// האם המשבצת (r,c) מותקפת על ידי הצד byWhite
SkPos.prototype.attacked = function (r, c, byWhite) {
  const b = this.b;
  const inb = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
  const is = (x, y, ch) => inb(x, y) && b[x][y] === ch;
  const pr = byWhite ? r + 1 : r - 1;
  const pawn = byWhite ? 'P' : 'p';
  if (is(pr, c - 1, pawn) || is(pr, c + 1, pawn)) return true;

  const kn = byWhite ? 'N' : 'n';
  for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]])
    if (is(r + dr, c + dc, kn)) return true;

  const kg = byWhite ? 'K' : 'k';
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++)
      if ((dr || dc) && is(r + dr, c + dc, kg)) return true;

  const R = byWhite ? 'R' : 'r', B = byWhite ? 'B' : 'b', Q = byWhite ? 'Q' : 'q';
  const dirs = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
  for (let i = 0; i < 8; i++) {
    const [dr, dc] = dirs[i];
    let x = r + dr, y = c + dc;
    while (inb(x, y)) {
      const v = b[x][y];
      if (v !== ' ') {
        if (v === Q || (i < 4 ? v === R : v === B)) return true;
        break;
      }
      x += dr;
      y += dc;
    }
  }
  return false;
};
SkPos.prototype.inCheck = function (white) {
  const k = this.findKing(white);
  return k ? this.attacked(k[0], k[1], !white) : false;
};

// מבצע מהלך (משנה את העמדה עצמה)
SkPos.prototype.make = function (m) {
  const b = this.b;
  let p = b[m.fr][m.fc];
  const target = b[m.tr][m.tc];
  const lower = p.toLowerCase();

  if (lower === 'p' && m.fc !== m.tc && target === ' ') {
    b[m.fr][m.tc] = ' '; // הכאה דרך הילוכו
  }
  if (lower === 'k' && Math.abs(m.tc - m.fc) === 2) { // הצרחה
    if (m.tc === 6) { b[m.fr][5] = b[m.fr][7]; b[m.fr][7] = ' '; }
    else { b[m.fr][3] = b[m.fr][0]; b[m.fr][0] = ' '; }
  }

  if (p === 'K') { this.cas.K = false; this.cas.Q = false; }
  if (p === 'k') { this.cas.k = false; this.cas.q = false; }
  const corner = (r, c) => {
    if (r === 7 && c === 7) this.cas.K = false;
    if (r === 7 && c === 0) this.cas.Q = false;
    if (r === 0 && c === 7) this.cas.k = false;
    if (r === 0 && c === 0) this.cas.q = false;
  };
  corner(m.fr, m.fc);
  corner(m.tr, m.tc);

  if (m.promo) p = this.whiteTurn ? m.promo.toUpperCase() : m.promo;
  b[m.tr][m.tc] = p;
  b[m.fr][m.fc] = ' ';

  if (lower === 'p' && Math.abs(m.tr - m.fr) === 2) {
    this.epRow = (m.fr + m.tr) / 2;
    this.epCol = m.fc;
  } else {
    this.epRow = -1;
    this.epCol = -1;
  }

  this.halfmove = (lower === 'p' || target !== ' ') ? 0 : this.halfmove + 1;
  if (!this.whiteTurn) this.fullmove++;
  this.whiteTurn = !this.whiteTurn;
};
SkPos.prototype.castleMoves = function () {
  const out = [];
  const w = this.whiteTurn;
  const r = w ? 7 : 0;
  const b = this.b;
  if (b[r][4] !== (w ? 'K' : 'k')) return out;
  if (this.attacked(r, 4, !w)) return out;
  const rook = w ? 'R' : 'r';
  const ks = w ? this.cas.K : this.cas.k;
  const qs = w ? this.cas.Q : this.cas.q;
  if (ks && b[r][5] === ' ' && b[r][6] === ' ' && b[r][7] === rook
      && !this.attacked(r, 5, !w) && !this.attacked(r, 6, !w))
    out.push({ fr: r, fc: 4, tr: r, tc: 6, promo: '' });
  if (qs && b[r][1] === ' ' && b[r][2] === ' ' && b[r][3] === ' ' && b[r][0] === rook
      && !this.attacked(r, 3, !w) && !this.attacked(r, 2, !w))
    out.push({ fr: r, fc: 4, tr: r, tc: 2, promo: '' });
  return out;
};

SkPos.prototype.legalMoves = function () {
  const side = this.whiteTurn;
  const all = this.pseudoMoves().concat(this.castleMoves());
  return all.filter(m => {
    const ch = this.copy();
    ch.make(m);
    return !ch.inCheck(side);
  });
};

SkPos.prototype.hasLegalMove = function () {
  return this.legalMoves().length > 0;
};
SkPos.prototype.insufficientMaterial = function () {
  const minors = [];
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      const l = this.b[r][c].toLowerCase();
      if (l === ' ' || l === 'k') continue;
      if (l === 'n' || l === 'b') minors.push([l, (r + c) % 2]);
      else return false;
    }
  if (minors.length <= 1) return true;
  return minors.every(x => x[0] === 'b' && x[1] === minors[0][1]);
};

// מפתח עמדה (לזיהוי חזרות)
SkPos.prototype.key = function () {
  return this.b.map(r => r.join('')).join('/') + (this.whiteTurn ? 'w' : 'b')
    + (this.cas.K ? 'K' : '') + (this.cas.Q ? 'Q' : '')
    + (this.cas.k ? 'k' : '') + (this.cas.q ? 'q' : '')
    + this.epRow + this.epCol;
};

// '' = המשחק נמשך, אחרת סיבת הסיום
SkPos.prototype.status = function () {
  if (!this.hasLegalMove())
    return this.inCheck(this.whiteTurn) ? 'checkmate' : 'stalemate';
  if (this.insufficientMaterial()) return 'insufficient';
  if (this.halfmove >= 100) return 'fifty';
  return '';
};

function skUci(m) {
  return String.fromCharCode(97 + m.fc) + (8 - m.fr)
    + String.fromCharCode(97 + m.tc) + (8 - m.tr) + (m.promo || '');
}

// לבדיקה בלבד
function skPerft(p, d) {
  if (d === 0) return 1;
  let n = 0;
  for (const m of p.legalMoves()) {
    const c = p.copy();
    c.make(m);
    n += skPerft(c, d - 1);
  }
  return n;
}
// ===== חלק 2א: הערכת עמדה =====
const SK_VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

const SK_PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10,
      5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5,
      5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40,
      -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30,
      -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30,
      -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10,
      -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10,
      -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10,
      -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5,
      -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5,
      -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10,
      -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5,
      0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10,
      -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20]
};
const SK_K_MG = [
  -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10,
  20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20];
const SK_K_EG = [
  -50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30,
  -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30,
  -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30,
  -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50];
const SK_PASSED = [0, 5, 10, 20, 35, 60, 100];

function skIsPassed(b, r, c, white) {
  const enemy = white ? 'p' : 'P';
  const dir = white ? -1 : 1;
  for (let rr = r + dir; rr >= 0 && rr < 8; rr += dir)
    for (let cc = c - 1; cc <= c + 1; cc++)
      if (cc >= 0 && cc < 8 && b[rr][cc] === enemy) return false;
  return true;
}

function skKingScore(b, r, c, white, phase) {
  const idx = (white ? r : 7 - r) * 8 + c;
  let s = (SK_K_MG[idx] * phase + SK_K_EG[idx] * (24 - phase)) / 24;
  if (phase >= 12) {
    const pawn = white ? 'P' : 'p';
    for (let dr = 1; dr <= 2; dr++) {
      const rr = white ? r - dr : r + dr;
      if (rr < 0 || rr > 7) continue;
      for (let cc = c - 1; cc <= c + 1; cc++)
        if (cc >= 0 && cc < 8 && b[rr][cc] === pawn) s += dr === 1 ? 10 : 5;
    }
  }
  return s;
}
// הערכה בסנטי-רגלים, מנקודת מבט של מי שהתור שלו
function skEval(pos) {
  const b = pos.b;
  const wf = new Array(8).fill(0), bf = new Array(8).fill(0);
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      if (b[r][c] === 'P') wf[c]++;
      else if (b[r][c] === 'p') bf[c]++;
    }

  let score = 0, phase = 0, wb = 0, bb = 0;
  let wk = [7, 4], bk = [0, 4];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (p === ' ') continue;
      const white = skIsWhite(p);
      const l = p.toLowerCase();
      const idx = (white ? r : 7 - r) * 8 + c;
      const own = white ? wf : bf, opp = white ? bf : wf;
      let v = SK_VAL[l];

      if (l === 'k') {
        if (white) wk = [r, c]; else bk = [r, c];
        v = 0;
      } else {
        v += SK_PST[l][idx];
        if (l === 'p') {
          const adv = white ? 6 - r : r - 1;
          if (skIsPassed(b, r, c, white))
            v += SK_PASSED[Math.max(0, Math.min(6, adv))];
          if (own[c] > 1) v -= 10;
          const left = c > 0 && own[c - 1] > 0;
          const right = c < 7 && own[c + 1] > 0;
          if (!left && !right) v -= 12;
        } else if (l === 'n') phase += 1;
        else if (l === 'b') { phase += 1; if (white) wb++; else bb++; }
        else if (l === 'r') {
          phase += 2;
          if (own[c] === 0) v += opp[c] === 0 ? 20 : 10;
        } else if (l === 'q') phase += 4;
      }
      score += white ? v : -v;
    }
  }
  if (wb >= 2) score += 30;
  if (bb >= 2) score -= 30;
  phase = Math.min(phase, 24);
  score += skKingScore(b, wk[0], wk[1], true, phase)
         - skKingScore(b, bk[0], bk[1], false, phase);

    const noise = (typeof SK_NOISE === 'number' ? SK_NOISE : 0);
  const base = pos.whiteTurn ? score : -score;
  return noise ? base + Math.floor(Math.random() * (2 * noise + 1)) - noise : base;
}

function skMaterialFor(pos) {
  let s = 0;
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      const p = pos.b[r][c];
      if (p === ' ') continue;
      s += skIsWhite(p) ? SK_VAL[p.toLowerCase()] : -SK_VAL[p.toLowerCase()];
    }
  return pos.whiteTurn ? s : -s;
}
// ===== חלק 2ב: חיפוש =====
const SK_MATE = 100000, SK_INF = 1000000, SK_MAXPLY = 64;

function skIsCapture(pos, m) {
  return pos.b[m.tr][m.tc] !== ' ' ||
    (pos.b[m.fr][m.fc].toLowerCase() === 'p' && m.fc !== m.tc);
}
function skSame(a, b) {
  return !!a && !!b && a.fr === b.fr && a.fc === b.fc &&
    a.tr === b.tr && a.tc === b.tc && a.promo === b.promo;
}
function skToTT(s, ply) {
  if (s > SK_MATE - SK_MAXPLY) return s + ply;
  if (s < -SK_MATE + SK_MAXPLY) return s - ply;
  return s;
}
function skFromTT(s, ply) {
  if (s > SK_MATE - SK_MAXPLY) return s - ply;
  if (s < -SK_MATE + SK_MAXPLY) return s + ply;
  return s;
}

class SkSearch {
  constructor(ms, baseKeys) {
    this.deadline = Date.now() + ms;
    this.stop = false;
    this.nodes = 0;
    this.tt = new Map();
    this.killers = [];
    for (let i = 0; i < SK_MAXPLY; i++) this.killers.push([null, null]);
    this.hist = [new Int32Array(4096), new Int32Array(4096)];
    this.path = baseKeys ? baseKeys.slice() : [];
  }

  tick() {
    if ((++this.nodes & 1023) === 0 && Date.now() >= this.deadline)
      this.stop = true;
  }

  gen(pos) { return pos.pseudoMoves().concat(pos.castleMoves()); }

  mscore(pos, m, ttMove, ply) {
    if (ttMove && skSame(m, ttMove)) return 2000000;
    const mover = pos.b[m.fr][m.fc].toLowerCase();
    let victim = pos.b[m.tr][m.tc].toLowerCase();
    if (victim === ' ' && mover === 'p' && m.fc !== m.tc) victim = 'p';
    if (victim !== ' ') return 10000 + 10 * SK_VAL[victim] - SK_VAL[mover];
    if (m.promo) return 15000 + SK_VAL[m.promo];
    const k = this.killers[ply];
    if (k && (skSame(m, k[0]) || skSame(m, k[1]))) return 5000;
    return this.hist[pos.whiteTurn ? 0 : 1][(m.fr * 8 + m.fc) * 64 + m.tr * 8 + m.tc];
  }

  order(pos, moves, ttMove, ply) {
    return moves
      .map(m => ({ m, s: this.mscore(pos, m, ttMove, ply) }))
      .sort((a, b) => b.s - a.s)
      .map(x => x.m);
  }

  negamax(pos, depth, alpha, beta, ply) {
    this.tick();
    if (this.stop) return 0;
    if (ply >= SK_MAXPLY - 1) return skEval(pos);
    const key = pos.key();
    if (this.path.includes(key)) return 0; // חזרה = תיקו
    this.path.push(key);
    const r = this.node(pos, key, depth, alpha, beta, ply);
    this.path.pop();
    return r;
  }

  node(pos, key, depth, alpha, beta, ply) {
    const side = pos.whiteTurn;
    const inCheck = pos.inCheck(side);
    if (pos.insufficientMaterial()) return 0;
    if (pos.halfmove >= 100 && !inCheck) return 0;
    if (depth <= 0) return this.quiesce(pos, alpha, beta, ply);

    const a0 = alpha;
    const e = this.tt.get(key);
    let ttMove = null;
    if (e) {
      ttMove = e.move;
      if (e.depth >= depth) {
        const s = skFromTT(e.score, ply);
        if (e.flag === 0) return s;
        if (e.flag === 1 && s >= beta) return s;
        if (e.flag === 2 && s <= alpha) return s;
      }
    }

    const moves = this.order(pos, this.gen(pos), ttMove, ply);
    let legal = 0, best = -SK_INF, bestMove = null;
    for (const m of moves) {
      const child = pos.copy();
      child.make(m);
      if (child.inCheck(side)) continue;
      legal++;
      const s = -this.negamax(child, depth - 1, -beta, -alpha, ply + 1);
      if (this.stop) return 0;
      if (s > best) { best = s; bestMove = m; }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (!skIsCapture(pos, m)) {
          const k = this.killers[ply];
          if (!skSame(m, k[0])) { k[1] = k[0]; k[0] = m; }
          const h = this.hist[side ? 0 : 1];
          const i = (m.fr * 8 + m.fc) * 64 + m.tr * 8 + m.tc;
          h[i] = Math.min(h[i] + depth * depth, 1000000);
        }
        break;
      }
    }
    if (legal === 0) return inCheck ? -SK_MATE + ply : 0;

    const flag = best <= a0 ? 2 : best >= beta ? 1 : 0;
    if (this.tt.size >= 200000) this.tt.clear();
    this.tt.set(key, { depth, score: skToTT(best, ply), flag, move: bestMove });
    return best;
  }

  quiesce(pos, alpha, beta, ply) {
    this.tick();
    if (this.stop) return 0;
    const side = pos.whiteTurn;
    const inCheck = pos.inCheck(side);
    const stand = skEval(pos);
    if (!inCheck) {
      if (stand >= beta) return beta;
      if (stand > alpha) alpha = stand;
    }
    if (ply >= SK_MAXPLY - 1) return stand;

    let moves = this.gen(pos).filter(
      m => inCheck || skIsCapture(pos, m) || m.promo);
    moves = this.order(pos, moves, null, ply);
    let legal = 0;
    for (const m of moves) {
      const child = pos.copy();
      child.make(m);
      if (child.inCheck(side)) continue;
      legal++;
      const s = -this.quiesce(child, -beta, -alpha, ply + 1);
      if (this.stop) return 0;
      if (s >= beta) return beta;
      if (s > alpha) alpha = s;
    }
    if (inCheck && legal === 0) return -SK_MATE + ply;
    return alpha;
  }
}

// baseKeys = מפתחות העמדות שקדמו לעמדה הזו במשחק (בלי העמדה עצמה)
function skSearch(pos, ms, maxDepth, baseKeys) {
  const S = new SkSearch(ms, baseKeys);
  const res = { move: null, score: 0, scoreWhite: 0, depth: 0, nodes: 0, ms: 0 };
  let moves = pos.legalMoves();
  if (!moves.length) return res;
  const t0 = Date.now();
  S.path.push(pos.key());

  let best = moves[0], bestScore = 0;
  for (let d = 1; d <= maxDepth; d++) {
    if (Date.now() >= S.deadline) break;
    moves = S.order(pos, moves, best, 0);
    let alpha = -SK_INF, iterBest = null;
    for (const m of moves) {
      const child = pos.copy();
      child.make(m);
      const s = -S.negamax(child, d - 1, -SK_INF, -alpha, 1);
      if (S.stop) break;
      if (iterBest === null || s > alpha) { alpha = s; iterBest = m; }
    }
    if (S.stop || !iterBest) break;
    best = iterBest;
    bestScore = alpha;
    res.depth = d;
    if (Math.abs(bestScore) > SK_MATE - 100) break;
  }
  res.move = best;
  res.score = bestScore;
  res.scoreWhite = pos.whiteTurn ? bestScore : -bestScore;
  res.nodes = S.nodes;
  res.ms = Date.now() - t0;
  return res;
}

// דירוג כל המהלכים בעומק קטן (לאחוזים ולסימוני איכות)
function skRank(pos, depth, ms, baseKeys) {
  const S = new SkSearch(ms, baseKeys);
  S.path.push(pos.key());
  const out = [];
  out.partial = false;
  for (const m of pos.legalMoves()) {
    const child = pos.copy();
    child.make(m);
    const s = -S.negamax(child, depth, -SK_INF, SK_INF, 1);
    if (S.stop) { out.partial = true; break; }
    out.push({ m, s });
  }
  out.sort((a, b) => b.s - a.s);
  return out;
}
// אחוז: כמה המהלך מובחן מהאחרים לפי פער ההערכה
function skPercent(list, pick) {
  const top = list[0].s;
  let sum = 0, mine = 0;
  for (const c of list) {
    const e = Math.exp((c.s - top) / 70);
    sum += e;
    if (skSame(c.m, pick)) mine = e;
  }
  return Math.max(1, Math.min(99, Math.round(100 * mine / sum)));
}

function skFormat(score) {
  if (Math.abs(score) > SK_MATE - 100) {
    const n = Math.floor((SK_MATE - Math.abs(score) + 1) / 2);
    return (score > 0 ? '+' : '-') + 'M' + n;
  }
  return (score >= 0 ? '+' : '-') + (Math.abs(score) / 100).toFixed(2);
}
// ===== חלק 3: סימוני איכות ו-Hint =====
const SK_L = { NONE: 0, BEST: 1, GREAT: 2, GOOD: 3,
  INACC: 4, MISTAKE: 5, BLUNDER: 6, FORCED: 7 };
const SK_L_NAMES = ["", "Best", "Great", "Good",
  "Inaccuracy", "Mistake", "Blunder", "Forced"];
const SK_L_SYMBOLS = ["", "★", "!", "✓", "?!", "?", "??", "F"];
const SK_L_COLORS = ["", "#81B64C", "#5C8BB0", "#96AF8B",
  "#F7C631", "#FFA459", "#CA3431", "#8B8987"];

function skClamp(s) {
  return Math.max(-1500, Math.min(1500, s));
}

// pos = העמדה לפני המהלך, played = המהלך ששוחק
// baseKeys = מפתחות העמדות שקדמו ל-pos (אפשר [])
function skClassify(pos, played, baseKeys) {
  if (pos.legalMoves().length <= 1) return SK_L.FORCED;
  const ranked = skRank(pos, 4, 700, baseKeys || []);
  if (!ranked.length) return SK_L.GOOD;

  const top = skClamp(ranked[0].s);
  let mine = null;
  for (const c of ranked) {
    if (skSame(c.m, played)) { mine = skClamp(c.s); break; }
  }
  if (mine === null) return SK_L.GOOD; // הזמן נגמר לפני שנבדק

  const loss = top - mine;
  if (loss <= 10) {
    const second = ranked.length > 1 ? skClamp(ranked[1].s) : top;
    return (top - second >= 150) ? SK_L.GREAT : SK_L.BEST;
  }
  if (loss <= 50) return SK_L.GOOD;
  if (loss <= 100) return SK_L.INACC;
  if (loss <= 250) return SK_L.MISTAKE;
  return SK_L.BLUNDER;
}

// המלצה: מהלך, הערכה, אחוז, ותגובה צפויה
function skHint(pos, baseKeys, ms, maxDepth) {
  const base = baseKeys || [];
  const res = skSearch(pos, ms || 1500, maxDepth || 8, base);
  const out = { move: res.move, score: res.score,
    scoreWhite: res.scoreWhite, depth: res.depth,
    pct: 0, reply: null, replyPct: 0 };
  if (!res.move || res.depth < 2) return out;

  const d2 = Math.max(2, Math.min(res.depth, 5) - 1);
  const mine = skRank(pos, d2, 700, base);
  if (mine.length) {
    const p = skPercent(mine, res.move);
    out.pct = mine.partial ? Math.min(p, 80) : p;
  }

  const after = pos.copy();
  after.make(res.move);
  if (after.hasLegalMove()) {
    const base2 = base.concat([pos.key()]);
    const opp = skRank(after, d2, 700, base2);
    if (opp.length) {
      out.reply = opp[0].m;
      const p = skPercent(opp, out.reply);
      out.replyPct = opp.partial ? Math.min(p, 80) : p;
    }
  }
  return out;
}
// ===== חלק 4א: לוח צף (טלפון) =====
const SKUI = {
  pos: SkPos.fromFen(SK_START),
  hist: [],      // { pos, move }
  flip: false,
  sel: null,
  targets: [],
  hint: null,
  busy: false,
  token: 0,
  over: '',
  auto: true,
    auto: true,
  labels: false,
  brilliant: 1,
  timeIdx: 1,
  started: false
};

function skSym(p) {
  return { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }[p.toLowerCase()] + '\uFE0E';
}

function skCss() {
  const s = document.createElement('style');
  s.textContent = `
  #sk-panel, #sk-panel *{box-sizing:border-box;margin:0;letter-spacing:normal;
    text-transform:none;font-family:sans-serif}
    #sk-launch{position:fixed;right:8px;bottom:8px;width:64px;height:64px;
    border-radius:50%;background:#262421;color:#fff;font-size:30px;
    border:2px solid #81B64C;z-index:2147483000;display:flex;
    align-items:center;justify-content:center;cursor:pointer;
    touch-action:none;user-select:none;-webkit-user-select:none;
    -webkit-touch-callout:none;overflow:hidden}
  #sk-launch img{width:100%;height:100%;object-fit:cover;pointer-events:none}
  #sk-panel{position:fixed;left:50%;bottom:60px;transform:translateX(-50%);
    width:min(88vw,300px);background:#262421;border-radius:12px;padding:6px;
    z-index:2147483000;display:none;container-type:inline-size}
  #sk-board{position:relative;display:grid;grid-template-columns:repeat(8,1fr);
    grid-template-rows:repeat(8,1fr);width:100%;aspect-ratio:1/1;
    user-select:none;touch-action:manipulation;overflow:hidden;border-radius:4px}
  .sk-sq{position:relative;display:flex;align-items:center;justify-content:center;
    font-size:9cqw;line-height:1;padding:0;overflow:hidden;min-width:0;min-height:0}
  .sk-pct{position:absolute;bottom:1px;left:50%;transform:translateX(-50%);
    background:#262421e6;color:#fff;font-weight:bold;font-size:9px;line-height:1;
    border-radius:7px;padding:2px 4px;z-index:2}
  #sk-arrow{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3}
  #sk-status{color:#e8e6e3;font-size:12px;line-height:1.3;min-height:32px;
    padding:6px 2px;white-space:pre-line}
  #sk-btns{display:flex;gap:4px}
  #sk-btns button{flex:1;height:34px;border:0;border-radius:8px;background:#3d3a37;
    color:#fff;font-size:12px;padding:0;cursor:pointer}
  #sk-btns button.main{background:#81B64C;color:#1b1b1b;font-weight:bold}
      #sk-handle{height:26px;font-size:18px}
  #sk-start{display:flex;flex-direction:column;align-items:center;gap:10px;
    padding:14px 12px 16px;touch-action:none;
    background:linear-gradient(180deg,#312e2b,#262421);border-radius:10px}
  #sk-logo{width:84px;height:84px;border-radius:50%;background:#1b1b1b;
    border:3px solid #81B64C;display:flex;align-items:center;justify-content:center;
    font-size:42px;color:#fff;overflow:hidden;box-shadow:0 4px 14px #0008}
  #sk-logo img{width:100%;height:100%;object-fit:cover;pointer-events:none}
  #sk-title{color:#fff;font-size:24px;font-weight:bold;letter-spacing:.5px}
  #sk-sub{color:#9b9792;font-size:12px;text-align:center;line-height:1.4}
  #sk-feats{width:100%;display:flex;flex-direction:column;gap:6px;margin:4px 0}
  .sk-feat{background:#1f1d1b;border-radius:8px;padding:8px 10px;color:#e8e6e3
    font-size:13px;display:flex;align-items:center;gap:8px}
  .sk-feat b{color:#81B64C;font-size:15px;width:18px;text-align:center}
  #sk-go{width:100%;height:50px;border:0;border-radius:12px;background:#81B64C;
    color:#1b1b1b;font-size:17px;font-weight:bold;cursor:pointer;
    box-shadow:0 3px 0 #5d8a35}
  #sk-go:active{transform:translateY(2px);box-shadow:0 1px 0 #5d8a35}
  #sk-ver{color:#6d6a66;font-size:11px}
    #sk-gear{position:absolute;top:2px;right:6px;width:30px;height:24px;
    background:none;border:0;color:#000;font-size:18px;line-height:1;cursor:pointer;
    filter:drop-shadow(0 0 1px #fff);z-index:5}
  #sk-set{display:none;padding:6px 4px}
  #sk-set h3{color:#fff;font-size:15px;margin:2px 0 8px}
  .sk-row{display:flex;justify-content:space-between;align-items:center;
    background:#1f1d1b;border-radius:8px;padding:10px;margin-bottom:6px;
    color:#e8e6e3;font-size:13px;cursor:pointer}
  .sk-row span{color:#81B64C;font-weight:bold}
  #sk-setback{width:100%;height:38px;border:0;border-radius:8px;background:#3d3a37;
    color:#fff;font-size:13px;margin-top:4px;cursor:pointer}
        .sk-dot{position:absolute;left:50%;top:50%;width:34%;height:34%;
    transform:translate(-50%,-50%);border-radius:50%;
    background:rgba(20,20,20,.45);pointer-events:none;z-index:2}
  .sk-ring{position:absolute;inset:4%;border-radius:50%;
    border:4px solid rgba(20,20,20,.45);pointer-events:none;z-index:2}`;
  document.head.appendChild(s);
}

function skStatusText() {
  const P = SKUI.pos;
  if (SKUI.over === 'checkmate') return 'Checkmate! ' + (P.whiteTurn ? 'Black' : 'White') + ' wins';
  if (SKUI.over === 'stalemate') return 'Stalemate - draw';
  if (SKUI.over === 'insufficient') return 'Draw - insufficient material';
  if (SKUI.over === 'fifty') return 'Draw - 50-move rule';
  if (SKUI.over === 'repetition') return 'Draw - threefold repetition';
  return (P.whiteTurn ? 'White' : 'Black') + ' to move' + (P.inCheck(P.whiteTurn) ? ' - CHECK' : '');
}

function skCheckEnd() {
  const P = SKUI.pos;
  let over = P.status();
  if (!over) {
    const k = P.key();
    let n = 1;
    for (const h of SKUI.hist) if (h.pos.key() === k) n++;
    if (n >= 3) over = 'repetition';
  }
  SKUI.over = over;
}

function skSetStatus(t) {
  document.getElementById('sk-status').textContent = t;
}

function skRender() {
  const board = document.getElementById('sk-board');
  const P = SKUI.pos;
  board.innerHTML = '';
  const h = SKUI.hint;
  for (let dr = 0; dr < 8; dr++) {
    for (let dc = 0; dc < 8; dc++) {
      const r = SKUI.flip ? 7 - dr : dr;
      const c = SKUI.flip ? 7 - dc : dc;
      const p = P.b[r][c];
      const sq = document.createElement('div');
      sq.className = 'sk-sq';
      sq.dataset.r = r;
      sq.dataset.c = c;
      let bg = (r + c) % 2 === 0 ? '#EEEED2' : '#769656';
      const last = SKUI.hist.length ? SKUI.hist[SKUI.hist.length - 1].move : null;
      if (last && ((last.fr === r && last.fc === c) || (last.tr === r && last.tc === c)))
        bg = (r + c) % 2 === 0 ? '#F5EB8A' : '#BACA44';
      if (h && h.move && ((h.move.fr === r && h.move.fc === c) || (h.move.tr === r && h.move.tc === c)))
        bg = '#7FB2E5';
            if (SKUI.sel && SKUI.sel[0] === r && SKUI.sel[1] === c)
        bg = (r + c) % 2 === 0 ? '#F6F08A' : '#C9D24F';
      sq.style.background = bg;
            if (p !== ' ') {
        sq.textContent = skSym(p);
        if (skIsWhite(p)) { sq.style.color = '#fff'; sq.style.textShadow = '0 0 4px #000'; }
        else { sq.style.color = '#1a1a1a'; sq.style.textShadow = '0 0 3px #fff'; }
      }
      if (SKUI.targets.some(m => m.tr === r && m.tc === c)) {
        const tint = p === ' ' ? 'rgba(30,140,60,0.55)' : 'rgba(220,50,40,0.60)';
        sq.style.background = 'linear-gradient(' + tint + ',' + tint + '), ' + bg;
        sq.style.boxShadow = 'inset 0 0 0 2px ' + (p === ' ' ? '#1e8c3c' : '#dc3228');
      }
      if (h && h.move && h.pct > 0 && h.move.tr === r && h.move.tc === c) {
        const b = document.createElement('span');
        b.className = 'sk-pct';
        b.textContent = h.pct + '%';
        sq.appendChild(b);
      }
      board.appendChild(sq);
    }
  }
  board.appendChild(skArrowSvg());
}

function skArrowSvg() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('id', 'sk-arrow');
  svg.setAttribute('viewBox', '0 0 8 8');
  const h = SKUI.hint;
  if (!h || !h.move) return svg;
  const m = h.move;
  const f = v => SKUI.flip ? 7 - v : v;
  const x1 = f(m.fc) + 0.5, y1 = f(m.fr) + 0.5;
  const x2 = f(m.tc) + 0.5, y2 = f(m.tr) + 0.5;
  const a = Math.atan2(y2 - y1, x2 - x1);
  const cs = Math.cos(a), sn = Math.sin(a);
  const head = 0.3;
  const tx = x2 - cs * 0.4, ty = y2 - sn * 0.4;
  const bx = tx - cs * head * 0.7, by = ty - sn * head * 0.7;
  const col = 'rgba(30,110,230,0.9)';
  const line = document.createElementNS(NS, 'line');
  line.setAttribute('x1', x1); line.setAttribute('y1', y1);
  line.setAttribute('x2', bx); line.setAttribute('y2', by);
  line.setAttribute('stroke', col);
  line.setAttribute('stroke-width', 0.18);
  line.setAttribute('stroke-linecap', 'round');
  const tri = document.createElementNS(NS, 'polygon');
  const p2x = tx - Math.cos(a - 0.5) * head, p2y = ty - Math.sin(a - 0.5) * head;
  const p3x = tx - Math.cos(a + 0.5) * head, p3y = ty - Math.sin(a + 0.5) * head;
  tri.setAttribute('points', `${tx},${ty} ${p2x},${p2y} ${p3x},${p3y}`);
  tri.setAttribute('fill', col);
  svg.appendChild(line);
  svg.appendChild(tri);
  return svg;
}

function skPlay(m) {
  SKUI.hist.push({ pos: SKUI.pos.copy(), move: m });
  SKUI.pos.make(m);
  SKUI.hint = null;
  SKUI.sel = null;
  SKUI.targets = [];
  SKUI.token++;
  skCheckEnd();
  skRender();
  skSetStatus(skStatusText());
    if (SKUI.auto && !SKUI.over && skMyTurn()) skBest();
}

function skOnSquare(r, c) {
  if (SKUI.over || SKUI.busy) return;
  const P = SKUI.pos;
  if (SKUI.sel) {
    const opts = SKUI.targets.filter(m => m.tr === r && m.tc === c);
    if (opts.length) {
      // קידום: בינתיים תמיד למלכה
      skPlay(opts.find(m => m.promo === 'q') || opts[0]);
      return;
    }
  }
  const p = P.b[r][c];
  if (p !== ' ' && skIsWhite(p) === P.whiteTurn) {
    if (SKUI.sel && SKUI.sel[0] === r && SKUI.sel[1] === c) {
      SKUI.sel = null;
      SKUI.targets = [];
    } else {
      SKUI.sel = [r, c];
      SKUI.targets = P.legalMoves().filter(m => m.fr === r && m.fc === c);
    }
  } else {
    SKUI.sel = null;
    SKUI.targets = [];
  }
  skRender();
}

function skSan(pos, m) {
  const p = pos.b[m.fr][m.fc];
  const l = p.toLowerCase();
  const file = c => String.fromCharCode(97 + c);
  const sq = (r, c) => file(c) + (8 - r);
  if (l === 'k' && Math.abs(m.tc - m.fc) === 2) return m.tc === 6 ? 'O-O' : 'O-O-O';
  const cap = skIsCapture(pos, m);
  let s = '';
  if (l === 'p') {
    if (cap) s += file(m.fc) + 'x';
    s += sq(m.tr, m.tc);
    if (m.promo) s += '=' + m.promo.toUpperCase();
  } else {
    s += l.toUpperCase();
    const same = pos.legalMoves().filter(o =>
      !skSame(o, m) && o.tr === m.tr && o.tc === m.tc &&
      pos.b[o.fr][o.fc] === p);
    if (same.length) {
      if (same.every(o => o.fc !== m.fc)) s += file(m.fc);
      else if (same.every(o => o.fr !== m.fr)) s += (8 - m.fr);
      else s += sq(m.fr, m.fc);
    }
    if (cap) s += 'x';
    s += sq(m.tr, m.tc);
  }
  const ch = pos.copy();
  ch.make(m);
  if (ch.inCheck(ch.whiteTurn)) s += ch.hasLegalMove() ? '+' : '#';
  return s;
}
function skMyTurn() {
  return SKUI.pos.whiteTurn === !SKUI.flip;
}
function skDone() {
  const h = SKUI.hint;
  if (SKUI.over || SKUI.busy || !h || !h.move) return;
  skPlay(h.move);
}

function skPaintBest() {
  const b = document.getElementById('sk-best');
  if (b) b.textContent = SKUI.auto ? 'Done' : 'Best';
}
const SK_TIMES = [800, 1500, 3000];
const SK_TIME_NAMES = ['Short', 'Medium', 'Long'];
const SK_BRI_NAMES = ['No', 'Sometimes', 'Yes'];

function skPaintSettings() {
  const set = (id, t) => {
    document.querySelector('#' + id + ' span').textContent = t;
  };
  set('sk-s-auto', SKUI.auto ? 'On' : 'Off');
  set('sk-s-lab', SKUI.labels ? 'On' : 'Off');
  set('sk-s-bri', SK_BRI_NAMES[SKUI.brilliant]);
  set('sk-s-time', SK_TIME_NAMES[SKUI.timeIdx]);
}

function skShowSettings(on) {
  document.getElementById('sk-set').style.display = on ? 'block' : 'none';
  const start = document.getElementById('sk-start');
  const main = document.getElementById('sk-main');
  if (on) {
    start.style.display = 'none';
    main.style.display = 'none';
    skPaintSettings();
  } else if (SKUI.started) {
    main.style.display = 'block';
    skRender();
  } else {
    start.style.display = 'flex';
  }
}
function skMyTurn() {
  return SKUI.pos.whiteTurn === !SKUI.flip;
}
function skBest() {
  if (SKUI.over || SKUI.busy) return;
  SKUI.busy = true;
  SKUI.sel = null;
  SKUI.targets = [];
  skSetStatus('Analyzing...');
  const tok = ++SKUI.token;
  const pos = SKUI.pos.copy();
  const keys = SKUI.hist.map(x => x.pos.key());
  skAsk(pos, keys, 1500, 8, h => {
    if (tok !== SKUI.token) return;
    SKUI.busy = false;
    if (!h || !h.move) { skSetStatus(skStatusText()); return; }
    SKUI.hint = h;
    skRender();
    let t = 'Best: ' + skSan(pos, h.move) + '   Eval: ' + skFormat(h.scoreWhite);
    if (h.reply) {
      const after = pos.copy();
      after.make(h.move);
      t += '\nLikely reply: ' + skSan(after, h.reply) + ' (' + h.replyPct + '%)';
    }
    skSetStatus(t);
  });
}

function skUndo() {
  if (SKUI.busy || !SKUI.hist.length) return;
  SKUI.pos = SKUI.hist.pop().pos;
  SKUI.hint = null;
  SKUI.sel = null;
  SKUI.targets = [];
  SKUI.token++;
  skCheckEnd();
  skRender();
  skSetStatus(skStatusText());
  if (SKUI.auto && !SKUI.over && skMyTurn()) skBest();
}

function skNew() {
  SKUI.pos = SkPos.fromFen(SK_START);
  SKUI.hist = [];
  SKUI.hint = null;
  SKUI.sel = null;
  SKUI.targets = [];
  SKUI.busy = false;
  SKUI.over = '';
  SKUI.token++;
  skRender();
  skSetStatus(skStatusText());
    if (SKUI.auto && !SKUI.over && skMyTurn()) skBest();
}
function skMount() {
  skCss();
  const launch = document.createElement('div');
  launch.id = 'sk-launch';
  launch.textContent = '♞';
  const panel = document.createElement('div');
  panel.id = 'sk-panel';
    panel.innerHTML =
    '<div id="sk-handle">&#8942;&#8942;&#8942;</div>' +
          '<button id="sk-gear">&#9881;</button>' +
    '<div id="sk-set"><h3>Settings</h3>' +
    '<div class="sk-row" id="sk-s-auto">Auto calculate<span></span></div>' +
    '<div class="sk-row" id="sk-s-lab">Move labels<span></span></div>' +
    '<div class="sk-row" id="sk-s-bri">Brilliant moves<span></span></div>' +
    '<div class="sk-row" id="sk-s-time">Think time<span></span></div>' +
    '<button id="sk-setback">Back</button></div>' +
        '<div id="sk-start"><div id="sk-logo">&#9822;</div>' +
    '<div id="sk-title">ShokoEngine</div>' +
    '<div id="sk-sub">Practice and analysis board</div>' +
    '<div id="sk-feats">' +
    '<div class="sk-feat"><b>&#10148;</b>Best move with arrow</div>' +
    '<div class="sk-feat"><b>%</b>Confidence and likely reply</div>' +
    '<div class="sk-feat"><b>&#9733;</b>Move quality labels</div></div>' +
    '<button id="sk-go">Start calculation</button>' +
    '<div id="sk-ver">v0.1 &middot; offline</div></div>' +
    '<div id="sk-main" style="display:none">' +
    '<div id="sk-board"></div><div id="sk-status"></div>' +
    '<div id="sk-btns"><button class="main" id="sk-best">' + (SKUI.auto ? 'Done' : 'Best') + '</button>' +
    '<button id="sk-undo">Undo</button><button id="sk-flip">Flip</button>' +
        '<button id="sk-new">New</button><button id="sk-auto">Auto</button></div></div>';
  document.body.appendChild(panel);
  document.body.appendChild(launch);
    skMakeDraggable(panel, document.getElementById('sk-handle'));
  skMakeDraggable(panel, document.getElementById('sk-start'));

    skMakeLaunchDraggable(launch, () => {
    panel.style.display = panel.style.display === 'block' ? 'none' : 'block';
  });
  document.getElementById('sk-board').addEventListener('click', e => {
    const sq = e.target.closest('.sk-sq');
    if (sq) skOnSquare(+sq.dataset.r, +sq.dataset.c);
  });
    const bestBtn = document.getElementById('sk-best');
  bestBtn.onclick = () => {
    if (SKUI.auto) skDone(); else skBest();
  };
  document.getElementById('sk-undo').onclick = skUndo;
    document.getElementById('sk-flip').onclick = () => {
    SKUI.flip = !SKUI.flip;
    skRender();
    if (SKUI.auto && !SKUI.over && skMyTurn()) skBest();
  };
  document.getElementById('sk-new').onclick = skNew;
    const autoBtn = document.getElementById('sk-auto');
  const paintAuto = () => {
    autoBtn.style.background = SKUI.auto ? '#81B64C' : '#3d3a37';
    autoBtn.style.color = SKUI.auto ? '#1b1b1b' : '#fff';
  };
    document.getElementById('sk-gear').onclick = () => skShowSettings(true);
  document.getElementById('sk-setback').onclick = () => skShowSettings(false);
  document.getElementById('sk-s-auto').onclick = () => {
    SKUI.auto = !SKUI.auto;
    paintAuto();
    skPaintSettings();
  };
  document.getElementById('sk-s-lab').onclick = () => {
    SKUI.labels = !SKUI.labels;
    skPaintSettings();
  };
  document.getElementById('sk-s-bri').onclick = () => {
    SKUI.brilliant = (SKUI.brilliant + 1) % 3;
    skPaintSettings();
  };
  document.getElementById('sk-s-time').onclick = () => {
    SKUI.timeIdx = (SKUI.timeIdx + 1) % 3;
    skPaintSettings();
  };
  paintAuto();
  autoBtn.onclick = () => {
    SKUI.auto = !SKUI.auto;
    paintAuto();
    if (SKUI.auto) skBest();
    skPaintBest();
  };
      document.getElementById('sk-go').onclick = () => {
        SKUI.started = true;
    document.getElementById('sk-start').style.display = 'none';
    document.getElementById('sk-main').style.display = 'block';
    skRender();
    skSetStatus(skStatusText());
    if (SKUI.auto && !SKUI.over && skMyTurn()) skBest();
  };
  skLoadLogo(document.getElementById('sk-logo'));
  skRender();
  skSetStatus(skStatusText());
}
function skMakeDraggable(panel, handle) {
  let sx = 0, sy = 0, ox = 0, oy = 0, drag = false;
  handle.addEventListener('touchstart', e => {
    const t = e.touches[0];
    const r = panel.getBoundingClientRect();
    panel.style.transform = 'none';
    panel.style.left = r.left + 'px';
    panel.style.top = r.top + 'px';
    panel.style.bottom = 'auto';
    sx = t.clientX; sy = t.clientY; ox = r.left; oy = r.top;
    drag = true;
  }, { passive: true });
  handle.addEventListener('touchmove', e => {
    if (!drag) return;
    const t = e.touches[0];
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const x = Math.max(0, Math.min(innerWidth - w, ox + t.clientX - sx));
    const y = Math.max(0, Math.min(innerHeight - h, oy + t.clientY - sy));
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
    e.preventDefault();
  }, { passive: false });
  handle.addEventListener('touchend', () => { drag = false; });
}
function skMakeLaunchDraggable(el, onTap) {
  let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, down = false;

  function start(x, y) {
    const r = el.getBoundingClientRect();
    el.style.right = 'auto'; el.style.bottom = 'auto';
    el.style.left = r.left + 'px'; el.style.top = r.top + 'px';
    sx = x; sy = y; ox = r.left; oy = r.top;
    moved = false; down = true;
  }
  function move(x, y) {
    if (!down) return;
    const dx = x - sx, dy = y - sy;
    if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
    if (!moved) return;
    el.style.left = Math.max(0, Math.min(innerWidth - el.offsetWidth, ox + dx)) + 'px';
    el.style.top = Math.max(0, Math.min(innerHeight - el.offsetHeight, oy + dy)) + 'px';
  }
  function end() {
    if (!down) return;
    down = false;
    if (!moved) onTap();
  }

  el.addEventListener('touchstart', e => {
    const t = e.touches[0];
    start(t.clientX, t.clientY);
    e.stopPropagation();
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    const t = e.touches[0];
    move(t.clientX, t.clientY);
    e.preventDefault();
    e.stopPropagation();
  }, { passive: false });
  el.addEventListener('touchend', e => {
    end();
    e.preventDefault();
    e.stopPropagation();
  }, { passive: false });
  el.addEventListener('touchcancel', () => { down = false; });

  // עכבר (מחשב)
  el.addEventListener('mousedown', e => {
    start(e.clientX, e.clientY);
    e.preventDefault();
  });
  window.addEventListener('mousemove', e => move(e.clientX, e.clientY));
  window.addEventListener('mouseup', end);
}
let skWorker = null, skWorkerFailed = false;

function skBuildWorkerSrc() {
  const consts = {
    SK_START, SK_VAL, SK_PST, SK_K_MG, SK_K_EG,
    SK_PASSED, SK_MATE, SK_INF, SK_MAXPLY
  };

  let s = '';
  for (const k in consts)
    s += 'const ' + k + '=' + JSON.stringify(consts[k]) + ';\n';
  s += 'const SK_NOISE = 0;\n';

  s += SkPos.toString() + '\n' + SkSearch.toString() + '\n';
  for (const k of Object.keys(SkPos.prototype))
  s += 'SkPos.prototype.' + k + '=' + SkPos.prototype[k].toString() + ';\n';

  for (const f of [
    skIsWhite, skIsPassed, skKingScore, skEval,
    skIsCapture, skSame, skToTT, skFromTT, skSearch,
    skRank, skPercent, skClamp, skHint
  ])
    s += f.toString() + '\n';

  s += 'onmessage=function(e){var d=e.data;' +
    'postMessage(skHint(SkPos.fromFen(d.fen),d.keys,d.ms,d.depth));};';

  return s;
}

let SK_ENGINE_SRC = '';

try {
  SK_ENGINE_SRC = skBuildWorkerSrc();
} catch (e) {
}
function skFen(pos) {
  const rows = pos.b.map(row => {
    let s = '', n = 0;

    for (const ch of row) {
      if (ch === ' ') n++;
      else {
        if (n) { s += n; n = 0; }
        s += ch;
      }
    }

    return s + (n ? n : '');
  }).join('/');

  const cas = (pos.cas.K ? 'K' : '') + (pos.cas.Q ? 'Q' : '')
    + (pos.cas.k ? 'k' : '') + (pos.cas.q ? 'q' : '') || '-';

  const ep = pos.epRow >= 0
    ? String.fromCharCode(97 + pos.epCol) + (8 - pos.epRow) : '-';
  return rows + ' ' + (pos.whiteTurn ? 'w' : 'b') + ' ' + cas + ' '
    + ep + ' ' + pos.halfmove + ' ' + pos.fullmove;
}
function skAsk(pos, keys, ms, depth, done) {
  if (skWorkerFailed) {
    done(skHint(pos, keys, ms, depth));
    return;
  }

  try {
    if (!skWorker) {
      const src = SK_ENGINE_SRC;
      skWorker = new Worker(URL.createObjectURL(
        new Blob([src], { type: 'text/javascript' })
      ));
    }

    const w = skWorker;
    w.onmessage = e => {
      const h = e.data;
      if (h.move && h.reply === undefined) h.reply = null;
      done(h);
    };

    w.onerror = () => {
      skWorkerFailed = true;
      skWorker = null;
      done(skHint(pos, keys, ms, depth));
    };

    w.postMessage({ fen: skFen(pos), keys, ms, depth });
  } catch (e) {
    skWorkerFailed = true;
    done(skHint(pos, keys, ms, depth));
  }
}
  function skLoadLogo(el) {
  const url = 'https://raw.githubusercontent.com/yuvalth3king-hub/ShokoE/refs/heads/main/icon-512.png';
  const note = t => { const s = document.getElementById('sk-status'); if (s) s.textContent = t; };
  if (typeof GM_xmlhttpRequest !== 'function') { note('Logo: no GM access'); return; }
  GM_xmlhttpRequest({
    method: 'GET',
    url,
    responseType: 'arraybuffer',
    onload: r => {
      if (r.status !== 200 || !r.response) { note('Logo: HTTP ' + r.status); return; }
      const bytes = new Uint8Array(r.response);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const src = 'data:image/png;base64,' + btoa(bin);
      const put = t => {
        if (!t) return;
        const img = document.createElement('img');
        img.src = src;
        img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;pointer-events:none;display:block';
        t.textContent = '';
        t.appendChild(img);
      };
      put(el);
      put(document.getElementById('sk-logo'));
    },
    onerror: () => note('Logo: request failed'),
    ontimeout: () => note('Logo: timeout')
  });
}
try {
  if (document.body) skMount();
  else document.addEventListener('DOMContentLoaded', () => {
    try {
      skMount();
    } catch (e) {
      alert('Mount error: ' + e.message);
    }
  });
} catch (e) {
  alert('Mount error: ' + e.message);
}
