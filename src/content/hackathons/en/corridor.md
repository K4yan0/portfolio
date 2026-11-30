---
title: "Corridor: 4D Drone Route Planner & Synchronized Electronic Warfare Deconfliction"
description: "Built during the European Defense Tech Hackathon (EDTH) Paris 2026: a 4D (space + time) drone route planner combining Safe Interval Path Planning (SIPP), 3D terrain & RF diffraction physics, live WebSocket tactical views, and zero-plugin ATAK integration."
date: 2026-11-22
location: "Paris, France"
event: "European Defense Tech Hackathon (EDTH)"
duration: "Weekend Sprint (Nov 20–22)"
role: "RF Propagation, 3D Terrain & Full-Stack Engineer"
techStack: ["Python 3.12", "FastAPI / WebSockets", "NumPy / SIPP 4D", "React 19", "TypeScript", "MapLibre GL", "ITU-R P.526 RF", "Copernicus DEM", "OpenTAKServer / CoT"]
githubUrl: "https://github.com/Yoann-CORGNET/corridor"
liveUrl: "https://corridor-blue.vercel.app/"
hostLogos:
  - src: "/portfolio/images/hackatons/EDTH-Logo.png"
    alt: "European Defense Tech Hub (EDTH)"
---

## The Challenge: 48 Hours to Solve Electromagnetic Fratricide

