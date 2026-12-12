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
  const number = asset.displayName.match(/\d+/)?.[0] ?? asset.id.match(/-(\d+)$/)?.[1]
    ?? (asset.id.startsWith("r2-car-prototype") ? "64" : asset.id.startsWith("r2-car-gt") ? "91" : "SR");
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

// Sample the boxed number from the door graphic, including its printed border.
// Undo the canvas shear so numbers stay centred on the roof and tail.
function numberPlate(geometry: THREE.BufferGeometry): void {
  const uv = geometry.attributes.uv!;
  for (let i = 0; i < uv.count; i++) {
    const x = 202 + 285 * uv.getX(i);
    const y = 213 - 168 * uv.getY(i);
    uv.setXY(i, (x + 58 - 0.35 * y) / 768, 1 - y / 256);
  }
}

export function applyLivery(model: THREE.Group, asset: RacingCarAsset): void {
  let ink: THREE.MeshStandardMaterial | undefined;
  const material = () => ink ??= new THREE.MeshStandardMaterial({
    map: transfer(asset), alphaTest: 0.45, roughness: 0.42, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3,
  });
  let shell: THREE.Mesh | undefined;
  let customRoof: THREE.Mesh | undefined;
  model.traverse(part => {
    if (!(part instanceof THREE.Mesh)) return;
    if (part.name.endsWith("-body")) shell = part;
    if (part.name.endsWith("-roof-number")) {
      // Vertex positions are baked into the model. Turn the digits about
      // their own centre, not the car origin or the roundel moves off the roof.
      const bounds = new THREE.Box3().setFromObject(part);
      if (asset.id.startsWith("class-")) {
        // A numbered special edition shares the base mesh, not its racing number.
        // Sample just the number plate from the same ink used on its doors.
        part.visible = false;
        const plate = new THREE.PlaneGeometry(0.25, 0.15);
        numberPlate(plate);
        customRoof = new THREE.Mesh(plate, material());
        customRoof.name = "roof-transfer";
        bounds.getCenter(customRoof.position);
        customRoof.position.y = bounds.max.y;
        customRoof.rotation.set(-Math.PI / 2, 0, Math.PI);
        return;
      }
      part.rotation.y += Math.PI;
      part.position.x += bounds.min.x + bounds.max.x;
      part.position.z += bounds.min.z + bounds.max.z;
    }
  });
  if (customRoof) model.add(customRoof);
  if (shell) {
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(shell);
    const height = bounds.max.y - bounds.min.y;
    const centre = bounds.min.y + height * 0.45;
    const tailY = asset.modelPath.includes("buggy") ? bounds.min.y + height * 0.31 : centre;
    const tail = new DecalGeometry(shell, new THREE.Vector3(0, tailY, bounds.min.z),
      new THREE.Euler(0, Math.PI, 0), new THREE.Vector3(0.205, 0.119, 0.24));
    numberPlate(tail);
    const rear = new THREE.Mesh(tail, material());
    rear.name = "tail-transfer";
    model.add(rear);
    for (const side of [-1, 1]) {
      const graphic = new THREE.Mesh(new DecalGeometry(shell,
        new THREE.Vector3(side < 0 ? bounds.min.x : bounds.max.x, centre, 0),
        new THREE.Euler(0, side * Math.PI / 2, 0), new THREE.Vector3(0.76, height * 0.62, 0.24)), material());
      graphic.name = "door-transfer";
      model.add(graphic);
    }
  }
}
