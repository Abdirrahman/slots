import { sampleTrackPose, type TrackPose } from "./presentation";
import type { CarState, HazardState, PowerUpOpportunityState, Track } from "./race";
import { stripsForTrack } from "./track-strips";
import { stuntsForTrack } from "./track-stunts";

export interface RaceMapExtras {
  readonly pickups?: readonly PowerUpOpportunityState[];
  readonly hazards?: readonly HazardState[];
  readonly carColors?: ReadonlyMap<string, string>;
}

/** Cache the circuit silhouette with corner-zone highlights; cars, pickups, and mines render dynamically each frame. */
export function createRaceMap(canvas: HTMLCanvasElement, track: Track) {
  const context = canvas.getContext("2d")!;
  const width = canvas.width, height = canvas.height;
  const steps = 200;
  const poses = Array.from({ length: steps }, (_, i) => sampleTrackPose(track, (i / steps) * track.length, 1.5));
  const minX = Math.min(...poses.map((p) => p.x)), maxX = Math.max(...poses.map((p) => p.x));
  const minZ = Math.min(...poses.map((p) => p.z)), maxZ = Math.max(...poses.map((p) => p.z));
  const scale = Math.min((width - 36) / Math.max(1, maxX - minX), (height - 34) / Math.max(1, maxZ - minZ));
  const project = (pose: Pick<TrackPose, "x" | "z">) => [
    width / 2 + (pose.x - (minX + maxX) / 2) * scale,
    height / 2 + (pose.z - (minZ + maxZ) / 2) * scale,
  ] as const;

  const background = document.createElement("canvas");
  background.width = width;
  background.height = height;
  const base = background.getContext("2d")!;

  // Base circuit outline
  base.beginPath();
  for (const [i, pose] of poses.entries()) {
    const [x, y] = project(pose);
    if (i === 0) base.moveTo(x, y); else base.lineTo(x, y);
  }
  base.closePath();
  base.lineJoin = "round";
  base.strokeStyle = "#102739";
  base.lineWidth = 11;
  base.stroke();
  base.strokeStyle = "#4d788b";
  base.lineWidth = 3;
  base.stroke();

  // Corner-zone subtle amber highlights
  for (const corner of track.corners ?? []) {
    const span = ((corner.toProgress - corner.fromProgress) % track.length + track.length) % track.length;
    base.beginPath();
    for (let s = 0; s <= 24; s++) {
      const p = sampleTrackPose(track, corner.fromProgress + (span * s) / 24, 1.5);
      const [x, y] = project(p);
      if (s === 0) base.moveTo(x, y); else base.lineTo(x, y);
    }
    base.strokeStyle = "rgba(255, 162, 66, 0.72)";
    base.lineWidth = 3.2;
    base.stroke();
  }

  // Electrified GrooveRider track strips (boost cyan, magnet emerald, volt gold)
  for (const strip of stripsForTrack(track)) {
    const span = ((strip.toProgress - strip.fromProgress) % track.length + track.length) % track.length;
    base.beginPath();
    for (let s = 0; s <= 16; s++) {
      const p = sampleTrackPose(track, strip.fromProgress + (span * s) / 16, strip.lane);
      const [x, y] = project(p);
      if (s === 0) base.moveTo(x, y); else base.lineTo(x, y);
    }
    base.strokeStyle = strip.kind === "boost"
      ? "rgba(78, 236, 255, 0.9)"
      : strip.kind === "magnet"
        ? "rgba(67, 240, 160, 0.85)"
        : "rgba(255, 214, 74, 0.88)";
    base.lineWidth = 2.6;
    base.stroke();
  }

  // Stunt highlights: 360° loops in electric magenta, chasm jumps in glowing amber
  for (const stunt of stuntsForTrack(track)) {
    const mid = sampleTrackPose(track, (stunt.fromProgress + stunt.toProgress) * 0.5, 1.5);
    const [sx, sy] = project(mid);
    base.save();
    base.beginPath();
    const isInverted = stunt.kind === "loop" || stunt.kind === "corkscrew";
    base.arc(sx, sy, isInverted ? 5.5 : 4.2, 0, Math.PI * 2);
    base.strokeStyle = stunt.kind === "corkscrew" ? "#c278ff" : stunt.kind === "loop" ? "#ff5ce6" : "#ffbe3b";
    base.lineWidth = 2.2;
    base.stroke();
    base.restore();
  }

  // Checkpoint ticks
  for (const cp of track.checkpoints) {
    const pose = sampleTrackPose(track, cp.progress, 1.5);
    const [x, y] = project(pose);
    base.fillStyle = "rgba(112, 226, 230, 0.65)";
    base.beginPath();
    base.arc(x, y, 2.1, 0, Math.PI * 2);
    base.fill();
  }

  // Start/finish line bar aligned perpendicular to track heading
  const startPose = poses[0]!;
  const [startX, startY] = project(startPose);
  base.save();
  base.translate(startX, startY);
  base.rotate(-startPose.heading + Math.PI / 2);
  base.fillStyle = "#fff5d9";
  base.fillRect(-2.2, -6, 4.4, 12);
  base.restore();

  const fallbackPalette = ["#f05442", "#f5ad3b", "#4fdaf2", "#b47bff"];
  return (
    cars: readonly CarState[],
    localId: string | null,
    presented: ReadonlyMap<string, TrackPose>,
    extras: RaceMapExtras = {},
  ) => {
    context.clearRect(0, 0, width, height);
    context.drawImage(background, 0, 0);

    // Active pickups
    for (const item of extras.pickups ?? []) {
      if (item.collected || item.phase === "cooldown") continue;
      const authored = track.powerUpOpportunities?.find((c) => c.id === item.id);
      const prog = item.progress ?? authored?.progress;
      if (prog === undefined) continue;
      const [x, y] = project(sampleTrackPose(track, prog, item.lane));
      context.beginPath();
      context.arc(x, y, item.phase === "warning" ? 2.2 : 2.8, 0, Math.PI * 2);
      context.fillStyle = item.effect === "boost" ? "#ffb833" : item.effect === "shield" ? "#6fd8ff" : "#f05842";
      context.fill();
    }

    // Active/warning mines
    for (const hazard of extras.hazards ?? []) {
      const [x, y] = project(sampleTrackPose(track, hazard.progress, hazard.lane));
      context.beginPath();
      context.arc(x, y, 3.1, 0, Math.PI * 2);
      context.fillStyle = hazard.phase === "warning" ? "#ffd24c" : "#ff4536";
      context.fill();
    }

    // Draw rivals first, local racer on top with crisp directional arrow
    const ordered = [...cars].sort((a, b) => (a.id === localId ? 1 : b.id === localId ? -1 : 0));
    for (const [i, car] of ordered.entries()) {
      const pose = presented.get(car.id) ?? sampleTrackPose(track, car.progress, car.lane);
      const [x, y] = project(pose);
      const local = car.id === localId;
      const color = extras.carColors?.get(car.id) ?? fallbackPalette[i % fallbackPalette.length]!;
      if (local) {
        const angle = Math.atan2(Math.cos(pose.heading), Math.sin(pose.heading));
        context.save();
        context.translate(x, y);
        context.rotate(angle);
        context.shadowColor = "#ffad42";
        context.shadowBlur = 10;
        context.beginPath();
        context.moveTo(7.2, 0);
        context.lineTo(-4.8, -4.6);
        context.lineTo(-2.6, 0);
        context.lineTo(-4.8, 4.6);
        context.closePath();
        context.fillStyle = "#fff6e0";
        context.fill();
        context.lineWidth = 1.6;
        context.strokeStyle = "#ff912b";
        context.stroke();
        context.restore();
      } else {
        context.beginPath();
        context.arc(x, y, 3.8, 0, Math.PI * 2);
        context.fillStyle = color;
        context.fill();
        context.strokeStyle = "#081421";
        context.lineWidth = 1.2;
        context.stroke();
      }
    }
  };
}
