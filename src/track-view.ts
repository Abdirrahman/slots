import * as THREE from "three";

import { PROVISIONAL_PRESENTATION, sampleTrackPose, type TrackPose } from "./presentation";
import { TRACK_SURFACES } from "./stunt-tracks";
import type { HazardState, LaneIndex, Track } from "./race";
import { stuntsForTrack } from "./track-stunts";

/**
 * Builds the visible slot Track from the same authored samples the simulation poses use:
 * a moulded plastic road with Lane grooves and braids, kerbs, barriers where the Track
 * needs them, the support pylons that hold its raised sections over the bench, and the
 * start/finish gantry.
 */
export const TRACK_VIEW = Object.freeze({
  /** Samples around the loop. One section is about six samples wide. */
  segments: 520,
  /** Distance between the moulded section seams, in Track progress. */
  sectionProgress: 7,
  roadThickness: 0.34,
  kerbLane: 0.04,
  kerbWidth: 0.24,
  kerbHeight: 0.075,
  grooveWidth: 0.14,
  grooveDepth: 0.012,
  braidOffset: 0.15,
  braidWidth: 0.075,
  braidHeight: 0.009,
  barrierHeight: 0.62,
  barrierThickness: 0.1,
  barrierLane: 0.26,
  /** Barriers are authored where the Track is raised or turning hard enough to need them. */
  barrierRaisedHeight: 1.1,
  barrierBankThreshold: 0.1,
  pylonProgressSpacing: 9,
  pylonMinimumHeight: 0.75,
  pylonRadius: 0.34,
  startLineProgress: 1.7,
});

const COLORS = Object.freeze({
  groove: 0x0a0c0e,
  braid: 0xd49356,
  barrierPost: 0xdfe3e6,
  barrierRail: 0xe4442c,
  pylon: 0x8e959c,
  pylonFoot: 0x4a5057,
  gantry: 0x2b3138,
});

export interface TrackView {
  readonly group: THREE.Group;
  readonly startLights: readonly THREE.Mesh[];
}

interface Edge {
  readonly lane: number;
  readonly height: number;
}

/** Surface normal of the banked or inverted Track, used for every height offset above the road. */
function surfaceUp(pose: TrackPose): THREE.Vector3 {
  if (pose.frame !== undefined) {
    return new THREE.Vector3(pose.frame.up[0], pose.frame.up[1], pose.frame.up[2]);
  }
  return new THREE.Vector3(
    Math.sin(pose.bank) * Math.cos(pose.heading),
    Math.cos(pose.bank),
    -Math.sin(pose.bank) * Math.sin(pose.heading),
  );
}

export function surfacePoint(track: Track, progress: number, lane: number, height: number): THREE.Vector3 {
  return surfaceOffset(sampleTrackPose(track, progress, lane), height);
}

/** A point `height` above the banked Track surface at an already sampled pose. */
export function surfaceOffset(pose: TrackPose, height: number): THREE.Vector3 {
  return new THREE.Vector3(pose.x, pose.y, pose.z).addScaledVector(surfaceUp(pose), height);
}

const FRAME_BASIS = new THREE.Matrix4();
const FRAME_QUAT = new THREE.Quaternion();
const LOCAL_SPIN = new THREE.Quaternion();
const LOCAL_ROLL = new THREE.Quaternion();
const LOCAL_UP = new THREE.Vector3(0, 1, 0);
const LOCAL_FWD = new THREE.Vector3(0, 0, 1);

/**
 * Sits an object on the Track surface in the Track's own frame: uses the full 3D orthonormal
 * basis on stunt circuits (supporting 360° vertical loops with zero gimbal flip) and Euler YXZ
 * on legacy tracks.
 */
export function placeOnSurface(
  object: THREE.Object3D,
  pose: TrackPose,
  height: number,
  spin = 0,
  roll = 0,
): void {
  object.position.copy(surfaceOffset(pose, height));
  if (pose.frame !== undefined) {
    FRAME_BASIS.makeBasis(
      new THREE.Vector3(pose.frame.left[0], pose.frame.left[1], pose.frame.left[2]),
      new THREE.Vector3(pose.frame.up[0], pose.frame.up[1], pose.frame.up[2]),
      new THREE.Vector3(pose.frame.forward[0], pose.frame.forward[1], pose.frame.forward[2]),
    );
    FRAME_QUAT.setFromRotationMatrix(FRAME_BASIS);
    if (spin !== 0) {
      LOCAL_SPIN.setFromAxisAngle(LOCAL_UP, spin);
      FRAME_QUAT.multiply(LOCAL_SPIN);
    }
    if (roll !== 0) {
      LOCAL_ROLL.setFromAxisAngle(LOCAL_FWD, roll);
      FRAME_QUAT.multiply(LOCAL_ROLL);
    }
    object.quaternion.copy(FRAME_QUAT);
    return;
  }
  object.rotation.set(-pose.pitch, pose.heading + spin, -pose.bank + roll, "YXZ");
}

/** Keep the same short landing and launch lips on every face of the deck. */
function gapMask(track: Track): (midpoint: number) => boolean {
  const gaps = stuntsForTrack(track).filter((stunt) => stunt.kind === "gap");
  return (midpoint) => gaps.some((g) => midpoint > g.fromProgress + 0.8 && midpoint < g.toProgress - 0.8);
}

