---
title: "Aether-Ops: Observable Dual-Harness Agentic Mission Control"
description: "Production-grade AI engineering project comparing a custom pure-Python async harness against LangGraph for space weather & orbital risk assessment, with OpenTelemetry, Grafana LGTM, and chaos engineering."
launchDate: 2026-12-08
techStack: ["Python 3.13", "Pydantic v2", "LangGraph", "OpenTelemetry", "Grafana LGTM", "Docker", "Redis", "SGP4"]
githubUrl: "https://github.com/K4yan0/Aether-Ops"
coverImage: "/portfolio/images/projects/aether-ops-cover.jpg"
---

## Aether-Ops: Engineering Fault-Tolerant Agentic Systems

Large Language Models are inherently non-deterministic, yet operational domains such as space weather intelligence and orbital risk assessment demand strict reproducibility, evidence grounding, and predictable failure behavior. A single fabricated solar flare ID, stale orbital ephemeris, or unverified unit conversion can turn a mission decision (`GO`, `CAUTION`, `NO_GO`) into a silent operational hazard.

**Aether-Ops** was built around one non-negotiable architectural boundary: **strict separation between deterministic physics/math and LLM reasoning**. The LLM never propagates orbits, calculates altitudes, or invents risk scores. Every physical computation happens in deterministic Python engines before an agent ever sees a prompt, and **Grafana** serves as the sole operational UI no custom web frontend was built.

```mermaid
flowchart LR
    DONKI["NASA CCMC DONKI API\n(FLR, CME, SEP, GST)"] --> ING["Ingestion Layer + Redis\n(5xx Backoff & Cache Fallback)"]
    CEL["CelesTrak OMM JSON\n(6-digit NORAD IDs)"] --> ING
    ING --> SGP4["SGP4 Orbital Engine\n(TEME -> WGS84, >72h Stale Check)"]
    ING --> RISK["Space Weather Risk Engine\n(DeterministicRiskEvidence)"]
    SGP4 --> RISK
    RISK --> HARNESS["Dual Agentic Harness\n(CustomOrchestrator | LangGraphOrchestrator)"]
    HARNESS --> OTEL["OpenTelemetry SDK\n+ OTel Collector"]
    OTEL --> PROM["Prometheus\n(Low-Cardinality Metrics)"]
    OTEL --> TEMPO["Grafana Tempo\n(Distributed Traces)"]
    OTEL --> LOKI["Grafana Loki\n(Structured JSON Logs)"]
    PROM --> GRAF["Grafana\n(3 Provisioned Dashboards)"]
    TEMPO --> GRAF
    LOKI --> GRAF
```

---

### Deterministic Core & Real-Time Telemetry Ingestion

Reliable agentic systems start with reliable trust boundaries at ingestion. Aether-Ops consumes two external space-domain feeds (`src/ingestion/`):

* **NASA DONKI (CCMC Keyless API):** Queries `https://ccmc.gsfc.nasa.gov/DONKI-API/get/{FLR|CME|SEP|GST}` for solar flares (`FLR`), coronal mass ejections (`CME`), solar energetic particles (`SEP`), and geomagnetic storms (`GST`). Requests are validated into Pydantic v2 models, cached in Redis (`900s` TTL) with graceful fallback when Redis is offline, and protected by exponential backoff on `5xx` and transport errors.
* **CelesTrak OMM JSON:** Fetches Orbital Mean-Elements Messages (`gp.php?CATNR=<id>&FORMAT=json`) supporting both 5-digit (e.g., ISS `25544`) and 6-digit NORAD catalog IDs, cached in Redis for `7200s` to respect the 2-hour GP update cycle.

Raw telemetry then flows into two deterministic engines (`src/engines/`):

1. **SGP4 Propagator (`src/engines/orbital.py`):** Initializes `sgp4.api.Satrec` via OMM fields, propagates TEME state vectors, converts TEME coordinates through GMST to WGS84 geodetic latitude, longitude, and altitude (km), and flags `is_stale = True` whenever the element epoch age exceeds `72.0` hours.
2. **Space Weather Risk Engine (`src/engines/risk_engine.py`):** Classifies the spacecraft regime (`LEO`, `MEO`, `GEO`, `HEO`) and correlates active DONKI hazards deterministically such as Kp storm atmospheric drag in LEO, geomagnetic charging in MEO/GEO, SEP single-event upset exposure at high inclination or high altitude, and flare-driven HF radio blackouts. It outputs `DeterministicRiskEvidence`, including the canonical `active_event_ids` list used downstream to catch LLM hallucinations.

