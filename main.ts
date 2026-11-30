// Cube solver: my own Kociemba two-phase implementation, written from scratch.
// Reads /input/<id>/cube.txt (54-letter facelet string, Kociemba order U,R,F,D,L,B)
// and writes /output/<id>/solution.txt (moves separated by spaces, half-turn metric).
// Deterministic by construction: fixed node budgets only, no wall clock, no randomness.
// The cube's move definitions (the six face turns and the facelet layout) are the
// competition's published spec; the search, coordinates, tables and pruning are mine.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces: U=0 R=1 F=2 D=3 L=4 B=5. Corners: URF=0 UFL=1 ULB=2 UBR=3 DFR=4 DLF=5 DBL=6 DRB=7.
// Edges: UR=0 UF=1 UL=2 UB=3 DR=4 DF=5 DL=6 DB=7 FR=8 FL=9 BL=10 BR=11.
// A move is {cp, co, ep, eo}: applying it to a state gives
//   newCp[to] = oldCp[cp[to]], newCo[to] = (oldCo[cp[to]] + co[to]) % 3, and the same for edges.
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];
const FACES = 'URFDLB';
const FACE_AXIS = [0, 1, 2, 0, 1, 2]; // U/D=0, R/L=1, F/B=2

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function identityMove() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
// Compose moves: (a then b).cp[to] = a.cp[b.cp[to]], orientations add mod 3 / mod 2.
function mulMove(a, b) {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let to = 0; to < 8; to++) { cp[to] = a.cp[b.cp[to]]; co[to] = (a.co[b.cp[to]] + b.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { ep[to] = a.ep[b.ep[to]]; eo[to] = (a.eo[b.ep[to]] + b.eo[to]) % 2; }
  return { cp, co, ep, eo };
}
// The 18 moves: face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const MOVES = [];
for (let face = 0; face < 6; face++) {
  let m = identityMove();
  const base = { cp: BASIC_CP[face], co: BASIC_CO[face], ep: BASIC_EP[face], eo: BASIC_EO[face] };
  for (let p = 0; p < 3; p++) { m = mulMove(m, base); MOVES.push(m); }
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// Phase-2 moves only: U U2 U' D D2 D' R2 L2 F2 B2.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  const seenC = new Set(); const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Apply a move to a cubie state (returns a fresh state).
function applyMove(st, m) {
  const mv = MOVES[m];
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let to = 0; to < 8; to++) { cp[to] = st.cp[mv.cp[to]]; co[to] = (st.co[mv.cp[to]] + mv.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { ep[to] = st.ep[mv.ep[to]]; eo[to] = (st.eo[mv.ep[to]] + mv.eo[to]) % 2; }
  return { cp, co, ep, eo };
}
function applyMoves(st, moves) {
  let cur = st;
  for (const m of moves) cur = applyMove(cur, m);
  return cur;
}

// ---------------------------------------------------------------- coordinates
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
// Corner orientation: base-3 digits of corners 0..6 (corner 7 follows from the sum).
function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t += co[i] * POW3[i];
  return t;
}
function twistToCo(t) {
  const co = new Array(8); let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = ((t / POW3[i]) | 0) % 3; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
// Edge orientation: bits of edges 0..10 (edge 11 follows from the parity).
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f += eo[i] << i;
  return f;
}
function flipToEo(f) {
  const eo = new Array(12); let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = (f >> i) & 1; sum += eo[i]; }
  eo[11] = sum % 2;
  return eo;
}
// E-slice: which 4 of the 12 edge positions hold the slice edges (cubies 8..11).
// Index = C(p0,1)+C(p1,2)+C(p2,3)+C(p3,4) for the sorted positions p0<p1<p2<p3.
function sliceOf(ep) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  return cnk(pos[0], 1) + cnk(pos[1], 2) + cnk(pos[2], 3) + cnk(pos[3], 4);
}
function sliceToEp(s) {
  let idx = s; const pos = new Array(4);
  for (let k = 4; k >= 1; k--) {
    let d = 0;
    while (cnk(d + 1, k) <= idx) d++;
    pos[k - 1] = d; idx -= cnk(d, k);
  }
  const ep = new Array(12); let sliceCubie = 8; let plainCubie = 0;
  for (let p = 0; p < 12; p++) {
    if (pos.includes(p)) ep[p] = sliceCubie++;
    else ep[p] = plainCubie++;
  }
  return ep;
}
// Corner permutation: Lehmer code of cp (0..40319).
function cornerPermOf(cp) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (cp[j] < cp[i]) c++;
    p += c * FACT[7 - i];
  }
  return p;
}
function permToCp(p) {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7]; const cp = new Array(8);
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const c = ((p / f) | 0); cp[i] = pool.splice(c, 1)[0]; p -= c * f; }
  return cp;
}
// Edge permutation of the 8 non-slice edges (positions 0..7, cubies 0..7): Lehmer code.
function edgePermOf(ep) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (ep[j] < ep[i]) c++;
    p += c * FACT[7 - i];
  }
  return p;
}
function edgePermToEp(p) {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7]; const ep = new Array(12);
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const c = ((p / f) | 0); ep[i] = pool.splice(c, 1)[0]; p -= c * f; }
  for (let i = 0; i < 4; i++) ep[8 + i] = 8 + i;
  return ep;
}
// Slice permutation: order of the 4 slice edges inside positions 8..11: Lehmer code 0..23.
function slicePermOf(ep) {
  const ranks = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  let p = 0;
  for (let i = 0; i < 4; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (ranks[j] < ranks[i]) c++;
    p += c * FACT[3 - i];
  }
  return p;
}
function slicePermToEp(p) {
  const pool = [8, 9, 10, 11]; const ep = new Array(12);
  for (let i = 0; i < 8; i++) ep[i] = i;
  for (let i = 0; i < 4; i++) { const f = FACT[3 - i]; const c = ((p / f) | 0); ep[8 + i] = pool.splice(c, 1)[0]; p -= c * f; }
  return ep;
}

