import type { PlayableTrackId } from "./authored-track";

export type ChampionshipTierId = "3v" | "6v" | "9v";
export type MedalTier = "gold" | "silver" | "bronze";

export interface ChampionshipTier {
  readonly id: ChampionshipTierId;
  readonly name: string;
  readonly voltage: 3 | 6 | 9;
  readonly difficulty: "easy" | "normal" | "hard";
  readonly laps: number;
  readonly prerequisite: ChampionshipTierId | null;
  readonly tracks: readonly PlayableTrackId[];
  readonly rewardTitle: string;
  readonly rewardCarIds: readonly string[];
}

export const CHAMPIONSHIP_TIERS: readonly ChampionshipTier[] = Object.freeze([
  Object.freeze({
    id: "3v",
    name: "3V Rookie Cup",
    voltage: 3,
    difficulty: "easy",
    laps: 3,
    prerequisite: null,
    tracks: Object.freeze(["dining-loop-gp", "bedroom-stunt-run", "kitchen-counter-blitz"] as const),
    rewardTitle: "6V Club Championship + Interceptor 22 Unlocked!",
    rewardCarIds: Object.freeze(["r2-car-muscle-cop"] as const),
  }),
  Object.freeze({
    id: "6v",
    name: "6V Club Championship",
    voltage: 6,
    difficulty: "normal",
    laps: 3,
    prerequisite: "3v",
    tracks: Object.freeze(["dining-loop-gp", "bedroom-stunt-run", "kitchen-counter-blitz", "living-room-gp"] as const),
    rewardTitle: "9V Pro Grand Prix + Chrome Vector Unlocked!",
    rewardCarIds: Object.freeze(["r2-car-prototype-chrome"] as const),
  }),
  Object.freeze({
    id: "9v",
    name: "9V Pro Grand Prix",
    voltage: 9,
    difficulty: "hard",
    laps: 4,
    prerequisite: "6v",
    tracks: Object.freeze(["dining-loop-gp", "bedroom-stunt-run", "kitchen-counter-blitz", "living-room-gp", "roof-garden-dusk", "workshop-bench"] as const),
    rewardTitle: "Grand Prix Champion Trophy + Crown 07 Gold Unlocked!",
    rewardCarIds: Object.freeze(["r2-car-club-gold"] as const),
  }),
]);

export interface ParTargets {
  readonly gold: number;
  readonly silver: number;
  readonly bronze: number;
}

/** 3-lap Time Trial medal par targets at 6V (scaled automatically for 3V/9V and lap counts). */
const BASE_LAP_PAR_SECONDS: Readonly<Record<PlayableTrackId, number>> = Object.freeze({
  "dining-loop-gp": 23.5,
  "bedroom-stunt-run": 22.0,
  "kitchen-counter-blitz": 22.5,
  "living-room-gp": 22.5,
  "roof-garden-dusk": 22.0,
  "dining-table-run": 21.0,
  "workshop-bench": 18.0,
});

export function timeTrialPars(trackId: PlayableTrackId, laps: number, voltage: 3 | 6 | 9): ParTargets {
  const scale = voltage === 3 ? 1.24 : voltage === 9 ? 0.84 : 1;
  const gold = Number((BASE_LAP_PAR_SECONDS[trackId] * laps * scale).toFixed(1));
  return {
    gold,
    silver: Number((gold * 1.12).toFixed(1)),
    bronze: Number((gold * 1.26).toFixed(1)),
  };
}

export function medalForTime(seconds: number, pars: ParTargets): MedalTier | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds <= pars.gold) return "gold";
  if (seconds <= pars.silver) return "silver";
  if (seconds <= pars.bronze) return "bronze";
  return null;
}

export interface CareerProgress {
  readonly completedTiers: readonly ChampionshipTierId[];
  readonly unlockedCars: readonly string[];
  readonly medals: Readonly<Record<string, MedalTier>>;
  readonly totalWins: number;
  /** Recorded cup instance IDs so retrying a completed finale NEVER double-counts career wins! */
  readonly recordedCupIds: readonly string[];
}

const CAREER_KEY = "slots:grooverider-career-v1";
const ACTIVE_CUP_KEY = "slots:grooverider-active-cup-v1";

