import {
  PROVISIONAL_CORNERING, PROVISIONAL_DYNAMICS, PROVISIONAL_GROOVERIDER, TICK_SECONDS,
  type CarState, type CornerPreview, type RaceEvent, type RaceState,
} from "./race";

import type { EventFeedback } from "./feedback";

export const SCALE_KMH_FACTOR = 11.8;

export interface SurgeCue { readonly label: string; readonly until: number }

/** The motor takes the longest remaining bonus, including overlapping events. */
export function updateSurgeCue(current: SurgeCue | null, event: RaceEvent): SurgeCue | null {
  // Launch applies at lights-out. Other bonuses first appear on the next tick.
  const extend = (label: string, ticks: number): SurgeCue => {
    const until = event.tick + (event.type === "launch_boost" ? 0 : 1) + ticks;
    return current && current.until >= until ? current : { label, until };
  };
  switch (event.type) {
    case "crash": return null;
    case "launch_boost": return extend("Launch", event.quality === "perfect"
      ? PROVISIONAL_DYNAMICS.launchPerfectTicks : PROVISIONAL_DYNAMICS.launchGoodTicks);
    case "slingshot_activated": return extend("Slingshot", event.ticks);
    case "strip_boost": return extend("Boost rail", PROVISIONAL_GROOVERIDER.boostStripSlingshotTicks);
    case "shield_deflect": return extend("Deflect", PROVISIONAL_DYNAMICS.shieldDeflectSlingshotTicks);
    case "stunt_bonus": return extend(event.kind === "gap" ? "Gap cleared" : event.kind === "loop" ? "Loop bonus" : "Roll bonus",
      PROVISIONAL_GROOVERIDER.stuntBonusSlingshotTicks);
    default: return current;
  }
}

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

// Use a single set of stroked symbols so system emoji never replace a driving cue.
export const bannerPaths = {
  zap: "M14 2 4 14h7l-1 8 10-13h-7Z",
  loop: "M21 6v6h-6 M21 12a9 9 0 1 0-5 8",
  roll: "M3 6v6h6 M3 12a9 9 0 1 1 5 8",
  gap: "M2 19h3C12 19 10 6 18 6h3 M16 2l5 4-4 5",
  left: "M18 21v-9a4 4 0 0 0-4-4H4 M10 2 4 8l6 6",
  right: "M6 21v-9a4 4 0 0 1 4-4h10 M14 2l6 6-6 6",
  up: "M12 21V3 M5 10l7-7 7 7",
  blocked: "M12 3v11 M12 19v1",
};

export interface BannerAlert {
  readonly arrow: keyof typeof bannerPaths;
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
    return { arrow: "zap", label: "ZAP INCOMING!", detail: "Jump now", kind: "danger" };
  }
  if (params.nearStunt !== null) {
    const s = params.nearStunt;
    if (s.kind === "loop") {
      return { arrow: "loop", label: "360° LOOP — FULL THROTTLE!", detail: s.inside ? "HOLD SPEED!" : `${s.distanceMeters}m`, kind: "stunt" };
    }
    if (s.kind === "corkscrew") {
      return { arrow: "roll", label: "360° CORKSCREW — STAY PINNED!", detail: s.inside ? "BARREL ROLL!" : `${s.distanceMeters}m`, kind: "stunt" };
    }
    return { arrow: "gap", label: "CHASM JUMP — HOLD SPEED!", detail: s.inside ? "Landing ahead" : `${s.distanceMeters}m`, kind: "stunt" };
  }
  if (params.corner !== null) {
    const c = params.corner;
    return {
      arrow: c.turnRight ? "right" : "left",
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
  if (nearest < 0.47 && canJump) return { arrow: "up", label: "Jump now", detail: "Clear the obstacle", kind: "danger" };
  return {
    arrow: "blocked", label: "Lane " + (lane + 1) + " blocked",
    detail: car.laneLockTicks ? (canJump ? "Get ready to jump" : "Brake") : "Change lanes",
    kind: "danger",
  };
}