// ---------------------------------------------------------------- move tables
// twistMove[2187*18], flipMove[2048*18], sliceMove[495*18]: coordinate after a move.
const twistMove = new Uint16Array(2187 * 18);
const flipMove = new Uint16Array(2048 * 18);
const sliceMove = new Uint16Array(495 * 18);
const cornerPermMove = new Uint16Array(40320 * 10);
const edgePermMove = new Uint16Array(40320 * 10);
const slicePermMove = new Uint16Array(24 * 10);

function buildMoveTables() {
  const id = identityMove();
  for (let t = 0; t < 2187; t++) {
    const st = { cp: id.cp, co: twistToCo(t), ep: id.ep, eo: id.eo };
    for (let m = 0; m < 18; m++) twistMove[t * 18 + m] = twistOf(applyMove(st, m).co);
  }
  for (let f = 0; f < 2048; f++) {
    const st = { cp: id.cp, co: id.co, ep: id.ep, eo: flipToEo(f) };
    for (let m = 0; m < 18; m++) flipMove[f * 18 + m] = flipOf(applyMove(st, m).eo);
  }
  for (let s = 0; s < 495; s++) {
    const st = { cp: id.cp, co: id.co, ep: sliceToEp(s), eo: id.eo };
    for (let m = 0; m < 18; m++) sliceMove[s * 18 + m] = sliceOf(applyMove(st, m).ep);
  }
  for (let p = 0; p < 40320; p++) {
    const cp = permToCp(p);
    const st = { cp, co: id.co, ep: id.ep, eo: id.eo };
    for (let k = 0; k < 10; k++) cornerPermMove[p * 10 + k] = cornerPermOf(applyMove(st, PHASE2_MOVES[k]).cp);
  }
  for (let p = 0; p < 40320; p++) {
    const ep = edgePermToEp(p);
    const st = { cp: id.cp, co: id.co, ep, eo: id.eo };
    for (let k = 0; k < 10; k++) edgePermMove[p * 10 + k] = edgePermOf(applyMove(st, PHASE2_MOVES[k]).ep);
  }
  for (let p = 0; p < 24; p++) {
    const ep = slicePermToEp(p);
    const st = { cp: id.cp, co: id.co, ep, eo: id.eo };
    for (let k = 0; k < 10; k++) slicePermMove[p * 10 + k] = slicePermOf(applyMove(st, PHASE2_MOVES[k]).ep);
  }
}