---

### The Agentic Harness Architecture (Deep Dive)

Prompting an LLM directly and parsing its output is fragile in production. The Aether-Ops harness (`src/agents/` and `src/harness/`) wraps reasoning in explicit concurrency, validation, budget, and degradation controls:

* **3 Domain Agents:** `run_solar_analyst` and `run_orbital_analyst` execute concurrently via `asyncio.gather`, producing structured `AgentReport` models. Their findings alongside `DeterministicRiskEvidence` feed into `run_flight_director`, which outputs a strict `MissionAssessment` (`risk_level`, `evidence`, `confidence`, `recommendation`, `rationale`) with explicit support for `INSUFFICIENT_DATA` when ephemeris is stale or upstream calls fail.
* **3-Layer Evaluation Pipeline (`src/harness/evaluator.py`):**
  1. **Layer 1 (Deterministic):** Strict Pydantic v2 schema validation (after defensively stripping outer Markdown fences).
  2. **Layer 2 (Deterministic):** Zero-hallucination verification confirming that every event ID cited in `assessment.evidence` exists in `DeterministicRiskEvidence.active_event_ids`. Any fabricated ID populates `unsupported_claims` and **short-circuits Layer 3** to avoid wasting tokens on an already invalid response.
  3. **Layer 3 (LLM-as-a-Judge):** Independent semantic fidelity scoring (`0.0–1.0`) against `DeterministicRiskEvidence`, failing if the score falls below the configured threshold (`0.7`).
* **Fault-Tolerance Controls:** Every agent and evaluator call is bounded by `asyncio.wait_for` (`--timeout`, default `60.0s`), tracked by `BudgetedLLMClient` (`max_llm_calls` and cumulative `TokenUsage` across retries and judge calls), and retried up to `3` attempts with exact validation/evidence errors injected back into `run_flight_director`. Exhausted retries, timeouts, upstream HTTP outages, or exhausted budgets degrade cleanly to `INSUFFICIENT_DATA` (`degraded=True`).

```mermaid
flowchart TD
    IN["MissionInput\n(OrbitalState + DonkiEvents + DeterministicRiskEvidence)"] --> SPEC["Concurrent Analysts (asyncio.gather + wait_for)\nSolar Analyst || Orbital Analyst"]
    SPEC -- "Timeout / BudgetExhausted / HTTPError" --> DEG["Degrade to INSUFFICIENT_DATA\n(degraded=True)"]
    SPEC -- "Reports OK" --> FD["Flight Director (wait_for)\nProduces MissionAssessment"]
    FD -- "ValidationError & attempt < 3" --> FB["Inject Schema Error into validation_feedback"]
    FB --> FD
    FD -- "Timeout / Budget / Max Retries" --> DEG
    FD -- "Valid JSON" --> L1["Layer 1: Pydantic Schema\n+ Layer 2: active_event_ids Check"]
    L1 -- "Fail (Short-Circuit Layer 3)" --> RETRY{"attempt < 3?"}
    L1 -- "Pass" --> L3["Layer 3: LLM-as-a-Judge\n(Semantic Fidelity 0.0 - 1.0)"]
    L3 -- "Score < Threshold" --> RETRY
    RETRY -- "Yes (Inject Errors)" --> FD
    RETRY -- "No" --> DEG
    L3 -- "Pass" --> OK["MissionResult\n(Verified Assessment & Telemetry)"]
```

---

### Dual-Orchestrator Experiment: Custom Python vs. LangGraph

Instead of committing blindly to an agent framework, Aether-Ops implements the exact same state machine twice behind a shared `BaseOrchestrator` interface (`--orchestrator custom|langgraph`):

* **`CustomOrchestrator` (`src/harness/orchestrator_custom.py`):** A ~180-line pure Python `asyncio` state machine with explicit `for` loops, `asyncio.gather`, and `asyncio.wait_for`.
* **`LangGraphOrchestrator` (`src/harness/orchestrator_langgraph.py`):** An equivalent `StateGraph` (`MissionGraphState` `TypedDict` with `specialists`, `flight_director`, `evaluator`, and `degrade` nodes plus conditional edges).

**Strict Framework Isolation:** Both `src/agents/` and `src/harness/evaluator.py` contain **zero `langgraph` imports** enforced continuously by an AST-parsing unit test in `tests/test_phase2b.py`. Both orchestrators wrap the exact same pure async functions and share `BudgetedLLMClient`. To ensure fair benchmarking, `LangGraphOrchestrator` compiles its `StateGraph` once in `__init__` and injects each mission's `BudgetedLLMClient` via LangGraph's `RunnableConfig` (`configurable`).

