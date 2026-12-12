import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { LightingMood, SceneAtmosphereController } from "./dining-atmosphere";

function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

function canvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

function woodGrainTex(baseHex: string, darkHex: string, seedVal = 7, repeatX = 2, repeatY = 2): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx) => {
    const rng = seeded(seedVal);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 3) {
      ctx.fillStyle = darkHex;
      ctx.globalAlpha = 0.08 + rng() * 0.14;
      ctx.fillRect(0, y, 256, 1.5 + rng() * 1.5);
    }
    ctx.globalAlpha = 1;
    // Subtle bevel panel seams
    ctx.strokeStyle = "rgba(24,14,6,0.28)";
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 248);
  }, repeatX, repeatY);
}

function brickWallTex(repeatX = 8, repeatY = 4): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx) => {
    const rng = seeded(31);
    ctx.fillStyle = "#5b4d42";
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 8; row++) {
      const y = row * 32;
      const offset = (row % 2) * 32;
      for (let col = -1; col < 5; col++) {
        const shades = ["#7e5645", "#724c3d", "#875f4c", "#6a483b"];
        ctx.fillStyle = shades[Math.floor(rng() * shades.length)]!;
        ctx.fillRect(col * 64 + offset + 3, y + 3, 58, 26);
        ctx.fillStyle = "rgba(255,232,205,0.08)";
        ctx.fillRect(col * 64 + offset + 3, y + 3, 58, 5);
      }
    }
  }, repeatX, repeatY);
}

function shakerCabinetTex(baseHex: string, repeatX = 2, repeatY = 1): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);
    for (const cx of [0, 128]) {
      ctx.strokeStyle = "rgba(10,20,28,0.45)";
      ctx.lineWidth = 5;
      ctx.strokeRect(cx + 6, 8, 116, 240);
      ctx.fillStyle = "rgba(0,0,0,0.14)";
      ctx.fillRect(cx + 22, 26, 84, 204);
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = 2;
      ctx.strokeRect(cx + 22, 26, 84, 204);
      // Brushed chrome pull knob
      ctx.fillStyle = "#d9e3ec";
      ctx.fillRect(cx + 96, 108, 6, 36);
    }
  }, repeatX, repeatY);
}

function createEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, intensity = 0.72): void {
  const env = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0.035).texture;
  scene.environmentIntensity = intensity;
  env.dispose();
  pmrem.dispose();
}

function makeRoomBox(
  group: THREE.Group,
  width: number,
  height: number,
  depth: number,
  wallMat: THREE.Material,
  floorMat: THREE.Material,
  ceilingMat: THREE.Material,
  floorY = 0,
): void {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = floorY + height;

  const walls: [number, number, number, number, number][] = [
    [0, floorY + height / 2, -depth / 2, width, 0],
    [0, floorY + height / 2, depth / 2, width, Math.PI],
    [-width / 2, floorY + height / 2, 0, depth, Math.PI / 2],
    [width / 2, floorY + height / 2, 0, depth, -Math.PI / 2],
  ];
  for (const [x, y, z, span, rotY] of walls) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(span, height), wallMat);
    wall.position.set(x, y, z);
    wall.rotation.y = rotY;
    wall.receiveShadow = true;
    group.add(wall);
  }
  group.add(floor, ceiling);

  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf0e8d6, roughness: 0.55 });
  for (const trimY of [floorY + 0.65, floorY + height - 0.55]) {
    const north = new THREE.Mesh(new THREE.BoxGeometry(width, 1.3, 0.35), trimMat);
    north.position.set(0, trimY, -depth / 2 + 0.18);
    const south = north.clone();
    south.position.z = depth / 2 - 0.18;
    const west = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.3, depth), trimMat);
    west.position.set(-width / 2 + 0.18, trimY, 0);
    const east = west.clone();
    east.position.x = width / 2 - 0.18;
    group.add(north, south, west, east);
  }
}

function addChandelier(group: THREE.Group, x: number, ceilingY: number, z: number): THREE.MeshStandardMaterial {
  const brass = new THREE.MeshStandardMaterial({ color: 0xd1a454, roughness: 0.26, metalness: 0.86 });
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 8.5, 10), brass);
  rod.position.set(x, ceilingY - 4.25, z);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.9, 1.2, 14), brass);
  hub.position.set(x, ceilingY - 8.7, z);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff5db,
    emissive: 0xffc66e,
    emissiveIntensity: 1.3,
    roughness: 0.22,
  });
  group.add(rod, hub);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.16), brass);
    arm.position.set(x + Math.cos(a) * 1.9, ceilingY - 8.7, z + Math.sin(a) * 1.9);
    arm.rotation.y = -a;
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.92, 1.2, 14, 1, true), bulbMat);
    shade.position.set(x + Math.cos(a) * 3.8, ceilingY - 8.1, z + Math.sin(a) * 3.8);
    group.add(arm, shade);
  }
  return bulbMat;
}

/** Sculpted porcelain plates, hollow stemmed wine glasses, 3-tine forks, knives & glossy fruit bowl. */
export function addDiningPlaceSettings(
  group: THREE.Group,
  tableY: number,
  positions: readonly (readonly [number, number])[],
  fruitPos: readonly [number, number],
): void {
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8f5ee, roughness: 0.16, metalness: 0.04 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x266978, roughness: 0.24 });
  const goldTrim = new THREE.MeshStandardMaterial({ color: 0xd9ad4e, roughness: 0.26, metalness: 0.84 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xdce4ec, roughness: 0.2, metalness: 0.94 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2f6ff,
    roughness: 0.16,
    metalness: 0.06,
    transparent: true,
    opacity: 0.52,
    clearcoat: 1,
    clearcoatRoughness: 0.16,
    side: THREE.DoubleSide,
  });

  // Hollow stemmed wineglass lathe profile
  const winePoints = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.55, 0),
    new THREE.Vector2(0.1, 0.14),
    new THREE.Vector2(0.08, 1.25),
    new THREE.Vector2(0.56, 1.55),
    new THREE.Vector2(0.76, 2.25),
    new THREE.Vector2(0.68, 2.85),
  ];
  const wineGeo = new THREE.LatheGeometry(winePoints, 18);

  for (const [px, pz] of positions) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.0, 0.26, 22), plateMat);
    plate.position.set(px, tableY + 0.13, pz);
    plate.castShadow = true;
    plate.receiveShadow = true;
    const innerPlate = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.65, 0.08, 20), plateMat);
    innerPlate.position.set(px, tableY + 0.27, pz);
    const accent = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.08, 8, 24), rimMat);
    accent.rotation.x = Math.PI / 2;
    accent.position.set(px, tableY + 0.28, pz);
    const goldRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.04, 6, 24), goldTrim);
    goldRing.rotation.x = Math.PI / 2;
    goldRing.position.set(px, tableY + 0.31, pz);

    // Sculpted table knife + 3-tine stainless fork
    const knife = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 3.3), steelMat);
    knife.position.set(px + 3.1, tableY + 0.06, pz);
    const forkShaft = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 2.2), steelMat);
    forkShaft.position.set(px - 3.1, tableY + 0.06, pz + 0.55);
    const forkHead = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.35), steelMat);
    forkHead.position.set(px - 3.1, tableY + 0.06, pz - 0.6);
    for (const tx of [-0.16, 0, 0.16]) {
      const tine = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.9), steelMat);
      tine.position.set(px - 3.1 + tx, tableY + 0.06, pz - 1.15);
      group.add(tine);
    }

    const wine = new THREE.Mesh(wineGeo, glassMat);
    wine.position.set(px + 2.6, tableY + 0.02, pz - 2.0);
    group.add(plate, innerPlate, accent, goldRing, knife, forkShaft, forkHead, wine);
  }

  // Sculpted ceramic fruit bowl with oranges, apples & green grapes
  const bowlMat = new THREE.MeshStandardMaterial({ color: 0xd96638, roughness: 0.22 });
  const bowlPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(1.6, 0),
    new THREE.Vector2(2.6, 0.75),
    new THREE.Vector2(3.1, 1.55),
    new THREE.Vector2(2.9, 1.58),
    new THREE.Vector2(1.5, 0.2),
  ];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 20), bowlMat);
  bowl.position.set(fruitPos[0], tableY + 0.02, fruitPos[1]);
  bowl.castShadow = true;
  group.add(bowl);

  const fruits: [number, number, number, number, number][] = [
    [-0.9, 1.25, -0.3, 0.82, 0xff8a24],
    [0.9, 1.35, 0.4, 0.86, 0xd83226],
    [-0.1, 1.65, 0.7, 0.76, 0x76b83c],
    [0.2, 1.22, -0.8, 0.74, 0xffb830],
    [-0.8, 1.58, 0.6, 0.56, 0x8e3da8],
  ];
  for (const [fx, fy, fz, r, col] of fruits) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.3 }));
    f.position.set(fruitPos[0] + fx, tableY + fy, fruitPos[1] + fz);
    f.castShadow = true;
    group.add(f);
  }

  // Toy power supply beside the start straight
  const packMat = new THREE.MeshStandardMaterial({ color: 0x1c2631, roughness: 0.42, metalness: 0.34 });
  const pack = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.7, 3.6), packMat);
  pack.position.set(-14, 0.85, -33);
  pack.castShadow = true;
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 0.32, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x45ff9a, emissive: 0x26e880, emissiveIntensity: 1.8 }),
  );
  led.position.set(-12.2, 1.35, -31.15);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.42, 14), new THREE.MeshStandardMaterial({ color: 0xff8c2b, roughness: 0.32 }));
  dial.position.set(-15.2, 1.85, -33);
  const panel = document.createElement("canvas");
  panel.width = 512;
  panel.height = 256;
  const ctx = panel.getContext("2d")!;
  ctx.fillStyle = "#13214e";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#face19";
  ctx.fillRect(0, 14, 512, 14);
  ctx.font = "italic 900 74px sans-serif";
  ctx.fillText("SLOTS", 24, 110);
  ctx.fillStyle = "#f2f6ff";
  ctx.font = "bold 32px sans-serif";
  ctx.fillText("POWER  /  DC", 26, 154);
  for (let i = 0; i < 8; i++) ctx.fillRect(355 + i * 17, 46, 7, 111);
  ctx.fillStyle = "#06112a";
  for (let i = 0; i < 18; i++) ctx.fillRect(28 + i * 26, 188, 15, 48);
  const label = new THREE.CanvasTexture(panel);
  label.colorSpace = THREE.SRGBColorSpace;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 1.55), new THREE.MeshStandardMaterial({ map: label }));
  plate.rotation.y = -Math.PI / 2;
  plate.position.set(-16.81, 0.85, -33);
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.16, 32), packMat);
  socket.position.set(-15.2, 1.76, -33);
  const cableMaterial = new THREE.MeshStandardMaterial({ color: 0x11182b, roughness: 0.6 });
  const wire = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-14, 0.48, -34.7), new THREE.Vector3(-14, 0.32, -36.8),
    new THREE.Vector3(-16, 0.13, -38.3), new THREE.Vector3(-21, 0.13, -40),
    new THREE.Vector3(-26, 0.12, -37.2), new THREE.Vector3(-29, 0.11, -38.1),
    new THREE.Vector3(-37, 0.12, -44),
  ]);
  group.add(pack, led, dial, plate, socket, new THREE.Mesh(new THREE.TubeGeometry(wire, 48, 0.105, 8), cableMaterial));
}

