import type { LaneIndex, Track } from "./race";

export type TrackStripKind = "boost" | "magnet" | "volt";

export interface TrackStrip {
  readonly id: string;
  readonly kind: TrackStripKind;
  readonly fromProgress: number;
  readonly toProgress: number;
  readonly lane: LaneIndex;
}

const DINING_LOOP_STRIPS: readonly TrackStrip[] = Object.freeze([
  // Launch boost straight into the 360° chandelier loop (41..93)!
  Object.freeze({ id: "dl-boost-loop", kind: "boost", fromProgress: 24, toProgress: 39, lane: 1 }),
  Object.freeze({ id: "dl-volt-entry", kind: "volt", fromProgress: 12, toProgress: 36, lane: 2 }),
  Object.freeze({ id: "dl-magnet-climb", kind: "magnet", fromProgress: 122, toProgress: 158, lane: 3 }),
  // Launch boost right onto the Dining Table -> Serving Cart open chasm (227.5..247)!
  Object.freeze({ id: "dl-boost-chasm", kind: "boost", fromProgress: 208, toProgress: 225, lane: 1 }),
  Object.freeze({ id: "dl-volt-table", kind: "volt", fromProgress: 192, toProgress: 218, lane: 0 }),
  Object.freeze({ id: "dl-magnet-bowl", kind: "magnet", fromProgress: 292, toProgress: 326, lane: 3 }),
  Object.freeze({ id: "dl-boost-finish", kind: "boost", fromProgress: 334, toProgress: 352, lane: 2 }),
]);

const BEDROOM_STRIPS: readonly TrackStrip[] = Object.freeze([
  Object.freeze({ id: "br-boost-start", kind: "boost", fromProgress: 12, toProgress: 28, lane: 1 }),
  Object.freeze({ id: "br-volt-chicane", kind: "volt", fromProgress: 44, toProgress: 74, lane: 2 }),
  // Launch boost directly onto the quilted bed sneaker chasm (122.5..142)!
  Object.freeze({ id: "br-boost-bed", kind: "boost", fromProgress: 104, toProgress: 120, lane: 1 }),
  Object.freeze({ id: "br-magnet-bowl", kind: "magnet", fromProgress: 178, toProgress: 218, lane: 3 }),
  // Launch boost directly into the wide 54u 360° helical barrel-roll corkscrew (263..339)!
  Object.freeze({ id: "br-boost-corkscrew", kind: "boost", fromProgress: 244, toProgress: 261, lane: 2 }),
  Object.freeze({ id: "br-volt-exit", kind: "volt", fromProgress: 226, toProgress: 252, lane: 0 }),
]);

const KITCHEN_STRIPS: readonly TrackStrip[] = Object.freeze([
  // Launch boost straight into 360° toaster loop (34.5..84)!
  Object.freeze({ id: "kt-boost-loop", kind: "boost", fromProgress: 18, toProgress: 32, lane: 1 }),
  Object.freeze({ id: "kt-volt-floor", kind: "volt", fromProgress: 10, toProgress: 30, lane: 3 }),
  Object.freeze({ id: "kt-magnet-climb", kind: "magnet", fromProgress: 114, toProgress: 150, lane: 3 }),
  // Launch boost into Counter-to-Island open chasm (221..240)!
  Object.freeze({ id: "kt-boost-chasm", kind: "boost", fromProgress: 202, toProgress: 219, lane: 2 }),
  Object.freeze({ id: "kt-volt-island", kind: "volt", fromProgress: 244, toProgress: 266, lane: 0 }),
  Object.freeze({ id: "kt-magnet-drop", kind: "magnet", fromProgress: 270, toProgress: 308, lane: 3 }),
  Object.freeze({ id: "kt-boost-finish", kind: "boost", fromProgress: 326, toProgress: 344, lane: 1 }),
]);

const LIVING_ROOM_STRIPS: readonly TrackStrip[] = Object.freeze([
  Object.freeze({ id: "lr-volt-rug", kind: "volt", fromProgress: 18, toProgress: 44, lane: 2 }),
  Object.freeze({ id: "lr-magnet-sofa", kind: "magnet", fromProgress: 56, toProgress: 104, lane: 3 }),
  // Launch boost across Coffee-Table open chasm (178.5..198)!
  Object.freeze({ id: "lr-boost-sofa-gap", kind: "boost", fromProgress: 160, toProgress: 176, lane: 1 }),
  Object.freeze({ id: "lr-magnet-lamp", kind: "magnet", fromProgress: 206, toProgress: 236, lane: 0 }),
  // Launch boost straight into 360° Fireplace Hearth loop (261.5..312.5)!
  Object.freeze({ id: "lr-boost-hearth", kind: "boost", fromProgress: 242, toProgress: 259, lane: 2 }),
  Object.freeze({ id: "lr-volt-finish", kind: "volt", fromProgress: 318, toProgress: 340, lane: 1 }),
]);

