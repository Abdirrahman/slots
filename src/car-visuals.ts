import { applyLivery } from "./livery";
import * as THREE from "three";
import type { CarState } from "./race";
import type { RacingCarAsset } from "./racing-assets";

export const CAR_LIVERY_COLORS: Readonly<Record<string, string>> = Object.freeze({
  "r2-car-club": "#f05442",
  "r2-car-muscle": "#f5ad3b",
  "r2-car-prototype": "#4fdaf2",
  "r2-car-gt": "#b47bff",
  "toy-car-sport": "#4b90e8",
  "toy-car-starter": "#e85646",
  "toy-car-offroad": "#3da864",
  "toy-car-family": "#f2c63b",
  "class-taxi-84": "#f7be16",
  "class-fire-chief": "#e63232",
  "class-gulf-68": "#56bce8",
  "class-drift-77": "#2fd6a6",
  "class-rally-05": "#2e6ee6",
  "class-viper-99": "#e63244",
  "class-safari-04": "#e89b44",
  "class-pace-01": "#d8ecff",
  "r2-car-muscle-cop": "#e2e8f0",
  "r2-car-prototype-chrome": "#7ae8ff",
  "r2-car-gt-neon": "#ff52d9",
  "r2-car-club-gold": "#ffd04d",
});

export interface CarSpecBars {
  readonly speed: number;
  readonly accel: number;
  readonly brakes: number;
  readonly agility: number;
}

export const CAR_SPEC_BARS: Readonly<Record<string, CarSpecBars>> = Object.freeze({
  "r2-car-club": Object.freeze({ speed: 78, accel: 82, brakes: 80, agility: 80 }),
  "r2-car-muscle": Object.freeze({ speed: 96, accel: 64, brakes: 62, agility: 58 }),
  "r2-car-prototype": Object.freeze({ speed: 70, accel: 96, brakes: 80, agility: 96 }),
  "r2-car-gt": Object.freeze({ speed: 86, accel: 76, brakes: 96, agility: 80 }),
  "toy-car-sport": Object.freeze({ speed: 84, accel: 88, brakes: 84, agility: 92 }),
  "toy-car-starter": Object.freeze({ speed: 76, accel: 84, brakes: 90, agility: 82 }),
  "toy-car-offroad": Object.freeze({ speed: 92, accel: 74, brakes: 70, agility: 72 }),
  "toy-car-family": Object.freeze({ speed: 88, accel: 78, brakes: 76, agility: 74 }),
  "class-taxi-84": Object.freeze({ speed: 86, accel: 80, brakes: 74, agility: 78 }),
  "class-fire-chief": Object.freeze({ speed: 94, accel: 72, brakes: 68, agility: 70 }),
  "class-gulf-68": Object.freeze({ speed: 90, accel: 92, brakes: 82, agility: 90 }),
  "class-drift-77": Object.freeze({ speed: 78, accel: 90, brakes: 88, agility: 96 }),
  "class-rally-05": Object.freeze({ speed: 82, accel: 86, brakes: 92, agility: 88 }),
  "class-viper-99": Object.freeze({ speed: 98, accel: 68, brakes: 66, agility: 64 }),
  "class-safari-04": Object.freeze({ speed: 84, accel: 86, brakes: 80, agility: 90 }),
  "class-pace-01": Object.freeze({ speed: 88, accel: 84, brakes: 96, agility: 86 }),
  "r2-car-muscle-cop": Object.freeze({ speed: 98, accel: 70, brakes: 70, agility: 68 }),
  "r2-car-prototype-chrome": Object.freeze({ speed: 74, accel: 98, brakes: 84, agility: 98 }),
  "r2-car-gt-neon": Object.freeze({ speed: 90, accel: 82, brakes: 98, agility: 84 }),
  "r2-car-club-gold": Object.freeze({ speed: 88, accel: 90, brakes: 88, agility: 88 }),
});

