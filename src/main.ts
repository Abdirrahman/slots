import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import {
  enhanceDiningScene,
  enhanceWorkshopScene,
  type LightingMood,
  type SceneAtmosphereController,
} from "./dining-atmosphere";
import {
  buildBedroomRoom,
  buildDiningLoopRoom,
  buildKitchenRoom,
  buildLivingRoom,
  buildRoofGardenRoom,
} from "./room-builders";
import { RaceCameraRig } from "./camera-rig";
import {
  bannerPaths, cornerAdvice, formatArcadeEventToast, obstacleAdvice, SCALE_KMH_FACTOR, selectPriorityBanner,
  updateSurgeCue, type SurgeCue,
} from "./hud";
import {
  CAR_LIVERY_COLORS,
  buildEnhancedCar,
  updateEnhancedCar,
} from "./car-visuals";
import { CrashWreckManager } from "./crash-physics";
import {
  CHAMPIONSHIP_TIERS,
  carUnlockRequirement,
  championshipStandings,
  clearActiveChampionship,
  isCarUnlocked,
  isChampionshipFinished,
  isTierUnlocked,
  medalForTime,
  prepareResumedChampionship,
  readActiveChampionship,
  readCareer,
  recordCupRoundResult,
  recordTierVictory,
  recordTimeTrialMedal,
  saveActiveChampionship,
  startChampionship,
  timeTrialPars,
  undoCupCurrentRound,
  type ActiveChampionship,
  type ChampionshipTierId,
} from "./championship";
import { buildTrackCornerMarkers, buildTrackStrips, createRaceVfx } from "./race-vfx";
import { stripAt } from "./track-strips";
import { stuntAt, stuntsForTrack } from "./track-stunts";
import {
  BEDROOM_STUNT_TRACK,
  DINING_LOOP_TRACK,
  KITCHEN_BLITZ_TRACK,
  LIVING_ROOM_TRACK,
  ROOF_GARDEN_TRACK,
} from "./stunt-tracks";
import { createRaceMap } from "./race-map";
import { createSpeedLines } from "./speed-lines";
import { buildWorkshop } from "./workshop-scenery";
import "@fontsource/racing-sans-one/latin-400.css";
import "@fontsource/barlow-condensed/latin-800-italic.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow/latin-800.css";
import { createShowroom, showSpecs } from "./showroom";
import "./style.css";

import { readGhost, saveGhost, sampleGhost, scoreCupRound, type GhostRun } from "./replay";
import { RaceAudio } from "./audio";
import {
  DEFAULT_TRACK,
  PLAYABLE_TRACKS,
  WORKSHOP_TRACK,
  isPlayableTrackId,
  type PlayableTrackId,
} from "./authored-track";
import { DEFAULT_CAR_ASSET_ID, DINING_MAP_ASSET, RACING_CAR_ASSETS, isRacingCarAssetId } from "./racing-assets";
import { bestTimeKey, readBestTime, recordBestTime } from "./best-times";
import { instrumentSpeed, isEditingControl, laneIntentForKey, primaryItem, ITEM_NAMES, stickDirection } from "./controls";
import { EventFeedbackConsumer, raceEventInvolvesCar, resultTransitionFeedback, type EventFeedback } from "./feedback";

import {
  acceptSnapshot,
  RaceMotionTimeline,
  parseServerMessage,
  type ServerMessage,
  type ServerSnapshotMessage,
  type SnapshotPair,
} from "./multiplayer-client";
import { LANE_PREDICTION_TIMEOUT_MS } from "./multiplayer-config";
import { PROTOCOL_VERSION } from "./protocol";
import {
  PROVISIONAL_CORNERING,
  PROVISIONAL_DYNAMICS,
  PROVISIONAL_GROOVERIDER,
  PROVISIONAL_POWER_UPS,
  TICK_SECONDS,
  gripLimit,
  upcomingCornerInfo,
  type CarState,
  type HazardState,
  type LaneChangeDirection,
  type PowerUpOpportunityState,
  type RaceConfiguration,
  type Track,
} from "./race";
import {
  PROVISIONAL_PRESENTATION,
  raceStandings,
  sampleTrackPose,
  selectCameraCarId,
  type TrackPose,
} from "./presentation";
import {
  buildHazard,
  buildObstacle,
  buildPickup,
  buildTrackView,
  placeOnSurface,
  poseHazard,
  poseOnTrack,
  surfaceOffset,
  warningTexture,
  type PickupView,
} from "./track-view";
import { normalizeVolume, panelVisibility, parseSoloRaceOptions, parseStoredSettings, raceControlsEnabled, serializeSettings } from "./settings";

const canvas = requiredElement("race-canvas", HTMLCanvasElement);
const speedLinesCanvas = requiredElement("speed-lines", HTMLCanvasElement);
document.body.dataset.phase = "garage";
const raceCallout = requiredElement("race-callout", HTMLElement);
const leaderboard = requiredElement("race-leaderboard", HTMLOListElement);
const cameraButton = requiredElement("camera-button", HTMLButtonElement);
const pauseButton = requiredElement("pause-button", HTMLButtonElement);
const pauseOverlay = requiredElement("pause-overlay", HTMLElement);
const resumeRaceButton = requiredElement("resume-race-button", HTMLButtonElement);
const pauseSettingsButton = requiredElement("pause-settings-button", HTMLButtonElement);
const pauseGarageButton = requiredElement("pause-garage-button", HTMLButtonElement);
const modeManualBtn = requiredElement("mode-manual-btn", HTMLButtonElement);
const modeAssistBtn = requiredElement("mode-assist-btn", HTMLButtonElement);
const cupResumeButton = requiredElement("cup-resume-button", HTMLButtonElement);
const retryRoundButton = requiredElement("retry-round-button", HTMLButtonElement);
const moodButton = requiredElement("mood-button", HTMLButtonElement);
const moodSelect = requiredElement("mood-select", HTMLSelectElement);
const fullscreenButton = requiredElement("fullscreen-button", HTMLButtonElement);
const activeTrackTag = requiredElement("active-track-tag", HTMLElement);
const circuitNumber = requiredElement("circuit-number", HTMLElement);
const circuitEyebrow = requiredElement("circuit-eyebrow", HTMLElement);
const circuitTitle = requiredElement("circuit-title", HTMLElement);
const circuitMeta = requiredElement("circuit-meta", HTMLElement);
const minimapTitle = requiredElement("minimap-title", HTMLElement);
const minimapCaption = requiredElement("minimap-caption", HTMLElement);
const sceneCaption = requiredElement("scene-caption", HTMLElement);
const circuitPills = PLAYABLE_TRACKS.map(track => {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.trackId = track.id;
  button.setAttribute("aria-label", track.name);
  button.title = track.name;
  return button;
});
document.querySelector(".circuit-switcher")!.append(...circuitPills);

const CAMERA_LABELS = ["Arcade", "Bumper", "Bonnet", "Wide"] as const;
const RIVAL_CALLSIGNS = ["Apex Maya", "Turbo Rex", "Volt Jin"] as const;

const MOODS: readonly LightingMood[] = ["golden", "sunset", "night"];
const MOOD_LABELS: Readonly<Record<LightingMood, string>> = {
  golden: "Golden",
  sunset: "Sunset",
  night: "Night GP",
};

let cameraMode = 0;
let calloutUntil = 0;
let calloutKey = "";
let lastCountdown = -1;
let eventMessageUntil = 0;
let surgeCue: SurgeCue | null = null;
let lastInstrumentSpeed: number | undefined;
let snapshotTime = 0;
const actions = document.querySelector<HTMLElement>(".actions")!;
const controlDeck = document.querySelector<HTMLElement>(".control-deck")!;
const resultsPanel = document.querySelector<HTMLElement>(".results")!;

const errorMessage = requiredElement("webgl-error", HTMLElement);
const connectionMessage = requiredElement("connection-message", HTMLElement);
const setupPanel = requiredElement("setup-panel", HTMLElement);
const roomPanel = requiredElement("room-panel", HTMLElement);
const nameInput = requiredElement("guest-name", HTMLInputElement);
const roomInput = requiredElement("room-code-input", HTMLInputElement);
const soloBotCount = requiredElement("solo-bot-count", HTMLSelectElement);
const soloBotDifficulty = requiredElement("solo-bot-difficulty", HTMLSelectElement);
const presetControl = requiredElement("race-preset", HTMLSelectElement);
const voltageControl = requiredElement("race-voltage", HTMLSelectElement);
const lapsControl = requiredElement("race-laps", HTMLSelectElement);
const assistControl = requiredElement("driving-assist", HTMLInputElement);
const rulesDescription = requiredElement("rules-description", HTMLElement);
const soloSummary = requiredElement("solo-summary", HTMLElement);
const startStatus = requiredElement("start-status", HTMLElement);
const startInstructions = requiredElement("start-instructions", HTMLElement);
const drivingInstructions = requiredElement("driving-instructions", HTMLElement);
const raceOptions = document.querySelector<HTMLDetailsElement>(".setup-options")!;
const restartButton = requiredElement("restart-button", HTMLButtonElement);
const loopMarker = requiredElement("loop-marker", HTMLElement);
const laneGuide = requiredElement("lane-guide", HTMLElement);
const itemAction = requiredElement("item-action", HTMLElement);
const garageButton = requiredElement("garage-button", HTMLButtonElement);
const speedValue = requiredElement("speed-value", HTMLElement);
const gripValue = requiredElement("grip-value", HTMLElement);
const gripMeter = requiredElement("grip-meter", HTMLMeterElement);
const inventoryValue = requiredElement("inventory-value", HTMLElement);
const sectorValue = requiredElement("sector-value", HTMLElement);
const cupValue = requiredElement("cup-value", HTMLElement);

const cornerRadar = requiredElement("corner-radar", HTMLElement);
const cornerArrow = requiredElement("corner-arrow", SVGPathElement);
const cornerLabel = requiredElement("corner-label", HTMLElement);
const cornerDistance = requiredElement("corner-distance", HTMLElement);
const flowBadge = requiredElement("flow-badge", HTMLElement);
const laneGripCells = [...document.querySelectorAll<HTMLElement>("#lane-grip-strip > span")];

const voltMeter = requiredElement("volt-meter", HTMLElement);
const voltLabel = requiredElement("volt-label", HTMLElement);
const voltFill = requiredElement("volt-fill", HTMLElement);
const laneLockWarning = requiredElement("lane-lock-warning", HTMLElement);
const zapIncomingWarning = requiredElement("zap-incoming-warning", HTMLElement);
const voltageBadge = requiredElement("voltage-badge", HTMLElement);
const speedArcPath = document.getElementById("speed-arc") as SVGPathElement | null;
const voltArcPath = document.getElementById("volt-arc") as SVGPathElement | null;
const careerStatus = requiredElement("career-status", HTMLElement);
const unlockBanner = requiredElement("unlock-banner", HTMLElement);
const careerButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-tier]")];

const slingshotMeter = requiredElement("slingshot-meter", HTMLElement);
const surgeTitle = document.querySelector<HTMLElement>(".slingshot-head span")!;
const slingshotLabel = requiredElement("slingshot-label", HTMLElement);
const slingshotFill = requiredElement("slingshot-fill", HTMLElement);

const launchHud = requiredElement("launch-hud", HTMLElement);
const launchNeedle = requiredElement("launch-needle", HTMLElement);
const launchReadout = requiredElement("launch-readout", HTMLElement);

const itemDock = requiredElement("item-dock", HTMLElement);
const resultsHeading = requiredElement("results-heading", HTMLElement);
const telemetryGrid = requiredElement("telemetry-grid", HTMLElement);
const statTopSpeed = requiredElement("stat-top-speed", HTMLElement);
const statSlingshots = requiredElement("stat-slingshots", HTMLElement);
const statApexes = requiredElement("stat-apexes", HTMLElement);
const statBestSector = requiredElement("stat-best-sector", HTMLElement);

const heldControls = new Set<string>();
// Pause sends neutral input, but a held keyboard pedal won't generate a new keydown on resume.
const keyboardPedals = new Set<string>();
const pedalCodes = new Set(["KeyW", "ArrowUp", "KeyS", "ArrowDown"]);
let gamepadThrottle = 0, gamepadBrake = false;
let ghostRun: GhostRun | null = null;
let runSamples: [number, number, number][] = [];
let sectorTimes: number[] = [];
let lastSectorAt = 0;
const sectorEvents = new Set<string>();
let activeCup: ActiveChampionship | null = null;
const lastRacingSpeed = new Map<string, number>();
let lastLocalStuntId: string | null = null;
const pendingCrashVisuals: { readonly carId: string; readonly cause: "fixed_obstacle" | "boosted_impact" | "hazard" | "deslot"; readonly tick: number }[] = [];
const pendingZapBolts: { readonly fromId: string; readonly toId: string }[] = [];

// Per-race local telemetry for results summary
let raceTelemetry = { topSpeedKmh: 0, slingshots: 0, apexes: 0, bestSector: Infinity };
let localLaunchRev = 0;

const soloButton = requiredElement("solo-button", HTMLButtonElement);
const createButton = requiredElement("create-button", HTMLButtonElement);
const joinButton = requiredElement("join-button", HTMLButtonElement);
const startButton = requiredElement("start-button", HTMLButtonElement);
const rematchButton = requiredElement("rematch-button", HTMLButtonElement);
const roomCodeValue = requiredElement("room-code-value", HTMLElement);
const playerList = requiredElement("player-list", HTMLUListElement);
const hostValue = requiredElement("host-value", HTMLElement);
const resultList = requiredElement("result-list", HTMLOListElement);
const lapValue = requiredElement("lap-value", HTMLElement);
const statusValue = requiredElement("status-value", HTMLElement);
const timeValue = requiredElement("time-value", HTMLElement);
const eventMessage = requiredElement("event-message", HTMLElement);
const bestTimeValue = requiredElement("best-time-value", HTMLElement);
const positionValue = requiredElement("position-value", HTMLElement);
const gapAheadValue = requiredElement("gap-ahead-value", HTMLElement);
const gapBehindValue = requiredElement("gap-behind-value", HTMLElement);
const boostMeter = requiredElement("boost-meter", HTMLElement);
const boostValue = requiredElement("boost-value", HTMLElement);
const effectList = requiredElement("effect-list", HTMLUListElement);
const deslotWarning = requiredElement("deslot-warning", HTMLElement);
const settingsButton = requiredElement("settings-button", HTMLButtonElement);
const creditsButton = requiredElement("credits-button", HTMLButtonElement);
const settingsPanel = requiredElement("settings-panel", HTMLElement);
const creditsPanel = requiredElement("credits-panel", HTMLElement);
const muteControl = requiredElement("mute-control", HTMLInputElement);
const volumeControl = requiredElement("volume-control", HTMLInputElement);
const volumeValue = requiredElement("volume-value", HTMLOutputElement);
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const garagePanel = requiredElement("garage-panel", HTMLElement);
const carGrid = requiredElement("car-grid", HTMLElement);
const assetStatus = requiredElement("asset-status", HTMLElement);
const assetRetry = requiredElement("asset-retry", HTMLButtonElement);

const CAR_SELECTION_KEY = "slots:selected-car";
const TRACK_SELECTION_KEY = "slots:selected-track";
const MOOD_KEY = "slots:lighting-mood";
let selectedCarAssetId = readLocal(CAR_SELECTION_KEY) ?? DEFAULT_CAR_ASSET_ID;
if (!isRacingCarAssetId(selectedCarAssetId) || !isCarUnlocked(readCareer(localStorage), selectedCarAssetId)) {
  selectedCarAssetId = DEFAULT_CAR_ASSET_ID;
}
const storedTrack = readLocal(TRACK_SELECTION_KEY);
let selectedTrackId: PlayableTrackId = isPlayableTrackId(storedTrack) ? storedTrack : "dining-loop-gp";
const storedMood = readLocal(MOOD_KEY);
let activeMood: LightingMood = storedMood === "sunset" || storedMood === "night" ? storedMood : "golden";
let assetsReady = false;
let onTrackChange: ((id: PlayableTrackId) => void) | null = null;
let onMoodChange: ((mood: LightingMood) => void) | null = null;

assetRetry.addEventListener("click", () => location.reload());

const LAST_ROOM_KEY = "slots:last-room";
const SETTINGS_KEY = "slots:settings";
const CAR_PROFILE_ID = "balanced-v1";
const TOKEN_KEY_PREFIX = "slots:reconnect-token:";
const MAX_RECONNECT_ATTEMPTS = 3;
const PROTOCOL_CLOSE_CODE = 4002;
const RECONNECT_DELAYS_MS = [200, 500, 900] as const;