// ---------------------------------------------------------------- pruning tables
// BFS distances (Int8, -1 = unvisited) from the solved state.
function bfsPrun(size, nMoves, start, next) {
  const prun = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  prun[start] = 0; queue[0] = start;
  let head = 0; let tail = 1;
  while (head < tail) {
    const s = queue[head++];
    const d = prun[s];
    for (let m = 0; m < nMoves; m++) {
      const ns = next(s, m);
      if (prun[ns] < 0) { prun[ns] = d + 1; queue[tail++] = ns; }
    }
  }
  return prun;
}
let sliceTwistPrun, sliceFlipPrun, sliceUrfPrun, sliceUrPrun;
function buildPruningTables() {
  // Phase 1: (slice, twist) over the 18 moves; solved slice is 494, twist 0.
  sliceTwistPrun = bfsPrun(495 * 2187, 18, 494 * 2187 + 0, (s, m) => {
    const sl = (s / 2187) | 0; const tw = s % 2187;
    return sliceMove[sl * 18 + m] * 2187 + twistMove[tw * 18 + m];
  });
  // Phase 1: (slice, flip) over the 18 moves.
  sliceFlipPrun = bfsPrun(495 * 2048, 18, 494 * 2048 + 0, (s, m) => {
    const sl = (s / 2048) | 0; const fl = s % 2048;
    return sliceMove[sl * 18 + m] * 2048 + flipMove[fl * 18 + m];
  });
  // Phase 2: (slice perm, corner perm) over the 10 phase-2 moves.
  sliceUrfPrun = bfsPrun(24 * 40320, 10, 0, (s, m) => {
    const sp = (s / 40320) | 0; const cp = s % 40320;
    return slicePermMove[sp * 10 + m] * 40320 + cornerPermMove[cp * 10 + m];
  });
  // Phase 2: (slice perm, edge perm) over the 10 phase-2 moves.
  sliceUrPrun = bfsPrun(24 * 40320, 10, 0, (s, m) => {
    const sp = (s / 40320) | 0; const ep = s % 40320;
    return slicePermMove[sp * 10 + m] * 40320 + edgePermMove[ep * 10 + m];
  });
}

// The inverse of a cubie state: invCp[cp[i]] = i, orientations negated.
function inverseCube(st) {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[st.cp[i]] = i; co[st.cp[i]] = (3 - st.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[st.ep[i]] = i; eo[st.ep[i]] = st.eo[i]; }
  return { cp, co, ep, eo };
}
// Invert a move list: reverse the order, each quarter turn flips direction.
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    const f = (m / 3) | 0; const p = m % 3;
    out[i] = f * 3 + (p === 1 ? 1 : 2 - p);
  }
  return out;
}

// ---------------------------------------------------------------- search
// Node budget: the only limit. Counting nodes, never the clock, keeps runs deterministic.
let nodeCount = 0;
let nodeLimit = 15000000;
let stopSearch = false; // node budget exhausted: abort the whole solve
let stopDepth = false; // enough phase-1 solutions at this depth: stop enumerating it
let reversePhase1 = false; // try the phase-1 moves in reverse order: a different sample of solutions
const K_PER_DEPTH = 1024; // phase-1 solutions tried per depth
const NODE_BUDGET = 15000000; // per cube; the run stays well inside the 60 s wall
const MAX_PHASE1_DEPTH = 15;

function phase1Heu(tw, fl, sl) {
  const a = sliceTwistPrun[sl * 2187 + tw];
  const b = sliceFlipPrun[sl * 2048 + fl];
  return a > b ? a : b;
}
function phase2Heu(cp, ep, sp) {
  const a = sliceUrfPrun[sp * 40320 + cp];
  const b = sliceUrPrun[sp * 40320 + ep];
  return a > b ? a : b;
}

// Phase-1 DFS: enumerates phase-1 move lists of exactly maxDepth that land in G1.
// onHit(len) is called for each; it returns false to stop enumerating this depth.
// Canonical move order: never the same face twice, and on one axis faces run in
// increasing index (U before D, R before L, F before B) since same-axis turns commute.
function phase1DFS(tw, fl, sl, depth, maxDepth, lastFace, moves, onHit) {
  if (stopSearch) return;
  nodeCount++;
  if (nodeCount > nodeLimit) { stopSearch = true; return; }
  const h = phase1Heu(tw, fl, sl);
  if (depth + h > maxDepth) return;
  if (h === 0) {
    if (depth === maxDepth) { if (onHit(depth) === false) stopDepth = true; }
    return;
  }
  if (depth === maxDepth) return;
  for (let mi = 0; mi < 18; mi++) {
    const m = reversePhase1 ? 17 - mi : mi;
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && FACE_AXIS[face] === FACE_AXIS[lastFace] && face < lastFace) continue;
    moves[depth] = m;
    phase1DFS(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth + 1, maxDepth, face, moves, onHit);
    if (stopSearch || stopDepth) return;
  }
}

