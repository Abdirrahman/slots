import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import WebSocket from "ws";
import { DINING_TRACK, PLAYABLE_TRACKS, WORKSHOP_TRACK, isPlayableTrackId, trackById } from "../src/authored-track";
import { BOT_DIFFICULTY_PROFILES, botInput } from "../src/bot";
import {
  CHAMPIONSHIP_TIERS,
  DEFAULT_CAREER,
  carUnlockRequirement,
  clearActiveChampionship,
  isCarUnlocked,
  isChampionshipFinished,
  isTierUnlocked,
  medalForTime,
  prepareResumedChampionship,
  readActiveChampionship,
  readCareer,
  recordCupRoundResult,
  recordTierVictory,
  recordTimeTrialMedal,
  saveActiveChampionship,
  startChampionship,
  timeTrialPars,
  undoCupCurrentRound,
} from "../src/championship";
import { CrashWreckManager } from "../src/crash-physics";
import { computeCorkscrewCameraPose } from "../src/camera-rig";
import { formatArcadeEventToast, selectPriorityBanner } from "../src/hud";
import { parseServerMessage, type ServerMessage } from "../src/multiplayer-client";
import { sampleTrackPose } from "../src/presentation";
import { PROTOCOL_VERSION, parseClientCommand } from "../src/protocol";
import { RACING_CAR_ASSETS } from "../src/racing-assets";
import {
  BEDROOM_STUNT_TRACK,
  DINING_LOOP_TRACK,
  KITCHEN_BLITZ_TRACK,
  LIVING_ROOM_TRACK,
  ROOF_GARDEN_TRACK,
  TRACK_SURFACES,
} from "../src/stunt-tracks";
import { stuntAt } from "../src/track-stunts";
import {
  CAR_PROFILES,
  PROVISIONAL_DURATIONS,
  PROVISIONAL_DYNAMICS,
  PROVISIONAL_GROOVERIDER,
  SYNTHETIC_CIRCULAR_TRACK,
  advanceRace,
  applyLaunchBoosts,
  createRace,
  gripLimit,
  raceCarProfile,
  upcomingCornerInfo,
  type RaceState,
  type Track,
} from "../src/race";
import { stripsForTrack } from "../src/track-strips";
import { computePylonPlacements } from "../src/track-view";
import { Room } from "../src/room";
import { createGameServer } from "../src/server";

function clubRace(track: Track, cars: { id: string; lane: 0 | 1 | 2 | 3; progress?: number; speed?: number }[], assist = false): RaceState {
  return createRace({
    track,
    configuration: { laps: 3, rules: "club", assist, voltage: 6 },
    seed: 17,
    cars: cars.map((car) => ({ ...car, profile: raceCarProfile("r2-car-club") })),
  });
}