let sequence = 0;
let snapshots: SnapshotPair | null = null;
const motionTimeline = new RaceMotionTimeline();
let predictedLaneChange: LaneChangeDirection | undefined;
let predictedLaneSequence: number | null = null;
let predictedLaneAt = 0;
let protocolFailure = false;
let reconnectAttempts = 0;
let reconnecting = false;
let pendingSetup = false;
let pendingAutoSoloStart = false;
let identity: Extract<ServerMessage, { type: "identity" }> | null = null;
let socket!: WebSocket;
const feedbackConsumer = new EventFeedbackConsumer();
const feedbackQueue: EventFeedback[] = [];
const recordedRaces = new Set<string>();
const PICKUP_HEIGHT = 0.95;
let openPanel: "closed" | "settings" | "credits" | "pause" = "closed";
let settings = parseStoredSettings(readLocal(SETTINGS_KEY));
const raceAudio = new RaceAudio(settings);
raceAudio.setTrackTheme(selectedTrackId);

cameraButton.addEventListener("click", cycleCamera);
function cycleCamera(): void {
  cameraMode = (cameraMode + 1) % CAMERA_LABELS.length;
  cameraButton.innerHTML = `${CAMERA_LABELS[cameraMode]} <kbd>C</kbd>`;
  raceAudio.playMenu();
  if (["countdown", "racing"].includes(document.body.dataset.phase ?? "")) canvas.focus({ preventScroll: true });
}

moodButton.addEventListener("click", cycleMood);
moodSelect.addEventListener("change", () => setMood(moodSelect.value as LightingMood));
function cycleMood(): void {
  const next = MOODS[(MOODS.indexOf(activeMood) + 1) % MOODS.length]!;
  setMood(next);
  raceAudio.playMenu();
  if (["countdown", "racing"].includes(document.body.dataset.phase ?? "")) canvas.focus({ preventScroll: true });
}
function setMood(mood: LightingMood): void {
  activeMood = mood;
  writeLocal(MOOD_KEY, mood);
  applyMoodUi(mood);
  onMoodChange?.(mood);
}
function applyMoodUi(mood: LightingMood): void {
  document.body.dataset.mood = mood;
  moodButton.innerHTML = `${MOOD_LABELS[mood]} <kbd>L</kbd>`;
  moodSelect.value = mood;
}

function shiftCircuit(direction: number): void {
  const next = circuitPills.findIndex(button => button.dataset.trackId === selectedTrackId) + direction;
  circuitPills[(next + circuitPills.length) % circuitPills.length]!.click();
}
requiredElement("track-prev", HTMLButtonElement).onclick = () => shiftCircuit(-1);
requiredElement("track-next", HTMLButtonElement).onclick = () => shiftCircuit(1);
for (const pill of circuitPills) {
  pill.addEventListener("click", () => {
    const id = pill.dataset.trackId;
    if (!isPlayableTrackId(id) || id === selectedTrackId) return;
    selectedTrackId = id;
    writeLocal(TRACK_SELECTION_KEY, id);
    applyCircuitLabels(id);
    onTrackChange?.(id);
    void raceAudio.activate().then(() => raceAudio.playMenu());
  });
}

function applyCircuitLabels(id: PlayableTrackId): void {
  const meta = PLAYABLE_TRACKS.find((entry) => entry.id === id) ?? PLAYABLE_TRACKS[0]!;
  for (const pill of circuitPills) pill.setAttribute("aria-pressed", String(pill.dataset.trackId === meta.id));
  activeTrackTag.textContent = meta.name;
  circuitNumber.textContent = meta.number;
  circuitEyebrow.textContent = meta.eyebrow;
  circuitTitle.textContent = meta.name;
  createRaceMap(requiredElement("track-preview", HTMLCanvasElement), meta.track)([], null, new Map());
  circuitMeta.replaceChildren(...meta.meta.map((text) => {
    const span = document.createElement("span");
    span.textContent = text;
    return span;
  }));
  minimapTitle.textContent = meta.name;
  minimapCaption.textContent = `${meta.eyebrow} / ${meta.number}`;
  sceneCaption.innerHTML = `<span>${meta.name.toUpperCase()}</span>${meta.subtitle}`;
}

fullscreenButton.addEventListener("click", () => {
  const action = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  void action?.catch(() => { fullscreenButton.title = "Use your browser's fullscreen shortcut"; });
  if (["countdown", "racing"].includes(document.body.dataset.phase ?? "")) canvas.focus({ preventScroll: true });
});
document.addEventListener("fullscreenchange", () => {
  const label = document.fullscreenElement ? "Exit fullscreen" : "Enter fullscreen";
  fullscreenButton.setAttribute("aria-label", label); fullscreenButton.title = label;
  if (["countdown", "racing"].includes(document.body.dataset.phase ?? "")) canvas.focus({ preventScroll: true });
});
for (const control of document.querySelectorAll("button, select, summary")) {
  if (control !== cameraButton && control !== moodButton) control.addEventListener("click", () => raceAudio.playMenu());
}

muteControl.checked = settings.muted;
volumeControl.value = String(settings.volume);
volumeValue.value = `${Math.round(settings.volume * 100)}%`;
const rememberedRoom = readSession(LAST_ROOM_KEY);
if (rememberedRoom !== null) roomInput.value = rememberedRoom;
buildGarage();
applyCircuitLabels(selectedTrackId);
applyMoodUi(activeMood);
connect();
window.setInterval(() => {
  if (canControlRace() || canRevCountdown()) sendInput();
}, 100);

soloButton.addEventListener("click", () => { activeCup = null; sendSetup("create_solo_race"); });
function launchChampionshipTier(tierId: ChampionshipTierId, resumed?: ActiveChampionship): void {
  if (resumed === undefined && !isTierUnlocked(readCareer(localStorage), tierId)) {
    showConnectionMessage("Win the previous Championship Cup to unlock this voltage tier.");
    return;
  }
  const cup = resumed !== undefined ? prepareResumedChampionship(resumed) : startChampionship(tierId);
  if (cup === null) {
    clearActiveChampionship(localStorage);
    refreshCareerUi();
    return;
  }
  activeCup = cup;
  saveActiveChampionship(localStorage, activeCup);
  const trackId = activeCup.tier.tracks[activeCup.round] ?? activeCup.tier.tracks[0]!;
  selectedTrackId = trackId;
  applyCircuitLabels(trackId);
  onTrackChange?.(trackId);
  voltageControl.value = String(activeCup.tier.voltage);
  lapsControl.value = String(activeCup.tier.laps);
  soloBotCount.value = "3";
  soloBotDifficulty.value = activeCup.tier.difficulty;
  if (presetControl.value === "trial") presetControl.value = "club";
  updateRaceOptions();
  refreshCareerUi();
  sendSetup("create_solo_race");
}
for (const btn of careerButtons) {
  btn.addEventListener("click", () => {
    void raceAudio.activate();
    const tier = btn.dataset.tier as ChampionshipTierId;
    launchChampionshipTier(tier);
  });
}
cupResumeButton.addEventListener("click", () => {
  void raceAudio.activate();
  const saved = readActiveChampionship(localStorage);
  if (saved !== null) launchChampionshipTier(saved.tier.id, saved);
});
type MenuMode = "arcade" | "cup" | "trial" | "versus";
const modeButtons = document.querySelectorAll<HTMLButtonElement>("[data-mode]");
let menuMode: MenuMode = "arcade";
const menuNames = { arcade: "Quick race", cup: "Championship", trial: "Time trial", versus: "Private race" };
function selectMode(mode: MenuMode, keepOptions = false): void {
  menuMode = mode;
  setupPanel.dataset.mode = mode;
  for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  requiredElement("setup-title", HTMLElement).textContent = menuNames[mode];
  requiredElement("track-selector", HTMLElement).hidden = mode === "cup";
  requiredElement("cup-select", HTMLElement).hidden = mode !== "cup";
  requiredElement("multiplayer", HTMLElement).hidden = mode !== "versus";
  soloButton.hidden = mode === "versus" || mode === "cup";
  soloButton.textContent = mode === "trial" ? "Start time trial" : "Start race";
  if (!keepOptions) raceOptions.open = false;
  raceOptions.hidden = mode === "cup";
  if (mode === "trial") presetControl.value = "trial";
  else if (presetControl.value === "trial") presetControl.value = "club";
  updateRaceOptions();
}
for (const button of modeButtons) button.onclick = () => selectMode(button.dataset.mode as MenuMode);
const applyOptions = requiredElement("apply-options", HTMLButtonElement);
const raceTuning = setupPanel.querySelector<HTMLElement>(".race-tuning")!;
const optionsSummary = raceOptions.querySelector("summary")!;
// Move the actual controls so mouse, keyboard and pad edit the same values.
raceOptions.ontoggle = () => {
  if (raceOptions.open) {
    raceOptions.querySelector(".setup-drawer")!.before(raceTuning);
    raceOptions.scrollTop = 0;
    if (document.body.dataset.input === "pad") lapsControl.focus({ preventScroll: true });
  } else {
    requiredElement("track-selector", HTMLElement).append(raceTuning);
  }
};
applyOptions.onclick = () => {
  raceOptions.open = false;
  (menuMode === "versus" ? createButton : soloButton).focus({ preventScroll: true });
};
presetControl.addEventListener("change", () => {
  if (presetControl.value === "trial") selectMode("trial", true);
  else if (menuMode === "trial") selectMode("arcade", true);
});
restartButton.onclick = () => {
  setPanel("closed");
  restartSoloRoomForTrack(selectedTrackId);
};
modeManualBtn.addEventListener("click", () => {
  assistControl.checked = false;
  updateRaceOptions();
});
modeAssistBtn.addEventListener("click", () => {
  assistControl.checked = true;
  updateRaceOptions();
});
pauseButton.addEventListener("click", () => {
  void raceAudio.activate();
  setPanel(openPanel === "pause" ? "closed" : "pause");
});
resumeRaceButton.addEventListener("click", () => setPanel("closed"));
pauseSettingsButton.addEventListener("click", () => setPanel("settings"));
requiredElement("settings-done", HTMLButtonElement).onclick = () => {
  const phase = snapshots?.current.state.phase;
  setPanel(phase === "racing" || phase === "countdown" ? "pause" : "closed");
};
pauseGarageButton.addEventListener("click", () => { forgetReconnect(); location.reload(); });
garageButton.addEventListener("click", () => {
  if (activeCup !== null && isChampionshipFinished(activeCup)) clearActiveChampionship(localStorage);
  forgetReconnect();
  location.reload();
});
function updateRaceOptions(): void {
  const trial = presetControl.value === "trial";
  soloBotCount.disabled = trial; soloBotDifficulty.disabled = trial;
  createButton.hidden = trial;
  modeManualBtn.setAttribute("aria-pressed", String(!assistControl.checked));
  modeAssistBtn.setAttribute("aria-pressed", String(assistControl.checked));
  rulesDescription.textContent = trial
    ? "No items, no bots. Race your personal-best ghost and earn Gold/Silver/Bronze par medals."
    : presetControl.value === "party"
      ? "Shared pickups with comeback item odds. Draft + switch lane to Slingshot; chain 3 clean corners for a free Boost."
      : "Full 4-car stunt racing with 360° loops, helical corkscrews, open-abyss jumps, and telegraphed Rail Zaps.";
  soloSummary.textContent = trial ? "Solo run  /  Personal best ghost" : menuMode === "arcade"
    ? `${soloBotCount.value} ${soloBotDifficulty.value} rival${soloBotCount.value === "1" ? "" : "s"}  /  ${presetControl.value} rules` : "";
  startInstructions.textContent = assistControl.checked
    ? document.body.dataset.input === "pad" ? "Auto pedals. LB / RB to pass or barge. X for manual." : "Automatic gas and braking. Tap a lane to pass or barge."
    : document.body.dataset.input === "pad"
      ? "RT for gas, LT to brake. X for assist. A to start."
      : window.matchMedia("(pointer: coarse)").matches
        ? "Hold Gas to accelerate. Lift before turns. Tap an arrow to pass or barge."
        : "Hold W or ↑ for gas. Lift before turns. S or ↓ brakes.";
}
for (const control of [presetControl, voltageControl, lapsControl, assistControl, soloBotCount, soloBotDifficulty]) control.addEventListener("change", updateRaceOptions);
selectMode("arcade");
createButton.addEventListener("click", () => sendSetup("create_room"));
joinButton.addEventListener("click", () => sendSetup("join_room"));
startButton.addEventListener("click", () => {
  if (assetsReady && snapshots?.current.state.canStartRace === true) send({ type: "start_race" });
});
function restartSoloRoomForTrack(nextTrack: PlayableTrackId): void {
  selectedTrackId = nextTrack;
  applyCircuitLabels(nextTrack);
  onTrackChange?.(nextTrack);
  snapshots = null;
  identity = null;
  clearLocalInput();
  calloutKey = ""; lastCountdown = -1;
  forgetReconnect();
  pendingSetup = false;
  pendingAutoSoloStart = true;
  const oldSocket = socket;
  connect();
  oldSocket.close();
  canvas.focus();
}
retryRoundButton.addEventListener("click", () => {
  void raceAudio.activate();
  if (!assetsReady || activeCup === null || !undoCupCurrentRound(activeCup)) return;
  saveActiveChampionship(localStorage, activeCup);
  refreshCareerUi();
  restartSoloRoomForTrack(activeCup.tier.tracks[activeCup.round]!);
});
rematchButton.addEventListener("click", () => {
  void raceAudio.activate();
  const message = snapshots?.current;
  if (assetsReady && message?.state.canRematch === true && message.raceId !== null) {
    if (activeCup !== null && activeCup.round < activeCup.tier.tracks.length - 1) {
      activeCup.round += 1;
      activeCup.roundFinished = false;
      saveActiveChampionship(localStorage, activeCup);
      refreshCareerUi();
      restartSoloRoomForTrack(activeCup.tier.tracks[activeCup.round]!);
      return;
    }
    if (activeCup !== null) {
      activeCup = null;
      clearActiveChampionship(localStorage);
      refreshCareerUi();
    }
    send({ type: "rematch", raceId: message.raceId });
    canvas.focus();
  }
});
settingsButton.addEventListener("click", () => { void raceAudio.activate(); setPanel(panelVisibility(openPanel === "pause" ? "closed" : openPanel, "settings")); });
creditsButton.addEventListener("click", () => { void raceAudio.activate(); setPanel(panelVisibility(openPanel === "pause" ? "closed" : openPanel, "credits")); });
muteControl.addEventListener("change", updateAudioSettings);
volumeControl.addEventListener("input", updateAudioSettings);
for (const button of [soloButton, createButton, joinButton, startButton]) button.addEventListener("click", () => { void raceAudio.activate(); });

const context = canvas.getContext("webgl2", { antialias: true, alpha: true });
if (context === null) showWebGlFailure();
else void startPresentation(context).catch((error: unknown) => {
  assetsReady = false;
  disableNetworkControls();
  assetStatus.hidden = false;
  assetStatus.firstElementChild!.textContent = `Unable to load the race assets. ${error instanceof Error ? error.message : "Please retry."}`;
  assetRetry.hidden = false;
});

function connect(): void {
  sequence = 0;
  identity = null;
  const connection = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  socket = connection;
  updateSetupControls();
  connection.addEventListener("open", () => {
    if (connection !== socket) return;
    const roomCode = readSession(LAST_ROOM_KEY);
    const token = roomCode === null ? null : readSession(`${TOKEN_KEY_PREFIX}${roomCode}`);
    if (pendingAutoSoloStart) {
      pendingAutoSoloStart = false;
      reconnecting = false;
      updateSetupControls();
      connectionMessage.hidden = true;
      sendSetup("create_solo_race");
    } else if (roomCode !== null && token !== null) {
      reconnecting = true;
      showConnectionMessage("Restoring Room connection…");
      send({ type: "reconnect", roomCode, reconnectToken: token });
    } else {
      reconnecting = false;
      updateSetupControls();
      connectionMessage.hidden = true;
    }
  });
  connection.addEventListener("message", (event) => {
    if (connection !== socket) return;
    try {
      receiveServerMessage(parseServerMessage(String(event.data)));
    } catch (error) {
      protocolFailure = true;
      showConnectionMessage(error instanceof Error ? error.message : "Incompatible server protocol");
      connection.close(PROTOCOL_CLOSE_CODE, "Incompatible server protocol");
    }
  });
  connection.addEventListener("close", (event) => {
    if (connection !== socket) return;
    pendingSetup = false;
    disableNetworkControls();
    startStatus.textContent = "Race server disconnected. Reload to try again.";
    clearLocalInput();
    if (protocolFailure || event.code === 1002 || event.code === PROTOCOL_CLOSE_CODE) {
      showConnectionMessage(`Protocol incompatible: ${event.reason || "client and server versions differ"}`);
      return;
    }
    const roomCode = readSession(LAST_ROOM_KEY);
    const token = roomCode === null ? null : readSession(`${TOKEN_KEY_PREFIX}${roomCode}`);
    if (roomCode !== null && token !== null && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      const delay = RECONNECT_DELAYS_MS[reconnectAttempts]!;
      reconnectAttempts += 1;
      showConnectionMessage(`Connection lost. Reconnecting (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})…`);
      window.setTimeout(connect, delay);
      return;
    }
    showConnectionMessage("Connection lost. Create or join a Room when the server is available.");
  });
  connection.addEventListener("error", () => {
    if (connection === socket) showConnectionMessage("Unable to connect to the Room server.");
  });
}