export const DEFAULT_CAREER: CareerProgress = Object.freeze({
  completedTiers: Object.freeze([]),
  unlockedCars: Object.freeze([]),
  medals: Object.freeze({}),
  totalWins: 0,
  recordedCupIds: Object.freeze([]),
});

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function readCareer(storage: Pick<StorageLike, "getItem">): CareerProgress {
  try {
    const raw = storage.getItem(CAREER_KEY);
    if (!raw) return DEFAULT_CAREER;
    const parsed = JSON.parse(raw) as Partial<CareerProgress>;
    const completedTiers = Array.isArray(parsed.completedTiers)
      ? parsed.completedTiers.filter((t): t is ChampionshipTierId => t === "3v" || t === "6v" || t === "9v")
      : [];
    const unlockedCars = Array.isArray(parsed.unlockedCars)
      ? parsed.unlockedCars.filter((id): id is string => typeof id === "string")
      : [];
    const medals: Record<string, MedalTier> = {};
    if (parsed.medals && typeof parsed.medals === "object") {
      for (const [k, v] of Object.entries(parsed.medals)) {
        if (v === "gold" || v === "silver" || v === "bronze") medals[k] = v;
      }
    }
    const totalWins = typeof parsed.totalWins === "number" && Number.isFinite(parsed.totalWins) && parsed.totalWins >= 0
      ? Math.floor(parsed.totalWins)
      : 0;
    const recordedCupIds = Array.isArray(parsed.recordedCupIds)
      ? parsed.recordedCupIds.filter((id): id is string => typeof id === "string")
      : [];
    return { completedTiers, unlockedCars, medals, totalWins, recordedCupIds };
  } catch {
    return DEFAULT_CAREER;
  }
}

export function saveCareer(storage: Pick<StorageLike, "setItem">, progress: CareerProgress): void {
  try {
    storage.setItem(CAREER_KEY, JSON.stringify(progress));
  } catch {
    // Best effort persistence
  }
}

/** Enforces GrooveRider Championship tier ladder: 3V -> 6V -> 9V! */
export function isTierUnlocked(career: CareerProgress, tierId: ChampionshipTierId): boolean {
  const tier = CHAMPIONSHIP_TIERS.find((t) => t.id === tierId);
  if (tier === undefined || tier.prerequisite === null) return true;
  return career.completedTiers.includes(tier.prerequisite);
}

/** Unlock requirements for the 4 Championship Special Editions (base 8 cars are unlocked from launch). */
const CAR_UNLOCK_RULES: Readonly<Record<string, { readonly label: string; readonly check: (c: CareerProgress) => boolean }>> = Object.freeze({
  "r2-car-muscle-cop": {
    label: "Win 3V Rookie Cup",
    check: (c) => c.completedTiers.includes("3v") || c.unlockedCars.includes("r2-car-muscle-cop"),
  },
  "r2-car-prototype-chrome": {
    label: "Win 6V Club Cup",
    check: (c) => c.completedTiers.includes("6v") || c.unlockedCars.includes("r2-car-prototype-chrome"),
  },
  "r2-car-gt-neon": {
    label: "Earn 2 Time Trial Medals",
    check: (c) => Object.keys(c.medals).length >= 2 || c.unlockedCars.includes("r2-car-gt-neon"),
  },
  "r2-car-club-gold": {
    label: "Win 9V Pro GP",
    check: (c) => c.completedTiers.includes("9v") || c.unlockedCars.includes("r2-car-club-gold"),
  },
});

export function carUnlockRequirement(carId: string): string | null {
  return CAR_UNLOCK_RULES[carId]?.label ?? null;
}

export function isCarUnlocked(career: CareerProgress, carId: string): boolean {
  const rule = CAR_UNLOCK_RULES[carId];
  return rule === undefined ? true : rule.check(career);
}

export function recordTierVictory(
  storage: StorageLike,
  tierId: ChampionshipTierId,
  cupInstanceId?: string,
): { readonly progress: CareerProgress; readonly newlyUnlocked: boolean; readonly rewardTitle: string } {
  const tier = CHAMPIONSHIP_TIERS.find((t) => t.id === tierId) ?? CHAMPIONSHIP_TIERS[0]!;
  const current = readCareer(storage);
  // Idempotent per cup instance: retrying the finale after already winning this cup never duplicates totalWins!
  if (cupInstanceId !== undefined && current.recordedCupIds.includes(cupInstanceId)) {
    return { progress: current, newlyUnlocked: false, rewardTitle: tier.rewardTitle };
  }
  const newlyUnlocked = !current.completedTiers.includes(tierId);
  const completedTiers = newlyUnlocked ? [...current.completedTiers, tierId] : current.completedTiers;
  const unlockedSet = new Set([...current.unlockedCars, ...tier.rewardCarIds]);
  const recordedCupIds = cupInstanceId !== undefined
    ? [...current.recordedCupIds.slice(-31), cupInstanceId]
    : current.recordedCupIds;
  const next: CareerProgress = {
    completedTiers,
    unlockedCars: [...unlockedSet],
    medals: current.medals,
    totalWins: current.totalWins + 1,
    recordedCupIds,
  };
  saveCareer(storage, next);
  return { progress: next, newlyUnlocked, rewardTitle: tier.rewardTitle };
}

