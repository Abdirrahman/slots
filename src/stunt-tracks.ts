import type { VersionedTrack } from "./authored-track";
import type { TrackPose } from "./presentation";
import { stuntsForTrack } from "./track-stunts";

/** Keep stunt-tracks independent of presentation.ts runtime initialization (zero circular import!). */
const STUNT_LANE_SPACING = 1.35;

export interface SurfaceBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly topY: number;
}

/**
 * Single source of truth for bounded elevated furniture colliders shared by:
 * - `room-builders.ts` (rendered dining tables, beds, kitchen counters, sofas, garden terraces)
 * - `crash-physics.ts` (ballistic wreck tabletop/floor collisions)
 * - geometry invariant tests (verifying ZERO track-vs-furniture solid clipping across all 5 stunt rooms!)
 */
export const TRACK_SURFACES: Readonly<Record<string, readonly SurfaceBox[]>> = Object.freeze({
  "dining-loop-gp": Object.freeze([
    { minX: 4, maxX: 34, minZ: 13, maxZ: 27, topY: 8.3 },       // Walnut dining table
    { minX: -34, maxX: -12, minZ: 13, maxZ: 27, topY: 8.1 },    // Separate walnut serving cart
  ]),
  "bedroom-stunt-run": Object.freeze([
    { minX: 4, maxX: 32, minZ: 13, maxZ: 27, topY: 5.5 },       // Quilted bed mattress
    { minX: -32, maxX: -12, minZ: 13, maxZ: 27, topY: 5.4 },    // Panelled bedroom dresser
  ]),
  "kitchen-counter-blitz": Object.freeze([
    { minX: 4, maxX: 36, minZ: 14, maxZ: 30, topY: 8.15 },      // East granite counter (flush to takeoff lip!)
    { minX: -34, maxX: -12, minZ: 14, maxZ: 30, topY: 8.15 },   // Center granite kitchen island
  ]),
  "living-room-gp": Object.freeze([
    { minX: 6, maxX: 34, minZ: 16, maxZ: 32, topY: 6.9 },       // Tufted velvet sofa deck
    { minX: -28, maxX: -10, minZ: 16, maxZ: 32, topY: 6.6 },    // Glass coffee table
  ]),
  "roof-garden-dusk": Object.freeze([
    { minX: 8, maxX: 28, minZ: 18, maxZ: 32, topY: 6.2 },       // East brick planter terrace
    { minX: -28, maxX: -8, minZ: 18, maxZ: 32, topY: 6.2 },     // West brick planter terrace
  ]),
});

export interface StuntPoseFrame {
  readonly forward: readonly [number, number, number];
  /** Unit vector pointing toward Lane 0 (driver left in Three.js right-handed +Z forward space). */
  readonly left: readonly [number, number, number];
  /** Unit surface normal pointing out of the road top (inward on 360° vertical loops & corkscrews). */
  readonly up: readonly [number, number, number];
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface ControlKnot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly bank: number;
}

interface LoopSpec {
  readonly kind: "loop" | "corkscrew";
  /** Parameter range along the base closed spline [0..1) where this stunt is inserted. */
  readonly uStart: number;
  readonly uEnd: number;
  /** Explicit unit horizontal entry/exit travel direction (allows monotonic lateral offset with 0° kink!). */
  readonly forwardDir: readonly [number, number, number];
  readonly radius: number;
}

interface SampledFrame {
  readonly progress: number;
  readonly pos: Vec3;
  readonly forward: Vec3;
  readonly left: Vec3;
  readonly up: Vec3;
  readonly bank: number;
  readonly stuntKind: "loop" | "corkscrew" | "gap" | "bank" | "normal";
}

interface StuntTrackRuntime {
  readonly track: VersionedTrack;
  readonly samples: readonly SampledFrame[];
}