function receiveServerMessage(message: ServerMessage): void {
  if (message.type === "error") {
    pendingSetup = false;
    if (message.code === "invalid_command" && /protocol|version/iu.test(message.message)) {
      protocolFailure = true;
      socket.close(PROTOCOL_CLOSE_CODE, message.message);
      return;
    }
    if (reconnecting) {
      forgetReconnect();
      reconnecting = false;
      snapshots = null;
      document.body.dataset.phase = "garage";
      setupPanel.hidden = false;
      garagePanel.hidden = false;
      roomPanel.hidden = true;
    }
    updateSetupControls();
    showConnectionMessage(message.message);
    return;
  }
  if (message.type === "identity") {
    if (snapshots !== null && (snapshots.current.roomCode !== message.roomCode
      || snapshots.current.localPlayerId !== message.localPlayerId)) snapshots = null;
    identity = message;
    pendingSetup = false;
    reconnecting = false;
    reconnectAttempts = 0;
    writeSession(LAST_ROOM_KEY, message.roomCode);
    writeSession(`${TOKEN_KEY_PREFIX}${message.roomCode}`, message.reconnectToken);
    return;
  }
  if (identity === null || message.roomCode !== identity.roomCode) throw new Error("Malformed server identity state");
  if (message.type === "race_events") {
    if (snapshots?.current.raceId !== message.raceId) return;
    for (const identified of message.events) {
      const event = identified.event;
      if ((event.type === "slingshot_activated" || event.type === "stunt_bonus") && event.carId === identity.localPlayerId) raceTelemetry.slingshots += 1;
      if (event.type === "apex_exit" && event.carId === identity.localPlayerId) raceTelemetry.apexes += 1;
      if (event.type === "crash") pendingCrashVisuals.push({ carId: event.carId, cause: event.cause, tick: event.tick });
      if (event.type === "zap_fired") pendingZapBolts.push({ fromId: event.carId, toId: event.targetCarId });
      if ("carId" in event && event.carId === identity.localPlayerId) {
        surgeCue = updateSurgeCue(surgeCue, event);
      }
      if ((event.type !== "checkpoint" && event.type !== "lap") || event.carId !== identity.localPlayerId || sectorEvents.has(identified.id)) continue;
      sectorEvents.add(identified.id);
      const duration = event.timeSeconds - lastSectorAt;
      if (duration > 0 && duration < raceTelemetry.bestSector) raceTelemetry.bestSector = duration;
      const previousBest = ghostRun?.sectors[sectorTimes.length];
      const sectorDelta = previousBest === undefined ? null : duration - (previousBest - (ghostRun?.sectors[sectorTimes.length - 1] ?? 0));
      const delta = sectorDelta === null ? "" : ` · ${sectorDelta >= 0 ? "+" : ""}${sectorDelta.toFixed(3)}s vs PB`;
      sectorTimes.push(event.timeSeconds); lastSectorAt = event.timeSeconds;
      sectorValue.textContent = `Sector ${sectorTimes.length}: ${duration.toFixed(3)}s${delta}`;
      sectorValue.dataset.delta = sectorDelta === null ? "" : sectorDelta <= 0 ? "fast" : "slow";
    }
    const feedback = feedbackConsumer.consume(message.raceId, message.events, reducedMotion.matches);
    for (const item of feedback) {
      const event = message.events.find((identified) => identified.id === item.eventId)!.event;
      const concernsLocal = raceEventInvolvesCar(event, identity.localPlayerId);
      feedbackQueue.push({
        ...item,
        sourceId: "carId" in event ? event.carId : item.sourceId,
        cameraImpulse: concernsLocal ? item.cameraImpulse : 0,
      });
      if (concernsLocal) {
        if (!document.hidden) raceAudio.play(item.audio);
        const arcadeToast = formatArcadeEventToast(item);
        // The surge meter and the live corner banner own their cues.
        const shownElsewhere = ["lane-locked", "stunt-bonus", "slingshot", "strip-boost", "deslot-warning"].includes(item.audio);
        if (arcadeToast !== null && !shownElsewhere
          && (cornerRadar.hidden || cornerRadar.dataset.alert !== "stunt" || item.audio === "crash")) {
          eventMessage.textContent = arcadeToast;
          eventMessageUntil = performance.now() + 1100;
        }
      }
    }
    return;
  }
  if (message.localPlayerId !== identity.localPlayerId || message.connectionGeneration !== identity.connectionGeneration) {
    throw new Error("Malformed server identity state");
  }
  receiveSnapshot(message);
}

function sendSetup(type: "create_solo_race" | "create_room" | "join_room"): void {
  if (!assetsReady || pendingSetup || socket.readyState !== WebSocket.OPEN) return;
  raceOptions.open = false;
  const name = nameInput.value.trim() || "Player";
  if (type === "create_solo_race") {
    const options = parseSoloRaceOptions(soloBotCount.value, soloBotDifficulty.value);
    if (options === null) {
      soloBotCount.closest("details")!.open = true;
      soloBotCount.focus();
      showConnectionMessage("Choose 1 to 3 Bots and an available difficulty.");
      return;
    }
    pendingSetup = true;
    updateSetupControls();
    send({
      type, name, carAssetId: selectedCarAssetId, trackId: selectedTrackId, ...options,
      ...(presetControl.value === "trial" ? { botCount: 0 } : {}), configuration: selectedConfiguration(),
    });
  } else {
    pendingSetup = true;
    updateSetupControls();
    if (type === "create_room") send({ type, name, carAssetId: selectedCarAssetId, trackId: selectedTrackId, configuration: selectedConfiguration() });
    else send({ type, name, carAssetId: selectedCarAssetId, roomCode: roomInput.value.trim().toUpperCase() });
  }
}

function send(payload: Record<string, unknown>): number {
  const sentSequence = sequence++;
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, seq: sentSequence, ...payload }));
  }
  return sentSequence;
}

function pedalPower(): number {
  return heldControls.has("KeyW") || heldControls.has("ArrowUp") ? 1 : gamepadThrottle;
}

function isBraking(): boolean {
  return heldControls.has("KeyS") || heldControls.has("ArrowDown") || gamepadBrake;
}

function isRevvingCountdown(): boolean {
  return heldControls.has("KeyW") || heldControls.has("ArrowUp") || heldControls.has("Space") || gamepadThrottle > 0.5;
}

function sendInput(laneChange?: LaneChangeDirection, useBoost?: true, item?: "useShield" | "useMine" | "barge" | "jump" | "zap"): void {
  const raceId = snapshots?.current.raceId;
  const inCountdown = canRevCountdown();
  if ((!canControlRace() && !inCountdown) || raceId === null || raceId === undefined) return;
  const throttle = inCountdown ? (isRevvingCountdown() ? 1 : 0) : pedalPower();
  const sent = send({
    type: "input", raceId,
    throttle,
    brake: !inCountdown && isBraking(),
    ...(inCountdown || item === undefined ? {} : { [item]: true }),
    ...(inCountdown || laneChange === undefined ? {} : { laneChange }),
    ...(inCountdown || useBoost === undefined ? {} : { useBoost }),
  });
  const car = localCar();
  if (!inCountdown && laneChange !== undefined && item !== "barge" && predictedLaneChange === undefined
    && car?.laneTransition === null && car.lane + laneChange >= 0 && car.lane + laneChange <= 3 && (car.jumpTicks ?? 0) === 0 && (car.gapAirTicks ?? 0) === 0 && (car.laneLockTicks ?? 0) === 0) {
    predictedLaneChange = laneChange;
    predictedLaneSequence = sent;
    predictedLaneAt = performance.now();
    if (!document.hidden) raceAudio.playLaneSnap();
  }
}

function livePredictedLaneChange(): LaneChangeDirection | undefined {
  if (predictedLaneChange === undefined) return undefined;
  if (performance.now() - predictedLaneAt > LANE_PREDICTION_TIMEOUT_MS) {
    predictedLaneChange = undefined; predictedLaneSequence = null;
    return undefined;
  }
  return predictedLaneChange;
}

function localCar(): CarState | undefined {
  const message = snapshots?.current;
  if (message === undefined) return undefined;
  return message.state.race?.cars.find((candidate) => candidate.id === message.localPlayerId);
}

function receiveSnapshot(message: ServerSnapshotMessage): void {
  const previous = snapshots?.current;
  snapshots = acceptSnapshot(snapshots, message);
  if (snapshots.current !== message) return;
  snapshotTime = performance.now();
  motionTimeline.push(message, snapshotTime, message.state.soloConfiguration ? 1 : undefined);

  // Keep rendered track synchronized with authoritative room track
  const authoritativeTrackId = message.state.race?.track.id;
  if (isPlayableTrackId(authoritativeTrackId) && authoritativeTrackId !== selectedTrackId) {
    selectedTrackId = authoritativeTrackId;
    applyCircuitLabels(authoritativeTrackId);
    onTrackChange?.(authoritativeTrackId);
  }

  const local = message.state.players.find((player) => player.id === message.localPlayerId)!;
  const previousLocal = previous?.state.players.find((player) => player.id === previous.localPlayerId);
  const localCarState = message.state.race?.cars.find((car) => car.id === message.localPlayerId);
  const previousCar = previous?.state.race?.cars.find((car) => car.id === previous.localPlayerId);
  const resultFeedback = localCarState === undefined ? null : resultTransitionFeedback(previousCar?.result ?? null, localCarState.result);
  if (resultFeedback !== null) {
    eventMessage.textContent = resultFeedback;
    eventMessageUntil = performance.now() + 2400;
    feedbackQueue.push({
      eventId: `${message.raceId}:result:${localCarState!.id}`, announcement: resultFeedback,
      audio: localCarState!.result === "finished" ? "finish" : "crash", effect: "banner", cameraImpulse: 0, sourceId: localCarState!.id,
    });
  }
  // Track pre-crash racing speed for realistic ballistic wreck launch velocities!
  for (const c of message.state.race?.cars ?? []) {
    if (c.result === "racing" && c.crashRecoveryTicksRemaining === 0 && c.speed > 0.5) {
      lastRacingSpeed.set(c.id, c.speed);
    }
  }
  if (message.raceId !== previous?.raceId) {
    pendingCrashVisuals.length = 0; pendingZapBolts.length = 0;
    lastRacingSpeed.clear();
    lastLocalStuntId = null;
    runSamples = []; sectorTimes = []; lastSectorAt = 0; sectorEvents.clear();
    raceTelemetry = { topSpeedKmh: 0, slingshots: 0, apexes: 0, bestSector: Infinity };
    localLaunchRev = 0;
    surgeCue = null;
    lastInstrumentSpeed = undefined;
    eventMessage.textContent = ""; feedbackQueue.length = 0;
    sectorValue.textContent = "";
    sectorValue.dataset.delta = "";
    ghostRun = localCarState === undefined || message.state.race === null || message.state.configuration.rules !== "trial" ? null
      : readGhost({ getItem: readLocal, setItem: writeLocal }, recordKey(message, localCarState), message.state.race.track.length);
  }
  if (localCarState !== undefined && message.state.race !== null && message.state.phase === "racing" && localCarState.result === "racing") {
    const kmh = Math.round(localCarState.speed * SCALE_KMH_FACTOR);
    if (kmh > raceTelemetry.topSpeedKmh) raceTelemetry.topSpeedKmh = kmh;
    const seconds = message.state.race.tick * TICK_SECONDS;
    if (runSamples.length === 0 || seconds - runSamples[runSamples.length - 1]![0] >= 0.1) {
      const lane = localCarState.laneTransition === null ? localCarState.lane : localCarState.laneTransition.from + (localCarState.laneTransition.to - localCarState.laneTransition.from) * localCarState.laneTransition.progress;
      runSamples.push([seconds, localCarState.completedLaps * message.state.race.track.length + localCarState.progress, lane]);
    }
  }
  if (message.raceId !== null && message.state.phase === "results" && !recordedRaces.has(message.raceId)) {
    recordedRaces.add(message.raceId);
    updateBestTime(message, local, localCarState);
    if (message.state.race !== null && localCarState?.result === "finished" && local.bestTimeEligible && localCarState.finishedAtSeconds !== null
      && message.state.configuration.rules === "trial" && runSamples.length > 1) {
      saveGhost({ getItem: readLocal, setItem: writeLocal }, recordKey(message, localCarState), {
        version: 1, seconds: localCarState.finishedAtSeconds,
        length: message.state.race.track.length, samples: [...runSamples, [localCarState.finishedAtSeconds, localCarState.completedLaps * message.state.race.track.length, localCarState.lane]], sectors: sectorTimes,
      });
      const tid = message.state.race.track.id;
      if (isPlayableTrackId(tid)) {
        const volt = message.state.configuration.voltage ?? 6;
        const medal = medalForTime(localCarState.finishedAtSeconds, timeTrialPars(tid, message.state.configuration.laps, volt));
        if (medal !== null) {
          recordTimeTrialMedal(
            localStorage,
            tid,
            volt,
            medal,
            message.state.configuration.laps,
            message.state.race.track.version ?? "2.0.0",
            message.state.configuration.assist !== false,
          );
          unlockBanner.textContent = `🏅 ${medal.toUpperCase()} MEDAL EARNED ON ${PLAYABLE_TRACKS.find((t) => t.id === tid)?.name.toUpperCase()} (${volt}V)!`;
          unlockBanner.hidden = false;
          raceAudio.playUnlockFanfare();
          buildGarage();
        }
      }
    }
    if (activeCup !== null && message.state.race !== null) {
      const places = raceStandings(message.state.race.track, message.state.race.cars);
      const scores = scoreCupRound(places.map((place) => {
        const botIdx = message.state.configuredBots.findIndex((b) => b.id === place.carId);
        return {
          id: place.carId === message.localPlayerId ? "You" : (botIdx >= 0 ? RIVAL_CALLSIGNS[botIdx % RIVAL_CALLSIGNS.length]! : "Racer"),
          finished: message.state.race!.cars.find((car) => car.id === place.carId)!.result === "finished",
        };
      }));
      if (recordCupRoundResult(activeCup, message.raceId, scores)) {
        saveActiveChampionship(localStorage, activeCup);
        if (isChampionshipFinished(activeCup)) {
          const board = championshipStandings(activeCup);
          if (board[0]?.name === "You") {
            const reward = recordTierVictory(localStorage, activeCup.tier.id, activeCup.cupInstanceId);
            writeLocal("slots:dining-cup-winner", "1");
            unlockBanner.textContent = `🏆 ${activeCup.tier.name.toUpperCase()} CHAMPION! ${reward.rewardTitle}`;
            unlockBanner.hidden = false;
            raceAudio.playUnlockFanfare();
          }
          buildGarage();
        } else {
          refreshCareerUi();
        }
      }
    }
  }
  if (previous !== undefined && (previous.connectionGeneration !== message.connectionGeneration
    || previous.state.localRole !== message.state.localRole
    || previous.state.canControlRace && !message.state.canControlRace
    || previousLocal?.controller !== local.controller)) clearLocalInput();
  if (
    predictedLaneSequence !== null
    && message.lastProcessedInputSequence !== null
    && message.lastProcessedInputSequence >= predictedLaneSequence
  ) {
    predictedLaneChange = undefined;
    predictedLaneSequence = null;
  }
  setupPanel.hidden = true;
  garagePanel.hidden = true;
  roomPanel.hidden = false;
  connectionMessage.hidden = true;
  updateUi();
  if (!message.state.paused && message.state.phase === "countdown" && previous?.state.phase !== "countdown") {
    localLaunchRev = 0;
    if (openPanel !== "closed") setPanel("closed");
    focusRace();
  }
  if (previous?.state.paused && !message.state.paused && openPanel === "closed") restorePedals();
  else if (message.state.phase === "racing" && previous?.state.phase === "countdown") sendInput();
  if (message.state.paused && previous === undefined) setPanel("pause");
  if (message.state.phase === "results" && previous?.state.phase !== "results" && message.state.canRematch) {
    rematchButton.focus({ preventScroll: true });
    rematchButton.scrollIntoView({ block: "nearest" });
  }
}

interface CircuitStage {
  readonly id: PlayableTrackId;
  readonly track: Track;
  readonly scene: THREE.Scene;
  readonly atmosphere: SceneAtmosphereController;
  readonly startLights: readonly THREE.Mesh[];
  readonly pickups: Map<string, PickupView>;
  readonly strips: ReturnType<typeof buildTrackStrips>;
  readonly vfx: ReturnType<typeof createRaceVfx>;
  readonly wrecks: CrashWreckManager;
  readonly heroLight: THREE.PointLight;
  readonly cars: Map<string, THREE.Group>;
  readonly hazards: Map<string, THREE.Group>;
  readonly drawMap: ReturnType<typeof createRaceMap>;
  ghostCar: THREE.Group | null;
  ghostAssetId: string;
}

