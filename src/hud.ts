import type { EventFeedback } from "./feedback";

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
    return { arrow: "⚡", label: "ZAP INCOMING!", detail: "PRESS SHIFT TO JUMP", kind: "danger" };
  }
  if (params.nearStunt !== null) {
    const s = params.nearStunt;
    if (s.kind === "loop") {
      return { arrow: "⟳", label: "360° LOOP — FULL THROTTLE!", detail: s.inside ? "HOLD SPEED!" : `${s.distanceMeters}m`, kind: "stunt" };
    }
    if (s.kind === "corkscrew") {
      return { arrow: "↺", label: "360° CORKSCREW — STAY PINNED!", detail: s.inside ? "BARREL ROLL!" : `${s.distanceMeters}m`, kind: "stunt" };
    }
    return { arrow: "⤴", label: "CHASM JUMP — HIT BOOST!", detail: s.inside ? "AIRBORNE!" : `${s.distanceMeters}m`, kind: "stunt" };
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