describe("gameplay dynamics overhaul", () => {
  test("Slipstream builds draftCharge and lane swap unleashes a Slingshot surge", () => {
    let state = clubRace(SYNTHETIC_CIRCULAR_TRACK, [
      { id: "lead", lane: 1, progress: 25, speed: 18 },
      { id: "trail", lane: 1, progress: 20, speed: 18 },
    ]);
    // Draft behind leader for 24 ticks (~0.8s)
    for (let tick = 0; tick < 24; tick++) {
      state = advanceRace(state, { lead: { throttle: 1 }, trail: { throttle: 1 } }).state;
    }
    const charged = state.cars.find((car) => car.id === "trail")!;
    expect(charged.drafting).toBe(true);
    expect(charged.draftCharge!).toBeGreaterThanOrEqual(PROVISIONAL_DYNAMICS.slingshotThreshold);

    // Pull out into adjacent clear lane -> triggers Slingshot
    const result = advanceRace(state, { lead: { throttle: 1 }, trail: { throttle: 1, laneChange: 1 } });
    const trail = result.state.cars.find((car) => car.id === "trail")!;
    expect(result.events.some((event) => event.type === "slingshot_activated" && event.carId === "trail")).toBe(true);
    expect(trail.slingshotTicks!).toBeGreaterThanOrEqual(PROVISIONAL_DYNAMICS.slingshotMinTicks);
    expect(trail.draftCharge).toBe(0);
    // Slingshot lifts speed above plain topSpeedPerSecond
    let surging = result.state;
    for (let tick = 0; tick < 10; tick++) {
      surging = advanceRace(surging, { lead: { throttle: 1 }, trail: { throttle: 1 } }).state;
    }
    expect(surging.cars.find((car) => car.id === "trail")!.speed).toBeGreaterThan(18.5);
  });

  test("Clean corner exits build Apex Flow, grant exit surge, and award bonus Boost at streak 3 (not in Time Trial)", () => {
    const cornerTrack: Track = {
      ...SYNTHETIC_CIRCULAR_TRACK,
      corners: [{ id: "corner-one", fromProgress: 20, toProgress: 50, laneSpeedLimits: [19, 18, 17, 16] }],
    };
    let state = clubRace(cornerTrack, [{ id: "racer", lane: 0, progress: 21, speed: 15.5 }], true);
    state = { ...state, cars: [{ ...state.cars[0]!, flowStreak: 2 }] };
    let sawApex = false;
    let bonusBoost = false;
    for (let tick = 0; tick < 120; tick++) {
      const step = advanceRace(state, { racer: { throttle: 1 } });
      state = step.state;
      const apex = step.events.find((event) => event.type === "apex_exit");
      if (apex && apex.type === "apex_exit") {
        sawApex = true;
        bonusBoost = apex.bonusBoost;
        expect(apex.streak).toBe(3);
        break;
      }
    }
    expect(sawApex).toBe(true);
    expect(bonusBoost).toBe(true);
    expect(state.cars[0]!.apexTicks!).toBeGreaterThan(0);
    expect(state.cars[0]!.boostCharges).toBe(1);

    // Time Trial still gets Apex Exit drive, never free Boost items
    let trial = createRace({
      track: cornerTrack,
      configuration: { laps: 3, rules: "trial", assist: true, voltage: 6 },
      seed: 17,
      cars: [{ id: "racer", lane: 0, progress: 21, speed: 15.5, profile: raceCarProfile("r2-car-club") }],
    });
    trial = { ...trial, cars: [{ ...trial.cars[0]!, flowStreak: 2 }] };
    for (let tick = 0; tick < 120; tick++) {
      const step = advanceRace(trial, { racer: { throttle: 1 } });
      trial = step.state;
      if (step.events.some((event) => event.type === "apex_exit")) break;
    }
    expect(trial.cars[0]!.boostCharges).toBe(0);
    expect(trial.cars[0]!.apexTicks!).toBeGreaterThan(0);
  });

  test("Reactive Shield within deflect window triggers Perfect Shield Deflect counter-surge", () => {
    const obstacleTrack: Track = {
      ...SYNTHETIC_CIRCULAR_TRACK,
      fixedObstacles: [{ id: "crate", progress: 20, lane: 0 }],
    };
    let state = clubRace(obstacleTrack, [{ id: "racer", lane: 0, progress: 19.6, speed: 18 }]);
    state = { ...state, cars: [{ ...state.cars[0]!, shieldTicksRemaining: PROVISIONAL_DURATIONS.shieldTicks - 5 }] };
    const result = advanceRace(state, { racer: { throttle: 1 } });
    expect(result.events.some((event) => event.type === "shield_consumed")).toBe(true);
    expect(result.events.some((event) => event.type === "shield_deflect")).toBe(true);
    expect(result.state.cars[0]!.slingshotTicks).toBe(PROVISIONAL_DYNAMICS.shieldDeflectSlingshotTicks);
  });

  test("Timed countdown revving awards a Perfect Launch boost at green light", () => {
    const room = new Room({
      code: "LNCH",
      hostId: "host",
      hostName: "Driver",
      track: DINING_TRACK,
      configuration: { laps: 1, rules: "club", assist: true, voltage: 6 },
      soloConfiguration: { botCount: 1, botDifficulty: "easy" },
      createRaceId: () => "launch-race-1",
    });
    room.startRace("host");
    // Wait until final 12 ticks of the 90-tick countdown, then rev into sweet spot
    for (let tick = 0; tick < 78; tick++) room.advance();
    expect(room.acceptInput("host", { raceId: "launch-race-1", seq: 1, throttle: 1 })).toBe(true);
    let launchEvents = 0;
    for (let tick = 0; tick < 12; tick++) {
      const step = room.advance();
      if (step.events.some((event) => event.type === "launch_boost" && event.carId === "host" && event.quality === "perfect")) {
        launchEvents += 1;
      }
    }
    expect(room.phase).toBe("racing");
    expect(launchEvents).toBe(1);
    const hostCar = room.race!.cars.find((car) => car.id === "host")!;
    expect(hostCar.speed).toBeGreaterThan(5);
    expect(hostCar.slingshotTicks).toBe(PROVISIONAL_DYNAMICS.launchPerfectTicks);

    // Direct applyLaunchBoosts helper works deterministically
    const raw = clubRace(DINING_TRACK, [{ id: "a", lane: 0 }]);
    const boosted = applyLaunchBoosts(raw, { a: "good" });
    expect(boosted.events).toHaveLength(1);
    expect(boosted.state.cars[0]!.slingshotTicks).toBe(PROVISIONAL_DYNAMICS.launchGoodTicks);
  });

  test("Normal/Hard bots actively swap lanes to trigger Slingshot once charged", () => {
    let state = clubRace(SYNTHETIC_CIRCULAR_TRACK, [
      { id: "bot", lane: 1, progress: 20, speed: 18 },
      { id: "lead", lane: 1, progress: 26, speed: 18 },
    ]);
    state = { ...state, tick: 0, cars: state.cars.map((car) => car.id === "bot" ? { ...car, draftCharge: 0.7 } : car) };
    // Find a reaction tick for "bot" on hard difficulty
    let decided = false;
    for (let tick = 0; tick < 3; tick++) {
      const input = botInput({ ...state, tick }, "bot", BOT_DIFFICULTY_PROFILES.hard);
      if (input.laneChange !== undefined) decided = true;
    }
    expect(decided).toBe(true);
  });

  test("upcomingCornerInfo reports approaching corners and reversed physical grip limits", () => {
    const approaching = upcomingCornerInfo(DINING_TRACK, 60, true);
    expect(approaching).not.toBeNull();
    expect(approaching!.inside).toBe(false);
    expect(approaching!.distance).toBeGreaterThan(20);
    // Inside lane 0 has tighter physical limit than outside lane 3 under manual rules
    expect(approaching!.laneLimits[0]).toBeLessThan(approaching!.laneLimits[3]);
    const inside = upcomingCornerInfo(DINING_TRACK, 100, true);
    expect(inside!.inside).toBe(true);
  });

  test("Dual-circuit protocol and server support selecting Workshop Bench as well as Dining Table Run", async () => {
    expect(isPlayableTrackId("dining-table-run")).toBe(true);
    expect(isPlayableTrackId("workshop-bench")).toBe(true);
    expect(isPlayableTrackId("unknown-track")).toBe(false);
    expect(trackById("workshop-bench")).toBe(WORKSHOP_TRACK);

    const parsed = parseClientCommand(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      type: "create_solo_race",
      seq: 0,
      name: "Tester",
      botCount: 1,
      botDifficulty: "easy",
      trackId: "workshop-bench",
    }));
    expect(parsed.type).toBe("create_solo_race");
    expect(() => parseClientCommand(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      type: "create_solo_race",
      seq: 0,
      name: "Tester",
      botCount: 1,
      botDifficulty: "easy",
      trackId: "invalid-track",
    }))).toThrow();

    // Real WebSocket round-trip selecting Workshop Bench
    const server = createGameServer({ automaticTick: false, serveDirectory: null });
    let socket: WebSocket | undefined;
    try {
      const port = await server.listen(0);
      socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise<void>((resolve, reject) => { socket!.once("open", resolve); socket!.once("error", reject); });
      const snapPromise = new Promise<Extract<ServerMessage, { type: "snapshot" }>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Workshop snapshot timeout")), 1500);
        socket!.on("message", (raw) => {
          const msg = parseServerMessage(raw.toString());
          if (msg.type === "snapshot") { clearTimeout(timer); resolve(msg); }
        });
      });
      socket.send(JSON.stringify({
        protocolVersion: PROTOCOL_VERSION,
        type: "create_solo_race",
        seq: 0,
        name: "Workshop Racer",
        botCount: 1,
        botDifficulty: "normal",
        trackId: "workshop-bench",
        configuration: { laps: 1, rules: "club", assist: true, voltage: 6 },
      }));
      const snap = await snapPromise;
      expect(snap.state.race!.track.id).toBe(WORKSHOP_TRACK.id);
      expect(snap.state.race!.track.version).toBe(WORKSHOP_TRACK.version);
    } finally {
      socket?.terminate();
      await server.close();
    }
  });
});

