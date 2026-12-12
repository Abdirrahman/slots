import * as THREE from "three";
import { sampleTrackPose, type TrackPose } from "./presentation";
import type { CarState, Track } from "./race";
import { stuntAt, stuntsForTrack } from "./track-stunts";
import { surfaceOffset } from "./track-view";

interface Occluders {
  props: THREE.Mesh[];
  signals: THREE.Mesh[];
  bridge: THREE.Box3;
}

export interface CameraRigInput {
  readonly camera: THREE.PerspectiveCamera;
  readonly scene: THREE.Scene;
  readonly track: Track;
  readonly stageId?: string;
  readonly followedPose: TrackPose;
  readonly followedCar: CarState | undefined;
  readonly displaySpeed?: number;
  readonly carWorldPos?: THREE.Vector3 | null;
  readonly wreckPos: THREE.Vector3 | null;
  /** Interpolated position used to draw the car, including the lap seam. */
  readonly progress: number;
  readonly cameraMode: number;
  readonly isResults: boolean;
  readonly frameSeconds: number;
  readonly frameAt?: number;
  readonly cameraImpulse: number;
  readonly reducedMotion: boolean;
}

function normal(pose: TrackPose): THREE.Vector3 {
  return pose.frame
    ? new THREE.Vector3(...pose.frame.up)
    : new THREE.Vector3(Math.sin(pose.bank) * Math.cos(pose.heading), Math.cos(pose.bank), -Math.sin(pose.bank) * Math.sin(pose.heading));
}

/** Stay on the driving side of the track even as the road rolls through 180 degrees. */
export function computeCorkscrewCameraPose(
  pose: TrackPose,
  focusTarget: THREE.Vector3,
): { readonly position: THREE.Vector3; readonly lookAt: THREE.Vector3; readonly up: THREE.Vector3 } {
  const forward = pose.frame
    ? new THREE.Vector3(...pose.frame.forward)
    : new THREE.Vector3(Math.sin(pose.heading), 0, Math.cos(pose.heading));
  const up = normal(pose);
  const position = focusTarget.clone().addScaledVector(forward, -4.4).addScaledVector(up, 2.15);
  const lookAt = focusTarget.clone().addScaledVector(forward, 7.6).addScaledVector(up, 0.45);
  return { position, lookAt, up };
}

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Keep rivals visible right in front of or beside the hood in Bonnet view, while clearing lens-crowding cars in chase/broadside. */
export function isRivalVisibleFromCamera(
  cameraPos: THREE.Vector3,
  rivalPos: THREE.Vector3,
  isBroadside: boolean,
  isBonnet: boolean,
): boolean {
  if (isBonnet && !isBroadside) return true;
  const minDistance = isBroadside ? 4.6 : 2.35;
  return rivalPos.distanceTo(cameraPos) >= minDistance;
}

/** Project a world-space point above the car into clamped viewport percentages, returning null if behind the camera. */
export function projectLoopMarker(
  camera: THREE.PerspectiveCamera,
  focusWorld: THREE.Vector3,
  heightOffset = 0.92,
): { readonly leftPct: number; readonly topPct: number } | null {
  const centerNdc = focusWorld.clone().project(camera);
  const aboveNdc = focusWorld.clone().addScaledVector(camera.up, heightOffset).project(camera);
  if (centerNdc.z > 1 || aboveNdc.z > 1) return null;
  return {
    leftPct: clamp((aboveNdc.x * 0.5 + 0.5) * 100, 6, 94),
    topPct: clamp((-aboveNdc.y * 0.5 + 0.5) * 100, 11, 86),
  };
}

/** Dampen camera response in rail coordinates. Never lag behind the moving car in world space. */
export class RaceCameraRig {
  private lane: number | null = null;
  private speed = 0;
  private surge = 0;
  private victoryOrbitSeconds = 0;
  private recoverySeconds = 0;
  private readonly crashAttitude = new THREE.Quaternion();
  private overview = false;
  private broadside = false;
  private bearing: number | null = null;
  private pitch = 0;
  private lastProgress = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly rayDir = new THREE.Vector3();
  private readonly bridgeHit = new THREE.Vector3();
  private readonly occluded = new Map<THREE.Mesh, THREE.Material>();
  private readonly occluderCache = new WeakMap<THREE.Scene, Occluders>();

