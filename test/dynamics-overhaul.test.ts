import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import WebSocket from "ws";
import { DINING_TRACK, WORKSHOP_TRACK, isPlayableTrackId, trackById } from "../src/authored-track";
import { BOT_DIFFICULTY_PROFILES, botInput } from "../src/bot";
import { parseServerMessage, type ServerMessage } from "../src/multiplayer-client";
import { PROTOCOL_VERSION, parseClientCommand } from "../src/protocol";
import {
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

    // Fire Rail Zap -> locks target's lane servo for 90 ticks
    const zapped = advanceRace(state, { zapper: { throttle: 1, zap: true }, target: { throttle: 1 } });
    expect(zapped.events.some((e) => e.type === "lane_locked" && e.carId === "zapper" && e.targetCarId === "target")).toBe(true);
    expect(zapped.state.cars.find((c) => c.id === "zapper")!.voltCharge).toBe(0);
    expect(zapped.state.cars.find((c) => c.id === "target")!.laneLockTicks).toBe(PROVISIONAL_GROOVERIDER.railZapLockTicks);

    // Locked target cannot change lanes
    const blocked = advanceRace(zapped.state, { zapper: { throttle: 1 }, target: { throttle: 1, laneChange: 1 } });
    expect(blocked.state.cars.find((c) => c.id === "target")!.laneTransition).toBeNull();

    // Airborne target cleanly dodges the Rail Zap
    const dodgeReady: RaceState = {
      ...state,
      cars: state.cars.map((c) => c.id === "target" ? { ...c, jumpTicks: 10 } : c),
    };
    const dodged = advanceRace(dodgeReady, { zapper: { throttle: 1, zap: true }, target: { throttle: 1 } });
    expect(dodged.events.some((e) => e.type === "lane_locked")).toBe(false);
    expect(dodged.state.cars.find((c) => c.id === "target")!.laneLockTicks).toBe(0);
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
});
