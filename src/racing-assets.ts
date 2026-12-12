export interface RacingCarAsset {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly modelPath: string;
  readonly cardPath: string;
  readonly dimensions: readonly [width: number, height: number, length: number];
  readonly triangleCount: number;
  readonly wheelRadius: number;
  readonly wheelObjects: readonly string[];
  readonly liveryOverride?: {
    readonly primary: number;
    readonly accent: number;
    readonly metalness?: number;
    readonly roughness?: number;
  };
  readonly cardBadge?: string;
  readonly cardTheme?: "cop" | "chrome" | "neon" | "gold";
}

const STANDARD_WHEELS = Object.freeze([
  "wheel-front-left",
  "wheel-front-right",
  "wheel-rear-left",
  "wheel-rear-right",
] as const);

export const RACING_CAR_ASSETS: readonly RacingCarAsset[] = Object.freeze([
  Object.freeze({
    id: "r2-car-club",
    displayName: "Club 07",
    description: "Classic compact · scarlet & cream · balanced agility",
    modelPath: "/assets/models/r2-car-club.glb",
    cardPath: "/assets/cards/r2-car-club.png",
    dimensions: Object.freeze([1.04, 0.8115, 2.295] as const),
    triangleCount: 6052,
    wheelRadius: 0.23,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "r2-car-muscle",
    displayName: "Hammer 22",
    description: "Long muscle coupe · amber & charcoal · top speed",
    modelPath: "/assets/models/r2-car-muscle.glb",
    cardPath: "/assets/cards/r2-car-muscle.png",
    dimensions: Object.freeze([1.04, 0.7315, 2.625] as const),
    triangleCount: 6282,
    wheelRadius: 0.24,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "r2-car-prototype",
    displayName: "Vector 64",
    description: "Endurance prototype · cyan & white · rapid snaps",
    modelPath: "/assets/models/r2-car-prototype.glb",
    cardPath: "/assets/cards/r2-car-prototype.png",
    dimensions: Object.freeze([1.04, 0.6675, 2.615] as const),
    triangleCount: 6524,
    wheelRadius: 0.225,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "r2-car-gt",
    displayName: "Prism 91",
    description: "Angular GT · violet & lime · sharpest brakes",
    modelPath: "/assets/models/r2-car-gt.glb",
    cardPath: "/assets/cards/r2-car-gt.png",
    dimensions: Object.freeze([1.04, 0.7415, 2.575] as const),
    triangleCount: 6488,
    wheelRadius: 0.235,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "toy-car-sport",
    displayName: "Apex RS",
    description: "Slot-track roadster · cobalt blue & silver · nimble cornering",
    modelPath: "/assets/models/toy-car-sport.glb",
    cardPath: "/assets/cards/toy-car-sport.png",
    dimensions: Object.freeze([1.06, 0.66, 2.38] as const),
    triangleCount: 4800,
    wheelRadius: 0.23,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "toy-car-starter",
    displayName: "Pocket GT",
    description: "Street hatchback · coral red & cream · crisp braking",
    modelPath: "/assets/models/toy-car-starter.glb",
    cardPath: "/assets/cards/toy-car-starter.png",
    dimensions: Object.freeze([1.04, 0.72, 2.26] as const),
    triangleCount: 4600,
    wheelRadius: 0.225,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "toy-car-offroad",
    displayName: "Baja Raider",
    description: "Miniature raid truck · forest green & charcoal · heavy barger",
    modelPath: "/assets/models/toy-car-offroad.glb",
    cardPath: "/assets/cards/toy-car-offroad.png",
    dimensions: Object.freeze([1.1, 0.78, 2.36] as const),
    triangleCount: 4950,
    wheelRadius: 0.25,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "toy-car-family",
    displayName: "Touring 88",
    description: "Retro sedan · canary yellow & slate · smooth high-speed cruiser",
    modelPath: "/assets/models/toy-car-family.glb",
    cardPath: "/assets/cards/toy-car-family.png",
    dimensions: Object.freeze([1.06, 0.74, 2.42] as const),
    triangleCount: 4700,
    wheelRadius: 0.23,
    wheelObjects: STANDARD_WHEELS,
  }),
  Object.freeze({
    id: "r2-car-muscle-cop",
    displayName: "Interceptor 22",
    description: "Pursuit special · obsidian & pearl · Win 3V Rookie Cup",
    modelPath: "/assets/models/r2-car-muscle.glb",
    cardPath: "/assets/cards/r2-car-muscle.png",
    dimensions: Object.freeze([1.04, 0.7315, 2.625] as const),
    triangleCount: 6282,
    wheelRadius: 0.24,
    wheelObjects: STANDARD_WHEELS,
    liveryOverride: Object.freeze({ primary: 0x162230, accent: 0xf4f8ff, metalness: 0.72, roughness: 0.2 }),
    cardBadge: "3V CUP",
    cardTheme: "cop",
  }),
  Object.freeze({
    id: "r2-car-prototype-chrome",
    displayName: "Chrome Vector",
    description: "Mirror prototype · liquid chrome · Win 6V Club Cup",
    modelPath: "/assets/models/r2-car-prototype.glb",
    cardPath: "/assets/cards/r2-car-prototype.png",
    dimensions: Object.freeze([1.04, 0.6675, 2.615] as const),
    triangleCount: 6524,
    wheelRadius: 0.225,
    wheelObjects: STANDARD_WHEELS,
    liveryOverride: Object.freeze({ primary: 0xd8eef8, accent: 0x36e6ff, metalness: 0.92, roughness: 0.16 }),
    cardBadge: "6V CUP",
    cardTheme: "chrome",
  }),
  Object.freeze({
    id: "r2-car-gt-neon",
    displayName: "Neon Prism",
    description: "Night GP special · carbon & magenta · 2 Time Trial Medals",
    modelPath: "/assets/models/r2-car-gt.glb",
    cardPath: "/assets/cards/r2-car-gt.png",
    dimensions: Object.freeze([1.04, 0.7415, 2.575] as const),
    triangleCount: 6488,
    wheelRadius: 0.235,
    wheelObjects: STANDARD_WHEELS,
    liveryOverride: Object.freeze({ primary: 0x1d1c2e, accent: 0xff3fd8, metalness: 0.64, roughness: 0.2 }),
    cardBadge: "MEDAL",
    cardTheme: "neon",
  }),
  Object.freeze({
    id: "r2-car-club-gold",
    displayName: "Crown 07 Gold",
    description: "9V Champion edition · anodized gold · Win 9V Pro GP",
    modelPath: "/assets/models/r2-car-club.glb",
    cardPath: "/assets/cards/r2-car-club.png",
    dimensions: Object.freeze([1.04, 0.8115, 2.295] as const),
    triangleCount: 6052,
    wheelRadius: 0.23,
    wheelObjects: STANDARD_WHEELS,
    liveryOverride: Object.freeze({ primary: 0xffc838, accent: 0x182534, metalness: 0.86, roughness: 0.18 }),
    cardBadge: "9V PRO",
    cardTheme: "gold",
  }),
]);

export const DEFAULT_CAR_ASSET_ID = RACING_CAR_ASSETS[0]!.id;

export const DINING_MAP_ASSET = Object.freeze({
  id: "dining-table-run",
  modelPath: "/assets/maps/dining-table-run.glb",
  cardPath: "/assets/cards/dining-table-run.png",
});

export function isRacingCarAssetId(value: unknown): value is string {
  return typeof value === "string" && RACING_CAR_ASSETS.some((asset) => asset.id === value);
}