/** Adds enclosed walls, ceiling, chandelier, and tableware to legacy Dining Table Run. */
export function upgradeDiningRoomEnclosure(map: THREE.Group): { setNightBoost(intensity: number): void } {
  const enclosure = new THREE.Group();
  enclosure.name = "dining-enclosure-upgrade";
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xc2b9a5, roughness: 0.92 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.94 });
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(140, 104), ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 34, 0);
  const westWall = new THREE.Mesh(new THREE.PlaneGeometry(104, 36), wallMat);
  westWall.position.set(-64, 17, 0);
  westWall.rotation.y = Math.PI / 2;
  const northWall = new THREE.Mesh(new THREE.PlaneGeometry(140, 36), wallMat);
  northWall.position.set(0, 17, 45);
  northWall.rotation.y = Math.PI;
  enclosure.add(ceiling, westWall, northWall);

  const bulbMat = addChandelier(enclosure, 0, 34, 18);
  addDiningPlaceSettings(enclosure, 12.1, [[-16, 26.5], [16, 26.5], [0, 9.2]], [-1.5, 27.2]);
  map.add(enclosure);
  return {
    setNightBoost(intensity: number) {
      bulbMat.emissiveIntensity = intensity;
    },
  };
}

/**
 * Upgrades Workshop Bench to a fully enclosed warm brick workshop with ZERO dark-navy voids:
 * skins the legacy dark walls in brick, encloses ceiling/floor, adds fluorescent shop lamps,
 * bench vise, and sculpted pegboard tools!
 */
export function upgradeWorkshopEnclosure(scene: THREE.Scene): { setTubeIntensity(intensity: number): void } {
  const brickMat = new THREE.MeshStandardMaterial({ map: brickWallTex(10, 5), roughness: 0.86 });
  // Upgrade flat dark navy back/side walls inside legacy buildWorkshop() directly so they never mask our brick enclosure!
  const legacyWorkshop = scene.getObjectByName("workshop");
  if (legacyWorkshop !== undefined) {
    legacyWorkshop.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const geo = obj.geometry;
      if (geo instanceof THREE.BoxGeometry) {
        const p = geo.parameters;
        if ((p.width >= 200 && p.height >= 40) || (p.depth >= 180 && p.height >= 40)) {
          obj.material = brickMat;
        }
      }
    });
  }

  const group = new THREE.Group();
  group.name = "workshop-enclosure-upgrade";
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x3b4148, roughness: 0.92 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0x38424d, roughness: 0.92 });
  makeRoomBox(group, 150, 56, 120, brickMat, floorMat, ceilingMat, -18);

  // Twin hanging fluorescent shop lights overhead
  const tubeMat = new THREE.MeshStandardMaterial({
    color: 0xf4fbff,
    emissive: 0xdff2ff,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const hoodMat = new THREE.MeshStandardMaterial({ color: 0x26323e, roughness: 0.45, metalness: 0.6 });
  for (const fx of [-18, 18]) {
    const hood = new THREE.Mesh(new THREE.BoxGeometry(22, 0.7, 3.2), hoodMat);
    hood.position.set(fx, 32, 0);
    const tubeA = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 20, 10), tubeMat);
    tubeA.rotation.z = Math.PI / 2;
    tubeA.position.set(fx, 31.4, -0.7);
    const tubeB = tubeA.clone();
    tubeB.position.z = 0.7;
    group.add(hood, tubeA, tubeB);
  }

  // Sculpted 3D pegboard tool details (claw hammer head, open-jaw wrench heads, wood saw handle) on the pegboard
  const chrome = new THREE.MeshStandardMaterial({ color: 0xcbd4de, roughness: 0.24, metalness: 0.9 });
  const zPeg = -41.5;
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.12, 0.28, 8, 14, Math.PI * 1.45), chrome);
    ring.position.set(8 + i * 3.4, 8.8 + i * 1.35, zPeg);
    ring.rotation.z = 0.6;
    group.add(ring);
  }

  // Cast-iron bench vise clamped safely at far corner (x=42, z=24)
  const viseMat = new THREE.MeshStandardMaterial({ color: 0x2e587d, roughness: 0.48, metalness: 0.65 });
  const viseBody = new THREE.Mesh(new THREE.BoxGeometry(4.8, 3.2, 3.6), viseMat);
  viseBody.position.set(42, 1.6, 24);
  viseBody.castShadow = true;
  const viseHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.4, 8), chrome);
  viseHandle.rotation.x = Math.PI / 2;
  viseHandle.position.set(44.8, 1.8, 24);
  group.add(viseBody, viseHandle);

  scene.add(group);
  return {
    setTubeIntensity(intensity: number) {
      tubeMat.emissiveIntensity = intensity;
    },
  };
}

/**
 * 01 DINING LOOP GP — Enclosed grand dining room with:
 * - Main walnut dining table (x: 4..34) + separate walnut serving cart (x: -36..-12)
 *   leaving a TRUE 16-unit OPEN ABYSS down to the hardwood floorboards beneath the Chasm Jump!
 * - Woven linen table runner, porcelain place settings, stemmed wine glasses, fruit bowl,
 *   sunlit mullioned window, framed art, filled bookcase, and crystal chandelier.
 */
