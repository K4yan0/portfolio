---
title: "Corridor : Planificateur de Routes Drone 4D & Déconfliction Guerre Électronique"
description: "Développé lors du European Defense Tech Hackathon (EDTH) Paris 2026 : un planificateur de trajectoires 4D (espace + temps) combinant algorithme SIPP, propagation RF sur relief 3D, vues tactiques WebSocket temps réel et intégration native ATAK sans plugin."
date: 2026-11-22
location: "Paris, France"
event: "European Defense Tech Hackathon (EDTH)"
duration: "Sprint Week-end (20–22 nov.)"
role: "Ingénieur Propagation RF, Terrain 3D & Full-Stack"
techStack: ["Python 3.12", "FastAPI / WebSockets", "NumPy / SIPP 4D", "React 19", "TypeScript", "MapLibre GL", "RF ITU-R P.526", "Copernicus DEM", "OpenTAKServer / CoT"]
githubUrl: "https://github.com/Yoann-CORGNET/corridor"
liveUrl: "https://corridor-blue.vercel.app/"
hostLogos:
  - src: "/portfolio/images/hackatons/EDTH-Logo.png"
    alt: "European Defense Tech Hub (EDTH)"
---

## Le Cadre du Défi : 48h pour résoudre le fratricide électromagnétique