async function startPresentation(context: WebGL2RenderingContext): Promise<void> {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  } catch {
    showWebGlFailure();
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 230);
  const speedLines = createSpeedLines(speedLinesCanvas);
  const minimapCanvas = requiredElement("minimap", HTMLCanvasElement);

  const [diningMap, carModels] = await Promise.all([loadDiningMap(), loadCarModels()]);

  function createDiningStage(): CircuitStage {
    const scene = new THREE.Scene();
    scene.add(diningMap);
    const atmosphere = enhanceDiningScene(scene, diningMap, renderer, activeMood);
    const startLights = [0, 1, 2].map((index) => diningMap.getObjectByName(`start-light-${index}`))
      .filter((light): light is THREE.Mesh => light instanceof THREE.Mesh);
    const pickups = addTrackContent(scene, DEFAULT_TRACK);
    const strips = buildTrackStrips(DEFAULT_TRACK);
    scene.add(strips.group);
    scene.add(buildTrackCornerMarkers(DEFAULT_TRACK));
    const heroLight = new THREE.PointLight(0x70e2ff, 0, 16, 1.8);
    scene.add(heroLight);
    return {
      id: "dining-table-run",
      track: DEFAULT_TRACK,
      scene,
      atmosphere,
      startLights,
      pickups,
      strips,
      vfx: createRaceVfx(scene),
      wrecks: new CrashWreckManager(),
      heroLight,
      cars: new Map(),
      hazards: new Map(),
      drawMap: createRaceMap(minimapCanvas, DEFAULT_TRACK),
      ghostCar: null,
      ghostAssetId: "",
    };
  }

  function createProceduralStage(
    id: PlayableTrackId,
    track: Track,
    buildRoom: (s: THREE.Scene) => SceneAtmosphereController,
  ): CircuitStage {
    const scene = new THREE.Scene();
    const atmosphere = buildRoom(scene);
    const trackView = buildTrackView(track);
    scene.add(trackView.group);
    const pickups = addTrackContent(scene, track);
    const strips = buildTrackStrips(track);
    scene.add(strips.group);
    scene.add(buildTrackCornerMarkers(track));
    const heroLight = new THREE.PointLight(0x70e2ff, 0, 16, 1.8);
    scene.add(heroLight);
    return {
      id,
      track,
      scene,
      atmosphere,
      startLights: trackView.startLights,
      pickups,
      strips,
      vfx: createRaceVfx(scene),
      wrecks: new CrashWreckManager(),
      heroLight,
      cars: new Map(),
      hazards: new Map(),
      drawMap: createRaceMap(minimapCanvas, track),
      ghostCar: null,
      ghostAssetId: "",
    };
  }

  // Construct each room only when first needed. The garage owns one car,
  // independent of the set of visited tracks.
  const stages = new Map<PlayableTrackId, CircuitStage>();
  const factories: Record<PlayableTrackId, () => CircuitStage> = {
    "dining-loop-gp": () => createProceduralStage("dining-loop-gp", DINING_LOOP_TRACK, s => buildDiningLoopRoom(s, renderer, activeMood)),
    "bedroom-stunt-run": () => createProceduralStage("bedroom-stunt-run", BEDROOM_STUNT_TRACK, s => buildBedroomRoom(s, renderer, activeMood)),
    "kitchen-counter-blitz": () => createProceduralStage("kitchen-counter-blitz", KITCHEN_BLITZ_TRACK, s => buildKitchenRoom(s, renderer, activeMood)),
    "living-room-gp": () => createProceduralStage("living-room-gp", LIVING_ROOM_TRACK, s => buildLivingRoom(s, renderer, activeMood)),
    "roof-garden-dusk": () => createProceduralStage("roof-garden-dusk", ROOF_GARDEN_TRACK, s => buildRoofGardenRoom(s, renderer, activeMood)),
    "dining-table-run": createDiningStage,
    "workshop-bench": () => createProceduralStage("workshop-bench", WORKSHOP_TRACK, s => {
      buildWorkshop(s);
      return enhanceWorkshopScene(s, renderer, activeMood);
    }),
  };
  function stageFor(id: PlayableTrackId): CircuitStage {
    if (!stages.has(id)) stages.set(id, factories[id]());
    return stages.get(id)!;
  }
  let stage = stageFor(selectedTrackId);
  const cameraRig = new RaceCameraRig();

  const renderTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, renderTarget);
  const renderPass = new RenderPass(stage.scene, camera);
  composer.addPass(renderPass);
  // Guard HDR HalfFloat buffer against NaN or +Infinity before UnrealBloomPass so a single
  // bad specular or shader pixel can never smear solid black across the full screen.
  const sanitizePass = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        vec3 c = texel.rgb;
        float r = (c.r >= 0.0 && c.r <= 32.0) ? c.r : (c.r > 32.0 ? 32.0 : 0.0);
        float g = (c.g >= 0.0 && c.g <= 32.0) ? c.g : (c.g > 32.0 ? 32.0 : 0.0);
        float b = (c.b >= 0.0 && c.b <= 32.0) ? c.b : (c.b > 32.0 ? 32.0 : 0.0);
        float a = (texel.a >= 0.0 && texel.a <= 1.0) ? texel.a : 1.0;
        gl_FragColor = vec4(r, g, b, a);
      }`,
  });
  composer.addPass(sanitizePass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), stage.atmosphere.bloomStrength(), 0.35, stage.atmosphere.bloomThreshold());
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const showroom = createShowroom(renderer, requiredElement("studio", HTMLElement));
  let previewCar: THREE.Group | null = null;
  function syncPreviewCar(): void {
    if (previewCar !== null) disposeCarMaterials(previewCar);
    const asset = RACING_CAR_ASSETS.find(candidate => candidate.id === selectedCarAssetId)!;
    previewCar = buildEnhancedCar(asset, carModels.get(asset.id)!);
    showroom.show(previewCar);
  }
  syncPreviewCar();

  onTrackChange = (id) => {
    raceAudio.setTrackTheme(id);
    const next = stageFor(id);
    if (next === stage) return;
    stage = next;
    renderPass.scene = stage.scene;
    bloom.strength = stage.atmosphere.bloomStrength();
    bloom.threshold = stage.atmosphere.bloomThreshold();
    cameraRig.reset();

  };

  onMoodChange = (mood) => {
    for (const s of stages.values()) {
      s.atmosphere.setMood(mood);

    }
    bloom.strength = stage.atmosphere.bloomStrength();
    bloom.threshold = stage.atmosphere.bloomThreshold();
  };

  assetsReady = true;
  assetStatus.hidden = true;
  updateUi();
  updateSetupControls();
  carGrid.addEventListener("change", () => {
    syncPreviewCar();
    void raceAudio.activate().then(() => raceAudio.playMenu());
  });

  const presentationPoses = new Map<string, TrackPose>();
  const carColorMap = new Map<string, string>();
  let followedCameraCarId: string | null = null;
  let previousFrameAt = performance.now();
  let cameraImpulse = 0;
  let cinematicSeconds = 0;

  const driveKey = (code: string, down: boolean, repeat = false): void => {
    if (pedalCodes.has(code)) {
      if (down) heldControls.add(code); else heldControls.delete(code);
      sendInput(); return;
    }
    if (code === "Space" && canRevCountdown()) {
      if (down) heldControls.add(code); else heldControls.delete(code);
      sendInput(); return;
    }
    if (code === "Space" && !down) {
      heldControls.delete(code);
      return;
    }
    if (!down || repeat || !canUseLaneControls()) return;
    void raceAudio.activate();
    if (code === "Space") {
      const race = snapshots?.current.state.race;
      const me = localCar();
      const action = race && me ? primaryItem(race, me) : null;
      if (action === "useBoost") sendInput(undefined, true);
      else if (action !== null) sendInput(undefined, undefined, action);
    } else if (code === "KeyB") { if (canSpendBoost()) sendInput(undefined, true); }
    else if (code === "ShiftLeft" || code === "ShiftRight" || code === "KeyJ") sendInput(undefined, undefined, "jump");
    else if (code === "KeyX") sendInput(undefined, undefined, "zap");
    else if (code === "KeyQ") sendInput(undefined, undefined, "useShield");
    else if (code === "KeyE") sendInput(undefined, undefined, "useMine");
    else if (code === "KeyF") sendInput(undefined, undefined, "barge");
    else {
      const lane = laneIntentForKey(code, false);
      if (lane !== undefined) {
        // GrooveRider intuitive barge: tapping into a wheel-to-wheel adjacent rival slams a Side-Barge!
        const me = localCar();
        const race = snapshots?.current.state.race;
        const targetLane = me === undefined ? -1 : me.lane + lane;
        const rivalAtTarget = me !== undefined && race !== null && race !== undefined
          && !me.bargeCooldown && !me.jumpTicks && !me.gapAirTicks && !me.laneLockTicks && !me.laneTransition && !me.ghost
          && race.cars.some((other) => other.id !== me.id && other.result === "racing" && !other.ghost
            && other.crashRecoveryTicksRemaining === 0 && (other.jumpTicks ?? 0) === 0
            && !other.gapAirTicks && !other.laneTransition && other.lane === targetLane
            && Math.min(
              ((other.progress - me.progress) % race.track.length + race.track.length) % race.track.length,
              ((me.progress - other.progress) % race.track.length + race.track.length) % race.track.length,
            ) <= PROVISIONAL_GROOVERIDER.sideBargeRangeProgress);
        if (rivalAtTarget) sendInput(lane, undefined, "barge");
        else sendInput(lane);
      }
    }
  };

  const drivingKeys = ["KeyB", "KeyW", "ArrowUp", "KeyS", "ArrowDown", "KeyA", "ArrowLeft", "KeyD", "ArrowRight", "Space", "ShiftLeft", "ShiftRight", "KeyJ", "KeyX", "KeyQ", "KeyE", "KeyF"];
  window.addEventListener("keydown", (event) => {
    if (event.code === "Escape" && event.repeat) return;
    if (event.code === "Escape" && raceOptions.open) { applyOptions.click(); return; }
    if (event.code === "Escape") {
      if (openPanel !== "closed") { event.preventDefault(); setPanel("closed"); return; }
      const phase = document.body.dataset.phase ?? "";
      if (phase === "racing" || phase === "countdown") { event.preventDefault(); setPanel("pause"); return; }
    }
    if (event.code === "KeyC" && openPanel === "closed" && !event.repeat && !isEditingControl(event.target instanceof HTMLElement ? event.target : null)) {
      cycleCamera(); return;
    }
    if (event.code === "KeyL" && openPanel === "closed" && !event.repeat && !isEditingControl(event.target instanceof HTMLElement ? event.target : null)) {
      cycleMood(); return;
    }
    if (openPanel !== "closed" || raceOptions.open) return;
    const editing = isEditingControl(event.target instanceof HTMLElement ? event.target : null);
    if (document.body.dataset.phase === "garage") {
      // Restore car selection after closing options. Leave Enter to the
      // focused summary or button and preserve native field editing.
      if (editing && event.target !== soloButton && event.target !== createButton) return;
      if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
        event.preventDefault();
        if (!event.repeat) moveCar(event.code === "ArrowLeft" ? -1 : 1);
      } else if (event.code === "Enter" && !editing && event.target !== optionsSummary && !event.repeat && !soloButton.hidden) {
        soloButton.click();
      }
      return;
    }
    if (editing || !drivingKeys.includes(event.code)) return;
    event.preventDefault();
    if (pedalCodes.has(event.code)) keyboardPedals.add(event.code);
    if (!event.repeat) driveKey(event.code, true);
  });
  window.addEventListener("keyup", (event) => {
    keyboardPedals.delete(event.code);
    driveKey(event.code, false);
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-drive]")) {
    button.addEventListener("pointerdown", (event) => { event.preventDefault(); button.setPointerCapture(event.pointerId); driveKey(button.dataset.drive!, true); });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(type, () => driveKey(button.dataset.drive!, false));
  }
  function releaseControls(): void {
    keyboardPedals.clear();
    clearLocalInput();
    sendInput();
    const state = snapshots?.current.state;
    if (state?.soloConfiguration && ["countdown", "racing"].includes(state.phase) && openPanel === "closed") setPanel("pause");
  }
  window.addEventListener("blur", releaseControls);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      releaseControls();
      raceAudio.updateEngine(0, 1, false, false, false, false); raceAudio.setMusic(false);
    } else updateUi();
  });
  let previousGamepadButtons: boolean[] = [];
  const touch = matchMedia("(pointer: coarse)").matches;
  const launchTitle = document.querySelector<HTMLElement>(".launch-title")!;
  let stick: -1 | 0 | 1 = 0;
  // Handle overlays before the driving guard. An A press used to select
  // Resume or Race again must never also spend an item.
  function menuInput(pressed: (index: number) => boolean): boolean {
    const phase = document.body.dataset.phase;
    if (phase === "garage" && openPanel === "closed" && !raceOptions.hidden && pressed(3)) {
      if (raceOptions.open) applyOptions.click();
      else raceOptions.open = true;
      return true;
    }
    const menu = openPanel === "pause" ? pauseOverlay : openPanel === "settings" ? settingsPanel
      : openPanel === "credits" ? creditsPanel : phase === "garage" && raceOptions.open ? raceOptions
      : phase === "results" || phase === "open" ? actions : null;
    if (!menu) return false;
    if (pressed(1)) {
      if (menu === raceOptions) applyOptions.click();
      else if (openPanel === "settings") document.getElementById("settings-done")!.click();
      else if (openPanel !== "closed") setPanel("closed");
      else garageButton.click();
      return true;
    }
    const step = pressed(12) ? -1 : pressed(13) ? 1 : 0;
    const horizontal = pressed(14) ? -1 : pressed(15) ? 1 : 0;
    if (!step && !horizontal && !pressed(0)) return true;
    const options = [...menu.querySelectorAll<HTMLElement>("button:enabled, input:enabled, select:enabled")]
      .filter(element => element !== nameInput && !element.hidden && element.getClientRects().length);
    if (!options.length) return true;
    const index = options.findIndex(option => option === document.activeElement);
    if (index < 0) {
      options[0]!.focus();
      return true;
    }
    const current = options[index]!;
    if (horizontal && current === volumeControl) {
      volumeControl.stepUp(horizontal);
      volumeControl.dispatchEvent(new Event("input"));
    } else if ((horizontal || pressed(0)) && current instanceof HTMLSelectElement) {
      const next = horizontal
        ? Math.max(0, Math.min(current.length - 1, current.selectedIndex + horizontal))
        : (current.selectedIndex + 1) % current.length;
      if (next !== current.selectedIndex) {
        current.selectedIndex = next;
        current.dispatchEvent(new Event("change"));
      }
    } else if (horizontal && current instanceof HTMLInputElement && current.type === "checkbox") {
      current.click();
    } else if (step || horizontal) {
      const target = options[(index + (step || horizontal) + options.length) % options.length]!;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
    } else current.click();
    return true;
  }
  const pollGamepad = (): void => {
    const pad = navigator.getGamepads?.().find(pad => pad?.connected);
    const driving = pad && document.hasFocus() && openPanel === "closed";
    const throttle = driving ? pad.buttons[7]?.value ?? 0 : 0;
    const brake = !!driving && (pad.buttons[6]?.value ?? 0) > 0.2;
    if (Math.abs(throttle - gamepadThrottle) >= 0.02 || (throttle === 0 && gamepadThrottle > 0) || brake !== gamepadBrake) {
      gamepadThrottle = throttle;
      gamepadBrake = brake;
      sendInput();
    }
    const buttons = pad?.buttons.map(button => button.pressed) ?? [];
    if (document.body.dataset.input !== (pad ? "pad" : touch ? "touch" : "keys")) {
      document.body.dataset.input = pad ? "pad" : touch ? "touch" : "keys";
      launchTitle.textContent = pad ? "Hold RT on 1 for a fast start" : touch ? "Hold Gas on 1 for a fast start" : "Hold W or ↑ on 1 for a fast start";
      document.querySelector("#primary-item kbd")!.textContent = pad ? "A" : "Space";
      const labels = pad ? ["RT", "LT", "LB", "RB", "A", "B"] : ["W", "S", "A", "D", "Space", "Shift"];
      document.querySelectorAll(".garage-keys kbd").forEach((key, i) => { key.textContent = labels[i]!; });
      updateRaceOptions();
    }
    const previous = previousGamepadButtons;
    previousGamepadButtons = buttons;
    if (!pad || !document.hasFocus()) { stick = 0; return; }
    if (buttons[9] && !previous[9] && (canControlRace() || canRevCountdown() || openPanel === "pause")) {
      setPanel(openPanel === "pause" ? "closed" : "pause");
      return;
    }
    if (menuInput(index => !!buttons[index] && !previous[index])) { stick = 0; return; }
    if (!driving) return;
    if (document.body.dataset.phase === "garage") {
      const step = buttons[12] && !previous[12] ? -1 : buttons[13] && !previous[13] ? 1 : 0;
      if (buttons[2] && !previous[2]) (assistControl.checked ? modeManualBtn : modeAssistBtn).click();
      if (step) {
        const index = Array.from(modeButtons).findIndex(button => button.dataset.mode === menuMode);
        modeButtons[(index + step + modeButtons.length) % modeButtons.length]!.click();
      }
      if (buttons[14] && !previous[14]) moveCar(-1);
      if (buttons[15] && !previous[15]) moveCar(1);
      if (buttons[4] && !previous[4]) shiftCircuit(-1);
      if (buttons[5] && !previous[5]) shiftCircuit(1);
      if (buttons[0] && !previous[0] && !raceOptions.open) {
        if (!soloButton.hidden) soloButton.click();
        else if (menuMode === "cup") {
          const best = Array.from(careerButtons).filter(button => button.dataset.locked === "false").at(-1);
          (cupResumeButton.hidden ? best : cupResumeButton)?.click();
        } else if (menuMode === "versus") createButton.click();
      }
      return;
    }
    const direction = stickDirection(pad.axes[0] ?? 0, stick);
    if (direction && direction !== stick) driveKey(direction === -1 ? "ArrowLeft" : "ArrowRight", true);
    stick = direction;
    for (const [index, code] of [[14, "ArrowLeft"], [15, "ArrowRight"], [4, "ArrowLeft"], [5, "ArrowRight"],
      [0, "Space"], [1, "ShiftLeft"], [2, "KeyQ"], [3, "KeyX"]] as const) {
      if (code === "Space" && canRevCountdown()) continue; // Use the trigger to rev.
      if (buttons[index] && !previous[index]) driveKey(code, true);
      if (!buttons[index] && previous[index]) driveKey(code, false);
    }
  };
  window.addEventListener("resize", resize);
  new ResizeObserver(resize).observe(canvas);
  resize();
  requestAnimationFrame(renderFrame);

  function renderFrame(frameAt: number): void {
    const frameSeconds = Math.min(0.1, Math.max(0, (frameAt - previousFrameAt) / 1_000));
    previousFrameAt = frameAt;
    pollGamepad();
    const pair = snapshots;
    const race = pair?.current.state.race;
    const isPaused = pair?.current.state.paused === true;
    const simDt = isPaused ? 0 : frameSeconds;
    cinematicSeconds += simDt;
    if (pair && race) {
      stage.atmosphere.update(cinematicSeconds, reducedMotion.matches);
      stage.strips.update(cinematicSeconds, reducedMotion.matches);
      // Countdown local launch rev indicator
      if (pair.current.state.phase === "countdown" && pair.current.state.configuration.rules !== undefined) {
        if (isRevvingCountdown()) localLaunchRev = Math.min(44, localLaunchRev + simDt * 30);
        else localLaunchRev = Math.max(0, localLaunchRev - simDt * 30);
        updateLaunchMeter(localLaunchRev);
      } else {
        launchHud.hidden = true;
      }

      const motionFrame = motionTimeline.sample(frameAt, canControlRace() ? livePredictedLaneChange() : undefined, predictedLaneAt);
      presentationPoses.clear();
      carColorMap.clear();
      const activeIds = new Set<string>();
      const baseHeadlights = stage.atmosphere.headlightStrength();

      // Trigger ballistic off-rail wrecks (using pre-crash racing velocity + bounded room furniture) and 3D Rail Zap bolts
      // In multiplayer the event can precede its snapshot. Wait for the post-impact
      // state so the normal driving path cannot immediately discard the wreck.
      while (pendingCrashVisuals.length > 0 && pendingCrashVisuals[0]!.tick < race.tick) {
        const crash = pendingCrashVisuals.shift()!;
        const crashedState = race.cars.find((c) => c.id === crash.carId);
        const crashPose = crashedState?.crashRecoveryTicksRemaining
          ? sampleTrackPose(race.track, crashedState.progress, crashedState.lane)
          : undefined;
        if (crashPose !== undefined) {
          stage.wrecks.trigger(
            crash.carId,
            crash.cause,
            crashPose,
            lastRacingSpeed.get(crash.carId) ?? Math.max(12, crashedState?.speed ?? 12),
            cinematicSeconds,
            crash.tick * 97 + crash.carId.length * 31,
            stage.id,
          );
          stage.vfx.wreckSparks(surfaceOffset(crashPose, 0.35), true, reducedMotion.matches);
          if (crash.carId === pair.current.localPlayerId && !document.hidden) raceAudio.playWreckBounce();
        }
      }
      while (pendingZapBolts.length > 0) {
        const bolt = pendingZapBolts.shift()!;
        stage.vfx.fireZapBolt(bolt.fromId, bolt.toId, reducedMotion.matches);
      }


      const followTargetId = selectCameraCarId(race.cars, pair.current.localPlayerId);
      for (let index = 0; index < race.cars.length; index += 1) {
        const carState = race.cars[index]!;
        activeIds.add(carState.id);
        let car = stage.cars.get(carState.id);
        if (car === undefined) {
          const selection = pair.current.state.players.find((player) => player.id === carState.id)?.carAssetId;
          const botIndex = pair.current.state.configuredBots.findIndex((bot) => bot.id === carState.id);
          const unusedBodies = RACING_CAR_ASSETS.filter((asset) => !pair.current.state.players.some((player) => player.role === "racer" && player.carAssetId === asset.id));
          const asset = RACING_CAR_ASSETS.find((candidate) => candidate.id === selection)
            ?? (botIndex >= 0 ? unusedBodies[botIndex % unusedBodies.length] : undefined)
            ?? RACING_CAR_ASSETS[index % RACING_CAR_ASSETS.length]!;
          car = buildEnhancedCar(asset, carModels.get(asset.id)!);
          stage.cars.set(carState.id, car);
          stage.scene.add(car);
        }
        carColorMap.set(carState.id, (car.userData.liveryColor as string | undefined) ?? "#69e7ff");

        const motion = motionFrame.motion(carState);
        const pose = sampleTrackPose(race.track, motion.progress, motion.lane);
        presentationPoses.set(carState.id, pose);
        car.visible = true;
        let wrecking = false;
        let chasmLift = 0;
        let chasmFrac = 0.5;

        if (carState.crashRecoveryTicksRemaining > 0 && stage.wrecks.has(carState.id)) {
          const wreckRes = stage.wrecks.apply(
            carState.id,
            car,
            sampleTrackPose(race.track, carState.respawnProgress, carState.lane),
            carState.crashRecoveryTicksRemaining,
            simDt,
            reducedMotion.matches,
          );
          wrecking = !wreckRes.reentering;
          if (!isPaused && wreckRes.justBounced) {
            stage.vfx.wreckSparks(car.position, true, reducedMotion.matches);
            if (carState.id === pair.current.localPlayerId) {
              if (!document.hidden) raceAudio.playWreckBounce();
              cameraImpulse = Math.max(cameraImpulse, 0.34);
            }
          } else if (!isPaused && wrecking && !reducedMotion.matches && Math.random() < simDt * 16) {
            stage.vfx.wreckSparks(car.position, false, false);
          }
          if (wreckRes.reentering && !car.userData.reentrySound && carState.id === pair.current.localPlayerId && !document.hidden) {
            car.userData.reentrySound = true;
            raceAudio.playReslotSnap();
          }
        } else {
          if (carState.crashRecoveryTicksRemaining === 0 && stage.wrecks.has(carState.id)) {
            stage.wrecks.clear(carState.id);
            car.userData.reentrySound = false;
          }
          const returning = !reducedMotion.matches && carState.laneTransition?.phase === "returning";
          placeOnSurface(
            car,
            pose,
            PROVISIONAL_PRESENTATION.trackSurfaceY,
            0,
            returning ? (carState.laneTransition!.to - carState.laneTransition!.from) * 0.14 : 0,
          );
          if (carState.result === "racing" && carState.crashRecoveryTicksRemaining === 0) {
            const gapInfo = stuntAt(race.track, motion.progress, "gap");
            if (gapInfo !== null) {
              const launchScale = THREE.MathUtils.clamp(
                (motion.gapLaunchSpeed || carState.speed) / Math.max(1, carState.profile.topSpeedPerSecond),
                0.8,
                1.14,
              );
              chasmFrac = gapInfo.fraction;
              chasmLift = Math.min(1.85, 0.34 * (1 - gapInfo.fraction) + Math.sin(gapInfo.fraction * Math.PI) * (gapInfo.stunt.peakLift ?? 1.45) * launchScale);
            } else {
              // Smooth pre-launch ramp climb across [-1.75 .. 0] before gap lip so car noses ride ON TOP of the wedge (zero clipping!)
              for (const s of stuntsForTrack(race.track)) {
                if (s.kind !== "gap") continue;
                const distToLip = ((s.fromProgress - motion.progress) % race.track.length + race.track.length) % race.track.length;
                if (distToLip > 0 && distToLip <= 1.75) {
                  const rampFrac = (1.75 - distToLip) / 1.75;
                  chasmLift = rampFrac * 0.34;
                  chasmFrac = 0.08;
                  break;
                }
              }
            }
          }
        }

        const previousSpeed = pair.previous?.state.race?.cars.find((previous) => previous.id === carState.id)?.speed ?? carState.speed;
        const braking = carState.speed < previousSpeed - 0.015;
        const inTableTunnel = (stage.id === "dining-table-run" && pose.z > 6 && pose.z < 34 && Math.abs(pose.x) < 28)
          || pose.stuntKind === "loop" || pose.stuntKind === "corkscrew";
        const headlightStrength = Math.min(1, baseHeadlights + (inTableTunnel ? 0.35 : 0));

        updateEnhancedCar(car, { ...carState, jumpTicks: motion.jumpTicks, bargeTicks: motion.bargeTicks }, {
          braking,
          previousSpeed,
          frameSeconds: simDt,
          elapsedSeconds: cinematicSeconds,
          reducedMotion: reducedMotion.matches,
          headlightStrength,
          hideCloseEffects: cameraMode === 2 && carState.id === followTargetId,
          wrecking,
          chasmLift,
          chasmFrac,
        });
        stage.vfx.car(car, carState, simDt, reducedMotion.matches, braking, pose.stuntKind);
        if (!reducedMotion.matches && !wrecking && !isPaused) spinWheels(car, carState.speed, simDt);
      }
      for (const [id, car] of stage.cars) {
        if (activeIds.has(id)) continue;
        stage.scene.remove(car);
        disposeCarMaterials(car);
        stage.cars.delete(id);
        stage.wrecks.clear(id);
      }
      stage.vfx.pruneCars(activeIds);
      stage.vfx.updateZapBolts(stage.cars, simDt, cinematicSeconds);

      const localCarState = race.cars.find((candidate) => candidate.id === pair.current.localPlayerId);
      stage.vfx.slipstream(localCarState, race.cars, stage.cars, race.track, cinematicSeconds, reducedMotion.matches);
      if (localCarState !== undefined && pair.current.state.phase === "racing" && localCarState.result === "racing" && localCarState.crashRecoveryTicksRemaining === 0) {
        const enteredStunt = stuntAt(race.track, localCarState.progress);
        const curStuntId = enteredStunt?.stunt.id ?? null;
        if (curStuntId !== null && curStuntId !== lastLocalStuntId && !document.hidden) {
          raceAudio.playStuntWhoosh(enteredStunt!.stunt.kind);
        }
        lastLocalStuntId = curStuntId;
      }

      const ghostPose = ghostRun === null || pair.current.state.configuration.rules !== "trial" || pair.current.state.phase !== "racing" ? null
        : sampleGhost(ghostRun, motionFrame.tick * TICK_SECONDS);
      if (ghostPose !== null) {
        const assetId = pair.current.state.players.find((player) => player.id === pair.current.localPlayerId)?.carAssetId ?? DEFAULT_CAR_ASSET_ID;
        if (stage.ghostCar === null || stage.ghostAssetId !== assetId) {
          if (stage.ghostCar !== null) { stage.scene.remove(stage.ghostCar); disposeCarMaterials(stage.ghostCar); }
          stage.ghostCar = buildEnhancedCar(RACING_CAR_ASSETS.find((asset) => asset.id === assetId)!, carModels.get(assetId)!);
          stage.ghostCar.traverse((object) => {
            if (object instanceof THREE.Mesh) {
              object.castShadow = false;
              if (object.name.endsWith("-effect")) { object.visible = false; return; }
              for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                material.transparent = true; material.opacity = 0.28; material.depthWrite = false;
              }
            }
          });
          stage.scene.add(stage.ghostCar);
          stage.ghostAssetId = assetId;
        }
        stage.ghostCar.visible = true;
        placeOnSurface(stage.ghostCar, sampleTrackPose(race.track, ghostPose.progress, ghostPose.lane), PROVISIONAL_PRESENTATION.trackSurfaceY);
      } else if (stage.ghostCar !== null) stage.ghostCar.visible = false;

      updatePowerUps(stage.pickups, race.track, race.powerUpOpportunities, cinematicSeconds * 1000);
      updateHazards(stage.scene, race.track, stage.hazards, race.hazards, cinematicSeconds * 1000);

      while (feedbackQueue.length > 0) {
        const feedback = feedbackQueue.shift()!;
        const source = feedback.sourceId === null ? undefined : stage.cars.get(feedback.sourceId) ?? stage.hazards.get(feedback.sourceId);
        const localSource = stage.cars.get(pair.current.localPlayerId) ?? stage.cars.values().next().value;
        if (source ?? localSource) stage.vfx.burst((source ?? localSource)!, feedback.effect, reducedMotion.matches);
        cameraImpulse = Math.max(cameraImpulse, feedback.cameraImpulse);
      }
      stage.drawMap(race.cars, pair.current.localPlayerId, presentationPoses, {
        pickups: race.powerUpOpportunities,
        hazards: race.hazards,
        carColors: carColorMap,
      });

      const followId = followTargetId;
      if (followId !== followedCameraCarId) {
        followedCameraCarId = followId;
        cameraRig.reset();
      }
      const followedPose = followId === null ? undefined : presentationPoses.get(followId);
      const followedCar = followId === null ? undefined : race.cars.find((state) => state.id === followId);
      if (followedPose !== undefined) {
        // Give immediate pedal feedback without moving a car past an unconfirmed collision.
        const localDriving = followedCar && followedCar.id === pair.current.localPlayerId && canControlRace()
          && !pair.current.state.configuration.assist && !isPaused;
        const speed = localDriving ? instrumentSpeed(followedCar, pedalPower(), isBraking(), (frameAt - snapshotTime) / 1000, lastInstrumentSpeed)
          : followedCar?.speed ?? 0;
        lastInstrumentSpeed = localDriving ? speed : undefined;
        if (followedCar?.id === pair.current.localPlayerId) drawSpeed(speed);
        const isResults = pair.current.state.phase === "results";
        const boosting = (followedCar?.boostTicksRemaining ?? 0) > 0;
        const slingshotting = (followedCar?.slingshotTicks ?? 0) > 0;
        const apexSurging = (followedCar?.apexTicks ?? 0) > 0;
        const inInvertedStunt = followedPose.stuntKind === "loop" || followedPose.stuntKind === "corkscrew";
        const topRatio = speed / Math.max(1, followedCar?.profile.topSpeedPerSecond ?? 18);

        // Place the glow well ahead of the bonnet so it lights the rails without glazing the roof.
        const progress = followedCar ? motionFrame.motion(followedCar).progress : 0;
        const night = activeMood === "night";
        const litPose = sampleTrackPose(race.track, progress + 3.2, followedPose.lanePosition);
        stage.heroLight.position.copy(surfaceOffset(litPose, 1.45));
        if (boosting) {
          stage.heroLight.color.setHex(0x56ebff);
          stage.heroLight.intensity = 3.8;
        } else if (inInvertedStunt || apexSurging || (followedCar?.voltCharge ?? 0) >= PROVISIONAL_GROOVERIDER.voltMax) {
          stage.heroLight.color.setHex(0xffd24c);
          stage.heroLight.intensity = 2.9;
        } else if ((followedCar?.laneLockTicks ?? 0) > 0 || (followedCar?.zapIncomingTicks ?? 0) > 0) {
          stage.heroLight.color.setHex(0xc882ff);
          stage.heroLight.intensity = 3.1;
        } else if (slingshotting) {
          stage.heroLight.color.setHex(0x52f7cb);
          stage.heroLight.intensity = 2.8;
        } else {
          stage.heroLight.color.setHex(0xffe2ab);
          stage.heroLight.intensity = night ? 2.1 : 0.6;
        }

        const wreckPos = followId !== null && (followedCar?.crashRecoveryTicksRemaining ?? 0) > 0
          ? stage.wrecks.getPosition(followId)
          : null;

        cameraRig.updateRaceCamera({
          camera,
          scene: stage.scene,
          track: race.track,
          followedPose,
          followedCar,
          displaySpeed: speed,
          wreckPos,
          progress,
          cameraMode,
          isResults,
          frameSeconds: simDt,
          cameraImpulse,
          reducedMotion: reducedMotion.matches,
        });
        updateStartLights(stage.startLights, pair.current.state.phase, pair.current.state.countdownTicksRemaining);

        // Hide any rival car that enters the camera's immediate near-lens bubble (or nearest lane in broadside)
        // so it never fills a corner of the viewport or masks the player, restoring it seamlessly once clear.
        const nearRivalClearance = cameraRig.isBroadside() ? 4.6 : 2.35;
        for (const [id, mesh] of stage.cars.entries()) {
          mesh.visible = id === followId || mesh.position.distanceTo(camera.position) >= nearRivalClearance;
        }

        // Project a world-space point above the followed car's silhouette so the high-contrast YOU marker
        // scales naturally with distance and aspect ratio (desktop & portrait) and hides if behind the lens.
        const showMarker = cameraRig.isBroadside() && race.cars.length >= 2 && !isResults
          && followId === pair.current.localPlayerId && !!followedCar && !followedCar.crashRecoveryTicksRemaining
          && followedCar.result === "racing";
        if (showMarker) {
          camera.updateMatrixWorld();
          const centerWorld = surfaceOffset(followedPose, 0.38);
          const aboveWorld = centerWorld.clone().addScaledVector(camera.up, 0.92);
          const centerNdc = centerWorld.project(camera);
          const aboveNdc = aboveWorld.project(camera);
          if (centerNdc.z <= 1 && aboveNdc.z <= 1) {
            const xPct = THREE.MathUtils.clamp((aboveNdc.x * 0.5 + 0.5) * 100, 6, 94);
            const yPct = THREE.MathUtils.clamp((-aboveNdc.y * 0.5 + 0.5) * 100, 11, 86);
            loopMarker.style.left = `${xPct.toFixed(2)}%`;
            loopMarker.style.top = `${yPct.toFixed(2)}%`;
            loopMarker.hidden = false;
          } else {
            loopMarker.hidden = true;
          }
        } else {
          loopMarker.hidden = true;
        }

        // Progressive peripheral speed lines (suppressed during pause & fixed broadside loop panoramas!)
        const lineIntensity = isPaused || isResults || pair.current.state.phase !== "racing"
          || followedCar?.crashRecoveryTicksRemaining || cameraRig.isStuntCameraActive()
          ? 0
          : boosting || inInvertedStunt
            ? 0.94
            : slingshotting
              ? 0.72
              : apexSurging
                ? 0.56
                : Math.max(0, (topRatio - 0.66) * 1.45);
        const lineColor = boosting ? "#78eeff" : inInvertedStunt ? "#ff8cf2" : slingshotting ? "#56f5cb" : apexSurging ? "#ffd666" : "#fff1d4";
        speedLines.render(lineIntensity, lineColor, cinematicSeconds, frameSeconds, reducedMotion.matches);

        const isRevving = !isPaused && pair.current.state.phase === "countdown" && isRevvingCountdown();
        if (!isPaused && pair.current.state.phase === "racing" && followedCar?.id === pair.current.localPlayerId
          && (followedCar.deslotPressure ?? 0) > 0.06 && !document.hidden) {
          raceAudio.playGripSqueal(followedCar.deslotPressure / PROVISIONAL_CORNERING.deslotThreshold);
        }
        raceAudio.updateEngine(
          isRevving ? (followedCar?.profile.topSpeedPerSecond ?? 18) * Math.min(1, localLaunchRev / 22) : speed,
          followedCar?.profile.topSpeedPerSecond ?? 1,
          isBraking(),
          (followedCar?.boostTicksRemaining ?? 0) > 0,
          !document.hidden && !isPaused && (
            (pair.current.state.phase === "racing" && followedCar?.result === "racing" && (followedCar?.crashRecoveryTicksRemaining ?? 0) === 0)
            || isRevving
          ),
          (followedCar?.slingshotTicks ?? 0) > 0 || (followedCar?.apexTicks ?? 0) > 0,
        );
      } else {
        for (const mesh of stage.cars.values()) mesh.visible = true;
        loopMarker.hidden = true;
        updateStartLights(stage.startLights, pair.current.state.phase, pair.current.state.countdownTicksRemaining);
      }
      cameraImpulse *= Math.exp(Math.log(0.88) * frameSeconds * 60);
    } else if (document.body.dataset.phase === "garage") {
      showroom.render(cinematicSeconds, reducedMotion.matches);
      requestAnimationFrame(renderFrame);
      return;
    } else {
      stage.atmosphere.update(cinematicSeconds, reducedMotion.matches);
      const p = sampleTrackPose(stage.track, 10, 1.5);
      camera.position.set(p.x - 5 * Math.sin(p.heading), p.y + 3, p.z - 5 * Math.cos(p.heading));
      camera.lookAt(p.x, p.y + 0.6, p.z);
    }

    stage.vfx.update(simDt);
    if (isPaused) {
      if (calloutUntil > 0) calloutUntil += frameSeconds * 1000;
      eventMessageUntil += frameSeconds * 1000;
    }
    if (raceCallout.textContent && calloutUntil > 0 && frameAt > calloutUntil) {
      raceCallout.textContent = ""; calloutUntil = 0;
    }
    if (eventMessage.textContent && frameAt > eventMessageUntil) eventMessage.textContent = "";
    composer.render(frameSeconds);
    requestAnimationFrame(renderFrame);
  }

  function resize(): void {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
    speedLines.resize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
}

function updateLaunchMeter(revTicks: number): void {
  launchHud.hidden = false;
  const pct = Math.min(100, (revTicks / 36) * 100);
  launchNeedle.style.width = `${pct.toFixed(1)}%`;
  if (revTicks >= 5 && revTicks <= 24) {
    launchHud.dataset.zone = "perfect";
    launchReadout.textContent = "SWEET SPOT LOCKED — HOLD TO LAUNCH!";
  } else if (revTicks > 24) {
    launchHud.dataset.zone = "over";
    launchReadout.textContent = "OVER-REVVING — EASE OFF!";
  } else if (revTicks > 0) {
    launchHud.dataset.zone = "build";
    launchReadout.textContent = "BUILDING BOOST RPM…";
  } else {
    launchHud.dataset.zone = "idle";
    launchReadout.textContent = "Rev into the green zone at lights-out";
  }
}

function updateUi(): void {
  const message = snapshots?.current;
  if (message === undefined) return;
  const state = message.state;
  document.body.dataset.phase = state.phase;
  document.body.dataset.paused = String(Boolean(state.paused));
  const local = state.players.find((player) => player.id === message.localPlayerId);
  const localCarState = state.race?.cars.find((car) => car.id === message.localPlayerId);
  const surging = (localCarState?.slingshotTicks ?? 0) > 0 || (localCarState?.apexTicks ?? 0) > 0;
  document.body.dataset.boost = String((localCarState?.boostTicksRemaining ?? 0) > 0);
  document.body.dataset.surge = String(surging);
  document.body.dataset.risk = String((localCarState?.deslotPressure ?? 0) > 0);
  document.body.dataset.locked = String((localCarState?.laneLockTicks ?? 0) > 0);
  document.body.dataset.zapIncoming = String((localCarState?.zapIncomingTicks ?? 0) > 0);
  document.body.style.setProperty("--speed", String(Math.min(1, (localCarState?.speed ?? 0) / ((localCarState?.profile.topSpeedPerSecond ?? 1) * 1.25))));
  updateRaceCallout(state, localCarState);

  const ordered = state.race === null ? [] : raceStandings(state.race.track, state.race.cars);
  leaderboard.replaceChildren(...ordered.map((standing) => {
    const item = document.createElement("li");
    item.dataset.local = String(standing.carId === message.localPlayerId);
    const player = state.players.find((candidate) => candidate.id === standing.carId);
    const botIdx = state.configuredBots.findIndex((bot) => bot.id === standing.carId);
    const unusedBodies = RACING_CAR_ASSETS.filter((asset) => !state.players.some((p) => p.role === "racer" && p.carAssetId === asset.id));
    const assetId = player?.carAssetId ?? (botIdx >= 0 ? unusedBodies[botIdx % unusedBodies.length]?.id : undefined);
    if (assetId && standing.carId !== message.localPlayerId) {
      item.style.borderLeftColor = CAR_LIVERY_COLORS[assetId] ?? "#69869a";
    }
    const name = player?.name ?? (botIdx >= 0 ? RIVAL_CALLSIGNS[botIdx % RIVAL_CALLSIGNS.length]! : "Racer");
    const place = document.createElement("b"); place.textContent = String(standing.position).padStart(2, "0");
    const label = document.createElement("span"); label.textContent = standing.carId === message.localPlayerId ? "You" : name;
    const refSpeed = Math.max(localCarState?.speed ?? 0, (localCarState?.profile.topSpeedPerSecond ?? 18) * 0.72);
    const gap = document.createElement("small"); gap.textContent = standing.position === 1 ? "LEAD" : formatGap(standing.gapToLeader, refSpeed);
    item.append(place, label, gap); return item;
  }));

  roomCodeValue.textContent = state.roomCode;
  const soloText = state.soloConfiguration === null
    ? null
    : `${state.soloConfiguration.botCount} ${state.soloConfiguration.botDifficulty[0]!.toUpperCase()}${state.soloConfiguration.botDifficulty.slice(1)} Bot${state.soloConfiguration.botCount === 1 ? "" : "s"}`;
  hostValue.textContent = local === undefined
    ? "Connection identity unavailable"
    : `${local.role === "racer" ? "Racer" : "Spectator"}${local.isHost ? " · You are Host" : ""}${soloText === null ? "" : ` · Solo · ${soloText}`}`;
  hostValue.textContent += ` · ${state.configuration.rules ?? "Club"} · ${state.configuration.voltage ?? 6}V · ${state.configuration.assist ? "Assist" : "Manual"}`;
  drivingInstructions.textContent = state.configuration.assist
    ? "Auto throttle · A / D lanes · Shift jump · Space item"
    : "W throttle · S brake · A / D lanes · Shift jump · Space item";

  playerList.replaceChildren(
    ...state.players.map((player) => {
      const item = document.createElement("li");
      const controller = player.controller === "bot" ? "Bot" : player.controller === "human" ? "human" : "no controller";
      const body = RACING_CAR_ASSETS.find((asset) => asset.id === player.carAssetId)?.displayName;
      item.textContent = `${player.name} — ${player.role === "racer" ? "Racer" : "Spectator"}${body === undefined ? "" : ` · ${body}`} · ${controller}`
        + `${player.reclaimPending ? " · reclaim pending" : ""}`
        + ` · ${player.connected ? "connected" : "disconnected"}`
        + `${player.isHost ? " · Host" : ""}`;
      return item;
    }),
    ...state.configuredBots.map((bot) => {
      const item = document.createElement("li");
      item.textContent = `${bot.name} — Configured Bot · ${state.soloConfiguration!.botDifficulty}`;
      return item;
    }),
  );

  const connectedRacers = state.players.filter((player) => player.role === "racer" && player.connected).length;
  const enoughRacers = state.soloConfiguration === null ? connectedRacers >= 2 : connectedRacers === 1;
  startButton.hidden = !state.canStartRace;
  startButton.disabled = !assetsReady || !state.canStartRace || !enoughRacers;
  const inLiveRace = state.phase === "racing" || state.phase === "countdown";
  garageButton.hidden = inLiveRace;
  garageButton.textContent = "Return to garage";
  rematchButton.textContent = activeCup !== null && activeCup.round < activeCup.tier.tracks.length - 1
    ? `Next Round (${activeCup.round + 2}/${activeCup.tier.tracks.length}) · ${PLAYABLE_TRACKS.find((t) => t.id === activeCup!.tier.tracks[activeCup!.round + 1])?.name ?? "Next Room"}`
    : "Race again";
  cupValue.textContent = activeCup === null
    ? ""
    : `${activeCup.tier.name} · Round ${activeCup.round + 1} / ${activeCup.tier.tracks.length} · Retries: ${activeCup.retriesLeft} · ${championshipStandings(activeCup).map((entry) => `${entry.name}: ${entry.points}`).join(" · ")}${isChampionshipFinished(activeCup) ? " · Championship complete" : ""}`;
  // Allow Retry Round on ALL rounds including the championship finale!
  const canRetryRound = state.phase === "results" && state.canRematch && activeCup !== null
    && activeCup.retriesLeft > 0 && activeCup.roundFinished;
  retryRoundButton.hidden = !canRetryRound;
  retryRoundButton.disabled = !assetsReady || !canRetryRound;
  if (canRetryRound) retryRoundButton.textContent = `Retry Round (${activeCup!.retriesLeft} left)`;
  rematchButton.hidden = !state.canRematch;
  rematchButton.disabled = !assetsReady || !state.canRematch;

  const isResults = state.phase === "results";
  const actionHost = isResults ? resultsPanel : controlDeck;
  if (actions.parentElement !== actionHost) actionHost.append(actions);
  if (!isResults) unlockBanner.hidden = true;
  resultList.hidden = !isResults;
  telemetryGrid.hidden = !isResults;
  if (isResults) {
    const sortedFinishers = [...(state.race?.cars ?? [])]
      .sort((a, b) => (a.finishedAtSeconds ?? Infinity) - (b.finishedAtSeconds ?? Infinity)
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const localRank = sortedFinishers.findIndex((car) => car.id === message.localPlayerId) + 1;
    const winnerTime = sortedFinishers[0]?.finishedAtSeconds ?? null;
    resultsHeading.textContent = localCarState?.result === "dnf"
      ? "Did not finish."
      : state.configuration.rules === "trial" ? "Time trial complete"
      : localRank === 1 ? "Victory!" : localRank <= 3 && sortedFinishers.length > 2 ? `Podium · #${localRank}` : "Finish line.";
    resultList.replaceChildren(...sortedFinishers.map((car, idx) => {
      const item = document.createElement("li");
      const botIdx = state.configuredBots.findIndex((candidate) => candidate.id === car.id);
      const name = state.players.find((candidate) => candidate.id === car.id)?.name
        ?? (botIdx >= 0 ? RIVAL_CALLSIGNS[botIdx % RIVAL_CALLSIGNS.length]! : "Racer");
      const displayName = car.id === message.localPlayerId ? `${name} (You)` : name;
      const gapText = idx > 0 && winnerTime !== null && car.finishedAtSeconds !== null
        ? ` (+${(car.finishedAtSeconds - winnerTime).toFixed(3)}s)`
        : "";
      item.textContent = `${displayName} — ${car.result === "finished" ? `${car.finishedAtSeconds!.toFixed(3)}s${gapText}` : "DNF"}`;
      return item;
    }));
    statTopSpeed.textContent = raceTelemetry.topSpeedKmh > 0 ? `${raceTelemetry.topSpeedKmh} km/h` : "—";
    statSlingshots.textContent = String(raceTelemetry.slingshots);
    statApexes.textContent = String(raceTelemetry.apexes);
    statBestSector.textContent = Number.isFinite(raceTelemetry.bestSector) ? `${raceTelemetry.bestSector.toFixed(2)}s` : "—";
  }

  const laps = state.configuration.laps;
  if (state.race?.track.version !== undefined && localCarState !== undefined) {
    const key = bestTimeKey({ trackId: state.race.track.id, trackVersion: state.race.track.version, configuration: state.configuration, soloConfiguration: state.soloConfiguration, carProfileId: CAR_PROFILE_ID, carProfile: localCarState.profile });
    const best = readBestTime(localStorage, key);
    bestTimeValue.textContent = `Local best: ${best === null ? "—" : `${best.toFixed(3)}s`}`;
  }
  raceAudio.setFinalLap(state.phase === "racing" && localCarState !== undefined && localCarState.completedLaps >= laps - 1);
  raceAudio.setMusic(!document.hidden && state.paused !== true && (state.phase === "countdown" || state.phase === "racing"));
  updateRaceMeters(state, localCarState);
  lapValue.textContent = `${Math.min((localCarState?.completedLaps ?? 0) + 1, laps)} / ${laps}`;
  timeValue.textContent = (localCarState?.finishedAtSeconds ?? (state.race?.tick ?? 0) * TICK_SECONDS).toFixed(3);
  statusValue.textContent = local?.role === "spectator"
    ? "Spectating authoritative Race"
    : local?.controller === "bot"
      ? local.reclaimPending ? "Bot driving — control reclaim pending" : "Bot driving"
      : state.phase === "open"
        ? soloText !== null ? `Solo ready — ${soloText}` : connectedRacers < 2 ? "Waiting for a second Racer" : state.canStartRace ? "Ready — start when set" : "Waiting for Host"
        : state.phase === "countdown"
          ? `Starts in ${Math.max(1, Math.ceil((state.countdownTicksRemaining ?? 0) * TICK_SECONDS))}`
          : state.phase === "racing"
            ? localCarState?.crashRecoveryTicksRemaining
              ? `Crashed — recovery ${Math.ceil(localCarState.crashRecoveryTicksRemaining * TICK_SECONDS)}s`
              : localCarState?.ghost
                ? "Respawn Ghost — clears when space is safe"
                : localCarState?.laneTransition?.phase === "returning"
                  ? "Slot blocked"
                  : localCarState?.ordinaryContact ? "Bumper contact" : ""
            : "Official Results";
  canvas.setAttribute("aria-disabled", String(!assetsReady || !state.canControlRace));
}

