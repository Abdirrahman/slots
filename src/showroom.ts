import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { CAR_SPEC_BARS, updatePreviewCarLighting } from "./car-visuals";
import type { RacingCarAsset } from "./racing-assets";

/** A separate, transparent turntable. Use the same meshes, wheel centres and
 * liveries as the race, without building another WebGL context. */
export function createShowroom(renderer: THREE.WebGLRenderer, studio: HTMLElement) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 24);
  const room = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room, 0.085).texture;
  scene.environmentIntensity = 0.62;
  room.dispose();
  pmrem.dispose();
  const fill = new THREE.HemisphereLight(0xeef6ff, 0x203558, 0.85);
  const key = new THREE.DirectionalLight(0xfff4e8, 1.55);
  key.position.set(3, 5, 3);
  const rim = new THREE.DirectionalLight(0xc8e8ff, 1.35);
  rim.position.set(-4, 2.2, -2);
  scene.add(fill, key, rim);
  let car: THREE.Group | null = null;
  let yaw = 0;
  let drag: number | null = null;
  let enteredAt = 0;
  studio.addEventListener("pointerdown", e => {
    studio.setPointerCapture(e.pointerId);
    drag = e.clientX;
  });
  studio.addEventListener("pointermove", e => {
    if (drag === null || !studio.hasPointerCapture(e.pointerId)) return;
    yaw += (e.clientX - drag) * 0.012;
    drag = e.clientX;
  });
  studio.addEventListener("lostpointercapture", () => { drag = null; });
  return {
    show(next: THREE.Group) {
      if (car) scene.remove(car);
      car = next;
      yaw = 0;
      enteredAt = performance.now();
      updatePreviewCarLighting(car, 0);
      scene.add(car);
    },
    render(time: number, reduced: boolean) {
      const box = studio.getBoundingClientRect();
      if (!car || !box.height || !box.width) return;
      camera.aspect = box.width / box.height;
      const distance = Math.max(3.45, 6.55 / camera.aspect);
      const angle = 0.95 + yaw + (reduced ? 0 : 0.13 * Math.sin(time * 0.42) + 0.38 * Math.exp((enteredAt - performance.now()) / 160));
      camera.position.set(distance * Math.sin(angle), 0.34 + distance * 0.34, distance * Math.cos(angle));
      camera.lookAt(0, 0.32, 0);
      camera.updateProjectionMatrix();
      const canvasBox = renderer.domElement.getBoundingClientRect();
      renderer.setViewport(box.left - canvasBox.left, canvasBox.bottom - box.bottom, box.width, box.height);
      renderer.render(scene, camera);
      renderer.setViewport(0, 0, canvasBox.width, canvasBox.height);
    },
  };
}

export function showSpecs(asset: RacingCarAsset, index: number, total: number): void {
  document.getElementById("car-count")!.textContent = String(index + 1).padStart(2, "0") + " / " + total;
  document.getElementById("garage-title")!.textContent = asset.displayName;
  document.getElementById("car-description")!.textContent = asset.description.split(" · ")[0]!;
  const specs = CAR_SPEC_BARS[asset.id]!;
  document.getElementById("car-specs")!.replaceChildren(...Object.entries({
    Speed: specs.speed, Accel: specs.accel, Braking: specs.brakes, Agility: specs.agility,
  }).map(([name, value]) => {
    const row = document.createElement("div");
    row.append(name);
    const bar = document.createElement("span");
    bar.style.setProperty("--value", value + "%");
    row.append(bar);
    row.setAttribute("aria-label", name + " " + value + " out of 100");
    return row;
  }));
}
