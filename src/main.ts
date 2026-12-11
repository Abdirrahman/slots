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
  CAR_LIVERY_COLORS,
  CAR_SPEC_BARS,
  buildEnhancedCar,
  updateEnhancedCar,
  updatePreviewCarLighting,
} from "./car-visuals";
import { buildTrackCornerMarkers, buildTrackStrips, createRaceVfx } from "./race-vfx";
import { stripAt } from "./track-strips";
import { createRaceMap } from "./race-map";
import { createSpeedLines } from "./speed-lines";
import { buildWorkshop } from "./workshop-scenery";
import "./style.css";

import { readGhost, saveGhost, sampleGhost, scoreCupRound, type GhostRun } from "./replay";
import { RaceAudio } from "./audio";
import {
  DEFAULT_TRACK,
  PLAYABLE_TRACKS,
  WORKSHOP_TRACK,
  isPlayableTrackId,
  trackById,
  type PlayableTrackId,
} from "./authored-track";
import { DEFAULT_CAR_ASSET_ID, DINING_MAP_ASSET, RACING_CAR_ASSETS, isRacingCarAssetId } from "./racing-assets";
import { bestTimeKey, readBestTime, recordBestTime } from "./best-times";
import { isEditingControl, laneIntentForKey } from "./controls";
import { EventFeedbackConsumer, raceEventInvolvesCar, resultTransitionFeedback, type EventFeedback } from "./feedback";