export function recordTimeTrialMedal(
  storage: StorageLike,
  trackId: PlayableTrackId,
  voltage: 3 | 6 | 9,
  medal: MedalTier,
  laps = 3,
  trackVersion = "2.0.0",
  assist = true,
): CareerProgress {
  const current = readCareer(storage);
  // Key medals strictly by track, trackVersion, voltage, laps, and assist mode so comparisons are exact!
  const key = `${trackId}@${trackVersion}:${voltage}v:${laps}L:${assist ? "assist" : "manual"}`;
  const rank = (m: MedalTier | undefined): number => (m === "gold" ? 3 : m === "silver" ? 2 : m === "bronze" ? 1 : 0);
  if (rank(medal) <= rank(current.medals[key])) return current;
  const nextMedals = { ...current.medals, [key]: medal };
  const unlocked = new Set(current.unlockedCars);
  if (Object.keys(nextMedals).length >= 2) unlocked.add("r2-car-gt-neon");
  const next: CareerProgress = {
    ...current,
    unlockedCars: [...unlocked],
    medals: nextMedals,
  };
  saveCareer(storage, next);
  return next;
}

export interface ActiveChampionship {
  /** Stable per-cup-run identifier so final-round retries NEVER double-count a career cup victory! */
  readonly cupInstanceId: string;
  readonly tier: ChampionshipTier;
  round: number;
  roundFinished: boolean;
  retriesLeft: number;
  /** Per-round scores keyed strictly by round index (0..N-1) so reload/resume can NEVER double-score a round! */
  roundScores: Record<number, Record<string, number>>;
  /** Derived total scores across all finished rounds. */
  scores: Record<string, number>;
  completedRaceIds: string[];
}

export function recomputeCupScores(cup: ActiveChampionship): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const pts of Object.values(cup.roundScores)) {
    for (const [name, value] of Object.entries(pts)) {
      totals[name] = (totals[name] ?? 0) + value;
    }
  }
  cup.scores = totals;
  return totals;
}

/** Idempotently records a finished championship round's scores under its exact round index. */
export function recordCupRoundResult(
  cup: ActiveChampionship,
  raceId: string,
  roundPts: Record<string, number>,
): boolean {
  if (cup.roundScores[cup.round] !== undefined) return false;
  cup.roundScores[cup.round] = { ...roundPts };
  cup.roundFinished = true;
  if (!cup.completedRaceIds.includes(raceId)) cup.completedRaceIds.push(raceId);
  recomputeCupScores(cup);
  return true;
}

/** Undoes the current finished round's points so the player can cleanly retry ANY round (including the finale!). */
export function undoCupCurrentRound(cup: ActiveChampionship): boolean {
  if (cup.retriesLeft <= 0 || !cup.roundFinished) return false;
  cup.retriesLeft -= 1;
  delete cup.roundScores[cup.round];
  cup.roundFinished = false;
  cup.completedRaceIds.pop();
  recomputeCupScores(cup);
  return true;
}

/** True only when EVERY distinct round (0..tracks.length - 1) has a recorded result! */
export function isChampionshipFinished(cup: ActiveChampionship): boolean {
  for (let r = 0; r < cup.tier.tracks.length; r++) {
    if (cup.roundScores[r] === undefined) return false;
  }
  return true;
}

/**
 * Prepares a saved championship for clean resume after reload:
 * - If the saved round already finished and more rounds remain, advances directly to the next unplayed round!
 * - If all distinct rounds already finished, returns null (caller clears persistence cleanly).
 */
export function prepareResumedChampionship(cup: ActiveChampionship): ActiveChampionship | null {
  if (isChampionshipFinished(cup)) return null;
  if (cup.roundFinished) {
    for (let r = 0; r < cup.tier.tracks.length; r++) {
      if (cup.roundScores[r] === undefined) {
        cup.round = r;
        cup.roundFinished = false;
        return cup;
      }
    }
    return null;
  }
  return cup;
}

