import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { PLAYABLE_TRACKS } from "../src/authored-track";
import { isRivalVisibleFromCamera, projectLoopMarker, RaceCameraRig, type CameraRigInput } from "../src/camera-rig";
import { sampleTrackPose } from "../src/presentation";
import { createRace, PROVISIONAL_CAR_PROFILE, type LaneIndex, type Track } from "../src/race";
import { DINING_LOOP_TRACK, ROOF_GARDEN_TRACK } from "../src/stunt-tracks";
import { stuntAt, stuntsForTrack } from "../src/track-stunts";
import { buildTrackView, surfaceOffset } from "../src/track-view";

function racer(track: Track, lane: LaneIndex) {
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 230);
  const rig = new RaceCameraRig();
  const scene = new THREE.Scene();
  const car = createRace({
    track,
    configuration: { laps: 1 },
    cars: [{ id: "car", profile: PROVISIONAL_CAR_PROFILE, lane }],
  }).cars[0]!;
  const update = (progress: number, overrides: Partial<CameraRigInput> = {}) => {
    const followedPose = sampleTrackPose(track, progress, lane);
    rig.updateRaceCamera({
      camera, scene, track, stageId: track.id, followedPose, progress,
      followedCar: { ...car, progress, speed: 22 }, carWorldPos: surfaceOffset(followedPose, 0.02),
      wreckPos: null, cameraMode: 0, isResults: false, frameSeconds: 1 / 60,
      frameAt: 0, cameraImpulse: 0, reducedMotion: false, ...overrides,
    });
    camera.updateMatrixWorld();
    return followedPose;
  };
  return { rig, camera, car, update };
}