let sharedCarShadow: THREE.CanvasTexture | undefined;
let sharedHeadlightPool: THREE.CanvasTexture | undefined;
let sharedBrakePool: THREE.CanvasTexture | undefined;
let sharedBraidGlow: THREE.CanvasTexture | undefined;

function radialCanvas(stops: readonly [number, string][], size = 64): THREE.CanvasTexture {
  const image = document.createElement("canvas");
  image.width = image.height = size;
  const ctx = image.getContext("2d")!;
  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, size * 0.06, half, half, half);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function carShadowTexture(): THREE.CanvasTexture {
  if (sharedCarShadow !== undefined) return sharedCarShadow;
  sharedCarShadow = radialCanvas([
    [0, "rgba(6,10,16,0.95)"],
    [0.52, "rgba(6,10,16,0.62)"],
    [0.82, "rgba(6,10,16,0.18)"],
    [1, "rgba(6,10,16,0)"],
  ]);
  return sharedCarShadow;
}

function headlightPoolTexture(): THREE.CanvasTexture {
  if (sharedHeadlightPool !== undefined) return sharedHeadlightPool;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  // Plane rotated -PI/2 around X maps canvas y=0 to -Z (bumper) and y=192 to +Z (forward down track)
  for (const cx of [40, 88]) {
    const grad = ctx.createRadialGradient(cx, 12, 4, cx, 118, 96);
    grad.addColorStop(0, "rgba(255,248,224,0.88)");
    grad.addColorStop(0.36, "rgba(255,240,198,0.34)");
    grad.addColorStop(0.72, "rgba(218,236,255,0.10)");
    grad.addColorStop(1, "rgba(218,236,255,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - 10, 4);
    ctx.lineTo(cx - 42, 186);
    ctx.lineTo(cx + 42, 186);
    ctx.lineTo(cx + 10, 4);
    ctx.closePath();
    ctx.fill();
  }
  sharedHeadlightPool = new THREE.CanvasTexture(canvas);
  sharedHeadlightPool.colorSpace = THREE.SRGBColorSpace;
  return sharedHeadlightPool;
}

function brakePoolTexture(): THREE.CanvasTexture {
  if (sharedBrakePool !== undefined) return sharedBrakePool;
  sharedBrakePool = radialCanvas([
    [0, "rgba(255,44,28,0.85)"],
    [0.45, "rgba(255,32,20,0.34)"],
    [1, "rgba(255,20,12,0)"],
  ]);
  return sharedBrakePool;
}

function braidGlowTexture(): THREE.CanvasTexture {
  if (sharedBraidGlow !== undefined) return sharedBraidGlow;
  sharedBraidGlow = radialCanvas([
    [0, "rgba(225,250,255,0.95)"],
    [0.35, "rgba(102,216,255,0.58)"],
    [0.7, "rgba(255,176,66,0.22)"],
    [1, "rgba(255,176,66,0)"],
  ]);
  return sharedBraidGlow;
}

function upgradeMaterial(material: THREE.Material, livery?: RacingCarAsset["liveryOverride"]): THREE.Material {
  const cloned = material.clone();
  if (!(cloned instanceof THREE.MeshStandardMaterial)) return cloned;
  const name = cloned.name.toLowerCase();
  const isStripe = name.includes("stripe") || name.includes("accent") || name.includes("wing") || name.includes("spoiler");
  const isPaint = isStripe || name.includes("paint") || name.includes("body") || name.includes("livery") || name.includes("hood") || name.includes("chassis");
  const isGlass = name.includes("glass") || name.includes("window") || name.includes("cabin") || name.includes("windshield");
  const isTail = name.endsWith("-taillights") || name.includes("taillight");
  const isHead = name.includes("headlight") || name.includes("lamp");

  if (isPaint || isGlass) {
    const color = cloned.color.clone();
    if (livery !== undefined && !isGlass) {
      color.setHex(isStripe ? livery.accent : livery.primary);
    } else if (isGlass) {
      color.setHex(0x0a1a34);
    }
    const physical = new THREE.MeshPhysicalMaterial({
      name: cloned.name,
      color,
      map: livery !== undefined && !isGlass ? null : cloned.map,
      normalMap: cloned.normalMap,
      roughnessMap: cloned.roughnessMap,
      metalnessMap: cloned.metalnessMap,
      emissive: cloned.emissive.clone(),
      emissiveMap: cloned.emissiveMap,
      emissiveIntensity: cloned.emissiveIntensity,
      roughness: isGlass ? 0.16 : (livery?.roughness ?? 0.24),
      metalness: isGlass ? 0.22 : (livery?.metalness ?? 0.34),
      clearcoat: isGlass ? 0.48 : 0.6,
      clearcoatRoughness: isGlass ? 0.17 : 0.21,
      reflectivity: 0.56,
      envMapIntensity: isGlass ? 0.45 : 0.82,
      side: cloned.side,
    });
    cloned.dispose();
    return physical;
  }

  cloned.envMapIntensity = 1.1;
  if (isHead) {
    cloned.emissive = new THREE.Color(0xfff1cc);
    cloned.emissiveIntensity = 1.2;
    cloned.roughness = 0.15;
  } else if (isTail) {
    cloned.emissive = new THREE.Color(0xff2a1e);
    cloned.emissiveIntensity = 0.7;
  } else if (name.includes("tyre") || name.includes("tire") || name.includes("rubber")) {
    cloned.roughness = 0.88;
    cloned.metalness = 0.04;
  } else if (name.includes("rim") || name.includes("chrome") || name.includes("metal") || name.includes("exhaust")) {
    cloned.roughness = 0.22;
    cloned.metalness = 0.88;
    cloned.envMapIntensity = 1.5;
  }
  return cloned;
}

/** Builds a clearcoat PBR miniature slot car with headlights, brake glow, shield, barge ram, and plasma jets. */
export function buildEnhancedCar(asset: RacingCarAsset, source: THREE.Group): THREE.Group {
  const car = new THREE.Group();
  car.name = asset.id;
  const model = source.clone(true);
  const headlightMaterials: THREE.MeshStandardMaterial[] = [];
  const taillightMaterials: THREE.MeshStandardMaterial[] = [];

  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.material = Array.isArray(object.material)
      ? object.material.map((m) => upgradeMaterial(m, asset.liveryOverride))
      : upgradeMaterial(object.material, asset.liveryOverride);
    for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const lower = mat.name.toLowerCase();
      if (lower.endsWith("-taillights") || lower.includes("taillight")) taillightMaterials.push(mat);
      else if (lower.includes("headlight") || lower.includes("lamp")) headlightMaterials.push(mat);
    }
  });
  applyLivery(model, asset);
  car.add(model);

  const length = asset.dimensions[2];
  const halfLen = length * 0.5;

  // Ground contact shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, length * 1.16),
    new THREE.MeshBasicMaterial({
      map: carShadowTexture(), transparent: true, opacity: 0.66, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  );
  contactShadow.name = "contact-shadow-effect";
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.018;
  car.add(contactShadow);

  // Forward projected headlight ground beam pool
  const headlightPool = new THREE.Mesh(
    new THREE.PlaneGeometry(2.15, 5.2),
    new THREE.MeshBasicMaterial({
      map: headlightPoolTexture(), transparent: true, opacity: 0.22, depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }),
  );
  headlightPool.name = "headlight-beam-effect";
  headlightPool.rotation.x = -Math.PI / 2;
  headlightPool.position.set(0, 0.028, halfLen + 2.35);
  car.add(headlightPool);

  // Rear crimson brake light road bounce
  const brakePool = new THREE.Mesh(
    new THREE.PlaneGeometry(1.75, 1.85),
    new THREE.MeshBasicMaterial({
      map: brakePoolTexture(), transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }),
  );
  brakePool.name = "brake-glow-effect";
  brakePool.rotation.x = -Math.PI / 2;
  brakePool.position.set(0, 0.028, -halfLen - 0.52);
  car.add(brakePool);

  // Under-nose copper braid electrical arc flash
  const braidArc = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 1.15),
    new THREE.MeshBasicMaterial({
      map: braidGlowTexture(), transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
  );
  braidArc.name = "braid-arc-effect";
  braidArc.rotation.x = -Math.PI / 2;
  braidArc.position.set(0, 0.032, halfLen * 0.58);
  car.add(braidArc);

  // Animated Fresnel hex-energy shield dome + equatorial ring
  const shieldRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.12, 0.055, 8, 28),
    new THREE.MeshBasicMaterial({
      color: 0x7ae2ff, transparent: true, opacity: 0.72,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  shieldRing.name = "shield-effect";
  shieldRing.rotation.x = Math.PI / 2;
  shieldRing.position.y = 0.42;
  shieldRing.visible = false;
  car.add(shieldRing);

  const shieldShell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.ShaderMaterial({
      uniforms: {
        tint: { value: new THREE.Color(0x5ae2ff) },
        time: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vPosition;
        varying vec3 vLocal;
        void main() {
          vLocal = position;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vPosition = world.xyz;
          vNormal = mat3(modelMatrix) * normal;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: `
        uniform vec3 tint;
        uniform float time;
        varying vec3 vNormal;
        varying vec3 vPosition;
        varying vec3 vLocal;
        void main() {
          vec3 n = vNormal / max(length(vNormal), 0.0001);
          vec3 diff = cameraPosition - vPosition;
          vec3 v = diff / max(length(diff), 0.0001);
          float fres = clamp(1.0 - abs(dot(n, v)), 0.0, 1.0);
          float rim = fres * fres;
          float scan = 0.55 + 0.45 * sin(vLocal.y * 22.0 - time * 9.0);
          float grid = 0.65 + 0.35 * sin(vLocal.x * 18.0 + time * 4.0) * cos(vLocal.z * 14.0 - time * 3.0);
          float alpha = clamp(rim * 0.62 * scan * grid + 0.06, 0.0, 0.85);
          gl_FragColor = vec4(tint * 1.65, alpha);
        }`,
    }),
  );
  shieldShell.name = "shield-shell-effect";
  shieldShell.scale.set(0.84, 0.66, halfLen * 1.38);
  shieldShell.position.y = 0.4;
  shieldShell.visible = false;
  car.add(shieldShell);

  // Plasma Barge ram / side-shove aura
  const bargeWedge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.88, 0.48, 12, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    new THREE.MeshBasicMaterial({
      color: 0xffd066, transparent: true, opacity: 0.72, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  bargeWedge.name = "barge-wedge-effect";
  bargeWedge.position.set(0, 0.32, halfLen * 0.72);
  bargeWedge.visible = false;
  car.add(bargeWedge);

  // Electric Lane-Lock stun arc cage (visible when hit by a GrooveRider Rail Zap)
  const laneLockRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.036, 8, 24),
    new THREE.MeshBasicMaterial({
      color: 0xb77dff, transparent: true, opacity: 0.84,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  laneLockRing.name = "lane-lock-effect";
  laneLockRing.rotation.x = Math.PI / 2;
  laneLockRing.scale.set(0.95, 1.38, 1);
  laneLockRing.position.y = 0.42;
  laneLockRing.visible = false;
  car.add(laneLockRing);

  // Authentic miniature slot-car underbody guide blade & brass pickup braids
  const guideBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.12, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.5 }),
  );
  guideBlade.position.set(0, -0.02, halfLen * 0.58);
  const braidMat = new THREE.MeshStandardMaterial({ color: 0xd8a24a, roughness: 0.32, metalness: 0.88 });
  for (const bx of [-0.14, 0.14]) {
    const braid = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.46), braidMat);
    braid.position.set(bx, 0.02, halfLen * 0.56);
    model.add(braid);
  }
  model.add(guideBlade);

  // Sleek translucent additive plasma exhaust plumes (never bulky opaque spikes!)
  const boostOuter = new THREE.Mesh(
    new THREE.ConeGeometry(0.15, 0.96, 12),
    new THREE.MeshBasicMaterial({
      color: 0x5ee0ff, transparent: true, opacity: 0.48,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  boostOuter.name = "boost-effect";
  boostOuter.rotation.x = -Math.PI / 2;
  boostOuter.position.set(0, 0.25, -halfLen - 0.36);
  boostOuter.visible = false;
  car.add(boostOuter);

  const boostCore = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.62, 10),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.72,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  boostCore.name = "boost-core-effect";
  boostCore.rotation.x = -Math.PI / 2;
  boostCore.position.set(0, 0.25, -halfLen - 0.22);
  boostCore.visible = false;
  car.add(boostCore);

  // High-visibility floating arcade chevron + contrast dark backing rim above the player's car during broadside loops!
  const playerBeacon = new THREE.Group();
  playerBeacon.name = "player-beacon-effect";
  const beaconOutline = new THREE.Mesh(
    new THREE.ConeGeometry(0.45, 0.68, 4),
    new THREE.MeshBasicMaterial({ color: 0x081524, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false }),
  );
  beaconOutline.rotation.x = Math.PI;
  beaconOutline.renderOrder = 11;
  const beaconCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 0.54, 4),
    new THREE.MeshBasicMaterial({ color: 0xffe45c, transparent: true, opacity: 0.98, depthTest: false, depthWrite: false }),
  );
  beaconCone.rotation.x = Math.PI;
  beaconCone.renderOrder = 12;
  const beaconRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.06, 6, 18),
    new THREE.MeshBasicMaterial({ color: 0x5eeeff, transparent: true, opacity: 0.92, depthTest: false, depthWrite: false }),
  );
  beaconRing.rotation.x = Math.PI / 2;
  beaconRing.position.y = 0.22;
  beaconRing.renderOrder = 12;
  playerBeacon.add(beaconOutline, beaconCone, beaconRing);
  playerBeacon.position.set(0, 2.05, 0);
  playerBeacon.visible = false;
  car.add(playerBeacon);

  car.userData.wheels = asset.wheelObjects
    .map((name) => model.getObjectByName(name))
    .filter((wheel): wheel is THREE.Object3D => wheel !== undefined);
  car.userData.wheelRadius = asset.wheelRadius;
  car.userData.assetId = asset.id;
  car.userData.liveryColor = CAR_LIVERY_COLORS[asset.id] ?? "#69e7ff";
  car.userData.headlightMaterials = headlightMaterials;
  car.userData.taillightMaterials = taillightMaterials;
  car.userData.halfLen = halfLen;
  return car;
}