  reset(): void {
    this.lane = null;
    this.bearing = null;
    this.speed = 0;
    this.surge = 0;
    this.victoryOrbitSeconds = 0;
    this.recoverySeconds = 0;
    this.overview = false;
    this.broadside = false;
    this.restoreOccluded();
  }

  isStuntCameraActive(): boolean {
    return this.overview;
  }

  isBroadside(): boolean {
    return this.broadside;
  }

  updateRaceCamera(input: CameraRigInput): void {
    const {
      camera, scene, track, followedCar, wreckPos,
      cameraMode, isResults, frameSeconds, reducedMotion,
    } = input;
    const dt = clamp(frameSeconds, 0, 0.1);
    if (dt === 0 && this.lane !== null) return;
    const first = this.lane === null;
    // A stalled car may be returned to a point before the stunt. Frame that
    // landing throughout recovery so resuming control never starts a camera pan.
    const recovering = wreckPos !== null && followedCar !== undefined;
    const progress = recovering ? followedCar.respawnProgress : input.progress;
    const followedPose = recovering
      ? sampleTrackPose(track, progress, input.followedPose.lanePosition)
      : input.followedPose;
    if (recovering && this.recoverySeconds === 0) this.crashAttitude.copy(camera.quaternion);
    this.recoverySeconds = recovering ? this.recoverySeconds + dt : 0;
    this.lane = lerp(this.lane ?? followedPose.lanePosition, followedPose.lanePosition, 1 - Math.exp(-11 * dt));
    const speed = (input.displaySpeed ?? followedCar?.speed ?? 0) / Math.max(1, followedCar?.profile.topSpeedPerSecond ?? 18);
    const surge = (followedCar?.boostTicksRemaining ?? 0) > 0 ? 1
      : (followedCar?.slingshotTicks ?? 0) > 0 || (followedCar?.apexTicks ?? 0) > 0 ? 0.5 : 0;
    this.speed = lerp(this.speed, clamp(speed, 0, 1.1), first ? 1 : 1 - Math.exp(-6 * dt));
    this.surge = lerp(this.surge, surge, first ? 1 : 1 - Math.exp(-(surge > this.surge ? 12 : 5) * dt));
    const bumper = cameraMode === 1;
    const bonnet = cameraMode === 2;
    const wide = cameraMode === 3;
    const portrait = bonnet ? 0 : smoothstep(1 - camera.aspect, 0, 0.55);
    const fov = wide ? 54 : bonnet ? 76 : bumper ? 69 : 58;
    const widening = reducedMotion || cameraMode > 1 ? 0 : this.speed * 7 + this.surge * 6;
    this.victoryOrbitSeconds = isResults && !reducedMotion ? this.victoryOrbitSeconds + dt : 0;
    camera.fov = this.victoryOrbitSeconds > 0 ? 46 : fov + widening + portrait * 8;
    this.overview = false;
    this.broadside = false;
    if (this.victoryOrbitSeconds > 0) {
      camera.updateProjectionMatrix();
      const angle = followedPose.heading + 0.5 + this.victoryOrbitSeconds * 0.42;
      camera.up.set(0, 1, 0);
      camera.position.set(followedPose.x + Math.sin(angle) * 6.2, followedPose.y + 2.2, followedPose.z + Math.cos(angle) * 6.2);
      camera.lookAt(followedPose.x, followedPose.y + 0.45, followedPose.z);
      this.updateOcclusion(scene, camera.position, surfaceOffset(followedPose, 0.4));
      return;
    }

    const gap = stuntAt(track, progress, "gap");
    const lift = gap === null ? 0 : Math.sin(gap.fraction * Math.PI) * (gap.stunt.peakLift ?? 1.65);
    const lane = lerp(this.lane, 1.5, wide ? 0.55 : 0.14);

    // A chord straddling the car filters out tiny tangent changes from the sampled
    // road mesh. A little extra distance in front turns the view into each bend.
    const base = sampleTrackPose(track, progress, lane);
    const past = sampleTrackPose(track, progress - 4.5, 1.5);
    const future = sampleTrackPose(track, progress + 5.5, 1.5);
    const forward = new THREE.Vector3().subVectors(
      sampleTrackPose(track, progress + 5.5, lane),
      sampleTrackPose(track, progress - 4.5, lane),
    ).normalize();
    const pastNormal = normal(past);
    const nextNormal = normal(future);
    const curvature = 1 - pastNormal.dot(nextNormal);
    const bend = smoothstep(curvature, 0.35, 1.55);
    const crest = smoothstep(curvature, 0.75, 1.65);
    const up = normal(sampleTrackPose(track, progress, 1.5)).multiplyScalar(3).add(pastNormal).add(nextNormal).normalize();
    up.addScaledVector(forward, -up.dot(forward)).normalize();
    const focus = surfaceOffset(followedPose, 0.38 + lift);
    if (!reducedMotion && !wide && !bonnet) camera.fov += 10 * crest;
    camera.updateProjectionMatrix();
    camera.up.copy(up);
    if (bonnet && wreckPos === null && !reducedMotion) {
      const hop = Math.sin(Math.PI * clamp((followedCar?.jumpTicks ?? 0) / 17, 0, 1)) * 1.32;
      camera.position.copy(surfaceOffset(followedPose, 0.9 + Math.max(hop, lift))).addScaledVector(forward, 0.55);
      camera.lookAt(camera.position.clone().add(forward));
      this.restoreOccluded();
      return;
    }

    // Pull the lens inside the arc at the crest. A straight arm would put the
    // camera behind the underside of a tight loop, especially in the outside lane.
    const back = lerp(bumper ? 2.7 : wide ? 7.7 : 4.1, 2.64, bend) + portrait * 1.1 * (1 - bend);
    const height = lerp(bumper ? 1.24 : wide ? 4.2 : 2.12, 2.36, bend) + portrait * 0.4 * (1 - bend);
    const aim = surfaceOffset(sampleTrackPose(track, progress, this.lane), 0.36 + lift * 0.42);
    const impulse = reducedMotion ? 0 : clamp(input.cameraImpulse, 0, 0.4) * 0.35;
    const arm = up.clone().multiplyScalar(height + lift * 0.64 + impulse).addScaledVector(forward, -back);
    if (wide) {
      const roll = smoothstep(1 - up.y, 0.1, 1);
      arm.lerp(up.clone().multiplyScalar(2.8).addScaledVector(forward, -4.5), roll);
    }
    let rise = (wide ? 0.18 : 0.36) + 0.13 * crest - portrait * 0.16;

    if (reducedMotion || wide) {
      camera.up.set(0, 1, 0);
      for (const stunt of stuntsForTrack(track)) {
        if (stunt.kind !== "loop") continue;
        const lead = reducedMotion ? 30 : 20;
        const t = ((progress - stunt.fromProgress + lead + track.length) % track.length) - lead;
        const duration = stunt.toProgress - stunt.fromProgress;
        const blend = smoothstep(Math.min(t, duration - t), -lead, 0);
        if (!blend) continue;
        // A steady horizon for reduced motion. Move alongside the open side
        // of the loop, keeping the car in frame even during the transition.
        const entry = sampleTrackPose(track, stunt.fromProgress, 1.5);
        const side = new THREE.Vector3(Math.cos(entry.heading), 0, -Math.sin(entry.heading));
        if (side.dot(entry) > 0) side.negate();
        if (reducedMotion) {
          const fraction = t / duration;
          const along = new THREE.Vector3(Math.sin(entry.heading), 0, Math.cos(entry.heading));
          const yaw = (1.16 * smoothstep(fraction, -0.82, 0.20) + 0.80 * smoothstep(fraction, 0.26, 0.72))
            * (1 - smoothstep(fraction, 0.80, 1.70))
            + (1.5 - this.lane) * 0.26 * (1 - smoothstep(fraction, 0.20, 0.48));
          const pitch = 0.22 + 0.54 * Math.cos(clamp((fraction - 0.11) / 0.87, 0, 1) * Math.PI * 2);
          const range = lerp(3.9, 6.9, smoothstep(fraction, 0.16, 0.58) * (1 - smoothstep(fraction, 0.80, 1.68)));
          const offset = side.clone().multiplyScalar(Math.sin(yaw)).addScaledVector(along, -Math.cos(yaw));
          offset.multiplyScalar(Math.cos(pitch));
          offset.y = Math.sin(pitch);
          arm.lerp(offset.multiplyScalar(range).add(aim).sub(base), blend);
          rise *= 1 - blend;
          this.overview = blend > 0.4;
          this.broadside = fraction > 0.5 && blend > 0.99 && !recovering;
          break;
        }
        // The returning leg crosses the broadside sightline on entry.
        // Stay close to the slot until the car clears it, then swing out.
        const open = smoothstep(t / duration, 0.29, 0.60);
        const spectator = side.multiplyScalar(lerp(1.75, 8.5, open)).addScaledVector(up, lerp(2.65, 3.8, open))
          .addScaledVector(forward, -3.4 * (1 - open));
        arm.lerp(spectator, blend);
        rise *= 1 - blend;
        this.overview = blend > 0.4;
        this.broadside = open > 0.75 && blend > 0.99 && !recovering;
        break;
      }
    }

    camera.position.copy(arm).add(base);
    const tilt = Math.atan(Math.tan(camera.fov * Math.PI / 360) * rise);
    if (reducedMotion) {
      const offset = camera.position.clone().sub(aim);
      const desired = Math.atan2(offset.x, offset.z);
      const pitch = Math.atan2(offset.y, Math.hypot(offset.x, offset.z)) - tilt;
      const delta = desired - (this.bearing ?? desired);
      const pan = Math.atan2(Math.sin(delta), Math.cos(delta));
      const elevation = this.bearing === null ? 0 : pitch - this.pitch;
      const travel = Math.abs(progress - this.lastProgress);
      this.lastProgress = progress;
      const cap = Math.max(dt, Math.min(travel, track.length - travel) / 22) * 1.54;
      const ratio = cap / Math.max(cap, Math.hypot(pan, elevation));
      this.bearing = desired - pan * (1 - ratio);
      this.pitch = pitch - elevation * (1 - ratio);
      camera.position.setFromSphericalCoords(offset.length(), Math.PI / 2 - this.pitch - tilt, this.bearing).add(aim);
    } else this.bearing = null;
    camera.lookAt(aim);
    camera.rotateX(tilt);

    if (recovering && !reducedMotion) {
      // Rotate about the wreck, never cut across it. Ease into the landing
      // orientation while the car is in the air, before it snaps onto the rail.
      const align = smoothstep(this.recoverySeconds, 0, 0.8);
      const offset = camera.position.clone().sub(followedPose)
        .applyQuaternion(camera.quaternion.clone().invert());
      if (!first) camera.quaternion.slerp(this.crashAttitude, 1 - align);
      offset.z += Math.min(3, wreckPos.distanceTo(focus) * 0.4);
      camera.position.copy(wreckPos).add(offset.applyQuaternion(camera.quaternion));
      focus.copy(wreckPos);
    }
    this.updateOcclusion(scene, camera.position, focus);
  }