export function buildDiningLoopRoom(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialMood: LightingMood = "golden",
): SceneAtmosphereController {
  createEnvironment(scene, renderer, 0.72);

  const floorTex = canvasTex(512, 512, (ctx) => {
    const rng = seeded(19);
    ctx.fillStyle = "#b58b5c";
    ctx.fillRect(0, 0, 512, 512);
    for (let plank = 0; plank < 8; plank++) {
      const y = plank * 64;
      ctx.fillStyle = plank % 2 === 0 ? "#ba9060" : "#aa7f50";
      ctx.fillRect(0, y, 512, 62);
      ctx.fillStyle = "rgba(62,38,20,0.28)";
      ctx.fillRect(0, y + 62, 512, 2);
      for (let g = 0; g < 24; g++) {
        ctx.fillStyle = `rgba(74,46,22,${0.04 + rng() * 0.08})`;
        ctx.fillRect(0, y + rng() * 60, 512, 1.4);
      }
    }
  }, 10, 8);
  const wallTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#ddd5c2";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "rgba(128,154,142,0.28)";
    for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 12, 256);
    ctx.fillStyle = "#7f968b";
    ctx.fillRect(0, 174, 256, 82);
    // Wainscoting recessed panels
    ctx.strokeStyle = "rgba(245,238,220,0.45)";
    ctx.lineWidth = 4;
    ctx.strokeRect(16, 188, 96, 54);
    ctx.strokeRect(144, 188, 96, 54);
    ctx.fillStyle = "#f2ebda";
    ctx.fillRect(0, 170, 256, 6);
  }, 8, 1);

  const room = new THREE.Group();
  room.name = "dining-loop-room";
  makeRoomBox(
    room,
    144,
    40,
    108,
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.88 }),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.52 }),
    new THREE.MeshStandardMaterial({ color: 0xeae3d4, roughness: 0.94 }),
    0,
  );

  const walnutMat = new THREE.MeshStandardMaterial({ map: woodGrainTex("#6b442a", "#3d2211", 21, 3, 2), roughness: 0.34, metalness: 0.06 });
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x452816, roughness: 0.42 });

  // 1) Main Walnut Dining Table — matches TRACK_SURFACES["dining-loop-gp"][0] (x: 4..34, z: 13..27, top y = 8.30)
  const tabletop = new THREE.Mesh(new THREE.BoxGeometry(30, 0.85, 14), walnutMat);
  tabletop.position.set(19, 7.88, 20);
  tabletop.castShadow = true;
  tabletop.receiveShadow = true;
  const apron = new THREE.Mesh(new THREE.BoxGeometry(28.2, 1.1, 12.6), darkTrimMat);
  apron.position.set(19, 7.0, 20);
  // Woven cream linen table runner down the center of the walnut tabletop
  const runnerMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd9, roughness: 0.9 });
  const runner = new THREE.Mesh(new THREE.BoxGeometry(29.8, 0.08, 6.2), runnerMat);
  runner.position.set(19, 8.34, 20);
  runner.receiveShadow = true;
  room.add(tabletop, apron, runner);
  for (const [lx, lz] of [[7, 15], [31, 15], [7, 25], [31, 25]] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.72, 7.6, 12), walnutMat);
    leg.position.set(lx, 3.8, lz);
    leg.castShadow = true;
    room.add(leg);
  }

  // 2) Separate Walnut Serving Sideboard Cart — matches TRACK_SURFACES["dining-loop-gp"][1] (x: -34..-12, z: 13..27, top y = 8.10)!
  const cartTex = shakerCabinetTex("#5e3b24", 2, 1);
  const cartBody = new THREE.Mesh(new THREE.BoxGeometry(21, 6.8, 13.4), new THREE.MeshStandardMaterial({ map: cartTex, roughness: 0.42 }));
  cartBody.position.set(-23, 4.1, 20);
  cartBody.castShadow = true;
  const cartTop = new THREE.Mesh(new THREE.BoxGeometry(22, 0.7, 14), walnutMat);
  cartTop.position.set(-23, 7.75, 20);
  cartTop.castShadow = true;
  cartTop.receiveShadow = true;
  // Glazed porcelain teapot on the serving cart beside the track!
  const teapotMat = new THREE.MeshStandardMaterial({ color: 0x3b7a8a, roughness: 0.22 });
  const potBody = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 12), teapotMat);
  potBody.scale.set(1, 0.85, 1);
  potBody.position.set(-23, 9.4, 25.4);
  const potLid = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshStandardMaterial({ color: 0xdca944, roughness: 0.25, metalness: 0.85 }));
  potLid.position.set(-23, 10.9, 25.4);
  room.add(cartBody, cartTop, potBody, potLid);

  // Upholstered dining chairs with slatted backrests behind the table
  const cushionMat = new THREE.MeshStandardMaterial({ color: 0x2d6a75, roughness: 0.85 });
  for (const [cx, cz] of [[11, 34], [27, 34]] as const) {
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.9, 7.6), cushionMat);
    seat.position.y = 5.1;
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9.2, 0.8), walnutMat);
    frameL.position.set(-3.4, 9.4, -3.3);
    const frameR = frameL.clone(); frameR.position.x = 3.4;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.2, 0.85), walnutMat);
    topRail.position.set(0, 13.6, -3.3);
    chair.add(seat, frameL, frameR, topRail);
    for (const sx of [-1.8, 0, 1.8]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.65, 7.8, 0.4), walnutMat);
      slat.position.set(sx, 9.2, -3.3);
      chair.add(slat);
    }
    for (const [lx, lz] of [[-3.3, -3.1], [3.3, -3.1], [-3.3, 3.1], [3.3, 3.1]] as const) {
      const cleg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 5.0, 0.7), walnutMat);
      cleg.position.set(lx, 2.5, lz);
      chair.add(cleg);
    }
    chair.position.set(cx, 0, cz);
    chair.rotation.y = Math.PI;
    room.add(chair);
  }

  // Woven cream & gold table runner + porcelain dinnerware, wine glasses & fruit bowl flanking the tabletop track!
  const runnerTex = canvasTex(128, 128, (ctx) => {
    ctx.fillStyle = "#f2ead8"; ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#c89d4a"; ctx.fillRect(0, 8, 128, 6); ctx.fillRect(0, 114, 128, 6);
    ctx.fillStyle = "#2d6a75"; ctx.fillRect(0, 20, 128, 3); ctx.fillRect(0, 105, 128, 3);
  }, 4, 1);
  const tableRunner = new THREE.Mesh(
    new THREE.BoxGeometry(27.5, 0.06, 11.4),
    new THREE.MeshStandardMaterial({ map: runnerTex, roughness: 0.86 }),
  );
  tableRunner.position.set(19, 8.31, 20);
  tableRunner.receiveShadow = true;
  room.add(tableRunner);
  addDiningPlaceSettings(room, 8.34, [[13, 25.4], [25, 25.4], [19, 14.6]], [29, 14.8]);

  // Rich Dining Room sideboard credenza + brass candlesticks + china display cabinet right behind the 360° loop!
  const sideboardBody = new THREE.Mesh(new THREE.BoxGeometry(30, 9.6, 8.5), new THREE.MeshStandardMaterial({ map: shakerCabinetTex("#5b3822", 3, 1), roughness: 0.44 }));
  sideboardBody.position.set(6, 4.8, -48.5);
  sideboardBody.castShadow = true;
  const sideboardTop = new THREE.Mesh(new THREE.BoxGeometry(31.4, 0.7, 9.4), walnutMat);
  sideboardTop.position.set(6, 9.85, -48.5);
  room.add(sideboardBody, sideboardTop);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xdba442, roughness: 0.24, metalness: 0.88 });
  const candleWax = new THREE.MeshStandardMaterial({ color: 0xf9f3e2, roughness: 0.75 });
  for (const cx of [-4, 16]) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.3, 0.6, 12), brassMat);
    base.position.set(cx, 10.5, -48.2);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 3.2, 10), brassMat);
    stem.position.set(cx, 12.2, -48.2);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 2.4, 10), candleWax);
    candle.position.set(cx, 14.8, -48.2);
    room.add(base, stem, candle);
  }
  // Glazed centerpiece bowl + colorful fruit on the credenza right behind the loop
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 10, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52), new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 0.25 }));
  bowl.position.set(6, 11.4, -48.2);
  room.add(bowl);
  for (const [fx, fy, fz, col] of [[5.2, 11.8, -48.1, 0xe03d2c], [6.8, 11.7, -47.9, 0xf2b532], [6.0, 12.2, -48.6, 0x58a848]] as const) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8), new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 }));
    f.position.set(fx, fy, fz);
    room.add(f);
  }
  // Tall wooden dining chair flanking the left side of the 360° loop for unmistakable dining-room scale!
  const sideChair = new THREE.Group();
  const sSeat = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.9, 8.0), cushionMat);
  sSeat.position.y = 5.4;
  const sBack = new THREE.Mesh(new THREE.BoxGeometry(8.2, 9.6, 0.9), walnutMat);
  sBack.position.set(0, 10.4, -3.5);
  sideChair.add(sSeat, sBack);
  for (const [lx, lz] of [[-3.5, -3.3], [3.5, -3.3], [-3.5, 3.3], [3.5, 3.3]] as const) {
    const lg = new THREE.Mesh(new THREE.BoxGeometry(0.75, 5.4, 0.75), walnutMat);
    lg.position.set(lx, 2.7, lz);
    sideChair.add(lg);
  }
  sideChair.position.set(-22, 0, -45);
  sideChair.rotation.y = 0.28;
  room.add(sideChair);

  // Sunlit picture window with white mullions & teal drapes on the south dining wall
  const windowGlow = new THREE.MeshStandardMaterial({ color: 0xfff5db, emissive: 0xffdf9e, emissiveIntensity: 0.75, roughness: 0.2 });
  const winFrameMat = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.55 });
  const winPane = new THREE.Mesh(new THREE.PlaneGeometry(34, 18), windowGlow);
  winPane.position.set(0, 22, 53.5);
  winPane.rotation.y = Math.PI;
  const winFrameTop = new THREE.Mesh(new THREE.BoxGeometry(36, 1.1, 0.8), winFrameMat);
  winFrameTop.position.set(0, 31.2, 53.2);
  const winFrameBot = winFrameTop.clone(); winFrameBot.position.y = 12.8;
  const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.8, 18.4, 0.6), winFrameMat);
  mullionV.position.set(0, 22, 53.2);
  const mullionH = new THREE.Mesh(new THREE.BoxGeometry(34.5, 0.8, 0.6), winFrameMat);
  mullionH.position.set(0, 22, 53.2);
  const curtainMat = new THREE.MeshStandardMaterial({ color: 0x366670, roughness: 0.9 });
  const curtainL = new THREE.Mesh(new THREE.BoxGeometry(5.5, 22, 1.2), curtainMat);
  curtainL.position.set(-19, 21.5, 52.8);
  const curtainR = curtainL.clone(); curtainR.position.x = 19;
  room.add(winPane, winFrameTop, winFrameBot, mullionV, mullionH, curtainL, curtainR);

  // Three DISTINCT framed artworks (botanical still-life, sunlit seascape, vintage GP poster — zero clones!)
  const artTextures = [
    canvasTex(256, 160, (ctx) => {
      ctx.fillStyle = "#1c3340"; ctx.fillRect(0, 0, 256, 160);
      ctx.fillStyle = "#d99d43"; ctx.fillRect(0, 114, 256, 46);
      ctx.fillStyle = "#3f8c68"; ctx.beginPath(); ctx.ellipse(128, 86, 52, 34, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#e8563c"; ctx.beginPath(); ctx.arc(106, 76, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd658"; ctx.beginPath(); ctx.arc(148, 80, 14, 0, Math.PI * 2); ctx.fill();
    }),
    canvasTex(256, 160, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 160);
      g.addColorStop(0, "#2b587c"); g.addColorStop(0.55, "#f0a062"); g.addColorStop(0.58, "#1c4a6b"); g.addColorStop(1, "#12324c");
      ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 160);
      ctx.fillStyle = "#fff1c2"; ctx.beginPath(); ctx.arc(178, 52, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f4f2eb"; ctx.beginPath(); ctx.moveTo(86, 94); ctx.lineTo(106, 44); ctx.lineTo(124, 94); ctx.closePath(); ctx.fill();
    }),
    canvasTex(256, 160, (ctx) => {
      ctx.fillStyle = "#16293d"; ctx.fillRect(0, 0, 256, 160);
      ctx.fillStyle = "#e85d38"; ctx.fillRect(0, 108, 256, 52);
      ctx.fillStyle = "#ffd364"; ctx.beginPath(); ctx.arc(196, 52, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#48dce8"; ctx.fillRect(22, 66, 128, 18);
    }),
  ];
  for (const [idx, [ax, az, ry]] of ([[-24, -53.4, 0], [34, -53.4, 0], [71.4, 0, -Math.PI / 2]] as const).entries()) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(16.5, 11.2, 0.7), walnutMat);
    frame.position.set(ax, 22, az);
    frame.rotation.y = ry;
    const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(14.6, 9.2), new THREE.MeshStandardMaterial({ map: artTextures[idx % artTextures.length]!, roughness: 0.55 }));
    canvasMesh.position.set(ax + Math.sin(ry) * 0.42, 22, az + Math.cos(ry) * 0.42);
    canvasMesh.rotation.y = ry;
    room.add(frame, canvasMesh);
  }

  // Tall wooden bookcase packed with colorful books along east wall
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(6, 22, 20), walnutMat);
  shelf.position.set(68, 11, -24);
  room.add(shelf);
  const bookColors = [0xd84638, 0x3b7ca8, 0xe8a832, 0x4ca66c, 0x8e56a8];
  for (let row = 0; row < 4; row++) {
    for (let b = 0; b < 7; b++) {
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 3.2 + ((row + b) % 2) * 0.6, 2.2),
        new THREE.MeshStandardMaterial({ color: bookColors[(row * 3 + b) % bookColors.length]!, roughness: 0.72 }),
      );
      book.position.set(64.8, 3.2 + row * 4.8, -31.5 + b * 2.5);
      room.add(book);
    }
  }

  const bulbMat = addChandelier(room, 0, 40, 16);
  scene.add(room);

  return createRoomAtmosphere(scene, renderer, initialMood, {
    goldenBg: 0xc8c5b6,
    sunsetBg: 0x52394a,
    nightBg: 0x091322,
    emissiveTargets: [bulbMat, windowGlow],
  });
}

/**
 * 02 BEDROOM STUNT RUN — Detailed cozy bedroom with:
 * - Upholstered quilted bed (x: 4..34) + separate panelled dresser (x: -32..-10)
 * - Giant sculpted high-top canvas sneakers + wooden alphabet blocks A/B/C in the OPEN ABYSS beneath the jump!
 * - Real twin-bell alarm clock (printed dial + brass bells + feet) + warm bedside lamp + framed poster!
 */
