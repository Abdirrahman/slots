import * as THREE from "three";
import {
  PROVISIONAL_PRESENTATION,
  chaseCameraPose,
  sampleTrackPose,
  type CameraPose,
  type TrackPose,
} from "./presentation";
import type { CarState, Track } from "./race";
import { stuntAt, stuntsForTrack } from "./track-stunts";
import { surfaceOffset } from "./track-view";

export interface CameraRigInput {
  readonly camera: THREE.PerspectiveCamera;
  readonly scene: THREE.Scene;
  readonly track: Track;
  readonly stageId: string;
  readonly followedPose: TrackPose;
  readonly followedCar: CarState | undefined;
  readonly carWorldPos: THREE.Vector3 | null;
  readonly wreckPos: THREE.Vector3 | null;
  readonly aheadPose: TrackPose;
  readonly cameraMode: number;
  readonly isResults: boolean;
  readonly frameSeconds: number;
  readonly frameAt: number;
  readonly cameraImpulse: number;
  readonly reducedMotion: boolean;
}

interface OccludedMatState {
  readonly material: THREE.MeshStandardMaterial;
  readonly origTransparent: boolean;
  readonly origOpacity: number;
}

/**
 * Computes an unobstructed driving-surface-side rear-3/4 camera pose for 360° helical corkscrews:
 * stays strictly on the +frame.up side of the twisting ribbon so the track underside NEVER blocks the car!
 */
export function computeCorkscrewCameraPose(
  pose: TrackPose,
  focusTarget: THREE.Vector3,
): { readonly position: THREE.Vector3; readonly lookAt: THREE.Vector3; readonly up: THREE.Vector3 } {
  const f = pose.frame;
  const surfFwd = f !== undefined
    ? new THREE.Vector3(...f.forward).normalize()
    : new THREE.Vector3(Math.sin(pose.heading), 0, Math.cos(pose.heading));
  const surfUp = f !== undefined
    ? new THREE.Vector3(...f.up).normalize()
    : new THREE.Vector3(0, 1, 0);
  const position = focusTarget.clone()
    .addScaledVector(surfFwd, -4.4)
    .addScaledVector(surfUp, 2.15);
  const lookAt = focusTarget.clone()
    .addScaledVector(surfFwd, 7.6)
    .addScaledVector(surfUp, 0.45);
  return { position, lookAt, up: surfUp };
}

/**
 * Dynamic arcade camera rig + automatic line-of-sight occlusion fader:
 * - Pre-blends ahead of 360° loops (broadside panorama) and helical corkscrews (unobstructed surface-side chase).
 * - Elevates to a high 3/4 open-abyss angle over chasm jumps so ramps clear the lower frustum.
 * - Dynamically tracks off-rail tumbling wrecks with >= 6.5u lens clearance before sweeping back onto the slot.
 * - Fades any room wall/furniture/gantry intersecting the camera-to-car sightline.
 */
export class RaceCameraRig {
  private cameraPose: CameraPose | null = null;
  private smoothBankRoll = 0;
  private smoothBoostPullback = 0;
  private victoryOrbitSeconds = 0;
  private stuntBlend = 0;
  private activeStuntCamKind: "loop" | "corkscrew" | null = null;
  private smoothGapBlend = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly rayDir = new THREE.Vector3();
  private readonly occluded = new Map<THREE.Mesh, OccludedMatState>();
  private readonly occluderCache = new WeakMap<THREE.Scene, THREE.Mesh[]>();

  reset(): void {
    this.cameraPose = null;
    this.smoothBankRoll = 0;
    this.smoothBoostPullback = 0;
    this.stuntBlend = 0;
    this.activeStuntCamKind = null;
    this.smoothGapBlend = 0;
    this.restoreOccluded();
  }

  /** True while a broadside stunt camera (360° vertical loop or open-abyss chasm jump) is blended in. */
  isStuntCameraActive(): boolean {
    return (this.stuntBlend > 0.22 && this.activeStuntCamKind === "loop") || this.smoothGapBlend > 0.25;
  }