const ROOF_GARDEN_STRIPS: readonly TrackStrip[] = Object.freeze([
  // Launch boost into 360° Pergola Fairy-Light loop (18..65.5)!
  Object.freeze({ id: "rg-boost-pergola", kind: "boost", fromProgress: 3, toProgress: 20, lane: 1 }),
  Object.freeze({ id: "rg-magnet-trellis", kind: "magnet", fromProgress: 74, toProgress: 112, lane: 3 }),
  // Launch boost across Koi Pond open chasm (130.5..148.5)!
  Object.freeze({ id: "rg-boost-koi", kind: "boost", fromProgress: 112, toProgress: 128, lane: 2 }),
  Object.freeze({ id: "rg-volt-parapet", kind: "volt", fromProgress: 160, toProgress: 196, lane: 0 }),
  Object.freeze({ id: "rg-magnet-deck", kind: "magnet", fromProgress: 224, toProgress: 266, lane: 3 }),
  Object.freeze({ id: "rg-boost-finish", kind: "boost", fromProgress: 294, toProgress: 320, lane: 1 }),
]);

const DINING_STRIPS: readonly TrackStrip[] = Object.freeze([
  Object.freeze({ id: "dining-boost-front", kind: "boost", fromProgress: 26, toProgress: 44, lane: 1 }),
  Object.freeze({ id: "dining-volt-tunnel", kind: "volt", fromProgress: 48, toProgress: 74, lane: 2 }),
  Object.freeze({ id: "dining-magnet-east", kind: "magnet", fromProgress: 96, toProgress: 138, lane: 0 }),
  Object.freeze({ id: "dining-boost-back", kind: "boost", fromProgress: 172, toProgress: 192, lane: 2 }),
  Object.freeze({ id: "dining-volt-back", kind: "volt", fromProgress: 198, toProgress: 224, lane: 1 }),
  Object.freeze({ id: "dining-magnet-west", kind: "magnet", fromProgress: 248, toProgress: 290, lane: 0 }),
]);

const WORKSHOP_STRIPS: readonly TrackStrip[] = Object.freeze([
  Object.freeze({ id: "workshop-boost-east", kind: "boost", fromProgress: 14, toProgress: 30, lane: 1 }),
  Object.freeze({ id: "workshop-magnet-east", kind: "magnet", fromProgress: 34, toProgress: 66, lane: 3 }),
  Object.freeze({ id: "workshop-volt-bridge", kind: "volt", fromProgress: 74, toProgress: 98, lane: 2 }),
  Object.freeze({ id: "workshop-boost-west", kind: "boost", fromProgress: 108, toProgress: 124, lane: 2 }),
  Object.freeze({ id: "workshop-magnet-west", kind: "magnet", fromProgress: 130, toProgress: 162, lane: 0 }),
  Object.freeze({ id: "workshop-volt-home", kind: "volt", fromProgress: 170, toProgress: 190, lane: 1 }),
]);

const STRIPS_BY_TRACK: Readonly<Record<string, readonly TrackStrip[]>> = Object.freeze({
  "dining-loop-gp": DINING_LOOP_STRIPS,
  "bedroom-stunt-run": BEDROOM_STRIPS,
  "kitchen-counter-blitz": KITCHEN_STRIPS,
  "living-room-gp": LIVING_ROOM_STRIPS,
  "roof-garden-dusk": ROOF_GARDEN_STRIPS,
  "dining-table-run": DINING_STRIPS,
  "workshop-bench": WORKSHOP_STRIPS,
});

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
    if (progressInInterval(progress, strip.fromProgress, strip.toProgress, track.length)) return strip;
  }
  return null;
}

function progressInInterval(progress: number, from: number, to: number, length: number): boolean {
  const normalized = ((progress % length) + length) % length;
  return from < to ? normalized >= from && normalized < to : normalized >= from || normalized < to;
}