describe("GrooveRider PS2 mechanics & blackout safety", () => {
  test("Slot Jump vaults over fixed obstacles, mines, and slower cars while blocking midair lane changes", () => {
    const hazardTrack: Track = {
      ...SYNTHETIC_CIRCULAR_TRACK,
      fixedObstacles: [{ id: "crate", progress: 22, lane: 1 }],
      hazardPlacementLocations: [{ id: "haz-1", progress: 24, allowedLanes: [1] }],
    };
    let state = clubRace(hazardTrack, [
      { id: "jumper", lane: 1, progress: 20.5, speed: 18 },
      { id: "blocker", lane: 1, progress: 25, speed: 4 },
    ]);
    state = {
      ...state,
      hazards: [{ id: "mine-0", locationId: "haz-1", progress: 24, lane: 1, phase: "active", ticksRemaining: 120 }],
    };
    // Trigger Jump on tick 0
    const launch = advanceRace(state, { jumper: { throttle: 1, jump: true }, blocker: { throttle: 0 } });
    expect(launch.events.some((e) => e.type === "jump_activated" && e.carId === "jumper")).toBe(true);
    state = launch.state;
    const jumper0 = state.cars.find((c) => c.id === "jumper")!;
    expect(jumper0.jumpTicks).toBe(PROVISIONAL_GROOVERIDER.jumpTicks);
    expect(jumper0.jumpCooldown).toBe(PROVISIONAL_GROOVERIDER.jumpCooldownTicks);

    // Midair: attempt lane change (must be ignored) and sail cleanly past obstacle, active mine, and slower car
    let crashed = false;
    let collided = false;
    for (let tick = 0; tick < 16; tick++) {
      const step = advanceRace(state, { jumper: { throttle: 1, laneChange: 1 }, blocker: { throttle: 0 } });
      state = step.state;
      if (step.events.some((e) => e.type === "crash" && e.carId === "jumper")) crashed = true;
      if (step.events.some((e) => e.type === "ordinary_collision" && e.carId === "jumper")) collided = true;
    }
    const after = state.cars.find((c) => c.id === "jumper")!;
    expect(crashed).toBe(false);
    expect(collided).toBe(false);
    expect(after.lane).toBe(1);
    expect(after.laneTransition).toBeNull();
    expect(after.progress).toBeGreaterThan(26);
  });

  test("Landing from a Slot Jump overspeed inside a corner adds deslot pressure", () => {
    const cornerTrack: Track = {
      ...SYNTHETIC_CIRCULAR_TRACK,
      corners: [{ id: "tight-turn", fromProgress: 10, toProgress: 70, laneSpeedLimits: [18, 16, 14, 12] }],
    };
    let state = clubRace(cornerTrack, [{ id: "racer", lane: 0, progress: 20, speed: 18 }]);
    state = { ...state, cars: [{ ...state.cars[0]!, jumpTicks: 1, jumpCooldown: 40 }] };
    const landing = advanceRace(state, { racer: { throttle: 1 } });
    const landed = landing.state.cars[0]!;
    expect(landed.jumpTicks).toBe(0);
    expect(landed.deslotPressure).toBeGreaterThanOrEqual(PROVISIONAL_GROOVERIDER.jumpLandingCornerPenalty);
  });

  test("Side-Barge shoves an adjacent wheel-to-wheel rival outward, scrubs speed, and respects Shield", () => {
    const state = clubRace(SYNTHETIC_CIRCULAR_TRACK, [
      { id: "barger", lane: 1, progress: 30, speed: 17 },
      { id: "rival", lane: 2, progress: 31.2, speed: 17 },
    ]);
    const shove = advanceRace(state, { barger: { throttle: 1, barge: true }, rival: { throttle: 1 } });
    expect(shove.events.some((e) => e.type === "side_barge" && e.carId === "barger" && e.targetCarId === "rival" && e.direction === 1)).toBe(true);
    const rival = shove.state.cars.find((c) => c.id === "rival")!;
    const barger = shove.state.cars.find((c) => c.id === "barger")!;
    expect(rival.laneTransition?.to).toBe(3);
    expect(rival.speed).toBeLessThan(16.5);
    expect(barger.voltCharge).toBeGreaterThanOrEqual(PROVISIONAL_GROOVERIDER.voltPerSideBarge);

    // Shielded rival blocks the Side-Barge cleanly
    const shieldedState: RaceState = {
      ...state,
      cars: state.cars.map((c) => c.id === "rival" ? { ...c, shieldTicksRemaining: PROVISIONAL_DURATIONS.shieldTicks - 3 } : c),
    };
    const deflected = advanceRace(shieldedState, { barger: { throttle: 1, barge: true }, rival: { throttle: 1 } });
    expect(deflected.events.some((e) => e.type === "shield_deflect" && e.carId === "rival")).toBe(true);
    expect(deflected.state.cars.find((c) => c.id === "rival")!.laneTransition).toBeNull();
  });

  test("Volt Gauge charges on Volt strips, fires Rail Zap to lock rival lanes, and can be dodged by Jumping", () => {
    const voltStrip = stripsForTrack(DINING_TRACK).find((s) => s.kind === "volt")!;
    let state = clubRace(DINING_TRACK, [
      { id: "zapper", lane: voltStrip.lane, progress: voltStrip.fromProgress + 1, speed: 16 },
      { id: "target", lane: 1, progress: voltStrip.fromProgress + 12, speed: 16 },
    ]);
    // Ride Volt strip from 20% (after a boost pad / apex exit) until 100% full
    state = { ...state, cars: state.cars.map((c) => c.id === "zapper" ? { ...c, voltCharge: 20 } : c) };
    for (let tick = 0; tick < 40; tick++) {
      state = advanceRace(state, { zapper: { throttle: 1 }, target: { throttle: 1 } }).state;
    }
    expect(state.cars.find((c) => c.id === "zapper")!.voltCharge).toBe(PROVISIONAL_GROOVERIDER.voltMax);

    // Fire Rail Zap -> telegraphs zap_fired immediately and resolves after railZapTravelTicks (10 ticks)
    const fired = advanceRace(state, { zapper: { throttle: 1, zap: true }, target: { throttle: 1 } });
    expect(fired.events.some((e) => e.type === "zap_fired" && e.carId === "zapper" && e.targetCarId === "target")).toBe(true);
    expect(fired.state.cars.find((c) => c.id === "zapper")!.voltCharge).toBe(0);
    expect(fired.state.cars.find((c) => c.id === "target")!.zapIncomingTicks).toBe(PROVISIONAL_GROOVERIDER.railZapTravelTicks);

    // Advance travel window without jumping -> resolves into lane_locked
    let landedState = fired.state;
    let lockedEvent = false;
    for (let tick = 0; tick < PROVISIONAL_GROOVERIDER.railZapTravelTicks; tick++) {
      const step = advanceRace(landedState, { zapper: { throttle: 1 }, target: { throttle: 1 } });
      landedState = step.state;
      if (step.events.some((e) => e.type === "lane_locked" && e.targetCarId === "target")) lockedEvent = true;
    }
    expect(lockedEvent).toBe(true);
    expect(landedState.cars.find((c) => c.id === "target")!.laneLockTicks).toBe(PROVISIONAL_GROOVERIDER.railZapLockTicks);

    // Locked target cannot change lanes
    const blocked = advanceRace(landedState, { zapper: { throttle: 1 }, target: { throttle: 1, laneChange: 1 } });
    expect(blocked.state.cars.find((c) => c.id === "target")!.laneTransition).toBeNull();

    // Target reacting with Shift Jump during the 10-tick telegraph window cleanly dodges with zap_dodged!
    let dodgeState = fired.state;
    let sawDodged = false;
    let sawLocked = false;
    for (let tick = 0; tick < PROVISIONAL_GROOVERIDER.railZapTravelTicks; tick++) {
      const step = advanceRace(dodgeState, { zapper: { throttle: 1 }, target: { throttle: 1, ...(tick === 3 ? { jump: true } : {}) } });
      dodgeState = step.state;
      if (step.events.some((e) => e.type === "zap_dodged" && e.carId === "target")) sawDodged = true;
      if (step.events.some((e) => e.type === "lane_locked" && e.targetCarId === "target")) sawLocked = true;
    }
    expect(sawDodged).toBe(true);
    expect(sawLocked).toBe(false);
    expect(dodgeState.cars.find((c) => c.id === "target")!.laneLockTicks).toBe(0);
  });

  test("Boost and Magnet track strips grant overdrive bursts and +20% corner grip", () => {
    const boostStrip = stripsForTrack(DINING_TRACK).find((s) => s.kind === "boost")!;
    const boostState = clubRace(DINING_TRACK, [
      { id: "racer", lane: boostStrip.lane, progress: boostStrip.fromProgress - 0.25, speed: 18 },
    ]);
    const hit = advanceRace(boostState, { racer: { throttle: 1 } });
    expect(hit.events.some((e) => e.type === "strip_boost" && e.carId === "racer" && e.stripId === boostStrip.id)).toBe(true);
    expect(hit.state.cars[0]!.slingshotTicks).toBeGreaterThanOrEqual(PROVISIONAL_GROOVERIDER.boostStripSlingshotTicks);
    expect(hit.state.cars[0]!.voltCharge).toBeGreaterThanOrEqual(PROVISIONAL_GROOVERIDER.voltPerBoostStrip);

    const magnetStrip = stripsForTrack(DINING_TRACK).find((s) => s.kind === "magnet")!;
    const onMagnet = clubRace(DINING_TRACK, [
      { id: "racer", lane: magnetStrip.lane, progress: magnetStrip.fromProgress + 5, speed: 14 },
    ]);
    const airborne = { ...onMagnet, cars: [{ ...onMagnet.cars[0]!, jumpTicks: 8 }] };
    const boostedGrip = gripLimit(onMagnet, onMagnet.cars[0]!);
    const baseGrip = gripLimit(airborne, airborne.cars[0]!);
    expect(boostedGrip).toBeCloseTo(baseGrip * PROVISIONAL_GROOVERIDER.magnetGripMultiplier, 5);
  });

  test("Protocol accepts jump and zap inputs while rejecting non-true values", () => {
    const cmd = parseClientCommand(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      type: "input",
      seq: 5,
      raceId: "race-1",
      jump: true,
      zap: true,
    }));
    expect(cmd.type).toBe("input");
    expect(() => parseClientCommand(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      type: "input",
      seq: 6,
      raceId: "race-1",
      jump: false,
    }))).toThrow();
  });

  test("GLSL shaders and PBR composer stay free of AMD NaN/Inf blackout hazards", () => {
    const srcDir = join(import.meta.dir, "..", "src");
    const files = readdirSync(srcDir).filter((name) => name.endsWith(".ts"));
    for (const file of files) {
      const content = readFileSync(join(srcDir, file), "utf8");
      const shaderMatches = [...content.matchAll(/(?:vertexShader|fragmentShader)\s*:\s*`([\s\S]*?)`/g)];
      for (const match of shaderMatches) {
        const glsl = match[1]!;
        expect(glsl).not.toMatch(/\bpow\s*\(/);
        expect(glsl).not.toMatch(/\bnormalize\s*\(/);
      }
    }
    const carVisuals = readFileSync(join(srcDir, "car-visuals.ts"), "utf8");
    const roughnessMatch = carVisuals.match(/clearcoatRoughness:\s*isGlass\s*\?\s*([0-9.]+)\s*:\s*([0-9.]+)/);
    expect(roughnessMatch).not.toBeNull();
    expect(Number(roughnessMatch![1])).toBeGreaterThanOrEqual(0.14);
    expect(Number(roughnessMatch![2])).toBeGreaterThanOrEqual(0.14);

    const mainTs = readFileSync(join(srcDir, "main.ts"), "utf8");
    expect(mainTs).toContain("sanitizePass");
    expect(mainTs).toContain("Math.max(1, canvas.clientWidth)");
  });

  test("All 5 stunt circuits have constant arc-length speed, clean driven lanes 0..3, zero loop self-intersection, and zero furniture clipping", () => {
    const circuits = [
      DINING_LOOP_TRACK,
      BEDROOM_STUNT_TRACK,
      KITCHEN_BLITZ_TRACK,
      LIVING_ROOM_TRACK,
      ROOF_GARDEN_TRACK,
    ] as const;
    for (const track of circuits) {
      let minStep = Infinity;
      let maxStep = 0;
      let maxTurnDeg = 0;
      let minDotTravel = 1;
      let minUpY = 1;
      let maxSideUp = 0;
      const stepSize = 0.5;
      const samples = Math.floor(track.length / stepSize);
      const centerPts: { p: number; x: number; y: number; z: number; fx: number; fy: number; fz: number; lx: number; ly: number; lz: number; ux: number; uy: number; uz: number }[] = [];

      for (let i = 0; i < samples; i++) {
        const a = sampleTrackPose(track, i * stepSize, 1.5);
        const b = sampleTrackPose(track, ((i + 1) * stepSize) % track.length, 1.5);
        expect(a.frame).toBeDefined();
        const { forward, left, up } = a.frame!;
        expect(Math.hypot(...forward)).toBeCloseTo(1, 3);
        expect(Math.hypot(...left)).toBeCloseTo(1, 3);
        expect(Math.hypot(...up)).toBeCloseTo(1, 3);
        centerPts.push({ p: i * stepSize, x: a.x, y: a.y, z: a.z, fx: forward[0], fy: forward[1], fz: forward[2], lx: left[0], ly: left[1], lz: left[2], ux: up[0], uy: up[1], uz: up[2] });
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz);
        minStep = Math.min(minStep, dist);
        maxStep = Math.max(maxStep, dist);
        const dotTravel = (dx * forward[0] + dy * forward[1] + dz * forward[2]) / Math.max(1e-6, dist);
        minDotTravel = Math.min(minDotTravel, dotTravel);
        const fb = b.frame!.forward;
        const dotF = Math.min(1, Math.max(-1, forward[0] * fb[0] + forward[1] * fb[1] + forward[2] * fb[2]));
        maxTurnDeg = Math.max(maxTurnDeg, (Math.acos(dotF) * 180) / Math.PI);
        minUpY = Math.min(minUpY, up[1]);
        maxSideUp = Math.max(maxSideUp, Math.hypot(up[0], up[2]));
      }
      expect(maxStep / minStep).toBeLessThan(1.08);
      expect(maxTurnDeg).toBeLessThan(13);
      expect(minDotTravel).toBeGreaterThan(0.985);
      expect(minUpY).toBeLessThan(-0.95);
      if (track.id === "bedroom-stunt-run") {
        expect(sampleTrackPose(track, 301, 1.5).stuntKind).toBe("corkscrew");
        expect(maxSideUp).toBeGreaterThan(0.95);
      }

      // 1) Zero loop / ribbon self-intersection: distant track sections stay >= 6.4u apart laterally!
      for (let i = 0; i < centerPts.length; i++) {
        for (let j = i + 36; j < centerPts.length; j++) {
          if (centerPts.length - (j - i) < 36) continue;
          const a = centerPts[i]!, b = centerPts[j]!;
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const fwd = Math.abs(dx * a.fx + dy * a.fy + dz * a.fz);
          const nrm = Math.abs(dx * a.ux + dy * a.uy + dz * a.uz);
          if (fwd < 0.8 && nrm < 1.15) {
            const lat = Math.abs(dx * a.lx + dy * a.ly + dz * a.lz);
            expect(lat).toBeGreaterThanOrEqual(6.4);
          }
        }
      }

      // 2) Driven-lane sweep across ALL 4 lanes (0, 1, 2, 3): zero backward fold, smooth step ratio!
      const boxes = TRACK_SURFACES[track.id] ?? [];
      for (const lane of [0, 1, 2, 3]) {
        let lMin = Infinity, lMax = 0, lMaxDeg = 0;
        const dp = 0.25;
        const count = Math.floor(track.length / dp);
        for (let i = 0; i < count; i++) {
          const p = i * dp;
          const a = sampleTrackPose(track, p, lane);
          const b = sampleTrackPose(track, (p + dp) % track.length, lane);
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const d = Math.hypot(dx, dy, dz);
          lMin = Math.min(lMin, d);
          lMax = Math.max(lMax, d);
          const f = a.frame!.forward;
          const dot = Math.max(-1, Math.min(1, (dx * f[0] + dy * f[1] + dz * f[2]) / Math.max(1e-6, d)));
          lMaxDeg = Math.max(lMaxDeg, (Math.acos(dot) * 180) / Math.PI);
          // 3) Zero track-vs-furniture AABB penetration!
          for (const box of boxes) {
            if (a.x > box.minX + 0.1 && a.x < box.maxX - 0.1 && a.z > box.minZ + 0.1 && a.z < box.maxZ - 0.1) {
              expect(a.y).toBeGreaterThanOrEqual(box.topY - 0.05);
            }
          }
        }
        expect(lMax / lMin).toBeLessThan(2.9);
        expect(lMaxDeg).toBeLessThan(8.5);
      }

      // 4) Zero pylon-vs-furniture penetration: NO track support post ever pierces a tabletop, sofa, counter, bed, or terrace!
      const pylons = computePylonPlacements(track);
      for (const p of pylons) {
        for (const box of boxes) {
          if (p.x > box.minX - 0.1 && p.x < box.maxX + 0.1 && p.z > box.minZ - 0.1 && p.z < box.maxZ + 0.1) {
            expect(p.baseY).toBeGreaterThanOrEqual(box.topY - 0.05);
          }
        }
      }
    }
  });

  test("Bedroom 360° corkscrew camera has ZERO track-ribbon occlusion across 928 frames (all 4 lanes)", async () => {
    const context = new Proxy({}, {
      get: (_target, prop) => (prop === "canvas" ? {} : () => undefined),
      set: () => true,
    });
    const element = { width: 0, height: 0, getContext: () => context, addEventListener: () => undefined };
    (globalThis as Record<string, unknown>).document ??= { createElement: () => element };
    const THREE = await import("three");
    const { buildTrackView } = await import("../src/track-view");
    const view = buildTrackView(BEDROOM_STUNT_TRACK);
    view.group.updateMatrixWorld(true);
    const roadMeshes: InstanceType<typeof THREE.Mesh>[] = [];
    view.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && !(obj instanceof THREE.InstancedMesh)) {
        roadMeshes.push(obj);
      }
    });
    const raycaster = new THREE.Raycaster();
    const dir = new THREE.Vector3();
    let totalFrames = 0;
    let occludedFrames = 0;
    // Sweep 232 steps x 4 lanes = 928 frames across the entire Bedroom 360° corkscrew (progress 263..339)
    for (const lane of [0, 1, 2, 3]) {
      for (let i = 0; i < 232; i++) {
        const progress = 263 + (i / 231) * (339 - 263);
        const pose = sampleTrackPose(BEDROOM_STUNT_TRACK, progress, lane);
        const up = pose.frame!.up;
        const target = new THREE.Vector3(pose.x + up[0] * 0.45, pose.y + up[1] * 0.45, pose.z + up[2] * 0.45);
        const cam = computeCorkscrewCameraPose(pose, target);
        dir.copy(target).sub(cam.position);
        const dist = dir.length();
        dir.divideScalar(dist);
        raycaster.set(cam.position, dir);
        raycaster.near = 0.05;
        raycaster.far = dist - 0.35;
        const hits = raycaster.intersectObjects(roadMeshes, false);
        totalFrames += 1;
        if (hits.length > 0) occludedFrames += 1;
      }
    }
    expect(totalFrames).toBe(928);
    expect(occludedFrames).toBe(0);
  });

  test("360° loop, helical corkscrew, and bounded chasm flight enforce speed, block midair braking freezes, and dodge zaps", () => {
    // Dining loop apex is centered around progress 67 (interval 41..93)
    const slow = clubRace(DINING_LOOP_TRACK, [{ id: "slow", lane: 1, progress: 67, speed: 4 }]);
    const stalled = advanceRace(slow, { slow: { throttle: 0 } });
    expect(stalled.events.some((e) => e.type === "crash" && e.carId === "slow" && e.cause === "deslot")).toBe(true);
    // Smart stunt crash respawn: crashing inside a loop snaps respawnProgress safely upright before loop entry (41 - 3 = 38)!
    expect(stalled.state.cars[0]!.respawnProgress).toBeCloseTo(38, 1);

    const fast = clubRace(DINING_LOOP_TRACK, [{ id: "fast", lane: 1, progress: 92.6, speed: 17 }]);
    const cleared = advanceRace(fast, { fast: { throttle: 1 } });
    expect(cleared.events.some((e) => e.type === "stunt_bonus" && e.carId === "fast" && e.kind === "loop")).toBe(true);
    expect(cleared.state.cars[0]!.voltCharge).toBeGreaterThanOrEqual(22);

    // Bedroom helical corkscrew (263..339) awards kind: "corkscrew"
    const cork = clubRace(BEDROOM_STUNT_TRACK, [{ id: "roller", lane: 1, progress: 338.6, speed: 17 }]);
    const rolled = advanceRace(cork, { roller: { throttle: 1 } });
    expect(rolled.events.some((e) => e.type === "stunt_bonus" && e.carId === "roller" && e.kind === "corkscrew")).toBe(true);

    // Authoritative chasm gap flight (Dining gap 227.5..247): blocks midair lane changes AND dodges incoming Rail Zaps!
    expect(stuntAt(DINING_LOOP_TRACK, 236, "gap")).not.toBeNull();
    let gapState = clubRace(DINING_LOOP_TRACK, [
      { id: "flyer", lane: 1, progress: 227.1, speed: 17 },
      { id: "chaser", lane: 2, progress: 218, speed: 17 },
    ]);
    gapState = advanceRace(gapState, { flyer: { throttle: 1 }, chaser: { throttle: 1 } }).state;
    const midAir = gapState.cars.find((c) => c.id === "flyer")!;
    expect(midAir.gapAirTicks).toBeGreaterThan(0);
    expect(midAir.gapLaunchSpeed).toBeGreaterThan(15);

    // Attempt midair lane change + resolve incoming Rail Zap while visibly airborne over chasm!
    gapState = {
      ...gapState,
      cars: gapState.cars.map((c) => c.id === "flyer" ? { ...c, zapIncomingTicks: 1, zapAttackerId: "chaser" } : c),
    };
    const midStep = advanceRace(gapState, { flyer: { throttle: 1, laneChange: 1 }, chaser: { throttle: 1 } });
    const afterMid = midStep.state.cars.find((c) => c.id === "flyer")!;
    expect(afterMid.laneTransition).toBeNull();
    expect(midStep.events.some((e) => e.type === "zap_dodged" && e.carId === "flyer")).toBe(true);
    expect(midStep.events.some((e) => e.type === "lane_locked" && e.targetCarId === "flyer")).toBe(false);

    // Bounded ballistic chasm flight: holding BRAKE mid-chasm CANNOT freeze or suspend the car over the abyss!
    let brakeFlight = clubRace(DINING_LOOP_TRACK, [{ id: "braker", lane: 1, progress: 227.6, speed: 17 }]);
    let landedFromBrake = false;
    for (let t = 0; t < 80; t++) {
      const step = advanceRace(brakeFlight, { braker: { throttle: 0, brake: true } });
      brakeFlight = step.state;
      if (step.events.some((e) => e.type === "stunt_bonus" && e.kind === "gap")) { landedFromBrake = true; break; }
    }
    expect(landedFromBrake).toBe(true);
    expect(brakeFlight.cars[0]!.gapAirTicks).toBe(0);
    expect(brakeFlight.cars[0]!.progress).toBeGreaterThan(247);

    // Physically scaled quadratic loop gravity across 3V, 6V, and 9V:
    // Entering a loop slow / coasting genuinely stalls under climbing gravity, while full throttle & Boost Strips
    // clear EVERY loop across 3V, 6V, and 9V without stalling (including 3V Roof Garden & 3V Living Room)!
    let coastLoop = clubRace(DINING_LOOP_TRACK, [{ id: "p", lane: 0, progress: 38, speed: 11.5 }], false);
    let coastStalled = false;
    for (let t = 0; t < 160; t++) {
      const step = advanceRace(coastLoop, { p: { throttle: 0 } });
      coastLoop = step.state;
      if (step.events.some((e) => e.type === "crash" && e.cause === "deslot")) { coastStalled = true; break; }
    }
    expect(coastStalled).toBe(true);

    // Exhaustive 20-car x 3-voltage (3V/6V/9V) x 3 opening-loop circuits (180 standing-start runs!):
    // EVERY car in the 20-car roster (including heavy muscle cars Hammer 22, Rescue Chief 9, Midnight Viper, Interceptor 22)
    // clears Dining, Kitchen, AND Roof Garden's opening 360° loops at 3V/6V/9V on full throttle + Boost Strip Lane 1!
    for (const car of RACING_CAR_ASSETS) {
      for (const voltage of [3, 6, 9] as const) {
        for (const track of [DINING_LOOP_TRACK, KITCHEN_BLITZ_TRACK, ROOF_GARDEN_TRACK]) {
          let boostRun = createRace({
            track,
            configuration: { laps: 1, rules: "club", assist: false, voltage },
            seed: 19,
            cars: [{ id: "p", lane: 1, progress: 0, speed: 0, profile: raceCarProfile(car.id, voltage) }],
          });
          let loopCleared = false;
          let loopStalled = false;
          for (let t = 0; t < 420; t++) {
            const step = advanceRace(boostRun, { p: { throttle: 1 } });
            boostRun = step.state;
            if (step.events.some((e) => e.type === "stunt_bonus" && e.kind === "loop")) { loopCleared = true; break; }
            if (step.events.some((e) => e.type === "crash" && e.cause === "deslot" && e.sourceId.includes("loop"))) {
              loopStalled = true; break;
            }
          }
          expect(loopStalled).toBe(false);
          expect(loopCleared).toBe(true);
        }
      }
    }

    // 4 Hard Bots complete 2-lap races on 3V Roof Garden & 3V Living Room with ZERO loop stalls!
    for (const track of [ROOF_GARDEN_TRACK, LIVING_ROOM_TRACK]) {
      let botRace = createRace({
        track,
        configuration: { laps: 2, rules: "club", assist: false, voltage: 3 },
        seed: 19,
        cars: ([0, 1, 2, 3] as const).map((lane) => ({ id: `b${lane}`, lane, profile: raceCarProfile("r2-car-club", 3) })),
      });
      let botLoopStalls = 0;
      for (let t = 0; t < 2000 && botRace.cars.some((c) => c.result === "racing"); t++) {
        const inputs = Object.fromEntries(botRace.cars.map((c) => [c.id, botInput(botRace, c.id, BOT_DIFFICULTY_PROFILES.hard)]));
        const step = advanceRace(botRace, inputs);
        botRace = step.state;
        botLoopStalls += step.events.filter((e) => e.type === "crash" && e.cause === "deslot" && e.sourceId.includes("loop")).length;
      }
      expect(botRace.cars.every((c) => c.result === "finished")).toBe(true);
      expect(botLoopStalls).toBe(0);
    }

    let boostAssist = clubRace(DINING_LOOP_TRACK, [{ id: "p", lane: 1, progress: 20, speed: 17 }], true);
    let assistCleared = false;
    for (let t = 0; t < 160; t++) {
      const step = advanceRace(boostAssist, { p: {} });
      boostAssist = step.state;
      if (step.events.some((e) => e.type === "stunt_bonus" && e.kind === "loop")) { assistCleared = true; break; }
    }
    expect(assistCleared).toBe(true);
  });

  test("Authoritative solo pause freezes simulation ticks, cars, and input lease cleanly until resumed", () => {
    const parsedPause = parseClientCommand(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      type: "set_paused",
      seq: 3,
      paused: true,
    }));
    expect(parsedPause.type).toBe("set_paused");
    expect(() => parseClientCommand(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      type: "set_paused",
      seq: 4,
      paused: "yes",
    }))).toThrow();

    const room = new Room({
      code: "PAUS",
      hostId: "host",
      hostName: "Driver",
      track: DINING_LOOP_TRACK,
      configuration: { laps: 2, rules: "club", assist: true, voltage: 6 },
      soloConfiguration: { botCount: 2, botDifficulty: "normal" },
      createRaceId: () => "pause-race-1",
    });
    room.startRace("host");
    // Advance past 90-tick countdown into live racing
    for (let t = 0; t < 105; t++) room.advance();
    expect(room.phase).toBe("racing");
    const tickBefore = room.race!.tick;
    const progressBefore = room.race!.cars.map((c) => c.progress);

    expect(room.setPaused("host", true)).toBe(true);
    const pausedSnap = room.snapshot("host");
    expect(pausedSnap.paused).toBe(true);
    expect(pausedSnap.canControlRace).toBe(false);

    // Advance 120 server ticks while paused -> race tick & every car stay 100% frozen, no bot takeover!
    for (let t = 0; t < 120; t++) room.advance();
    expect(room.race!.tick).toBe(tickBefore);
    expect(room.race!.cars.map((c) => c.progress)).toEqual(progressBefore);
    expect(room.snapshot("host").players[0]!.controller).toBe("human");

    // Resume -> race advances cleanly
    expect(room.setPaused("host", false)).toBe(true);
    for (let t = 0; t < 10; t++) room.advance();
    expect(room.race!.tick).toBe(tickBefore + 10);
  });

  test("Multi-car Rail Zap credits the exact shooter (z-shooter) and on-demand mines drop anywhere", () => {
    // Reproduces GPT-6.1 Sol's 3-car attribution case: z-shooter zaps b-target with a-unrelated present!
    let state = clubRace(SYNTHETIC_CIRCULAR_TRACK, [
      { id: "a-unrelated", lane: 0, progress: 5, speed: 15 },
      { id: "b-target", lane: 2, progress: 34, speed: 15 },
      { id: "z-shooter", lane: 1, progress: 20, speed: 15 },
    ]);
    state = {
      ...state,
      cars: state.cars.map((c) => c.id === "z-shooter" ? { ...c, voltCharge: 100, mineCharges: 1 } : c),
    };
    const fired = advanceRace(state, {
      "a-unrelated": { throttle: 1 },
      "b-target": { throttle: 1 },
      "z-shooter": { throttle: 1, zap: true, useMine: true },
    });
    expect(fired.events.some((e) => e.type === "zap_fired" && e.carId === "z-shooter" && e.targetCarId === "b-target")).toBe(true);
    // On-demand proximity mine dropped immediately anywhere on track!
    expect(fired.events.some((e) => e.type === "hazard_placed" && e.carId === "z-shooter" && e.locationId === "drop-mine")).toBe(true);
    expect(fired.state.cars.find((c) => c.id === "z-shooter")!.mineCharges).toBe(0);

    let resolved = fired.state;
    let lockedBy: string | null = null;
    for (let t = 0; t < PROVISIONAL_GROOVERIDER.railZapTravelTicks; t++) {
      const step = advanceRace(resolved, {
        "a-unrelated": { throttle: 1 },
        "b-target": { throttle: 1 },
        "z-shooter": { throttle: 1 },
      });
      resolved = step.state;
      const lock = step.events.find((e) => e.type === "lane_locked");
      if (lock && lock.type === "lane_locked") lockedBy = lock.carId;
    }
    expect(lockedBy).toBe("z-shooter");
  });

  test("Dining Loop GP corners genuinely challenge 3V throttle discipline (full throttle crashes; lifting survives)", () => {
    // Dining dl-corner-bowl runs 292..326 (inner lane 0 limit 11.0 < 3V top speed 14.04!)
    let hot = createRace({
      track: DINING_LOOP_TRACK,
      configuration: { laps: 3, rules: "club", assist: false, voltage: 3 },
      seed: 9,
      cars: [{ id: "racer", lane: 0, progress: 294, speed: 14, profile: raceCarProfile("r2-car-club") }],
    });
    let hotCrashed = false;
    for (let tick = 0; tick < 60; tick++) {
      const step = advanceRace(hot, { racer: { throttle: 1 } });
      hot = step.state;
      if (step.events.some((e) => e.type === "crash" && e.cause === "deslot")) { hotCrashed = true; break; }
    }
    expect(hotCrashed).toBe(true);

    // Lifting/modulating throttle through the same corner survives cleanly without crashing
    let lifted = createRace({
      track: DINING_LOOP_TRACK,
      configuration: { laps: 3, rules: "club", assist: false, voltage: 3 },
      seed: 9,
      cars: [{ id: "racer", lane: 0, progress: 294, speed: 14, profile: raceCarProfile("r2-car-club") }],
    });
    let liftCrashed = false;
    for (let tick = 0; tick < 60; tick++) {
      const step = advanceRace(lifted, { racer: { throttle: tick < 20 ? 0 : 0.72 } });
      lifted = step.state;
      if (step.events.some((e) => e.type === "crash" && e.cause === "deslot")) { liftCrashed = true; break; }
    }
    expect(liftCrashed).toBe(false);
  });

  test("CrashWreckManager is framerate-independent (30Hz === 144Hz), drops off tables to room floor, and curves smoothly back", async () => {
    const THREE = await import("three");
    const pose = sampleTrackPose(DINING_LOOP_TRACK, 224, 3); // Right near dining table west edge!

    // Compare 0.5s simulated at 30 Hz vs 144 Hz (must be virtually identical via 60 Hz fixed-step accumulator!)
    const m30 = new CrashWreckManager();
    const m144 = new CrashWreckManager();
    const g30 = new THREE.Group();
    const g144 = new THREE.Group();
    m30.trigger("car-1", "deslot", pose, 17, 1.0, 42, "dining-loop-gp");
    m144.trigger("car-1", "deslot", pose, 17, 1.0, 42, "dining-loop-gp");
    for (let i = 0; i < 15; i++) m30.apply("car-1", g30, pose, 34 - i, 1 / 30, false);
    for (let i = 0; i < 72; i++) m144.apply("car-1", g144, pose, 34 - Math.floor(i / 4.8), 1 / 144, false);
    expect(Math.abs(g30.position.y - g144.position.y)).toBeLessThan(0.01);
    expect(Math.abs(g30.position.x - g144.position.x)).toBeLessThan(0.01);

    // Flung off the elevated dining table edge into open abyss -> plummets below tabletop height toward room floor!
    const offEdgePose = sampleTrackPose(DINING_LOOP_TRACK, 232, 1);
    const mDrop = new CrashWreckManager();
    const gDrop = new THREE.Group();
    mDrop.trigger("car-2", "deslot", offEdgePose, 18, 1.0, 77, "dining-loop-gp");
    let minDropY = Infinity;
    for (let i = 0; i < 40; i++) {
      mDrop.apply("car-2", gDrop, offEdgePose, 35 - Math.floor(i * 0.5), 1 / 30, false);
      minDropY = Math.min(minDropY, gDrop.position.y);
    }
    expect(minDropY).toBeLessThan(4.5); // Dropped far below y=8.3 tabletop!

    // Final tick (recoveryTicksRemaining === 1) lands EXACTLY on the slot pin (0.000u endpoint error — zero pop!)
    const reentryMid = mDrop.apply("car-2", gDrop, offEdgePose, 5, 1 / 30, false);
    expect(reentryMid.reentering).toBe(true);
    const reentryEnd = mDrop.apply("car-2", gDrop, offEdgePose, 1, 1 / 30, false);
    expect(reentryEnd.reentering).toBe(true);
    const targetX = offEdgePose.x;
    const targetZ = offEdgePose.z;
    expect(Math.hypot(gDrop.position.x - targetX, gDrop.position.z - targetZ)).toBeLessThan(0.01);
    expect(mDrop.getPosition("car-2")).not.toBeNull();
  });

  test("Career enforces 3V->6V->9V tier & Special Edition unlocks, idempotent finale retries, 20 cars, original UI branding, and 7 rooms + Protocol v12", () => {
    expect(PROTOCOL_VERSION).toBe(12);
    expect(PLAYABLE_TRACKS.length).toBe(7);
    expect(RACING_CAR_ASSETS.length).toBe(20);
    // Verify player-facing UI files contain zero trademarked GrooveRider / "Slot car thunder" strings
    for (const rel of ["index.html", "src/main.ts", "src/authored-track.ts", "src/championship.ts"]) {
      const src = readFileSync(join(import.meta.dir, "..", rel), "utf8");
      // Ignore storage keys and comments; check UI copy!
      const uiOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").replace(/slots:grooverider-[a-z0-9-]+/g, "").replace(/PROVISIONAL_GROOVERIDER/g, "");
      expect(uiOnly.toLowerCase()).not.toContain("grooverider");
      expect(uiOnly.toLowerCase()).not.toContain("slot car thunder");
    }
    for (const track of PLAYABLE_TRACKS) {
      expect(isPlayableTrackId(track.id)).toBe(true);
      expect(trackById(track.id).id).toBe(track.id);
    }
    // Every single one of all 20 cars has an explicit authoritative profile in CAR_PROFILES matching advertised tradeoffs!
    for (const car of RACING_CAR_ASSETS) {
      expect(CAR_PROFILES[car.id]).toBeDefined();
      const profile = raceCarProfile(car.id);
      expect(profile.topSpeedPerSecond).toBeGreaterThan(15);
      const parsed = parseClientCommand(JSON.stringify({
        protocolVersion: PROTOCOL_VERSION,
        type: "create_solo_race",
        seq: 0,
        name: "Tester",
        carAssetId: car.id,
        trackId: "living-room-gp",
        botCount: 3,
        botDifficulty: "normal",
      }));
      expect(parsed.type).toBe("create_solo_race");
    }
    // Representative handling tradeoffs across the new class-* roster match garage stat bars!
    expect(raceCarProfile("class-viper-99").topSpeedPerSecond).toBeGreaterThan(raceCarProfile("class-drift-77").topSpeedPerSecond);
    expect(raceCarProfile("class-drift-77").laneChangeDurationTicks).toBeLessThan(raceCarProfile("class-viper-99").laneChangeDurationTicks);
    expect(raceCarProfile("class-pace-01").brakingPerSecondSquared).toBeGreaterThan(raceCarProfile("class-fire-chief").brakingPerSecondSquared);
    expect(raceCarProfile("class-gulf-68").accelerationPerSecondSquared).toBeGreaterThan(raceCarProfile("class-viper-99").accelerationPerSecondSquared);

    // Fresh career locks 6V, 9V, and all 4 Special Editions!
    expect(isTierUnlocked(DEFAULT_CAREER, "3v")).toBe(true);
    expect(isTierUnlocked(DEFAULT_CAREER, "6v")).toBe(false);
    expect(isTierUnlocked(DEFAULT_CAREER, "9v")).toBe(false);
    expect(isCarUnlocked(DEFAULT_CAREER, "r2-car-club")).toBe(true);
    expect(isCarUnlocked(DEFAULT_CAREER, "r2-car-muscle-cop")).toBe(false);
    expect(isCarUnlocked(DEFAULT_CAREER, "r2-car-gt-neon")).toBe(false);
    expect(carUnlockRequirement("r2-car-muscle-cop")).toContain("3V");

    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };

    // Active championship idempotent result-boundary accounting + reload/resume + final-round retry!
    const cup = startChampionship("3v");
    expect(recordCupRoundResult(cup, "race-r0", { You: 10, Bot: 6 })).toBe(true);
    // Re-recording the same round is idempotent (cannot double-score!)
    expect(recordCupRoundResult(cup, "race-r0-dup", { You: 10, Bot: 6 })).toBe(false);
    expect(cup.scores["You"]).toBe(10);
    saveActiveChampionship(storage, cup);

    // Reloading after Round 0 finishes advances directly to Round 1 without replaying or double-counting Round 0!
    const loaded = readActiveChampionship(storage)!;
    const resumed = prepareResumedChampionship(loaded)!;
    expect(resumed.round).toBe(1);
    expect(resumed.roundFinished).toBe(false);
    expect(resumed.scores["You"]).toBe(10);
    expect(isChampionshipFinished(resumed)).toBe(false);

    // Complete rounds 1 and 2 -> Retry Round works even on the final round AND never duplicates career cup wins!
    expect(recordCupRoundResult(resumed, "race-r1", { You: 10, Bot: 6 })).toBe(true);
    resumed.round = 2;
    resumed.roundFinished = false;
    expect(recordCupRoundResult(resumed, "race-r2", { You: 10, Bot: 4 })).toBe(true);
    expect(isChampionshipFinished(resumed)).toBe(true);
    const firstWin = recordTierVictory(storage, "3v", resumed.cupInstanceId);
    expect(firstWin.newlyUnlocked).toBe(true);
    expect(firstWin.progress.totalWins).toBe(1);
    expect(undoCupCurrentRound(resumed)).toBe(true);
    expect(resumed.retriesLeft).toBe(2);
    expect(resumed.scores["You"]).toBe(20);
    expect(isChampionshipFinished(resumed)).toBe(false);
    // Re-winning the retried finale on the SAME cup instance MUST stay totalWins === 1!
    expect(recordCupRoundResult(resumed, "race-r2-retry", { You: 10, Bot: 6 })).toBe(true);
    const retryWin = recordTierVictory(storage, "3v", resumed.cupInstanceId);
    expect(retryWin.newlyUnlocked).toBe(false);
    expect(retryWin.progress.totalWins).toBe(1);

    clearActiveChampionship(storage);
    expect(readActiveChampionship(storage)).toBeNull();

    // Winning 3V unlocked 6V tier and Interceptor 22
    const win = { progress: readCareer(storage) };
    expect(isTierUnlocked(win.progress, "6v")).toBe(true);
    expect(isTierUnlocked(win.progress, "9v")).toBe(false);
    expect(isCarUnlocked(win.progress, "r2-car-muscle-cop")).toBe(true);

    // Comparable Time Trial medals keyed by track@version:voltage:laps:mode unlock Phantom Neon at 2 medals!
    const pars = timeTrialPars("dining-loop-gp", 3, 6);
    expect(medalForTime(pars.gold - 1, pars)).toBe("gold");
    expect(medalForTime(pars.silver - 0.5, pars)).toBe("silver");
    recordTimeTrialMedal(storage, "dining-loop-gp", 6, "gold", 3, "2.0.0", false);
    expect(readCareer(storage).medals["dining-loop-gp@2.0.0:6v:3L:manual"]).toBe("gold");
    expect(isCarUnlocked(readCareer(storage), "r2-car-gt-neon")).toBe(false);
    recordTimeTrialMedal(storage, "bedroom-stunt-run", 6, "silver", 3, "2.0.0", false);
    expect(isCarUnlocked(readCareer(storage), "r2-car-gt-neon")).toBe(true);

    // HUD arcade toast formatting + strict single-banner priority
    expect(formatArcadeEventToast({ eventId: "1", announcement: "Checkpoint crossed", audio: "checkpoint", effect: "ring", cameraImpulse: 0, sourceId: null })).toBeNull();
    expect(formatArcadeEventToast({ eventId: "2", announcement: "Ordinary collision", audio: "collision", effect: "sparks", cameraImpulse: 0.1, sourceId: null })).toBe("PAINT RUB!");
    const stuntOverCorner = selectPriorityBanner({
      incomingZap: false,
      nearStunt: { kind: "corkscrew", distanceMeters: 12, inside: false },
      corner: { inside: false, distanceMeters: 18, turnRight: true, overspeed: false },
    });
    expect(stuntOverCorner?.kind).toBe("stunt");
    expect(stuntOverCorner?.label).toContain("CORKSCREW");
    const zapOverStunt = selectPriorityBanner({
      incomingZap: true,
      nearStunt: { kind: "loop", distanceMeters: 0, inside: true },
      corner: null,
    });
    expect(zapOverStunt?.kind).toBe("danger");
    expect(zapOverStunt?.label).toContain("ZAP");
  });
});