function refreshCareerUi(): void {
  const career = readCareer(localStorage);
  const medalCount = Object.keys(career.medals).length;
  careerStatus.textContent = career.completedTiers.length === 0 && medalCount === 0
    ? "Trophies: 0 / 3 · Win 3V Rookie Cup to unlock 6V & special editions"
    : `Trophies: ${career.completedTiers.length} / 3 · Medals: ${medalCount} · Special Unlocks: ${career.unlockedCars.length} / 4`;
  for (const btn of careerButtons) {
    const tierId = btn.dataset.tier as ChampionshipTierId | undefined;
    if (tierId === undefined) continue;
    const tierMeta = CHAMPIONSHIP_TIERS.find((t) => t.id === tierId);
    const unlocked = isTierUnlocked(career, tierId);
    const won = career.completedTiers.includes(tierId);
    btn.dataset.locked = String(!unlocked);
    btn.dataset.won = String(won);
    const shortName = tierMeta?.name.replace(" Championship", " Cup").replace(" Grand Prix", " GP") ?? tierId.toUpperCase();
    btn.textContent = !unlocked ? `🔒 ${shortName}` : won ? `★ ${shortName}` : shortName;
    btn.title = unlocked ? "" : `Complete ${tierMeta?.prerequisite?.toUpperCase() ?? "previous"} Cup to unlock`;
  }
  const savedCup = readActiveChampionship(localStorage);
  if (savedCup !== null && !isChampionshipFinished(savedCup)) {
    const nextRoundNum = Math.min(savedCup.tier.tracks.length, savedCup.round + (savedCup.roundFinished ? 2 : 1));
    cupResumeButton.hidden = false;
    cupResumeButton.textContent = `Resume ${savedCup.tier.name} · Rd ${nextRoundNum}/${savedCup.tier.tracks.length}`;
  } else {
    cupResumeButton.hidden = true;
  }
  if (socket) updateSetupControls();
}

