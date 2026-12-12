import { motorDrag, poweredSpeed, PROVISIONAL_DYNAMICS, PROVISIONAL_GROOVERIDER, TICK_SECONDS, type CarState, type LaneChangeDirection, type RaceState } from "./race";

interface KeyboardTarget {
  readonly tagName: string;
  readonly isContentEditable: boolean;
}

export function isLaneControlKey(code: string): boolean {
  return code === "KeyA" || code === "ArrowLeft" || code === "KeyD" || code === "ArrowRight";
}

export function laneIntentForKey(code: string, repeat: boolean): LaneChangeDirection | undefined {
  if (repeat) return undefined;
  if (code === "KeyA" || code === "ArrowLeft") return -1;
  if (code === "KeyD" || code === "ArrowRight") return 1;
  return undefined;
}

export function isEditingControl(target: KeyboardTarget | null): boolean {
  return target !== null && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName));
}

export type PrimaryItem = "useBoost" | "useShield" | "useMine" | "zap";
export const ITEM_NAMES = { useBoost: "Boost", useShield: "Shield", useMine: "Mine", zap: "Zap" };

/** Both the prompt and the input handler read the same, deterministic priority.
 * Keep a direct key for each item so a player can save the suggested one. */
export function primaryItem(race: RaceState, car: CarState): PrimaryItem | null {
  if (race.configuration.rules === "trial" || car.ghost || car.result !== "racing" || car.crashRecoveryTicksRemaining) return null;
  const shield = car.shieldCharges && !car.shieldTicksRemaining;
  if (shield && car.zapIncomingTicks) return "useShield";
  if (car.boostCharges && !car.boostTicksRemaining) return "useBoost";
  if ((car.voltCharge ?? 0) >= PROVISIONAL_GROOVERIDER.voltMax && !car.jumpTicks && !car.gapAirTicks
    && race.cars.some(other => {
      if (other.id === car.id || other.ghost || other.crashRecoveryTicksRemaining || other.result !== "racing") return false;
      const ahead = (other.progress - car.progress + race.track.length) % race.track.length;
      return ahead > 0 && ahead <= PROVISIONAL_GROOVERIDER.railZapRangeProgress;
    })) return "zap";
  if (shield) return "useShield";
  return car.mineCharges ? "useMine" : null;
}

/** The stick must return through the dead band before a second swap. */
export function stickDirection(x: number, previous: -1 | 0 | 1): -1 | 0 | 1 {
  if (x >= 0.58) return 1;
  if (x <= -0.58) return -1;
  return Math.abs(x) < 0.3 ? 0 : previous;
}

/** Extrapolate instruments and engine tone for at most two ticks. The server
 * still owns progress, contacts, grip, lap timing and the displayed records. */
export function instrumentSpeed(car: CarState, throttle: number, brake: boolean, elapsed: number, previous = car.speed): number {
  if (car.result !== "racing" || car.crashRecoveryTicksRemaining || car.gapAirTicks || car.ghost
    || car.ordinaryContact || car.drafting) return car.speed;
  const dt = Math.min(2 * TICK_SECONDS, Math.max(0, elapsed) + TICK_SECONDS / 2);
  const target = brake ? 0 : poweredSpeed(car) * throttle;
  const acceleration = car.profile.accelerationPerSecondSquared * Math.max(
    car.slingshotTicks ? PROVISIONAL_DYNAMICS.slingshotAccelMultiplier : 1,
    car.apexTicks ? PROVISIONAL_DYNAMICS.apexAccelMultiplier : 1);
  // A late snapshot may still describe the old pedal state. Keep the last
  // reading only within the new prediction window and in the pedal direction.
  if (car.speed < target) {
    return Math.min(target, car.speed + acceleration * 2 * TICK_SECONDS,
      Math.max(previous, car.speed + acceleration * dt));
  }
  const drag = motorDrag(car, throttle, brake);
  return Math.max(target, car.speed - drag * 2 * TICK_SECONDS, Math.min(previous, car.speed - drag * dt));
}