---

### Observability, LLMOps & Cardinality Hygiene

The observability stack runs via `docker-compose.yml` using **OpenTelemetry Collector Contrib**, **Prometheus**, **Grafana Tempo**, **Grafana Loki**, **Grafana**, and **Redis** (deliberately omitting Mimir).

* **Cardinality Guardrail:** High-cardinality identifiers (`mission_id`, `trace_id`, `event_id`) are **never** attached to Prometheus metrics. `sanitize_metric_labels()` in `src/telemetry.py` enforces an explicit allowlist (`orchestrator`, `agent`, `execution_mode`, `status`, `recommendation`, `token_type`) so side-by-side `orchestrator="custom|langgraph"` comparisons never cause time-series explosion.
* **Trace & Log Correlation:** Full `mission_id` and `norad_cat_id` context live inside Tempo spans (`mission.run`, `agent.solar_analyst`, `agent.orbital_analyst`, `agent.flight_director`, `agent.evaluator`), while `JsonLogFormatter` injects active `trace_id`, `span_id`, and `mission_id` into structured logs sent to Loki.
* **Auto-Provisioned Grafana (`grafana/provisioning/`):** Ships with Prometheus, Tempo (`tracesToLogsV2` -> Loki), and Loki (`derivedFields` -> Tempo) datasources plus three dashboards: **Mission Control**, **Agentic Operations**, and **Reliability & LLMOps**.

![Aether-Ops Grafana Agentic Operations Dashboard](/portfolio/images/projects/aether-ops-grafana-ops.png)

![Tempo Distributed Trace Comparison: Custom vs LangGraph](/portfolio/images/projects/aether-ops-tempo-traces.png)

---

### Chaos Engineering & Live Benchmark Results

Every failure mode is verified offline across both `[CustomOrchestrator, LangGraphOrchestrator]` in `tests/chaos_suite.py`:

1. **NASA API 503 Outage:** DONKI returns HTTP `503` -> verifies exponential backoff (`[0.5s, 1.0s]`) and seamless fallback to cached Redis payloads during a total outage.
2. **Stale Orbital Elements (`> 72h`):** Injects a 96-hour-old OMM epoch -> verifies `is_stale_ephemeris=True` and an `INSUFFICIENT_DATA` recommendation.
3. **Malformed JSON & Hallucinated Event ID:** Injects broken JSON followed by a fabricated event ID -> verifies bounded Pydantic retry, deterministic Layer 2 rejection (with `0` Layer 3 judge calls on failure), and either recovery or clean degradation.
4. **Synthetic X20 Extreme Solar Storm (`SIMULATION`):** Injects an X20.0 flare, 2200 km/s CME, active SEP, and Kp `9.0` GST -> verifies `SEVERE` risk escalation and `NO_GO` recommendation tagged strictly as `SIMULATION` without polluting `REAL_DATA`.

#### Live Benchmark (`aether-ops benchmark` on Frozen `REPLAY` NASA Data)

Frozen real-data snapshots saved under `.aether_replays/` can be replayed identically across both harnesses in `REPLAY` mode (`mission-25544` using `gemini-3.5-flash-lite`):

| Orchestrator | Latency (ms) | Retries | LLM Calls | Tokens (In / Out) | Cost (USD) | Degraded | Eval Score | Recommendation |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`custom`** | `9250.13` | `0` | `4` | `4846/1342` | `$0.015321` | `False` | `1.00` | `CAUTION` |
| **`langgraph`** | `11695.14` | `0` | `4` | `4782/1289` | `$0.014907` | `False` | `1.00` | `CAUTION` |

**Engineering Takeaway:** Once graph compilation is hoisted into `__init__` and per-run state is passed via `RunnableConfig`, both harnesses achieve complete behavioral parity (identical span topology, `0` retries, `1.00` judge fidelity, and `CAUTION` assessment), with end-to-end latency dominated by external LLM inference rather than orchestration overhead. A pure Python `asyncio` state machine is leaner and easier to debug for bounded single-mission pipelines, while `LangGraph` becomes justified when workflows require durable checkpointing, time-travel replay across long-running pauses, or human-in-the-loop interrupts.

---

### Engineering Rigor

Built with **Python 3.13** (`uv`), **strict `mypy`**, **`ruff`** (including `S` security rules), **47 mocked unit and chaos tests** (plus an opt-in `@pytest.mark.live` integration test), and **GitHub Actions CI** running lint, strict type checking, and offline test verification on every push.
