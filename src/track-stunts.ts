import type { Track } from "./race";

export type TrackStuntKind = "loop" | "corkscrew" | "gap";

export interface TrackStunt {
  readonly id: string;
  readonly kind: TrackStuntKind;
  readonly fromProgress: number;
  readonly toProgress: number;
  /** Minimum fraction of car topSpeedPerSecond required to clear without stalling/falling short. */
  readonly minSpeedFraction: number;
  /** Peak visual arc lift above ramp chord on gap jumps, in world units (tight GrooveRider hop, never floating!). */
  readonly peakLift?: number;
}

// Progress intervals synchronized to 0.5u precision with arc-length resampled geometry in stunt-tracks.ts!
const DINING_LOOP_STUNTS: readonly TrackStunt[] = Object.freeze([
  Object.freeze({
    id: "dining-chandelier-loop",
    kind: "loop",
    fromProgress: 41,
    toProgress: 93,
    minSpeedFraction: 0.74,
  }),
  Object.freeze({
    id: "dining-table-chasm",
    kind: "gap",
    fromProgress: 227.5,
    toProgress: 247,
    minSpeedFraction: 0.62,
    peakLift: 1.65,
  }),
]);

const BEDROOM_STUNTS: readonly TrackStunt[] = Object.freeze([
  Object.freeze({
    id: "bedroom-bed-chasm",
    kind: "gap",
    fromProgress: 122.5,
    toProgress: 142,
    minSpeedFraction: 0.62,
    peakLift: 1.7,
  }),
  Object.freeze({
    id: "bedroom-helical-corkscrew",
    kind: "corkscrew",
    fromProgress: 263,
    toProgress: 339,
    minSpeedFraction: 0.7,
  }),
]);

const KITCHEN_STUNTS: readonly TrackStunt[] = Object.freeze([
  Object.freeze({
    id: "kitchen-toaster-loop",
    kind: "loop",
    fromProgress: 34.5,
    toProgress: 84,
    minSpeedFraction: 0.74,
  }),
  Object.freeze({
    id: "kitchen-island-chasm",
    kind: "gap",
    fromProgress: 221,
    toProgress: 240,
    minSpeedFraction: 0.62,
    peakLift: 1.65,
  }),
]);

const LIVING_ROOM_STUNTS: readonly TrackStunt[] = Object.freeze([
  Object.freeze({
    id: "living-sofa-chasm",
    kind: "gap",
    fromProgress: 178.5,
    toProgress: 198,
    minSpeedFraction: 0.62,
    peakLift: 1.7,
  }),
  Object.freeze({
    id: "living-fireplace-loop",
    kind: "loop",
    fromProgress: 261.5,
    toProgress: 312.5,
    minSpeedFraction: 0.74,
  }),
]);

const ROOF_GARDEN_STUNTS: readonly TrackStunt[] = Object.freeze([
  Object.freeze({
    id: "garden-pergola-loop",
    kind: "loop",
    fromProgress: 18,
    toProgress: 65.5,
    minSpeedFraction: 0.74,
  }),
  Object.freeze({
    id: "garden-koi-chasm",
    kind: "gap",
    fromProgress: 130.5,
    toProgress: 148.5,
    minSpeedFraction: 0.62,
    peakLift: 1.65,
  }),
]);

const STUNTS_BY_TRACK: Readonly<Record<string, readonly TrackStunt[]>> = Object.freeze({
  "dining-loop-gp": DINING_LOOP_STUNTS,
  "bedroom-stunt-run": BEDROOM_STUNTS,
  "kitchen-counter-blitz": KITCHEN_STUNTS,
  "living-room-gp": LIVING_ROOM_STUNTS,
  "roof-garden-dusk": ROOF_GARDEN_STUNTS,
});

/** GrooveRider stunt intervals (360° vertical loops, helical corkscrews, and open-abyss chasm jumps). */
export function stuntsForTrack(track: Pick<Track, "id">): readonly TrackStunt[] {
  return STUNTS_BY_TRACK[track.id] ?? [];
}

export function stuntAt(
  track: Pick<Track, "id" | "length">,
  progress: number,
  kind?: TrackStuntKind,
): { readonly stunt: TrackStunt; readonly fraction: number } | null {
  for (const stunt of stuntsForTrack(track)) {
    if (kind !== undefined && stunt.kind !== kind) continue;
    const span = ((stunt.toProgress - stunt.fromProgress) % track.length + track.length) % track.length;
    const into = ((progress - stunt.fromProgress) % track.length + track.length) % track.length;
    if (into < span) return { stunt, fraction: span > 0 ? into / span : 0 };
  }
  return null;
}