function vSub(a: Vec3, b: Vec3): Vec3 { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function vAdd(a: Vec3, b: Vec3): Vec3 { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
function vScale(a: Vec3, s: number): Vec3 { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
function vCross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function vDot(a: Vec3, b: Vec3): number { return a.x * b.x + a.y * b.y + a.z * b.z; }
function vLen(a: Vec3): number { return Math.hypot(a.x, a.y, a.z); }
function vNorm(a: Vec3, fallback: Vec3 = { x: 0, y: 1, z: 0 }): Vec3 {
  const len = vLen(a);
  return len > 1e-6 ? { x: a.x / len, y: a.y / len, z: a.z / len } : fallback;
}
function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function modulo(v: number, m: number): number { return ((v % m) + m) % m; }
function smootherstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/**
 * Generates an arc-length-parameterized, non-self-intersecting, gimbal-lock-free 3D stunt track!
 * - Vertical 360° loops monotonically shift laterally by >= 7.5u via C2 smootherstep(t) between
 *   parallel offset entry/exit straights -> ZERO base X-crossing and ZERO slope kink!
 * - Helical 360° corkscrew sweeps a wide 56u, 5.2u-radius barrel-roll -> ZERO bowtie pinch or outer-lane fold!
 * - Resampled at 720 constant 3D arc-length intervals (world-speed distortion < 1.01x).
 * - Per-lane tangents are derived from each driven lane's actual 3D offset curve in `sampleStuntTrackPose`.
 */
function buildStuntFrames(
  track: VersionedTrack,
  knots: readonly ControlKnot[],
  stuntSpecs: readonly LoopSpec[],
  sampleCount = 720,
): readonly SampledFrame[] {
  const n = knots.length;
  const basePos = (u: number): Vec3 => {
    const scaled = modulo(u, 1) * n;
    const i = Math.floor(scaled) % n;
    const t = scaled - Math.floor(scaled);
    let k0: Vec3 = knots[(i - 1 + n) % n]!;
    const k1: Vec3 = knots[i]!;
    const k2: Vec3 = knots[(i + 1) % n]!;
    let k3: Vec3 = knots[(i + 2) % n]!;
    // Keep Catmull-Rom entry/exit tangents strictly collinear with lateral-offset loops (0.0° join kink!)
    for (const spec of stuntSpecs) {
      if (spec.kind !== "loop") continue;
      const startIdx = Math.round(spec.uStart * n) % n;
      const endIdx = Math.round(spec.uEnd * n) % n;
      const dir = vNorm({ x: spec.forwardDir[0], y: spec.forwardDir[1], z: spec.forwardDir[2] }, { x: 1, y: 0, z: 0 });
      if ((i + 1) % n === startIdx) {
        const span = Math.max(8, vLen(vSub(k2, k1)));
        k3 = vAdd(k2, vScale(dir, span));
      }
      if (i === endIdx) {
        const span = Math.max(8, vLen(vSub(k2, k1)));
        k0 = vSub(k1, vScale(dir, span));
      }
    }
    return {
      x: catmull(k0.x, k1.x, k2.x, k3.x, t),
      y: catmull(k0.y, k1.y, k2.y, k3.y, t),
      z: catmull(k0.z, k1.z, k2.z, k3.z, t),
    };
  };
  const baseBank = (u: number): number => {
    const scaled = modulo(u, 1) * n;
    const i = Math.floor(scaled) % n;
    const t = scaled - Math.floor(scaled);
    const k0 = knots[(i - 1 + n) % n]!;
    const k1 = knots[i]!;
    const k2 = knots[(i + 1) % n]!;
    const k3 = knots[(i + 2) % n]!;
    return catmull(k0.bank, k1.bank, k2.bank, k3.bank, t);
  };

  const anchors = stuntSpecs.map((spec) => {
    const pStart = basePos(spec.uStart);
    const pEnd = basePos(spec.uEnd);
    const chord = vSub(pEnd, pStart);
    const dir = vNorm({ x: spec.forwardDir[0], y: spec.forwardDir[1], z: spec.forwardDir[2] }, { x: 1, y: 0, z: 0 });
    const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
    const left = vNorm(vCross(worldUp, dir), { x: 0, y: 0, z: 1 });
    const chordAlong = vDot(chord, dir);
    const chordSide = vDot(chord, left);
    const chordUp = vDot(chord, worldUp);
    return { spec, pStart, pEnd, dir, left, worldUp, chordAlong, chordSide, chordUp };
  });

  const denseCount = 2880;
  const rawPos: Vec3[] = new Array(denseCount);
  const rawHintUp: Vec3[] = new Array(denseCount);
  const rawBank: number[] = new Array(denseCount);
  const rawKind: ("loop" | "corkscrew" | "normal")[] = new Array(denseCount);

  for (let i = 0; i < denseCount; i++) {
    const u = i / denseCount;
    const active = anchors.find((a) => u >= a.spec.uStart && u <= a.spec.uEnd);
    if (active !== undefined) {
      const { spec, pStart, dir, left, worldUp, chordAlong, chordSide, chordUp } = active;
      const t = (u - spec.uStart) / (spec.uEnd - spec.uStart);
      if (spec.kind === "loop") {
        // Monotonic C2 lateral separation (`smootherstep(t) * chordSide`, |chordSide| >= 7.5u):
        // Entry & exit legs pass cleanly side-by-side with >= 7.0u separation (zero X-clip!) and 0° join slope!
        const theta = t * Math.PI * 2;
        const along = chordAlong * t + spec.radius * Math.sin(theta);
        const lift = chordUp * t + spec.radius * (1 - Math.cos(theta));
        const side = smootherstep(t) * chordSide;
        rawPos[i] = vAdd(
          vAdd(pStart, vScale(dir, along)),
          vAdd(vScale(worldUp, lift), vScale(left, side)),
        );
        rawHintUp[i] = vNorm(vAdd(vScale(dir, -Math.sin(theta)), vScale(worldUp, Math.cos(theta))), worldUp);
        rawBank[i] = 0;
        rawKind[i] = "loop";
      } else {
        // Wide, un-pinched 360° Helical Barrel-Roll Corkscrew (54u span, radius > track half-width!):
        // Blended linear + C2 roll keeps twist rate graceful with zero center pinch so lanes 0..3 stay smooth!
        const phi = (0.65 * t + 0.35 * smootherstep(t)) * Math.PI * 2;
        const sinPi = Math.sin(t * Math.PI);
        const env = sinPi * sinPi;
        const along = chordAlong * t;
        const lift = chordUp * t + spec.radius * 0.95 * env + spec.radius * 0.42 * (1 - Math.cos(phi)) * env;
        const side = smootherstep(t) * chordSide + spec.radius * 0.72 * Math.sin(phi) * env;
        rawPos[i] = vAdd(
          vAdd(pStart, vScale(dir, along)),
          vAdd(vScale(worldUp, lift), vScale(left, side)),
        );
        rawHintUp[i] = vNorm(
          vAdd(vScale(worldUp, Math.cos(phi)), vScale(left, Math.sin(phi))),
          worldUp,
        );
        rawBank[i] = 0;
        rawKind[i] = "corkscrew";
      }
      continue;
    }

    rawPos[i] = basePos(u);
    rawBank[i] = baseBank(u);
    rawHintUp[i] = { x: 0, y: 1, z: 0 };
    rawKind[i] = "normal";
  }

  // Exact cumulative 3D arc-length resampling
  const cumLen = new Float64Array(denseCount + 1);
  cumLen[0] = 0;
  for (let i = 0; i < denseCount; i++) {
    cumLen[i + 1] = cumLen[i]! + vLen(vSub(rawPos[(i + 1) % denseCount]!, rawPos[i]!));
  }
  const totalLen = cumLen[denseCount]!;

  const uniformPos: Vec3[] = new Array(sampleCount);
  const uniformHintUp: Vec3[] = new Array(sampleCount);
  const uniformBank: number[] = new Array(sampleCount);
  const uniformKind: ("loop" | "corkscrew" | "normal")[] = new Array(sampleCount);

  let cursor = 0;
  for (let k = 0; k < sampleCount; k++) {
    const targetS = (k / sampleCount) * totalLen;
    while (cursor < denseCount - 1 && cumLen[cursor + 1]! < targetS) cursor++;
    const s0 = cumLen[cursor]!;
    const s1 = cumLen[cursor + 1]!;
    const frac = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
    const i0 = cursor;
    const i1 = (cursor + 1) % denseCount;
    const p0 = rawPos[i0]!;
    const p1 = rawPos[i1]!;
    uniformPos[k] = {
      x: p0.x + (p1.x - p0.x) * frac,
      y: p0.y + (p1.y - p0.y) * frac,
      z: p0.z + (p1.z - p0.z) * frac,
    };
    const u0 = rawHintUp[i0]!;
    const u1 = rawHintUp[i1]!;
    uniformHintUp[k] = vNorm({
      x: u0.x + (u1.x - u0.x) * frac,
      y: u0.y + (u1.y - u0.y) * frac,
      z: u0.z + (u1.z - u0.z) * frac,
    });
    uniformBank[k] = rawBank[i0]! + (rawBank[i1]! - rawBank[i0]!) * frac;
    uniformKind[k] = rawKind[i0]!;
  }

  const gaps = stuntsForTrack(track).filter((s) => s.kind === "gap");
  const samples: SampledFrame[] = [];
  let prevLeft: Vec3 = { x: 0, y: 0, z: -1 };

  for (let k = 0; k < sampleCount; k++) {
    const progress = (k / sampleCount) * track.length;
    const prevP = uniformPos[(k - 1 + sampleCount) % sampleCount]!;
    const nextP = uniformPos[(k + 1) % sampleCount]!;
    const forward = vNorm(vSub(nextP, prevP), { x: 1, y: 0, z: 0 });
    const kind = uniformKind[k]!;
    const bank = uniformBank[k]!;

    let left: Vec3;
    let up: Vec3;
    if (kind === "loop" || kind === "corkscrew") {
      const hint = uniformHintUp[k]!;
      const proj = vSub(hint, vScale(forward, vDot(hint, forward)));
      up = vNorm(proj, { x: 0, y: 1, z: 0 });
      left = vNorm(vCross(up, forward), prevLeft);
      up = vNorm(vCross(forward, left), up);
    } else {
      const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
      const flatLeft = vNorm(vCross(worldUp, forward), prevLeft);
      const flatUp = vNorm(vCross(forward, flatLeft), worldUp);
      const cosB = Math.cos(bank);
      const sinB = Math.sin(bank);
      up = vNorm(vAdd(vScale(flatUp, cosB), vScale(flatLeft, sinB)), flatUp);
      left = vNorm(vCross(up, forward), flatLeft);
    }
    prevLeft = left;

    const inGap = gaps.some((g) => progress >= g.fromProgress && progress <= g.toProgress);
    const stuntKind = kind === "loop"
      ? "loop"
      : kind === "corkscrew"
        ? "corkscrew"
        : inGap
          ? "gap"
          : Math.abs(bank) >= 0.42
            ? "bank"
            : "normal";

    samples.push({
      progress,
      pos: uniformPos[k]!,
      forward,
      left,
      up,
      bank,
      stuntKind,
    });
  }

  return samples;
}

/**
 * 01 DINING LOOP GP — Non-intersecting 360° Chandelier Loop + Open-Abyss Table-to-Serving-Cart Jump:
 * South floor straight (z=-28) -> 360° Loop shifting monotonically to z=-20.5 (+7.5u separation!) ->
 * Sweeping east climb outside dining table -> Walnut Tabletop (x: 34 -> 4) ->
 * OPEN ABYSS Chasm Jump (x: 4 -> -12) -> Serving Cart landing (x: -12 -> -34) -> Wide banked drop -> Finish!
 */
export const DINING_LOOP_TRACK: VersionedTrack = Object.freeze({
  id: "dining-loop-gp",
  version: "2.0.0",
  length: 360,
  lanes: Object.freeze([
    Object.freeze({ index: 0 as const }),
    Object.freeze({ index: 1 as const }),
    Object.freeze({ index: 2 as const }),
    Object.freeze({ index: 3 as const }),
  ] as const),
  startFinish: 0,
  checkpoints: Object.freeze([
    Object.freeze({ id: "cp-loop-exit", progress: 120 }),
    Object.freeze({ id: "cp-table-jump", progress: 222 }),
    Object.freeze({ id: "cp-sideboard-bowl", progress: 306 }),
  ]),
  fixedObstacles: Object.freeze([
    Object.freeze({ id: "dining-shaker", progress: 180, lane: 2 as const }),
    Object.freeze({ id: "dining-napkin-ring", progress: 274, lane: 1 as const }),
  ]),
  powerUpOpportunities: Object.freeze([
    Object.freeze({ id: "dl-pickup-start", progress: 22, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 8 }),
    Object.freeze({ id: "dl-pickup-table", progress: 164, allowedEffects: Object.freeze(["boost", "shield", "hazard"] as const), spawnRadius: 8 }),
    Object.freeze({ id: "dl-pickup-drop", progress: 266, allowedEffects: Object.freeze(["boost", "hazard", "shield"] as const), spawnRadius: 8 }),
    Object.freeze({ id: "dl-pickup-final", progress: 332, allowedEffects: Object.freeze(["boost", "shield", "hazard"] as const), spawnRadius: 8 }),
  ]),
  hazardPlacementLocations: Object.freeze([
    Object.freeze({ id: "dl-haz-a", progress: 18, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "dl-haz-b", progress: 156, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "dl-haz-c", progress: 268, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "dl-haz-d", progress: 328, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
  ]),
  corners: Object.freeze([
    Object.freeze({ id: "dl-corner-preloop", fromProgress: 22, toProgress: 39, laneSpeedLimits: Object.freeze([15.2, 14.0, 12.8, 11.4] as const) }),
    Object.freeze({ id: "dl-corner-climb", fromProgress: 122, toProgress: 158, laneSpeedLimits: Object.freeze([14.8, 13.8, 12.6, 11.4] as const) }),
    Object.freeze({ id: "dl-corner-drop", fromProgress: 266, toProgress: 288, laneSpeedLimits: Object.freeze([15.0, 13.8, 12.6, 11.4] as const) }),
    Object.freeze({ id: "dl-corner-bowl", fromProgress: 292, toProgress: 326, laneSpeedLimits: Object.freeze([14.8, 13.6, 12.4, 11.0] as const) }),
  ]),
});

const DINING_LOOP_KNOTS: readonly ControlKnot[] = [
  { x: -34, y: 0.4, z: -28, bank: 0 },      // 0: Start straight on floor
  { x: -16, y: 0.4, z: -28, bank: 0 },      // 1: Collinear approach straight
  { x: -2, y: 0.4, z: -28, bank: 0 },       // 2: 360° Chandelier Loop entry (z = -28)
  { x: 14, y: 0.4, z: -20.4, bank: 0 },     // 3: 360° Chandelier Loop exit (z = -20.4 -> +7.6u lateral separation!)
  { x: 32, y: 0.4, z: -20.4, bank: 0 },     // 4: Collinear exit straight
  { x: 48, y: 2.8, z: -8, bank: 0.36 },     // 5: Wide sweeping east climb (R > 14u!)
  { x: 46, y: 8.6, z: 14, bank: 0.2 },      // 6: Crest outside dining table edge (x > 34!)
  { x: 30, y: 8.85, z: 20, bank: 0 },       // 7: On walnut dining table (y > 8.3!)
  { x: 6, y: 8.85, z: 20, bank: 0 },        // 8: Dining table west launch lip -> OPEN ABYSS!
  { x: -14, y: 8.65, z: 20, bank: 0 },      // 9: Landing on separate walnut serving cart (y > 8.1!)
  { x: -34, y: 8.65, z: 20, bank: 0 },      // 10: Stay elevated until completely clear of serving cart (x = -34!)
  { x: -48, y: 5.2, z: 10, bank: -0.52 },   // 11: Wide banked dive outside cart
  { x: -52, y: 1.4, z: -10, bank: -0.68 },  // 12: Smooth sideboard sweep (R > 14u!)
  { x: -46, y: 0.4, z: -24, bank: -0.18 },  // 13: Gentle merge onto z = -28 home straight
];

/**
 * 02 BEDROOM STUNT RUN — Wide Sweeping 360° Helical Barrel-Roll Corkscrew + Giant Sneaker Chasm:
 */
export const BEDROOM_STUNT_TRACK: VersionedTrack = Object.freeze({
  id: "bedroom-stunt-run",
  version: "2.0.0",
  length: 340,
  lanes: Object.freeze([
    Object.freeze({ index: 0 as const }),
    Object.freeze({ index: 1 as const }),
    Object.freeze({ index: 2 as const }),
    Object.freeze({ index: 3 as const }),
  ] as const),
  startFinish: 0,
  checkpoints: Object.freeze([
    Object.freeze({ id: "br-cp-bed", progress: 100 }),
    Object.freeze({ id: "br-cp-lamp", progress: 196 }),
    Object.freeze({ id: "br-cp-corkscrew", progress: 294 }),
  ]),
  fixedObstacles: Object.freeze([
    Object.freeze({ id: "bedroom-block-a", progress: 38, lane: 1 as const }),
    Object.freeze({ id: "bedroom-dice", progress: 184, lane: 3 as const }),
  ]),
  powerUpOpportunities: Object.freeze([
    Object.freeze({ id: "br-pickup-start", progress: 20, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "br-pickup-bed", progress: 106, allowedEffects: Object.freeze(["boost", "shield", "hazard"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "br-pickup-lamp", progress: 202, allowedEffects: Object.freeze(["boost", "hazard", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "br-pickup-finish", progress: 332, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 7 }),
  ]),
  hazardPlacementLocations: Object.freeze([
    Object.freeze({ id: "br-haz-a", progress: 16, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "br-haz-b", progress: 96, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "br-haz-c", progress: 204, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "br-haz-d", progress: 330, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
  ]),
  corners: Object.freeze([
    Object.freeze({ id: "br-corner-chicane", fromProgress: 42, toProgress: 80, laneSpeedLimits: Object.freeze([14.6, 13.4, 12.2, 11.0] as const) }),
    Object.freeze({ id: "br-corner-desk-bowl", fromProgress: 178, toProgress: 218, laneSpeedLimits: Object.freeze([14.8, 13.6, 12.2, 10.8] as const) }),
    Object.freeze({ id: "br-corner-precork", fromProgress: 226, toProgress: 250, laneSpeedLimits: Object.freeze([15.0, 13.8, 12.4, 10.8] as const) }),
  ]),
});

const BEDROOM_KNOTS: readonly ControlKnot[] = [
  { x: 24, y: 0.4, z: -24, bank: 0 },       // 0: Start past the wide 54u helical corkscrew exit!
  { x: 40, y: 1.0, z: -20, bank: 0.24 },    // 1: Wide east sweep
  { x: 48, y: 3.6, z: -4, bank: 0.44 },     // 2: Sweeping climb outside quilted bed (x > 32!)
  { x: 44, y: 6.0, z: 14, bank: 0.2 },      // 3: Crest at mattress height outside bed
  { x: 28, y: 6.1, z: 20, bank: 0 },        // 4: Across quilted bed (y > 5.5!)
  { x: 6, y: 6.1, z: 20, bank: 0 },         // 5: Bed edge -> OPEN ABYSS over giant sneakers!
  { x: -14, y: 6.0, z: 20, bank: 0 },       // 6: Landing onto wooden dresser (y > 5.4!)
  { x: -32, y: 6.0, z: 20, bank: 0 },       // 7: Stay elevated cleanly past dresser edge (x = -32!)
  { x: -50, y: 4.2, z: 12, bank: -0.46 },   // 8: Wide desk-lamp high bowl (R > 14u!)
  { x: -54, y: 1.2, z: -8, bank: -0.52 },   // 9: Wide south-west banked turn
  { x: -46, y: 0.4, z: -22, bank: -0.14 },  // 10: Gentle wide arc into corkscrew straight
  { x: -30, y: 0.4, z: -24, bank: 0 },      // 11: Wide 54u 360° Helical Barrel-Roll Corkscrew start! (to Knot 0 at x=24!)
];

/**
 * 03 KITCHEN COUNTER BLITZ — Non-intersecting 360° Toaster Loop + Flush Counter-to-Island Open Abyss:
 */
export const KITCHEN_BLITZ_TRACK: VersionedTrack = Object.freeze({
  id: "kitchen-counter-blitz",
  version: "2.0.0",
  length: 350,
  lanes: Object.freeze([
    Object.freeze({ index: 0 as const }),
    Object.freeze({ index: 1 as const }),
    Object.freeze({ index: 2 as const }),
    Object.freeze({ index: 3 as const }),
  ] as const),
  startFinish: 0,
  checkpoints: Object.freeze([
    Object.freeze({ id: "kt-cp-loop", progress: 112 }),
    Object.freeze({ id: "kt-cp-jump", progress: 224 }),
    Object.freeze({ id: "kt-cp-drop", progress: 306 }),
  ]),
  fixedObstacles: Object.freeze([
    Object.freeze({ id: "kitchen-spice-jar", progress: 174, lane: 1 as const }),
    Object.freeze({ id: "kitchen-butter", progress: 274, lane: 2 as const }),
  ]),
  powerUpOpportunities: Object.freeze([
    Object.freeze({ id: "kt-pickup-start", progress: 20, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "kt-pickup-counter", progress: 158, allowedEffects: Object.freeze(["boost", "shield", "hazard"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "kt-pickup-island", progress: 256, allowedEffects: Object.freeze(["boost", "hazard", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "kt-pickup-finish", progress: 326, allowedEffects: Object.freeze(["boost", "shield", "hazard"] as const), spawnRadius: 7 }),
  ]),
  hazardPlacementLocations: Object.freeze([
    Object.freeze({ id: "kt-haz-a", progress: 14, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "kt-haz-b", progress: 152, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "kt-haz-c", progress: 260, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "kt-haz-d", progress: 322, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
  ]),
  corners: Object.freeze([
    Object.freeze({ id: "kt-corner-preloop", fromProgress: 16, toProgress: 33, laneSpeedLimits: Object.freeze([15.0, 13.8, 12.6, 11.2] as const) }),
    Object.freeze({ id: "kt-corner-climb", fromProgress: 114, toProgress: 150, laneSpeedLimits: Object.freeze([14.4, 13.4, 12.2, 11.0] as const) }),
    Object.freeze({ id: "kt-corner-mug", fromProgress: 166, toProgress: 192, laneSpeedLimits: Object.freeze([11.0, 12.2, 13.4, 14.6] as const) }),
    Object.freeze({ id: "kt-corner-drop", fromProgress: 266, toProgress: 308, laneSpeedLimits: Object.freeze([14.8, 13.6, 12.2, 10.8] as const) }),
  ]),
});

const KITCHEN_KNOTS: readonly ControlKnot[] = [
  { x: -34, y: 0.4, z: -28, bank: 0 },      // 0: Checkerboard start straight
  { x: -6, y: 0.4, z: -28, bank: 0 },       // 1: 360° Toaster Loop entry (z = -28)
  { x: 10, y: 0.4, z: -20.4, bank: 0 },     // 2: 360° Toaster Loop exit (z = -20.4 -> +7.6u separation!)
  { x: 32, y: 0.4, z: -20.4, bank: 0 },     // 3: Collinear exit straight
  { x: 50, y: 3.6, z: -6, bank: 0.44 },     // 4: Wide east climb outside counter (x > 36!)
  { x: 48, y: 8.65, z: 16, bank: 0.2 },     // 5: Crest outside east granite counter
  { x: 32, y: 8.75, z: 22, bank: 0 },       // 6: East granite counter straight (y > 8.15!)
  { x: 6, y: 8.75, z: 22, bank: 0 },        // 7: Counter lip flush with granite edge (x=4) -> OPEN ABYSS!
  { x: -14, y: 8.7, z: 22, bank: 0 },       // 8: Granite kitchen island landing (x=-12..-34, y > 8.15!)
  { x: -34, y: 8.7, z: 22, bank: 0 },       // 9: Stay elevated cleanly until clearing island edge!
  { x: -50, y: 5.2, z: 10, bank: -0.58 },   // 10: Wide banked turn past stainless fridge
  { x: -52, y: 1.6, z: -10, bank: -0.52 },  // 11: Wide kitchen floor sweep (R > 14u — zero tight pinch!)
  { x: -46, y: 0.4, z: -24, bank: -0.18 },  // 12: Smooth merge onto home straight
];

/**
 * 04 LIVING ROOM GRAND PRIX — Sofa Wall-Bank + Coffee Table Abyss + Non-Intersecting Fireplace Hearth Loop:
 */
export const LIVING_ROOM_TRACK: VersionedTrack = Object.freeze({
  id: "living-room-gp",
  version: "1.0.0",
  length: 350,
  lanes: Object.freeze([
    Object.freeze({ index: 0 as const }),
    Object.freeze({ index: 1 as const }),
    Object.freeze({ index: 2 as const }),
    Object.freeze({ index: 3 as const }),
  ] as const),
  startFinish: 0,
  checkpoints: Object.freeze([
    Object.freeze({ id: "lr-cp-sofa", progress: 104 }),
    Object.freeze({ id: "lr-cp-coffee", progress: 196 }),
    Object.freeze({ id: "lr-cp-hearth", progress: 298 }),
  ]),
  fixedObstacles: Object.freeze([
    Object.freeze({ id: "living-remote", progress: 64, lane: 2 as const }),
    Object.freeze({ id: "living-coaster", progress: 162, lane: 1 as const }),
  ]),
  powerUpOpportunities: Object.freeze([
    Object.freeze({ id: "lr-pickup-a", progress: 26, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "lr-pickup-b", progress: 108, allowedEffects: Object.freeze(["boost", "shield", "hazard"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "lr-pickup-c", progress: 204, allowedEffects: Object.freeze(["boost", "hazard", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "lr-pickup-d", progress: 320, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 7 }),
  ]),
  hazardPlacementLocations: Object.freeze([
    Object.freeze({ id: "lr-haz-a", progress: 18, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "lr-haz-b", progress: 98, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "lr-haz-c", progress: 208, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "lr-haz-d", progress: 324, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
  ]),
  corners: Object.freeze([
    Object.freeze({ id: "lr-corner-sofa", fromProgress: 56, toProgress: 104, laneSpeedLimits: Object.freeze([14.8, 13.6, 12.4, 11.2] as const) }),
    Object.freeze({ id: "lr-corner-lamp", fromProgress: 146, toProgress: 168, laneSpeedLimits: Object.freeze([11.2, 12.4, 13.6, 14.8] as const) }),
    Object.freeze({ id: "lr-corner-exit", fromProgress: 318, toProgress: 342, laneSpeedLimits: Object.freeze([14.6, 13.4, 12.2, 11.0] as const) }),
  ]),
});

const LIVING_ROOM_KNOTS: readonly ControlKnot[] = [
  { x: -24, y: 0.4, z: -28, bank: 0 },      // 0: Start on Persian rug
  { x: 6, y: 0.4, z: -28, bank: 0 },        // 1: Rug sprint
  { x: 38, y: 2.6, z: -18, bank: 0.5 },     // 2: Wide climb toward velvet sofa (R > 14u!)
  { x: 48, y: 6.8, z: 6, bank: 0.72 },      // 3: 42° Velvet Sofa Cushion Wall-Bank outside sofa (x > 34!)
  { x: 32, y: 7.45, z: 24, bank: 0 },       // 4: Across velvet sofa terrace (y > 6.9!)
  { x: 8, y: 7.45, z: 24, bank: 0 },        // 5: Launch lip -> OPEN-ABYSS Coffee Table Chasm!
  { x: -12, y: 7.15, z: 24, bank: 0 },      // 6: Glass Coffee-Table landing deck (y > 6.6!)
  { x: -28, y: 7.15, z: 24, bank: 0 },      // 7: Stay elevated cleanly past coffee table edge (x = -28!)
  { x: -46, y: 3.4, z: 20, bank: -0.28 },   // 8: Wide sweeping turn onto West Hearth straight (R > 12u — zero 92° fold!)
  { x: -46, y: 0.4, z: 8, bank: 0 },        // 9: 360° Fireplace Hearth Loop entry (x = -46)
  { x: -38.4, y: 0.4, z: -8, bank: 0 },     // 10: 360° Fireplace Loop exit (x = -38.4 -> +7.6u lateral separation!)
  { x: -38.4, y: 0.4, z: -22, bank: 0 },    // 11: Collinear hearth exit merging smoothly into Knot 0!
];

/**
 * 05 ROOF GARDEN DUSK — Counter-Clockwise Non-Intersecting Pergola Loop + Elevated Terraces + Koi Pond Abyss:
 */
export const ROOF_GARDEN_TRACK: VersionedTrack = Object.freeze({
  id: "roof-garden-dusk",
  version: "1.0.0",
  length: 340,
  lanes: Object.freeze([
    Object.freeze({ index: 0 as const }),
    Object.freeze({ index: 1 as const }),
    Object.freeze({ index: 2 as const }),
    Object.freeze({ index: 3 as const }),
  ] as const),
  startFinish: 0,
  checkpoints: Object.freeze([
    Object.freeze({ id: "rg-cp-pots", progress: 96 }),
    Object.freeze({ id: "rg-cp-pond", progress: 186 }),
    Object.freeze({ id: "rg-cp-pergola", progress: 288 }),
  ]),
  fixedObstacles: Object.freeze([
    Object.freeze({ id: "garden-trowel", progress: 86, lane: 1 as const }),
    Object.freeze({ id: "garden-pot", progress: 184, lane: 2 as const }),
  ]),
  powerUpOpportunities: Object.freeze([
    Object.freeze({ id: "rg-pickup-a", progress: 76, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "rg-pickup-b", progress: 108, allowedEffects: Object.freeze(["boost", "shield", "hazard"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "rg-pickup-c", progress: 196, allowedEffects: Object.freeze(["boost", "hazard", "shield"] as const), spawnRadius: 7 }),
    Object.freeze({ id: "rg-pickup-d", progress: 306, allowedEffects: Object.freeze(["boost", "shield"] as const), spawnRadius: 7 }),
  ]),
  hazardPlacementLocations: Object.freeze([
    Object.freeze({ id: "rg-haz-a", progress: 80, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "rg-haz-b", progress: 112, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "rg-haz-c", progress: 192, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
    Object.freeze({ id: "rg-haz-d", progress: 300, allowedLanes: Object.freeze([0, 1, 2, 3] as const) }),
  ]),
  corners: Object.freeze([
    Object.freeze({ id: "rg-corner-planters", fromProgress: 74, toProgress: 112, laneSpeedLimits: Object.freeze([14.4, 13.2, 12.0, 10.8] as const) }),
    Object.freeze({ id: "rg-corner-parapet", fromProgress: 174, toProgress: 214, laneSpeedLimits: Object.freeze([11.0, 12.2, 13.4, 14.6] as const) }),
    Object.freeze({ id: "rg-corner-finish", fromProgress: 288, toProgress: 322, laneSpeedLimits: Object.freeze([14.6, 13.4, 12.2, 11.0] as const) }),
  ]),
});

const ROOF_GARDEN_KNOTS: readonly ControlKnot[] = [
  { x: 44, y: 0.4, z: -26, bank: 0 },       // 0: East Cedar Deck start (COUNTER-CLOCKWISE!)
  { x: 44, y: 0.4, z: -12, bank: 0 },       // 1: 360° Pergola Loop entry (x = +44)
  { x: 36.4, y: 0.4, z: 4, bank: 0 },       // 2: 360° Pergola Loop exit (x = +36.4 -> +7.6u separation!)
  { x: 36.4, y: 3.4, z: 16, bank: 0.14 },   // 3: Collinear climb outside East brick terrace (x = 36.4 > 28!)
  { x: 33, y: 6.7, z: 26, bank: 0.16 },     // 4: Wide gentle crest outside East terrace (R > 12u — zero pinch!)
  { x: 22, y: 6.75, z: 26, bank: 0 },       // 5: Across East brick terrace (x: 28..8, y > 6.2 — ZERO brick clip!)
  { x: 10, y: 6.75, z: 26, bank: 0 },       // 6: Launch lip -> OPEN-ABYSS KOI POND CHASM!
  { x: -10, y: 6.75, z: 26, bank: 0 },      // 7: Landing on West brick terrace (x: -8..-28, y > 6.2!)
  { x: -28, y: 6.75, z: 26, bank: 0 },      // 8: Stay elevated cleanly until clearing West brick terrace!
  { x: -46, y: 4.4, z: 14, bank: -0.52 },   // 9: Wide brick parapet high bank outside terrace (x < -28!)
  { x: -46, y: 1.0, z: -10, bank: -0.44 },  // 10: Drop onto west cedar deck
  { x: -26, y: 0.4, z: -26, bank: -0.14 },  // 11: South terrace sweep
  { x: 16, y: 0.4, z: -30, bank: 0.14 },    // 12: Wide sweeping approach back onto East cedar deck
];

const STUNT_RUNTIMES = new Map<string, StuntTrackRuntime>([
  [
    DINING_LOOP_TRACK.id,
    {
      track: DINING_LOOP_TRACK,
      samples: buildStuntFrames(DINING_LOOP_TRACK, DINING_LOOP_KNOTS, [
        { kind: "loop", uStart: 2 / 14, uEnd: 3 / 14, forwardDir: [1, 0, 0], radius: 6.2 },
      ]),
    },
  ],
  [
    BEDROOM_STUNT_TRACK.id,
    {
      track: BEDROOM_STUNT_TRACK,
      samples: buildStuntFrames(BEDROOM_STUNT_TRACK, BEDROOM_KNOTS, [
        { kind: "corkscrew", uStart: 11 / 12, uEnd: 1.0, forwardDir: [1, 0, 0], radius: 5.4 },
      ]),
    },
  ],
  [
    KITCHEN_BLITZ_TRACK.id,
    {
      track: KITCHEN_BLITZ_TRACK,
      samples: buildStuntFrames(KITCHEN_BLITZ_TRACK, KITCHEN_KNOTS, [
        { kind: "loop", uStart: 1 / 13, uEnd: 2 / 13, forwardDir: [1, 0, 0], radius: 6.2 },
      ]),
    },
  ],
  [
    LIVING_ROOM_TRACK.id,
    {
      track: LIVING_ROOM_TRACK,
      samples: buildStuntFrames(LIVING_ROOM_TRACK, LIVING_ROOM_KNOTS, [
        { kind: "loop", uStart: 9 / 12, uEnd: 10 / 12, forwardDir: [0, 0, -1], radius: 6.0 },
      ]),
    },
  ],
  [
    ROOF_GARDEN_TRACK.id,
    {
      track: ROOF_GARDEN_TRACK,
      samples: buildStuntFrames(ROOF_GARDEN_TRACK, ROOF_GARDEN_KNOTS, [
        { kind: "loop", uStart: 1 / 13, uEnd: 2 / 13, forwardDir: [0, 0, 1], radius: 6.0 },
      ]),
    },
  ],
]);

export function isStuntTrackId(id: string): boolean {
  return STUNT_RUNTIMES.has(id);
}

function sampleCenterAndOffset(
  samples: readonly SampledFrame[],
  length: number,
  progress: number,
  lane: number,
): { pos: Vec3; forward: Vec3; left: Vec3; up: Vec3; bank: number; stuntKind: SampledFrame["stuntKind"] } {
  const count = samples.length;
  const normalized = modulo(progress, length);
  const f = (normalized / length) * count;
  const i0 = Math.floor(f) % count;
  const i1 = (i0 + 1) % count;
  const t = f - Math.floor(f);
  const a = samples[i0]!;
  const b = samples[i1]!;

  const cx = a.pos.x + (b.pos.x - a.pos.x) * t;
  const cy = a.pos.y + (b.pos.y - a.pos.y) * t;
  const cz = a.pos.z + (b.pos.z - a.pos.z) * t;
  const forward = vNorm({
    x: a.forward.x + (b.forward.x - a.forward.x) * t,
    y: a.forward.y + (b.forward.y - a.forward.y) * t,
    z: a.forward.z + (b.forward.z - a.forward.z) * t,
  }, a.forward);
  const rawUp = vNorm({
    x: a.up.x + (b.up.x - a.up.x) * t,
    y: a.up.y + (b.up.y - a.up.y) * t,
    z: a.up.z + (b.up.z - a.up.z) * t,
  }, a.up);
  const left = vNorm(vCross(rawUp, forward), a.left);
  const up = vNorm(vCross(forward, left), rawUp);
  const offset = (lane - 1.5) * STUNT_LANE_SPACING;
  return {
    pos: {
      x: cx - left.x * offset,
      y: cy - left.y * offset,
      z: cz - left.z * offset,
    },
    forward,
    left,
    up,
    bank: a.bank + (b.bank - a.bank) * t,
    stuntKind: a.stuntKind,
  };
}

/**
 * Samples an arc-length-parameterized, gimbal-lock-free 3D TrackPose on any stunt circuit.
 * Derives exact per-lane forward tangent directly from the driven lane curve so reported `forward`
 * agrees tightly with actual 3D lane travel across every curve, bank, loop, and corkscrew!
 */
export function sampleStuntTrackPose(
  trackId: string,
  length: number,
  progress: number,
  lane: number,
): TrackPose | undefined {
  const runtime = STUNT_RUNTIMES.get(trackId);
  if (runtime === undefined) return undefined;
  const samples = runtime.samples;
  const center = sampleCenterAndOffset(samples, length, progress, lane);

  // Derive exact driven-lane forward tangent via centered finite difference along the actual lane curve
  let forward = center.forward;
  let left = center.left;
  let up = center.up;
  if (Math.abs(lane - 1.5) > 0.01) {
    const eps = 0.08;
    const prev = sampleCenterAndOffset(samples, length, progress - eps, lane);
    const next = sampleCenterAndOffset(samples, length, progress + eps, lane);
    const laneFwd = vNorm(vSub(next.pos, prev.pos), center.forward);
    if (vDot(laneFwd, center.forward) > 0.25) {
      forward = laneFwd;
      const projUp = vSub(center.up, vScale(forward, vDot(center.up, forward)));
      up = vNorm(projUp, center.up);
      left = vNorm(vCross(up, forward), center.left);
      up = vNorm(vCross(forward, left), up);
    }
  }

  const horiz = Math.hypot(forward.x, forward.z) || 1e-4;
  return {
    x: center.pos.x,
    y: center.pos.y,
    z: center.pos.z,
    heading: Math.atan2(forward.x, forward.z),
    pitch: Math.atan2(forward.y, horiz),
    bank: center.bank,
    lanePosition: lane,
    frame: {
      forward: [forward.x, forward.y, forward.z],
      left: [left.x, left.y, left.z],
      up: [up.x, up.y, up.z],
    },
    stuntKind: center.stuntKind,
  };
}