  /** Only static props and the signal gantry can be faded. Keep the road itself opaque. */
  private getOccluders(scene: THREE.Scene): Occluders {
    const cached = this.occluderCache.get(scene);
    if (cached !== undefined) return cached;
    const props: THREE.Mesh[] = [];
    const signals: THREE.Mesh[] = [];
    const bridge = new THREE.Box3();
    const roomNames = new Set([
      "dining-loop-room", "bedroom-stunt-room", "kitchen-blitz-room",
      "living-room-gp", "roof-garden-dusk", "workshop-enclosure-upgrade", "dining-enclosure-upgrade",
    ]);
    for (const child of scene.children) {
      if (roomNames.has(child.name)) {
        child.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (obj.geometry instanceof THREE.PlaneGeometry) return; // Keep floors/walls opaque
          if (obj.material instanceof THREE.MeshStandardMaterial || obj.material instanceof THREE.MeshPhysicalMaterial) {
            props.push(obj);
          }
        });
      } else if (child.name === "track") {
        const gantry = child.getObjectByName("start-gantry");
        const bar = gantry?.getObjectByName("signal-bridge");
        if (bar) {
          bridge.setFromObject(bar).expandByScalar(0.18);
          bar.traverse(obj => { if (obj instanceof THREE.Mesh) signals.push(obj); });
        }
        gantry?.traverse(obj => {
          if (obj instanceof THREE.Mesh && !signals.includes(obj)) props.push(obj);
        });
      }
    }
    const result = { props, signals, bridge };
    this.occluderCache.set(scene, result);
    return result;
  }

  private updateOcclusion(scene: THREE.Scene, camPos: THREE.Vector3, targetPos: THREE.Vector3): void {
    const { props, signals, bridge } = this.getOccluders(scene);
    const currentlyHit = new Set<THREE.Mesh>();
    // The wide camera passes through the lights. Fade the entire assembly
    // before the lens enters it, including parts behind the near plane.
    let hideBridge = bridge.distanceToPoint(camPos) < 2.5;
    // Probe the view toward the car and the foreground around it.
    const probes = [
      targetPos,
      new THREE.Vector3(targetPos.x, Math.max(0.5, targetPos.y - 1.1), targetPos.z),
      new THREE.Vector3(targetPos.x + 1.2, targetPos.y + 0.35, targetPos.z + 0.8),
    ];
    for (const probe of probes) {
      this.rayDir.subVectors(probe, camPos);
      const dist = this.rayDir.length();
      if (dist < 0.9) continue;
      this.rayDir.divideScalar(dist);
      this.raycaster.set(camPos, this.rayDir);
      this.raycaster.near = 0.05;
      this.raycaster.far = Math.max(0.4, dist - 0.9);
      for (const { object } of this.raycaster.intersectObjects(props, false)) {
        if (object instanceof THREE.Mesh) currentlyHit.add(object);
      }
      if (!hideBridge && signals.length && this.raycaster.ray.intersectBox(bridge, this.bridgeHit)) {
        hideBridge = this.bridgeHit.distanceTo(camPos) < dist;
      }
    }
    if (hideBridge) {
      for (const part of signals) currentlyHit.add(part);
    }
    for (const mesh of currentlyHit) {
      if (this.occluded.has(mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) continue;
      const mat = mesh.material.clone();
      this.occluded.set(mesh, mesh.material);
      mat.transparent = true;
      mat.opacity = 0.04;
      mat.depthWrite = false;
      mesh.material = mat;
    }

    for (const [mesh, saved] of [...this.occluded.entries()]) {
      if (currentlyHit.has(mesh)) continue;
      const cloned = mesh.material;
      if (cloned !== saved && cloned instanceof THREE.MeshStandardMaterial && saved instanceof THREE.MeshStandardMaterial) {
        saved.emissive.copy(cloned.emissive);
        saved.emissiveIntensity = cloned.emissiveIntensity;
      }
      mesh.material = saved;
      if (cloned !== saved && cloned instanceof THREE.Material) cloned.dispose();
      this.occluded.delete(mesh);
    }
  }

  private restoreOccluded(): void {
    for (const [mesh, saved] of this.occluded) {
      const cloned = mesh.material;
      mesh.material = saved;
      if (cloned !== saved && cloned instanceof THREE.Material) cloned.dispose();
    }
    this.occluded.clear();
  }
}
