---
title: "Aether-Ops : Contrôle de Mission Agentique Observable à Double Harnais"
description: "Projet d'ingénierie IA de niveau production comparant un harnais asynchrone Python pur à LangGraph pour la météorologie spatiale et l'évaluation du risque orbital, avec OpenTelemetry, Grafana LGTM et ingénierie du chaos."
launchDate: 2026-12-08
techStack: ["Python 3.13", "Pydantic v2", "LangGraph", "OpenTelemetry", "Grafana LGTM", "Docker", "Redis", "SGP4"]
githubUrl: "https://github.com/K4yan0/Aether-Ops"
coverImage: "/portfolio/images/projects/aether-ops-cover.jpg"
---

## Aether-Ops : Concevoir des Systèmes Agentiques Tolérants aux Pannes

Les LLM sont par nature non déterministes, mais des domaines critiques comme la météorologie spatiale et l'évaluation du risque orbital exigent une reproductibilité stricte, un ancrage factuel vérifiable et un comportement maîtrisé en cas de panne. Un identifiant d'éruption solaire inventé, des éphémérides orbitales obsolètes ou une erreur de conversion d'unité peuvent transformer une décision de mission (`GO`, `CAUTION`, `NO_GO`) en risque opérationnel silencieux.

**Aether-Ops** repose sur une frontière architecturale non négociable : **la séparation stricte entre la physique déterministe et le raisonnement par LLM**. Le LLM ne propage jamais d'orbite, ne calcule aucune altitude et n'invente aucun score de risque. Tous les calculs physiques sont exécutés par des moteurs Python déterministes avant même qu'un agent ne reçoive un prompt, et **Grafana** constitue l'unique interface utilisateur aucun frontend web sur mesure n'a été construit.

```mermaid
flowchart LR
    DONKI["API NASA CCMC DONKI\n(FLR, CME, SEP, GST)"] --> ING["Couche d'Ingestion + Redis\n(Backoff 5xx & Fallback Cache)"]
    CEL["CelesTrak OMM JSON\n(IDs NORAD à 6 chiffres)"] --> ING
    ING --> SGP4["Moteur Orbital SGP4\n(TEME -> WGS84, Seuil Stale >72h)"]
    ING --> RISK["Moteur de Risque Spatial\n(DeterministicRiskEvidence)"]
    SGP4 --> RISK
    RISK --> HARNESS["Double Harnais Agentique\n(CustomOrchestrator | LangGraphOrchestrator)"]
    HARNESS --> OTEL["SDK OpenTelemetry\n+ OTel Collector"]
    OTEL --> PROM["Prometheus\n(Métriques Basse Cardinalité)"]
    OTEL --> TEMPO["Grafana Tempo\n(Traces Distribuées)"]
    OTEL --> LOKI["Grafana Loki\n(Logs JSON Structurés)"]
    PROM --> GRAF["Grafana\n(3 Dashboards Provisionnés)"]
    TEMPO --> GRAF
    LOKI --> GRAF
```

---

### Cœur Déterministe & Ingestion Temps Réel

La fiabilité d'un système agentique commence aux frontières d'ingestion. Aether-Ops consomme deux flux spatiaux externes (`src/ingestion/`) :

* **NASA DONKI (API CCMC sans clé) :** Interroge `https://ccmc.gsfc.nasa.gov/DONKI-API/get/{FLR|CME|SEP|GST}` pour les éruptions solaires (`FLR`), éjections de masse coronale (`CME`), particules énergétiques solaires (`SEP`) et tempêtes géomagnétiques (`GST`). Les réponses sont validées avec Pydantic v2, mises en cache dans Redis (TTL `900s`) avec repli transparent si Redis est indisponible, et protégées par un backoff exponentiel sur erreurs `5xx` et transport.
* **CelesTrak OMM JSON :** Récupère les éléments orbitaux OMM (`gp.php?CATNR=<id>&FORMAT=json`) en supportant les identifiants NORAD à 5 chiffres (ex. ISS `25544`) et à 6 chiffres, avec un cache Redis de `7200s` aligné sur le cycle de mise à jour de 2 heures.

Les données brutes alimentent ensuite deux moteurs déterministes (`src/engines/`) :

1. **Propagateur SGP4 (`src/engines/orbital.py`) :** Initialise `sgp4.api.Satrec` depuis les champs OMM, propage les vecteurs d'état TEME, convertit les coordonnées TEME via le temps sidéral (GMST) vers la géodésie WGS84 (latitude, longitude, altitude en km) et positionne `is_stale = True` dès que l'époque dépasse `72.0` heures.
2. **Moteur de Risque Spatial (`src/engines/risk_engine.py`) :** Classe le régime orbital (`LEO`, `MEO`, `GEO`, `HEO`) et corrèle de manière déterministe les aléas DONKI traînée atmosphérique liée à l'indice Kp en LEO, charge électrostatique en MEO/GEO, risque de *Single Event Upset* (SEU) sous flux SEP à haute inclinaison ou haute altitude, et coupures radio HF dues aux éruptions solaires. Il produit `DeterministicRiskEvidence`, incluant la liste canonique `active_event_ids` servant de référence anti-hallucination.

