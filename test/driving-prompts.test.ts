import { expect, test } from "bun:test";
import { instrumentSpeed, primaryItem, stickDirection } from "../src/controls";
import { cornerAdvice, obstacleAdvice, updateSurgeCue } from "../src/hud";
import { SYNTHETIC_CIRCULAR_TRACK, createRace, raceCarProfile, type CornerPreview } from "../src/race";

const profile = raceCarProfile("r2-car-club");
const race = createRace({
  track: SYNTHETIC_CIRCULAR_TRACK, configuration: { laps: 1, rules: "club", assist: false },
  cars: [{ id: "a", lane: 0, profile, speed: 18 }, { id: "b", lane: 1, profile, progress: 10 }],
});
const car = race.cars[0]!;

test("one item button prioritizes an imminent defence, respects active boosts, and never spends in trial", () => {
  const loaded = { ...car, boostCharges: 1, shieldCharges: 1, mineCharges: 1, voltCharge: 100 };
  expect(primaryItem(race, loaded)).toBe("useBoost");
  expect(primaryItem(race, { ...loaded, zapIncomingTicks: 2 })).toBe("useShield");
  expect(primaryItem(race, { ...loaded, boostTicksRemaining: 1 })).toBe("zap");
  expect(primaryItem(race, { ...loaded, boostCharges: 0, shieldTicksRemaining: 5, voltCharge: 0 })).toBe("useMine");
  expect(primaryItem(race, { ...loaded, ghost: true })).toBeNull();
  expect(primaryItem({ ...race, configuration: { laps: 1, rules: "trial" } }, loaded)).toBeNull();
});

test("one stick flick means one lane change, including jitter near the trigger", () => {
  let previous: -1 | 0 | 1 = 0;
  const edges: number[] = [];
  for (const x of [0, .2, .6, .52, .66, .4, .3, .8, .2, -.7, -.95, 0]) {
    const direction = stickDirection(x, previous);
    if (direction && previous !== direction) edges.push(direction);
    previous = direction;
  }
  expect(edges).toEqual([1, -1]);
});

test("lane warning accounts for the finish seam, jump cooldown, and clearing an obstacle", () => {
  const blocked = { ...race, track: { ...race.track, fixedObstacles: [{ id: "block", lane: 0 as const, progress: 3 }] } };
  const near = { ...car, progress: race.track.length - 2 };
  expect(obstacleAdvice(blocked, { ...near, progress: race.track.length - 12 })?.detail).toBe("Change lanes");
  expect(obstacleAdvice(blocked, near)?.label).toBe("Jump now");
  expect(obstacleAdvice(blocked, { ...near, jumpCooldown: 8 })?.detail).toBe("Change lanes");
  expect(obstacleAdvice(blocked, { ...near, lane: 1 })).toBeNull();
  expect(obstacleAdvice(blocked, { ...near, jumpTicks: 6 })).toBeNull();
  expect(obstacleAdvice(blocked, { ...near, progress: 4 })).toBeNull();
});

test("corner advice scales from lift to brake, and respects the magnet strip's actual grip", () => {
  const corner: CornerPreview = { corner: { id: "bend", fromProgress: 20, toProgress: 30, laneSpeedLimits: [18,16,14,12] },
    distance: 11, laneLimits: [12,14,16,18], inside: false };
  expect(cornerAdvice(corner, car, Infinity)?.label).toBe("Lift off");
  expect(cornerAdvice({ ...corner, distance: 3 }, car, Infinity)?.label).toBe("Brake");
  expect(cornerAdvice({ ...corner, inside: true }, car, 20)).toBeNull();
  expect(cornerAdvice(corner, { ...car, lane: 3 }, Infinity)).toBeNull();
});

test("instruments react before the next tick without predicting through collisions or pauses", () => {
  const rolling = { ...car, speed: 12 };
  expect(instrumentSpeed(rolling, 1, false, 0)).toBeGreaterThan(12);
  expect(instrumentSpeed(rolling, 0, false, 0)).toBeLessThan(12);
  expect(instrumentSpeed(rolling, 0, true, 0)).toBeLessThan(instrumentSpeed(rolling, 0, false, 0));
  expect(instrumentSpeed(rolling, 0, true, 5)).toBe(instrumentSpeed(rolling, 0, true, 2 / 30));
  expect(instrumentSpeed({ ...rolling, crashRecoveryTicksRemaining: 20 }, 1, false, 0.05)).toBe(12);
});

test("stale 15 Hz snapshots cannot reverse the displayed response to a held pedal", () => {
  const rolling = { ...car, speed: 12 };
  for (const braking of [false, true]) {
    const throttle = braking ? 0 : 1;
    let speed = rolling.speed;
    const bound = instrumentSpeed(rolling, throttle, braking, 1);
    for (let frame = 0; frame < 12; frame++) {
      const next = instrumentSpeed(rolling, throttle, braking, (frame % 4) / 60, speed);
      expect(braking ? next <= speed : next >= speed).toBeTrue();
      expect(braking ? next >= bound : next <= bound).toBeTrue();
      speed = next;
    }
    expect(speed).toBe(bound);
    const reverse = instrumentSpeed(rolling, 1 - throttle, !braking, 0, speed);
    expect(braking ? reverse > rolling.speed : reverse < rolling.speed).toBeTrue();
    expect(instrumentSpeed({ ...rolling, speed: 4, drafting: true }, throttle, braking, 0, speed)).toBe(4);
  }
});

test("only a longer remaining surge replaces the current meter label", () => {
  const event = { carId: "me", timeSeconds: 0 };
  const loop = updateSurgeCue(null, { ...event, type: "stunt_bonus", kind: "loop", stuntId: "loop", tick: 90 });
  const strip = { ...event, type: "strip_boost", stripId: "rail" } as const;
  expect(loop?.label).toBe("Loop bonus");
  expect(updateSurgeCue(loop, { ...strip, tick: 91 })).toBe(loop);
  expect(updateSurgeCue(loop, { ...strip, tick: 94 })).toBe(loop);
  expect(updateSurgeCue(loop, { ...strip, tick: 95 })?.label).toBe("Boost rail");
  expect(updateSurgeCue(loop, { ...event, type: "crash", tick: 92, cause: "deslot", sourceId: "turn" })).toBeNull();
  const launch = updateSurgeCue(null, { ...event, type: "launch_boost", quality: "perfect", tick: 0 });
  expect(updateSurgeCue(launch, { ...strip, tick: 13 })?.label).toBe("Launch");
  expect(updateSurgeCue(launch, { ...strip, tick: 14 })?.label).toBe("Boost rail");
});
