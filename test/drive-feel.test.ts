import { describe, expect, test } from "bun:test";
import { PLAYABLE_TRACKS, trackById } from "../src/authored-track";
import { botInput } from "../src/bot";
import {
  motorDrag,
  PROVISIONAL_DYNAMICS,
  SYNTHETIC_CIRCULAR_TRACK,
  advanceRace,
  createRace,
  gripLimit,
  raceCarProfile,
  upcomingCornerInfo,
  type CarInput,
  type RaceCarStart,
  type RaceState,
  type Track,
} from "../src/race";

function grid(cars: readonly Omit<RaceCarStart, "profile">[], track: Track = SYNTHETIC_CIRCULAR_TRACK): RaceState {
  return createRace({
    track, configuration: { laps: 2, rules: "club", assist: false },
    cars: cars.map((car) => ({ profile: raceCarProfile("r2-car-club"), ...car })),
  });
}

describe("manual slot controls", () => {
  test("cars far apart can swap slots, and a recovering ghost does not reserve a lane", () => {
    const cars = [{ id: "a", lane: 0, progress: 10 }, { id: "b", lane: 1, progress: 70 }] as const;
    let state = grid(cars);
    const change = { a: { laneChange: 1 }, b: { laneChange: -1 } } as const;
    for (let tick = 0; tick < 6; tick++) state = advanceRace(state, tick === 0 ? change : {}).state;
    expect(state.cars.map((car) => car.lane)).toEqual([1, 0]);

    const together = grid([cars[0], { ...cars[1], progress: 10 }]);
    const ghost = { ...together.cars[1]!, ghost: true, ghostMinimumTicksRemaining: 25 };
    const next = advanceRace({ ...together, cars: [together.cars[0]!, ghost] }, change);
    expect(next.state.cars.every((car) => car.laneTransition?.phase === "changing")).toBe(true);
    expect(advanceRace(together, change).state.cars.every((car) => car.laneTransition?.phase === "returning")).toBe(true);
  });

  test("a blocked lane tap preserves the draft and does not stop either motor", () => {
    const state = grid([{ id: "a", lane: 1, speed: 18 }, { id: "b", lane: 2, speed: 18 }]);
    const attempt = advanceRace({ ...state, cars: state.cars.map((car) => ({ ...car, draftCharge: 0.8 })) },
      { a: { laneChange: 1, throttle: 1 }, b: { throttle: 1 } });
    expect(attempt.events.map((event) => event.type)).toEqual(["blocked_lane_change"]);
    expect(attempt.state.cars[0]!.draftCharge).toBeGreaterThan(PROVISIONAL_DYNAMICS.slingshotThreshold);
    for (const car of attempt.state.cars) expect(car.progress).toBeCloseTo(18 / 30);
  });

  test("a barge challenges the indicated side, and an empty lane remains a normal swap", () => {
    const state = grid([
      { id: "left", lane: 0, progress: 10 },
      { id: "me", lane: 1, progress: 10 },
      { id: "right", lane: 2, progress: 11 },
    ]);
    const input = { me: { laneChange: 1, barge: true } } as const;
    const hit = advanceRace(state, input);
    expect(hit.events.map((event) => event.type)).toEqual(["side_barge"]);
    expect(hit.events[0]).toMatchObject({ targetCarId: "right", direction: 1 });
    expect(hit.state.cars[1]!.laneTransition).toBeNull();
    expect(hit.state.cars[2]!.laneTransition?.to).toBe(3);
    const boosted = advanceRace({ ...state, cars: state.cars.map(c =>
      c.id === "me" ? { ...c, boostTicksRemaining: 14 } : c) }, input);
    expect(boosted.events[0]).toMatchObject({ type: "side_barge", targetCarId: "right", direction: 1 });
    const clear = advanceRace({ ...state, cars: state.cars.slice(0, 2) }, input);
    expect(clear.state.cars[1]!.laneTransition?.to).toBe(2);
    expect(clear.state.cars[1]!.bargeCooldown).toBe(0);
  });

  test("the last percent of analogue throttle does not switch to full lift drag", () => {
    const car = grid([{ id: "driver", lane: 1 }]).cars[0]!;
    expect(motorDrag(car, 0.99, false) - motorDrag(car, 1, false)).toBeLessThan(0.4);
    expect(motorDrag(car, 0.5, false)).toBeGreaterThan(motorDrag(car, 0.95, false));
    expect(motorDrag(car, 0, false)).toBeLessThan(motorDrag(car, 0, true));
  });

  test("bumper contact holds a steady tow until the player pulls out to pass", () => {
    let state = grid([{ id: "a", lane: 1, speed: 18 }, { id: "b", lane: 1, progress: 2, speed: 17 }]);
    let contacts = 0;
    for (let tick = 0; tick < 30; tick++) {
      const step = advanceRace(state, { a: { throttle: 1 }, b: { throttle: 17 / 18 } });
      contacts += step.events.filter((event) => event.type === "ordinary_collision").length;
      state = step.state;
      expect(state.cars[0]!.speed).toBeCloseTo(17);
      expect(state.cars[1]!.progress - state.cars[0]!.progress).toBeCloseTo(2);
    }
    expect(contacts).toBe(1);
    const pass = advanceRace(state, { a: { laneChange: 1, throttle: 1 }, b: { throttle: 17 / 18 } });
    expect(pass.events.some((event) => event.type === "slingshot_activated")).toBe(true);
  });

  test("stalled loops and missed gaps retry from the approach with enough speed to clear", () => {
    const track = trackById("dining-loop-gp");
    for (const [progress, approach, exit] of [[63, 38, 93], [232, 224.5, 247]] as const) {
      let state = grid([{ id: "a", lane: 0, speed: 1, progress }], track);
      state = advanceRace(state, { a: { throttle: 0 } }).state;
      const recovery = state.cars[0]!.crashRecoveryTicksRemaining;
      expect(recovery).toBeGreaterThan(0);
      for (let tick = 0; tick < recovery; tick++) state = advanceRace(state, {}).state;
      const returned = state.cars[0]!;
      expect(returned.progress).toBeCloseTo(approach);
      expect(returned.speed).toBeCloseTo(returned.profile.topSpeedPerSecond);
      for (let tick = 0; tick < 120 && state.cars[0]!.progress <= exit; tick++) {
        state = advanceRace(state, { a: { throttle: 1 } }).state;
        expect(state.cars[0]!.crashRecoveryTicksRemaining).toBe(0);
      }
      expect(state.cars[0]!.progress).toBeGreaterThan(exit);
    }
  });

  test("re-slotting retains the lane but requires rebuilding momentum", () => {
    const track: Track = {
      ...SYNTHETIC_CIRCULAR_TRACK,
      corners: [{ id: "turn", fromProgress: 10, toProgress: 105, laneSpeedLimits: [16, 14, 12, 10] }],
    };
    let state = grid([{ id: "a", lane: 1, speed: 18, progress: 12 }], track);
    for (let i = 0; i < 90 && state.cars[0]!.crashRecoveryTicksRemaining === 0; i++) {
      state = advanceRace(state, { a: { throttle: 1 } }).state;
    }
    expect(state.cars[0]!.crashRecoveryTicksRemaining).toBeGreaterThan(0);
    const recovery = state.cars[0]!.crashRecoveryTicksRemaining;
    for (let tick = 0; tick < recovery; tick++) state = advanceRace(state, {}).state;
    expect(state.cars[0]!.ghost).toBe(true);
    expect(state.cars[0]!.lane).toBe(1);
    expect(state.cars[0]!.speed).toBeCloseTo(gripLimit(state, state.cars[0]!) * 0.6);
    for (let tick = 0; tick < 30; tick++) state = advanceRace(state, { a: { throttle: 1 } }).state;
    expect(state.cars[0]).toMatchObject({ ghost: false, deslotPressure: 0, crashRecoveryTicksRemaining: 0 });
  });
});