---

### Architecture du Harnais Agentique (Analyse Détaillée)

Appeler un LLM directement puis espérer un JSON valide est trop fragile en production. Le harnais Aether-Ops (`src/agents/` et `src/harness/`) encadre l'inférence par des garde-fous explicites de concurrence, de validation, de budget et de dégradation :

* **3 Agents Spécialisés :** `run_solar_analyst` et `run_orbital_analyst` s'exécutent en parallèle via `asyncio.gather` et retournent des modèles `AgentReport` typés. Leurs synthèses ainsi que `DeterministicRiskEvidence` alimentent `run_flight_director`, qui produit un `MissionAssessment` strict (`risk_level`, `evidence`, `confidence`, `recommendation`, `rationale`) avec support explicite de `INSUFFICIENT_DATA` lorsque les éphémérides sont obsolètes ou les dépendances indisponibles.
* **Pipeline d'Évaluation à 3 Couches (`src/harness/evaluator.py`) :**
  1. **Couche 1 (Déterministe) :** Validation stricte du schéma Pydantic v2 (après nettoyage défensif d'éventuelles balises Markdown).
  2. **Couche 2 (Déterministe) :** Contrôle zéro-hallucination vérifiant que chaque identifiant cité dans `assessment.evidence` figure bien dans `DeterministicRiskEvidence.active_event_ids`. Tout identifiant fabriqué alimente `unsupported_claims` et **court-circuite la Couche 3** pour économiser le budget de tokens.
  3. **Couche 3 (LLM-as-a-Judge) :** Évaluation sémantique indépendante (`0.0–1.0`) par rapport à `DeterministicRiskEvidence`, avec échec sous le seuil configuré (`0.7`).
* **Contrôles de Tolérance aux Pannes :** Chaque appel d'agent ou d'évaluateur est borné par `asyncio.wait_for` (`--timeout`, `60.0s` par défaut), comptabilisé par `BudgetedLLMClient` (`max_llm_calls` et suivi cumulatif de `TokenUsage`, y compris sur les tentatives échouées et le juge), et réessayé jusqu'à `3` tentatives avec réinjection exacte des erreurs de validation dans `run_flight_director`. En cas de dépassement de délai, de budget épuisé, de panne HTTP persistante ou d'échec des 3 tentatives, le système bascule proprement sur `INSUFFICIENT_DATA` (`degraded=True`).

```mermaid
flowchart TD
    IN["MissionInput\n(OrbitalState + DonkiEvents + DeterministicRiskEvidence)"] --> SPEC["Analystes Concurrents (asyncio.gather + wait_for)\nSolar Analyst || Orbital Analyst"]
    SPEC -- "Timeout / BudgetExhausted / HTTPError" --> DEG["Repli vers INSUFFICIENT_DATA\n(degraded=True)"]
    SPEC -- "Rapports Valides" --> FD["Flight Director (wait_for)\nProduit MissionAssessment"]
    FD -- "ValidationError & attempt < 3" --> FB["Réinjection de l'erreur dans validation_feedback"]
    FB --> FD
    FD -- "Timeout / Budget / Max Retries" --> DEG
    FD -- "JSON Valide" --> L1["Couche 1 : Schéma Pydantic\n+ Couche 2 : Contrôle active_event_ids"]
    L1 -- "Échec (Court-circuit Couche 3)" --> RETRY{"attempt < 3 ?"}
    L1 -- "Succès" --> L3["Couche 3 : LLM-as-a-Judge\n(Fidélité sémantique 0.0 - 1.0)"]
    L3 -- "Score < Seuil" --> RETRY
    RETRY -- "Oui (Réinjection des erreurs)" --> FD
    RETRY -- "Non" --> DEG
    L3 -- "Succès" --> OK["MissionResult\n(Décision vérifiée & Télémétrie)"]
```

---

### Expérimentation Double-Harnais : Python Pur vs LangGraph

Plutôt que d'adopter un framework par défaut, Aether-Ops implémente exactement la même machine à états deux fois derrière l'interface `BaseOrchestrator` (`--orchestrator custom|langgraph`) afin de mesurer objectivement l'apport et le coût réel du framework :

* **`CustomOrchestrator` (`src/harness/orchestrator_custom.py`) :** Machine à états `asyncio` en Python pur (~180 lignes) avec boucle bornée, `asyncio.gather` et `asyncio.wait_for`.
* **`LangGraphOrchestrator` (`src/harness/orchestrator_langgraph.py`) :** Équivalent `StateGraph` (`TypedDict` `MissionGraphState` reliant `specialists`, `flight_director`, `evaluator` et `degrade` via des arêtes conditionnelles).

**Isolation Stricte du Framework :** `src/agents/` et `src/harness/evaluator.py` ne contiennent **aucun import `langgraph`** garanti en continu par un test AST dans `tests/test_phase2b.py`. Les deux orchestrateurs enveloppent exactement les mêmes fonctions async pures et partagent `BudgetedLLMClient`. Pour garantir un benchmark équitable, `LangGraphOrchestrator` compile son `StateGraph` une seule fois dans `__init__` et injecte le `BudgetedLLMClient` de chaque mission via `RunnableConfig` (`configurable`).

---

### Observabilité, LLMOps & Hygiène de Cardinalité

La pile d'observabilité tourne sous `docker-compose.yml` avec **OpenTelemetry Collector Contrib**, **Prometheus**, **Grafana Tempo**, **Grafana Loki**, **Grafana** et **Redis** (sans Mimir).

* **Garde-fou de Cardinalité :** Les identifiants à haute cardinalité (`mission_id`, `trace_id`, `event_id`) ne sont **jamais** ajoutés aux métriques Prometheus. `sanitize_metric_labels()` dans `src/telemetry.py` applique une liste blanche stricte (`orchestrator`, `agent`, `execution_mode`, `status`, `recommendation`, `token_type`) afin que la comparaison `orchestrator="custom|langgraph"` ne provoque jamais d'explosion de séries temporelles.
* **Corrélation Traces & Logs :** Les identifiants `mission_id` et `norad_cat_id` vivent dans les spans Tempo (`mission.run`, `agent.solar_analyst`, `agent.orbital_analyst`, `agent.flight_director`, `agent.evaluator`), tandis que `JsonLogFormatter` injecte `trace_id`, `span_id` et `mission_id` dans les logs JSON envoyés à Loki.
* **Grafana Auto-Provisionné (`grafana/provisioning/`) :** Sources de données Prometheus, Tempo (`tracesToLogsV2` -> Loki) et Loki (`derivedFields` -> Tempo) préconfigurées avec 3 tableaux de bord : **Mission Control**, **Agentic Operations** et **Reliability & LLMOps**.

![Aether-Ops Grafana Agentic Operations Dashboard](/portfolio/images/projects/aether-ops-grafana-ops.png)

![Tempo Distributed Trace Comparison: Custom vs LangGraph](/portfolio/images/projects/aether-ops-tempo-traces.png)

---

### Ingénierie du Chaos & Résultats du Benchmark Live

Chaque scénario de panne est vérifié hors ligne sur les deux orchestrateurs `[CustomOrchestrator, LangGraphOrchestrator]` dans `tests/chaos_suite.py` :

1. **Panne API NASA 503 :** DONKI renvoie HTTP `503` -> vérifie le backoff exponentiel (`[0.5s, 1.0s]`) et le repli transparent sur le cache Redis en cas de panne totale.
2. **Éléments Orbitaux Obsolètes (`> 72h`) :** Injection d'un OMM âgé de 96h -> vérifie `is_stale_ephemeris=True` et une recommandation `INSUFFICIENT_DATA`.
3. **JSON Malformé & ID Halluciné :** Injection d'un JSON cassé puis d'un identifiant NASA fictif -> vérifie la réessai borné Pydantic, le rejet déterministe en Couche 2 (avec `0` appel au juge Couche 3 sur échec) et la récupération ou dégradation propre.
4. **Tempête Solaire Extrême Synthétique X20 (`SIMULATION`) :** Injection d'une éruption X20.0, CME à 2200 km/s, événement SEP et tempête Kp `9.0` -> vérifie l'escalade `SEVERE` / `NO_GO` étiquetée `SIMULATION` sans contaminer `REAL_DATA`.

#### Benchmark Live (`aether-ops benchmark` sur Données NASA Figées en `REPLAY`)

Les instantanés sauvegardés sous `.aether_replays/` sont rejoués à l'identique en mode `REPLAY` sur les deux harnais (`mission-25544` avec `gemini-3.5-flash-lite`) :

| Orchestrateur | Latence (ms) | Retries | Appels LLM | Tokens (In / Out) | Coût (USD) | Dégradé | Score Éval | Recommandation |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`custom`** | `9250.13` | `0` | `4` | `4846/1342` | `$0.015321` | `False` | `1.00` | `CAUTION` |
| **`langgraph`** | `11695.14` | `0` | `4` | `4782/1289` | `$0.014907` | `False` | `1.00` | `CAUTION` |

**Enseignement Technique :** Une fois la compilation du graphe déplacée dans `__init__` et l'état par exécution transmis via `RunnableConfig`, les deux harnais atteignent une parité comportementale complète (même topologie de spans, `0` retry, score de fidélité `1.00` et décision `CAUTION`), la latence totale étant dominée par l'inférence LLM plutôt que par l'orchestrateur. Un harnais `asyncio` en Python pur reste plus léger et direct à déboguer pour des pipelines bornés, tandis que `LangGraph` se justifie dès qu'un workflow exige de la persistance d'état durable (*checkpointing*), du *time-travel* ou des interruptions *human-in-the-loop*.

---

### Rigueur d'Ingénierie

Développé avec **Python 3.13** (`uv`), **`mypy` en mode strict**, **`ruff`** (incluant les règles de sécurité `S`), **47 tests unitaires et de chaos entièrement mockés** (plus un test d'intégration `@pytest.mark.live` optionnel) et une **CI GitHub Actions** vérifiant lint, typage strict et tests hors ligne à chaque push.
