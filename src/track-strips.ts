import type { LaneIndex, Track } from "./race";

export type TrackStripKind = "boost" | "magnet" | "volt";

export interface TrackStrip {
  readonly id: string;
  readonly kind: TrackStripKind;
  readonly fromProgress: number;
  readonly toProgress: number;
  readonly lane: LaneIndex;
}

const DINING_STRIPS: readonly TrackStrip[] = Object.freeze([
  Object.freeze({ id: "dining-boost-home", kind: "boost", fromProgress: 36, toProgress: 48, lane: 2 }),
  Object.freeze({ id: "dining-volt-home", kind: "volt", fromProgress: 52, toProgress: 76, lane: 0 }),
  Object.freeze({ id: "dining-magnet-east", kind: "magnet", fromProgress: 96, toProgress: 158, lane: 0 }),
  Object.freeze({ id: "dining-boost-table", kind: "boost", fromProgress: 194, toProgress: 206, lane: 1 }),
  Object.freeze({ id: "dining-volt-table", kind: "volt", fromProgress: 214, toProgress: 242, lane: 3 }),
  Object.freeze({ id: "dining-magnet-west", kind: "magnet", fromProgress: 268, toProgress: 324, lane: 1 }),
]);

const WORKSHOP_STRIPS: readonly TrackStrip[] = Object.freeze([
  Object.freeze({ id: "workshop-boost-back", kind: "boost", fromProgress: 34, toProgress: 45, lane: 1 }),
  Object.freeze({ id: "workshop-volt-back", kind: "volt", fromProgress: 46, toProgress: 62, lane: 2 }),
  Object.freeze({ id: "workshop-boost-under", kind: "boost", fromProgress: 98, toProgress: 110, lane: 3 }),
  Object.freeze({ id: "workshop-magnet-east", kind: "magnet", fromProgress: 132, toProgress: 162, lane: 0 }),
  Object.freeze({ id: "workshop-magnet-flyover", kind: "magnet", fromProgress: 192, toProgress: 218, lane: 1 }),
  Object.freeze({ id: "workshop-volt-descent", kind: "volt", fromProgress: 232, toProgress: 256, lane: 2 }),
  Object.freeze({ id: "workshop-boost-finish", kind: "boost", fromProgress: 248, toProgress: 260, lane: 0 }),
]);

const STRIPS_BY_TRACK: Readonly<Record<string, readonly TrackStrip[]>> = Object.freeze({
  "dining-table-run": DINING_STRIPS,
  "workshop-bench": WORKSHOP_STRIPS,
});

/** GrooveRider-inspired electrified lane strips embedded into each authored circuit. */
export function stripsForTrack(track: Pick<Track, "id">): readonly TrackStrip[] {
  return STRIPS_BY_TRACK[track.id] ?? [];
}

export function stripAt(
  track: Pick<Track, "id" | "length">,
  progress: number,
  lanes: readonly LaneIndex[],
  kind?: TrackStripKind,
): TrackStrip | null {
  for (const strip of stripsForTrack(track)) {
    if (kind !== undefined && strip.kind !== kind) continue;
    if (!lanes.includes(strip.lane)) continue;
    const span = ((strip.toProgress - strip.fromProgress) % track.length + track.length) % track.length;
    const into = ((progress - strip.fromProgress) % track.length + track.length) % track.length;
    if (into < span) return strip;
  }
  return null;
}