/** A solid side wall, barrier or underside between two edges. */
function ribbon(
  track: Track,
  left: Edge,
  right: Edge,
  options: { from?: number; to?: number } = {},
): THREE.BufferGeometry {
  const from = options.from ?? 0;
  const to = options.to ?? track.length;
  const steps = Math.max(2, Math.round((to - from) / track.length * TRACK_VIEW.segments));
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const insideGap = gapMask(track);

  // Duplicate the closing edge so the last section ends at U=1.
  for (let index = 0; index <= steps; index += 1) {
    const amount = index / steps;
    const progress = from + (to - from) * amount;
    const leftPoint = surfacePoint(track, progress, left.lane, left.height);
    const rightPoint = surfacePoint(track, progress, right.lane, right.height);
    positions.push(leftPoint.x, leftPoint.y, leftPoint.z, rightPoint.x, rightPoint.y, rightPoint.z);
    uvs.push(amount, 0, amount, 1);
    if (index === steps) break;
    const nextProgress = from + (to - from) * ((index + 1) / steps);
    if (insideGap((progress + nextProgress) * 0.5)) continue;
    const next = index + 1;
    indices.push(index * 2, index * 2 + 1, next * 2, index * 2 + 1, next * 2 + 1, next * 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  if (from === 0 && to === track.length) {
    const normals = geometry.getAttribute("normal");
    const first = new THREE.Vector3();
    const last = new THREE.Vector3();
    for (const edge of [0, 1]) {
      const end = steps * 2 + edge;
      first.fromBufferAttribute(normals, edge).add(last.fromBufferAttribute(normals, end)).normalize();
      normals.setXYZ(edge, first.x, first.y, first.z);
      normals.setXYZ(end, first.x, first.y, first.z);
    }
  }
  return geometry;
}

function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  { cast = false, receive = true }: { cast?: boolean; receive?: boolean } = {},
): THREE.Mesh {
  const created = new THREE.Mesh(geometry, material);
  created.castShadow = cast;
  created.receiveShadow = receive;
  return created;
}

/** Moulded plastic with a lighter seam where one Track section clips into the next. */
function roadTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#373e47";
  context.fillRect(0, 0, size, size);
  // A stable grain keeps the moulding identical across rooms and rematches.
  let seed = 12439;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  for (let index = 0; index < 14_000; index++) {
    context.fillStyle = index % 2 ? "rgba(170,184,197,0.13)" : "rgba(7,12,18,0.26)";
    context.fillRect(random() * size, random() * size, 1.2, 1.2);
  }
  // The bevel and narrow joint meet across the wrapped UV edge.
  context.fillStyle = "#1e2229";
  context.fillRect(0, 0, 2, size);
  context.fillStyle = "#535d68";
  context.fillRect(2, 0, 1, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Alternating kerb blocks, striped along the Track. */
function kerbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 8;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#f4f0df";
  context.fillRect(0, 0, 128, 8);
  context.fillStyle = "#e42a1a";
  context.fillRect(0, 0, 64, 8);
  for (const x of [0, 64]) {
    context.fillStyle = "rgba(30,12,8,0.45)";
    context.fillRect(x, 0, 2, 8);
    context.fillStyle = "rgba(255,255,255,0.3)";
    context.fillRect(x + 2, 0, 1, 8);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Yellow and black chevrons, painted on the Track ahead of a fixed obstacle. */
export function warningTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#f2c024";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#1a1a1c";
  context.lineWidth = 0;
  for (let index = -2; index < 4; index += 1) {
    context.beginPath();
    context.moveTo(index * 24, size);
    context.lineTo(index * 24 + 12, size);
    context.lineTo(index * 24 + 12 + size, 0);
    context.lineTo(index * 24 + size, 0);
    context.closePath();
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function checkeredTexture(): THREE.CanvasTexture {
  const size = 64;
  const checks = 4;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#f2f0ea";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#16181b";
  for (let row = 0; row < checks; row += 1) {
    for (let column = 0; column < checks; column += 1) {
      if ((row + column) % 2 === 0) {
        context.fillRect(column * size / checks, row * size / checks, size / checks, size / checks);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const OUTER_LANE = 3 + PROVISIONAL_PRESENTATION.roadEdgeLaneMargin;
const INNER_LANE = -PROVISIONAL_PRESENTATION.roadEdgeLaneMargin;

/**
 * Each row is a complete moulded cross section. Adjacent strips share their
 * boundary vertices, so twisting the road can never bury a braid under a
 * diagonal face. Group triangles by finish to keep a single draw per material.
 */
function buildRunningSurface(track: Track): THREE.Mesh {
  const road = roadTexture();
  const kerb = kerbTexture();
  const checks = checkeredTexture();
  // UVs advance once per lap. Whole repeat counts join cleanly across the line.
  road.repeat.x = Math.round(track.length / TRACK_VIEW.sectionProgress);
  kerb.repeat.x = Math.round(track.length / 3.4);
  checks.repeat.set(Math.round(track.length / (2 * TRACK_VIEW.startLineProgress)), 2);
  const materials = {
    road: new THREE.MeshStandardMaterial({ map: road, roughness: 0.62, metalness: 0.06, bumpMap: road, bumpScale: 0.012 }),
    kerb: new THREE.MeshStandardMaterial({ map: kerb, roughness: 0.48 }),
    groove: new THREE.MeshStandardMaterial({ color: COLORS.groove, roughness: 0.98 }),
    braid: new THREE.MeshStandardMaterial({ color: COLORS.braid, roughness: 0.33, metalness: 0.72 }),
    divider: new THREE.MeshStandardMaterial({ color: 0xc4cbd0, roughness: 0.6 }),
    checks: new THREE.MeshStandardMaterial({ map: checks, roughness: 0.6 }),
  };
  type Finish = keyof typeof materials;
  const columns: (Edge & { finish: Finish })[] = [];
  // Each entry specifies the finish of the band ending at that edge.
  function edge(lane: number, height = 0, finish: Finish = "road"): void {
    columns.push({ lane, height, finish });
  }

  const { kerbLane, kerbWidth, kerbHeight, braidOffset, braidWidth, braidHeight, grooveWidth, grooveDepth } = TRACK_VIEW;
  const spacing = PROVISIONAL_PRESENTATION.laneSpacing;
  const outer = (braidOffset + braidWidth / 2) / spacing;
  const inner = (braidOffset - braidWidth / 2) / spacing;
  const slot = grooveWidth / (2 * spacing);
  edge(INNER_LANE);
  edge(INNER_LANE + kerbLane, kerbHeight, "kerb");
  edge(INNER_LANE + kerbLane + kerbWidth, 0, "kerb");
  for (let lane = 0; lane < 4; lane++) {
    edge(lane - outer, braidHeight);
    edge(lane - inner, braidHeight, "braid");
    edge(lane - slot, -grooveDepth);
    edge(lane + slot, -grooveDepth, "groove");
    edge(lane + inner, braidHeight);
    edge(lane + outer, braidHeight, "braid");
    if (lane < 3) {
      edge(lane + 0.485);
      edge(lane + 0.515, 0, "divider");
    }
  }
  edge(OUTER_LANE - kerbLane - kerbWidth);
  edge(OUTER_LANE - kerbLane, kerbHeight, "kerb");
  edge(OUTER_LANE, 0, "kerb");

  const vertices: number[] = [];
  const uvs: number[] = [];
  const faces: Record<Finish, number[]> = { road: [], kerb: [], groove: [], braid: [], divider: [], checks: [] };
  const insideGap = gapMask(track);
  const step = track.length / TRACK_VIEW.segments;
  const width = columns.length;
  // Duplicate only the UV seam. The closing triangles must end at U=1,
  // never interpolate backwards through every kerb block down to U=0.
  for (let row = 0; row <= TRACK_VIEW.segments; row++) {
    const midpoint = (row - 0.5) * step;
    const gap = insideGap(midpoint);
    const toStart = Math.abs(midpoint - track.startFinish);
    const start = Math.min(toStart, track.length - toStart) < TRACK_VIEW.startLineProgress;
    for (const [col, { lane, height, finish }] of columns.entries()) {
      const point = surfacePoint(track, row === TRACK_VIEW.segments ? 0 : row * step, lane, height);
      vertices.push(point.x, point.y, point.z);
      uvs.push(row / TRACK_VIEW.segments, (lane - INNER_LANE) / (OUTER_LANE - INNER_LANE));
      if (row === 0 || col === 0 || gap) continue;
      const index = row * width + col;
      const triangles = faces[start && (finish === "road" || finish === "divider") ? "checks" : finish];
      triangles.push(index - width - 1, index - width, index - 1, index - width, index, index - 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const finishes = Object.keys(materials) as Finish[];
  geometry.setIndex(finishes.flatMap((name) => faces[name]));
  let offset = 0;
  for (const [index, name] of finishes.entries()) {
    geometry.addGroup(offset, faces[name].length, index);
    offset += faces[name].length;
  }
  geometry.computeVertexNormals();
  // The two UV endpoints represent one physical edge under the lights.
  const normals = geometry.getAttribute("normal");
  const first = new THREE.Vector3();
  const last = new THREE.Vector3();
  for (let col = 0; col < width; col++) {
    const end = TRACK_VIEW.segments * width + col;
    first.fromBufferAttribute(normals, col).add(last.fromBufferAttribute(normals, end)).normalize();
    normals.setXYZ(col, first.x, first.y, first.z);
    normals.setXYZ(end, first.x, first.y, first.z);
  }
  const surface = new THREE.Mesh(geometry, Object.values(materials));
  surface.castShadow = surface.receiveShadow = true;
  surface.name = "track-surface";
  return surface;
}

/** Recessed ribs on the reverse of each plastic track section. */
function undersideTexture(track: Track): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#475568";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "#25303f";
  ctx.fillRect(0, 0, 4, 256);
  for (let y = 8; y < 248; y += 60) {
    for (const x of [12, 134]) {
      ctx.fillStyle = "#728090";
      ctx.fillRect(x, y + 3, 110, 55);
      ctx.fillStyle = "#1c2533";
      ctx.fillRect(x, y, 110, 54);
      ctx.fillStyle = "#364254";
      ctx.fillRect(x + 4, y + 5, 104, 48);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.x = Math.round(track.length / TRACK_VIEW.sectionProgress);
  return texture;
}

export function buildTrackView(track: Track): TrackView {
  const group = new THREE.Group();
  group.name = "track";
  group.add(buildRunningSurface(track));
  const edge = new THREE.MeshStandardMaterial({ color: 0x546270, roughness: 0.56, metalness: 0.16, side: THREE.DoubleSide });
  const ribs = undersideTexture(track);
  const underside = new THREE.MeshStandardMaterial({
    map: ribs, bumpMap: ribs, bumpScale: 0.035, roughness: 0.64, metalness: 0.14, side: THREE.DoubleSide,
  });

  const bottom = -TRACK_VIEW.roadThickness;
  group.add(mesh(ribbon(track, { lane: INNER_LANE, height: 0 }, { lane: INNER_LANE, height: bottom }), edge, { cast: true }));
  group.add(mesh(ribbon(track, { lane: OUTER_LANE, height: bottom }, { lane: OUTER_LANE, height: 0 }), edge, { cast: true }));
  group.add(mesh(ribbon(track, { lane: OUTER_LANE, height: bottom }, { lane: INNER_LANE, height: bottom }), underside));

  addBarriers(group, track);
  addPylons(group, track);
  addStuntHardware(group, track);
  const startLights = addStartLine(group, track);

  return { group, startLights };
}

/** Sculpted GrooveRider open curved neon speed-arches, angled launch wedge ramps, and airborne chasm chevrons. */
function addStuntHardware(group: THREE.Group, track: Track): void {
  const stunts = stuntsForTrack(track);
  if (stunts.length === 0) return;

  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xbac6d4, roughness: 0.26, metalness: 0.86 });
  const loopGlowMat = new THREE.MeshStandardMaterial({
    color: 0x70f0ff,
    emissive: 0x38d8ff,
    emissiveIntensity: 1.7,
    roughness: 0.2,
  });
  const corkGlowMat = new THREE.MeshStandardMaterial({
    color: 0xff8ef4,
    emissive: 0xe648dc,
    emissiveIntensity: 1.7,
    roughness: 0.2,
  });
  const rampMat = new THREE.MeshStandardMaterial({
    map: warningTexture(),
    emissive: 0xff9a2e,
    emissiveIntensity: 0.32,
    roughness: 0.45,
  });
  const sideRailMat = new THREE.MeshStandardMaterial({ color: 0xd9442e, roughness: 0.48 });
  const landGlowMat = new THREE.MeshStandardMaterial({
    color: 0x45e8a2,
    emissive: 0x24d686,
    emissiveIntensity: 1.05,
    roughness: 0.3,
  });
  const arcGuideMat = new THREE.MeshBasicMaterial({
    color: 0xffd25a,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const trackSpan = (OUTER_LANE - INNER_LANE) * PROVISIONAL_PRESENTATION.laneSpacing;
  const archRadius = trackSpan * 0.64;

  for (const stunt of stunts) {
    if (stunt.kind === "corkscrew") {
      // Sleek upright magenta entry & exit portal arches on helical corkscrews (loops stay pure sculptural track!)
      const glowMat = corkGlowMat;
      for (const frac of [0.04, 0.96]) {
        const p = stunt.fromProgress + (stunt.toProgress - stunt.fromProgress) * frac;
        const pose = sampleTrackPose(track, p, 1.5);
        if (pose.frame !== undefined && pose.frame.up[1] < 0.35) continue;
        const gate = new THREE.Group();
        const neonRing = new THREE.Mesh(new THREE.TorusGeometry(archRadius, 0.085, 8, 28, Math.PI), glowMat);
        neonRing.position.y = 0.2;
        const chromeRing = new THREE.Mesh(new THREE.TorusGeometry(archRadius + 0.14, 0.06, 8, 28, Math.PI), chromeMat);
        chromeRing.position.y = 0.2;
        for (const sx of [-archRadius - 0.14, archRadius + 0.14]) {
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.36, 10), chromeMat);
          foot.position.set(sx, 0.18, 0);
          gate.add(foot);
        }
        gate.add(neonRing, chromeRing);
        placeOnSurface(gate, pose, 0);
        group.add(gate);
      }
    } else if (stunt.kind === "gap") {
      // Sleek compact beveled takeoff wedge flush BEFORE the drop-off lip (zero overhang hiding the abyss below!)
      // Rails widened (+0.72) so outer lanes 0 & 3 sit 100% inside the launch rails!
      const rampWidth = trackSpan + 0.72;
      const launchPose = sampleTrackPose(track, stunt.fromProgress, 1.5);
      const rampGroup = new THREE.Group();
      const wedge = new THREE.Mesh(new THREE.BoxGeometry(rampWidth, 0.16, 1.85), rampMat);
      wedge.rotation.x = -0.17; // Gentle ramp-up ending right at the table drop-off edge!
      wedge.position.set(0, 0.16, -0.82);
      wedge.castShadow = true;
      for (const sx of [-rampWidth * 0.5, rampWidth * 0.5]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 1.92), sideRailMat);
        rail.rotation.x = -0.17;
        rail.position.set(sx, 0.24, -0.82);
        rampGroup.add(rail);
      }
      rampGroup.add(wedge);
      placeOnSurface(rampGroup, launchPose, 0);
      group.add(rampGroup);

      // Sleek flush landing apron angled gently down into the landing deck
      const landPose = sampleTrackPose(track, stunt.toProgress - 0.1, 1.5);
      const landGroup = new THREE.Group();
      const landPad = new THREE.Mesh(new THREE.BoxGeometry(trackSpan * 0.96, 0.06, 2.0), landGlowMat);
      landPad.position.set(0, 0.03, 0.2);
      landGroup.add(landPad);
      placeOnSurface(landGroup, landPose, 0);
      group.add(landGroup);

      // Sleek corner marker beacons mounted directly on the takeoff & landing ramp edges (zero floating mid-air sticks!)
      for (const [edgePose, tint] of [[launchPose, 0xffc844], [landPose, 0x3ef5a8]] as const) {
        const postGroup = new THREE.Group();
        const beaconMat = new THREE.MeshStandardMaterial({
          color: tint,
          emissive: tint,
          emissiveIntensity: 1.4,
          roughness: 0.25,
        });
        for (const side of [-1, 1] as const) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.68, 8), sideRailMat);
          post.position.set(side * (rampWidth * 0.5 + 0.06), 0.34, 0);
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), beaconMat);
          cap.position.set(side * (rampWidth * 0.5 + 0.06), 0.74, 0);
          postGroup.add(post, cap);
        }
        placeOnSurface(postGroup, edgePose, 0);
        group.add(postGroup);
      }
    }
  }
}

/**
 * Barriers are placed where a Car most needs to read the Track edge: raised sections and the
 * outside of hard turns. Elsewhere the kerb alone keeps the road legible.
 */
function addBarriers(group: THREE.Group, track: Track): void {
  const post = new THREE.MeshStandardMaterial({ color: COLORS.barrierPost, roughness: 0.6, side: THREE.DoubleSide });
  const rail = new THREE.MeshStandardMaterial({ color: COLORS.barrierRail, roughness: 0.5, side: THREE.DoubleSide });

  for (const side of ["inner", "outer"] as const) {
    const lane = side === "inner" ? INNER_LANE - TRACK_VIEW.barrierLane : OUTER_LANE + TRACK_VIEW.barrierLane;
    for (const run of barrierRuns(track, side)) {
      const options = { from: run.from, to: run.to };
      group.add(mesh(ribbon(track, { lane, height: 0 }, { lane, height: TRACK_VIEW.barrierHeight }, options), rail, { cast: true }));
      group.add(mesh(
        ribbon(
          track,
          { lane: lane - TRACK_VIEW.barrierThickness, height: TRACK_VIEW.barrierHeight },
          { lane: lane + TRACK_VIEW.barrierThickness, height: TRACK_VIEW.barrierHeight },
          options,
        ),
        post,
        { cast: true },
      ));
    }
  }
}

interface Run { readonly from: number; readonly to: number }

function barrierRuns(track: Track, side: "inner" | "outer"): Run[] {
  const step = track.length / TRACK_VIEW.segments;
  const needed: boolean[] = [];
  for (let index = 0; index < TRACK_VIEW.segments; index += 1) {
    const pose = sampleTrackPose(track, index * step, 1.5);
    const inStunt = pose.stuntKind === "loop" || pose.stuntKind === "corkscrew" || pose.stuntKind === "gap";
    const raised = !inStunt && pose.y > TRACK_VIEW.barrierRaisedHeight;
    // Positive bank raises the Lane 3 edge, so it marks the outside of that turn.
    const outsideOfTurn = !inStunt && (side === "outer" ? pose.bank > TRACK_VIEW.barrierBankThreshold : pose.bank < -TRACK_VIEW.barrierBankThreshold);
    needed.push(raised || outsideOfTurn);
  }

  const runs: Run[] = [];
  let start: number | null = null;
  for (let index = 0; index <= TRACK_VIEW.segments; index += 1) {
    const active = needed[index % TRACK_VIEW.segments]! && index < TRACK_VIEW.segments;
    if (active && start === null) start = index;
    if (!active && start !== null) {
      if (index - start > 3) runs.push({ from: start * step, to: index * step });
      start = null;
    }
  }
  return runs;
}

export interface PylonPlacement {
  readonly x: number;
  readonly z: number;
  readonly baseY: number;
  readonly topY: number;
}

/** Computes furniture-aware pylon placements: never pierces tabletops, counters, sofas, beds, or brick terraces. */
export function computePylonPlacements(track: Track): PylonPlacement[] {
  const count = Math.round(track.length / TRACK_VIEW.pylonProgressSpacing);
  const surfaces = TRACK_SURFACES[track.id] ?? [];
  const placements: PylonPlacement[] = [];
  for (let index = 0; index < count; index += 1) {
    const progress = index / count * track.length;
    const center = sampleTrackPose(track, progress, 1.5);
    if (center.stuntKind === "loop" || center.stuntKind === "gap") continue;
    if (center.frame !== undefined && center.frame.up[1] < 0.55) continue;
    for (const lane of [INNER_LANE + 0.35, OUTER_LANE - 0.35]) {
      const top = surfacePoint(track, progress, lane, -TRACK_VIEW.roadThickness);
      if (top.y < TRACK_VIEW.pylonMinimumHeight) continue;
      let baseY = 0;
      let supportedByFurniture = false;
      for (const box of surfaces) {
        if (
          top.x >= box.minX - 0.35 && top.x <= box.maxX + 0.35
          && top.z >= box.minZ - 0.35 && top.z <= box.maxZ + 0.35
        ) {
          if (top.y <= box.topY + 1.25) {
            supportedByFurniture = true;
            break;
          }
          if (box.topY > baseY) baseY = box.topY;
        }
      }
      if (supportedByFurniture) continue;
      if (top.y - baseY >= TRACK_VIEW.pylonMinimumHeight) {
        placements.push({ x: top.x, z: top.z, baseY, topY: top.y });
      }
    }
  }
  return placements;
}

/** Pylons carry the raised Track cleanly down to the floor or furniture surface without ever piercing furniture. */
function addPylons(group: THREE.Group, track: Track): void {
  const placements = computePylonPlacements(track);
  if (placements.length === 0) return;

  const posts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(TRACK_VIEW.pylonRadius * 0.72, TRACK_VIEW.pylonRadius, 1, 8),
    new THREE.MeshStandardMaterial({ color: COLORS.pylon, roughness: 0.55, metalness: 0.15 }),
    placements.length,
  );
  const feet = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(TRACK_VIEW.pylonRadius * 1.7, TRACK_VIEW.pylonRadius * 1.9, 0.12, 8),
    new THREE.MeshStandardMaterial({ color: COLORS.pylonFoot, roughness: 0.75 }),
    placements.length,
  );
  const matrix = new THREE.Matrix4();
  for (const [index, p] of placements.entries()) {
    const height = Math.max(0.05, p.topY - p.baseY);
    matrix.makeScale(1, height, 1).setPosition(p.x, p.baseY + height / 2, p.z);
    posts.setMatrixAt(index, matrix);
    matrix.makeScale(1, 1, 1).setPosition(p.x, p.baseY + 0.06, p.z);
    feet.setMatrixAt(index, matrix);
  }
  for (const instanced of [posts, feet]) {
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    group.add(instanced);
  }
}

function gantryBadge(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#051642";
  ctx.fillRect(0, 0, 1024, 64);
  ctx.fillStyle = "#ffc817";
  ctx.fillRect(0, 4, 1024, 4);
  ctx.fillRect(0, 56, 1024, 4);
  ctx.transform(1, 0, -0.24, 1, 8, 0);
  ctx.fillRect(303, 0, 418, 64);
  for (const x of [239, 260, 281, 731, 752, 773]) ctx.fillRect(x, 0, 12, 64);
  ctx.fillStyle = "#fffdf1";
  for (const start of [20, 812]) {
    for (let y = 0; y < 3; y++) {
      for (let x = y % 2; x < 12; x += 2) ctx.fillRect(start + x * 16, 8 + y * 16, 16, 16);
    }
  }
  ctx.fillStyle = "#051642";
  ctx.font = "900 48px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("SLOTS RACING", 512, 49, 380);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function addStartLine(group: THREE.Group, track: Track): THREE.Mesh[] {
  const structure = new THREE.MeshStandardMaterial({ color: COLORS.gantry, roughness: 0.45, metalness: 0.4 });
  const gantry = new THREE.Group();
  gantry.name = "start-gantry";
  // The grid sits on the checkered line. Put the signal bridge in front of
  // the drivers so the entire bank of lights is visible before the start.
  const signals = track.startFinish + 6;
  const left = surfacePoint(track, signals, INNER_LANE - 0.5, 0);
  const right = surfacePoint(track, signals, OUTER_LANE + 0.5, 0);
  const span = left.distanceTo(right);
  const height = 3.8;

  const trim = new THREE.MeshStandardMaterial({ color: 0xffb710, roughness: 0.38 });
  const angle = -Math.atan2(right.z - left.z, right.x - left.x);
  for (const base of [left, right]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, height, 0.28), structure);
    post.position.set(base.x, base.y + height / 2, base.z);
    post.rotation.y = angle;
    post.castShadow = true;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.72, 0.58), trim);
    foot.position.y = 0.26 - height / 2;
    const inset = new THREE.Mesh(new THREE.BoxGeometry(0.07, height - 0.5, 0.29), trim);
    post.add(foot, inset);
    gantry.add(post);
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.42, 0.34), structure);
  beam.name = "signal-bridge";
  beam.position.copy(left.clone().add(right).multiplyScalar(0.5)).setY(left.y + height);
  beam.rotation.y = angle;
  const badge = new THREE.Mesh(new THREE.PlaneGeometry(span, 0.41),
    new THREE.MeshStandardMaterial({ map: gantryBadge(), roughness: 0.54 }));
  badge.position.z = 0.172;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.65, 0.31), structure);
  housing.position.y = -0.5;
  beam.add(badge, housing);
  beam.castShadow = true;
  gantry.add(beam);

  const bezel = new THREE.MeshStandardMaterial({ color: 0x97b1c6, metalness: 0.7, roughness: 0.32 });
  const lights: THREE.Mesh[] = [];
  for (let index = 0; index < 3; index += 1) {
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0x3a1512, emissive: 0xff2a15, emissiveIntensity: 0.15, roughness: 0.4 }),
    );
    bulb.name = `start-light-${index}`;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.222, 0.03, 6, 24), bezel);
    rim.position.set((index - 1) * 0.72, 0, 0.17);
    bulb.scale.z = 0.55;
    rim.add(bulb);
    housing.add(rim);
    lights.push(bulb);
  }

  group.add(gantry);
  return lights;
}

