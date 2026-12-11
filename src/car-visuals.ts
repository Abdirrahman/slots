import * as THREE from "three";
import type { CarState } from "./race";
import type { RacingCarAsset } from "./racing-assets";

export const CAR_LIVERY_COLORS: Readonly<Record<string, string>> = Object.freeze({
  "r2-car-club": "#f05442",
  "r2-car-muscle": "#f5ad3b",
  "r2-car-prototype": "#4fdaf2",
  "r2-car-gt": "#b47bff",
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

function upgradeMaterial(material: THREE.Material): THREE.Material {
  const cloned = material.clone();
  if (!(cloned instanceof THREE.MeshStandardMaterial)) return cloned;
  const name = cloned.name.toLowerCase();
  const isPaint = name.includes("paint") || name.includes("body") || name.includes("stripe") || name.includes("livery") || name.includes("hood") || name.includes("wing") || name.includes("spoiler");
  const isGlass = name.includes("glass") || name.includes("window") || name.includes("cabin") || name.includes("windshield");
  const isTail = name.endsWith("-taillights") || name.includes("taillight");
  const isHead = name.includes("headlight") || name.includes("lamp");

  if (isPaint || isGlass) {
    const physical = new THREE.MeshPhysicalMaterial({
      name: cloned.name,
      color: cloned.color.clone(),
      map: cloned.map,
      normalMap: cloned.normalMap,
      roughnessMap: cloned.roughnessMap,
      metalnessMap: cloned.metalnessMap,
      emissive: cloned.emissive.clone(),
      emissiveMap: cloned.emissiveMap,
      emissiveIntensity: cloned.emissiveIntensity,
      roughness: isGlass ? 0.08 : 0.22,
      metalness: isGlass ? 0.16 : 0.32,
      clearcoat: 1.0,
      clearcoatRoughness: isGlass ? 0.04 : 0.09,
      reflectivity: 0.95,
      envMapIntensity: isGlass ? 1.65 : 1.32,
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
  } else if (name.includes("tire") || name.includes("rubber")) {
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
      ? object.material.map(upgradeMaterial)
      : upgradeMaterial(object.material);
    for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const lower = mat.name.toLowerCase();
      if (lower.endsWith("-taillights") || lower.includes("taillight")) taillightMaterials.push(mat);
      else if (lower.includes("headlight") || lower.includes("lamp")) headlightMaterials.push(mat);
    }
  });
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
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: `
        uniform vec3 tint;
        uniform float time;
        varying vec3 vNormal;
        varying vec3 vPosition;
        varying vec3 vLocal;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(cameraPosition - vPosition))), 2.3);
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

  // Plasma Barge front ram wedge (readable energy bumper during barge windup + active strike)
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

  // Dual-layer plasma exhaust (outer envelope + white-hot inner core)
  const boostOuter = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 1.35, 12),
    new THREE.MeshBasicMaterial({
      color: 0x5ee0ff, transparent: true, opacity: 0.78,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  boostOuter.name = "boost-effect";
  boostOuter.rotation.x = -Math.PI / 2;
  boostOuter.position.set(0, 0.27, -halfLen - 0.52);
  boostOuter.visible = false;
  car.add(boostOuter);

  const boostCore = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.88, 10),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.92,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  boostCore.name = "boost-core-effect";
  boostCore.rotation.x = -Math.PI / 2;
  boostCore.position.set(0, 0.27, -halfLen - 0.34);
  boostCore.visible = false;
  car.add(boostCore);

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
}

/** Updates dynamic lights, clearcoat/transparency, plasma plumes, shield shader, and suspension physics. */
export function updateEnhancedCar(car: THREE.Group, state: CarState, opts: CarVisualUpdate): void {
  const model = car.children[0]!;
  const recovering = state.crashRecoveryTicksRemaining > 0;
  const active = state.result === "racing" && !recovering;
  const boosting = state.boostTicksRemaining > 0;
  const slingshotting = (state.slingshotTicks ?? 0) > 0;
  const apexSurging = (state.apexTicks ?? 0) > 0;
  const barging = (state.bargeTicks ?? 0) > 0;
  const bargeArmed = barging && (state.bargeTicks ?? 0) <= 6;
  const deslotting = state.deslotPressure > 0;

  // Suspension micro-physics: lane lean, yaw snap, pitch squat/dive, corner-limit shudder
  if (!opts.reducedMotion) {
    const trans = state.laneTransition;
    const snapWave = trans === null ? 0 : Math.sin(trans.progress * Math.PI);
    const snapDir = trans === null ? 0 : trans.to - trans.from;
    const laneLean = snapDir * snapWave * -0.135;
    const laneYaw = snapDir * snapWave * (trans?.phase === "returning" ? -0.14 : 0.14);
    const cornerJitter = deslotting ? Math.sin(opts.elapsedSeconds * 58) * Math.min(0.055, state.deslotPressure * 0.14) : 0;
    model.rotation.z = THREE.MathUtils.lerp(model.rotation.z, laneLean + cornerJitter, 1 - Math.exp(-18 * opts.frameSeconds));
    model.rotation.y = THREE.MathUtils.lerp(model.rotation.y, laneYaw, 1 - Math.exp(-18 * opts.frameSeconds));
    const speedDelta = opts.previousSpeed - state.speed;
    const surgeSquat = boosting ? -0.032 : (slingshotting || apexSurging) ? -0.022 : 0;
    const targetPitch = Math.max(-0.042, Math.min(0.055, speedDelta * 0.045 + surgeSquat));
    model.rotation.x = THREE.MathUtils.lerp(model.rotation.x, targetPitch, 1 - Math.exp(-14 * opts.frameSeconds));
    model.position.y = recovering ? Math.abs(Math.sin(opts.elapsedSeconds * 14)) * 0.24 : 0;
  } else {
    model.rotation.set(0, 0, 0);
    model.position.y = 0;
  }

  // Ground contact shadow
  car.getObjectByName("contact-shadow-effect")!.visible = !state.ghost && !recovering;

  // Headlight beam pool + emissive lamps (scales with lighting mood and tunnel darkness)
  const headlightPool = car.getObjectByName("headlight-beam-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  headlightPool.visible = active && !state.ghost && opts.headlightStrength > 0.04;
  headlightPool.material.opacity = opts.headlightStrength * (boosting ? 1.15 : 1);
  const headMats = car.userData.headlightMaterials as THREE.MeshStandardMaterial[] | undefined;
  if (headMats !== undefined) {
    const headIntensity = 0.8 + opts.headlightStrength * 3.2;
    for (const mat of headMats) mat.emissiveIntensity = headIntensity;
  }

  // Brake light glow pool + emissive taillights
  const brakePool = car.getObjectByName("brake-glow-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  const brakeIntensity = opts.braking ? 1 : deslotting ? 0.65 : 0;
  brakePool.visible = active && !state.ghost && brakeIntensity > 0.02;
  brakePool.material.opacity = brakeIntensity * (0.38 + opts.headlightStrength * 0.45);
  const tailMats = car.userData.taillightMaterials as THREE.MeshStandardMaterial[] | undefined;
  if (tailMats !== undefined) {
    const tailEmissive = opts.braking ? 3.8 : deslotting ? 2.5 : (0.65 + opts.headlightStrength * 0.9);
    for (const mat of tailMats) mat.emissiveIntensity = tailEmissive;
  }

  // Copper braid electric arc under front slot guide
  const braidArc = car.getObjectByName("braid-arc-effect") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  const braidActive = active && !state.ghost && (deslotting || state.laneTransition !== null || boosting || slingshotting);
  braidArc.visible = braidActive;
  if (braidActive) {
    const flicker = opts.reducedMotion ? 0.7 : 0.45 + 0.55 * Math.abs(Math.sin(opts.elapsedSeconds * 47 + state.progress * 3));
    braidArc.material.opacity = (deslotting ? 0.85 : state.laneTransition !== null ? 0.68 : 0.48) * flicker;
    braidArc.scale.setScalar(0.85 + flicker * 0.35);
  }

  // Animated Fresnel hex shield dome + equatorial ring
  const shieldVisible = state.shieldTicksRemaining > 0;
  const shieldRing = car.getObjectByName("shield-effect")!;
  const shieldShell = car.getObjectByName("shield-shell-effect") as THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  shieldRing.visible = shieldVisible;
  shieldShell.visible = shieldVisible;
  if (shieldVisible) {
    shieldShell.material.uniforms.time!.value = opts.elapsedSeconds;
    if (!opts.reducedMotion) {
      shieldRing.rotation.z = opts.elapsedSeconds * 2.8;
      const pulse = 1 + Math.sin(opts.elapsedSeconds * 10) * 0.03;
      shieldRing.scale.setScalar(pulse);
    }
  }

  // Plasma barge ram wedge
  const bargeWedge = car.getObjectByName("barge-wedge-effect") as THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  bargeWedge.visible = barging && active;
  if (barging) {
    bargeWedge.material.color.setHex(bargeArmed ? 0xfff3b0 : 0xff9a2e);
    bargeWedge.material.opacity = bargeArmed ? 0.88 : 0.52;
    const stretch = bargeArmed ? 1.24 : 0.95;
    bargeWedge.scale.set(stretch, 1, stretch);
  }

  // Dual-layer plasma exhaust (Boost > Barge > Slingshot > Apex Surge)
  const boostOuter = car.getObjectByName("boost-effect") as THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  const boostCore = car.getObjectByName("boost-core-effect") as THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  const showFlame = active && (boosting || slingshotting || apexSurging);
  boostOuter.visible = showFlame;
  boostCore.visible = showFlame;
  if (showFlame) {
    const flameColor = barging ? 0xffdd78 : boosting ? 0x52dcff : slingshotting ? 0x4df5c8 : 0xffbe42;
    const baseScale = barging ? 1.48 : boosting ? 1.18 : slingshotting ? 0.96 : 0.82;
    const pulse = opts.reducedMotion ? 1 : 1 + Math.sin(opts.elapsedSeconds * 42) * 0.22;
    boostOuter.material.color.setHex(flameColor);
    boostOuter.scale.set(baseScale, baseScale * pulse, baseScale);
    boostCore.scale.set(baseScale * 0.85, baseScale * pulse * 0.95, baseScale * 0.85);
  }

  // Ghost / crash transparency
  car.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object.name.endsWith("-effect")) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      material.transparent = state.ghost || recovering;
      material.opacity = recovering ? 0.34 : state.ghost ? 0.5 : 1;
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
    for (const mat of headMats) mat.emissiveIntensity = 1.1 + headlightStrength * 2.8;
  }
  const tailMats = car.userData.taillightMaterials as THREE.MeshStandardMaterial[] | undefined;
  if (tailMats !== undefined) {
    for (const mat of tailMats) mat.emissiveIntensity = 0.8 + headlightStrength * 1.1;
  }
}