function buildGarage(): void {
  refreshCareerUi();
  const career = readCareer(localStorage);
  if (!isCarUnlocked(career, selectedCarAssetId)) {
    selectedCarAssetId = DEFAULT_CAR_ASSET_ID;
    writeLocal(CAR_SELECTION_KEY, selectedCarAssetId);
  }
  carGrid.replaceChildren(...RACING_CAR_ASSETS.map((asset) => {
    const unlocked = isCarUnlocked(career, asset.id);
    const req = carUnlockRequirement(asset.id);
    const label = document.createElement("label");
    label.className = "car-choice";
    label.dataset.locked = String(!unlocked);
    if (asset.cardTheme !== undefined) label.dataset.theme = asset.cardTheme;
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "car-asset";
    radio.setAttribute("aria-label", asset.displayName);
    radio.value = asset.id;
    radio.disabled = !unlocked;
    radio.checked = unlocked && asset.id === selectedCarAssetId;
    radio.addEventListener("change", () => {
      if (!unlocked) return;
      selectedCarAssetId = asset.id;
      writeLocal(CAR_SELECTION_KEY, asset.id);
    });
    const image = document.createElement("img");
    image.src = asset.cardPath;
    image.alt = "";
    image.width = 512;
    image.height = 512;
    const name = document.createElement("strong");
    name.textContent = asset.displayName;
    label.title = unlocked ? asset.description : req ?? "Win a cup to unlock";
    label.append(radio, image, name);
    if (!unlocked) {
      const lock = document.createElement("span");
      lock.className = "car-lock-tag";
      lock.textContent = req;
      label.append(lock);
    }
    return label;
  }));
  showCar();
}