export interface CarVisualUpdate {
  readonly braking: boolean;
  readonly previousSpeed: number;
  readonly frameSeconds: number;
  readonly elapsedSeconds: number;
  readonly reducedMotion: boolean;
  readonly headlightStrength: number;
  readonly hideCloseEffects?: boolean;
  readonly wrecking?: boolean;
  readonly chasmLift?: number;
  readonly chasmFrac?: number;
  readonly showPlayerBeacon?: boolean;
}

/** Updates dynamic lights, clearcoat/transparency, jump arc, fishtail drift, plasma plumes, shield, and suspension physics. */
export function updateEnhancedCar(car: THREE.Group, state: CarState, opts: CarVisualUpdate): void {
  const model = car.children[0]!;
  const recovering = state.crashRecoveryTicksRemaining > 0;
  const wrecking = opts.wrecking === true;
  const active = state.result === "racing" && !recovering;
  const boosting = state.boostTicksRemaining > 0;
  const slingshotting = (state.slingshotTicks ?? 0) > 0;
  const apexSurging = (state.apexTicks ?? 0) > 0;
  const barging = (state.bargeTicks ?? 0) > 0;
  const boostRamming = barging && boosting;
  const sideBarging = barging && !boosting;
  const bargeArmed = boostRamming && (state.bargeTicks ?? 0) <= 6;
  const jumpTicks = state.jumpTicks ?? 0;
  const chasmLift = opts.chasmLift ?? 0;
  const airborne = active && (jumpTicks > 0 || chasmLift > 0.05);
  const laneLocked = active && (state.laneLockTicks ?? 0) > 0;
  const deslotting = state.deslotPressure > 0 && !airborne;
  const closeHidden = opts.hideCloseEffects === true;

  // Parabolic GrooveRider Slot Jump & Broken-Track Chasm Jump height (never double-stacks into sky!)
  const jumpProgress = active && jumpTicks > 0 ? Math.min(1, Math.max(0, 1 - jumpTicks / 17)) : 0;
  const slotHop = active && jumpTicks > 0 ? Math.sin(jumpProgress * Math.PI) * 1.32 : 0;
  const jumpHeight = Math.max(slotHop, chasmLift);

  // Suspension micro-physics + progressive GrooveRider corner fishtail drift + jump takeoff pitch
  if (!opts.reducedMotion && !wrecking) {
    const trans = state.laneTransition;
    const snapWave = trans === null ? 0 : Math.sin(trans.progress * Math.PI);
    const snapDir = trans === null ? 0 : trans.to - trans.from;
    const laneLean = snapDir * snapWave * -0.145;
    const laneYaw = snapDir * snapWave * (trans?.phase === "returning" ? -0.16 : 0.16);
    const sideJolt = sideBarging ? Math.sin(((state.bargeTicks ?? 0) / 10) * Math.PI) * 0.18 : 0;
    const sideShift = sideBarging ? Math.sin(((state.bargeTicks ?? 0) / 10) * Math.PI) * 0.10 : 0;
    // GrooveRider fishtail: rear swings progressively around the front slot pin as deslotPressure climbs
    const pressureFrac = Math.min(1, state.deslotPressure / 0.45);
    const fishtailSign = state.lane >= 2 ? 1 : -1;
    const fishtailYaw = deslotting
      ? fishtailSign * (pressureFrac * 0.22 + Math.sin(opts.elapsedSeconds * 46) * pressureFrac * 0.05)
      : 0;
    const cornerJitter = deslotting ? Math.sin(opts.elapsedSeconds * 58) * Math.min(0.065, state.deslotPressure * 0.16) : 0;
    model.rotation.z = THREE.MathUtils.lerp(model.rotation.z, laneLean + cornerJitter + sideJolt, 1 - Math.exp(-18 * opts.frameSeconds));
    model.rotation.y = THREE.MathUtils.lerp(model.rotation.y, laneYaw + fishtailYaw, 1 - Math.exp(-16 * opts.frameSeconds));
    const speedDelta = opts.previousSpeed - state.speed;
    const surgeSquat = boosting ? -0.036 : (slingshotting || apexSurging) ? -0.024 : 0;
    // Smooth parabolic pitch: nose-up on launch, level at apex, nose-down toward landing!
    const flightFrac = jumpTicks > 0 ? jumpProgress : (opts.chasmFrac ?? 0.5);
    const jumpPitch = airborne ? -0.32 * Math.cos(flightFrac * Math.PI) : 0;
    const targetPitch = airborne
      ? jumpPitch
      : Math.max(-0.048, Math.min(0.06, speedDelta * 0.05 + surgeSquat));
    model.rotation.x = THREE.MathUtils.lerp(model.rotation.x, targetPitch, 1 - Math.exp(-15 * opts.frameSeconds));
    model.position.x = THREE.MathUtils.lerp(model.position.x, sideShift, 1 - Math.exp(-22 * opts.frameSeconds));
    model.position.y = jumpHeight;
  } else {
    model.rotation.set(0, 0, 0);
    model.position.set(0, wrecking ? 0 : jumpHeight, 0);
  }

  // Ground contact shadow stays pinned to the slot track and shrinks/fades with jump altitude
  const contactShadow = car.getObjectByName("contact-shadow-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  contactShadow.visible = !state.ghost && !recovering;
  const shadowScale = Math.max(0.55, 1 - jumpHeight * 0.24);
  contactShadow.scale.set(shadowScale, shadowScale, 1);
  contactShadow.material.opacity = Math.max(0.22, 0.66 - jumpHeight * 0.26);

  // Headlight beam pool + emissive lamps (scales with lighting mood and tunnel darkness)
  const headlightPool = car.getObjectByName("headlight-beam-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  headlightPool.visible = active && !state.ghost && !airborne && opts.headlightStrength > 0.04;
  headlightPool.material.opacity = opts.headlightStrength * (boosting ? 1.15 : 1);
  const headMats = car.userData.headlightMaterials as THREE.MeshStandardMaterial[] | undefined;
  if (headMats !== undefined) {
    const headIntensity = 0.8 + opts.headlightStrength * 3.2;
    for (const mat of headMats) mat.emissiveIntensity = headIntensity;
  }

  // Brake light glow pool + emissive taillights
  const brakePool = car.getObjectByName("brake-glow-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  const brakeIntensity = opts.braking ? 1 : deslotting ? 0.65 : 0;
  brakePool.visible = active && !state.ghost && !airborne && brakeIntensity > 0.02;
  brakePool.material.opacity = brakeIntensity * (0.38 + opts.headlightStrength * 0.45);
  const tailMats = car.userData.taillightMaterials as THREE.MeshStandardMaterial[] | undefined;
  if (tailMats !== undefined) {
    const tailEmissive = opts.braking ? 3.8 : deslotting ? 2.5 : (0.65 + opts.headlightStrength * 0.9);
    for (const mat of tailMats) mat.emissiveIntensity = tailEmissive;
  }

  // Copper braid electric arc under front slot guide (only when grounded in the slot!)
  const braidArc = car.getObjectByName("braid-arc-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  const braidActive = active && !state.ghost && !airborne && !closeHidden
    && (deslotting || state.laneTransition !== null || boosting || slingshotting);
  braidArc.visible = braidActive;
  if (braidActive) {
    const flicker = opts.reducedMotion ? 0.7 : 0.45 + 0.55 * Math.abs(Math.sin(opts.elapsedSeconds * 47 + state.progress * 3));
    braidArc.material.opacity = (deslotting ? 0.85 : state.laneTransition !== null ? 0.68 : 0.48) * flicker;
    braidArc.scale.setScalar(0.85 + flicker * 0.35);
  }

  // Animated Fresnel hex shield dome + equatorial ring (tracks jumpHeight)
  const shieldVisible = state.shieldTicksRemaining > 0 && !closeHidden;
  const shieldRing = car.getObjectByName("shield-effect")!;
  const shieldShell = car.getObjectByName("shield-shell-effect") as THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  shieldRing.visible = shieldVisible;
  shieldShell.visible = shieldVisible;
  shieldRing.position.y = 0.42 + jumpHeight;
  shieldShell.position.y = 0.4 + jumpHeight;
  if (shieldVisible) {
    shieldShell.material.uniforms.time!.value = opts.elapsedSeconds;
    if (!opts.reducedMotion) {
      shieldRing.rotation.z = opts.elapsedSeconds * 2.8;
      const pulse = 1 + Math.sin(opts.elapsedSeconds * 10) * 0.03;
      shieldRing.scale.setScalar(pulse);
    }
  }

  // Plasma barge ram wedge / side-shove energy flare
  const bargeWedge = car.getObjectByName("barge-wedge-effect") as THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  bargeWedge.visible = barging && active && !closeHidden;
  bargeWedge.position.y = 0.32 + jumpHeight;
  if (barging) {
    bargeWedge.material.color.setHex(sideBarging ? 0xffae42 : bargeArmed ? 0xfff3b0 : 0xff9a2e);
    bargeWedge.material.opacity = sideBarging ? 0.8 : bargeArmed ? 0.88 : 0.52;
    const stretch = sideBarging ? 1.32 : bargeArmed ? 1.24 : 0.95;
    bargeWedge.scale.set(stretch, 1, sideBarging ? 0.85 : stretch);
  }

  // Electric Lane-Lock stun ring
  const laneLockRing = car.getObjectByName("lane-lock-effect") as THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  laneLockRing.visible = laneLocked && !closeHidden;
  laneLockRing.position.y = 0.42 + jumpHeight;
  if (laneLocked && !opts.reducedMotion) {
    laneLockRing.rotation.x = Math.PI / 2 + Math.sin(opts.elapsedSeconds * 16) * 0.14;
    laneLockRing.material.opacity = 0.48 + 0.36 * Math.abs(Math.sin(opts.elapsedSeconds * 24));
  }

  // Dual-layer plasma exhaust (Boost > Barge > Slingshot > Apex Surge)
  const boostOuter = car.getObjectByName("boost-effect") as THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  const boostCore = car.getObjectByName("boost-core-effect") as THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  const showFlame = active && (boosting || slingshotting || apexSurging);
  boostOuter.visible = showFlame;
  boostCore.visible = showFlame;
  boostOuter.position.y = 0.27 + jumpHeight;
  boostCore.position.y = 0.27 + jumpHeight;
  if (showFlame) {
    const flameColor = boostRamming ? 0xffdd78 : boosting ? 0x52dcff : slingshotting ? 0x4df5c8 : 0xffbe42;
    const baseScale = boostRamming ? 1.48 : boosting ? 1.18 : slingshotting ? 0.96 : 0.82;
    const pulse = opts.reducedMotion ? 1 : 1 + Math.sin(opts.elapsedSeconds * 42) * 0.22;
    boostOuter.material.color.setHex(flameColor);
    boostOuter.scale.set(baseScale, baseScale * pulse, baseScale);
    boostCore.scale.set(baseScale * 0.85, baseScale * pulse * 0.95, baseScale * 0.85);
  }

  // Broadside loop player identification chevron so your car pops immediately from 17u away!
  const playerBeacon = car.getObjectByName("player-beacon-effect");
  if (playerBeacon !== undefined) {
    playerBeacon.visible = opts.showPlayerBeacon === true && !closeHidden;
    if (playerBeacon.visible) {
      playerBeacon.position.y = 2.0 + jumpHeight + (opts.reducedMotion ? 0 : Math.sin(opts.elapsedSeconds * 8) * 0.16);
      playerBeacon.rotation.y = opts.elapsedSeconds * 3.2;
    }
  }

  // Ghost transparency (wrecked tumbling cars stay 100% solid die-cast metal & plastic!)
  car.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object.name.endsWith("-effect")) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      const ghostFade = state.ghost && !wrecking;
      material.transparent = ghostFade || (recovering && !wrecking);
      material.opacity = wrecking ? 1 : recovering ? 0.55 : ghostFade ? 0.52 : 1;
    }
  });
}

/** Updates a garage showcase preview car (crisp headlights + gentle showroom shimmer). */
export function updatePreviewCarLighting(car: THREE.Group, headlightStrength: number): void {
  const headlightPool = car.getObjectByName("headlight-beam-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined;
  if (headlightPool !== undefined) {
    headlightPool.visible = headlightStrength > 0.05;
    headlightPool.material.opacity = headlightStrength * 0.85;
  }
  const headMats = car.userData.headlightMaterials as THREE.MeshStandardMaterial[] | undefined;
  if (headMats !== undefined) {
    for (const mat of headMats) mat.emissiveIntensity = 0.55 + headlightStrength * 1.45;
  }
  const tailMats = car.userData.taillightMaterials as THREE.MeshStandardMaterial[] | undefined;
  if (tailMats !== undefined) {
    for (const mat of tailMats) mat.emissiveIntensity = 0.8 + headlightStrength * 1.1;
  }
}
