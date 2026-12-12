import * as THREE from "three";
import type { CrashCause } from "./race";
import type { TrackPose } from "./presentation";
import { TRACK_SURFACES } from "./stunt-tracks";
import { surfaceOffset } from "./track-view";

const FIXED_STEP = 1 / 60;
const RETURN_TICKS = 10;

export interface WreckTrajectory {
  readonly carId: string;
  readonly cause: CrashCause;
  readonly trackId: string;
  readonly startedAt: number;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly angularVelocity: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  accumulator: number;
  bounced: number;
  returnFrom: THREE.Vector3 | null;
  returnQuatFrom: THREE.Quaternion | null;
}

/**
 * Presentation-only, framerate-independent fixed-step (60 Hz) ballistic off-rail slot-car wreck physics.
 * - Uses pre-crash speed & full 3D orthonormal orientation (even when crashing upside-down in a 360° loop!).
 * - Collides against actual bounded household furniture AABBs + real room floor (cars flung off tables plummet 8u!).
 * - Smoothly returns via a continuous curved magnetic lift-and-drop arc back onto the slot pin during the final 10 ticks.
 */
export class CrashWreckManager {
  private readonly wrecks = new Map<string, WreckTrajectory>();

  trigger(
    carId: string,
    cause: CrashCause,
    pose: TrackPose,
    preCrashSpeed: number,
    nowSeconds: number,
    seed: number,
    trackId = "dining-loop-gp",
  ): void {
    const startPos = surfaceOffset(pose, 0.25);
    const forward = pose.frame !== undefined
      ? new THREE.Vector3(...pose.frame.forward)
      : new THREE.Vector3(Math.sin(pose.heading), Math.sin(pose.pitch), Math.cos(pose.heading)).normalize();
    const left = pose.frame !== undefined
      ? new THREE.Vector3(...pose.frame.left)
      : new THREE.Vector3(Math.cos(pose.heading), 0, -Math.sin(pose.heading)).normalize();
    const up = pose.frame !== undefined
      ? new THREE.Vector3(...pose.frame.up)
      : new THREE.Vector3(0, 1, 0);

    const rng = deterministicPair(seed);
    const outwardSign = pose.lanePosition >= 1.5 ? -1 : 1;
    const launchSpeed = Math.max(6, preCrashSpeed);
    const velocity = new THREE.Vector3();

    if (cause === "deslot") {
      // Guide pin rips free: high-voltage speed launches far across the tabletop / off the edge!
      velocity.addScaledVector(forward, launchSpeed * 0.78);
      velocity.addScaledVector(left, outwardSign * (6.2 + launchSpeed * 0.22 + rng[0] * 3.4));
      velocity.addScaledVector(up, 4.2 + rng[1] * 2.4);
    } else if (cause === "hazard" || cause === "boosted_impact") {
      velocity.addScaledVector(forward, launchSpeed * 0.52);
      velocity.addScaledVector(left, (rng[0] - 0.5) * 12);
      velocity.addScaledVector(up, 8.6 + rng[1] * 3.4);
    } else {
      velocity.addScaledVector(forward, -Math.max(3.5, launchSpeed * 0.25));
      velocity.addScaledVector(left, outwardSign * (5.5 + rng[0] * 3.2));
      velocity.addScaledVector(up, 6.4 + rng[1] * 2.2);
    }

    const angularVelocity = new THREE.Vector3(
      (cause === "hazard" ? 13 : 8.5) * (rng[0] > 0.5 ? 1 : -1),
      (cause === "deslot" ? 14 : 9.5) * outwardSign,
      (cause === "boosted_impact" ? 15 : 9) * (rng[1] > 0.5 ? 1 : -1),
    );

    const quaternion = new THREE.Quaternion();
    if (pose.frame !== undefined) {
      const basis = new THREE.Matrix4().makeBasis(left.clone(), up.clone(), forward.clone());
      quaternion.setFromRotationMatrix(basis);
    } else {
      quaternion.setFromEuler(new THREE.Euler(-pose.pitch, pose.heading, -pose.bank, "YXZ"));
    }

    this.wrecks.set(carId, {
      carId,
      cause,
      trackId,
      startedAt: nowSeconds,
      position: startPos,
      velocity,
      angularVelocity,
      quaternion,
      accumulator: 0,
      bounced: 0,
      returnFrom: null,
      returnQuatFrom: null,
    });
  }

  has(carId: string): boolean {
    return this.wrecks.has(carId);
  }

  getPosition(carId: string): THREE.Vector3 | null {
    return this.wrecks.get(carId)?.position ?? null;
  }

  clear(carId: string): void {
    this.wrecks.delete(carId);
  }

  clearAll(): void {
    this.wrecks.clear();
  }