import {
  acceptSnapshot,
  interpolateSnapshotCar,
  parseServerMessage,
  predictLocalCarPose,
  snapshotAlpha,
  snapshotCarMotion,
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
  chaseCameraPose,
  raceStandings,
  sampleTrackPose,
  selectCameraCarId,
  speedCameraFov,
  type CameraPose,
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
const circuitPills = [...document.querySelectorAll<HTMLButtonElement>("[data-track-id]")];

const CAMERA_LABELS = ["Chase", "Low", "Bonnet", "Wide"] as const;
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
const cupButton = requiredElement("cup-button", HTMLButtonElement);
const garageButton = requiredElement("garage-button", HTMLButtonElement);
const speedValue = requiredElement("speed-value", HTMLElement);
const gripValue = requiredElement("grip-value", HTMLElement);
const gripMeter = requiredElement("grip-meter", HTMLMeterElement);
const inventoryValue = requiredElement("inventory-value", HTMLElement);
const sectorValue = requiredElement("sector-value", HTMLElement);
const cupValue = requiredElement("cup-value", HTMLElement);

const cornerRadar = requiredElement("corner-radar", HTMLElement);
const cornerArrow = requiredElement("corner-arrow", HTMLElement);
const cornerLabel = requiredElement("corner-label", HTMLElement);
const cornerDistance = requiredElement("corner-distance", HTMLElement);
const flowBadge = requiredElement("flow-badge", HTMLElement);
const laneGripCells = [...document.querySelectorAll<HTMLElement>("#lane-grip-strip > span")];

const voltMeter = requiredElement("volt-meter", HTMLElement);
const voltLabel = requiredElement("volt-label", HTMLElement);
const voltFill = requiredElement("volt-fill", HTMLElement);
const laneLockWarning = requiredElement("lane-lock-warning", HTMLElement);

const slingshotMeter = requiredElement("slingshot-meter", HTMLElement);
const slingshotLabel = requiredElement("slingshot-label", HTMLElement);
const slingshotFill = requiredElement("slingshot-fill", HTMLElement);

const launchHud = requiredElement("launch-hud", HTMLElement);
const launchNeedle = requiredElement("launch-needle", HTMLElement);
const launchReadout = requiredElement("launch-readout", HTMLElement);

const itemDock = requiredElement("item-dock", HTMLElement);
const dockBoost = requiredElement("dock-boost", HTMLElement);
const dockBoostVal = requiredElement("dock-boost-val", HTMLElement);
const dockJump = requiredElement("dock-jump", HTMLElement);
const dockJumpVal = requiredElement("dock-jump-val", HTMLElement);
const dockShield = requiredElement("dock-shield", HTMLElement);
const dockShieldVal = requiredElement("dock-shield-val", HTMLElement);
const dockMine = requiredElement("dock-mine", HTMLElement);
const dockMineVal = requiredElement("dock-mine-val", HTMLElement);
const dockBarge = requiredElement("dock-barge", HTMLElement);
const dockBargeVal = requiredElement("dock-barge-val", HTMLElement);
const dockZap = requiredElement("dock-zap", HTMLElement);
const dockZapVal = requiredElement("dock-zap-val", HTMLElement);

const resultsHeading = requiredElement("results-heading", HTMLElement);
const telemetryGrid = requiredElement("telemetry-grid", HTMLElement);
const statTopSpeed = requiredElement("stat-top-speed", HTMLElement);
const statSlingshots = requiredElement("stat-slingshots", HTMLElement);
const statApexes = requiredElement("stat-apexes", HTMLElement);
const statBestSector = requiredElement("stat-best-sector", HTMLElement);

const heldControls = new Set<string>();
let gamepadThrottle = 0, gamepadBrake = false;
let ghostRun: GhostRun | null = null;
let runSamples: [number, number, number][] = [];
let sectorTimes: number[] = [];
let lastSectorAt = 0;
const sectorEvents = new Set<string>();
let cup: { round: number; scores: Record<string, number>; completed: string[] } | null = null;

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
if (!isRacingCarAssetId(selectedCarAssetId)) selectedCarAssetId = DEFAULT_CAR_ASSET_ID;
const storedTrack = readLocal(TRACK_SELECTION_KEY);
let selectedTrackId: PlayableTrackId = isPlayableTrackId(storedTrack) ? storedTrack : "dining-table-run";
const storedMood = readLocal(MOOD_KEY);
let activeMood: LightingMood = storedMood === "sunset" || storedMood === "night" ? storedMood : "golden";
let assetsReady = false;
let onTrackChange: ((id: PlayableTrackId) => void) | null = null;
let onMoodChange: ((mood: LightingMood) => void) | null = null;

buildGarage();
applyCircuitLabels(selectedTrackId);
applyMoodUi(activeMood);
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
let snapshotReceivedAt = performance.now();
let predictedLaneChange: LaneChangeDirection | undefined;
let predictedLaneSequence: number | null = null;
let predictedLaneAt = 0;
let protocolFailure = false;
let reconnectAttempts = 0;
let reconnecting = false;
let pendingSetup = false;
let identity: Extract<ServerMessage, { type: "identity" }> | null = null;
let socket!: WebSocket;
const feedbackConsumer = new EventFeedbackConsumer();
const feedbackQueue: EventFeedback[] = [];
const recordedRaces = new Set<string>();
const PICKUP_HEIGHT = 0.95;
let openPanel: "closed" | "settings" | "credits" = "closed";
let settings = parseStoredSettings(readLocal(SETTINGS_KEY));
const raceAudio = new RaceAudio(settings);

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
  const words = meta.name.split(" ");
  circuitTitle.innerHTML = words.length > 1
    ? `${words[0]}<br> ${words.slice(1).join(" ")}<span>.</span>`
    : `${meta.name}<span>.</span>`;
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
connect();
window.setInterval(() => {
  if (canControlRace() || canRevCountdown()) sendInput();
}, 100);

soloButton.addEventListener("click", () => { cup = null; sendSetup("create_solo_race"); });
cupButton.addEventListener("click", () => {
  cup = { round: 0, scores: {}, completed: [] }; voltageControl.value = "3";
  if (presetControl.value === "trial") presetControl.value = "club";
  sendSetup("create_solo_race");
});
garageButton.addEventListener("click", () => { forgetReconnect(); location.reload(); });
function updateRaceOptions(): void {
  const trial = presetControl.value === "trial";
  soloBotCount.disabled = trial; soloBotDifficulty.disabled = trial; cupButton.hidden = trial;
  createButton.hidden = trial;
  rulesDescription.textContent = trial
    ? "No items, no bots. Race your personal-best ghost; nail clean corners for Apex Exit momentum."
    : presetControl.value === "party"
      ? "Shared pickups with comeback item odds. Draft + switch lane to Slingshot; chain 3 clean corners for a free Boost."
      : "Shared pickups with equal odds. Draft + switch lane to Slingshot; chain clean corners for Apex Flow.";
  soloSummary.textContent = `${lapsControl.value} ${lapsControl.value === "1" ? "lap" : "laps"} · ${trial ? "Time Trial · personal-best ghost" : `${soloBotCount.value} ${soloBotDifficulty.value} opponents`} · ${voltageControl.value}V · ${assistControl.checked ? "automatic throttle" : "manual throttle"}`;
  startInstructions.textContent = assistControl.checked
    ? "Automatic throttle & corner braking. A / D changes lanes, Shift jumps hazards, F side-barges, X fires Rail Zap at 100% Volt!"
    : "Hold W / ↑ throttle, S / ↓ brake, A / D lanes, Shift jumps hazards, F barges rivals, X fires Rail Zap at 100% Volt!";
}
for (const control of [presetControl, voltageControl, lapsControl, assistControl, soloBotCount, soloBotDifficulty]) control.addEventListener("change", updateRaceOptions);
updateRaceOptions();
createButton.addEventListener("click", () => sendSetup("create_room"));
joinButton.addEventListener("click", () => sendSetup("join_room"));
startButton.addEventListener("click", () => {
  if (assetsReady && snapshots?.current.state.canStartRace === true) send({ type: "start_race" });
});
rematchButton.addEventListener("click", () => {
  void raceAudio.activate();
  const message = snapshots?.current;
  if (assetsReady && message?.state.canRematch === true && message.raceId !== null) {
    if (cup !== null && cup.round < 2) { cup.round += 1; voltageControl.value = String([3, 6, 9][cup.round]); }
    else if (cup !== null) cup = null;
    send({ type: "rematch", raceId: message.raceId, ...(cup === null ? {} : { configuration: selectedConfiguration() }) });
    canvas.focus();
  }
});
settingsButton.addEventListener("click", () => { void raceAudio.activate(); setPanel(panelVisibility(openPanel, "settings")); });
creditsButton.addEventListener("click", () => { void raceAudio.activate(); setPanel(panelVisibility(openPanel, "credits")); });
muteControl.addEventListener("change", updateAudioSettings);
volumeControl.addEventListener("input", updateAudioSettings);
for (const button of [soloButton, cupButton, createButton, joinButton, startButton]) button.addEventListener("click", () => { void raceAudio.activate(); });

const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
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
    const roomCode = readSession(LAST_ROOM_KEY);
    const token = roomCode === null ? null : readSession(`${TOKEN_KEY_PREFIX}${roomCode}`);
    if (roomCode !== null && token !== null) {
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
      if (event.type === "slingshot_activated" && event.carId === identity.localPlayerId) raceTelemetry.slingshots += 1;
      if (event.type === "apex_exit" && event.carId === identity.localPlayerId) raceTelemetry.apexes += 1;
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
        eventMessage.textContent = item.announcement;
        eventMessageUntil = performance.now() + 2400;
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

function isRevvingCountdown(): boolean {
  return heldControls.has("KeyW") || heldControls.has("ArrowUp") || heldControls.has("Space") || gamepadThrottle > 0.5;
}

function sendInput(laneChange?: LaneChangeDirection, useBoost?: true, item?: "useShield" | "useMine" | "barge" | "jump" | "zap"): void {
  const raceId = snapshots?.current.raceId;
  const inCountdown = canRevCountdown();
  if ((!canControlRace() && !inCountdown) || raceId === null || raceId === undefined) return;
  const throttle = inCountdown
    ? (isRevvingCountdown() ? 1 : 0)
    : (heldControls.has("KeyW") || heldControls.has("ArrowUp") ? 1 : gamepadThrottle);
  const sent = send({
    type: "input", raceId,
    throttle,
    brake: !inCountdown && (heldControls.has("KeyS") || heldControls.has("ArrowDown") || gamepadBrake),
    ...(inCountdown || item === undefined ? {} : { [item]: true }),
    ...(inCountdown || laneChange === undefined ? {} : { laneChange }),
    ...(inCountdown || useBoost === undefined ? {} : { useBoost }),
  });
  const car = localCar();
  if (!inCountdown && laneChange !== undefined && predictedLaneChange === undefined
    && car?.laneTransition === null && (car.jumpTicks ?? 0) === 0 && (car.laneLockTicks ?? 0) === 0) {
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
  snapshotReceivedAt = performance.now();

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
  if (message.raceId !== previous?.raceId) {
    runSamples = []; sectorTimes = []; lastSectorAt = 0; sectorEvents.clear();
    raceTelemetry = { topSpeedKmh: 0, slingshots: 0, apexes: 0, bestSector: Infinity };
    localLaunchRev = 0;
    eventMessage.textContent = ""; feedbackQueue.length = 0;
    sectorValue.textContent = "Sector times appear at checkpoints";
    sectorValue.dataset.delta = "";
    ghostRun = localCarState === undefined || message.state.race === null || message.state.configuration.rules !== "trial" ? null
      : readGhost({ getItem: readLocal, setItem: writeLocal }, recordKey(message, localCarState), message.state.race.track.length);
  }
  if (localCarState !== undefined && message.state.race !== null && message.state.phase === "racing" && localCarState.result === "racing") {
    const kmh = Math.round(localCarState.speed * 3.6 * PROVISIONAL_PRESENTATION.worldUnitsPerProgress);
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
    }
    if (cup !== null && !cup.completed.includes(message.raceId) && message.state.race !== null) {
      cup.completed.push(message.raceId);
      const places = raceStandings(message.state.race.track, message.state.race.cars);
      const scores = scoreCupRound(places.map((place) => ({
        id: place.carId === message.localPlayerId ? "You" : message.state.configuredBots.find((bot) => bot.id === place.carId)?.name ?? "Racer",
        finished: message.state.race!.cars.find((car) => car.id === place.carId)!.result === "finished",
      })));
      for (const [name, points] of Object.entries(scores)) cup.scores[name] = (cup.scores[name] ?? 0) + points;
      if (cup.completed.length === 3 && (cup.scores.You ?? 0) > Math.max(0, ...Object.entries(cup.scores).filter(([name]) => name !== "You").map(([, score]) => score))) writeLocal("slots:dining-cup-winner", "1");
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
  if (message.state.phase === "countdown" && previous?.state.phase !== "countdown") {
    localLaunchRev = 0;
    if (openPanel !== "closed") setPanel("closed");
    focusRace();
  }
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
  readonly effects: PooledEffect[];
  readonly cars: Map<string, THREE.Group>;
  readonly hazards: Map<string, THREE.Group>;
  readonly drawMap: ReturnType<typeof createRaceMap>;
  previewCar: THREE.Group | null;
  ghostCar: THREE.Group | null;
  ghostAssetId: string;
}

async function startPresentation(context: WebGL2RenderingContext): Promise<void> {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  } catch {
    showWebGlFailure();
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;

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
    return {
      id: "dining-table-run",
      track: DEFAULT_TRACK,
      scene,
      atmosphere,
      startLights,
      pickups,
      strips,
      vfx: createRaceVfx(scene),
      effects: createEffectPool(scene, 14),
      cars: new Map(),
      hazards: new Map(),
      drawMap: createRaceMap(minimapCanvas, DEFAULT_TRACK),
      previewCar: null,
      ghostCar: null,
      ghostAssetId: "",
    };
  }

  function createWorkshopStage(): CircuitStage {
    const scene = new THREE.Scene();
    buildWorkshop(scene);
    const trackView = buildTrackView(WORKSHOP_TRACK);
    scene.add(trackView.group);
    const atmosphere = enhanceWorkshopScene(scene, renderer, activeMood);
    const pickups = addTrackContent(scene, WORKSHOP_TRACK);
    const strips = buildTrackStrips(WORKSHOP_TRACK);
    scene.add(strips.group);
    scene.add(buildTrackCornerMarkers(WORKSHOP_TRACK));
    return {
      id: "workshop-bench",
      track: WORKSHOP_TRACK,
      scene,
      atmosphere,
      startLights: trackView.startLights,
      pickups,
      strips,
      vfx: createRaceVfx(scene),
      effects: createEffectPool(scene, 14),
      cars: new Map(),
      hazards: new Map(),
      drawMap: createRaceMap(minimapCanvas, WORKSHOP_TRACK),
      previewCar: null,
      ghostCar: null,
      ghostAssetId: "",
    };
  }

  const stages = new Map<PlayableTrackId, CircuitStage>();
  stages.set("dining-table-run", createDiningStage());
  stages.set("workshop-bench", createWorkshopStage());

  let stage = stages.get(selectedTrackId) ?? stages.get("dining-table-run")!;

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

  function syncPreviewCar(targetStage: CircuitStage): void {
    if (targetStage.previewCar !== null) {
      targetStage.scene.remove(targetStage.previewCar);
      disposeCarMaterials(targetStage.previewCar);
    }
    const asset = RACING_CAR_ASSETS.find((candidate) => candidate.id === selectedCarAssetId)!;
    targetStage.previewCar = buildEnhancedCar(asset, carModels.get(asset.id)!);
    placeOnSurface(targetStage.previewCar, sampleTrackPose(targetStage.track, 0, 1), PROVISIONAL_PRESENTATION.trackSurfaceY);
    updatePreviewCarLighting(targetStage.previewCar, targetStage.atmosphere.headlightStrength());
    targetStage.scene.add(targetStage.previewCar);
  }
  for (const s of stages.values()) syncPreviewCar(s);

  onTrackChange = (id) => {
    const next = stages.get(id);
    if (next === undefined || next === stage) return;
    stage = next;
    renderPass.scene = stage.scene;
    bloom.strength = stage.atmosphere.bloomStrength();
    bloom.threshold = stage.atmosphere.bloomThreshold();
    cameraPose = null;
    if (snapshots === null) syncPreviewCar(stage);
  };

  onMoodChange = (mood) => {
    for (const s of stages.values()) {
      s.atmosphere.setMood(mood);
      if (s.previewCar !== null) updatePreviewCarLighting(s.previewCar, s.atmosphere.headlightStrength());
    }
    bloom.strength = stage.atmosphere.bloomStrength();
    bloom.threshold = stage.atmosphere.bloomThreshold();
  };

  assetsReady = true;
  assetStatus.hidden = true;
  updateUi();
  updateSetupControls();
  carGrid.addEventListener("change", () => {
    for (const s of stages.values()) syncPreviewCar(s);
    void raceAudio.activate().then(() => raceAudio.playMenu());
  });

  const presentationPoses = new Map<string, TrackPose>();
  const carColorMap = new Map<string, string>();
  let cameraPose: CameraPose | null = null;
  let followedCameraCarId: string | null = null;
  let previousFrameAt = performance.now();
  let cameraImpulse = 0;
  let smoothBankRoll = 0;
  let smoothBoostPullback = 0;
  let cinematicSeconds = 0;
  let victoryOrbitSeconds = 0;

  const driveKey = (code: string, down: boolean, repeat = false): void => {
    if (["KeyW", "ArrowUp", "KeyS", "ArrowDown"].includes(code)) {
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
    if (code === "Space") { if (canSpendBoost()) sendInput(undefined, true); }
    else if (code === "ShiftLeft" || code === "ShiftRight" || code === "KeyJ") sendInput(undefined, undefined, "jump");
    else if (code === "KeyX") sendInput(undefined, undefined, "zap");
    else if (code === "KeyQ") sendInput(undefined, undefined, "useShield");
    else if (code === "KeyE") sendInput(undefined, undefined, "useMine");
    else if (code === "KeyF") sendInput(undefined, undefined, "barge");
    else { const lane = laneIntentForKey(code, false); if (lane !== undefined) sendInput(lane); }
  };

  const drivingKeys = ["KeyW", "ArrowUp", "KeyS", "ArrowDown", "KeyA", "ArrowLeft", "KeyD", "ArrowRight", "Space", "ShiftLeft", "ShiftRight", "KeyJ", "KeyX", "KeyQ", "KeyE", "KeyF"];
  window.addEventListener("keydown", (event) => {
    if (event.code === "Escape" && openPanel !== "closed") { event.preventDefault(); setPanel("closed"); return; }
    if (event.code === "KeyC" && openPanel === "closed" && !event.repeat && !isEditingControl(event.target instanceof HTMLElement ? event.target : null)) {
      cycleCamera(); return;
    }
    if (event.code === "KeyL" && openPanel === "closed" && !event.repeat && !isEditingControl(event.target instanceof HTMLElement ? event.target : null)) {
      cycleMood(); return;
    }
    if (isEditingControl(event.target instanceof HTMLElement ? event.target : null) || openPanel !== "closed" || !drivingKeys.includes(event.code)) return;
    event.preventDefault(); driveKey(event.code, true, event.repeat);
  });
  window.addEventListener("keyup", (event) => { driveKey(event.code, false); });
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-drive]")) {
    button.addEventListener("pointerdown", (event) => { event.preventDefault(); button.setPointerCapture(event.pointerId); driveKey(button.dataset.drive!, true); });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(type, () => driveKey(button.dataset.drive!, false));
  }
  window.addEventListener("blur", () => { heldControls.clear(); gamepadThrottle = 0; gamepadBrake = false; sendInput(); clearLocalInput(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      heldControls.clear(); gamepadThrottle = 0; gamepadBrake = false; sendInput();
      raceAudio.updateEngine(0, 1, false, false, false, false); raceAudio.setMusic(false);
    } else updateUi();
  });
  let previousGamepadButtons: boolean[] = [];
  const pollGamepad = (): void => {
    const pad = navigator.getGamepads?.()[0];
    gamepadThrottle = pad && document.hasFocus() && openPanel === "closed" ? pad.buttons[7]?.value ?? 0 : 0;
    gamepadBrake = !!pad && document.hasFocus() && openPanel === "closed" && (pad.buttons[6]?.value ?? 0) > 0.2;
    if (!pad || !document.hasFocus() || openPanel !== "closed") { previousGamepadButtons = []; return; }
    for (const [index, code] of [[14, "ArrowLeft"], [15, "ArrowRight"], [0, "Space"], [4, "ShiftLeft"], [5, "KeyX"], [2, "KeyQ"], [1, "KeyE"], [3, "KeyF"]] as const) {
      if (pad.buttons[index]?.pressed && !previousGamepadButtons[index]) driveKey(code, true);
    }
    previousGamepadButtons = pad.buttons.map((button) => button.pressed);
  };
  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(renderFrame);

  function renderFrame(frameAt: number): void {
    const frameSeconds = Math.min(0.1, Math.max(0, (frameAt - previousFrameAt) / 1_000));
    previousFrameAt = frameAt;
    cinematicSeconds += frameSeconds;
    stage.atmosphere.update(cinematicSeconds, reducedMotion.matches);
    stage.strips.update(cinematicSeconds, reducedMotion.matches);
    pollGamepad();

    const pair = snapshots;
    const race = pair?.current.state.race;
    if (pair !== null && pair !== undefined && race !== null && race !== undefined) {
      if (stage.previewCar !== null) {
        stage.scene.remove(stage.previewCar);
        disposeCarMaterials(stage.previewCar);
        stage.previewCar = null;
      }

      // Countdown local launch rev indicator
      if (pair.current.state.phase === "countdown" && pair.current.state.configuration.rules !== undefined) {
        if (isRevvingCountdown()) localLaunchRev = Math.min(44, localLaunchRev + frameSeconds * 30);
        else localLaunchRev = Math.max(0, localLaunchRev - frameSeconds * 30);
        updateLaunchMeter(localLaunchRev);
      } else {
        launchHud.hidden = true;
      }

      const elapsed = (performance.now() - snapshotReceivedAt) / 1_000;
      const presentedTick = THREE.MathUtils.lerp(pair.previous?.state.race?.tick ?? race.tick, race.tick, snapshotAlpha(elapsed));
      presentationPoses.clear();
      carColorMap.clear();
      const activeIds = new Set<string>();
      const baseHeadlights = stage.atmosphere.headlightStrength();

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

        const pose = carState.id === pair.current.localPlayerId && canControlRace()
          ? predictLocalCarPose(pair, carState.id, elapsed, livePredictedLaneChange())
          : interpolateSnapshotCar(pair, carState.id, snapshotAlpha(elapsed));
        if (pose !== null) {
          presentationPoses.set(carState.id, pose);
          car.visible = true;
          const spinning = !reducedMotion.matches && carState.crashRecoveryTicksRemaining > 0;
          const returning = !reducedMotion.matches && carState.laneTransition?.phase === "returning";
          placeOnSurface(
            car,
            pose,
            PROVISIONAL_PRESENTATION.trackSurfaceY,
            spinning ? (presentedTick % 12) * Math.PI / 6 : 0,
            returning ? (carState.laneTransition!.to - carState.laneTransition!.from) * 0.14 : 0,
          );
          const previousSpeed = pair.previous?.state.race?.cars.find((previous) => previous.id === carState.id)?.speed ?? carState.speed;
          const braking = carState.speed < previousSpeed - 0.015;
          // Boost headlights slightly while under the dining table tunnel
          const inTableTunnel = stage.id === "dining-table-run" && pose.z > 6 && pose.z < 34 && Math.abs(pose.x) < 28;
          const headlightStrength = Math.min(1, baseHeadlights + (inTableTunnel ? 0.35 : 0));

          const followTargetId = selectCameraCarId(race.cars, pair.current.localPlayerId);
          updateEnhancedCar(car, carState, {
            braking,
            previousSpeed,
            frameSeconds,
            elapsedSeconds: cinematicSeconds,
            reducedMotion: reducedMotion.matches,
            headlightStrength,
            hideCloseEffects: cameraMode === 2 && carState.id === followTargetId,
          });
          stage.vfx.car(car, carState, frameSeconds, reducedMotion.matches, braking);
          if (!reducedMotion.matches) spinWheels(car, carState.speed, frameSeconds);
        }
      }
      for (const [id, car] of stage.cars) {
        if (activeIds.has(id)) continue;
        stage.scene.remove(car);
        disposeCarMaterials(car);
        stage.cars.delete(id);
      }
      stage.vfx.pruneCars(activeIds);

      const localCarState = race.cars.find((candidate) => candidate.id === pair.current.localPlayerId);
      stage.vfx.slipstream(localCarState, race.cars, stage.cars, race.track.length, cinematicSeconds, reducedMotion.matches);

      const ghostPose = ghostRun === null || pair.current.state.configuration.rules !== "trial" || pair.current.state.phase !== "racing" ? null
        : sampleGhost(ghostRun, ((pair.previous?.state.race?.tick ?? race.tick)
          + (race.tick - (pair.previous?.state.race?.tick ?? race.tick)) * snapshotAlpha(elapsed)) * TICK_SECONDS);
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

      updatePowerUps(stage.pickups, race.track, race.powerUpOpportunities, frameAt);
      updateHazards(stage.scene, race.track, stage.hazards, race.hazards, frameAt);
      updateStartLights(stage.startLights, pair.current.state.phase, pair.current.state.countdownTicksRemaining);

      while (feedbackQueue.length > 0) {
        const feedback = feedbackQueue.shift()!;
        const source = feedback.sourceId === null ? undefined : stage.cars.get(feedback.sourceId) ?? stage.hazards.get(feedback.sourceId);
        const localSource = stage.cars.get(pair.current.localPlayerId) ?? stage.cars.values().next().value;
        triggerEffect(stage.effects, source ?? localSource, feedback, reducedMotion.matches);
        if (source ?? localSource) stage.vfx.burst((source ?? localSource)!, feedback.effect, reducedMotion.matches);
        cameraImpulse = Math.max(cameraImpulse, feedback.cameraImpulse);
      }
      updateEffects(stage.effects, reducedMotion.matches, frameSeconds);
      stage.drawMap(race.cars, pair.current.localPlayerId, presentationPoses, {
        pickups: race.powerUpOpportunities,
        hazards: race.hazards,
        carColors: carColorMap,
      });

      const followId = selectCameraCarId(race.cars, pair.current.localPlayerId);
      if (followId !== followedCameraCarId) {
        followedCameraCarId = followId;
        cameraPose = null;
      }
      const followedPose = followId === null ? undefined : presentationPoses.get(followId);
      const followedCar = followId === null ? undefined : race.cars.find((state) => state.id === followId);
      if (followedPose !== undefined) {
        camera.clearViewOffset();
        const isResults = pair.current.state.phase === "results";
        const boosting = (followedCar?.boostTicksRemaining ?? 0) > 0;
        const slingshotting = (followedCar?.slingshotTicks ?? 0) > 0;
        const apexSurging = (followedCar?.apexTicks ?? 0) > 0;
        const surging = slingshotting || apexSurging;

        if (isResults && !reducedMotion.matches) {
          victoryOrbitSeconds += frameSeconds;
          const orbitAngle = followedPose.heading + 0.5 + victoryOrbitSeconds * 0.42;
          camera.up.set(0, 1, 0);
          camera.fov = THREE.MathUtils.lerp(camera.fov, 48, 1 - Math.exp(-5 * frameSeconds));
          camera.updateProjectionMatrix();
          camera.position.set(
            followedPose.x + Math.sin(orbitAngle) * 6.8,
            followedPose.y + 2.5,
            followedPose.z + Math.cos(orbitAngle) * 6.8,
          );
          camera.lookAt(followedPose.x, followedPose.y + 0.45, followedPose.z);
          speedLines.render(0, "#70e2e6", cinematicSeconds, frameSeconds, reducedMotion.matches);
        } else {
          victoryOrbitSeconds = 0;
          cameraPose = chaseCameraPose(followedPose, cameraPose, frameSeconds, cameraImpulse, reducedMotion.matches);
          const baseFov = cameraMode === 1 ? 66 : cameraMode === 2 ? 73 : cameraMode === 3 ? 52 : speedCameraFov(
            followedCar?.speed ?? 0,
            followedCar?.profile.topSpeedPerSecond ?? 1,
            reducedMotion.matches,
          );
          const surgeFovBonus = reducedMotion.matches ? 0 : (boosting ? 4.5 : slingshotting ? 3.5 : apexSurging ? 2.2 : 0);
          const targetFov = baseFov + (cameraMode === 3 ? 0 : surgeFovBonus);
          if (Math.abs(camera.fov - targetFov) > 0.01) {
            camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-8 * frameSeconds));
            camera.updateProjectionMatrix();
          }
          const shake = reducedMotion.matches
            ? 0
            : (Math.max(0, camera.fov - PROVISIONAL_PRESENTATION.cameraFovAtRest)
              / (PROVISIONAL_PRESENTATION.cameraFovAtBoost - PROVISIONAL_PRESENTATION.cameraFovAtRest))
              * PROVISIONAL_PRESENTATION.cameraShake
              + cameraImpulse * 0.25;

          const followedMotion = followId === null ? null : snapshotCarMotion(pair, followId, snapshotAlpha(elapsed));
          const ahead = sampleTrackPose(race.track, (followedMotion?.progress ?? followedCar?.progress ?? 0) + 11, followedPose.lanePosition);

          // Subtle dynamic corner banking on Chase / Low Arcade cameras
          const targetBank = reducedMotion.matches || cameraMode === 3 ? 0 : THREE.MathUtils.clamp(-followedPose.bank * 0.42, -0.1, 0.1);
          smoothBankRoll = THREE.MathUtils.lerp(smoothBankRoll, targetBank, 1 - Math.exp(-6 * frameSeconds));
          camera.up.set(Math.sin(smoothBankRoll), Math.cos(smoothBankRoll), 0);

          const targetPullback = reducedMotion.matches ? 0 : boosting ? 0.65 : surging ? 0.35 : 0;
          smoothBoostPullback = THREE.MathUtils.lerp(smoothBoostPullback, targetPullback, 1 - Math.exp(-7 * frameSeconds));

          if (cameraMode === 1) {
            // Low Arcade rail-hugger cam
            const fwdX = Math.sin(followedPose.heading);
            const fwdZ = Math.cos(followedPose.heading);
            const dist = 3.85 + smoothBoostPullback * 0.7;
            const desiredPos = new THREE.Vector3(
              followedPose.x - fwdX * dist + Math.sin(frameAt / 37) * shake,
              followedPose.y + 1.55 + Math.sin(frameAt / 29) * shake,
              followedPose.z - fwdZ * dist + Math.cos(frameAt / 41) * shake,
            );
            camera.position.lerp(desiredPos, reducedMotion.matches ? 1 : 1 - Math.exp(-12 * frameSeconds));
            camera.lookAt(ahead.x, ahead.y + 0.55, ahead.z);
          } else if (cameraMode === 2) {
            // Bonnet cam follows jump arc smoothly
            const jumpTicks = followedCar?.jumpTicks ?? 0;
            const jumpLift = jumpTicks > 0 ? Math.sin(Math.min(1, Math.max(0, 1 - jumpTicks / 17)) * Math.PI) * 1.38 : 0;
            camera.position.copy(surfaceOffset(followedPose, 0.86 + jumpLift));
            camera.position.x += Math.sin(followedPose.heading) * 0.55;
            camera.position.z += Math.cos(followedPose.heading) * 0.55;
            camera.lookAt(ahead.x, ahead.y + 0.65, ahead.z);
          } else if (cameraMode === 3) {
            // Wide broadcast diorama cam (keeps below table underside while passing through the dining tunnel)
            const amount = reducedMotion.matches ? 1 : 1 - Math.exp(-5 * frameSeconds);
            const underTable = stage.id === "dining-table-run" && followedPose.z > 4 && followedPose.z < 36 && Math.abs(followedPose.x) < 30;
            const wideHeight = underTable ? 4.4 : 8.2;
            const wideBack = underTable ? 7.4 : 11;
            camera.position.lerp(new THREE.Vector3(
              followedPose.x - Math.sin(followedPose.heading) * wideBack,
              followedPose.y + wideHeight,
              followedPose.z - Math.cos(followedPose.heading) * wideBack), amount);
            camera.lookAt(followedPose.x + Math.sin(followedPose.heading) * 4, followedPose.y + 0.35, followedPose.z + Math.cos(followedPose.heading) * 4);
          } else {
            // Enhanced Chase cam
            const fwdX = Math.sin(followedPose.heading);
            const fwdZ = Math.cos(followedPose.heading);
            camera.position.set(
              cameraPose.x - fwdX * smoothBoostPullback + Math.sin(frameAt / 41) * shake,
              cameraPose.y + Math.sin(frameAt / 29) * shake,
              cameraPose.z - fwdZ * smoothBoostPullback + Math.sin(frameAt / 37) * shake,
            );
            camera.lookAt(
              THREE.MathUtils.lerp(cameraPose.targetX, ahead.x, 0.65),
              THREE.MathUtils.lerp(cameraPose.targetY, ahead.y + 0.55, 0.65),
              THREE.MathUtils.lerp(cameraPose.targetZ, ahead.z, 0.65),
            );
          }

          // Screen-space radial speed lines
          const topRatio = (followedCar?.speed ?? 0) / Math.max(1, followedCar?.profile.topSpeedPerSecond ?? 18);
          const lineIntensity = pair.current.state.phase !== "racing" || followedCar?.crashRecoveryTicksRemaining
            ? 0
            : boosting ? 0.92 : slingshotting ? 0.68 : apexSurging ? 0.52 : Math.max(0, (topRatio - 0.92) * 2.4);
          const lineColor = boosting ? "#78eeff" : slingshotting ? "#56f5cb" : apexSurging ? "#ffd666" : "#fff1d4";
          speedLines.render(lineIntensity, lineColor, cinematicSeconds, frameSeconds, reducedMotion.matches);
        }

        const isRevving = pair.current.state.phase === "countdown" && isRevvingCountdown();
        raceAudio.updateEngine(
          isRevving ? (followedCar?.profile.topSpeedPerSecond ?? 18) * Math.min(1, localLaunchRev / 22) : (followedCar?.speed ?? 0),
          followedCar?.profile.topSpeedPerSecond ?? 1,
          heldControls.has("KeyS") || heldControls.has("ArrowDown") || gamepadBrake,
          (followedCar?.boostTicksRemaining ?? 0) > 0,
          !document.hidden && (
            (pair.current.state.phase === "racing" && followedCar?.result === "racing" && (followedCar?.crashRecoveryTicksRemaining ?? 0) === 0)
            || isRevving
          ),
          (followedCar?.slingshotTicks ?? 0) > 0 || (followedCar?.apexTicks ?? 0) > 0,
        );
      }
      cameraImpulse *= Math.exp(Math.log(0.88) * frameSeconds * 60);
    } else if (stage.previewCar !== null) {
      camera.up.set(0, 1, 0);
      const pose = sampleTrackPose(stage.track, 0, 1);
      const angle = pose.heading + 0.6 + (reducedMotion.matches ? 0 : Math.sin(cinematicSeconds * 0.18) * 0.45);
      camera.fov = 44;
      camera.position.set(pose.x + Math.sin(angle) * 5.9, pose.y + 2.25, pose.z + Math.cos(angle) * 5.9);
      camera.lookAt(pose.x, pose.y + 0.35, pose.z);
      if (canvas.clientWidth > 760) camera.setViewOffset(canvas.clientWidth, canvas.clientHeight, -canvas.clientWidth * 0.17, 0, canvas.clientWidth, canvas.clientHeight);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      stage.drawMap([], null, presentationPoses);
      speedLines.render(0, "#70e2e6", cinematicSeconds, frameSeconds, reducedMotion.matches);
      raceAudio.updateEngine(0, 1, false, false, false, false);
    }

    stage.vfx.update(frameSeconds);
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
  const local = state.players.find((player) => player.id === message.localPlayerId);
  const localCarState = state.race?.cars.find((car) => car.id === message.localPlayerId);
  const surging = (localCarState?.slingshotTicks ?? 0) > 0 || (localCarState?.apexTicks ?? 0) > 0;
  document.body.dataset.boost = String((localCarState?.boostTicksRemaining ?? 0) > 0);
  document.body.dataset.surge = String(surging);
  document.body.dataset.risk = String((localCarState?.deslotPressure ?? 0) > 0);
  document.body.dataset.locked = String((localCarState?.laneLockTicks ?? 0) > 0);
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
    const name = player?.name ?? state.configuredBots.find((bot) => bot.id === standing.carId)?.name ?? "Racer";
    const place = document.createElement("b"); place.textContent = String(standing.position).padStart(2, "0");
    const label = document.createElement("span"); label.textContent = standing.carId === message.localPlayerId ? "You" : name;
    const gap = document.createElement("small"); gap.textContent = standing.position === 1 ? "LEADER" : formatGap(standing.gapToLeader, localCarState?.speed ?? 0);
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
    ? "Auto throttle · A / D lanes · Shift Jump · F Side-Barge / Ram · X Rail Zap at 100% Volt!"
    : "W / ↑ throttle · S / ↓ brake · A / D lanes · Shift Jump · F Side-Barge · X Rail Zap!";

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
  garageButton.hidden = false;
  garageButton.textContent = state.phase === "racing" || state.phase === "countdown" ? "Leave race" : "Return to garage";
  rematchButton.textContent = cup !== null && cup.round < 2 ? `Next Cup round · ${[3, 6, 9][cup.round + 1]}V` : "Race again";
  cupValue.textContent = cup === null ? "" : `Dining Cup · Round ${cup.round + 1} / 3 · ${Object.entries(cup.scores).sort((a, b) => b[1] - a[1]).map(([name, score]) => `${name}: ${score}`).join(" · ")}${cup.completed.length === 3 ? " · Cup complete" : ""}`;
  rematchButton.hidden = !state.canRematch;
  rematchButton.disabled = !assetsReady || !state.canRematch;

  const isResults = state.phase === "results";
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
      : localRank === 1 ? "Victory!" : localRank <= 3 && sortedFinishers.length > 2 ? `Podium · #${localRank}` : "Finish line.";
    resultList.replaceChildren(...sortedFinishers.map((car, idx) => {
      const item = document.createElement("li");
      const name = state.players.find((candidate) => candidate.id === car.id)?.name
        ?? state.configuredBots.find((candidate) => candidate.id === car.id)?.name
        ?? "Racer";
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
  raceAudio.setMusic(!document.hidden && (state.phase === "countdown" || state.phase === "racing"));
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
                : localCarState?.shieldTicksRemaining
                  ? "Shield active"
                  : localCarState?.boostTicksRemaining
                    ? "Boost active"
                    : (localCarState?.slingshotTicks ?? 0) > 0
                      ? "Slingshot surge!"
                      : (localCarState?.apexTicks ?? 0) > 0
                        ? "Apex exit drive!"
                        : localCarState?.laneTransition?.phase === "returning"
                          ? "Lane change blocked — returning"
                          : localCarState?.ordinaryContact !== null
                            ? "Ordinary collision — constrained behind Racer"
                            : "Go! Race in progress"
            : "Official Results";
  canvas.setAttribute("aria-disabled", String(!assetsReady || !state.canControlRace));
}

function buildGarage(): void {
  if (readLocal("slots:dining-cup-winner") === "1") requiredElement("garage-title", HTMLElement).textContent = "Dining Cup champion.";
  carGrid.replaceChildren(...RACING_CAR_ASSETS.map((asset) => {
    const label = document.createElement("label");
    label.className = "car-choice";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "car-asset";
    radio.value = asset.id;
    radio.checked = asset.id === selectedCarAssetId;
    radio.addEventListener("change", () => {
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
    const description = document.createElement("span");
    const handling = [
      "Balanced acceleration & braking",
      "Highest top speed · heavy feel",
      "Fastest accel & lane snaps",
      "Strongest brakes · crisp GT pace",
    ][RACING_CAR_ASSETS.indexOf(asset)];
    description.textContent = `${asset.description} · ${handling}`;

    const specs = CAR_SPEC_BARS[asset.id] ?? { speed: 75, accel: 75, brakes: 75, agility: 75 };
    const specWrap = document.createElement("div");
    specWrap.className = "car-specs";
    for (const [labelText, pct] of [
      ["SPD", specs.speed],
      ["ACC", specs.accel],
      ["BRK", specs.brakes],
      ["AGL", specs.agility],
    ] as const) {
      const row = document.createElement("div");
      row.className = "car-spec";
      const tag = document.createElement("i");
      tag.textContent = labelText;
      const bar = document.createElement("b");
      const fill = document.createElement("em");
      fill.style.width = `${pct}%`;
      bar.append(fill);
      row.append(tag, bar);
      specWrap.append(row);
    }

    label.append(radio, image, name, description, specWrap);
    return label;
  }));
}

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
    if (object.name.endsWith("-effect")) object.geometry.dispose();
  });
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
    gapAheadValue.textContent = "—";
    gapBehindValue.textContent = "—";
    boostValue.textContent = `0 / ${PROVISIONAL_POWER_UPS.maximumBoostCharges}`;
    boostMeter.dataset.charges = "0";
    effectList.replaceChildren();
    deslotWarning.hidden = true;
    laneLockWarning.hidden = true;
    voltMeter.hidden = true;
    cornerRadar.hidden = true;
    slingshotMeter.hidden = true;
    return;
  }

  speedValue.textContent = `${Math.round(localCarState.speed * 3.6 * PROVISIONAL_PRESENTATION.worldUnitsPerProgress)}`;
  const limit = gripLimit(race, localCarState);
  const activeStrip = (localCarState.jumpTicks ?? 0) > 0
    ? null
    : stripAt(race.track, localCarState.progress, [localCarState.lane]);
  gripMeter.value = Math.min(1, localCarState.deslotPressure / PROVISIONAL_CORNERING.deslotThreshold);
  gripValue.textContent = (localCarState.jumpTicks ?? 0) > 0
    ? "AIRBORNE · vaulting obstacles & zaps!"
    : activeStrip?.kind === "magnet"
      ? `MAGNET RAIL · +20% corner grip (${Math.round(limit * 3.6 * PROVISIONAL_PRESENTATION.worldUnitsPerProgress)} km/h)`
      : activeStrip?.kind === "volt"
        ? "VOLT RAIL · supercharging Rail Zap!"
        : Number.isFinite(limit)
          ? `${localCarState.speed > limit ? "Fishtailing — lift or brake!" : "Holding apex"} · limit ${Math.round(limit * 3.6 * PROVISIONAL_PRESENTATION.worldUnitsPerProgress)} km/h`
          : "Straight · hit Cyan Boost / Gold Volt strips";
  const voltPct = Math.round(localCarState.voltCharge ?? 0);
  const zapHasTarget = !trial && race.cars.some((other) => {
    if (other.id === localCarState.id || other.result !== "racing" || other.ghost || other.crashRecoveryTicksRemaining > 0) return false;
    const ahead = ((other.progress - localCarState.progress) % race.track.length + race.track.length) % race.track.length;
    return ahead > 0 && ahead <= PROVISIONAL_GROOVERIDER.railZapRangeProgress;
  });
  const adjacentRival = !trial && race.cars.some((other) => {
    if (other.id === localCarState.id || other.result !== "racing" || other.ghost || other.crashRecoveryTicksRemaining > 0 || (other.jumpTicks ?? 0) > 0) return false;
    if (Math.abs(other.lane - localCarState.lane) !== 1) return false;
    const fwd = ((other.progress - localCarState.progress) % race.track.length + race.track.length) % race.track.length;
    const clear = Math.min(fwd, race.track.length - fwd);
    return clear <= PROVISIONAL_GROOVERIDER.sideBargeRangeProgress;
  });
  inventoryValue.textContent = trial
    ? ghostRun === null ? "Clean Time Trial · Shift to Jump · finish to save your ghost" : "Clean Time Trial · racing your personal-best ghost"
    : `Space Boost ${localCarState.boostCharges}/2 · Shift Jump · F Barge · X Zap ${voltPct}% · Q Shield ${localCarState.shieldCharges ?? 0} · E Mine ${localCarState.mineCharges ?? 0}`;

  // Update visual Tactical Item Dock
  const boostMax = state.configuration.rules === undefined ? PROVISIONAL_POWER_UPS.maximumBoostCharges : 2;
  dockBoost.hidden = trial;
  dockShield.hidden = trial;
  dockMine.hidden = trial;
  dockBarge.hidden = trial;
  dockZap.hidden = trial;
  dockBoost.dataset.ready = String(localCarState.boostCharges > 0 && localCarState.boostTicksRemaining === 0 && !localCarState.ghost);
  dockBoostVal.textContent = localCarState.boostTicksRemaining > 0
    ? `${(localCarState.boostTicksRemaining * TICK_SECONDS).toFixed(1)}s`
    : `${localCarState.boostCharges}/${boostMax}`;
  const jumpReady = (localCarState.jumpTicks ?? 0) === 0 && (localCarState.jumpCooldown ?? 0) === 0 && !localCarState.ghost;
  dockJump.dataset.ready = String(jumpReady);
  dockJumpVal.textContent = (localCarState.jumpTicks ?? 0) > 0
    ? "AIR!"
    : (localCarState.jumpCooldown ?? 0) > 0
      ? `${((localCarState.jumpCooldown ?? 0) * TICK_SECONDS).toFixed(1)}s`
      : "READY";
  const shieldCharges = localCarState.shieldCharges ?? 0;
  dockShield.dataset.ready = String(shieldCharges > 0 && localCarState.shieldTicksRemaining === 0 && !localCarState.ghost);
  dockShieldVal.textContent = localCarState.shieldTicksRemaining > 0
    ? `${(localCarState.shieldTicksRemaining * TICK_SECONDS).toFixed(1)}s`
    : String(shieldCharges);
  const mineCharges = localCarState.mineCharges ?? 0;
  dockMine.dataset.ready = String(mineCharges > 0 && !localCarState.ghost);
  dockMineVal.textContent = String(mineCharges);
  const bargeOffCd = (localCarState.bargeCooldown ?? 0) === 0 && !localCarState.ghost && (localCarState.jumpTicks ?? 0) === 0;
  const boostRamReady = bargeOffCd && localCarState.boostTicksRemaining > 0;
  const sideShoveReady = bargeOffCd && adjacentRival;
  dockBarge.dataset.ready = String(boostRamReady || sideShoveReady);
  dockBargeVal.textContent = (localCarState.bargeCooldown ?? 0) > 0
    ? `${((localCarState.bargeCooldown ?? 0) * TICK_SECONDS).toFixed(1)}s`
    : boostRamReady ? "RAM!" : sideShoveReady ? "SHOVE!" : "READY";
  const zapReady = voltPct >= PROVISIONAL_GROOVERIDER.voltMax && !localCarState.ghost && (localCarState.jumpTicks ?? 0) === 0;
  dockZap.dataset.ready = String(zapReady && zapHasTarget);
  dockZapVal.textContent = zapReady ? (zapHasTarget ? "FIRE!" : "100%") : `${voltPct}%`;

  // Update Volt Rail-Zap Gauge
  voltMeter.hidden = trial || !modernRules || state.phase !== "racing";
  if (!voltMeter.hidden) {
    voltMeter.dataset.ready = String(zapReady);
    voltMeter.dataset.target = String(zapHasTarget);
    voltFill.style.width = `${voltPct}%`;
    voltLabel.textContent = zapReady
      ? (zapHasTarget ? "ZAP LOCKED · PRESS X!" : "100% · CLOSE IN TO ZAP")
      : `${voltPct}%`;
  }

  // Update Corner Approach Radar & 4-Lane Grip Strip
  const cornerInfo = upcomingCornerInfo(race.track, localCarState.progress, state.configuration.rules !== undefined);
  if (cornerInfo !== null && (state.phase === "racing" || state.phase === "countdown")) {
    cornerRadar.hidden = false;
    const entryPose = sampleTrackPose(race.track, cornerInfo.corner.fromProgress, 1.5);
    const span = ((cornerInfo.corner.toProgress - cornerInfo.corner.fromProgress) % race.track.length + race.track.length) % race.track.length;
    const midPose = sampleTrackPose(race.track, cornerInfo.corner.fromProgress + Math.min(20, span * 0.35), 1.5);
    const deltaH = Math.atan2(Math.sin(midPose.heading - entryPose.heading), Math.cos(midPose.heading - entryPose.heading));
    const turnRight = deltaH < 0;
    const meters = Math.max(0, Math.round(cornerInfo.distance * PROVISIONAL_PRESENTATION.worldUnitsPerProgress));
    cornerArrow.textContent = cornerInfo.inside ? (turnRight ? "↱" : "↰") : cornerInfo.distance < 48 ? (turnRight ? "↗" : "↖") : "↑";
    cornerLabel.textContent = cornerInfo.inside
      ? `IN ${turnRight ? "RIGHT" : "LEFT"} CORNER · APEX ${Math.round((localCarState.apexCharge ?? 0) * 100)}%`
      : cornerInfo.distance < 48
        ? `${turnRight ? "RIGHT" : "LEFT"} TURN AHEAD`
        : "STRAIGHT";
    cornerDistance.textContent = cornerInfo.inside
      ? `${meters}m to exit`
      : `${meters}m to braking zone`;
    cornerRadar.dataset.alert = localCarState.deslotPressure > 0 ? "danger" : (cornerInfo.inside || cornerInfo.distance < 34) ? "warn" : "ok";

    const minLimit = Math.min(...cornerInfo.laneLimits);
    const maxLimit = Math.max(...cornerInfo.laneLimits);
    for (let lane = 0; lane < 4; lane++) {
      const cell = laneGripCells[lane];
      if (cell === undefined) continue;
      cell.dataset.current = String(localCarState.lane === lane);
      const laneLimit = cornerInfo.laneLimits[lane]!;
      const kmhLim = Math.round(laneLimit * 3.6 * PROVISIONAL_PRESENTATION.worldUnitsPerProgress);
      cell.dataset.pace = laneLimit === minLimit ? "fast" : laneLimit === maxLimit ? "safe" : "mid";
      cell.querySelector("em")!.textContent = String(kmhLim);
    }

    const streak = localCarState.flowStreak ?? 0;
    flowBadge.hidden = streak <= 0;
    if (streak > 0) flowBadge.textContent = `FLOW ×${streak}`;
  } else {
    cornerRadar.hidden = true;
  }

  // Update Slipstream Slingshot Bar
  const draftCharge = localCarState.draftCharge ?? 0;
  const showDraft = state.phase === "racing" && (localCarState.drafting || draftCharge > 0.04);
  slingshotMeter.hidden = !showDraft;
  if (showDraft) {
    const pct = Math.round(draftCharge * 100);
    const ready = draftCharge >= PROVISIONAL_DYNAMICS.slingshotThreshold;
    slingshotMeter.dataset.ready = String(ready);
    slingshotFill.style.width = `${pct}%`;
    slingshotLabel.textContent = ready ? "SWAP LANE TO SLINGSHOT!" : `${pct}% charging`;
  }

  const standings = raceStandings(race.track, race.cars);
  const mine = standings.find((standing) => standing.carId === localCarState.id);
  const behind = standings.find((standing) => standing.position === (mine?.position ?? 0) + 1);
  positionValue.textContent = mine === undefined ? "—" : `${mine.position} / ${standings.length}`;
  gapAheadValue.textContent = formatGap(mine?.gapToAhead ?? null, localCarState.speed);
  gapBehindValue.textContent = formatGap(behind === undefined ? null : behind.gapToAhead, localCarState.speed);

  boostValue.textContent = `${localCarState.boostCharges} / ${boostMax}`;
  boostMeter.dataset.charges = String(localCarState.boostCharges);

  const effects: [string, string][] = [];
  if (localCarState.boostTicksRemaining > 0) effects.push(["boost", `Boost ${(localCarState.boostTicksRemaining * TICK_SECONDS).toFixed(1)}s`]);
  if ((localCarState.slingshotTicks ?? 0) > 0) effects.push(["slingshot", `Slingshot ${((localCarState.slingshotTicks ?? 0) * TICK_SECONDS).toFixed(1)}s`]);
  if ((localCarState.apexTicks ?? 0) > 0) effects.push(["apex", `Apex Exit ${((localCarState.apexTicks ?? 0) * TICK_SECONDS).toFixed(1)}s`]);
  if (localCarState.shieldTicksRemaining > 0) effects.push(["shield", `Shield ${(localCarState.shieldTicksRemaining * TICK_SECONDS).toFixed(1)}s`]);
  if ((localCarState.jumpTicks ?? 0) > 0) effects.push(["airborne", "Airborne"]);
  if (activeStrip?.kind === "magnet") effects.push(["magnet", "Magnet Grip"]);
  if ((localCarState.laneLockTicks ?? 0) > 0) effects.push(["locked", `Lane Locked ${((localCarState.laneLockTicks ?? 0) * TICK_SECONDS).toFixed(1)}s`]);
  if (localCarState.drafting) effects.push(["draft", "Slipstream"]);
  if (localCarState.ghost) effects.push(["ghost", "Ghost"]);
  effectList.replaceChildren(...effects.map(([kind, label]) => {
    const item = document.createElement("li");
    item.dataset.effect = kind;
    item.textContent = label;
    return item;
  }));

  const lockTicks = localCarState.laneLockTicks ?? 0;
  laneLockWarning.hidden = lockTicks <= 0;
  if (lockTicks > 0) {
    laneLockWarning.textContent = `Lane servo locked · ${(lockTicks * TICK_SECONDS).toFixed(1)}s (Shift to jump!)`;
  }
  deslotWarning.hidden = localCarState.deslotPressure <= 0;
}

function formatGap(progressGap: number | null, speed: number): string {
  if (progressGap === null || progressGap < 0) return "—";
  if (speed <= 0) return `${progressGap.toFixed(1)}u`;
  return `${(progressGap / speed).toFixed(2)}s`;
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
    || message.state.phase !== "countdown" || message.state.localRole !== "racer") return false;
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
  const models = await Promise.all(RACING_CAR_ASSETS.map(async (asset) => {
    const model = (await loader.loadAsync(asset.modelPath)).scene;
    model.name = asset.id;
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    return [asset.id, model] as const;
  }));
  return new Map(models);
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

interface PooledEffect { readonly mesh: THREE.Mesh; ttl: number }

function createEffectPool(scene: THREE.Scene, count: number): PooledEffect[] {
  return Array.from({ length: count }, () => {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 1, 22),
      new THREE.MeshBasicMaterial({ color: 0xffd35a, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, ttl: 0 };
  });
}

function triggerEffect(pool: PooledEffect[], source: THREE.Object3D | undefined, feedback: EventFeedback, reduced: boolean): void {
  if (source === undefined) return;
  const effect = pool.find((candidate) => candidate.ttl === 0) ?? pool[0]!;
  effect.ttl = reduced ? 0.33 : 0.58;
  effect.mesh.visible = true;
  effect.mesh.position.copy(source.position);
  effect.mesh.rotation.copy(source.rotation);
  effect.mesh.rotateX(-Math.PI / 2);
  effect.mesh.translateZ(0.18);
  effect.mesh.scale.setScalar(reduced ? 1.2 : 0.5);
  const material = effect.mesh.material as THREE.MeshBasicMaterial;
  material.color.set(effectColor(feedback.effect));
  material.opacity = 0.85;
}

function effectColor(effect: EventFeedback["effect"]): number {
  if (effect === "boost" || effect === "side-barge") return 0xffa52f;
  if (effect === "slingshot" || effect === "strip-boost") return 0x52f5c8;
  if (effect === "apex-exit" || effect === "launch-boost") return 0xffd252;
  if (effect === "shield-deflect" || effect === "shield-pop" || effect === "jump") return 0x5ae2ff;
  if (effect === "lane-locked") return 0xc084ff;
  if (effect === "deslot-warning") return 0xff2f6d;
  if (effect === "sparks" || effect.includes("hazard")) return 0xff6138;
  return 0xffd35a;
}

function updateEffects(pool: PooledEffect[], reduced: boolean, frameSeconds: number): void {
  for (const effect of pool) {
    if (effect.ttl === 0) continue;
    effect.ttl = Math.max(0, effect.ttl - frameSeconds);
    if (!reduced) effect.mesh.scale.multiplyScalar(Math.exp(2.7 * frameSeconds));
    (effect.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.85, effect.ttl / 0.2);
    if (effect.ttl === 0) effect.mesh.visible = false;
  }
}

function setPanel(panel: "closed" | "settings" | "credits"): void {
  const previous = openPanel;
  openPanel = panel;
  if (panel !== "closed") { heldControls.clear(); gamepadThrottle = 0; gamepadBrake = false; sendInput(); }
  settingsPanel.hidden = panel !== "settings";
  creditsPanel.hidden = panel !== "credits";
  settingsButton.setAttribute("aria-expanded", String(panel === "settings"));
  creditsButton.setAttribute("aria-expanded", String(panel === "credits"));
  if (panel === "settings") muteControl.focus();
  if (panel === "credits") creditsPanel.focus();
  if (panel === "closed" && canControlRace()) focusRace();
  else if (panel === "closed") (previous === "credits" ? creditsButton : settingsButton).focus({ preventScroll: true });
}

function focusRace(): void {
  canvas.focus({ preventScroll: true });
  canvas.closest(".race-stage")!.scrollIntoView({ block: "start" });
}

function updateSetupControls(): void {
  const connected = socket.readyState === WebSocket.OPEN;
  const ready = assetsReady && connected && identity === null && !reconnecting && !pendingSetup;
  for (const button of [soloButton, cupButton, createButton, joinButton]) button.disabled = !ready;
  startStatus.textContent = pendingSetup ? "Starting your race…"
    : !assetsReady ? "Loading circuits and cars…"
    : !connected ? "Connecting to the race server…"
    : reconnecting ? "Restoring your race…"
    : "Ready · no name or room code needed";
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
  soloButton.disabled = true; cupButton.disabled = true;
  createButton.disabled = true;
  joinButton.disabled = true;
  startButton.disabled = true;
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
void trackById;