/** Workshop clutter left on the Track: the authored fixed obstacles. */
export function buildObstacle(id: string): THREE.Group {
  const obstacle = new THREE.Group();
  if (id.includes("paint-tin")) {
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.44, 0.78, 14),
      new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.42, metalness: 0.55 }),
    );
    body.position.y = 0.39;
    obstacle.add(body);
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.47, 0.47, 0.26, 14),
      new THREE.MeshStandardMaterial({ color: 0x2f7fd0, roughness: 0.5 }),
    );
    band.position.y = 0.34;
    obstacle.add(band);
    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.48, 0.07, 14),
      new THREE.MeshStandardMaterial({ color: 0xdfe3e7, roughness: 0.38, metalness: 0.6 }),
    );
    lid.position.y = 0.8;
    obstacle.add(lid);
  } else if (id.includes("toolbox")) {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.98, 0.62, 1.5),
      new THREE.MeshStandardMaterial({ color: 0xd4402c, roughness: 0.45, metalness: 0.25 }),
    );
    body.position.y = 0.31;
    obstacle.add(body);
    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.16, 1.36),
      new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.6 }),
    );
    tray.position.y = 0.7;
    obstacle.add(tray);
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.055, 6, 12, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.35, metalness: 0.7 }),
    );
    handle.position.y = 0.78;
    handle.rotation.y = Math.PI / 2;
    obstacle.add(handle);
  } else if (id.includes("shaker")) {
    // Fluted glass salt shaker with perforated chrome cap
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.42, 0.92, 10),
      new THREE.MeshPhysicalMaterial({ color: 0xeaf6ff, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.18, transparent: true, opacity: 0.85 }),
    );
    glass.position.y = 0.46;
    const salt = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.36, 0.56, 10), new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.9 }));
    salt.position.y = 0.3;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0xdbe3ec, roughness: 0.2, metalness: 0.92 }));
    cap.position.y = 0.92;
    obstacle.add(glass, salt, cap);
  } else if (id.includes("napkin")) {
    // Rolled cream linen napkin tucked inside a brushed brass ring
    const linen = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 1.25, 12), new THREE.MeshStandardMaterial({ color: 0xf4ecd8, roughness: 0.92 }));
    linen.rotation.z = Math.PI / 2;
    linen.position.y = 0.32;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.08, 8, 18), new THREE.MeshStandardMaterial({ color: 0xd6a444, roughness: 0.26, metalness: 0.88 }));
    ring.rotation.y = Math.PI / 2;
    ring.position.y = 0.32;
    obstacle.add(linen, ring);
  } else if (id.includes("block")) {
    // Painted wooden bedroom alphabet block
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.95), new THREE.MeshStandardMaterial({ color: 0xf2d9a8, roughness: 0.55 }));
    block.position.y = 0.48;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.18, 0.98), new THREE.MeshStandardMaterial({ color: 0xe64838, roughness: 0.5 }));
    trim.position.y = 0.88;
    const trim2 = trim.clone(); trim2.position.y = 0.08;
    obstacle.add(block, trim, trim2);
  } else if (id.includes("dice")) {
    // Glossy ivory casino die with black pips
    const die = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.88, 0.88), new THREE.MeshStandardMaterial({ color: 0xf7f2e6, roughness: 0.28 }));
    die.position.y = 0.44;
    const pipMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.4 });
    for (const [px, pz] of [[-0.22, -0.22], [0.22, 0.22], [0, 0], [-0.22, 0.22], [0.22, -0.22]] as const) {
      const pip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), pipMat);
      pip.position.set(px, 0.88, pz);
      obstacle.add(pip);
    }
    obstacle.add(die);
  } else if (id.includes("spice")) {
    // Amber glass kitchen spice jar with cork stopper
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.4, 0.92, 12), new THREE.MeshStandardMaterial({ color: 0xc86424, roughness: 0.24, metalness: 0.08 }));
    jar.position.y = 0.46;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.34, 12), new THREE.MeshStandardMaterial({ color: 0xf7eed8, roughness: 0.78 }));
    label.position.y = 0.44;
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.24, 10), new THREE.MeshStandardMaterial({ color: 0xb0824d, roughness: 0.92 }));
    cork.position.y = 1.0;
    obstacle.add(jar, label, cork);
  } else if (id.includes("butter")) {
    // Gold-foil butter stick on porcelain dish
    const dish = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 1.65), new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.22 }));
    dish.position.y = 0.06;
    const stick = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 1.38), new THREE.MeshStandardMaterial({ color: 0xf4c83e, roughness: 0.32, metalness: 0.45 }));
    stick.position.y = 0.38;
    obstacle.add(dish, stick);
  } else if (id.includes("remote")) {
    // Oversized living-room TV remote with glowing red power button
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.28, 1.75), new THREE.MeshStandardMaterial({ color: 0x222830, roughness: 0.42 }));
    body.position.y = 0.14;
    const pwr = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 10), new THREE.MeshStandardMaterial({ color: 0xf03828, emissive: 0xd02018, emissiveIntensity: 0.6 }));
    pwr.position.set(0.18, 0.3, 0.56);
    obstacle.add(body, pwr);
  } else if (id.includes("coaster")) {
    // Stacked cork & brass drink coasters
    const corkMat = new THREE.MeshStandardMaterial({ color: 0xb88652, roughness: 0.9 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd6a648, roughness: 0.3, metalness: 0.85 });
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.14, 16), i % 2 === 0 ? corkMat : brassMat);
      c.position.y = 0.08 + i * 0.15;
      obstacle.add(c);
    }
  } else if (id.includes("trowel") || id.includes("pot")) {
    // Miniature terracotta seedling pot with green leaves
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.34, 0.72, 14), new THREE.MeshStandardMaterial({ color: 0xc9623b, roughness: 0.82 }));
    pot.position.y = 0.36;
    const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4, 0), new THREE.MeshStandardMaterial({ color: 0x3fa358, roughness: 0.7 }));
    leaf.position.y = 0.88;
    obstacle.add(pot, leaf);
  } else {
    const grain = new THREE.MeshStandardMaterial({ color: 0xbb8f52, roughness: 0.88 });
    const block = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.66, 1.62), grain);
    block.position.y = 0.33;
    obstacle.add(block);
    const offcut = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 1.1), grain);
    offcut.position.set(0.1, 0.81, -0.1);
    offcut.rotation.y = 0.35;
    obstacle.add(offcut);
  }

  for (const child of obstacle.children) {
    child.castShadow = true;
    child.receiveShadow = true;
  }
  return obstacle;
}

