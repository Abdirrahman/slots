import { PROVISIONAL_CORNERING, TICK_SECONDS, type CarState, type CornerPreview, type RaceState } from "./race";

import type { EventFeedback } from "./feedback";

export const SCALE_KMH_FACTOR = 11.8;

/**
 * Formats authoritative EventFeedback announcements into punchy PS2 GrooveRider arcade callouts.
 * Suppresses noisy background chatter (`Checkpoint crossed`, `Ghost state ended`, `Hazard expired`)
 * and eliminates raw internal phrases (`Ordinary collision`, `Crash: fixed obstacle`).
 * Keeps `feedbackForEvent()` untouched so all unit test contracts stay 100% green.
 */
export function formatArcadeEventToast(feedback: EventFeedback): string | null {
  const raw = feedback.announcement;
  if (raw === "Checkpoint crossed" || raw === "Ghost state ended" || raw === "Hazard expired") return null;
  if (raw === "Ordinary collision") return "PAINT RUB!";
  if (raw === "Lane change blocked") return "SLOT BLOCKED!";
  if (raw === "Crash: deslot") return "DE-SLOTTED!";
  if (raw === "Crash: fixed obstacle") return "OBSTACLE SMASH!";
  if (raw === "Crash: hazard") return "MINE BLAST!";
  if (raw === "Crash: boosted impact") return "BARGE WRECK!";
  if (raw === "boost collected") return "BOOST READY!";
  if (raw === "shield collected") return "SHIELD READY!";
  if (raw === "hazard collected") return "MINE LOADED!";
  if (raw === "Shield consumed") return "SHIELD BLOCKED!";
  if (raw === "Boosted impact") return "POWER RAM!";
  if (raw === "Carrying too much speed") return "HOT ENTRY — LIFT!";
  return raw.toUpperCase();
}

export interface BannerAlert {
  readonly arrow: string;
  readonly label: string;
  readonly detail: string;
  readonly kind: "warn" | "danger" | "stunt";
}

/**
 * Computes the single highest-priority contextual PS2 top-center banner:
 * Priority 1: Incoming Rail Zap warning (`ZAP INCOMING!`)
 * Priority 2: Approaching/active Stunt (`360° LOOP`, `360° CORKSCREW`, `CHASM JUMP`)
 * Priority 3: Approaching/active Corner (`HARD RIGHT/LEFT` / `LIFT — OVER-SPEED!`)
 * Returns null on clean straights so 85%+ of the viewport stays unobstructed.
 */
export function selectPriorityBanner(params: {
  readonly incomingZap: boolean;
  readonly nearStunt: { readonly kind: "loop" | "corkscrew" | "gap"; readonly distanceMeters: number; readonly inside: boolean } | null;
  readonly corner: { readonly inside: boolean; readonly distanceMeters: number; readonly turnRight: boolean; readonly overspeed: boolean } | null;
}): BannerAlert | null {
  if (params.incomingZap) {
    return { arrow: "⚡︎", label: "ZAP INCOMING!", detail: "PRESS SHIFT TO JUMP", kind: "danger" };
  }
  if (params.nearStunt !== null) {
    const s = params.nearStunt;
    if (s.kind === "loop") {
      return { arrow: "⟳", label: "360° LOOP — FULL THROTTLE!", detail: s.inside ? "HOLD SPEED!" : `${s.distanceMeters}m`, kind: "stunt" };
    }
    if (s.kind === "corkscrew") {
      return { arrow: "↺", label: "360° CORKSCREW — STAY PINNED!", detail: s.inside ? "BARREL ROLL!" : `${s.distanceMeters}m`, kind: "stunt" };
    }
    return { arrow: "⤴︎", label: "CHASM JUMP — HOLD SPEED!", detail: s.inside ? "AIRBORNE!" : `${s.distanceMeters}m`, kind: "stunt" };
  }
  if (params.corner !== null) {
    const c = params.corner;
    return {
      arrow: c.turnRight ? "↱" : "↰",
      label: c.inside
        ? (c.overspeed ? "LIFT — OVER-SPEED!" : `${c.turnRight ? "RIGHT" : "LEFT"} APEX`)
        : `HARD ${c.turnRight ? "RIGHT" : "LEFT"}`,
      detail: c.inside ? `${c.distanceMeters}m to exit` : `${c.distanceMeters}m`,
      kind: c.overspeed ? "danger" : "warn",
    };
  }
  return null;
}


/** Predict the distance needed to reach the actual lane's entry speed using
 * coast drag. The reaction allowance is time-based across voltage classes. */
export function cornerAdvice(corner: CornerPreview, car: CarState, activeLimit: number): Omit<BannerAlert, "arrow"> | null {
  const preview = Math.min(corner.laneLimits[car.lane], corner.laneLimits[car.laneTransition?.to ?? car.lane]);
  const target = corner.inside ? activeLimit : preview;
  const excess = car.speed ** 2 - target ** 2;
  if (car.speed <= target * (1 + PROVISIONAL_CORNERING.overspeedTolerance)) return null;
  const braking = excess / (2 * car.profile.brakingPerSecondSquared);
  const lift = braking / PROVISIONAL_CORNERING.liftBrakeFraction;
  const distance = corner.inside ? 0 : corner.distance;
  if (distance > lift + car.speed * 0.38) return null;
  const late = distance < braking + car.speed * 0.15 && car.speed > target * 1.09;
  return {
    label: late ? "Brake" : "Lift off",
    detail: "Target " + Math.floor(target * SCALE_KMH_FACTOR) + " km/h",
    kind: late ? "danger" : "warn",
  };
}


/** Warn while there is time to change lanes. Only prompt a hop when it
 * would clear the obstruction at the current speed, including at the seam. */
export function obstacleAdvice(race: RaceState, car: CarState): BannerAlert | null {
  if (car.ghost || car.shieldTicksRemaining || car.jumpTicks || car.gapAirTicks || car.speed < 1) return null;
  const lane = car.laneTransition?.phase === "changing" ? car.laneTransition.to : car.lane;
  const eta = (p: number) => ((p - car.progress + race.track.length) % race.track.length) / car.speed;
  let nearest = Infinity;
  for (const o of race.track.fixedObstacles ?? []) {
    if (o.lane === lane) nearest = Math.min(nearest, eta(o.progress));
  }
  for (const hazard of race.hazards) {
    if (hazard.lane !== lane) continue;
    const time = eta(hazard.progress);
    if ((hazard.phase === "active") === (time < hazard.ticksRemaining * TICK_SECONDS)) nearest = Math.min(nearest, time);
  }
  if (nearest > 1.15) return null;
  const canJump = !car.jumpCooldown && !car.laneTransition;
  if (nearest < 0.47 && canJump) return { arrow: "↑", label: "Jump now", detail: "Clear the obstacle", kind: "danger" };
  return {
    arrow: "!", label: "Lane " + (lane + 1) + " blocked",
    detail: car.laneLockTicks ? (canJump ? "Get ready to jump" : "Brake") : "Change lanes",
    kind: "danger",
  };
}
