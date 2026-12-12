<div align="center">

<p><sub>THE HOUSEHOLD GRAND PRIX</sub></p>

# Slots Racing

**Small cars. Big race.**

A browser racer with the spirit of a living-room console classic.<br>
Four lanes, seven household circuits and twenty cars to race and unlock.

[The game](#a-room-becomes-a-racetrack) · [Get started](#take-the-grid) · [Controls](#at-your-fingertips) · [Under the hood](#under-the-hood)

![Club 07 on the garage turntable with the Dining Loop GP selected](docs/screenshots/garage.jpg)

<sub>DINING LOOP GP · ORIGINAL CARS & CIRCUITS · BUILT WITH TYPESCRIPT & THREE.JS</sub>

</div>

## A room becomes a racetrack

Sunlight across the floorboards. A bridge beneath the dining table. A row of tiny cars waiting for the lights.

**Slots Racing** turns an ordinary room into a miniature grand prix. Pick a car, find your lane, and decide how much speed you can carry into the next corner. The presentation takes its cues from the PS2 era: readable silhouettes, warm interiors, bold menus, and an arcade HUD that keeps the race in view.

![A live race on Dining Loop GP, with the circuit map, standings and driving HUD](docs/screenshots/racing.jpg)

### Pick your kind of race

- **Arcade** lets you pick a track, one to three rivals, their difficulty and a one-, three- or five-lap race. Choose Club for equal item odds or Party for more help catching up.
- **Cup** starts at 3V. Win championships to unlock the 6V and 9V tiers and special editions.
- **Time trial** gives you a clear track to chase medal times and a ghost of your personal best.
- **Versus** lets you create a private room, share its code and race with up to four drivers. Spectators can watch.

### Meet four of the twenty cars

| Club 07 | Hammer 22 | Vector 64 | Prism 91 |
| :---: | :---: | :---: | :---: |
| ![Scarlet and cream Club 07](public/assets/cards/r2-car-club.png) | ![Amber and charcoal Hammer 22](public/assets/cards/r2-car-muscle.png) | ![Cyan and white Vector 64](public/assets/cards/r2-car-prototype.png) | ![Violet and lime Prism 91](public/assets/cards/r2-car-gt.png) |
| Balanced acceleration and braking | Highest speed; a heavier touch | Fast acceleration and lane changes | Strong brakes and quick GT pace |

## Take the grid

You’ll need **Node.js 22.12+**, **Bun 1.3.14+**, and a browser with **WebGL2**. The models and circuit are included; Blender is only needed to rebuild assets.

```sh
git clone https://github.com/Abdirrahman/slots.git
cd slots
bun install --frozen-lockfile
```

Start the race server in one terminal:

```sh
bun run server
```

Start the client in another:

```sh
bun run dev
```

Open **[localhost:5173](http://localhost:5173)** and select **Start race**. The development client forwards `/ws` to the race server on port `3000`.

For a production build, run `bun run build`, then `bun run server` and open **[localhost:3000](http://localhost:3000)**. The server serves `dist/` and the WebSocket endpoint together. Both solo and multiplayer races use the server; static hosting alone does not run the game.

## At your fingertips

Manual throttle is the default. Hold the gas when the countdown reaches **1**. Lift before tight turns and brake if the warning turns red. Stay on the gas through loops and across gaps. Choose **Assist** in the garage for automatic throttle and braking.

Draft behind another car, then switch lanes when the slingshot meter fills. Tap toward a rival running alongside you to barge. On touchscreens, hold Gas with one thumb and use the arrows with the other.

| Action | Keyboard | Gamepad |
| :--- | :--- | :--- |
| Throttle | `W` / `↑` | Right trigger |
| Brake | `S` / `↓` | Left trigger |
| Switch one lane | `A` / `D` or `←` / `→` | Left stick, D-pad or bumpers |
| Use the highlighted item | `Space` | A |
| Jump | `Shift` / `J` | B |
| Shield | `Q` | X |
| Rail Zap | `X` | Y |
| Boost / Mine / Barge | `B` / `E` / `F` | — |
| Cycle Arcade, Bumper, Bonnet and Wide views | `C` | — |
| Cycle lighting | `L` | — |
| Race menu or resume | `Esc` | Start |

In the garage, use D-pad up/down to change modes and left/right to pick a car. The bumpers change tracks. Press X to toggle assist and A to start. Press Y for Race Options, then use up/down to select a setting and left/right to change it. Press B to return. In race menus, move with the D-pad, press A to select and B to go back.

Solo races pause when the window loses focus. Multiplayer races stay live.

Sound starts after an interaction. Settings include volume and mute controls; reduced-motion preferences are respected.

## Under the hood

The browser draws the world; the server decides the race. A deterministic lane-based simulation handles progress, grip, items, contact, and finishing order. Client presentation smooths movement and predicts lane changes while staying connected to that authority.

Three.js supplies the 3D scene, reflections, shadows, and restrained bloom. Web Audio synthesizes the motor, road noise, race cues, and music. Original Blender assets supply the cars and room; procedural materials add the grain, wear, and small details that make the circuit feel at home.

| Where | What you’ll find |
| :--- | :--- |
| [`src/`](src/) | Race simulation, room server, network protocol, rendering, UI, and audio |
| [`test/`](test/) | Unit and WebSocket integration tests |
| [`public/assets/`](public/assets/) | Game-ready models, circuit, and garage cards |
| [`blender/`](blender/) | Editable scenes, generation scripts, and asset validation |
| [`docs/`](docs/) | Game design, architecture decisions, research, and screenshots |

```sh
bun run typecheck
bun test
bun run build
```

The current suite contains **277 passing tests**, including real WebSocket integration checks. See the [game design](docs/game-design.md), [asset manifest](docs/ASSET_MANIFEST.md), and [asset pipeline](blender/README.md) for the details.

---

<div align="center">
<sub>FOUR LANES. ONE FINISH LINE.</sub><br>
<strong>See you on the dining-room floor.</strong>
</div>

## Dependency security

Dependabot checks dependencies and GitHub Actions weekly. The dependency checks workflow also runs `bun audit`, the available frontend checks, and a production build daily and on pull requests. This covers transitive packages in `bun.lock`, which GitHub's dependency graph does not parse.