export interface PickupView {
  readonly group: THREE.Group;
  readonly shapes: Readonly<Record<"boost" | "shield" | "hazard", THREE.Object3D>>;
}

/** GrooveRider-style glowing spinning icon pickup cubes: golden boost, cyan shield, crimson mine. */
export function buildPickup(id: string): PickupView {
  const group = new THREE.Group();
  group.name = `power-up:${id}`;

  const cubeGeo = new THREE.BoxGeometry(0.76, 0.76, 0.76);
  const makeShell = (hex: number) => new THREE.Mesh(
    cubeGeo,
    new THREE.MeshBasicMaterial({
      color: hex, transparent: true, opacity: 0.22,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  const makeWire = (hex: number) => new THREE.LineSegments(
    new THREE.EdgesGeometry(cubeGeo),
    new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: 0.92 }),
  );

  const boost = new THREE.Group();
  const boostMaterial = new THREE.MeshStandardMaterial({ color: 0xffc63b, emissive: 0xff8a14, emissiveIntensity: 1.3, roughness: 0.2, metalness: 0.45 });
  for (let index = 0; index < 2; index += 1) {
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.28, 4), boostMaterial);
    chevron.rotation.x = Math.PI / 2;
    chevron.rotation.z = Math.PI / 4;
    chevron.position.z = index * 0.24 - 0.12;
    boost.add(chevron);
  }
  boost.add(makeShell(0xffbe38), makeWire(0xffe17d));

  const shield = new THREE.Group();
  const shieldCore = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.32, 0),
    new THREE.MeshStandardMaterial({ color: 0x6fd8ff, emissive: 0x26b4f5, emissiveIntensity: 1.25, roughness: 0.18, metalness: 0.45 }),
  );
  shield.add(shieldCore, makeShell(0x4fdcff), makeWire(0x9bf0ff));

  const hazard = new THREE.Group();
  const hazardMaterial = new THREE.MeshStandardMaterial({ color: 0xf44d38, emissive: 0xcc2210, emissiveIntensity: 1.2, roughness: 0.28, metalness: 0.35 });
  const mineCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), hazardMaterial);
  hazard.add(mineCore, makeShell(0xff5238), makeWire(0xff9c7a));

  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.48, 22),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  halo.name = "pickup-halo";
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.88;

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.42, 0.82, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfff0c2, transparent: true, opacity: 0.12, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  beam.name = "pickup-beam";
  beam.position.y = -0.46;

  group.add(boost, shield, hazard, halo, beam);
  return { group, shapes: { boost, shield, hazard } };
}

