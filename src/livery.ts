import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import type { RacingCarAsset } from "./racing-assets";

const transfers = new Map<string, THREE.CanvasTexture>();

/** Tampographic side graphics, shared by the garage and the race model. */
function transfer(asset: RacingCarAsset): THREE.CanvasTexture {
  const existing = transfers.get(asset.id);
  if (existing) return existing;
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const accent = asset.liveryOverride?.accent ?? 0xfff6dc;
  ctx.fillStyle = "#" + accent.toString(16).padStart(6, "0");
  ctx.transform(1, 0, -0.35, 1, 58, 0);
  for (const x of [32, 84, 136]) ctx.fillRect(x, 45, 36, 168);
  ctx.fillRect(202, 45, 285, 168);
  ctx.fillStyle = "#081638";
  ctx.fillRect(218, 55, 249, 148);
  ctx.fillStyle = "#fff";
  ctx.font = "900 146px sans-serif";
  ctx.textAlign = "center";
  const number = asset.displayName.match(/\d+/)?.[0] ?? "SR";
  ctx.fillText(number.padStart(2, "0"), 343, 180);
  ctx.fillRect(505, 55, 158, 8);
  ctx.fillRect(505, 186, 158, 8);
  ctx.font = "900 50px sans-serif";
  ctx.fillText("SLOTS", 584, 120, 156);
  ctx.font = "bold 35px sans-serif";
  ctx.fillText("RACING", 584, 166, 156);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  transfers.set(asset.id, texture);
  return texture;
}

export function applyLivery(model: THREE.Group, asset: RacingCarAsset): void {
  model.updateMatrixWorld(true);
  const body = model.children.flatMap(o => o.children.length ? o.children : [o]).find(o =>
    o instanceof THREE.Mesh && o.name.includes("moulded-body"));
  if (body instanceof THREE.Mesh) {
    const ink = new THREE.MeshStandardMaterial({
      map: transfer(asset), alphaTest: 0.45, roughness: 0.42, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3,
    });
    for (const side of [-1, 1]) {
      const graphic = new THREE.Mesh(new DecalGeometry(body,
        new THREE.Vector3(side * 0.47, 0.30, -0.005),
        new THREE.Euler(0, side * Math.PI / 2, 0), new THREE.Vector3(0.76, 0.25, 0.20)), ink);
      graphic.name = "door-transfer";
      model.add(graphic);
    }
  }
}