Organisé à Paris du **20 au 22 novembre 2026**, le [European Defense Tech Hackathon (EDTH)](https://events.eurodefense.tech/paris-2026) a réuni plus de 200 ingénieurs, chercheurs et développeurs européens autour des défis technologiques de défense actuels : lutte anti-drones, suivi de cibles multi-capteurs et résilience en environnement fortement brouillé.

Aux côtés de **Yoann Corgnet**, **Ulysse Oval** et **Théotime Mamou** (voir le [retour d'expérience de Yoann](https://fr.linkedin.com/posts/yoann-corgnet_edth-defensetech-activity-7531386469182054401-Qtjx)), notre équipe de 4 s'est attaquée à un problème critique remonté directement du terrain : **nos propres brouilleurs coupent nos propres drones.**

**Contrainte stratégique :** Un logiciel tactique échoue sur le terrain s'il impose un énième écran isolé aux opérateurs ou s'il ignore la physique radio réelle. Notre objectif : concevoir une solution **100 % logicielle, fondée sur la physique RF**, dotée de garde-fous stricts, de vues filtrées par rôle et d'une compatibilité native avec **ATAK** (*Android Team Awareness Kit*) via le protocole Cursor on Target (CoT), sans aucun plugin à installer.

---

## 1. Le Constat : Guerre Électronique amie vs Drones amis

Sur le front ukrainien comme dans tout espace aérien contesté, les unités de Guerre Électronique (GE / EW) déploient des brouilleurs amis pour protéger les troupes contre les drones ennemis. Mais les ondes ne font pas le tri sur les bandes partagées (`2,4 GHz`, `5,8 GHz`).

* **Des détours coûteux en batterie :** Les pilotes contournent largement les bulles de brouillage amies dès la préparation de mission, consommant une part critique de leur réserve énergétique et prolongeant l'exposition aux menaces sol-air.
* **Une coordination humaine fragile :** Pour traverser en ligne droite, les pilotes négocient des coupures temporaires par radio ou groupes de discussion (*« coupez J3 de 14h15 à 14h30 »*). Les messages se perdent, les horaires dérapent et certains brouilleurs restent parfois éteints après le passage—laissant l'unité amie exposée.
* **Des routes figées face à un front mouvant :** Une trajectoire calculée avant le décollage devient obsolète dès qu'un radar ennemi apparaît, qu'un relais tombe ou que le drone prend du retard.

**La problématique du Hackathon :** Comment synchroniser des **trajectoires 4D (espace 3D + temps)** directement avec le **calendrier de coupures des brouilleurs amis**, tout en garantissant des marges de sécurité inviolables et une diffusion sur les terminaux tactiques déjà utilisés sur le terrain ?

---

## 2. La Solution : Corridor — Planification 4D synchronisée sur le calendrier GE

**Corridor** est un moteur de planification de trajectoires tenant compte du temps et du spectre électromagnétique. Plutôt que de figer les brouilleurs amis comme des zones interdites permanentes, Corridor intègre leurs fenêtres de coupure planifiées, calcule les empreintes réelles **Rapport Brouillage/Signal ($J/S$)** sur le relief 3D et cale le franchissement dans des créneaux validés.

### Boucle de Planification 4D & Confirmation de Coupure

```mermaid
stateDiagram-v2
    [*] --> Planifie

    state "Planification Pré-Vol (SIPP 4D)" as Planifie {
        [*] --> CalculBaseline: Brouilleurs amis actifs (Détour Sûr)
        CalculBaseline --> CalculChoix: Évaluation des coupures GE prévues
        CalculChoix --> AttenteValidation: Pilote choisit Rapide / 1 Coupure
        CalculChoix --> DetourValide: Pilote choisit Détour Sûr
        AttenteValidation --> Approuve: Commandement / GE confirme (ACK)
        AttenteValidation --> PlanB_Expire: Refus ou délai 2 min dépassé
        PlanB_Expire --> RouteEvitement: on_timeout = avoid
        PlanB_Expire --> RouteDirecte: on_timeout = cross (Consigne perte de lien)
    }

    Approuve --> EnVol: Lancement Mission
    DetourValide --> EnVol: Lancement Mission
    RouteEvitement --> EnVol: Lancement Mission
    RouteDirecte --> EnVol: Lancement Mission

    state "Boucle de Sécurité en Vol (Tick 0,5 s)" as EnVol {
        [*] --> Suivi: Contrôle position + liaison J/S
        Suivi --> ReplanSecours: Nouvelle menace / coupure annulée / retard
        ReplanSecours --> CelluleFuite: Dégagement vers cellule libre (escape_cell)
        CelluleFuite --> Suivi: Reprise sur route de repli sûre
        Suivi --> BrouilleurRallume: Sortie de zone + bulle GE restaurée
    }

    BrouilleurRallume --> Arrive: Sur Objectif
    Arrive --> [*]
```

### Vues Tactiques Filtrées par Rôle & Intégration ATAK sans Plugin

Plusieurs missions partagent simultanément les mêmes brouilleurs et menaces. Le serveur applique un **filtrage d'audience strict côté backend** (`adapters/ws/audience.py`) afin que chaque profil ne reçoive que ses informations utiles :

| Rôle | Besoin Opérationnel | Interface & Visibilité |
| :--- | :--- | :--- |
| **Commandement (`CMD`)** | Disposer d'une situation tactique unifiée et arbitrer les demandes de coupure GE. | Carte web complète : toutes les missions, empreintes nominales, menaces ennemies, relais et validation / refus des coupures. |
| **Pilote Drone (`PILOT-*`)** | Voler en maintenant la liaison C2/vidéo, économiser la batterie et connaître sa fenêtre exacte de passage. | Voit uniquement sa mission, ses menaces concernées, ses options (`fastest`, `one_cut`, `safe`) et la consigne horodatée (*entrer après `14:12:30`, sortir avant `14:19:00`*). |
| **Opérateur GE (`EW-*`)** | Maintenir la protection de son unité tout en sachant quel drone ami traverse et quand. | Voit ses propres brouilleurs, leurs coupures, les fenêtres de traversée et reçoit les alertes `"cut now"` / `"restart now"`. |
| **Équipes Terrain (`ATAK`)** | Aucun écran supplémentaire ni application Android propriétaire à installer. | Connecté à **OpenTAKServer (`1.8.3`)** via **Cursor on Target (CoT)** natif sur TCP `8088` : polygones rouges de brouillage, couloirs bleus, position du drone et validation `ACK` via GeoChat. |

### Règles de Sécurité Non Négociables

1. **La protection GE prime toujours :** Corridor ne coupe ni n'allume jamais un brouilleur de manière autonome. Le drone s'adapte au calendrier GE et l'heure de rallumage n'est jamais décalée pour un drone en retard.
2. **Aucun vol sur coupure non confirmée :** Une route reposant sur une coupure `scheduled` reste au statut `preview` et est bloquée au lancement tant que le Commandement/GE ne l'a pas confirmée.
3. **Les marges vivent dans les masques :** Chaque fenêtre de coupure est réduite en amont du pathfinding—entrée $\ge 30\text{ s}$ après l'extinction et sortie $\ge 60\text{ s}$ avant le rallumage—rendant la route **sûre par construction**.
4. **Repli automatique & consigne perte de lien :** Toutes les `0,5 s`, le moteur vérifie la trajectoire restante. En cas d'aléa (retard, menace ajoutée, coupure annulée), le drone dégage vers la cellule libre la plus proche (`escape_cell`) et bascule sur une route `fallback` sans coupure.

---

## 3. Architecture Technique & Contrats de Données

Corridor repose sur une **architecture hexagonale légère**, conçue pour le déterminisme, le cloisonnement métier et une exécution sans verrous :

```mermaid
flowchart LR
    subgraph UI["Clients Tactiques"]
        WEB["Interface Web\nReact 19 · TypeScript · Mantine 9\nMapLibre GL 6 (Relief 3D + Heatmaps)"]
        ATAK["ATAK (Android)\nGeoChat & Formes CoT Natives"]
    end

    subgraph CORE["Backend Corridor (Python 3.12 · FastAPI)"]
        WS["Hub WebSocket & Filtre d'Audience\nContrat ws.schema.json"]
        ENGINE["Engine (Propriétaire unique d'état)\nWorldState · SimClock · Tick 0,5 s"]
        PLANNER["Worker SIPP 4D\nProcessPoolExecutor · Masques NumPy · Lissage"]
        RF["Moteur Propagation RF & 3D\nApollonius 2D · DEM + OSM · ITU-R P.526"]
        TAK["Client TAK (corridor.tak)\nEncodeur CoT u-d-f · TCP 8088"]
    end

    subgraph INFRA["Relais Tactique"]
        OTS["OpenTAKServer 1.8.3\nStack Docker"]
    end

    WEB <-->|"/ws + /api/heatmap"| WS
    WS <-->|"Commandes / Événements"| ENGINE
    ENGINE <-->|"Processus Dédié (Contrôle de révision)"| PLANNER
    PLANNER --- RF
    ENGINE -.->|"Prochaine étape : adapters/tak"| TAK
    TAK <-->|"CoT TCP 8088"| OTS
    OTS <--> ATAK
```

* **Isolation stricte du domaine :** `domain/` n'importe rien de `engine/` ni de `adapters/`. Le contrat `schema/ws.schema.json` est généré automatiquement depuis Pydantic v2 et vérifié en CI pour empêcher toute dérive entre le backend Python et le frontend TypeScript.
* **Planification hors boucle asyncio :** La recherche 4D prenant `~0,3 à 2,0 s` en Python/NumPy pur, elle s'exécute dans un worker `ProcessPoolExecutor` isolé (en mode `spawn` pour éviter le GIL et les conflits de signaux uvicorn), avec numéros de révision écartant instantanément tout calcul périmé.

---

## 4. Plongée Technique & Mes Contributions (`K4yan0`)

Durant ce sprint, mes contributions se sont concentrées sur le **moteur de propagation RF & relief 3D**, l'**interface tactique des équipes GE au sol**, la **gestion des consignes de repli**, la **visualisation cartographique** et la **fiabilisation pour la démo jury** :

### A. Des cercles naïfs à la physique RF 3D & diffraction ITU-R P.526
Une zone de brouillage n'est pas un disque fixe : elle dépend du rapport entre la puissance du brouilleur ($P_j / d_j^2$) et celle de la liaison pilote ($P_s / d_s^2$)—formant en 2D des **cercles d'Apollonius** (et des lobes en étoile pour les antennes directionnelles).

J'ai développé le **Moteur de Propagation RF & Terrain 3D** (`zones3d.py`, `terrain.py`, `rf/coverage.py`, `heatmap.py`) afin d'intégrer l'environnement physique réel :
* **Modèles numériques d'élévation (Copernicus GLO-30) & Bâti OSM :** Intégration de tuiles DEM (~30 m) combinées aux **empreintes de bâtiments OpenStreetMap** (par ex. `31 395` bâtiments extrudés sur le scénario Hong Kong, ainsi que Munich, Annecy et New York) sur quatre niveaux de vol (`30 m`, `60 m`, `120 m`, `250 m`).
* **Double modèle d'altitude conservateur :** Chaque cellule calcule une altitude `high` (point haut du voisinage pour le franchissement d'obstacles) et une altitude `low` (point bas pour le masquage RF, afin qu'un relief ne crée jamais une zone d'ombre fictive).
* **Diffraction sur arête unique (ITU-R P.526) :** Calcul du profil de perte entre chaque émetteur et chaque cellule avec courbure terrestre ($k = 4/3$), couplé aux **antennes relais amies** et au contrôle de sensibilité minimale du récepteur (`-100 dBm`, `link_lost`).
* **Heatmaps continues MapLibre & sonde RF :** Remplacement des couches de points par des polygones/tuiles PNG lissées à fort zoom (sûr, vigilance `< 6 dB`, interdit, radar, hors portée), complétées par une sonde RF au survol et un ombrage 3D du relief (*hillshade*).

### B. Écran Tactique Équipe GE & Consignes Perte de Lien
* **Vue Opérateur GE au Sol :** Développement de l'interface permettant aux équipes brouilleurs de visualiser les créneaux de passage, de valider une coupure ou d'opposer un refus tactique lorsqu'une unité sous couverture ne peut être découverte.
* **Consigne de repli en perte de lien (`LostLinkAction`) :** Intégration des politiques `on_timeout` (`avoid` vs `cross`) directement dans les plans transmis aux pilotes pour lever toute ambiguïté si une demande de coupure expire avant le décollage.

### C. Scénarios Minutés Jury & Qualité Logicielle
* **Scénarios de démo (`Passage A` & `Passage B`) :** Conception des scénarios déterministes en horloge accélérée $\times 20$ (`demo_passage_a.json`, `demo_passage_b.json`) et rédaction du script minuté (`docs/demo_script.md`) démontrant en direct l'évitement dynamique et les gains de traversée 4D.
* **Robustesse & SonarCloud :** Résolution des alertes SonarCloud (accessibilité, complexité cyclomatique, typage strict `mypy`, formatage `Ruff` et contrôleurs `AbortController` sur les sondes RF).

---

## 5. Impact Opérationnel : Résultats des Passages de Démo Jury

Mesures relevées en direct sur l'horloge accélérée ($\times 20$) en comparant le contournement de référence (**Passage A**) au franchissement synchronisé sur une coupure de 8 minutes de `J3` (**Passage B**) :

| Métrique Opérationnelle | Passage A (Contournement Sûr) | Passage B (Franchissement Synchronisé) | Gain Tactique |
| :--- | :--- | :--- | :--- |
| **Distance totale parcourue** | `9,7 km` | `5,4 km` | **-44 % de distance** |
| **Durée du vol** | `646 s` (`10 min 46 s`) | `533 s` (`8 min 54 s`) | **-17 % de temps (`-1 min 53 s`)** |
| **Batterie consommée** | `35,9 %` | `29,6 %` | **+6,3 % de réserve utile préservée** |
| **Exposition aux menaces sol** | Prolongée (`10 min`) | Réduite (`5 min`) | **Vulnérabilité cinétique minimisée** |
| **Garantie protection GE amie** | Brouilleur actif en continu | Coupure stricte `8 min` + rallumage auto | **Fratricide électromagnétique évité** |

---

## 6. Périmètre Actuel & Feuille de Route Opérationnelle

* **Ce qui tourne aujourd'hui :** Modèle physique $J/S$ 2D/3D complet, planification SIPP 4D + lissage géométrique, cycle de confirmation des coupures, vols simulés avec injection de menaces en vol et dégagement `escape_cell`, contrat WebSocket typé, interface web 3 rôles sous MapLibre, et client `corridor-tak` autonome validé sur OpenTAKServer `1.8.3` (incluant la correction d'une *race condition* RabbitMQ grâce à un délai `CONNECT_SETTLE_S` de `1 s`).
* **Prochaines étapes vers le déploiement terrain :**
  1. **Brancher `adapters/tak` sur l'`Engine` :** Relier directement le client CoT aux événements du moteur et traduire les `ACK` du GeoChat ATAK en commandes `ConfirmCut`.
  2. **Export Station Sol (MAVLink / QGroundControl) :** Exporter les points de passage 4D horodatés directement vers l'autopilote au lieu de simuler le vol.
  3. **Masquage relief des radars & déconfliction multi-drones :** Étendre la diffraction terrain aux disques radar et déconflictualiser plusieurs drones empruntant la même fenêtre de coupure.

---

## 7. Enseignements Clés

* **La physique et le temps surpassent les cercles statiques :** Modéliser le rapport $J/S$, la diffraction 3D et des intervalles temporels sûrs ouvre des couloirs que des zones d'exclusion naïves jugent infranchissables—économisant 44 % de distance et 17 % de temps de vol.
* **S'intégrer dans les outils déjà en main :** Parler nativement **Cursor on Target (CoT)** vers **ATAK** évite toute formation lourde ou matériel supplémentaire sur le terrain.
* **Une architecture propre accélère même un hackathon :** Garder `domain/` pur et verrouiller un contrat JSON Schema généré a permis à quatre ingénieurs d'avancer en parallèle sur la RF, le solveur 4D, TAK et MapLibre en 48h sans friction d'intégration.