let cupInstanceCounter = 0;

export function startChampionship(tierId: ChampionshipTierId): ActiveChampionship {
  const tier = CHAMPIONSHIP_TIERS.find((t) => t.id === tierId) ?? CHAMPIONSHIP_TIERS[0]!;
  cupInstanceCounter += 1;
  return {
    cupInstanceId: `cup-${tier.id}-${Date.now()}-${cupInstanceCounter}`,
    tier,
    round: 0,
    roundFinished: false,
    retriesLeft: 3,
    roundScores: {},
    scores: {},
    completedRaceIds: [],
  };
}

export function saveActiveChampionship(storage: Pick<StorageLike, "setItem">, cup: ActiveChampionship): void {
  try {
    storage.setItem(ACTIVE_CUP_KEY, JSON.stringify({
      cupInstanceId: cup.cupInstanceId,
      tierId: cup.tier.id,
      round: cup.round,
      roundFinished: cup.roundFinished,
      retriesLeft: cup.retriesLeft,
      roundScores: cup.roundScores,
      scores: cup.scores,
      completedRaceIds: cup.completedRaceIds,
    }));
  } catch { /* best effort */ }
}

export function readActiveChampionship(storage: Pick<StorageLike, "getItem">): ActiveChampionship | null {
  try {
    const raw = storage.getItem(ACTIVE_CUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      cupInstanceId?: unknown;
      tierId?: unknown;
      round?: unknown;
      roundFinished?: unknown;
      retriesLeft?: unknown;
      roundScores?: unknown;
      scores?: unknown;
      completedRaceIds?: unknown;
    };
    const tier = CHAMPIONSHIP_TIERS.find((t) => t.id === parsed.tierId);
    if (tier === undefined) return null;
    const cupInstanceId = typeof parsed.cupInstanceId === "string" && parsed.cupInstanceId.length > 0
      ? parsed.cupInstanceId
      : `cup-${tier.id}-legacy`;
    const round = typeof parsed.round === "number" && Number.isInteger(parsed.round) && parsed.round >= 0 && parsed.round < tier.tracks.length
      ? parsed.round : 0;
    const roundFinished = parsed.roundFinished === true;
    const retriesLeft = typeof parsed.retriesLeft === "number" && Number.isInteger(parsed.retriesLeft) && parsed.retriesLeft >= 0 && parsed.retriesLeft <= 3
      ? parsed.retriesLeft : 3;
    const roundScores: Record<number, Record<string, number>> = {};
    if (parsed.roundScores && typeof parsed.roundScores === "object") {
      for (const [rKey, rMap] of Object.entries(parsed.roundScores as Record<string, unknown>)) {
        const rIdx = Number(rKey);
        if (!Number.isInteger(rIdx) || rIdx < 0 || rIdx >= tier.tracks.length || !rMap || typeof rMap !== "object") continue;
        const clean: Record<string, number> = {};
        for (const [k, v] of Object.entries(rMap as Record<string, unknown>)) {
          if (typeof v === "number" && Number.isFinite(v)) clean[k] = v;
        }
        roundScores[rIdx] = clean;
      }
    }
    const completedRaceIds = Array.isArray(parsed.completedRaceIds)
      ? parsed.completedRaceIds.filter((x): x is string => typeof x === "string")
      : [];
    const cup: ActiveChampionship = { cupInstanceId, tier, round, roundFinished, retriesLeft, roundScores, scores: {}, completedRaceIds };
    recomputeCupScores(cup);
    if (Object.keys(cup.scores).length === 0 && parsed.scores && typeof parsed.scores === "object") {
      for (const [k, v] of Object.entries(parsed.scores as Record<string, unknown>)) {
        if (typeof v === "number" && Number.isFinite(v)) cup.scores[k] = v;
      }
    }
    return cup;
  } catch {
    return null;
  }
}

export function clearActiveChampionship(storage: Pick<StorageLike, "setItem" | "removeItem">): void {
  try {
    if (storage.removeItem) storage.removeItem(ACTIVE_CUP_KEY);
    else storage.setItem(ACTIVE_CUP_KEY, "");
  } catch { /* best effort */ }
}

export function championshipStandings(cup: ActiveChampionship): readonly { readonly name: string; readonly points: number }[] {
  return Object.entries(cup.scores)
    .map(([name, points]) => ({ name, points }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}