function showCar(): void {
  const index = RACING_CAR_ASSETS.findIndex(asset => asset.id === selectedCarAssetId);
  showSpecs(RACING_CAR_ASSETS[index]!, index, RACING_CAR_ASSETS.length);
  const choice = carGrid.children[index] as HTMLLabelElement;
  carGrid.scrollTo({ left: choice.offsetLeft - (carGrid.clientWidth - choice.offsetWidth) / 2,
    behavior: reducedMotion.matches ? "instant" : "smooth" });
}
function moveCar(delta: number): void {
  const options = [...carGrid.querySelectorAll<HTMLInputElement>("input:enabled")];
  const next = options.findIndex(input => input.checked) + delta;
  options[(next + options.length) % options.length]?.click();
}
requiredElement("car-prev", HTMLButtonElement).onclick = () => moveCar(-1);
requiredElement("car-next", HTMLButtonElement).onclick = () => moveCar(1);
carGrid.addEventListener("change", showCar);

async function loadDiningMap(): Promise<THREE.Group> {
  const map = (await new GLTFLoader().loadAsync(DINING_MAP_ASSET.modelPath)).scene;
  if (map.getObjectByName("track-surface") === undefined) throw new Error("Dining map is missing its road surface.");
  map.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = !object.name.startsWith("floor") && !object.name.startsWith("wall");
    object.receiveShadow = true;
  });
  return map;
}

function updateRaceCallout(state: ServerSnapshotMessage["state"], car: CarState | undefined): void {
  let key = "", text = "", detail = "";
  const circuitName = PLAYABLE_TRACKS.find((entry) => entry.id === state.race?.track.id)?.name.toUpperCase() ?? "DINING TABLE RUN";
  if (state.phase === "countdown") {
    const step = Math.max(1, Math.ceil((state.countdownTicksRemaining ?? 0) * TICK_SECONDS));
    key = `countdown:${step}`; text = String(step); detail = step === 1 ? "REV FOR LAUNCH!" : "GET READY";
    if (step !== lastCountdown) { raceAudio.playCountdown(step); lastCountdown = step; }
  } else if (state.phase === "racing" && lastCountdown > 0) {
    lastCountdown = 0; raceAudio.playCountdown(0);
    key = "go"; text = "GO!"; detail = "FULL THROTTLE";
  } else if (state.phase === "results") {
    key = "results"; text = car?.result === "finished" ? "FINISH!" : "RACE OVER"; detail = circuitName;
  }
  if (key && key !== calloutKey) {
    calloutKey = key;
    raceCallout.textContent = text;
    raceCallout.dataset.detail = detail;
    raceCallout.dataset.kind = key.startsWith("countdown") ? "countdown" : key;
    raceCallout.classList.remove("callout-enter");
    void raceCallout.offsetWidth;
    raceCallout.classList.add("callout-enter");
    calloutUntil = state.phase === "results" ? performance.now() + 2200 : state.phase === "countdown" ? 0 : performance.now() + 1200;
  }
  if (state.phase === "open") { raceCallout.textContent = ""; calloutKey = ""; lastCountdown = -1; }
}

function disposeCarMaterials(car: THREE.Group): void {
  car.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
    if (object.name.endsWith("-effect") || object.name.endsWith("-transfer")) object.geometry.dispose();
  });
}

function drawSpeed(speed: number): void {
  const value = String(Math.round(speed * SCALE_KMH_FACTOR));
  if (speedValue.textContent === value) return;
  speedValue.textContent = value;
  if (speedArcPath) speedArcPath.style.strokeDashoffset = (271 * (1 - Math.min(1, Number(value) / 320))).toFixed(1);
}

function updateRaceMeters(state: ServerSnapshotMessage["state"], localCarState: CarState | undefined): void {
  const race = state.race;
  const trial = state.configuration.rules === "trial";
  const modernRules = state.configuration.rules !== undefined;
  boostMeter.hidden = trial;
  itemDock.hidden = !modernRules;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-drive="Space"], [data-drive="KeyQ"], [data-drive="KeyE"], [data-drive="KeyF"], [data-drive="KeyX"]')) button.hidden = trial;

  if (race === null || race === undefined || localCarState === undefined) {
    positionValue.textContent = "—";
    voltageBadge.textContent = `${state.configuration.voltage ?? 6}V`;
    gapAheadValue.textContent = "—";
    gapBehindValue.textContent = "—";
    boostValue.textContent = `0 / ${PROVISIONAL_POWER_UPS.maximumBoostCharges}`;
    boostMeter.dataset.charges = "0";
    effectList.replaceChildren();
    deslotWarning.hidden = true;
    laneLockWarning.hidden = true;
    zapIncomingWarning.hidden = true;
    voltMeter.hidden = true;
    cornerRadar.hidden = true;
    slingshotMeter.hidden = true;
    if (speedArcPath !== null) speedArcPath.style.strokeDashoffset = "271";
    if (voltArcPath !== null) voltArcPath.style.strokeDashoffset = "227";
    return;
  }

  voltageBadge.textContent = `${state.configuration.voltage ?? 6}V`;
  const voltPct = Math.round(localCarState.voltCharge ?? 0);
  if (voltArcPath !== null) {
    const voltFrac = Math.min(1, Math.max(0, voltPct / 100));
    voltArcPath.style.strokeDashoffset = (227 * (1 - voltFrac)).toFixed(1);
  }
  const limit = gripLimit(race, localCarState);
  const isAirborne = (localCarState.jumpTicks ?? 0) > 0 || (localCarState.gapAirTicks ?? 0) > 0;
  const activeStrip = isAirborne
    ? null
    : stripAt(race.track, localCarState.progress, [localCarState.lane]);
  gripMeter.value = Math.min(1, localCarState.deslotPressure / PROVISIONAL_CORNERING.deslotThreshold);
  const overspeed = Number.isFinite(limit) && localCarState.speed > limit * (1 + PROVISIONAL_CORNERING.overspeedTolerance);
  const power = state.configuration.assist ? "Assist" : isBraking() ? "Braking"
    : pedalPower() > 0 ? "Power " + Math.round(pedalPower() * 100) + "%" : localCarState.speed > 0 ? "Coasting" : "Ready";
  const surface = activeStrip?.kind === "magnet" ? "Magnet" : activeStrip?.kind === "volt" && !trial ? "Volt rail" : "Grip";
  gripValue.textContent = isAirborne ? "Airborne" : localCarState.crashRecoveryTicksRemaining ? "Re-slotting"
    : Number.isFinite(limit) ? `${surface} · ${Math.floor(limit * SCALE_KMH_FACTOR)} km/h` : power;
  const boostMax = modernRules ? 2 : PROVISIONAL_POWER_UPS.maximumBoostCharges;
  const item = primaryItem(race, localCarState);
  itemDock.hidden = !modernRules || trial;
  itemDock.dataset.ready = String(item !== null);
  itemAction.textContent = item ? ITEM_NAMES[item] : "No item";
  const pad = document.body.dataset.input === "pad";
  const keys = document.body.dataset.input === "keys";
  inventoryValue.textContent = [
    localCarState.boostCharges && `${keys ? "B " : ""}Boost ×${localCarState.boostCharges}`,
    localCarState.shieldCharges && (keys ? "Q Shield" : pad ? "X Shield" : "Shield"),
    localCarState.mineCharges && (keys ? "E Mine" : "Mine"),
    voltPct > 0 && `${keys ? "X " : pad ? "Y " : ""}Zap ${voltPct}%`,
  ].filter(Boolean).join("   ");
  laneGuide.hidden = state.phase !== "racing" || localCarState.result !== "racing";
  for (const [lane, cell] of Array.from(laneGuide.children as HTMLCollectionOf<HTMLElement>).entries()) {
    const occupied = race.cars.some(other => other.id !== localCarState.id && other.result === "racing"
      && !other.ghost && !other.crashRecoveryTicksRemaining && !other.jumpTicks && !other.gapAirTicks
      && (other.lane === lane || other.laneTransition?.to === lane)
      && Math.min(Math.abs(other.progress - localCarState.progress), race.track.length - Math.abs(other.progress - localCarState.progress)) < 2);
    const drivingLane = localCarState.laneTransition?.phase === "changing" ? localCarState.laneTransition.to : localCarState.lane;
    cell.dataset.state = drivingLane === lane ? "you" : occupied ? "rival" : "";
  }

  // Volt is consolidated into the gold tachometer arc + Zap dock cell (zero duplicate bottom-left bar!)
  voltMeter.hidden = true;
  voltFill.style.width = `${voltPct}%`;
  voltLabel.textContent = `${voltPct}%`;

  // Strict single-priority PS2 GrooveRider Alert Banner (hidden on quiet straights!)
  const incomingZap = (localCarState.zapIncomingTicks ?? 0) > 0;
  const stunts = stuntsForTrack(race.track);
  let nearStunt: { readonly kind: "loop" | "corkscrew" | "gap"; readonly distanceMeters: number; readonly inside: boolean } | null = null;
  for (const s of stunts) {
    const inside = stuntAt(race.track, localCarState.progress, s.kind)?.stunt.id === s.id;
    const dist = inside ? 0 : ((s.fromProgress - localCarState.progress) % race.track.length + race.track.length) % race.track.length;
    if (inside || dist < 30) {
      nearStunt = {
        kind: s.kind,
        distanceMeters: Math.max(1, Math.round(dist * PROVISIONAL_PRESENTATION.worldUnitsPerProgress)),
        inside,
      };
      break;
    }
  }
  const cornerInfo = upcomingCornerInfo(race.track, localCarState.progress, state.configuration.rules !== undefined);
  const streak = localCarState.flowStreak ?? 0;
  flowBadge.hidden = streak <= 0;
  if (streak > 0) flowBadge.textContent = `FLOW ×${streak}`;

  let cornerParam: { readonly inside: boolean; readonly distanceMeters: number; readonly turnRight: boolean; readonly overspeed: boolean } | null = null;
  if (cornerInfo !== null && (cornerInfo.inside || cornerInfo.distance < 34)) {
    const entryPose = sampleTrackPose(race.track, cornerInfo.corner.fromProgress, 1.5);
    const span = ((cornerInfo.corner.toProgress - cornerInfo.corner.fromProgress) % race.track.length + race.track.length) % race.track.length;
    const midPose = sampleTrackPose(race.track, cornerInfo.corner.fromProgress + Math.min(20, span * 0.35), 1.5);
    const deltaH = Math.atan2(Math.sin(midPose.heading - entryPose.heading), Math.cos(midPose.heading - entryPose.heading));
    cornerParam = {
      inside: cornerInfo.inside,
      distanceMeters: Math.max(0, Math.round(cornerInfo.distance * PROVISIONAL_PRESENTATION.worldUnitsPerProgress)),
      turnRight: deltaH < 0,
      overspeed,
    };
    const minLimit = Math.min(...cornerInfo.laneLimits);
    const maxLimit = Math.max(...cornerInfo.laneLimits);
    for (let lane = 0; lane < 4; lane++) {
      const cell = laneGripCells[lane];
      if (cell === undefined) continue;
      cell.dataset.current = String(localCarState.lane === lane);
      const laneLimit = cornerInfo.laneLimits[lane]!;
      cell.dataset.pace = laneLimit === minLimit ? "fast" : laneLimit === maxLimit ? "safe" : "mid";
      cell.querySelector("em")!.textContent = String(Math.round(laneLimit * SCALE_KMH_FACTOR));
    }
  }

  let banner = state.phase === "racing"
    ? selectPriorityBanner({ incomingZap, nearStunt, corner: cornerParam })
    : null;
  if (state.phase === "racing" && !incomingZap && !localCarState.crashRecoveryTicksRemaining) {
    if (!state.configuration.assist && localCarState.speed < 0.5 && !isAirborne && localCarState.result === "racing") {
      const pad = document.body.dataset.input === "pad";
      const touch = document.body.dataset.input === "touch";
      banner = { arrow: "up", label: pad ? "Hold RT for gas" : touch ? "Hold Gas" : "Hold W for gas",
        detail: pad ? "LB / RB to switch lanes" : touch ? "Tap arrows to switch lanes" : "A / D to switch lanes", kind: "warn" };
    } else if (cornerInfo && cornerParam && !isAirborne && !nearStunt?.inside && !state.configuration.assist) {
      const advice = cornerAdvice(cornerInfo, localCarState, limit);
      if (advice) banner = { ...advice, arrow: cornerParam.turnRight ? "right" : "left" };
    }
  }
  if (state.phase === "racing" && !incomingZap) banner = obstacleAdvice(race, localCarState) ?? banner;
  if (incomingZap && banner) {
    const shieldReady = !!localCarState.shieldCharges && !localCarState.shieldTicksRemaining;
    const detail = isAirborne ? "Clear of the rails" : localCarState.shieldTicksRemaining ? "Shield active"
      : shieldReady ? "Use shield" : localCarState.jumpCooldown || localCarState.laneTransition ? "Lane lock risk" : "Jump now";
    banner = { ...banner, detail };
  }
  if (localCarState.crashRecoveryTicksRemaining || localCarState.result !== "racing") banner = null;
  if (banner !== null) {
    cornerRadar.hidden = false;
    cornerArrow.setAttribute("d", bannerPaths[banner.arrow]);
    cornerLabel.textContent = banner.label;
    cornerDistance.textContent = banner.detail;
    cornerRadar.dataset.alert = banner.kind;
  } else {
    cornerRadar.hidden = true;
  }

  const draftCharge = localCarState.draftCharge ?? 0;
  const surge = localCarState.slingshotTicks ?? 0;
  slingshotMeter.hidden = state.phase !== "racing" || !(surge || localCarState.drafting || draftCharge > 0.04);
  if (!slingshotMeter.hidden) {
    const ready = draftCharge >= PROVISIONAL_DYNAMICS.slingshotThreshold;
    const pct = Math.round(100 * (surge ? surge / PROVISIONAL_DYNAMICS.slingshotMaxTicks : draftCharge));
    slingshotMeter.dataset.ready = String(!!surge || ready);
    slingshotFill.style.width = pct + "%";
    surgeTitle.textContent = surge ? (surgeCue && surgeCue.until > race.tick ? surgeCue.label : "Surge") : "Draft";
    slingshotLabel.textContent = surge ? (surge * TICK_SECONDS).toFixed(1) + "s" : ready ? "Swap lane!" : pct + "%";
  }

  const standings = raceStandings(race.track, race.cars);
  const mine = standings.find((standing) => standing.carId === localCarState.id);
  const behind = standings.find((standing) => standing.position === (mine?.position ?? 0) + 1);
  const ordinals = ["1ST", "2ND", "3RD", "4TH"] as const;
  positionValue.textContent = mine === undefined ? "—" : (ordinals[mine.position - 1] ?? `${mine.position}TH`);
  const gapSpeed = Math.max(localCarState.speed, localCarState.profile.topSpeedPerSecond * 0.72);
  gapAheadValue.textContent = formatGap(mine?.gapToAhead ?? null, gapSpeed);
  gapBehindValue.textContent = formatGap(behind === undefined ? null : behind.gapToAhead, gapSpeed);

  boostValue.textContent = `${localCarState.boostCharges} / ${boostMax}`;
  boostMeter.dataset.charges = String(localCarState.boostCharges);

  const effects: [string, string][] = [];
  if (localCarState.boostTicksRemaining > 0) effects.push(["boost", `Boost ${(localCarState.boostTicksRemaining * TICK_SECONDS).toFixed(1)}s`]);
  if ((localCarState.apexTicks ?? 0) > 0) effects.push(["apex", `Apex Exit ${((localCarState.apexTicks ?? 0) * TICK_SECONDS).toFixed(1)}s`]);
  if (localCarState.shieldTicksRemaining > 0) effects.push(["shield", `Shield ${(localCarState.shieldTicksRemaining * TICK_SECONDS).toFixed(1)}s`]);
  if (!isAirborne && localCarState.jumpCooldown) effects.push(["jump", "Jump " + (localCarState.jumpCooldown * TICK_SECONDS).toFixed(1) + "s"]);
  effectList.replaceChildren(...effects.map(([kind, label]) => {
    const item = document.createElement("li");
    item.dataset.effect = kind;
    item.textContent = label;
    return item;
  }));

  zapIncomingWarning.hidden = true;
  const lockTicks = localCarState.laneLockTicks ?? 0;
  const alreadyAirborne = (localCarState.jumpTicks ?? 0) > 0 || (localCarState.gapAirTicks ?? 0) > 0;
  laneLockWarning.hidden = lockTicks <= 0 || alreadyAirborne;
  if (lockTicks > 0 && !alreadyAirborne) {
    laneLockWarning.textContent = `Lane locked · ${(lockTicks * TICK_SECONDS).toFixed(1)}s`;
  }
  deslotWarning.hidden = true;
}