export function buildBedroomRoom(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialMood: LightingMood = "golden",
): SceneAtmosphereController {
  createEnvironment(scene, renderer, 0.72);

  const floorTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#c9a476";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? "#cfa97c" : "#bf9869";
      ctx.fillRect(0, i * 42, 256, 40);
      ctx.fillStyle = "rgba(80,50,24,0.22)";
      ctx.fillRect(0, i * 42 + 40, 256, 2);
    }
  }, 10, 8);
  const wallTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#c5d9e8";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#a8c4dc";
    for (let x = 0; x < 256; x += 28) ctx.fillRect(x, 0, 11, 256);
  }, 10, 2);

  const room = new THREE.Group();
  room.name = "bedroom-stunt-room";
  makeRoomBox(
    room,
    138,
    38,
    104,
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.56 }),
    new THREE.MeshStandardMaterial({ color: 0xf1ece2, roughness: 0.95 }),
    0,
  );

  // Woven bedroom rug under the 360° helical corkscrew & chasm
  const rugTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#2f597a";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#f2b84b";
    ctx.lineWidth = 12;
    ctx.strokeRect(18, 18, 220, 220);
    ctx.strokeStyle = "#e25d42";
    ctx.lineWidth = 8;
    ctx.strokeRect(40, 40, 176, 176);
  });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(58, 36), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.95 }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-4, 0.04, -6);
  rug.receiveShadow = true;
  room.add(rug);

  const woodMat = new THREE.MeshStandardMaterial({ map: woodGrainTex("#885834", "#523219", 41, 2, 2), roughness: 0.46 });
  const duvetTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#366fa0";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#ec6240";
    for (let y = 0; y < 256; y += 64) ctx.fillRect(0, y, 256, 14);
    ctx.fillStyle = "#f7ead0";
    for (let x = 0; x < 256; x += 64) ctx.fillRect(x, 0, 6, 256);
    ctx.strokeStyle = "rgba(18,32,48,0.16)";
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
  }, 2, 2);

  // Upholstered quilted bed — matches TRACK_SURFACES["bedroom-stunt-run"][0] (x: 4..32, z: 13..27, top y = 5.5)
  const bedBase = new THREE.Mesh(new THREE.BoxGeometry(28, 3.0, 14), woodMat);
  bedBase.position.set(18, 1.5, 20);
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(27.6, 2.5, 13.8), new THREE.MeshStandardMaterial({ map: duvetTex, roughness: 0.88 }));
  mattress.position.set(18, 4.25, 20);
  mattress.castShadow = true;
  mattress.receiveShadow = true;
  // Slatted timber headboard behind the bed
  const hbTop = new THREE.Mesh(new THREE.BoxGeometry(29, 1.4, 1.8), woodMat);
  hbTop.position.set(18, 13.4, 28.4);
  for (let i = 0; i < 6; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 13.2, 1.2), woodMat);
    slat.position.set(5.5 + i * 5.0, 6.6, 28.4);
    room.add(slat);
  }
  const pillowMat = new THREE.MeshStandardMaterial({ color: 0xf6f0e4, roughness: 0.88 });
  for (const px of [12.0, 24.0]) {
    const bolster = new THREE.Mesh(new THREE.CapsuleGeometry(1.2, 6.2, 8, 12), pillowMat);
    bolster.rotation.z = Math.PI / 2;
    bolster.position.set(px, 6.5, 26.2);
    bolster.castShadow = true;
    room.add(bolster);
  }
  room.add(bedBase, mattress, hbTop);

  // Panelled wooden bedroom dresser — matches TRACK_SURFACES["bedroom-stunt-run"][1] (x: -32..-12, z: 13..27, top y = 5.4)
  const dresserMat = new THREE.MeshStandardMaterial({ map: shakerCabinetTex("#7e5231", 2, 1), roughness: 0.45 });
  const dresser = new THREE.Mesh(new THREE.BoxGeometry(19.6, 5.1, 13.6), dresserMat);
  dresser.position.set(-22, 2.55, 20);
  dresser.castShadow = true;
  const dresserTop = new THREE.Mesh(new THREE.BoxGeometry(20, 0.45, 14), woodMat);
  dresserTop.position.set(-22, 5.18, 20);
  dresserTop.receiveShadow = true;
  room.add(dresser, dresserTop);

  // CLASSIC SCULPTED HIGH-TOP CONVERSE SNEAKER (side profile facing the chasm camera cleanly — zero lens intrusion!)
  // Sculpted contoured profile using ExtrudeGeometry + vulcanized white rubber sole, black foxing band, white cap-toe,
  // sloped vamp, angled tongue, 5 criss-cross white laces, silver eyelets, and twin circular ankle star patches!
  const sneaker = new THREE.Group();
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.58 });
  const foxingMat = new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.5 });
  const canvasShoeMat = new THREE.MeshStandardMaterial({ color: 0xd6362c, roughness: 0.82 });
  const laceMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const eyeletMat = new THREE.MeshStandardMaterial({ color: 0xd4dde6, metalness: 0.88, roughness: 0.22 });

  // Rounded vulcanized rubber sole (capsule-shaped footprint: +Z toe, -Z heel)
  const soleBody = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.05, 7.0), soleMat);
  soleBody.position.set(0, 0.52, -0.3);
  const soleToe = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 1.05, 18), soleMat);
  soleToe.position.set(0, 0.52, 3.2);
  const soleHeel = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.85, 1.05, 18), soleMat);
  soleHeel.position.set(0, 0.52, -3.7);
  // Crisp dark foxing stripe wrapping around the white rubber midsole
  const foxBody = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.16, 7.05), foxingMat);
  foxBody.position.set(0, 0.84, -0.3);
  const foxToe = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 1.94, 0.16, 18), foxingMat);
  foxToe.position.set(0, 0.84, 3.2);
  const foxHeel = new THREE.Mesh(new THREE.CylinderGeometry(1.89, 1.89, 0.16, 18), foxingMat);
  foxHeel.position.set(0, 0.84, -3.7);
  // Sculpted side-profile high-top red canvas silhouette (smooth heel curve -> tall ankle shaft -> sloped vamp!)
  const upperProfile = new THREE.Shape();
  upperProfile.moveTo(-4.8, 0.0);
  upperProfile.lineTo(3.4, 0.0);
  upperProfile.quadraticCurveTo(3.5, 1.4, 1.8, 1.85);
  upperProfile.lineTo(-0.7, 4.15);
  upperProfile.lineTo(-4.4, 4.35);
  upperProfile.quadraticCurveTo(-5.2, 2.2, -4.8, 0.0);
  const upperGeo = new THREE.ExtrudeGeometry(upperProfile, {
    depth: 3.1,
    bevelEnabled: true,
    bevelThickness: 0.24,
    bevelSize: 0.22,
    bevelSegments: 3,
  });
  // Rotate profile from XY into ZY plane (+Z toe, +Y up) and center along X
  upperGeo.rotateY(-Math.PI / 2);
  upperGeo.translate(1.55, 1.02, 0);
  const upperMesh = new THREE.Mesh(upperGeo, canvasShoeMat);
  upperMesh.castShadow = true;
  // Smooth white rubber toe cap dome + white canvas tongue
  const toeCap = new THREE.Mesh(new THREE.SphereGeometry(1.88, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), soleMat);
  toeCap.scale.set(0.98, 0.88, 1.2);
  toeCap.position.set(0, 1.0, 2.75);
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.6, 0.36), laceMat);
  tongue.position.set(0, 4.05, 0.15);
  tongue.rotation.x = 0.62;
  // White collar rim & heel pull tab
  const collarTrim = new THREE.Mesh(new THREE.BoxGeometry(3.48, 0.24, 3.8), laceMat);
  collarTrim.position.set(0, 5.45, -2.55);
  // 5 crisp criss-cross white laces & gleaming silver eyelets sitting cleanly ON TOP of the sloped canvas vamp!
  for (let l = 0; l < 5; l++) {
    const t = l / 4;
    const lz = 2.05 - t * 2.05;
    const ly = 3.22 + t * 2.12;
    const lace = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.2, 0.28), laceMat);
    lace.position.set(0, ly, lz);
    lace.rotation.y = l % 2 === 0 ? 0.2 : -0.2;
    const eyeL = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.18, 8), eyeletMat);
    eyeL.position.set(-1.18, ly + 0.04, lz);
    const eyeR = eyeL.clone(); eyeR.position.x = 1.18;
    sneaker.add(lace, eyeL, eyeR);
  }
  // Classic white circular Converse ankle star patch on BOTH left & right outer canvas sides!
  const patchTex = canvasTex(96, 96, (ctx) => {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(48, 48, 44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#1c3658";
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(48, 48, 38, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#d6362c";
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? 22 : 9;
      const px = 48 + Math.cos(a) * r;
      const py = 48 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  });
  const patchMat = new THREE.MeshStandardMaterial({ map: patchTex, roughness: 0.45 });
  for (const sx of [-1.84, 1.84]) {
    const patch = new THREE.Mesh(new THREE.CircleGeometry(0.92, 18), patchMat);
    patch.position.set(sx, 3.85, -2.55);
    patch.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    sneaker.add(patch);
  }
  sneaker.add(soleBody, soleToe, soleHeel, foxBody, foxToe, foxHeel, upperMesh, toeCap, tongue, collarTrim);
  sneaker.scale.setScalar(0.72);
  // Positioned squarely in the sunny open floor center beneath the chasm gap with a crisp 3/4 side profile
  // facing the chasm camera (full white sole, dark foxing stripe, red high-top, star patch, toe cap & 5 laces!)
  sneaker.position.set(-4.8, 0, 22.8);
  sneaker.rotation.y = Math.PI / 2 + 0.15;
  room.add(sneaker);

  // Wooden alphabet blocks placed cleanly on the FAR side of the chasm (z = 27.6..29.4) — framing behind the sneaker!
  const blockSpecs: [number, number, number, number, string, string][] = [
    [-10.2, 1.5, 28.0, 3.0, "#e8543d", "A"],
    [-2.4, 1.45, 29.2, 2.9, "#f4b938", "B"],
    [3.8, 1.45, 28.4, 2.9, "#3aa874", "C"],
    [22, 1.8, -36, 3.6, "#468ce0", "G"],
  ];
  for (const [bx, by, bz, s, col, letter] of blockSpecs) {
    const tex = canvasTex(128, 128, (ctx) => {
      ctx.fillStyle = "#f3dfba";
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = col;
      ctx.lineWidth = 14;
      ctx.strokeRect(10, 10, 108, 108);
      ctx.fillStyle = col;
      ctx.font = "900 72px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(letter, 64, 68);
    });
    const block = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52 }));
    block.position.set(bx, by, bz);
    block.rotation.y = (bx * 0.27) % 1.4;
    block.castShadow = true;
    room.add(block);
  }

  // Nightstand + warm glowing desk lamp + REAL TWIN-BELL ALARM CLOCK (printed dial + brass bells!)
  const desk = new THREE.Mesh(new THREE.BoxGeometry(15, 10.5, 16), dresserMat);
  desk.position.set(-57, 5.25, 2);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xdba344, roughness: 0.26, metalness: 0.86 });
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 3.0, 1.0, 16), brassMat);
  lampBase.position.set(-57, 11.0, 3.5);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 7.2, 10), brassMat);
  lampStem.position.set(-57, 14.9, 3.5);
  const shadeMat = new THREE.MeshStandardMaterial({ color: 0xffefc8, emissive: 0xffbd59, emissiveIntensity: 1.25, roughness: 0.5 });
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 5.0, 5.6, 18, 1, true), shadeMat);
  shade.position.set(-57, 18.8, 3.5);
  room.add(desk, lampBase, lampStem, shade);

  // Real twin-bell alarm clock with printed dial face, clock hands, twin brass bells & legs!
  const clockFaceTex = canvasTex(128, 128, (ctx) => {
    ctx.fillStyle = "#faf6ea";
    ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#1c2430";
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(64, 64, 56, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#1c2430";
    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2;
      ctx.fillRect(62 + Math.sin(a) * 44, 62 - Math.cos(a) * 44, 5, 5);
    }
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64, 30); ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(94, 52); ctx.stroke();
  });
  const clockGroup = new THREE.Group();
  const clockDrum = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 1.5, 22), new THREE.MeshStandardMaterial({ color: 0xe64434, roughness: 0.28, metalness: 0.45 }));
  clockDrum.rotation.z = Math.PI / 2;
  const clockDial = new THREE.Mesh(new THREE.CircleGeometry(2.15, 22), new THREE.MeshStandardMaterial({ map: clockFaceTex, roughness: 0.3 }));
  clockDial.rotation.y = Math.PI / 2;
  clockDial.position.x = 0.78;
  for (const bz of [-1.45, 1.45]) {
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), brassMat);
    bell.position.set(0, 2.55, bz);
    bell.rotation.x = bz > 0 ? 0.5 : -0.5;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.9, 8), brassMat);
    foot.position.set(0, -2.4, bz * 0.85);
    clockGroup.add(bell, foot);
  }
  const striker = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.1, 0.3), brassMat);
  striker.position.set(0, 2.9, 0);
  clockGroup.add(clockDrum, clockDial, striker);
  clockGroup.position.set(-51.5, 13.3, -3.2);
  room.add(clockGroup);

  // Framed GROOVE GP poster mounted cleanly high on the NORTH wall (never clipping camera!)
  const posterTex = canvasTex(256, 160, (ctx) => {
    ctx.fillStyle = "#112438";
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = "#ff8c24";
    ctx.fillRect(0, 114, 256, 46);
    ctx.fillStyle = "#5eeaff";
    ctx.font = "900 italic 38px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("GROOVE GP", 128, 72);
    ctx.fillStyle = "#fff5d8";
    ctx.font = "800 18px sans-serif";
    ctx.fillText("9V TURBO SERIES", 128, 102);
  });
  const posterFrame = new THREE.Mesh(new THREE.BoxGeometry(26, 16.5, 0.7), woodMat);
  posterFrame.position.set(-14, 23, -51.4);
  const poster = new THREE.Mesh(new THREE.PlaneGeometry(24, 14.5), new THREE.MeshStandardMaterial({ map: posterTex, roughness: 0.48 }));
  poster.position.set(-14, 23, -50.95);
  // Tall bedroom walnut bookcase with stacked colorful book spines along the north-east wall
  const shelfFrame = new THREE.Mesh(new THREE.BoxGeometry(16, 22, 4.2), woodMat);
  shelfFrame.position.set(22, 11, -49.2);
  const bookPalette = [0xd9483b, 0x3b78b8, 0xe8a838, 0x3c8f62, 0x8e56b2, 0xe06e42];
  for (let row = 0; row < 3; row++) {
    const sy = 5.5 + row * 6.0;
    const recess = new THREE.Mesh(new THREE.BoxGeometry(14.4, 4.8, 0.4), new THREE.MeshStandardMaterial({ color: 0x3d2412, roughness: 0.85 }));
    recess.position.set(22, sy, -47.0);
    room.add(recess);
    for (let b = 0; b < 7; b++) {
      const bh = 3.2 + ((row * 3 + b * 5) % 4) * 0.35;
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, bh, 1.4),
        new THREE.MeshStandardMaterial({ color: bookPalette[(row * 5 + b) % bookPalette.length]!, roughness: 0.65 }),
      );
      book.position.set(16.2 + b * 1.9, sy - 2.3 + bh * 0.5, -46.8);
      room.add(book);
    }
  }
  room.add(posterFrame, poster, shelfFrame);

  scene.add(room);
  return createRoomAtmosphere(scene, renderer, initialMood, {
    goldenBg: 0xc2d5e4,
    sunsetBg: 0x4b354c,
    nightBg: 0x091220,
    emissiveTargets: [shadeMat],
  });
}

