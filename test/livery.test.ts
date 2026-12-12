import { expect, test } from "bun:test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { buildEnhancedCar } from "../src/car-visuals";
import { applyLivery } from "../src/livery";
import { RACING_CAR_ASSETS } from "../src/racing-assets";

test("a model without printable surfaces needs no canvas", () => {
  const empty = new THREE.Group();
  applyLivery(empty, { ...RACING_CAR_ASSETS[0]!, id: "no-shell" });
  expect(empty.children).toHaveLength(0);
});

test("each edition has safe clearcoat, fitted door transfers and rear-readable roof markings", async () => {
  const globals = globalThis as Record<string, unknown>;
  const original = globals.document;
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  globals.document = { createElement: () => ({ getContext: () => context }) };
  try {
    const loader = new GLTFLoader();
    const models = new Map<string, THREE.Group>();
    for (const asset of RACING_CAR_ASSETS) {
      if (!models.has(asset.modelPath)) {
        const data = await Bun.file(new URL("../public" + asset.modelPath, import.meta.url)).arrayBuffer();
        models.set(asset.modelPath, (await loader.parseAsync(data, "")).scene);
      }
      const car = buildEnhancedCar(asset, models.get(asset.modelPath)!);
      const model = car.children[0]!;
      let finishes = 0;
      model.traverse(part => {
        if (!(part instanceof THREE.Mesh)) return;
        for (const mat of Array.isArray(part.material) ? part.material : [part.material]) {
          if (!(mat instanceof THREE.MeshPhysicalMaterial)) continue;
          expect(mat.clearcoatRoughness).toBeGreaterThanOrEqual(0.14);
          finishes++;
        }
      });
      expect(finishes).toBeGreaterThan(0);
      const doors = model.children.filter(part => part.name === "door-transfer");
      expect(doors).toHaveLength(2);
      const tail = model.getObjectByName("tail-transfer") as THREE.Mesh;
      const rear = new THREE.Box3().setFromObject(tail);
      expect(rear.max.x - rear.min.x).toBeCloseTo(0.205, 3);
      expect(rear.max.y - rear.min.y).toBeCloseTo(0.119, 3);
      expect(rear.max.z).toBeLessThan(-0.8);
      expect(tail.material).toBe((doors[0] as THREE.Mesh).material);
      for (const mesh of doors) {
        const bounds = new THREE.Box3().setFromObject(mesh);
        expect(bounds.max.z - bounds.min.z).toBeGreaterThan(0.55);
      }
      model.traverse(part => {
        if (part.name.endsWith("-roof-number")) {
          if (part.visible) expect(part.rotation.y).toBeCloseTo(Math.PI);
          else {
            const plate = model.getObjectByName("roof-transfer") as THREE.Mesh;
            expect(plate.material).toBeInstanceOf(THREE.MeshStandardMaterial);
            expect(plate.material).toBe((doors[0] as THREE.Mesh).material);
          }
        }
      });
    }
  } finally {
    if (original === undefined) delete globals.document;
    else globals.document = original;
  }
});