Held in Paris from **November 20 to 22, 2026**, the [European Defense Tech Hackathon (EDTH)](https://events.eurodefense.tech/paris-2026) brought together over 200 engineers, researchers, and builders from across Europe around frontline defense challenges—from countering hostile UAVs to operating resilient systems in heavily contested electromagnetic environments.

Together with **Yoann Corgnet**, **Ulysse Oval**, and **Théotime Mamou** (see Yoann's [project recap](https://fr.linkedin.com/posts/yoann-corgnet_edth-defensetech-activity-7531386469182054401-Qtjx)), our 4-person squad tackled a critical operational blind spot reported directly from modern drone warfare: **our own jammers are cutting off our own drones.**

**Strategic Constraint:** Defense software fails in the field when it forces operators to manage another isolated dashboard or ignores real radio-frequency physics. We set out to build a **software-only, physics-grounded 4D route planner** with strict safety invariants, role-filtered tactical views, and native compatibility with **ATAK** (*Android Team Awareness Kit*) via Cursor on Target (CoT)—with zero client plugins required.

---

## 1. The Problem: Friendly Electronic Warfare vs. Friendly Drones

On the Ukrainian frontline and in contested tactical airspaces, friendly Electronic Warfare (EW) units deploy jammers to protect ground troops against enemy FPV and reconnaissance drones. However, electromagnetic energy does not distinguish friend from foe on shared frequency bands (`2.4 GHz`, `5.8 GHz`).

* **Long, battery-draining detours:** Drone pilots plan routes around friendly jamming bubbles before takeoff, burning critical battery reserve and exposing the aircraft longer to kinetic or radar threats.
* **Fragile human coordination:** When a direct crossing is required, pilots negotiate temporary jammer shutdowns over radio or group chats (*"cut J3 from 14:15 to 14:30"*). Messages get lost, timings drift, and jammers are occasionally forgotten switched off afterward—leaving ground units unprotected.
* **Static planning vs. dynamic airspace:** Pre-flight routes become obsolete the moment an enemy radar appears, a relay antenna goes offline, or a drone falls behind schedule.

**The Core Question:** How do we synchronize **4D drone trajectories (3D space + time)** directly with the **friendly EW cut schedule**, enforce hard safety margins, and push live updates to the exact tactical screens operators already use?

---

## 2. The Solution: Corridor — 4D Route Planning Synchronized with EW Schedules

**Corridor** is a time-aware route planning and tactical deconfliction engine. Instead of treating friendly jammers as permanent circular bans, Corridor ingests their planned shutdown windows (*cuts*), computes exact **Jamming-to-Signal ($J/S$)** footprints across 3D terrain, and times each drone crossing inside validated safety margins.

### 4D Planning & Cut-Confirmation Loop

```mermaid
stateDiagram-v2
    [*] --> Planned

    state "Pre-Flight Planning (SIPP 4D)" as Planned {
        [*] --> ComputeBaseline: All friendly jammers ON (Safe Detour)
        ComputeBaseline --> ComputeChoices: Evaluate scheduled EW cuts
        ComputeChoices --> AwaitingConfirm: Pilot selects Fastest / One-Cut
        ComputeChoices --> SafeAccepted: Pilot selects Safe Detour
        AwaitingConfirm --> Approved: Command / EW confirms cut (ACK)
        AwaitingConfirm --> PlanB_Timeout: Refused or 2-min deadline missed
        PlanB_Timeout --> AvoidRoute: on_timeout = avoid
        PlanB_Timeout --> CrossRoute: on_timeout = cross (Lost-Link Failsafe)
    }

    Approved --> InFlight: Mission Launch
    SafeAccepted --> InFlight: Mission Launch
    AvoidRoute --> InFlight: Mission Launch
    CrossRoute --> InFlight: Mission Launch

    state "In-Flight Safety Loop (0.5 s Tick)" as InFlight {
        [*] --> Monitoring: Track drone + J/S link status
        Monitoring --> ReplanFallback: New threat / cut cancelled / drone late
        ReplanFallback --> EscapeCell: Escape to nearest free cell
        EscapeCell --> Monitoring: Continue on safe fallback route
        Monitoring --> JammerRestarted: Drone exits + EW bubble restored
    }

    JammerRestarted --> Arrived: On Target
    Arrived --> [*]
```

### Role-Filtered Tactical Views & Zero-Plugin ATAK Integration

Multiple missions share the same airspace and jammers simultaneously. The backend enforces **strict server-side audience filtering** (`adapters/ws/audience.py`) so each operator receives only what their role permits:

| Role | Operational Need | Interface & Visibility |
| :--- | :--- | :--- |
| **Command (`CMD`)** | Maintain a unified tactical picture and arbitrate EW shutdown requests. | Full web tactical map: all missions, nominal jammer footprints, enemy threats, relays, and cut confirmation / refusal controls. |
| **Drone Pilot (`PILOT-*`)** | Fly a route that preserves C2/video links, saves battery, and shows exact crossing times. | Sees only own mission, concerned threats/jammers, route choices (`fastest`, `one_cut`, `safe`), and timed crossing instructions (*enter after `14:12:30`, exit before `14:19:00`*). |
| **EW Operator (`EW-*`)** | Keep ground units protected while knowing exactly when friendly drones cross. | Sees own jammers, scheduled cuts, crossing mission windows, and automated `"cut now"` / `"restart now"` alerts. |
| **Field Operators (`ATAK`)** | Zero extra screen or custom Android plugin to install in the field. | Connects to **OpenTAKServer (`1.8.3`)** via native **Cursor on Target (CoT)** over TCP `8088`—receiving red jammer polygons, blue corridors, drone markers, and GeoChat `ACK` workflows. |

### Non-Negotiable Safety Invariants

1. **EW Protection Has Priority:** Corridor never autonomously shuts down a jammer. The drone adapts to the EW schedule, and jammer restart times never shift even if a drone is delayed.
2. **No Flight on Unconfirmed Cuts:** A route using a `scheduled` (unconfirmed) cut stays in `preview` status and is blocked from launch until confirmed by Command/EW.
3. **Margins Live in the Masks:** Every cut window is shrunk upfront before pathfinding—entering $\ge 30\text{ s}$ after shutdown and exiting $\ge 60\text{ s}$ before restart—making routes **safe by construction**.
4. **Automatic Fallback & Lost-Link Consigne:** Every `0.5 s` tick verifies the remaining flight path against live threats, delays, and relay state. If the route is compromised, the engine escapes to the nearest clear `escape_cell` and computes a cut-free `fallback` route.

---

## 3. Technical Architecture & Data Contracts

Corridor follows a **lightweight hexagonal architecture** designed for deterministic behavior, clean boundaries, and zero-lock concurrency:

```mermaid
flowchart LR
    subgraph UI["Tactical Clients"]
        WEB["Web Front End\nReact 19 · TypeScript · Mantine 9\nMapLibre GL 6 (3D Terrain + Heatmaps)"]
        ATAK["ATAK (Android)\nNative GeoChat & CoT Shapes"]
    end

    subgraph CORE["Corridor Backend (Python 3.12 · FastAPI)"]
        WS["WebSocket Hub & Audience Filter\nws.schema.json Contract"]
        ENGINE["Engine (Single State Owner)\nWorldState · SimClock · 0.5 s Safety Tick"]
        PLANNER["4D SIPP Worker\nProcessPoolExecutor · NumPy Masks · Smooth"]
        RF["RF & 3D Propagation Engine\nApollonius 2D · DEM + OSM · ITU-R P.526"]
        TAK["TAK Client (corridor.tak)\nCoT u-d-f Encoder · TCP 8088"]
    end

    subgraph INFRA["Tactical Relay"]
        OTS["OpenTAKServer 1.8.3\nDocker Stack"]
    end

    WEB <-->|"/ws + /api/heatmap"| WS
    WS <-->|"Commands / Events"| ENGINE
    ENGINE <-->|"Spawned Process (Revision-Checked)"| PLANNER
    PLANNER --- RF
    ENGINE -.->|"Next: adapters/tak"| TAK
    TAK <-->|"CoT TCP 8088"| OTS
    OTS <--> ATAK
```

* **Pure Domain Isolation:** `domain/` has zero imports from `engine/` or `adapters/`. `schema/ws.schema.json` is auto-generated from Pydantic v2 models and enforced in CI so the React/TypeScript frontend never drifts from the Python backend.
* **Off-Event-Loop Planning:** Because 4D SIPP search in 3D takes `~0.3–2.0 s` in pure Python/NumPy, plans run inside a spawned `ProcessPoolExecutor` worker (avoiding Python's GIL and signal-handler inheritance bugs), tagged with per-mission revision IDs to drop stale results immediately.

---

## 4. Engineering Deep Dive & My Contributions (`K4yan0`)

During the sprint, my contributions focused on **3D RF propagation & terrain modeling**, **tactical EW/failsafe workflows**, **interactive map visualization**, and **demo & code quality engineering**:

### A. From Naive Circles to 3D Terrain & ITU-R P.526 RF Physics
A jamming zone is not a fixed circle around an antenna: it depends on the ratio between jammer power ($P_j / d_j^2$) and the pilot's control link ($P_s / d_s^2$)—which in 2D forms **Circles of Apollonius** (and star-shaped sectors for directional antennas with sidelobe attenuation).

I engineered the **3D Terrain & RF Propagation Engine** (`zones3d.py`, `terrain.py`, `rf/coverage.py`, `heatmap.py`) to capture real-world urban and mountainous masking:
* **Copernicus GLO-30 DEM & OSM Buildings:** Integrated ~30 m elevation datasets alongside **OpenStreetMap building footprints** (e.g., `31,395` raised buildings in the Hong Kong scenario, plus Munich, Annecy, and New York datasets) across four flight levels (`30 m`, `60 m`, `120 m`, `250 m`).
* **Conservative Dual-Ground Cell Model:** Each grid cell tracks `high` ground (max elevation across neighbors for obstacle clearance) and `low` ground (min elevation for terrain masking so hills/buildings never create false shadow safety).
* **ITU-R P.526 Knife-Edge Diffraction:** Computes path-loss profiles per emitter and flight level with $4/3$ Earth bulge, combined with friendly **relay antennas** and a `-100 dBm` pilot noise-floor check (`link_lost`).
* **Continuous MapLibre Heatmaps & Noise-Floor Probe:** Replaced coarse point layers with smooth high-zoom continuous polygon/PNG heatmap cells (safe, caution within `6 dB`, denied, radar, out-of-reach) plus a live cursor RF probe and 3D hillshade relief.

### B. Ground Team EW Tactical Screen & Lost-Link Failsafe Delivery
* **EW Operator Tactical Screen:** Built the ground team interface enabling EW operators to inspect overlapping drone crossing windows, validate scheduled shutdowns, or refuse requests when tactical fire/protection constraints forbid a cut.
* **Lost-Link Failsafe Consigne (`LostLinkAction`):** Added explicit `on_timeout` failsafe policies (`avoid` vs. `cross`) attached to route plans so pilots know beforehand whether an unanswered cut request triggers an automatic detour or a straight-line crossing under lost-link risk.

### C. Scripted Jury Demo & Code Quality Hardening
* **Timed Demo Scenarios (`Passage A` & `Passage B`):** Authored the two deterministic $\times 20$ accelerated-clock scenarios (`demo_passage_a.json`, `demo_passage_b.json`) and synchronized cut timings in `docs/demo_script.md` to prove both mid-flight threat resilience and 4D fuel/time gains live on stage.
* **Production Hygiene Under Sprint Pressure:** Resolved SonarCloud static analysis findings (accessibility, cyclomatic complexity, strict `mypy` typing, Ruff formatting, and `AbortController` guards on live RF probes).

---

## 5. Operational Impact: Jury Demo Benchmarks

Measured directly on the live $\times 20$ accelerated scenarios comparing a standard detour (**Passage A**) against a synchronized 8-minute EW cut window on `J3` (**Passage B**):

| Operational Metric | Passage A (Safe Detour) | Passage B (Synchronized Crossing) | Tactical Gain |
| :--- | :--- | :--- | :--- |
| **Total Distance Flown** | `9.7 km` | `5.4 km` | **-44% distance** |
| **Flight Duration** | `646 s` (`10 min 46 s`) | `533 s` (`8 min 54 s`) | **-17% time (`-1 min 53 s`)** |
| **Battery Consumed** | `35.9%` | `29.6%` | **+6.3% usable reserve saved** |
| **Ground Threat Exposure** | Prolonged (`10 min`) | Minimized (`5 min`) | **Reduced kinetic vulnerability** |
| **Friendly EW Protection** | Continuously ON | Exact `8 min` cut + auto-restart | **Zero electromagnetic fratricide** |

---

## 6. Current Scope & Field Readiness Roadmap

* **What runs today:** Full 2D/3D $J/S$ physics, SIPP 4D pathfinding + string-pulling smoothing, cut scheduling/confirmation loops, simulated flights with live threat injection and `escape_cell` fallbacks, WebSocket schema contract, 3-role MapLibre web UI, and standalone `corridor-tak` CoT broadcasting to OpenTAKServer `1.8.3` (including fixing an OTS RabbitMQ queue-binding race condition via a `1 s` `CONNECT_SETTLE_S` delay).
* **Next steps toward deployment:**
  1. **Wire `adapters/tak` into `Engine`:** Connect the working CoT client directly to engine events and translate ATAK GeoChat `ACK` replies into `ConfirmCut` commands.
  2. **Ground Control Station Export:** Export timed 4D waypoints directly to **QGroundControl / Mission Planner** (`MAVLink`) instead of simulating flight telemetry.
  3. **Terrain-Masked Radars & Multi-Drone Deconfliction:** Apply line-of-sight terrain masking to radar discs and deconflict multiple concurrent UAVs sharing the same crossing window.

---

## 7. Key Takeaways

* **Physics + time beats static polygons:** Modelling real $J/S$ ratios, 3D diffraction, and time-sliced SIPP masks unlocks routes that naive circular buffers declare impossible—saving up to 44% distance and 17% flight time.
* **Integrate into the operator's existing stack:** Speaking native **Cursor on Target (CoT)** to **ATAK** eliminates retraining and hardware bloat on the ground.
* **Clean boundaries accelerate hackathons:** Keeping `domain/` pure and enforcing a generated JSON Schema contract allowed four engineers to parallelize RF physics, 4D planning, TAK networking, and React/MapLibre visualization over a single weekend without integration gridlock.
