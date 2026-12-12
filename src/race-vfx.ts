import * as THREE from "three";
import { PROVISIONAL_PRESENTATION, sampleTrackPose, type TrackPose } from "./presentation";
import type { CarState, Track } from "./race";
import type { VisualEffect } from "./feedback";
import { stripsForTrack, type TrackStripKind } from "./track-strips";
import { stuntAt } from "./track-stunts";
import { placeOnSurface, surfaceOffset } from "./track-view";

const TRAIL_SEGMENTS = 18;
const TRAIL_HALF_WIDTH = 0.075;

interface CarRibbonPair {
  readonly left: RibbonTrail;
  readonly right: RibbonTrail;
}

class RibbonTrail {
  readonly mesh: THREE.Mesh;
  private readonly history: THREE.Vector3[] = [];
  private readonly sideVec: THREE.Vector3[] = [];
  private readonly positions: Float32Array;
  private readonly alphas: Float32Array;
  private readonly material: THREE.ShaderMaterial;
  private readonly colorUniform: THREE.Color;
  private activeAlpha = 0;

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(TRAIL_SEGMENTS * 2 * 3);
    this.alphas = new Float32Array(TRAIL_SEGMENTS * 2);
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute("alpha", new THREE.BufferAttribute(this.alphas, 1));
    geometry.setIndex(indices);
    this.colorUniform = new THREE.Color(0x5ae0ff);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { color: { value: this.colorUniform } },
      vertexShader: `
        attribute float alpha;
        varying float vAlpha;
        void main() {
          vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
          vAlpha = alpha * smoothstep(1.4, 3.8, -viewPosition.z);
          gl_Position = projectionMatrix * viewPosition;
        }`,
      fragmentShader: `
        uniform vec3 color;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.004) discard;
          gl_FragColor = vec4(color * 1.45, vAlpha);
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
  }

  push(point: THREE.Vector3, side: THREE.Vector3, visible: boolean, colorHex: number, dt: number): void {
    const targetAlpha = visible ? 0.68 : 0;
    this.activeAlpha = THREE.MathUtils.lerp(this.activeAlpha, targetAlpha, 1 - Math.exp(-14 * dt));
    if (visible) this.colorUniform.lerp(new THREE.Color(colorHex), 1 - Math.exp(-16 * dt));

    if (this.history.length > 0 && this.history[0]!.distanceToSquared(point) > 3.24) {
      // Teleport / respawn / sharp loop chord jump: clear old vertices so straight chords NEVER slice across loops!
      this.history.length = 0;
      this.sideVec.length = 0;
    }

    // Distance-sampled trail vertices eliminate jagged spikes when framerate varies or cars slow down
    if (this.history.length === 0 || this.history[0]!.distanceToSquared(point) >= 0.0625) {
      this.history.unshift(point.clone());
      this.sideVec.unshift(side.clone());
      if (this.history.length > TRAIL_SEGMENTS) {
        this.history.pop();
        this.sideVec.pop();
      }
    } else if (this.history.length > 0) {
      this.history[0]!.copy(point);
      this.sideVec[0]!.copy(side);
    }

    if (this.history.length < 2 || this.activeAlpha < 0.008) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const clamped = Math.min(i, this.history.length - 1);
      const p = this.history[clamped]!;
      const s = this.sideVec[clamped]!;
      const t = 1 - i / (TRAIL_SEGMENTS - 1);
      const w = TRAIL_HALF_WIDTH * (0.25 + 0.75 * t);
      const v0 = i * 6;
      this.positions[v0] = p.x - s.x * w;
      this.positions[v0 + 1] = p.y - s.y * w;
      this.positions[v0 + 2] = p.z - s.z * w;
      this.positions[v0 + 3] = p.x + s.x * w;
      this.positions[v0 + 4] = p.y + s.y * w;
      this.positions[v0 + 5] = p.z + s.z * w;
      const a = t * t * this.activeAlpha;
      this.alphas[i * 2] = a;
      this.alphas[i * 2 + 1] = a;
    }
    this.mesh.geometry.attributes.position!.needsUpdate = true;
    this.mesh.geometry.attributes.alpha!.needsUpdate = true;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Multi-layer VFX system:
 * - 768 GPU-friendly additive particles (electric copper braid sparks, plasma exhaust, brake smoke, bursts)
 * - 3D dynamic twin speed ribbon trails per car (Boost, Slingshot, Apex Surge, Barge)
 * - 3D slipstream wind ribbons connecting a drafting car to the leader ahead
 */
export function createRaceVfx(scene: THREE.Scene) {
  const count = 768;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const fades = new Float32Array(count);
  const velocities = new Float32Array(count * 3);
  const gravities = new Float32Array(count);
  const life = new Float32Array(count);
  const duration = new Float32Array(count);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("size", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("fade", new THREE.BufferAttribute(fades, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { pixelRatio: { value: Math.min(devicePixelRatio, 1.75) } },
    vertexShader: `
      attribute vec3 color;
      attribute float size;
      attribute float fade;
      uniform float pixelRatio;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vColor = color;
        vFade = fade;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(size * 135.0 * pixelRatio / max(1.6, -p.z), 1.0, 20.0);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      varying float vFade;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float d = clamp(1.0 - r, 0.0, 1.0);
        if (d <= 0.002) discard;
        float glow = d * d * d * 0.88;
        gl_FragColor = vec4(vColor, glow * vFade);
      }`,
  });

  const particles = new THREE.Points(geometry, material);
  particles.frustumCulled = false;
  particles.renderOrder = 4;
  scene.add(particles);

  let cursor = 0;
  const point = new THREE.Vector3();
  const right = new THREE.Vector3();
  const tint = new THREE.Color();
  const trails = new Map<string, CarRibbonPair>();

  // Slipstream wind lines between drafting car and lead car (2 translucent arcs)
  const slipstreamLines = Array.from({ length: 2 }, () => {
    const segs = 12;
    const pos = new Float32Array(segs * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.LineBasicMaterial({
      color: 0x7beeff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const line = new THREE.Line(g, m);
    line.frustumCulled = false;
    line.renderOrder = 4;
    line.visible = false;
    scene.add(line);
    return { line, pos, mat: m, segs };
  });

  // Crackling 3D Tesla Lightning Bolts for telegraphed Rail Zaps (3 pooled jagged electric arcs)
  const zapBolts = Array.from({ length: 3 }, () => {
    const segs = 22;
    const pos = new Float32Array(segs * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.LineBasicMaterial({
      color: 0xd094ff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const line = new THREE.Line(g, m);
    line.frustumCulled = false;
    line.renderOrder = 5;
    line.visible = false;
    scene.add(line);
    return { line, pos, mat: m, segs, fromId: "", toId: "", ttl: 0, maxTtl: 0.42 };
  });

  function emit(
    at: THREE.Vector3,
    color: number,
    speed: number,
    size: number,
    seconds: number,
    gravity = 3.2,
    boostBrightness = 2.1,
    vxBias = 0,
    vyBias = 0.55,
    vzBias = 0,
  ) {
    const i = cursor++ % count;
    const k = i * 3;
    positions[k] = at.x;
    positions[k + 1] = at.y;
    positions[k + 2] = at.z;
    tint.setHex(color);
    colors[k] = tint.r * boostBrightness;
    colors[k + 1] = tint.g * boostBrightness;
    colors[k + 2] = tint.b * boostBrightness;
    velocities[k] = (Math.random() - 0.5) * speed + vxBias;
    velocities[k + 1] = Math.random() * speed * vyBias;
    velocities[k + 2] = (Math.random() - 0.5) * speed + vzBias;
    gravities[i] = gravity;
    life[i] = duration[i] = seconds;
    sizes[i] = size;
  }

  return {
    car(car: THREE.Group, state: CarState, seconds: number, reduced: boolean, braking = false, stuntKind?: string) {
      let pair = trails.get(state.id);
      if (pair === undefined) {
        pair = { left: new RibbonTrail(scene), right: new RibbonTrail(scene) };
        trails.set(state.id, pair);
      }

      const active = state.result === "racing" && state.crashRecoveryTicksRemaining === 0 && !state.ghost;
      const boosting = state.boostTicksRemaining > 0;
      const slingshotting = (state.slingshotTicks ?? 0) > 0;
      const apexSurging = (state.apexTicks ?? 0) > 0;
      const barging = (state.bargeTicks ?? 0) > 0;
      const airborne = (state.jumpTicks ?? 0) > 0;
      const laneLocked = (state.laneLockTicks ?? 0) > 0;
      const voltFull = (state.voltCharge ?? 0) >= 100;
      const sliding = !airborne && (state.deslotPressure > 0 || state.ordinaryContact !== null);
      const laneSnapping = !airborne && state.laneTransition !== null;
      const jumpHeight = airborne ? Math.sin(Math.min(1, Math.max(0, 1 - (state.jumpTicks ?? 0) / 17)) * Math.PI) * 1.38 : 0;

      // Update twin 3D light-streak ribbons from rear taillights/wingtips.
      // Suppress ribbons inside 360° loops and chasm gaps so straight chords never slice loop centers or tabletops!
      const suppressRibbon = stuntKind === "loop" || stuntKind === "gap" || (state.gapAirTicks ?? 0) > 0;
      const showTrails = !reduced && active && !suppressRibbon && !airborne && (boosting || slingshotting || apexSurging || barging || state.speed > state.profile.topSpeedPerSecond * 1.03);
      const trailColor = laneLocked ? 0xb77dff : barging ? 0xffd166 : boosting ? 0x52dcff : slingshotting ? 0x4df5c8 : apexSurging ? 0xffbf47 : 0xff7b42;
      right.set(1, 0, 0).applyQuaternion(car.quaternion);
      const halfLen = (car.userData.halfLen as number | undefined) ?? 1.18;
      if (seconds > 0) {
        point.set(-0.44, 0.28 + jumpHeight, -halfLen * 0.96).applyQuaternion(car.quaternion).add(car.position);
        pair.left.push(point, right, showTrails, trailColor, seconds);
        point.set(0.44, 0.28 + jumpHeight, -halfLen * 0.96).applyQuaternion(car.quaternion).add(car.position);
        pair.right.push(point, right, showTrails, trailColor, seconds);
      }

      if (reduced || !active) {
        car.userData.exhaustCarry = 0;
        car.userData.braidCarry = 0;
        return;
      }

      // Plasma exhaust plumes (Boost / Slingshot / Apex Exit / Barge)
      if (boosting || slingshotting || apexSurging) {
        const rate = barging ? 95 : boosting ? 72 : slingshotting ? 56 : 44;
        let carry = ((car.userData.exhaustCarry as number | undefined) ?? 0) + seconds * rate;
        while (carry >= 1) {
          carry -= 1;
          const side = Math.random() > 0.5 ? 0.24 : -0.24;
          point.set(side + (Math.random() - 0.5) * 0.16, 0.25, -halfLen - 0.08)
            .applyQuaternion(car.quaternion).add(car.position);
          const color = barging
            ? (Math.random() > 0.4 ? 0xffe484 : 0xff8d2e)
            : boosting
              ? (Math.random() > 0.45 ? 0x55d8ff : 0xffc66e)
              : slingshotting
                ? (Math.random() > 0.45 ? 0x56f5cb : 0x7ae6ff)
                : (Math.random() > 0.45 ? 0xffcf59 : 0xfff0b8);
          emit(point, color, 1.4, boosting ? 0.24 : 0.19, 0.28, 0.4, 2.3);
        }
        car.userData.exhaustCarry = carry;
      } else {
        car.userData.exhaustCarry = 0;
      }

      // Copper-braid electric arc sparks + corner tire skid smoke + Rail Zap / Volt sparks
      if (sliding || laneSnapping || laneLocked || voltFull || (!airborne && braking && state.speed > 7)) {
        const sparkRate = sliding ? 52 : laneLocked ? 38 : laneSnapping ? 34 : voltFull ? 20 : 18;
        let carry = ((car.userData.braidCarry as number | undefined) ?? 0) + seconds * sparkRate;
        while (carry >= 1) {
          carry -= 1;
          if (laneLocked) {
            point.set((Math.random() - 0.5) * 0.9, 0.35 + jumpHeight, (Math.random() - 0.5) * halfLen)
              .applyQuaternion(car.quaternion).add(car.position);
            emit(point, Math.random() > 0.4 ? 0xb77dff : 0x72e6ff, 3.2, 0.11, 0.24, 1.5, 2.3);
          } else if (sliding || laneSnapping) {
            // Electric blue-white + molten-gold sparks kicking off the front slot pickup braids
            point.set((Math.random() - 0.5) * 0.26, 0.06, halfLen * 0.45)
              .applyQuaternion(car.quaternion).add(car.position);
            const sparkColor = Math.random() > 0.38 ? 0xffba49 : 0x8beeff;
            emit(point, sparkColor, sliding ? 4.4 : 2.8, 0.085, 0.34, 6.2, 2.5);
          } else if (voltFull && !airborne) {
            point.set((Math.random() - 0.5) * 0.34, 0.08, halfLen * 0.4)
              .applyQuaternion(car.quaternion).add(car.position);
            emit(point, Math.random() > 0.4 ? 0xffd84d : 0xd696ff, 2.4, 0.08, 0.22, 2.2, 2.2);
          }
          if ((sliding || (!airborne && braking)) && Math.random() > 0.55) {
            // Subtle warm tire smoke off rear wheels
            point.set((Math.random() > 0.5 ? 0.44 : -0.44), 0.1, -halfLen * 0.65)
              .applyQuaternion(car.quaternion).add(car.position);
            emit(point, 0x8c9aa6, 1.3, 0.26, 0.36, -0.6, 0.65);
          }
        }
        car.userData.braidCarry = carry;
      } else {
        car.userData.braidCarry = 0;
      }
    },

    slipstream(
      localCar: CarState | undefined,
      cars: readonly CarState[],
      meshes: ReadonlyMap<string, THREE.Group>,
      track: Track,
      elapsedSeconds: number,
      reduced: boolean,
    ) {
      if (reduced || localCar === undefined || !localCar.drafting || localCar.crashRecoveryTicksRemaining > 0) {
        for (const item of slipstreamLines) item.line.visible = false;
        return;
      }
      // Suppress straight world-space slipstream wind chords inside 360° loops/corkscrews so lines never cut across loop interiors!
      const localStunt = stuntAt(track, localCar.progress);
      if (localStunt?.stunt.kind === "loop" || localStunt?.stunt.kind === "corkscrew") {
        for (const item of slipstreamLines) item.line.visible = false;
        return;
      }
      const trackLength = track.length;
      // Find the nearest leading car ahead in the same lane
      let leadCar: CarState | undefined;
      let bestGap = Infinity;
      for (const other of cars) {
        if (other.id === localCar.id || other.lane !== localCar.lane || other.result !== "racing" || other.ghost || other.crashRecoveryTicksRemaining > 0) continue;
        const gap = ((other.progress - localCar.progress) % trackLength + trackLength) % trackLength;
        if (gap > 1.5 && gap <= 10 && gap < bestGap) { bestGap = gap; leadCar = other; }
      }
      const leadStunt = leadCar !== undefined ? stuntAt(track, leadCar.progress) : null;
      if (leadStunt?.stunt.kind === "loop" || leadStunt?.stunt.kind === "corkscrew") {
        for (const item of slipstreamLines) item.line.visible = false;
        return;
      }
      const trailMesh = meshes.get(localCar.id);
      const leadMesh = leadCar === undefined ? undefined : meshes.get(leadCar.id);
      if (trailMesh === undefined || leadMesh === undefined) {
        for (const item of slipstreamLines) item.line.visible = false;
        return;
      }
      const charge = localCar.draftCharge ?? 0.35;
      const colorHex = charge >= 0.4 ? 0x56f5cb : 0x70dcff;
      for (let idx = 0; idx < slipstreamLines.length; idx++) {
        const item = slipstreamLines[idx]!;
        const sideSign = idx === 0 ? -0.48 : 0.48;
        const start = new THREE.Vector3(sideSign, 0.46, -1.15).applyQuaternion(leadMesh.quaternion).add(leadMesh.position);
        const end = new THREE.Vector3(sideSign * 0.72, 0.4, 1.05).applyQuaternion(trailMesh.quaternion).add(trailMesh.position);
        for (let s = 0; s < item.segs; s++) {
          const t = s / (item.segs - 1);
          const x = THREE.MathUtils.lerp(start.x, end.x, t);
          const y = THREE.MathUtils.lerp(start.y, end.y, t) + Math.sin(t * Math.PI * 2 - elapsedSeconds * 16 + idx * 2.1) * 0.08 * Math.sin(t * Math.PI);
          const z = THREE.MathUtils.lerp(start.z, end.z, t);
          item.pos[s * 3] = x;
          item.pos[s * 3 + 1] = y;
          item.pos[s * 3 + 2] = z;
        }
        item.line.geometry.attributes.position!.needsUpdate = true;
        item.mat.color.setHex(colorHex);
        item.mat.opacity = 0.25 + charge * 0.55;
        item.line.visible = true;
      }
    },

    pruneCars(activeIds: ReadonlySet<string>) {
      for (const [id, pair] of trails) {
        if (activeIds.has(id)) continue;
        pair.left.dispose(scene);
        pair.right.dispose(scene);
        trails.delete(id);
      }
    },

    clearTrails() {
      for (const pair of trails.values()) {
        pair.left.dispose(scene);
        pair.right.dispose(scene);
      }
      trails.clear();
      for (const item of slipstreamLines) item.line.visible = false;
      for (const bolt of zapBolts) { bolt.ttl = 0; bolt.line.visible = false; }
    },

    /** Fires a crackling 3D Tesla lightning bolt arcing along the rails from attacker to target. */
    fireZapBolt(fromId: string, toId: string, reduced: boolean) {
      if (reduced) return;
      const slot = zapBolts.find((b) => b.ttl <= 0) ?? zapBolts[0]!;
      slot.fromId = fromId;
      slot.toId = toId;
      slot.ttl = slot.maxTtl;
      slot.line.visible = true;
    },

    updateZapBolts(meshes: ReadonlyMap<string, THREE.Group>, seconds: number, elapsedSeconds: number) {
      for (const bolt of zapBolts) {
        if (bolt.ttl <= 0) { bolt.line.visible = false; continue; }
        bolt.ttl = Math.max(0, bolt.ttl - seconds);
        const fromMesh = meshes.get(bolt.fromId);
        const toMesh = meshes.get(bolt.toId);
        if (fromMesh === undefined || toMesh === undefined || bolt.ttl <= 0) {
          bolt.line.visible = false;
          continue;
        }
        const progress = 1 - bolt.ttl / bolt.maxTtl;
        const headFrac = Math.min(1, progress * 1.35);
        for (let s = 0; s < bolt.segs; s++) {
          const u = (s / (bolt.segs - 1)) * headFrac;
          const jitter = Math.sin(u * Math.PI) * 0.42;
          const x = THREE.MathUtils.lerp(fromMesh.position.x, toMesh.position.x, u)
            + Math.sin(s * 3.7 + elapsedSeconds * 65) * jitter;
          const y = THREE.MathUtils.lerp(fromMesh.position.y + 0.35, toMesh.position.y + 0.35, u)
            + Math.abs(Math.cos(s * 4.3 - elapsedSeconds * 58)) * jitter * 0.7;
          const z = THREE.MathUtils.lerp(fromMesh.position.z, toMesh.position.z, u)
            + Math.cos(s * 2.9 + elapsedSeconds * 70) * jitter;
          bolt.pos[s * 3] = x;
          bolt.pos[s * 3 + 1] = y;
          bolt.pos[s * 3 + 2] = z;
        }
        bolt.line.geometry.attributes.position!.needsUpdate = true;
        bolt.mat.color.setHex(progress > 0.65 ? 0xffe478 : 0xc588ff);
        bolt.mat.opacity = Math.min(1, (bolt.ttl / bolt.maxTtl) * 1.4);
        bolt.line.visible = true;
      }
    },

    /** Emits molten sparks and smoke off a tumbling wrecked car or magnetic slot bounce. */
    wreckSparks(at: THREE.Vector3, heavy: boolean, reduced: boolean) {
      if (reduced) return;
      const n = heavy ? 28 : 6;
      for (let i = 0; i < n; i++) {
        emit(
          at,
          i % 4 === 0 ? 0xffffff : i % 3 === 0 ? 0xff622e : 0xffbe42,
          heavy ? 7.6 : 4.2,
          heavy ? 0.14 : 0.09,
          0.32 + Math.random() * 0.32,
          6.8,
          2.6,
        );
      }
      if (heavy) {
        for (let s = 0; s < 8; s++) {
          emit(at, 0x9aa6b2, 2.4, 0.34, 0.55, -0.9, 0.75);
        }
      }
    },

    burst(source: THREE.Object3D, effect: VisualEffect, reduced: boolean) {
      if (reduced || effect === "ring" || effect === "banner") return;
      const impact = ["sparks", "impact", "hazard-hit", "bump", "side-barge"].includes(effect);
      const countBurst = impact ? 48 : effect === "stunt-bonus" || effect === "launch-boost" || effect === "shield-deflect" || effect === "lane-locked" || effect === "zap-fired" ? 36 : 24;
      const color = impact
        ? (effect === "side-barge" ? 0xffbd42 : 0xff7b2e)
        : effect === "shield-pop" || effect === "shield-deflect" || effect === "jump" || effect === "zap-dodged"
          ? 0x5ae2ff
          : effect === "lane-locked" || effect === "zap-fired"
            ? 0xc88cff
            : effect === "slingshot" || effect === "strip-boost"
              ? 0x52f7cb
              : effect === "stunt-bonus" || effect === "apex-exit" || effect === "launch-boost"
                ? 0xffd84d
                : 0x7ceeff;
      for (let i = 0; i < countBurst; i++) {
        point.copy(source.position);
        point.y += 0.35;
        emit(
          point,
          i % 3 === 0 ? 0xffffff : color,
          impact ? 6.8 : 4.2,
          impact ? 0.12 : 0.2,
          0.38 + Math.random() * 0.34,
          impact ? 5.2 : 1.8,
          2.4,
        );
      }
    },

    update(seconds: number) {
      for (let i = 0; i < count; i++) {
        if (life[i]! <= 0) {
          fades[i] = 0;
          continue;
        }
        life[i] = Math.max(0, life[i]! - seconds);
        const k = i * 3;
        positions[k] = positions[k]! + velocities[k]! * seconds;
        positions[k + 1] = positions[k + 1]! + velocities[k + 1]! * seconds;
        positions[k + 2] = positions[k + 2]! + velocities[k + 2]! * seconds;
        velocities[k + 1] = velocities[k + 1]! - seconds * gravities[i]!;
        fades[i] = life[i]! / duration[i]!;
      }
      geometry.attributes.position!.needsUpdate = true;
      geometry.attributes.color!.needsUpdate = true;
      geometry.attributes.size!.needsUpdate = true;
      geometry.attributes.fade!.needsUpdate = true;
    },
  };
}

function chevronBoardTexture(turnRight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#102334";
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = "#ff912b";
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 88, 256, 8);
  ctx.strokeStyle = "#ffe8b0";
  ctx.lineWidth = 14;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const cx of [52, 128, 204]) {
    ctx.beginPath();
    if (turnRight) {
      ctx.moveTo(cx - 18, 22);
      ctx.lineTo(cx + 16, 48);
      ctx.lineTo(cx - 18, 74);
    } else {
      ctx.moveTo(cx + 18, 22);
      ctx.lineTo(cx - 16, 48);
      ctx.lineTo(cx + 18, 74);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Places miniature illuminated corner-approach chevron boards along the outside edge of every authored corner. */
export function buildTrackCornerMarkers(track: Track): THREE.Group {
  const group = new THREE.Group();
  group.name = "track-corner-markers";
  const corners = track.corners ?? [];
  if (corners.length === 0) return group;

  const leftTex = chevronBoardTexture(false);
  const rightTex = chevronBoardTexture(true);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x263442, roughness: 0.5, metalness: 0.4 });
  const backingMat = new THREE.MeshStandardMaterial({ color: 0x0e1d2b, roughness: 0.6 });

  for (const corner of corners) {
    const span = ((corner.toProgress - corner.fromProgress) % track.length + track.length) % track.length;
    const entryPose: TrackPose = sampleTrackPose(track, corner.fromProgress, 1.5);
    const midPose: TrackPose = sampleTrackPose(track, corner.fromProgress + Math.min(20, span * 0.35), 1.5);
    const headingDelta = Math.atan2(Math.sin(midPose.heading - entryPose.heading), Math.cos(midPose.heading - entryPose.heading));
    const turnRight = headingDelta < 0;
    // Place boards along the outside edge so they frame the turn naturally
    const outerLane = turnRight ? -PROVISIONAL_PRESENTATION.roadEdgeLaneMargin - 0.65 : 3 + PROVISIONAL_PRESENTATION.roadEdgeLaneMargin + 0.65;
    const faceMat = new THREE.MeshStandardMaterial({
      map: turnRight ? rightTex : leftTex,
      emissive: new THREE.Color(0xff9933),
      emissiveMap: turnRight ? rightTex : leftTex,
      emissiveIntensity: 0.45,
      roughness: 0.42,
    });

    const boardCount = Math.max(2, Math.min(4, Math.round(span / 26)));
    for (let i = 0; i < boardCount; i++) {
      const progress = corner.fromProgress + span * ((i + 0.25) / (boardCount + 0.2));
      const pose = sampleTrackPose(track, progress, outerLane);
      const sign = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.05, 0.14), postMat);
      post.position.y = 0.52;
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.58, 0.12), backingMat);
      board.position.y = 1.04;
      // Front face aims back along the approaching lane (-Z in car-forward track frame)
      const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.52), faceMat);
      frontFace.position.set(0, 1.04, -0.068);
      frontFace.rotation.y = Math.PI;
      const backFace = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.52), faceMat);
      backFace.position.set(0, 1.04, 0.068);
      sign.add(post, board, frontFace, backFace);
      // Angle the board inward toward oncoming cars so the chevrons read clearly on approach
      placeOnSurface(sign, pose, 0, turnRight ? -0.45 : 0.45);
      group.add(sign);
    }
  }
  return group;
}

function stripTexture(kind: TrackStripKind): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);
  if (kind === "boost") {
    // Glowing cyan/amber overdrive chevrons pointing forward (+V)
    ctx.fillStyle = "rgba(38, 224, 255, 0.16)";
    ctx.fillRect(10, 0, 108, 128);
    ctx.fillStyle = "#48ebff";
    ctx.fillRect(10, 0, 6, 128);
    ctx.fillRect(112, 0, 6, 128);
    ctx.strokeStyle = "#70f5ff";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const y of [44, 108]) {
      ctx.beginPath();
      ctx.moveTo(28, y + 18);
      ctx.lineTo(64, y - 16);
      ctx.lineTo(100, y + 18);
      ctx.stroke();
    }
    ctx.strokeStyle = "#fff4bd";
    ctx.lineWidth = 5;
    for (const y of [44, 108]) {
      ctx.beginPath();
      ctx.moveTo(34, y + 14);
      ctx.lineTo(64, y - 12);
      ctx.lineTo(94, y + 14);
      ctx.stroke();
    }
  } else if (kind === "magnet") {
    // Emerald magnetic corner-grip rail coils
    ctx.fillStyle = "rgba(48, 240, 165, 0.14)";
    ctx.fillRect(14, 0, 100, 128);
    ctx.fillStyle = "#3df2a8";
    ctx.fillRect(16, 0, 8, 128);
    ctx.fillRect(104, 0, 8, 128);
    ctx.strokeStyle = "#8affd1";
    ctx.lineWidth = 7;
    for (let y = 16; y < 128; y += 32) {
      ctx.beginPath();
      ctx.moveTo(28, y);
      ctx.lineTo(100, y);
      ctx.stroke();
    }
  } else {
    // Electric gold/violet Volt power-charger zigzag rail
    ctx.fillStyle = "rgba(255, 212, 74, 0.16)";
    ctx.fillRect(14, 0, 100, 128);
    ctx.fillStyle = "#ffd64a";
    ctx.fillRect(16, 0, 7, 128);
    ctx.fillRect(105, 0, 7, 128);
    ctx.strokeStyle = "#ffe67a";
    ctx.lineWidth = 9;
    ctx.lineJoin = "miter";
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(42, 34);
    ctx.lineTo(86, 64);
    ctx.lineTo(42, 96);
    ctx.lineTo(64, 128);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Renders GrooveRider-inspired electrified lane strips conforming cleanly to banked track geometry. */
export function buildTrackStrips(track: Track): {
  readonly group: THREE.Group;
  update(elapsedSeconds: number, reducedMotion: boolean): void;
} {
  const group = new THREE.Group();
  group.name = "track-electrified-strips";
  const strips = stripsForTrack(track);
  if (strips.length === 0) return { group, update: () => undefined };

  const textures: Record<TrackStripKind, THREE.CanvasTexture> = {
    boost: stripTexture("boost"),
    magnet: stripTexture("magnet"),
    volt: stripTexture("volt"),
  };
  const materials: Record<TrackStripKind, THREE.MeshBasicMaterial> = {
    boost: new THREE.MeshBasicMaterial({
      map: textures.boost, transparent: true, opacity: 0.92,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
    magnet: new THREE.MeshBasicMaterial({
      map: textures.magnet, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
    volt: new THREE.MeshBasicMaterial({
      map: textures.volt, transparent: true, opacity: 0.88,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
  };

  const halfLane = PROVISIONAL_PRESENTATION.laneSpacing * 0.42;
  const surfaceLift = PROVISIONAL_PRESENTATION.trackSurfaceY + 0.024;
  for (const strip of strips) {
    const span = ((strip.toProgress - strip.fromProgress) % track.length + track.length) % track.length;
    const segments = Math.max(8, Math.ceil(span / 1.5));
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const uvs = new Float32Array((segments + 1) * 2 * 2);
    const indices: number[] = [];
    const tileRepeats = Math.max(2, span / 3.4);

    for (let s = 0; s <= segments; s++) {
      const frac = s / segments;
      const p = strip.fromProgress + span * frac;
      const leftPose = sampleTrackPose(track, p, strip.lane - halfLane / PROVISIONAL_PRESENTATION.laneSpacing);
      const rightPose = sampleTrackPose(track, p, strip.lane + halfLane / PROVISIONAL_PRESENTATION.laneSpacing);
      const lp = surfaceOffset(leftPose, surfaceLift);
      const rp = surfaceOffset(rightPose, surfaceLift);
      const k = s * 6;
      positions[k] = lp.x; positions[k + 1] = lp.y; positions[k + 2] = lp.z;
      positions[k + 3] = rp.x; positions[k + 4] = rp.y; positions[k + 5] = rp.z;
      const u = s * 4;
      uvs[u] = 0; uvs[u + 1] = frac * tileRepeats;
      uvs[u + 2] = 1; uvs[u + 3] = frac * tileRepeats;
      if (s < segments) {
        const a = s * 2, b = a + 1, c = a + 2, d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, materials[strip.kind]);
    mesh.name = `strip-${strip.id}`;
    mesh.renderOrder = 2;
    group.add(mesh);
  }

  return {
    group,
    update(elapsedSeconds: number, reducedMotion: boolean) {
      if (reducedMotion) return;
      textures.boost.offset.y = -(elapsedSeconds * 1.9) % 1;
      textures.magnet.offset.y = -(elapsedSeconds * 0.75) % 1;
      textures.volt.offset.y = -(elapsedSeconds * 1.35) % 1;
      materials.boost.opacity = 0.8 + 0.16 * Math.sin(elapsedSeconds * 7.5);
      materials.volt.opacity = 0.76 + 0.18 * Math.sin(elapsedSeconds * 9.5);
    },
  };
}