/**
 * 03 KITCHEN COUNTER BLITZ — Panelled shaker cabinets, granite bullnose counters with 26-unit OPEN ABYSS,
 * recessed stainless sink & gooseneck faucet, brushed-chrome fridge, glowing oven, toaster, GROOVE O's & mug!
 */
export function buildKitchenRoom(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialMood: LightingMood = "golden",
): SceneAtmosphereController {
  createEnvironment(scene, renderer, 0.72);

  const checkerTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#efe9dc";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#2b4252";
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if ((r + c) % 2 === 0) ctx.fillRect(c * 64, r * 64, 64, 64);
      }
    }
  }, 12, 9);
  const tileTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#e8ece8";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#bcc8c6";
    ctx.lineWidth = 3;
    for (let r = 0; r < 8; r++) {
      const y = r * 32;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
      const off = (r % 2) * 32;
      for (let c = 0; c < 4; c++) {
        ctx.beginPath(); ctx.moveTo(c * 64 + off, y); ctx.lineTo(c * 64 + off, y + 32); ctx.stroke();
      }
    }
  }, 8, 3);

  const room = new THREE.Group();
  room.name = "kitchen-blitz-room";
  makeRoomBox(
    room,
    144,
    40,
    108,
    new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.42 }),
    new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.34 }),
    new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.9 }),
    0,
  );

  const cabinetMat = new THREE.MeshStandardMaterial({ map: shakerCabinetTex("#345a64", 2, 1), roughness: 0.46 });
  const graniteTex = canvasTex(256, 256, (ctx) => {
    const rng = seeded(88);
    ctx.fillStyle = "#485159";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle = rng() > 0.5 ? "rgba(230,234,238,0.24)" : "rgba(18,22,26,0.35)";
      ctx.fillRect(rng() * 256, rng() * 256, 2.2, 2.2);
    }
  }, 4, 2);
  const graniteMat = new THREE.MeshStandardMaterial({ map: graniteTex, roughness: 0.24, metalness: 0.14 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdce4ec, roughness: 0.18, metalness: 0.94 });

  // East counter — matches TRACK_SURFACES["kitchen-counter-blitz"][0] (x: 4..36, z: 14..30, flush to chasm lip!)
  const eastCab = new THREE.Mesh(new THREE.BoxGeometry(31.2, 7.6, 15.2), cabinetMat);
  eastCab.position.set(20, 3.8, 22);
  const eastTop = new THREE.Mesh(new THREE.BoxGeometry(32, 0.72, 16), graniteMat);
  eastTop.position.set(20, 7.8, 22);
  eastTop.receiveShadow = true;

  // Center island — matches TRACK_SURFACES["kitchen-counter-blitz"][1] (x: -34..-12, z: 14..30)
  const islandCab = new THREE.Mesh(new THREE.BoxGeometry(21.2, 7.6, 15.2), cabinetMat);
  islandCab.position.set(-23, 3.8, 22);
  const islandTop = new THREE.Mesh(new THREE.BoxGeometry(22, 0.72, 16), graniteMat);
  islandTop.position.set(-23, 7.8, 22);
  islandTop.receiveShadow = true;
  room.add(eastCab, eastTop, islandCab, islandTop);

  // Full furnished kitchen counter run + stainless range hood + glowing oven + chrome fridge directly BEHIND the 360° Toaster Loop!
  const loopBackCab = new THREE.Mesh(new THREE.BoxGeometry(48, 8.8, 9), new THREE.MeshStandardMaterial({ map: shakerCabinetTex("#345a64", 4, 1), roughness: 0.46 }));
  loopBackCab.position.set(8, 4.4, -49);
  const loopBackTop = new THREE.Mesh(new THREE.BoxGeometry(49, 0.75, 9.8), graniteMat);
  loopBackTop.position.set(8, 9.15, -49);
  // Glowing kitchen oven / range with dark frame bezel, wire-rack lines & stovetop kettle right behind the 360° loop!
  const ovenWindowMat = new THREE.MeshStandardMaterial({ color: 0xffe4a8, emissive: 0xff8c28, emissiveIntensity: 1.55, roughness: 0.25 });
  const ovenBody = new THREE.Mesh(new THREE.BoxGeometry(12, 8.8, 9.4), chrome);
  ovenBody.position.set(2, 4.4, -48.6);
  const ovenBezel = new THREE.Mesh(new THREE.BoxGeometry(9.6, 5.4, 0.42), new THREE.MeshStandardMaterial({ color: 0x1b222a, roughness: 0.4, metalness: 0.5 }));
  ovenBezel.position.set(2, 4.8, -43.92);
  const ovenGlass = new THREE.Mesh(new THREE.BoxGeometry(8.6, 4.4, 0.46), ovenWindowMat);
  ovenGlass.position.set(2, 4.8, -43.82);
  const ovenHandle = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.36, 0.55), new THREE.MeshStandardMaterial({ color: 0xd4e0ea, metalness: 0.8, roughness: 0.22 }));
  ovenHandle.position.set(2, 7.85, -43.45);
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.45, metalness: 0.6 });
  for (const ry of [3.7, 5.1, 6.2]) {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.14, 0.52), rackMat);
    rack.position.set(2, ry, -43.76);
    room.add(rack);
  }
  // Retro stainless kettle & glowing 2-slot chrome toaster on the back granite countertop
  const kettle = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.85, 2.5, 14), chrome);
  kettle.position.set(14.5, 10.75, -47.2);
  const kettleHandle = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.18, 8, 12, Math.PI), new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.5 }));
  kettleHandle.position.set(14.5, 12.0, -47.2);
  const backToaster = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 2.2), chrome);
  backToaster.position.set(21.5, 10.6, -47.0);
  const toastGlow = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 0.9), new THREE.MeshStandardMaterial({ color: 0xffa63b, emissive: 0xff6218, emissiveIntensity: 2.2 }));
  toastGlow.position.set(21.5, 11.74, -47.0);
  // Colorful countertop spice jars & glowing green-LED microwave clock
  const jarCols = [0xe04632, 0xf2b532, 0x3fa35d];
  for (let j = 0; j < jarCols.length; j++) {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.85, 10), new THREE.MeshStandardMaterial({ color: jarCols[j]!, roughness: 0.35 }));
    jar.position.set(26.5 + j * 1.7, 10.45, -47.2);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.32, 10), chrome);
    lid.position.set(26.5 + j * 1.7, 11.5, -47.2);
    room.add(jar, lid);
  }
  room.add(ovenBezel, ovenHandle, kettle, kettleHandle, backToaster, toastGlow);
  const rangeHood = new THREE.Mesh(new THREE.ConeGeometry(7.2, 6.5, 4), chrome);
  rangeHood.rotation.y = Math.PI / 4;
  rangeHood.position.set(2, 24.5, -48.2);
  const hoodChimney = new THREE.Mesh(new THREE.BoxGeometry(3.4, 12, 3.4), chrome);
  hoodChimney.position.set(2, 33.5, -48.2);
  const loopUpperCab = new THREE.Mesh(new THREE.BoxGeometry(24, 9.5, 7.5), cabinetMat);
  loopUpperCab.position.set(24, 26.5, -49.6);
  const loopLedStrip = new THREE.Mesh(new THREE.BoxGeometry(22, 0.35, 0.6), new THREE.MeshStandardMaterial({ color: 0xffeec2, emissive: 0xffc864, emissiveIntensity: 2.0 }));
  loopLedStrip.position.set(24, 21.6, -46.2);
  // Brushed stainless steel refrigerator with backlit water/ice dispenser right to the left of the 360° loop!
  const fridgeSteel = new THREE.MeshStandardMaterial({ color: 0x9eb0c0, metalness: 0.48, roughness: 0.34 });
  const backFridge = new THREE.Mesh(new THREE.BoxGeometry(13, 25, 11), fridgeSteel);
  backFridge.position.set(-24, 12.5, -48.2);
  const backFridgeSeam = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.35, 0.3), new THREE.MeshStandardMaterial({ color: 0x222a32 }));
  backFridgeSeam.position.set(-24, 17.5, -42.6);
  const backHandleA = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.55), new THREE.MeshStandardMaterial({ color: 0xd6e2ec, metalness: 0.72, roughness: 0.24 }));
  backHandleA.position.set(-19.5, 21.2, -42.3);
  const backHandleB = backHandleA.clone(); backHandleB.position.y = 13.0;
  const iceDispenser = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 0.35), new THREE.MeshStandardMaterial({ color: 0x1a2634, roughness: 0.4 }));
  iceDispenser.position.set(-24.8, 14.8, -42.65);
  const iceGlow = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 0.4), new THREE.MeshStandardMaterial({ color: 0xb8f0ff, emissive: 0x5ed8ff, emissiveIntensity: 1.6 }));
  iceGlow.position.set(-24.8, 16.4, -42.6);
  room.add(iceDispenser, iceGlow);
  // Hanging copper saucepan & frying pan rack over the stove
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xcf7242, metalness: 0.85, roughness: 0.28 });
  const potRail = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 14, 8), chrome);
  potRail.rotation.z = Math.PI / 2;
  potRail.position.set(22, 18.8, -45.6);
  room.add(loopBackCab, loopBackTop, ovenBody, ovenGlass, rangeHood, hoodChimney, loopUpperCab, loopLedStrip, backFridge, backFridgeSeam, backHandleA, backHandleB, potRail);
  for (const px of [17.5, 22, 26.5]) {
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.3, 0.8, 14), copperMat);
    pan.rotation.x = Math.PI / 2;
    pan.position.set(px, 15.8, -45.5);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.8, 0.18), chrome);
    stem.position.set(px, 17.6, -45.5);
    room.add(pan, stem);
  }

  // Recessed stainless sink basin & curved gooseneck faucet on the south-west island rim!
  const sinkBasin = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.16, 4.6), chrome);
  sinkBasin.position.set(-24, 8.26, 29.8);
  const faucetStem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 4.2, 10), chrome);
  faucetStem.position.set(-24, 10.3, 32.0);
  const faucetArc = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.25, 8, 14, Math.PI), chrome);
  faucetArc.position.set(-24, 12.2, 30.6);
  faucetArc.rotation.y = Math.PI / 2;
  room.add(sinkBasin, faucetStem, faucetArc);

  // Giant brushed-chrome refrigerator along the far west wall + glowing oven window along south wall!
  const fridge = new THREE.Mesh(new THREE.BoxGeometry(14, 28, 16), chrome);
  fridge.position.set(-64, 14, 8);
  const fridgeSeam = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.35, 16.2), new THREE.MeshStandardMaterial({ color: 0x222a32 }));
  fridgeSeam.position.set(-56.9, 19.5, 8);
  const handleA = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6.2, 0.5), new THREE.MeshStandardMaterial({ color: 0x9aa6b2, metalness: 0.9, roughness: 0.2 }));
  handleA.position.set(-56.5, 23.5, 2.5);
  const handleB = handleA.clone(); handleB.position.y = 14.5;
  room.add(fridge, fridgeSeam, handleA, handleB);

  // Upper wall cabinets + glowing warm under-cabinet LED strips on the south kitchen wall
  const upperCab = new THREE.Mesh(new THREE.BoxGeometry(74, 10, 9), cabinetMat);
  upperCab.position.set(0, 26, 48.5);
  const ledStripMat = new THREE.MeshStandardMaterial({ color: 0xffeec2, emissive: 0xffc864, emissiveIntensity: 1.6 });
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(70, 0.35, 0.6), ledStripMat);
  ledStrip.position.set(0, 20.9, 44.8);
  room.add(upperCab, ledStrip);

  // Detailed brushed-chrome 2-slice toaster with slots, glowing red coils, knob & toast beside the 360° loop!
  const darkSlotMat = new THREE.MeshStandardMaterial({ color: 0x161a1f, roughness: 0.8 });
  const coilMat = new THREE.MeshStandardMaterial({ color: 0xff6228, emissive: 0xff4418, emissiveIntensity: 2.2 });
  const toasterBase = new THREE.Mesh(new THREE.BoxGeometry(10.2, 1.0, 6.4), darkSlotMat);
  toasterBase.position.set(34, 8.7, 12.2);
  const toaster = new THREE.Mesh(new THREE.BoxGeometry(9.6, 5.8, 5.8), chrome);
  toaster.position.set(34, 11.95, 12.2);
  toaster.castShadow = true;
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 1.2), darkSlotMat);
  lever.position.set(29.0, 12.25, 12.2);
  const toastMat = new THREE.MeshStandardMaterial({ color: 0xd99b4e, roughness: 0.85 });
  for (const tz of [11.1, 13.3]) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.16, 1.1), darkSlotMat);
    slot.position.set(34, 14.88, tz);
    const coil = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.1, 0.3), coilMat);
    coil.position.set(34, 14.96, tz);
    const toast = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.3, 0.65), toastMat);
    toast.position.set(34, 15.85, tz);
    room.add(slot, coil, toast);
  }
  room.add(toasterBase, toaster, lever);

  // Oversized vintage cereal box ("GROOVE O's!") + glazed coffee mug with saucer!
  const cerealTex = canvasTex(256, 384, (ctx) => {
    ctx.fillStyle = "#f2a922";
    ctx.fillRect(0, 0, 256, 384);
    ctx.fillStyle = "#d93b26";
    ctx.fillRect(14, 16, 228, 116);
    ctx.fillStyle = "#fff4cf";
    ctx.font = "900 italic 44px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("GROOVE", 128, 70);
    ctx.fillText("O's!", 128, 116);
    ctx.fillStyle = "#2b6b84";
    ctx.beginPath(); ctx.arc(128, 245, 76, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ffd659";
    ctx.lineWidth = 18;
    ctx.beginPath(); ctx.arc(128, 245, 42, 0, Math.PI * 2); ctx.stroke();
  });
  const cerealBox = new THREE.Mesh(new THREE.BoxGeometry(8.5, 13.5, 3.2), new THREE.MeshStandardMaterial({ map: cerealTex, roughness: 0.45 }));
  cerealBox.position.set(38, 15.0, 31.5);
  cerealBox.rotation.y = -0.45;
  cerealBox.castShadow = true;
  room.add(cerealBox);

  const mugMat = new THREE.MeshStandardMaterial({ color: 0xe84d3c, roughness: 0.22 });
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 3.6, 0.35, 20), new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.2 }));
  saucer.position.set(-14, 8.4, 31.2);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 2.8, 5.2, 20), mugMat);
  mug.position.set(-14, 11.1, 31.2);
  const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.42, 8, 16, Math.PI), mugMat);
  mugHandle.position.set(-11.0, 11.1, 31.2);
  mugHandle.rotation.z = -Math.PI / 2;
  room.add(saucer, mug, mugHandle);

  const lightPanelMat = new THREE.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xffe0a3, emissiveIntensity: 1.5, roughness: 0.2 });
  for (const [lx, lz] of [[-18, 10], [18, 10], [0, -18]] as const) {
    const panel = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.4, 16), lightPanelMat);
    panel.position.set(lx, 39.7, lz);
    room.add(panel);
  }

  scene.add(room);
  return createRoomAtmosphere(scene, renderer, initialMood, {
    goldenBg: 0xd6e1e2,
    sunsetBg: 0x513647,
    nightBg: 0x091220,
    emissiveTargets: [lightPanelMat, ledStripMat, coilMat, ovenWindowMat],
  });
}