// A simple keyboard driver. All cues come from the current speed, current lane
// and distance to visible features, with no knowledge of future simulation ticks.
function drive(state: RaceState, brake: boolean): CarInput {
  const car = state.cars[0]!;
  const turn = upcomingCornerInfo(state.track, car.progress);
  const lift = turn !== null && (turn.inside || turn.distance < car.speed * 0.4)
    && car.speed > turn.laneLimits[car.lane] + 0.7;
  const jump = state.track.fixedObstacles?.some((o) => o.lane === car.lane
    && o.progress > car.progress && o.progress - car.progress < car.speed * 0.26);
  return { throttle: lift ? 0 : 1, brake: lift && brake, jump: jump ?? false };
}

const models = ["r2-car-club", "r2-car-muscle", "r2-car-gt", "r2-car-prototype"] as const;
for (const voltage of [3, 6, 9] as const) {
  test(`${voltage}V two-lap runs on every circuit reward corner timing and avoid bot lane spam`, () => {
    for (const { id } of PLAYABLE_TRACKS) {
      const track = trackById(id);
      const cars = ([0, 1, 2, 3] as const).map((lane) => ({
        id: `bot${lane}`, lane, profile: raceCarProfile(models[lane], voltage),
      }));
      const configuration = { laps: 2, voltage, rules: "club", assist: false } as const;
      const start = (count: number) => createRace({ track, configuration, cars: cars.slice(0, count), seed: 1 });
      let player = start(1);
      let pinned = start(1);
      let pack = start(4);
      let crashes = 0;
      let blocked = 0;
      let launchBarges = 0;
      for (let tick = 0; tick < 2700 && player.status === "racing"; tick++) {
        const run = advanceRace(player, { bot0: drive(player, voltage === 9) });
        player = run.state;
        crashes += run.events.filter((event) => event.type === "crash").length;
      }
      for (let tick = 0; tick < 2700 && pinned.status === "racing"; tick++) {
        pinned = advanceRace(pinned, { bot0: { throttle: 1 } }).state;
      }
      expect(pinned.status).toBe("finished");
      expect(player.cars[0]!.finishedAtSeconds!).toBeLessThan(pinned.cars[0]!.finishedAtSeconds! * 0.96);
      for (let tick = 0; tick < 2700 && pack.status === "racing"; tick++) {
        const step = advanceRace(pack, Object.fromEntries(pack.cars.map((car) => [car.id, botInput(pack, car.id)])));
        pack = step.state;
        blocked += step.events.filter((event) => event.type === "blocked_lane_change").length;
        if (tick < 60) launchBarges += step.events.filter((event) => event.type === "side_barge").length;
      }
      expect({ track: id, player: player.status, pack: pack.status, crashes, launchBarges })
        .toEqual({ track: id, player: "finished", pack: "finished", crashes: 0, launchBarges: 0 });
      expect(blocked).toBeLessThan(10);
    }
  });
}