function formatGap(progressGap: number | null, speed: number): string {
  if (progressGap === null || progressGap < 0) return "—";
  const effectiveSpeed = Math.max(speed, 12.5);
  return `${(progressGap / effectiveSpeed).toFixed(2)}s`;
}

function restorePedals(): void {
  for (const code of keyboardPedals) heldControls.add(code);
  sendInput();
}

function clearLocalInput(): void {
  predictedLaneChange = undefined;
  predictedLaneSequence = null;
  predictedLaneAt = 0;
  heldControls.clear(); gamepadThrottle = 0; gamepadBrake = false;
}

function canControlRace(): boolean {
  if (!assetsReady) return false;
  const message = snapshots?.current;
  if (message === undefined || identity === null || socket.readyState !== WebSocket.OPEN
    || message.connectionGeneration !== identity.connectionGeneration || message.state.canControlRace !== true || message.state.localRole !== "racer") return false;
  const local = message.state.players.find((player) => player.id === message.localPlayerId);
  return local !== undefined && raceControlsEnabled({
    localRole: message.state.localRole,
    canControlRace: message.state.canControlRace,
    controller: local.controller,
    reclaimPending: local.reclaimPending,
    connected: local.connected,
  });
}

function canRevCountdown(): boolean {
  if (!assetsReady) return false;
  const message = snapshots?.current;
  if (message === undefined || identity === null || socket.readyState !== WebSocket.OPEN
    || message.connectionGeneration !== identity.connectionGeneration
    || message.state.paused || message.state.phase !== "countdown" || message.state.localRole !== "racer") return false;
  const local = message.state.players.find((player) => player.id === message.localPlayerId);
  return local !== undefined && local.controller === "human" && !local.reclaimPending && local.connected;
}

function canUseLaneControls(): boolean {
  if (!canControlRace()) return false;
  const car = localCar();
  return car?.result === "racing" && car.crashRecoveryTicksRemaining === 0;
}

function canSpendBoost(): boolean {
  if (!canUseLaneControls()) return false;
  const car = localCar();
  return car !== undefined && !car.ghost && car.boostCharges > 0 && car.boostTicksRemaining === 0;
}

function addTrackContent(scene: THREE.Scene, track: Track): Map<string, PickupView> {
  const pickups = new Map<string, PickupView>();
  for (const obstacle of track.fixedObstacles ?? []) {
    const prop = buildObstacle(obstacle.id);
    poseOnTrack(prop, track, obstacle.progress, obstacle.lane);
    scene.add(prop);
    const warning = new THREE.Mesh(
      new THREE.PlaneGeometry(PROVISIONAL_PRESENTATION.laneSpacing * 0.9, 4.2),
      new THREE.MeshStandardMaterial({ map: warningTexture(), roughness: 0.7, side: THREE.DoubleSide }),
    );
    warning.rotation.x = -Math.PI / 2;
    warning.receiveShadow = true;
    const marker = new THREE.Group();
    marker.add(warning);
    poseOnTrack(marker, track, obstacle.progress - 5, obstacle.lane, 0.012);
    scene.add(marker);
  }

  for (const opportunity of track.powerUpOpportunities ?? []) {
    const pickup = buildPickup(opportunity.id);
    pickups.set(opportunity.id, pickup);
    scene.add(pickup.group);
  }
  return pickups;
}

async function loadCarModels(): Promise<Map<string, THREE.Group>> {
  const loader = new GLTFLoader();
  const uniquePaths = [...new Set(RACING_CAR_ASSETS.map((asset) => asset.modelPath))];
  const loadedByPath = new Map(await Promise.all(uniquePaths.map(async (modelPath) => {
    const model = (await loader.loadAsync(modelPath)).scene;
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    return [modelPath, model] as const;
  })));
  const models = new Map<string, THREE.Group>();
  for (const asset of RACING_CAR_ASSETS) {
    const base = loadedByPath.get(asset.modelPath)!;
    const copy = base.clone(true);
    copy.name = asset.id;
    models.set(asset.id, copy);
  }
  return models;
}

function spinWheels(car: THREE.Group, speedPerSecond: number, frameSeconds: number): void {
  const wheels = car.userData.wheels as THREE.Object3D[] | undefined;
  const radius = car.userData.wheelRadius as number | undefined;
  if (wheels === undefined || radius === undefined || radius <= 0) return;
  const turn = speedPerSecond * PROVISIONAL_PRESENTATION.worldUnitsPerProgress * frameSeconds / radius;
  for (const wheel of wheels) wheel.rotation.x = (wheel.rotation.x + turn) % (Math.PI * 2);
}

function updatePowerUps(
  pickups: ReadonlyMap<string, PickupView>,
  track: Track,
  opportunities: readonly PowerUpOpportunityState[],
  frameAt: number,
): void {
  for (const opportunity of opportunities) {
    const pickup = pickups.get(opportunity.id);
    const authored = track.powerUpOpportunities?.find((value) => value.id === opportunity.id);
    if (pickup === undefined || authored === undefined) continue;
    pickup.group.visible = !opportunity.collected;
    if (opportunity.collected) continue;
    poseOnTrack(pickup.group, track, opportunity.progress ?? authored.progress, opportunity.lane, PICKUP_HEIGHT);
    const warning = opportunity.phase === "warning";
    pickup.group.scale.setScalar(warning ? 0.65 + (reducedMotion.matches ? 0 : Math.sin(frameAt / 100) * 0.12) : 1);
    for (const [effect, shape] of Object.entries(pickup.shapes)) shape.visible = effect === opportunity.effect;
    const halo = pickup.group.getObjectByName("pickup-halo") as THREE.Mesh | undefined;
    const beam = pickup.group.getObjectByName("pickup-beam") as THREE.Mesh | undefined;
    const tint = opportunity.effect === "boost" ? 0xffb833 : opportunity.effect === "shield" ? 0x6fd8ff : 0xf0523c;
    if (halo !== undefined) (halo.material as THREE.MeshBasicMaterial).color.setHex(tint);
    if (beam !== undefined) (beam.material as THREE.MeshBasicMaterial).color.setHex(tint);
    if (reducedMotion.matches) continue;
    const shape = pickup.shapes[opportunity.effect];
    shape.rotation.y = frameAt / 540;
    shape.position.y = Math.sin(frameAt / 380) * 0.1;
  }
}

function updateHazards(scene: THREE.Scene, track: Track, groups: Map<string, THREE.Group>, states: readonly HazardState[], frameAt: number): void {
  for (const state of states) {
    let hazard = groups.get(state.id);
    if (hazard === undefined) {
      hazard = buildHazard();
      groups.set(state.id, hazard);
      scene.add(hazard);
    }
    poseHazard(hazard, track, state);
    if (!reducedMotion.matches) {
      const ring = hazard.getObjectByName("hazard-ring");
      if (ring !== undefined) ring.scale.setScalar(0.92 + Math.sin(frameAt / 130) * 0.18);
    }
  }
  for (const [id, hazard] of groups) {
    if (states.some((state) => state.id === id)) continue;
    scene.remove(hazard);
    for (const child of hazard.children) {
      const solid = child as THREE.Mesh;
      solid.geometry.dispose();
      (solid.material as THREE.Material).dispose();
    }
    groups.delete(id);
  }
}

function updateStartLights(
  lights: readonly THREE.Mesh[],
  phase: string,
  countdownTicksRemaining: number | null,
): void {
  const seconds = Math.ceil((countdownTicksRemaining ?? 0) * TICK_SECONDS);
  for (const [index, light] of lights.entries()) {
    const material = light.material as THREE.MeshStandardMaterial;
    const racing = phase === "racing";
    const lit = racing || (phase === "countdown" && seconds > 0 && index < 4 - seconds);
    material.emissive.setHex(racing ? 0x2ce06a : 0xff2a15);
    material.emissiveIntensity = lit ? 2.8 : 0.12;
  }
}

function setPanel(panel: "closed" | "settings" | "credits" | "pause"): void {
  const previous = openPanel;
  openPanel = panel;
  if (panel !== "closed") { clearLocalInput(); sendInput(); }
  // Authoritative solo pause: opening Pause/Settings/Credits freezes the server simulation & timer in solo mode!
  const currentState = snapshots?.current.state;
  const isSoloLive = currentState !== undefined && currentState.soloConfiguration !== null
    && (currentState.phase === "countdown" || currentState.phase === "racing");
  const pauseHeading = document.getElementById("pause-title");
  if (pauseHeading !== null) {
    pauseHeading.textContent = currentState?.soloConfiguration !== null ? "Paused" : "Race Menu (Live)";
  }
  if (isSoloLive && socket.readyState === WebSocket.OPEN) {
    send({ type: "set_paused", paused: panel !== "closed" });
  }
  settingsPanel.hidden = panel !== "settings";
  creditsPanel.hidden = panel !== "credits";
  pauseOverlay.hidden = panel !== "pause";
  settingsButton.setAttribute("aria-expanded", String(panel === "settings"));
  creditsButton.setAttribute("aria-expanded", String(panel === "credits"));
  pauseButton.setAttribute("aria-expanded", String(panel === "pause"));
  if (panel === "settings") muteControl.focus();
  if (panel === "credits") creditsPanel.focus();
  if (panel === "pause") resumeRaceButton.focus();
  restartButton.hidden = !isSoloLive || activeCup !== null;
  if (panel === "closed" && (currentState?.phase === "racing" || currentState?.phase === "countdown")) {
    focusRace();
    if (!isSoloLive) restorePedals();
  }
  else if (panel === "closed") {
    (previous === "credits" ? creditsButton : previous === "pause" ? pauseButton : settingsButton).focus({ preventScroll: true });
  }
}

function focusRace(): void {
  canvas.focus({ preventScroll: true });
  canvas.closest(".race-stage")!.scrollIntoView({ block: "start" });
}

function updateSetupControls(): void {
  const connected = socket.readyState === WebSocket.OPEN;
  const ready = assetsReady && connected && identity === null && !reconnecting && !pendingSetup;
  for (const button of [soloButton, cupResumeButton, createButton, joinButton]) button.disabled = !ready;
  for (const button of careerButtons) button.disabled = !ready || button.dataset.locked === "true";
  startStatus.textContent = pendingSetup ? "Starting your race…"
    : !assetsReady ? "Loading circuits and cars…"
    : !connected ? "Connecting to the race server…"
    : reconnecting ? "Restoring your race…"
    : "";
  if (snapshots === null) statusValue.textContent = ready ? "Ready to race" : "Preparing race…";
}

function updateAudioSettings(): void {
  settings = { muted: muteControl.checked, volume: normalizeVolume(Number(volumeControl.value)) };
  volumeControl.value = String(settings.volume);
  volumeValue.value = `${Math.round(settings.volume * 100)}%`;
  raceAudio.update(settings);
  writeLocal(SETTINGS_KEY, serializeSettings(settings));
  void raceAudio.activate();
}

function updateBestTime(message: ServerSnapshotMessage, local: ServerSnapshotMessage["state"]["players"][number], localCarState: CarState | undefined): void {
  const track = message.state.race?.track;
  if (track?.version === undefined || localCarState === undefined) return;
  const keyIdentity = { trackId: track.id, trackVersion: track.version, configuration: message.state.configuration, soloConfiguration: message.state.soloConfiguration, carProfileId: CAR_PROFILE_ID, carProfile: localCarState.profile };
  const best = recordBestTime(localStorage, keyIdentity, {
    role: local.role, result: localCarState.result, bestTimeEligible: local.bestTimeEligible,
    finishedAtSeconds: localCarState.finishedAtSeconds,
  });
  bestTimeValue.textContent = `Local best: ${best === null ? "—" : `${best.toFixed(3)}s`}`;
}

function showWebGlFailure(): void {
  assetStatus.hidden = true;
  errorMessage.hidden = false;
  canvas.hidden = true;
  statusValue.textContent = "WebGL2 unavailable";
}

function showConnectionMessage(message: string): void {
  connectionMessage.textContent = message;
  connectionMessage.hidden = false;
}

function disableNetworkControls(): void {
  soloButton.disabled = true; cupResumeButton.disabled = true;
  for (const button of careerButtons) button.disabled = true;
  createButton.disabled = true;
  joinButton.disabled = true;
  startButton.disabled = true;
  retryRoundButton.disabled = true;
  rematchButton.disabled = true;
}

function readLocal(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeLocal(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* Local settings remain best-effort. */ }
}

function readSession(key: string): string | null {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function writeSession(key: string, value: string): void {
  try { sessionStorage.setItem(key, value); } catch { /* Reconnect remains best-effort. */ }
}

function forgetReconnect(): void {
  const roomCode = readSession(LAST_ROOM_KEY);
  try {
    if (roomCode !== null) sessionStorage.removeItem(`${TOKEN_KEY_PREFIX}${roomCode}`);
    sessionStorage.removeItem(LAST_ROOM_KEY);
  } catch { /* ignore */ }
}

function requiredElement<T extends Element>(id: string, constructor: { new (): T }): T {
  const element = document.getElementById(id);
  if (!(element instanceof constructor)) throw new Error(`Missing required element #${id}`);
  return element;
}

function selectedConfiguration(): RaceConfiguration {
  return {
    laps: Number(lapsControl.value), rules: presetControl.value as "club" | "party" | "trial",
    assist: assistControl.checked, voltage: Number(voltageControl.value) as 3 | 6 | 9,
  };
}
function recordKey(message: ServerSnapshotMessage, car: CarState): string {
  return bestTimeKey({
    trackId: message.state.race!.track.id, trackVersion: message.state.race!.track.version ?? "1.0.0",
    configuration: message.state.configuration, soloConfiguration: message.state.soloConfiguration,
    carProfileId: CAR_PROFILE_ID, carProfile: car.profile,
  });
}