/** GrooveRider metallic proximity disc mine with glowing armed beacon & rotating crimson radar ring. */
export function buildHazard(): THREE.Group {
  const group = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.66, 0.18, 16),
    new THREE.MeshStandardMaterial({ color: 0x242c36, roughness: 0.35, metalness: 0.72, transparent: true }),
  );
  base.name = "hazard-body";
  base.position.y = 0.09;
  group.add(base);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xff4630, emissive: 0xff2814, emissiveIntensity: 1.6, roughness: 0.25, transparent: true }),
  );
  dome.name = "hazard-marker";
  dome.position.y = 0.18;
  group.add(dome);

  const pulseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.64, 0.8, 20),
    new THREE.MeshBasicMaterial({ color: 0xff4f32, transparent: true, opacity: 0.82, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  pulseRing.name = "hazard-ring";
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 0.04;
  group.add(pulseRing);

  for (const child of group.children) {
    if (child.name !== "hazard-ring") child.castShadow = true;
  }
  return group;
}

export function poseHazard(group: THREE.Group, track: Track, state: HazardState): void {
  poseOnTrack(group, track, state.progress, state.lane);
  const warning = state.phase === "warning";
  for (const child of group.children) {
    if (child.name === "hazard-ring") {
      const ringMat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(warning ? 0xffc83d : 0xff4c30);
      ringMat.opacity = warning ? 0.85 : 0.55;
      child.scale.setScalar(warning ? 1.15 : 0.95);
      continue;
    }
    const material = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
    material.opacity = warning ? 0.44 : 1;
    material.transparent = warning;
    material.wireframe = warning;
  }
  group.scale.setScalar(warning ? 0.88 : 1);
}

/** Places any Track-anchored object flat on the banked, climbing surface. */
export function poseOnTrack(object: THREE.Object3D, track: Track, progress: number, lane: number, height = 0): void {
  placeOnSurface(object, sampleTrackPose(track, progress, lane), height);
}

export type { LaneIndex };