describe("moving race camera", () => {
  for (const fps of [30, 60, 120]) {
    test(`chase keeps the car and the approaching lane in view at ${fps} fps`, () => {
      // Move at race speed all the way through entry, inversion, exit and the lap seam.
      // Merely checking a fully settled camera at the midpoint misses the worst swings.
      const frameSeconds = 1 / fps;
      for (const { track } of PLAYABLE_TRACKS) {
        let maxTurn = 0;
        let maxTravel = 0;
        let maxOffset = 0;
        let maxAhead = 0;
        let minClearance = Infinity;
        for (const { index: lane } of track.lanes) {
          const { camera, update } = racer(track, lane);
          update(0, { frameSeconds });
          const position = camera.position.clone();
          const rotation = camera.quaternion.clone();
          for (let progress = 22 / fps; progress < track.length + 1; progress += 22 / fps) {
            const pose = update(progress, { frameSeconds });
            const gap = stuntAt(track, progress, "gap");
            const lift = gap ? 0.34 * (1 - gap.fraction) + Math.sin(gap.fraction * Math.PI) * gap.stunt.peakLift! : 0;
            const center = surfaceOffset(pose, 0.38 + lift);
            const projected = center.clone().project(camera);
            const ahead = surfaceOffset(sampleTrackPose(track, progress + 7, lane), 0.18).project(camera);
            maxOffset = Math.max(maxOffset, Math.abs(projected.x), Math.abs(projected.y), projected.z > 1 ? Infinity : 0);
            maxAhead = Math.max(maxAhead, Math.abs(ahead.x), Math.abs(ahead.y), ahead.z > 1 ? Infinity : 0);
            maxTurn = Math.max(maxTurn, rotation.angleTo(camera.quaternion) * fps);
            maxTravel = Math.max(maxTravel, position.distanceTo(camera.position) * fps);
            minClearance = Math.min(minClearance, camera.position.distanceTo(center));
            position.copy(camera.position);
            rotation.copy(camera.quaternion);
          }
        }
        expect(maxOffset).toBeLessThan(0.55);
        expect(maxAhead).toBeLessThan(1);
        expect(maxTurn).toBeLessThan(7.5);
        expect(maxTravel).toBeLessThan(37);
        expect(minClearance).toBeGreaterThan(3);
      }
    });
  }

  for (const { track } of PLAYABLE_TRACKS) {
    const loop = stuntsForTrack(track).find((s) => s.kind === "loop");
    if (!loop) continue;
    test(`${track.id} reduced-motion pan keeps the marker for the distant side view`, () => {
      for (const { index } of track.lanes) {
        const { rig, camera, update } = racer(track, index);
        const start = loop.fromProgress - 24;
        update(start, { reducedMotion: true });
        const rotation = camera.quaternion.clone();
        let maxTurn = 0;
        let marked = false;
        for (let p = start + 22 / 60; p < loop.toProgress + 24; p += 22 / 60) {
          const pose = update(p, { reducedMotion: true });
          maxTurn = Math.max(maxTurn, rotation.angleTo(camera.quaternion) * 60);
          rotation.copy(camera.quaternion);
          if (!rig.isBroadside()) continue;
          marked = true;
          const center = surfaceOffset(pose, 0.38);
          expect(camera.position.distanceTo(center)).toBeGreaterThan(6);
          const projected = center.project(camera);
          expect(Math.hypot(projected.x, projected.y)).toBeLessThan(0.05);
        }
        expect(marked).toBe(true);
        expect(maxTurn).toBeLessThan(1.6);
      }
    });

    test(`${track.id} chase, wide and reduced-motion sightlines clear the loop`, () => {
      const original = globalThis.document;
      const context = new Proxy({}, { get: () => () => undefined });
      const element = { getContext: () => context };
      const globals = globalThis as Record<string, unknown>;
      globals.document ??= { createElement: () => element };
      try {
        const ray = new THREE.Raycaster();
        const { group } = buildTrackView(track);
        group.updateMatrixWorld(true);
        const mid = (loop.fromProgress + loop.toProgress) / 2;
        const road = group.children.filter(obj => obj instanceof THREE.Mesh && !(obj instanceof THREE.InstancedMesh));
        for (const lane of [0, 1, 2, 3] as const) {
          for (const mode of [{ reducedMotion: true }, { cameraMode: 3 }]) {
            const { camera, update } = racer(track, lane);
            for (let p = loop.fromProgress - 2; p <= loop.toProgress + 2; p += 1) {
              const pose = update(p, mode);
              const delta = surfaceOffset(pose, 0.38).sub(camera.position);
              if (p <= loop.fromProgress + 12) expect(delta.length()).toBeGreaterThan(3.7);
              ray.far = delta.length() - 0.2;
              ray.near = camera.near;
              ray.set(camera.position, delta.normalize());
              expect(ray.intersectObjects(road, false).length).toBe(0);
            }
          }
        }
        for (const lane of [0, 1, 2, 3, "changing"] as const) {
          const { camera, update } = racer(track, lane === "changing" ? 2 : lane);
          for (let p = mid - 6; p <= mid + 6; p += 0.5) {
            const slot = lane === "changing" ? 2 + THREE.MathUtils.smoothstep(p - mid, -5, 0) : lane;
            const pose = update(p, { followedPose: sampleTrackPose(track, p, slot) });
            const delta = surfaceOffset(pose, 0.38).sub(camera.position);
            ray.far = delta.length() - 0.2;
            ray.near = camera.near;
            ray.set(camera.position, delta.normalize());
            expect(ray.intersectObject(group, true)).toHaveLength(0);
          }
        }
      } finally {
        if (original === undefined) delete globals.document;
      }
    });
  }

  test("wide portrait camera clears every signal and restores the bridge behind it", () => {
    const original = globalThis.document;
    const context = new Proxy({}, { get: () => () => undefined });
    const globals = globalThis as Record<string, unknown>;
    globals.document ??= { createElement: () => ({ getContext: () => context }) };
    try {
      const { group, startLights } = buildTrackView(ROOF_GARDEN_TRACK);
      const scene = new THREE.Scene();
      scene.add(group);
      scene.updateMatrixWorld();
      const { camera, update } = racer(ROOF_GARDEN_TRACK, 1);
      camera.aspect = 0.46;
      const originalLights = startLights.map(light => light.material);
      const ray = new THREE.Raycaster();
      const bar = group.getObjectByName("signal-bridge")!;
      const bounds = new THREE.Box3().setFromObject(bar);
      let passedThrough = false;
      for (let p = 0; p <= 23; p += 0.1) {
        const pose = update(p, { scene, cameraMode: 3, reducedMotion: true });
        const delta = surfaceOffset(pose, 0.38).sub(camera.position);
        ray.far = delta.length() - 0.2;
        ray.near = camera.near;
        ray.set(camera.position, delta.normalize());
        if (p === 0) startLights.forEach((light, i) => expect(light.material).toBe(originalLights[i]!));
        if (bounds.distanceToPoint(camera.position) > 2.4 && !ray.intersectObject(bar, true).length) continue;
        passedThrough = true;
        for (const light of startLights) {
          const mat = light.material as THREE.MeshStandardMaterial;
          expect(mat.opacity).toBeLessThan(0.1);
          // Simulate a phase color update while the gantry is faded; restored material must keep it immediately.
          mat.emissive.setHex(0x2ce06a);
          mat.emissiveIntensity = 1.9;
        }
      }
      expect(passedThrough).toBe(true);
      startLights.forEach((light, i) => {
        expect(light.material).toBe(originalLights[i]!);
        const mat = light.material as THREE.MeshStandardMaterial;
        expect(mat.emissive.getHex()).toBe(0x2ce06a);
        expect(mat.emissiveIntensity).toBeCloseTo(1.9);
      });
    } finally {
      if (original === undefined) delete globals.document;
    }
  });

  test("reduced motion holds a level horizon and constant lens even through a boosted loop", () => {
    const { camera, car, update } = racer(DINING_LOOP_TRACK, 0);
    for (let progress = 15; progress < 120; progress++) {
      const pose = update(progress, {
        reducedMotion: true, cameraImpulse: 0.3, followedCar: { ...car, progress, speed: 26, boostTicksRemaining: 5 },
      });
      const projected = surfaceOffset(pose, 0.4).project(camera);
      expect(camera.up.toArray()).toEqual([0, 1, 0]);
      expect(camera.fov).toBe(58);
      expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(0.55);
      expect(projected.z).toBeLessThan(1);
    }
  });

  test("a wreck blends back to the new rail before control returns and freezes on pause", () => {
    const { camera, car, update } = racer(DINING_LOOP_TRACK, 1);
    const from = surfaceOffset(update(67), 0.25);
    const landing = surfaceOffset(sampleTrackPose(DINING_LOOP_TRACK, 38, 1), 0.02);
    const wreckPos = from.clone();
    const rotation = camera.quaternion.clone();
    let maxTurn = 0;
    for (let tick = 36; tick > 0; tick--) {
      wreckPos.lerpVectors(from, landing, Math.min(1, (36 - tick) / 35));
      update(67, {
        wreckPos, frameSeconds: 1 / 30,
        followedCar: { ...car, progress: 67, respawnProgress: 38, crashRecoveryTicksRemaining: tick },
      });
      maxTurn = Math.max(maxTurn, rotation.angleTo(camera.quaternion));
      rotation.copy(camera.quaternion);
      const position = camera.position.clone();
      update(67, { frameSeconds: 0 });
      expect(camera.position.equals(position)).toBeTrue();
      expect(camera.quaternion.equals(rotation)).toBeTrue();
    }
    const last = camera.position.clone();
    update(38);
    expect(camera.position.distanceTo(last)).toBeLessThan(0.25);
    expect(rotation.angleTo(camera.quaternion)).toBeLessThan(0.1);
    expect(maxTurn).toBeLessThan(0.25);
  });

  test("closed track ribbons blend vertex normals seamlessly across the start/finish seam", () => {
    const original = globalThis.document;
    const context = new Proxy({}, { get: () => () => undefined });
    const globals = globalThis as Record<string, unknown>;
    globals.document ??= { createElement: () => ({ getContext: () => context }) };
    try {
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      for (const { track } of PLAYABLE_TRACKS) {
        const { group } = buildTrackView(track);
        let checked = 0;
        for (const child of group.children) {
          if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) continue;
          const pos = child.geometry.getAttribute("position");
          const norm = child.geometry.getAttribute("normal");
          if (!pos || !norm || pos.count < 100) continue;
          // Check paired closing vertices at the start/finish seam
          for (const edge of [0, 1]) {
            a.fromBufferAttribute(pos, edge);
            b.fromBufferAttribute(pos, pos.count - 2 + edge);
            if (a.distanceTo(b) > 0.02) continue;
            a.fromBufferAttribute(norm, edge);
            b.fromBufferAttribute(norm, pos.count - 2 + edge);
            expect(a.angleTo(b)).toBeLessThan(0.01);
            checked++;
          }
        }
        expect(checked).toBeGreaterThan(0);
      }
    } finally {
      if (original === undefined) delete globals.document;
    }
  });

  test("near-lens rival clearance keeps bonnet-cam rivals visible while clearing broadside lens-crowders", () => {
    const cam = new THREE.Vector3(0, 0.92, 0.55);
    const bumperAhead = new THREE.Vector3(0, 0.02, 2.0);
    const wheelToWheel = new THREE.Vector3(1.35, 0.02, 0.55);
    // Bonnet view must never hide drafting/bumper-contact or wheel-to-wheel rivals
    expect(isRivalVisibleFromCamera(cam, bumperAhead, false, true)).toBe(true);
    expect(isRivalVisibleFromCamera(cam, wheelToWheel, false, true)).toBe(true);
    // Chase view hides cars inside 2.35u and keeps distant cars visible
    expect(isRivalVisibleFromCamera(cam, bumperAhead, false, false)).toBe(false);
    expect(isRivalVisibleFromCamera(cam, new THREE.Vector3(0, 0.02, 4.0), false, false)).toBe(true);
    // Broadside hides outer-lane lens-crowders inside 4.6u and keeps pack cars >= 4.6u visible
    expect(isRivalVisibleFromCamera(cam, new THREE.Vector3(0, 0.92, 4.5), true, false)).toBe(false);
    expect(isRivalVisibleFromCamera(cam, new THREE.Vector3(0, 0.92, 6.0), true, false)).toBe(true);
  });

  test("projectLoopMarker scales in world space and returns null when behind the camera", () => {
    const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 200);
    camera.position.set(0, 2, 7);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld();
    const inFront = projectLoopMarker(camera, new THREE.Vector3(0, 2, 0));
    expect(inFront).not.toBeNull();
    expect(inFront!.leftPct).toBeCloseTo(50, 1);
    expect(inFront!.topPct).toBeLessThan(45);
    expect(inFront!.topPct).toBeGreaterThan(30);
    // Behind the camera returns null instead of retaining stale screen coordinates
    expect(projectLoopMarker(camera, new THREE.Vector3(0, 2, 12))).toBeNull();
  });
});