  /**
   * Advances framerate-independent fixed-step (60 Hz) ballistic wreck motion and poses `car`.
   * During the final 10 ticks of recovery, smoothly arcs from the resting wreck back onto the copper slot!
   */
  apply(
    carId: string,
    car: THREE.Group,
    respawnPose: TrackPose,
    recoveryTicksRemaining: number,
    dt: number,
    reducedMotion: boolean,
  ): { readonly justBounced: boolean; readonly reentering: boolean } {
    const wreck = this.wrecks.get(carId);
    if (wreck === undefined) return { justBounced: false, reentering: false };

    if (recoveryTicksRemaining <= 0) {
      this.wrecks.delete(carId);
      return { justBounced: false, reentering: false };
    }

    const targetPos = surfaceOffset(respawnPose, 0.02);
    const targetQuat = new THREE.Quaternion();
    if (respawnPose.frame !== undefined) {
      const basis = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(...respawnPose.frame.left),
        new THREE.Vector3(...respawnPose.frame.up),
        new THREE.Vector3(...respawnPose.frame.forward),
      );
      targetQuat.setFromRotationMatrix(basis);
    } else {
      targetQuat.setFromEuler(new THREE.Euler(-respawnPose.pitch, respawnPose.heading, -respawnPose.bank, "YXZ"));
    }

    // Final 10 ticks (~0.33s): continuous magnetic lift-and-drop curve reaching EXACTLY t=1.0 (0.000u error!) on tick 1!
    if (recoveryTicksRemaining <= RETURN_TICKS) {
      if (wreck.returnFrom === null) {
        wreck.returnFrom = wreck.position.clone();
        wreck.returnQuatFrom = wreck.quaternion.clone();
      }
      const rawT = Math.min(1, Math.max(0, (RETURN_TICKS - (recoveryTicksRemaining - 1)) / RETURN_TICKS));
      const ease = rawT * rawT * (3 - 2 * rawT);
      const liftArc = Math.sin(rawT * Math.PI) * 2.8;
      car.position.lerpVectors(wreck.returnFrom, targetPos, ease);
      car.position.y += liftArc;
      car.quaternion.slerpQuaternions(wreck.returnQuatFrom!, targetQuat, ease);
      wreck.position.copy(car.position);
      return { justBounced: false, reentering: true };
    }

    if (reducedMotion) {
      car.position.copy(targetPos);
      car.position.y += 0.12;
      car.quaternion.copy(targetQuat);
      return { justBounced: false, reentering: false };
    }

    // Fixed-step 60 Hz ballistic integration (30 Hz and 144 Hz produce identical trajectories!)
    wreck.accumulator = Math.min(0.2, wreck.accumulator + Math.max(0, dt));
    let justBounced = false;
    const surfaces = TRACK_SURFACES[wreck.trackId] ?? [];
    const spinQuat = new THREE.Quaternion();
    const spinEuler = new THREE.Euler();

    while (wreck.accumulator >= FIXED_STEP - 1e-7) {
      wreck.accumulator = Math.max(0, wreck.accumulator - FIXED_STEP);
      const prevY = wreck.position.y;
      wreck.velocity.y += -26 * FIXED_STEP;
      wreck.position.addScaledVector(wreck.velocity, FIXED_STEP);

      spinEuler.set(
        wreck.angularVelocity.x * FIXED_STEP,
        wreck.angularVelocity.y * FIXED_STEP,
        wreck.angularVelocity.z * FIXED_STEP,
      );
      spinQuat.setFromEuler(spinEuler);
      wreck.quaternion.premultiply(spinQuat).normalize();

      // Determine active supporting plane under current (x, z): bounded furniture top or room floor!
      let supportY = 0.28;
      for (const box of surfaces) {
        if (wreck.position.x >= box.minX && wreck.position.x <= box.maxX
          && wreck.position.z >= box.minZ && wreck.position.z <= box.maxZ
          && prevY >= box.topY - 0.15) {
          supportY = Math.max(supportY, box.topY + 0.26);
        }
      }

      if (wreck.position.y < supportY) {
        wreck.position.y = supportY;
        if (Math.abs(wreck.velocity.y) > 1.8) {
          wreck.velocity.y = Math.abs(wreck.velocity.y) * 0.44;
          wreck.velocity.x *= 0.72;
          wreck.velocity.z *= 0.72;
          wreck.angularVelocity.multiplyScalar(0.68);
          wreck.bounced += 1;
          justBounced = true;
        } else {
          wreck.velocity.y = 0;
          const damp = Math.exp(-4.5 * FIXED_STEP);
          wreck.velocity.x *= damp;
          wreck.velocity.z *= damp;
          wreck.angularVelocity.multiplyScalar(Math.exp(-5 * FIXED_STEP));
        }
      }
    }

    car.position.copy(wreck.position);
    car.quaternion.copy(wreck.quaternion);
    return { justBounced, reentering: false };
  }
}

function deterministicPair(seed: number): readonly [number, number] {
  const s1 = (Math.imul(seed ^ 0x9e3779b9, 1_664_525) + 1_013_904_223) >>> 0;
  const s2 = (Math.imul(s1, 1_664_525) + 1_013_904_223) >>> 0;
  return [s1 / 0xffff_ffff, s2 / 0xffff_ffff];
}
