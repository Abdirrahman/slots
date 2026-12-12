import { expect, test } from "bun:test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { applyLivery } from "../src/livery";
import { RACING_CAR_ASSETS } from "../src/racing-assets";

test("each edition has two fitted door transfers and rear-readable roof markings", async () => {
  const globals = globalThis as Record<string, unknown>;
  const original = globals.document;
  const context = new Proxy({}, { get: () => () => undefined });
  globals.document ??= { createElement: () => ({ getContext: () => context }) };
  try {
    const loader = new GLTFLoader();
    const models = new Map<string, THREE.Group>();
    for (const asset of RACING_CAR_ASSETS) {
      if (!models.has(asset.modelPath)) {
        const data = await Bun.file(new URL("../public" + asset.modelPath, import.meta.url)).arrayBuffer();
        models.set(asset.modelPath, (await loader.parseAsync(data, "")).scene);
      }
      const model = models.get(asset.modelPath)!.clone();
      applyLivery(model, asset);
      const doors = model.children.filter(part => part.name === "door-transfer");
      expect(doors).toHaveLength(2);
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
  }
});