  /** Hero garage showcase camera angled cleanly away from start gantry, lifting the car above the garage cards! */
  updateGarageCamera(
    camera: THREE.PerspectiveCamera,
    track: Track,
    canvasWidth: number,
    canvasHeight: number,
    cinematicSeconds: number,
    reducedMotion: boolean,
  ): void {
    this.restoreOccluded();
    camera.up.set(0, 1, 0);
    // Sample preview car at progress 20 angled away from the start/finish gantry so zero black posts cut the backdrop!
    const pose = sampleTrackPose(track, 20, 1);
    const orbit = reducedMotion ? 0 : Math.sin(cinematicSeconds * 0.22) * 0.16;
    const angle = pose.heading - 0.56 + orbit;
    camera.fov = 40;
    camera.position.set(
      pose.x + Math.sin(angle) * 4.75,
      pose.y + 1.48,
      pose.z + Math.cos(angle) * 4.75,
    );
    camera.lookAt(pose.x, pose.y + 0.38, pose.z);
    if (canvasWidth > 760) {
      // Positive Y offset moves the car cleanly UP on screen so it sits completely above the garage grid!
      camera.setViewOffset(canvasWidth, canvasHeight, -canvasWidth * 0.14, canvasHeight * 0.11, canvasWidth, canvasHeight);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  }

  updateRaceCamera(input: CameraRigInput): void {
    const {
      camera, scene, track, stageId, followedPose, followedCar, carWorldPos, wreckPos,
      aheadPose, cameraMode, isResults, frameSeconds, frameAt, cameraImpulse, reducedMotion,
    } = input;

    camera.clearViewOffset();
    const boosting = (followedCar?.boostTicksRemaining ?? 0) > 0;
    const slingshotting = (followedCar?.slingshotTicks ?? 0) > 0;
    const apexSurging = (followedCar?.apexTicks ?? 0) > 0;
    const surging = slingshotting || apexSurging;
    const topRatio = (followedCar?.speed ?? 0) / Math.max(1, followedCar?.profile.topSpeedPerSecond ?? 18);

    // Victory orbit on official results
    if (isResults && !reducedMotion) {
      this.restoreOccluded();
      this.victoryOrbitSeconds += frameSeconds;
      const orbitAngle = followedPose.heading + 0.5 + this.victoryOrbitSeconds * 0.42;
      camera.up.set(0, 1, 0);
      camera.fov = THREE.MathUtils.lerp(camera.fov, 46, 1 - Math.exp(-5 * frameSeconds));
      camera.updateProjectionMatrix();
      camera.position.set(
        followedPose.x + Math.sin(orbitAngle) * 6.2,
        followedPose.y + 2.2,
        followedPose.z + Math.cos(orbitAngle) * 6.2,
      );
      camera.lookAt(followedPose.x, followedPose.y + 0.45, followedPose.z);
      return;
    }

    this.victoryOrbitSeconds = 0;
    this.cameraPose = chaseCameraPose(followedPose, this.cameraPose, frameSeconds, cameraImpulse, reducedMotion);

    // Check if inside OR approaching a 360° vertical loop (24u lead) or helical corkscrew (8u lead)!
    const activeStuntKind = followedPose.stuntKind;
    const inInvertedStunt = activeStuntKind === "loop" || activeStuntKind === "corkscrew";
    let approachingStunt: "loop" | "corkscrew" | null = inInvertedStunt ? activeStuntKind : null;
    if (approachingStunt === null && followedCar !== undefined) {
      for (const s of stuntsForTrack(track)) {
        if (s.kind !== "loop" && s.kind !== "corkscrew") continue;
        const dist = ((s.fromProgress - followedCar.progress) % track.length + track.length) % track.length;
        const lead = s.kind === "loop" ? 24 : 8;
        if (dist > 0 && dist < lead) { approachingStunt = s.kind; break; }
      }
    }
    const wantStuntCam = approachingStunt !== null && cameraMode !== 2 && followedPose.frame !== undefined;
    if (approachingStunt !== null) this.activeStuntCamKind = approachingStunt;
    this.stuntBlend = THREE.MathUtils.lerp(
      this.stuntBlend,
      wantStuntCam ? 1 : 0,
      reducedMotion ? 1 : 1 - Math.exp(-(wantStuntCam ? 10.5 : 5.5) * frameSeconds),
    );
    if (this.stuntBlend <= 0.04) this.activeStuntCamKind = null;

    // Continuous GrooveRider speed FOV: 58° rest -> 72° cruise -> 84° Boost/Loop!
    const dynamicCruiseFov = reducedMotion ? 58 : THREE.MathUtils.clamp(58 + topRatio * 14, 58, 74);
    const baseFov = cameraMode === 0
      ? dynamicCruiseFov
      : cameraMode === 1
        ? (reducedMotion ? 66 : THREE.MathUtils.clamp(68 + topRatio * 12, 68, 80))
        : cameraMode === 2
          ? 76
          : 52;
    const surgeFovBonus = reducedMotion || cameraMode === 3
      ? 0
      : (boosting ? 9.5 : inInvertedStunt ? 6.5 : slingshotting ? 5.5 : apexSurging ? 3.5 : 0);
    const targetFov = THREE.MathUtils.clamp(baseFov + surgeFovBonus, 48, 86);
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8.5 * frameSeconds));
      camera.updateProjectionMatrix();
    }

    const deslotShake = !reducedMotion && (followedCar?.deslotPressure ?? 0) > 0.05
      ? Math.min(0.13, (followedCar!.deslotPressure / 0.45) * 0.13)
      : 0;
    const shake = reducedMotion
      ? 0
      : (Math.max(0, camera.fov - PROVISIONAL_PRESENTATION.cameraFovAtRest)
        / (PROVISIONAL_PRESENTATION.cameraFovAtBoost - PROVISIONAL_PRESENTATION.cameraFovAtRest))
        * PROVISIONAL_PRESENTATION.cameraShake * 0.5
        + cameraImpulse * 0.24
        + deslotShake;

    const targetPullback = reducedMotion ? 0 : boosting ? 0.55 : surging ? 0.28 : 0;
    this.smoothBoostPullback = THREE.MathUtils.lerp(this.smoothBoostPullback, targetPullback, 1 - Math.exp(-7 * frameSeconds));

    const focusTarget = carWorldPos ?? new THREE.Vector3(followedPose.x, followedPose.y + 0.4, followedPose.z);

    // 1) Dynamic Wreck-Tracking Camera: follow tumbling solid die-cast car across tabletop/floor!
    if (wreckPos !== null && !reducedMotion && cameraMode !== 2) {
      camera.up.set(0, 1, 0);
      const fwdX = Math.sin(followedPose.heading);
      const fwdZ = Math.cos(followedPose.heading);
      const desired = new THREE.Vector3(
        THREE.MathUtils.lerp(followedPose.x, wreckPos.x, 0.55) - fwdX * 6.2 + Math.sin(frameAt / 28) * shake,
        Math.max(2.2, Math.max(followedPose.y, wreckPos.y) + 2.8),
        THREE.MathUtils.lerp(followedPose.z, wreckPos.z, 0.55) - fwdZ * 6.2 + Math.cos(frameAt / 31) * shake,
      );
      camera.position.lerp(desired, 1 - Math.exp(-7 * frameSeconds));
      // Keep minimum 6.5u clearance from flying wrecked car so it never clips into the camera lens!
      const camDelta = camera.position.clone().sub(wreckPos);
      if (camDelta.length() < 6.5) {
        if (camDelta.lengthSq() < 0.01) camDelta.set(-fwdX, 0.45, -fwdZ);
        camDelta.normalize().multiplyScalar(6.5);
        camera.position.copy(wreckPos).add(camDelta);
        camera.position.y = Math.max(camera.position.y, 2.2);
      }
      camera.lookAt(wreckPos.x, wreckPos.y + 0.25, wreckPos.z);
      this.updateOcclusion(scene, camera.position, wreckPos);
      return;
    }

    // 2) Unobstructed 360° Vertical Loop Broadside Panorama & Driving-Surface-Side 360° Corkscrew Barrel-Roll Chase!
    if (this.stuntBlend > 0.04 && cameraMode !== 2 && followedPose.frame !== undefined) {
      const stuntPos = new THREE.Vector3();
      const stuntLook = new THREE.Vector3();
      const targetCamUp = new THREE.Vector3(0, 1, 0);

      if (this.activeStuntCamKind === "corkscrew") {
        // Driving-surface-side (+frame.up) rear-3/4 chase: 0 occluded frames — all 4 lanes & player stay crystal clear!
        const cork = computeCorkscrewCameraPose(followedPose, focusTarget);
        stuntPos.copy(cork.position);
        stuntLook.copy(cork.lookAt);
        targetCamUp.lerp(cork.up, this.stuntBlend).normalize();
      } else {
        // Open ~15° forward-oblique loop panorama out in open room space: uses the true orthogonal entry axis so
        // the camera ALWAYS looks straight into the open glowing loop interior (zero outer-wall occlusion) while
        // keeping all 4 lanes cleanly separated in 2D screen space!
        const loopStunt = (followedCar !== undefined ? stuntAt(track, followedCar.progress, "loop")?.stunt : null)
          ?? stuntsForTrack(track).find((s) => s.kind === "loop")
          ?? null;
        const pStart = loopStunt !== null ? sampleTrackPose(track, loopStunt.fromProgress, 1.5) : followedPose;
        const pEnd = loopStunt !== null ? sampleTrackPose(track, loopStunt.toProgress, 1.5) : followedPose;
        const pMid = loopStunt !== null
          ? sampleTrackPose(track, (loopStunt.fromProgress + loopStunt.toProgress) * 0.5, 1.5)
          : followedPose;
        const loopAxisFwd = new THREE.Vector3(Math.sin(pStart.heading), 0, Math.cos(pStart.heading));
        if (loopAxisFwd.lengthSq() < 0.01) loopAxisFwd.set(1, 0, 0);
        loopAxisFwd.normalize();
        const loopAxisSide = new THREE.Vector3(loopAxisFwd.z, 0, -loopAxisFwd.x).normalize();
        const anchorX = (pStart.x + pEnd.x) * 0.5;
        const anchorZ = (pStart.z + pEnd.z) * 0.5;
        const anchorY = (pStart.y + pMid.y) * 0.5;
        const toCenterDot = -anchorX * loopAxisSide.x - anchorZ * loopAxisSide.z;
        const sideSign = toCenterDot >= 0 ? 1 : -1;
        stuntPos.set(
          anchorX + loopAxisSide.x * sideSign * 14.8 + loopAxisFwd.x * 3.8,
          THREE.MathUtils.clamp(anchorY + 1.4 + focusTarget.y * 0.14, 5.2, 10.6),
          anchorZ + loopAxisSide.z * sideSign * 14.8 + loopAxisFwd.z * 3.8,
        );
        stuntLook.set(
          THREE.MathUtils.lerp(anchorX, focusTarget.x, 0.35),
          THREE.MathUtils.lerp(anchorY + 0.6, focusTarget.y + 0.3, 0.45),
          THREE.MathUtils.lerp(anchorZ, focusTarget.z, 0.35),
        );
      }

      // Compute standard chase pose to smoothly cross-blend via stuntBlend!
      const stdPos = new THREE.Vector3(
        followedPose.x - Math.sin(followedPose.heading) * (3.9 + this.smoothBoostPullback * 0.7),
        followedPose.y + 1.62,
        followedPose.z - Math.cos(followedPose.heading) * (3.9 + this.smoothBoostPullback * 0.7),
      );
      const stdLook = new THREE.Vector3(aheadPose.x, aheadPose.y + 0.58, aheadPose.z);
      const finalPos = stdPos.lerp(stuntPos, this.stuntBlend);
      const finalLook = stdLook.lerp(stuntLook, this.stuntBlend);

      camera.up.copy(targetCamUp);
      camera.position.lerp(finalPos, reducedMotion ? 1 : 1 - Math.exp(-13 * frameSeconds));
      camera.lookAt(finalLook);
      this.updateOcclusion(scene, camera.position, focusTarget);
      return;
    }

    // 3) Standard Racing Cameras (Arcade Hero Chase, Bumper, Bonnet, Wide Diorama)
    const targetBank = reducedMotion || cameraMode === 3 ? 0 : THREE.MathUtils.clamp(-followedPose.bank * 0.42, -0.14, 0.14);
    this.smoothBankRoll = THREE.MathUtils.lerp(this.smoothBankRoll, targetBank, 1 - Math.exp(-6 * frameSeconds));
    camera.up.set(Math.sin(this.smoothBankRoll), Math.cos(this.smoothBankRoll), 0);

    let activeGapStunt = followedCar !== undefined ? stuntAt(track, followedCar.progress, "gap")?.stunt ?? null : null;
    if (activeGapStunt === null && followedCar !== undefined) {
      for (const s of stuntsForTrack(track)) {
        if (s.kind !== "gap") continue;
        const dist = ((s.fromProgress - followedCar.progress) % track.length + track.length) % track.length;
        if (dist > 0 && dist < 5.5) { activeGapStunt = s; break; }
      }
    }
    const nearGap = activeGapStunt !== null || activeStuntKind === "gap" || (followedCar?.gapAirTicks ?? 0) > 0;
    this.smoothGapBlend = THREE.MathUtils.lerp(
      this.smoothGapBlend,
      nearGap ? 1 : 0,
      reducedMotion ? 1 : 1 - Math.exp(-(nearGap ? 11 : 6.5) * frameSeconds),
    );

    if (cameraMode === 0) {
      // Mode 0 (DEFAULT): Punchy low Arcade Hero Chase; sweeps to a midpoint open-abyss broadside view across chasm jumps
      // so BOTH the takeoff edge AND landing deck, the open drop-off below, and ALL soaring cars stay cleanly framed!
      const fwdX = Math.sin(followedPose.heading);
      const fwdZ = Math.cos(followedPose.heading);
      const chaseDist = 3.9 + this.smoothBoostPullback * 0.7;
      const stdPos = new THREE.Vector3(
        followedPose.x - fwdX * chaseDist + Math.sin(frameAt / 37) * shake,
        followedPose.y + 1.62 + Math.sin(frameAt / 29) * shake,
        followedPose.z - fwdZ * chaseDist + Math.cos(frameAt / 41) * shake,
      );
      const stdLook = new THREE.Vector3(aheadPose.x, aheadPose.y + 0.58, aheadPose.z);

      if (this.smoothGapBlend > 0.02) {
        const gapRef = activeGapStunt ?? stuntsForTrack(track).find((s) => s.kind === "gap") ?? null;
        if (gapRef !== null) {
          const pLaunch = sampleTrackPose(track, gapRef.fromProgress, 1.5);
          const pLand = sampleTrackPose(track, gapRef.toProgress, 1.5);
          const gapMid = new THREE.Vector3(
            (pLaunch.x + pLand.x) * 0.5,
            (pLaunch.y + pLand.y) * 0.5,
            (pLaunch.z + pLand.z) * 0.5,
          );
          const gapDir = new THREE.Vector3(pLand.x - pLaunch.x, 0, pLand.z - pLaunch.z);
          if (gapDir.lengthSq() < 0.01) gapDir.set(fwdX, 0, fwdZ);
          gapDir.normalize();
          const gapSide = new THREE.Vector3(gapDir.z, 0, -gapDir.x).normalize();
          const toInterior = -gapMid.x * gapSide.x - gapMid.z * gapSide.z;
          const sideSign = toInterior >= 0 ? 1 : -1;
          // Oblique ~32° midpoint chasm camera: frames BOTH takeoff & landing edges while separating adjacent airborne lanes in 2D!
          const gapPos = new THREE.Vector3(
            gapMid.x + gapSide.x * sideSign * 11.4 - gapDir.x * 6.8,
            gapMid.y + 4.9,
            gapMid.z + gapSide.z * sideSign * 11.4 - gapDir.z * 6.8,
          );
          // Clamp minimum distance from the followed car so no car ever looms oversized or clips the frame edge!
          const toCam = gapPos.clone().sub(focusTarget);
          if (toCam.length() < 10.0) {
            toCam.normalize().multiplyScalar(10.0);
            gapPos.copy(focusTarget).add(toCam);
          }
          const gapLook = new THREE.Vector3(
            THREE.MathUtils.lerp(gapMid.x, focusTarget.x, 0.22),
            gapMid.y - 0.55,
            THREE.MathUtils.lerp(gapMid.z, focusTarget.z, 0.22),
          );
          stdPos.lerp(gapPos, this.smoothGapBlend);
          stdLook.lerp(gapLook, this.smoothGapBlend);
        }
      }
      camera.position.lerp(stdPos, reducedMotion ? 1 : 1 - Math.exp(-13 * frameSeconds));
      camera.lookAt(stdLook);
    } else if (cameraMode === 1) {
      // Mode 1: Ultra-low Bumper asphalt-skimming speed cam
      const fwdX = Math.sin(followedPose.heading);
      const fwdZ = Math.cos(followedPose.heading);
      const dist = 2.4 + this.smoothBoostPullback * 0.45;
      const desiredPos = new THREE.Vector3(
        followedPose.x - fwdX * dist + Math.sin(frameAt / 31) * shake,
        followedPose.y + 0.96 + Math.sin(frameAt / 25) * shake,
        followedPose.z - fwdZ * dist + Math.cos(frameAt / 37) * shake,
      );
      camera.position.lerp(desiredPos, reducedMotion ? 1 : 1 - Math.exp(-15 * frameSeconds));
      camera.lookAt(aheadPose.x, aheadPose.y + 0.48, aheadPose.z);
    } else if (cameraMode === 2) {
      // Mode 2: Bonnet cockpit cam tracking jump + chasm flight + loop/corkscrew orientation
      const jumpTicks = followedCar?.jumpTicks ?? 0;
      const jumpLift = jumpTicks > 0 ? Math.sin(Math.min(1, Math.max(0, 1 - jumpTicks / 17)) * Math.PI) * 1.38 : 0;
      const gapInfo = followedCar !== undefined ? stuntAt(track, followedCar.progress, "gap") : null;
      const gapLift = gapInfo === null ? 0 : Math.sin(gapInfo.fraction * Math.PI) * (gapInfo.stunt.peakLift ?? 2.65);
      if (followedPose.frame !== undefined) {
        camera.up.set(...followedPose.frame.up);
        const nose = surfaceOffset(followedPose, 0.86 + jumpLift + gapLift);
        camera.position.set(
          nose.x + followedPose.frame.forward[0] * 0.55,
          nose.y + followedPose.frame.forward[1] * 0.55,
          nose.z + followedPose.frame.forward[2] * 0.55,
        );
        camera.lookAt(
          nose.x + followedPose.frame.forward[0] * 12,
          nose.y + followedPose.frame.forward[1] * 12,
          nose.z + followedPose.frame.forward[2] * 12,
        );
      } else {
        camera.position.copy(surfaceOffset(followedPose, 0.86 + jumpLift + gapLift));
        camera.position.x += Math.sin(followedPose.heading) * 0.55;
        camera.position.z += Math.cos(followedPose.heading) * 0.55;
        camera.lookAt(aheadPose.x, aheadPose.y + 0.65, aheadPose.z);
      }
      this.restoreOccluded();
      return;
    } else {
      // Mode 3: Wide broadcast diorama cam
      const amount = reducedMotion ? 1 : 1 - Math.exp(-5 * frameSeconds);
      const underTable = stageId === "dining-table-run" && followedPose.z > 4 && followedPose.z < 36 && Math.abs(followedPose.x) < 30;
      const wideHeight = underTable ? 4.4 : 8.2;
      const wideBack = underTable ? 7.4 : 11;
      camera.position.lerp(new THREE.Vector3(
        followedPose.x - Math.sin(followedPose.heading) * wideBack,
        followedPose.y + wideHeight,
        followedPose.z - Math.cos(followedPose.heading) * wideBack,
      ), amount);
      camera.lookAt(followedPose.x + Math.sin(followedPose.heading) * 4, followedPose.y + 0.35, followedPose.z + Math.cos(followedPose.heading) * 4);
    }

    this.updateOcclusion(scene, camera.position, focusTarget);
  }

  /** Collects static architectural prop meshes AND start-gantry pillars once per scene for fast sightline fading. */
  private getOccluders(scene: THREE.Scene): THREE.Mesh[] {
    let cached = this.occluderCache.get(scene);
    if (cached !== undefined) return cached;
    cached = [];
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
            cached!.push(obj);
          }
        });
      } else if (child.name === "track") {
        const gantry = child.getObjectByName("start-gantry");
        gantry?.traverse((obj) => {
          if (obj instanceof THREE.Mesh && (obj.material instanceof THREE.MeshStandardMaterial || obj.material instanceof THREE.MeshPhysicalMaterial)) {
            cached!.push(obj);
          }
        });
      }
    }
    this.occluderCache.set(scene, cached);
    return cached;
  }

  private updateOcclusion(scene: THREE.Scene, camPos: THREE.Vector3, targetPos: THREE.Vector3): void {
    const occluders = this.getOccluders(scene);
    const currentlyHit = new Set<THREE.Mesh>();
    // 3-ray bundle (car center, slightly below car for foreground props like sneakers/walls, slightly right/left)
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
      this.raycaster.near = 0.15;
      this.raycaster.far = Math.max(0.4, dist - 0.9);
      const hits = this.raycaster.intersectObjects(occluders, false);
      for (const hit of hits) {
        const mesh = hit.object;
        if (!(mesh instanceof THREE.Mesh)) continue;
        if (!(mesh.material instanceof THREE.MeshStandardMaterial || mesh.material instanceof THREE.MeshPhysicalMaterial)) continue;
        currentlyHit.add(mesh);
        if (!this.occluded.has(mesh)) {
          const mat = mesh.material.clone();
          this.occluded.set(mesh, { material: mesh.material, origTransparent: mesh.material.transparent, origOpacity: mesh.material.opacity });
          mat.transparent = true;
          mat.opacity = 0.04;
          mat.depthWrite = false;
          mesh.material = mat;
        }
      }
    }

    for (const [mesh, saved] of [...this.occluded.entries()]) {
      if (currentlyHit.has(mesh)) continue;
      const cloned = mesh.material;
      mesh.material = saved.material;
      if (cloned !== saved.material && cloned instanceof THREE.Material) cloned.dispose();
      this.occluded.delete(mesh);
    }
  }

  private restoreOccluded(): void {
    for (const [mesh, saved] of this.occluded) {
      const cloned = mesh.material;
      mesh.material = saved.material;
      if (cloned !== saved.material && cloned instanceof THREE.Material) cloned.dispose();
    }
    this.occluded.clear();
  }
}