/**
 * 04 LIVING ROOM GRAND PRIX — Signature GrooveRider Lounge Diorama:
 * - Ornate Persian rug, plush tufted terracotta velvet sofa (supporting the 48° sofa-cushion bank!),
 * - Separate walnut-and-glass coffee table across an OPEN ABYSS with oversized TV remote & popcorn bucket,
 * - Brick fireplace hearth with glowing embers framing the North-South 360° Fireplace Loop, tall brass floor lamp!
 */
export function buildLivingRoom(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialMood: LightingMood = "golden",
): SceneAtmosphereController {
  createEnvironment(scene, renderer, 0.72);

  const parquetTex = woodGrainTex("#a87b4c", "#6c4824", 63, 10, 8);
  const wallTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#dfd6c5";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#a68b6b";
    ctx.fillRect(0, 184, 256, 72);
    ctx.fillStyle = "#f4ede0";
    ctx.fillRect(0, 180, 256, 5);
  }, 8, 1);

  const room = new THREE.Group();
  room.name = "living-room-gp";
  makeRoomBox(
    room,
    144,
    40,
    112,
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ map: parquetTex, roughness: 0.5 }),
    new THREE.MeshStandardMaterial({ color: 0xf2ece0, roughness: 0.95 }),
    0,
  );

  // Ornate patterned Persian lounge rug
  const rugTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#7c2626";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#e6b95c";
    ctx.lineWidth = 14;
    ctx.strokeRect(18, 18, 220, 220);
    ctx.fillStyle = "#1d3a52";
    ctx.beginPath(); ctx.arc(128, 128, 56, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#f4d482";
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(128, 128, 34, 0, Math.PI * 2); ctx.stroke();
  });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(76, 54), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.96 }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-4, 0.04, -4);
  rug.receiveShadow = true;
  room.add(rug);

  // Plush tufted terracotta velvet sofa — matches TRACK_SURFACES["living-room-gp"][0] (x: 6..34, z: 16..32, top y = 6.9)
  const sofaMat = new THREE.MeshStandardMaterial({ color: 0xb84a32, roughness: 0.86 });
  const cushionAccentMat = new THREE.MeshStandardMaterial({ color: 0xd99b42, roughness: 0.82 });
  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(28, 4.4, 16), sofaMat);
  sofaBase.position.set(20, 2.2, 24);
  sofaBase.castShadow = true;
  for (const cx of [10.8, 20, 29.2]) {
    const seatCush = new THREE.Mesh(new THREE.BoxGeometry(8.9, 2.4, 15.6), sofaMat);
    seatCush.position.set(cx, 5.65, 24);
    seatCush.receiveShadow = true;
    room.add(seatCush);
  }
  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(30, 12.0, 4.2), sofaMat);
  sofaBack.position.set(20, 8.6, 33.8);
  const throwPillow = new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.8, 2.0), cushionAccentMat);
  throwPillow.position.set(30, 9.4, 30.8);
  throwPillow.rotation.set(-0.2, -0.35, 0.14);
  room.add(sofaBase, sofaBack, throwPillow);

  // Separate Walnut & Glass Coffee Table — matches TRACK_SURFACES["living-room-gp"][1] (x: -28..-10, z: 16..32, top y = 6.6)!
  const walnutMat = new THREE.MeshStandardMaterial({ map: woodGrainTex("#5c3a22", "#341e0e", 77, 2, 2), roughness: 0.36 });
  const glassTopMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff4fa, roughness: 0.16, metalness: 0.08, transparent: true, opacity: 0.62, clearcoat: 1, clearcoatRoughness: 0.16,
  });
  const coffeeFrame = new THREE.Mesh(new THREE.BoxGeometry(18, 0.68, 16), walnutMat);
  coffeeFrame.position.set(-19, 6.26, 24);
  const coffeeGlass = new THREE.Mesh(new THREE.BoxGeometry(16, 0.18, 14), glassTopMat);
  coffeeGlass.position.set(-19, 6.58, 24);
  for (const [lx, lz] of [[-26.5, 17.5], [-11.5, 17.5], [-26.5, 30.5], [-11.5, 30.5]] as const) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.3, 6.0, 1.3), walnutMat);
    leg.position.set(lx, 3.0, lz);
    room.add(leg);
  }
  // Striped movie popcorn bucket with 14 multi-cluster sculpted popped kernels (never one smooth dome!)
  const popTex = canvasTex(128, 128, (ctx) => {
    ctx.fillStyle = "#fff8ee";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#e03428";
    for (let x = 0; x < 128; x += 24) ctx.fillRect(x, 0, 12, 128);
  });
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 1.85, 4.3, 16), new THREE.MeshStandardMaterial({ map: popTex, roughness: 0.6 }));
  bucket.position.set(-22, 8.8, 30.4);
  room.add(coffeeFrame, coffeeGlass, bucket);
  const popCream = new THREE.MeshStandardMaterial({ color: 0xfff0c2, roughness: 0.88 });
  const popButter = new THREE.MeshStandardMaterial({ color: 0xf7cf68, roughness: 0.84 });
  for (const [idx, [kx, ky, kz, kr]] of ([
    [0, 11.4, 0, 0.95], [-1.2, 11.0, 0.8, 0.85], [1.2, 11.1, 0.7, 0.82], [0.2, 11.2, -1.2, 0.88],
    [-1.4, 10.8, -0.7, 0.78], [1.3, 10.9, -0.9, 0.8], [-0.5, 11.9, 0.3, 0.76], [0.7, 11.8, -0.3, 0.74],
    [-0.2, 11.1, 1.4, 0.76], [1.7, 10.7, 0.1, 0.68], [-1.7, 10.7, 0.2, 0.68], [0.4, 12.1, 0.6, 0.62],
  ] as const).entries()) {
    const kernel = new THREE.Mesh(new THREE.DodecahedronGeometry(kr, 0), idx % 3 === 0 ? popButter : popCream);
    kernel.position.set(-22 + kx, ky, 30.4 + kz);
    kernel.rotation.set(idx * 0.7, idx * 1.1, idx * 0.5);
    room.add(kernel);
  }
  // Framed living-room gallery artwork & walnut bookshelf so background walls feel richly furnished!
  const loungeArtTex = canvasTex(256, 160, (ctx) => {
    ctx.fillStyle = "#233642"; ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = "#d96b43"; ctx.beginPath(); ctx.arc(82, 84, 44, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f2c45a"; ctx.fillRect(138, 36, 86, 88);
    ctx.fillStyle = "#488882"; ctx.beginPath(); ctx.arc(178, 82, 26, 0, Math.PI * 2); ctx.fill();
  });
  const lFrame = new THREE.Mesh(new THREE.BoxGeometry(18, 12, 0.7), walnutMat);
  lFrame.position.set(-22, 21, 55.2);
  const lCanvas = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), new THREE.MeshStandardMaterial({ map: loungeArtTex, roughness: 0.55 }));
  lCanvas.position.set(-22, 21, 54.7);
  lCanvas.rotation.y = Math.PI;
  // Second sofa throw pillow + warm teal accent pillow for richer lounge silhouette
  const throwPillowB = new THREE.Mesh(new THREE.BoxGeometry(4.6, 4.4, 1.8), new THREE.MeshStandardMaterial({ color: 0x2f7d86, roughness: 0.84 }));
  throwPillowB.position.set(10.5, 9.2, 30.8);
  throwPillowB.rotation.set(-0.18, 0.3, -0.14);
  room.add(lFrame, lCanvas, throwPillowB);

  // Brick Fireplace Hearth along the West Wall behind the North-South 360° Fireplace Loop!
  const brickMat = new THREE.MeshStandardMaterial({ map: brickWallTex(4, 4), roughness: 0.88 });
  const hearth = new THREE.Mesh(new THREE.BoxGeometry(10, 26, 28), brickMat);
  hearth.position.set(-67, 13, -2);
  const mantle = new THREE.Mesh(new THREE.BoxGeometry(12.2, 1.6, 31), walnutMat);
  mantle.position.set(-66.2, 14.8, -2);
  // Brass mantel clock + sculpted crossed charred oak fire logs & layered multi-tone flames inside the hearth!
  const mantelClock = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 1.6, 18), new THREE.MeshStandardMaterial({ color: 0xdba442, roughness: 0.28, metalness: 0.85 }));
  mantelClock.rotation.z = Math.PI / 2;
  mantelClock.position.set(-64.2, 17.6, -2);
  const clockFace = new THREE.Mesh(new THREE.CircleGeometry(1.75, 18), new THREE.MeshStandardMaterial({ color: 0xfbf4e2, roughness: 0.4 }));
  clockFace.rotation.y = Math.PI / 2;
  clockFace.position.set(-63.35, 17.6, -2);
  // Recessed charcoal firebox + wrought-iron grate + crossed charred oak logs + 7 layered jagged flame tongues!
  const firebox = new THREE.Mesh(new THREE.BoxGeometry(1.4, 9.8, 14), new THREE.MeshStandardMaterial({ color: 0x161312, roughness: 0.95 }));
  firebox.position.set(-62.7, 5.1, -2);
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.52, metalness: 0.78 });
  for (const [gy, gz] of [[0.7, -5.0], [0.7, -2.0], [0.7, 1.0]] as const) {
    const grateLeg = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.35), ironMat);
    grateLeg.position.set(-60.6, gy, gz);
    room.add(grateLeg);
  }
  const grateRail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 9.2), ironMat);
  grateRail.position.set(-59.4, 0.92, -2.0);
  room.add(grateRail);
  const coalBed = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.42, 8.6),
    new THREE.MeshStandardMaterial({ color: 0x5c180c, emissive: 0xaa260a, emissiveIntensity: 1.4, roughness: 0.85 }),
  );
  coalBed.position.set(-60.8, 0.32, -2.0);
  room.add(coalBed);
  const logMat = new THREE.MeshStandardMaterial({ color: 0x3b2213, roughness: 0.92 });
  for (const [lx, ly, lz, rx, ry, rz] of [
    [-60.7, 1.25, -2.1, 1.42, 0.22, 0.12],
    [-60.4, 1.32, -1.6, -1.36, -0.26, -0.1],
    [-60.9, 1.68, -2.6, 1.54, -0.14, 0.26],
  ] as const) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.72, 7.6, 8), logMat);
    log.position.set(lx, ly, lz);
    log.rotation.set(rx, ry, rz);
    room.add(log);
  }
  const flameDeep = new THREE.MeshStandardMaterial({ color: 0xe63518, emissive: 0xd9240c, emissiveIntensity: 2.1, roughness: 0.38 });
  const flameMid = new THREE.MeshStandardMaterial({ color: 0xff861e, emissive: 0xff6a10, emissiveIntensity: 2.5, roughness: 0.34 });
  const flameCore = new THREE.MeshStandardMaterial({ color: 0xffe86e, emissive: 0xffcc36, emissiveIntensity: 2.8, roughness: 0.28 });
  for (const [fx, fy, fz, rad, h, tiltZ, mat] of [
    [-60.6, 3.6, -2.1, 1.35, 4.6, 0.08, flameDeep],
    [-60.5, 3.2, -4.3, 1.05, 3.8, -0.14, flameDeep],
    [-60.5, 3.3, 0.1, 1.08, 3.9, 0.12, flameDeep],
    [-60.3, 3.5, -2.4, 1.02, 4.1, -0.06, flameMid],
    [-60.2, 3.1, -0.9, 0.88, 3.3, 0.1, flameMid],
    [-60.2, 3.0, -3.5, 0.82, 3.1, -0.1, flameMid],
    [-60.0, 2.8, -2.0, 0.68, 2.8, 0.04, flameCore],
  ] as const) {
    const tongue = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 5), mat);
    tongue.position.set(fx, fy, fz);
    tongue.rotation.z = tiltZ;
    room.add(tongue);
  }
  room.add(hearth, mantle, firebox, mantelClock, clockFace);

  // Tall standing brass floor lamp + glowing shade near the north-west corner
  const brass = new THREE.MeshStandardMaterial({ color: 0xd8a84e, roughness: 0.28, metalness: 0.85 });
  const floorLampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 22, 10), brass);
  floorLampPole.position.set(-54, 11, 34);
  const lampShadeMat = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffc060, emissiveIntensity: 1.5, roughness: 0.5 });
  const floorLampShade = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 5.4, 6.2, 18, 1, true), lampShadeMat);
  floorLampShade.position.set(-54, 23, 34);
  room.add(floorLampPole, floorLampShade);

  scene.add(room);
  return createRoomAtmosphere(scene, renderer, initialMood, {
    goldenBg: 0xd2c4b0,
    sunsetBg: 0x4d3444,
    nightBg: 0x0b101d,
    emissiveTargets: [flameDeep, flameMid, lampShadeMat],
  });
}