// Phase-2 IDA*: shortest phase-2 sequence (up to cap moves) for a G1 cube, or null.
function phase2DFS(cp, ep, sp, depth, maxDepth, lastFace, moves) {
  if (stopSearch) return null;
  nodeCount++;
  if (nodeCount > nodeLimit) { stopSearch = true; return null; }
  const h = phase2Heu(cp, ep, sp);
  if (depth + h > maxDepth) return null;
  if (h === 0) return moves.slice(0, depth);
  if (depth === maxDepth) return null;
  for (let k = 0; k < 10; k++) {
    const m = PHASE2_MOVES[k];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && FACE_AXIS[face] === FACE_AXIS[lastFace] && face < lastFace) continue;
    moves[depth] = m;
    const r = phase2DFS(cornerPermMove[cp * 10 + k], edgePermMove[ep * 10 + k], slicePermMove[sp * 10 + k], depth + 1, maxDepth, face, moves);
    if (r !== null || stopSearch) return r;
  }
  return null;
}
function phase2Solve(cube, cap) {
  if (cap < 0) return null;
  const cp = cornerPermOf(cube.cp);
  const ep = edgePermOf(cube.ep);
  const sp = slicePermOf(cube.ep);
  const h0 = phase2Heu(cp, ep, sp);
  for (let d = h0; d <= cap; d++) {
    const r = phase2DFS(cp, ep, sp, 0, d, -1, new Array(d));
    if (r !== null || stopSearch) return r;
  }
  return null;
}

// Solve one cube: try phase-1 depths from the lower bound up, and for each
// phase-1 solution solve phase 2 optimally, keeping the shortest total found.
function solveCube(cube, budget, kPerDepth, reversed = false) {
  nodeLimit = budget;
  nodeCount = 0;
  stopSearch = false;
  reversePhase1 = reversed;
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const h0 = phase1Heu(tw0, fl0, sl0);
  let best = null;
  let bestLen = 23; // only accept totals under 23 (the baseline lands at 21-22)
  const moves = new Array(MAX_PHASE1_DEPTH);
  for (let d1 = h0; d1 <= MAX_PHASE1_DEPTH; d1++) {
    if (d1 >= bestLen || stopSearch) break;
    let found = 0;
    stopDepth = false;
    phase1DFS(tw0, fl0, sl0, 0, d1, -1, moves, (len) => {
      found++;
      const g1 = applyMoves(cube, moves.slice(0, len));
      const p2 = phase2Solve(g1, bestLen - len - 1);
      if (p2 !== null) { bestLen = len + p2.length; best = moves.slice(0, len).concat(p2); }
      if (stopSearch || found >= kPerDepth) return false;
      return true;
    });
  }
  return best;
}

// ---------------------------------------------------------------- driver
buildMoveTables();
buildPruningTables();

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  // Solve both the cube and its inverse (the same node budget split in
  // half); a solution for the inverse, inverted, solves the original, and
  // the two searches explore different branches, so keep the shorter.
  let sol = solveCube(cube, NODE_BUDGET / 2, K_PER_DEPTH);
  const solInv = solveCube(inverseCube(cube), NODE_BUDGET / 2, K_PER_DEPTH);
  if (solInv !== null) {
    const inv2 = invertMoves(solInv);
    if (sol === null || inv2.length < sol.length) sol = inv2;
  }
  // Third sample: the original cube with the phase-1 moves tried in
  // reverse order, which surfaces different phase-1 solutions.
  const solRev = solveCube(cube, NODE_BUDGET / 2, K_PER_DEPTH, true);
  if (solRev !== null && (sol === null || solRev.length < sol.length)) sol = solRev;
  if (sol === null) sol = solveCube(cube, 40000000, 1); // generous retry, first solution only
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (sol === null ? [] : sol).map(moveName).join(' ') + '\n');
}