/**
 * 05 ROOF GARDEN DUSK — Signature GrooveRider Outdoor Dusk Circuit:
 * - Weathered cedar deck planks + brick rooftop parapet walls + twilight city skyline horizon!
 * - Shimmering turquoise garden koi pond sitting directly beneath the OPEN-ABYSS Koi-Pond Chasm Jump!
 * - Oversized terracotta flower pots with lush greenery + galvanized watering can +
 *   timber pergola draped with glowing Edison fairy lights arching over the 360° Pergola Loop!
 */
export function buildRoofGardenRoom(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialMood: LightingMood = "sunset",
): SceneAtmosphereController {
  createEnvironment(scene, renderer, 0.65);

  const deckTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#8a6242";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? "#916846" : "#7e583a";
      ctx.fillRect(0, i * 32, 256, 29);
      ctx.fillStyle = "#3a2515";
      ctx.fillRect(0, i * 32 + 29, 256, 3);
    }
  }, 12, 10);

  // Seamless 360° outdoor twilight sky dome (unlit MeshBasicMaterial BackSide — ZERO indoor ceiling, white trim, or wall seams!)
  const skyTex = canvasTex(1024, 512, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 320);
    g.addColorStop(0, "#0b142c");
    g.addColorStop(0.28, "#1b264e");
    g.addColorStop(0.55, "#4c3564");
    g.addColorStop(0.76, "#a44f5c");
    g.addColorStop(0.91, "#e5894f");
    g.addColorStop(1, "#f2b268");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 512);
    // Crisp twilight stars in the upper zenith sky
    const rng = seeded(104);
    for (let s = 0; s < 140; s++) {
      const sx = rng() * 1024;
      const sy = rng() * 175;
      const sr = 0.8 + rng() * 1.6;
      ctx.fillStyle = `rgba(255,248,225,${(0.35 + rng() * 0.65).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    }
    // Glowing twilight crescent moon
    ctx.fillStyle = "#fff4d2";
    ctx.beginPath(); ctx.arc(760, 118, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#1d2850";
    ctx.beginPath(); ctx.arc(768, 113, 14, 0, Math.PI * 2); ctx.fill();
    // Distant silhouetted city skyline wrapping cleanly around the horizon band (y = 205..320)
    ctx.fillStyle = "#161d34";
    ctx.fillRect(0, 290, 1024, 222);
    for (let x = 0; x < 1024; x += 26) {
      const h = 34 + rng() * 78;
      const topY = 294 - h;
      ctx.fillStyle = rng() > 0.5 ? "#171f36" : "#1e2640";
      ctx.fillRect(x, topY, 22, h + 12);
      ctx.fillStyle = "#ffd97d";
      for (let wy = topY + 8; wy < 284; wy += 11) {
        if (rng() > 0.42) ctx.fillRect(x + 4, wy, 4, 5);
        if (rng() > 0.42) ctx.fillRect(x + 13, wy, 4, 5);
      }
    }
  }, 1, 1);

  const room = new THREE.Group();
  room.name = "roof-garden-dusk";
  // Open-air cedar rooftop deck floor
  const deckFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(152, 118),
    new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.68 }),
  );
  deckFloor.rotation.x = -Math.PI / 2;
  deckFloor.receiveShadow = true;
  // Seamless spherical twilight sky dome enclosing the open-air rooftop with zero ceiling seams!
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(185, 40, 24),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  skyDome.position.set(0, -14, 0);
  room.add(deckFloor, skyDome);

  // Brick rooftop parapet walls enclosing the terrace
  const brickMat = new THREE.MeshStandardMaterial({ map: brickWallTex(10, 2), roughness: 0.85 });
  const stoneCapMat = new THREE.MeshStandardMaterial({ color: 0xc2bcb0, roughness: 0.72 });
  for (const [px, pz, w, d] of [[0, -56, 146, 3], [0, 56, 146, 3], [-72, 0, 3, 114], [72, 0, 3, 114]] as const) {
    const para = new THREE.Mesh(new THREE.BoxGeometry(w, 12, d), brickMat);
    para.position.set(px, 6, pz);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.9, d + 0.8), stoneCapMat);
    cap.position.set(px, 12.4, pz);
    room.add(para, cap);
  }

  // East & West Textured Brick Planter Terraces — match TRACK_SURFACES["roof-garden-dusk"] (x: 8..28 & -28..-8, z: 18..32)!
  const terraceBrickMat = new THREE.MeshStandardMaterial({ map: brickWallTex(4, 2), roughness: 0.82 });
  for (const [tx, tz] of [[18, 25], [-18, 25]] as const) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(19.6, 5.75, 13.6), terraceBrickMat);
    base.position.set(tx, 2.88, tz);
    base.receiveShadow = true;
    base.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(20, 0.45, 14), stoneCapMat);
    cap.position.set(tx, 5.98, tz);
    cap.receiveShadow = true;
    room.add(base, cap);
  }

  // Shimmering turquoise garden Koi Pond directly beneath the open-abyss chasm jump!
  const pondTex = canvasTex(256, 256, (ctx) => {
    ctx.fillStyle = "#187a8c";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "rgba(140,235,255,0.32)";
    ctx.lineWidth = 4;
    for (const [rx, ry, rr] of [[80, 90, 28], [180, 150, 38], [120, 190, 22]] as const) {
      ctx.beginPath(); ctx.arc(rx, ry, rr, 0, Math.PI * 2); ctx.stroke();
    }
    // Darting orange koi fish silhouettes
    ctx.fillStyle = "#ff7828";
    ctx.beginPath(); ctx.ellipse(90, 100, 18, 6, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff0d0";
    ctx.beginPath(); ctx.ellipse(165, 145, 16, 5, -0.6, 0, Math.PI * 2); ctx.fill();
  });
  const pondWater = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 20),
    new THREE.MeshStandardMaterial({ map: pondTex, roughness: 0.18, metalness: 0.15, emissive: 0x0c4252, emissiveIntensity: 0.35 }),
  );
  pondWater.rotation.x = -Math.PI / 2;
  pondWater.position.set(0, 0.14, 25);
  const pondRim = new THREE.Mesh(new THREE.BoxGeometry(18, 0.9, 22), stoneCapMat);
  pondRim.position.set(0, 0.05, 25);
  room.add(pondRim, pondWater);

  // Giant Terracotta Flower Pots with lush multi-cluster sculpted foliage & blooms
  const terraMat = new THREE.MeshStandardMaterial({ color: 0xc8613a, roughness: 0.78 });
  const leafDark = new THREE.MeshStandardMaterial({ color: 0x2d6e3e, roughness: 0.75 });
  const leafMid = new THREE.MeshStandardMaterial({ color: 0x3f8f50, roughness: 0.7 });
  const leafLight = new THREE.MeshStandardMaterial({ color: 0x5ca85a, roughness: 0.68 });
  const bloomColors = [0xff5c8a, 0xffd244, 0x9b6eff];
  for (const [idx, [px, pz, scale]] of ([[16, -38, 1.3], [-24, -40, 1.15], [56, 26, 1.35], [-56, 24, 1.25]] as const).entries()) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(3.8 * scale, 2.5 * scale, 6.2 * scale, 16), terraMat);
    pot.position.set(px, 3.1 * scale, pz);
    pot.castShadow = true;
    const potLip = new THREE.Mesh(new THREE.CylinderGeometry(4.2 * scale, 4.0 * scale, 1.0 * scale, 16), terraMat);
    potLip.position.set(px, 6.0 * scale, pz);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(3.7 * scale, 3.7 * scale, 0.3, 14), new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.95 }));
    soil.position.set(px, 6.45 * scale, pz);
    room.add(pot, potLip, soil);
    // Multi-layered botanical foliage clusters instead of a single sphere!
    for (const [ox, oy, oz, rad, mat] of [
      [0, 8.6, 0, 2.9, leafDark],
      [-1.8, 7.9, 1.2, 2.1, leafMid],
      [1.9, 8.2, -1.0, 2.2, leafMid],
      [0.4, 10.2, 1.1, 1.9, leafLight],
      [-1.2, 9.8, -1.4, 1.8, leafLight],
    ] as const) {
      const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(rad * scale, 1), mat);
      tuft.position.set(px + ox * scale, oy * scale, pz + oz * scale);
      tuft.castShadow = true;
      room.add(tuft);
    }
    const bloomMat = new THREE.MeshStandardMaterial({ color: bloomColors[idx % bloomColors.length]!, roughness: 0.48 });
    for (const [bx, by, bz] of [[1.4, 10.8, -0.8], [-1.3, 9.6, 1.5], [0.2, 11.4, 0.9]] as const) {
      const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.62 * scale, 10, 8), bloomMat);
      bloom.position.set(px + bx * scale, by * scale, pz + bz * scale);
      room.add(bloom);
    }
  }

  // Timber Garden Pergola + Glowing Warm Edison Fairy Lights arching over the 360° Pergola Loop!
  const cedarMat = new THREE.MeshStandardMaterial({ map: woodGrainTex("#6b462a", "#3e2412", 92, 2, 2), roughness: 0.72 });
  for (const [px, pz] of [[24, -18], [56, -18], [24, 12], [56, 12]] as const) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(1.6, 20, 1.6), cedarMat);
    post.position.set(px, 10, pz);
    room.add(post);
  }
  for (let z = -18; z <= 12; z += 6) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(34, 1.1, 1.1), cedarMat);
    beam.position.set(40, 20.2, z);
    room.add(beam);
  }
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff0b8, emissive: 0xffb848, emissiveIntensity: 2.2, roughness: 0.2 });
  for (let i = 0; i < 12; i++) {
    const z = -18 + i * 2.7;
    const x = 40 + Math.sin(i * 0.9) * 12;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), bulbMat);
    bulb.position.set(x, 19.2 - Math.abs(Math.sin(i * 0.5)) * 1.4, z);
    room.add(bulb);
  }

  scene.add(room);
  return createRoomAtmosphere(scene, renderer, initialMood, {
    goldenBg: 0xc8a484,
    sunsetBg: 0x453456,
    nightBg: 0x090f20,
    emissiveTargets: [bulbMat],
  });
}

function createRoomAtmosphere(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialMood: LightingMood,
  cfg: {
    readonly goldenBg: number;
    readonly sunsetBg: number;
    readonly nightBg: number;
    readonly emissiveTargets: readonly THREE.MeshStandardMaterial[];
  },
): SceneAtmosphereController {
  const hemi = new THREE.HemisphereLight(0xd8ecff, 0x7b5c42, 0.92);
  const sun = new THREE.DirectionalLight(0xffe4bc, 2.35);
  sun.position.set(-34, 54, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -66, right: 66, top: 56, bottom: -56, near: 1, far: 155 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.05;
  const fill = new THREE.DirectionalLight(0xb6dcff, 0.55);
  fill.position.set(42, 26, -34);
  const accentA = new THREE.PointLight(0xffc36e, 90, 68, 1.6);
  accentA.position.set(8, 22, -10);
  const accentB = new THREE.PointLight(0x6fd8ff, 40, 65, 1.6);
  accentB.position.set(-22, 16, 18);
  scene.add(hemi, sun, fill, accentA, accentB);

  let currentMood: LightingMood = initialMood;
  let headlightLevel = 0.22;
  let bloomLevel = 0.14;
  let bloomCut = 1.95;

  function applyMood(mood: LightingMood): void {
    currentMood = mood;
    // Switching back from night must restore the daytime reach and tint.
    accentA.color.setHex(mood === "night" ? 0xffae48 : 0xffc36e);
    accentB.color.setHex(mood === "night" ? 0x3ad8ff : 0x6fd8ff);
    accentA.distance = mood === "night" ? 42 : 68;
    accentB.distance = mood === "night" ? 42 : 65;
    if (mood === "golden") {
      scene.background = new THREE.Color(cfg.goldenBg);
      scene.fog = new THREE.Fog(cfg.goldenBg, 110, 230);
      renderer.toneMappingExposure = 1.02;
      scene.environmentIntensity = 0.7;
      hemi.color.setHex(0xd6ecff); hemi.groundColor.setHex(0x7c5c43); hemi.intensity = 0.88;
      sun.color.setHex(0xffe2b8); sun.intensity = 2.3;
      fill.color.setHex(0xb4dcff); fill.intensity = 0.5;
      accentA.intensity = 85; accentB.intensity = 24;
      for (const m of cfg.emissiveTargets) m.emissiveIntensity = 1.1;
      headlightLevel = 0.2;
      bloomLevel = 0.12;
      bloomCut = 1.98;
    } else if (mood === "sunset") {
      scene.background = new THREE.Color(cfg.sunsetBg);
      scene.fog = new THREE.Fog(cfg.sunsetBg, 92, 200);
      renderer.toneMappingExposure = 1.03;
      scene.environmentIntensity = 0.44;
      hemi.color.setHex(0xf4a889); hemi.groundColor.setHex(0x4a2f39); hemi.intensity = 0.62;
      sun.color.setHex(0xff8a40); sun.intensity = 2.4;
      fill.color.setHex(0x8864a8); fill.intensity = 0.42;
      accentA.intensity = 175; accentB.intensity = 55;
      for (const m of cfg.emissiveTargets) m.emissiveIntensity = 1.85;
      headlightLevel = 0.65;
      bloomLevel = 0.18;
      bloomCut = 1.65;
    } else {
      // Cool light across the whole road keeps all four slots visible
      // outside the headlight pool, including the far side of each loop.
      scene.background = new THREE.Color(cfg.nightBg);
      scene.fog = new THREE.Fog(cfg.nightBg, 46, 125);
      renderer.toneMappingExposure = 0.96;
      scene.environmentIntensity = 0.12;
      hemi.color.setHex(0x7296db); hemi.groundColor.setHex(0x384675); hemi.intensity = 0.44;
      sun.color.setHex(0x578bff); sun.intensity = 0.64;
      fill.color.setHex(0x8a79e4); fill.intensity = 0.32;
      accentA.intensity = 65; accentB.intensity = 60;
      for (const m of cfg.emissiveTargets) m.emissiveIntensity = 3.0;
      headlightLevel = 1.0;
      bloomLevel = 0.28;
      bloomCut = 1.32;
    }
  }

  applyMood(initialMood);
  return {
    setMood(mood) { if (mood !== currentMood) applyMood(mood); },
    headlightStrength() { return headlightLevel; },
    bloomStrength() { return bloomLevel; },
    bloomThreshold() { return bloomCut; },
    update() { /* static architectural lights; dynamic sparks live in race-vfx */ },
  };
}
