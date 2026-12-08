---
title: "Un moteur de triage ternaire basé sur la XAI et conscient de l'incertitude pour la détection d'exoplanètes"
description: "Un moteur de triage CNN 1D ternaire calibré pour les courbes de lumière TESS sur un secteur unique, validé par consensus XAI pré-softmax, ablation causale et Monte Carlo Dropout."
pubDate: 2026-08-27
tags: ["IA Explicable", "Astrophysique", "Machine Learning", "TESS", "Calibration de modèle"]
coverImage: "/portfolio/images/exoplanets/TESS.jpg"
coverCredit: "Vue d'artiste du satellite TESS. NASA"
---

> **Plateforme d'ingénierie interactive :** Explorez l'application web en direct, le visualiseur Grad-CAM 1D et l'architecture du pipeline dans la [Présentation du projet Exoplanet ML](/portfolio/fr/projects/exoplanet-ml).
>
> **Recherche associée :** Pour une étude empirique du prétraitement statistique et du décalage de représentation sur ce même modèle figé et ce même jeu de test, consultez [Quand la mise à l'échelle robuste devient un décalage de représentation (Z-Score vs MAD)](/portfolio/fr/blog/mad).

*🔗 Code source : [github.com/K4yan0/exoplanet-detection-ml](https://github.com/K4yan0/exoplanet-detection-ml)*

## 1. Résumé
Les recherches classiques de transits par *Box-Least Squares* (BLS) confondent fréquemment les transits planétaires avec des faux positifs astrophysiques, notamment les Binaires à Éclipses (EB), dont les éclipses primaires peuvent imiter des creux planétaires profonds. Cette étude présente un moteur de triage ternaire automatisé fondé sur un Réseau de Neurones Convolutif (CNN) 1D entraîné à classer des courbes de lumière TESS SPOC sur secteur unique, repliées en phase, selon trois régimes mutuellement exclusifs : **Noise (0)** (bruit), **Planet (1)** (planète) et **Eclipsing Binary (2)** (binaire à éclipses).

Entraîné sur un jeu de données aligné en phase et exempt de fuite de données comprenant **890 courbes de lumière sur secteur unique (590 TIC uniques)** réparties via un partitionnement ternaire groupé par TIC, le modèle atteint **74.81% d'exactitude (accuracy)** et un **ROC-AUC OvR pondéré de 0.8944** sur le jeu de test strictement isolé ($N = 135$, 90 TIC), avec une hiérarchie de performance astrophysique attendue (**F1 EB = 0.8312**, **F1 Noise = 0.7788**, **F1 Planet = 0.6250**). Un *Temperature Scaling* en sortie ($T = 1.3986$, ajusté exclusivement sur les logits pré-softmax de `val_cal`) réduit l'erreur de calibration attendue (ECE) sur le jeu de test de **7.64% à 5.28%**, tandis que le Monte Carlo Dropout à 50 passes (`np.std`) sépare les prédictions correctes (**0.0534**) des prédictions erronées (**0.0679**). Enfin, un consensus unifié d'IA Explicable (XAI) pré-softmax sur l'ensemble des 45 planètes du jeu de test révèle une forte concordance spatiale entre les Gradients Intégrés et SHAP ($r = 0.8701$), et une ablation contrefactuelle systématique sur l'ensemble des 32 EB du jeu de test correctement classées, sous remplissage `zero` et `gaussian_mad`, démontre une **double dissociation** entre les caractéristiques d'éclipse primaire (bascules vers `Noise`) et les caractéristiques hors éclipse (bascules vers `Planet`).

## 2. Méthodologie d'acquisition et de prétraitement des données
Le pipeline d'inférence en production (`src/core/astronomy.py`) et le générateur de jeu de données (`src/pipeline/build_ternary_dataset.py`) récupèrent les courbes de lumière du *Simple Prerelease Object Catalog* (SPOC) de TESS via `lightkurve` depuis l'archive NASA MAST (avec mise en cache FITS locale lors de la génération du jeu de données) selon le **contrat de prétraitement figé `TERNARY_V1`** :

1. **Ingestion sur secteur unique et filtrage des flux corrompus :** Exactement **1 secteur SPOC** (`sectors_used = 1`) est traité par cible. Les courbes de lumière comptant moins de 200 points valides après `remove_nans()` ou présentant un flux médian non positif ($\text{median}(\text{flux}) \le 0$) sont écartées avant la détendance afin d'éviter une inversion de flux lors de la normalisation.
2. **Détendance polynomiale de Savitzky-Golay :** La variabilité stellaire basse fréquence (par exemple la modulation par taches stellaires en rotation) est atténuée à l'aide de `flatten(window_length=101)` de `lightkurve` — un **filtre polynomial de Savitzky-Golay** (`window_length=101`), plutôt qu'une spline — afin de préserver les morphologies étroites des transits tout en aplatissant les lignes de base stellaires lentes.
3. **Périodogramme BLS et repliement en phase :** Lors de l'inférence en direct, `to_periodogram(method='bls')` évalue une **grille discrète de 100 000 points** (`20 000` points de grille de période $\times$ `5` durées d'essai de `0.02` à `0.20` jour, `frequency_factor=500`) sur `[1.0, max_period]` jours, où `max_period = max(10.0, min(time_span / 2, 60.0))`. Sur un secteur unique TESS standard d'environ 27 jours, cela borne la période explorable à **~13.5 jours**. Lors de la génération du jeu de données supervisé, les planètes confirmées et les EB sont repliées à leur période orbitale et à leur époque BTJD de catalogue, tandis que les courbes synthétiques `Noise (0)` sont produites en repliant les courbes de lumière planétaires à une période désaccordée (`1.345 * period`) et à une époque décalée d'une demi-période (`epoch + 0.5 * period`).
4. **Rééchantillonnage uniforme en 2 000 bins :** Chaque courbe repliée en phase est discrétisée en **2 000 bins de phase** (`bins=2000`), avec interpolation linéaire bidirectionnelle pour les bins vides ou `NaN` (et rééchantillonnage linéaire vers 2 000 bins en inférence si `lightkurve` supprime des bins de bord vides).
5. **Normalisation Z-score par échantillon (sans écrêtage) :** Aucune suppression de valeurs aberrantes (`outlier_removal = false`) et aucun écrêtage asymétrique ne sont appliqués. Chaque courbe de 2 000 points est standardisée indépendamment via $z = (x - \mu) / (\sigma + 10^{-8})$. En inférence MAST en direct (`src/core/inference.py`), un garde-fou heuristique en aval (`np.max(X_scaled) > 10.0`) signale les éruptions stellaires extrêmes non écrêtées pour inspection manuelle.

```mermaid
flowchart LR
    A["1 secteur SPOC"] --> B["Filtre : median > 0 et len >= 200"]
    B --> C["Savitzky-Golay (101)"]
    C --> D["Grille BLS (100k pts)"]
    D --> E["Discrétisation de phase (2 000 bins)"]
    E --> F["Z-Score par échantillon"]
    F --> G["CNN 1D (16 -> 32 -> 64)"]
    G --> H["Logits / T = 1.3986"]
    H --> I["MC-Dropout (50 passes) + Consensus XAI"]
```

![Courbe de lumière brute vs détendancée](/portfolio/images/exoplanets/raw_vs_detrended.png)
*Figure 1 : Prétraitement reproductible TESS sur secteur unique (`TIC 261136679`, 1 secteur SPOC, cohorte v2 figée) comparant le flux PDCSAP/SAP brut (en haut) et la détendance polynomiale de Savitzky-Golay (`window_length=101`, en bas).*

## 3. Constitution du jeu de données, correction de l'époque BTJD et partitionnement sans fuite
### Architecture et protocole d'entraînement
Pour distinguer les transits planétaires des Binaires à Éclipses et du bruit replié sans recourir à des seuils morphologiques conçus manuellement, nous entraînons un CNN 1D (`src/pipeline/train_model.py`) prenant des entrées de forme `(2000, 1)` :
- Trois blocs convolutifs séquentiels : `Conv1D(16, kernel_size=5, relu)` $\rightarrow$ `MaxPooling1D(2)`, `Conv1D(32, 5, relu)` $\rightarrow$ `MaxPooling1D(2)`, et `Conv1D(64, 5, relu)` $\rightarrow$ `MaxPooling1D(2)`.
- Tête de classification : `Flatten()` $\rightarrow$ `Dense(64, relu)` $\rightarrow$ `Dropout(0.3)` $\rightarrow$ `Dense(3, softmax)`.
- Optimisation : `adam` avec `sparse_categorical_crossentropy` et `EarlyStopping(monitor='val_loss', patience=5, restore_best_weights=True)` suivi exclusivement sur la partition de validation-calibration (`val_cal`).

### Résolution du bug de décalage d'époque BTJD
**Observation :** Lors de la constitution du jeu de données, nous avons identifié une incohérence de système de coordonnées dans l'acquisition des cibles EB (`src/pipeline/fetch_eb_targets.py`). Le catalogue de Binaires à Éclipses TESS de Villanova sur VizieR (`J/ApJS/258/16`) fournit déjà les époques d'éclipse primaire (`BJD0`) en **BTJD** (~1324–1610), alors que le script d'acquisition historique soustrayait `2457000.0` sans condition, produisant des époques négatives et décalant les éclipses primaires des EB hors du centre de phase.
**Résultat :** Conditionner la conversion (`epoch - 2457000.0` uniquement lorsque `epoch > 2400000.0`) a fait passer la fraction empirique des minima de flux EB (`argmin`) centrés dans la fenêtre de phase `[900, 1100]` de **8.1% à 68.6%**, garantissant un alignement de phase cohérent sur l'ensemble du jeu de données de **890 courbes** (`data/tess_ml_arrays/tess_dataset_ternary.npz`, **590 TIC uniques** : `0_noise` : 300, `1_planet` : 300, `2_eb` : 290).

### Partitionnement ternaire groupé par TIC
Parce que chaque étoile à planète confirmée génère à la fois une courbe `Planet (1)` et une courbe `Noise (0)` à période altérée partageant le même `tic_id` et la même réalisation de bruit stellaire, un partitionnement aléatoire naïf ferait fuiter des signatures de bruit propres à l'étoile entre l'entraînement et l'évaluation. Nous imposons un recouvrement nul des TIC à l'aide de `StratifiedGroupKFold(n_splits=20, shuffle=True, random_state=42)` groupé par `tic_id` et figé dans `docs/manifests/dataset_splits_v2.json` :

| Partition | Plis (Folds) | Courbes ($N$) | TIC uniques | Noise (0) | Planet (1) | EB (2) | Rôle |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **`train`** | 14 (~70%) | 620 | 410 | 210 | 210 | 200 | Poids du modèle et arrière-plan SHAP |
| **`val_cal`** | 3 (~15%) | 135 | 90 | 45 | 45 | 45 | Arrêt précoce et *Temperature Scaling* |
| **`test`** | 3 (~15%) | 135 | 90 | 45 | 45 | 45 | Évaluation strictement isolée |

## 4. Performances sur le jeu de test, calibration et incertitude épistémique
### Performances sur le jeu de test isolé (`test`, $N=135$, 90 TIC)
Évalué sur la partition `test` strictement isolée avec MC-Dropout calibré à 50 passes ($T = 1.3986$), le modèle atteint **74.81% d'exactitude** (IC bootstrap par grappes TIC à 95% : `[0.6794, 0.8112]`), un **ROC-AUC OvR pondéré de 0.8944** (IC 95% : `[0.8460, 0.9339]`), et un **F1 macro de 0.7450** :

| Classe | Précision | Rappel | Score F1 | Support | Ligne de confusion (`[Noise, Planet, EB]`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Noise (0)** | 0.6471 | 0.9778 | **0.7788** | 45 | `[44, 1, 0]` |
| **Planet (1)** | 0.7143 | 0.5556 | **0.6250** | 45 | `[20, 25, 0]` |
| **EB (2)** | 1.0000 | 0.7111 | **0.8312** | 45 | `[4, 9, 32]` |

**Interprétation astrophysique :** La hiérarchie par classe ($\text{F1 EB} = 0.8312 > \text{F1 Noise} = 0.7788 > \text{F1 Planet} = 0.6250$) reflète le régime physique de rapport signal sur bruit (SNR) des observations TESS sur secteur unique. Les transits planétaires dans des courbes de 27 jours sur secteur unique présentent des profondeurs plus faibles et moins d'événements empilés que les binaires à éclipses ; par conséquent, **20 planètes sur 45** passent sous la frontière de détection du réseau et sont prudemment assignées à `Noise`, tandis que **0 planète sur 45** n'est classée à tort comme `EB`. À l'inverse, les EB présentent fréquemment des éclipses primaires profondes, des éclipses secondaires et des variations ellipsoïdales continues, permettant une **précision EB de 1.0000**, bien que **9 EB sur 45** dépourvues de discriminateurs forts hors éclipse soient classées à tort comme `Planet`.

### *Temperature Scaling* en sortie et Monte Carlo Dropout
Afin de fournir des probabilités calibrées plutôt que des sorties softmax surconfiantes, le **Temperature Scaling** est optimisé par minimisation de la log-vraisemblance négative (NLL) via SciPy exclusivement sur les logits pré-softmax de `val_cal` ($N = 135$, 90 TIC), produisant $T = 1.3986$ (`data/models/calibration_params.json` ; réduisant l'ECE à 10 bins sur `val_cal` de **7.60%** à **5.90%**).

De manière essentielle, dans le moteur d'inférence en production (`src/core/inference.py`), `extract_logits` extrait les logits bruts pré-softmax à chaque passe avant et applique directement `tf.nn.softmax(logits / temperature)` côté backend plutôt que de rééchelonner les probabilités post-softmax. Sur **50 passes de Monte Carlo Dropout** (`Dropout(0.3)` actif à l'inférence), l'incertitude épistémique est quantifiée comme l'**écart-type moyen par classe (`np.std`)** sur les 50 vecteurs de probabilités calibrées.

Sur le jeu de test isolé (`test`) :
- **Erreur de calibration attendue (ECE, 10 bins) :** Chute de **7.64%** (`0.0764`) sans calibration à **5.28%** (`0.0528`, IC 95% : `[0.0376, 0.1281]`) après *Temperature Scaling*.
- **Score de Brier multiclasse :** S'améliore légèrement de **0.3572** à **0.3550** (IC 95% : `[0.2915, 0.4242]`) avec des frontières de décision invariantes (exactitude inchangée à `0.7481`).
- **Écart-type MC-Dropout (`np.std`) :** S'établit en moyenne à **0.0571** au global (médiane `0.0601` ; IC 95% : `[0.0522, 0.0610]`), et reste systématiquement plus faible sur les prédictions correctes (**0.0534**) que sur les cibles mal classées (**0.0679**), indiquant qu'une dispersion élevée suit bien l'ambiguïté épistémique.

![Diagramme de fiabilité et courbe de calibration](/portfolio/images/exoplanets/reliability_diagram_ternary.png)
*Figure 2 : Grille de fiabilité 2 × 2 comparant la partition d'ajustement `val_cal` ($N = 135$, ECE passant de 7.60% à 5.90%, ligne du haut) et la partition isolée `test` ($N = 135$, MC-Dropout 50 passes, ECE passant de 7.64% à 5.28% sous *Temperature Scaling* sur les logits en sortie $T = 1.3986$, ligne du bas).*

## 5. Consensus XAI pré-softmax et ablation causale systématique des EB
### Consensus XAI unifié pré-softmax sur les planètes de test ($N = 45$)
Pour éviter les artefacts de saturation du softmax, `src/core/xai.py` aligne **Grad-CAM** (`conv1d`), **Gradients Intégrés (IG)** et **SHAP (`GradientExplainer`)** sur une même **cible de logit pré-softmax** (`logits_model_parity_max_diff = 0.0`). Les IG utilisent une quadrature trapézoïdale en 300 pas (`m_steps=300`) depuis une référence nulle, atteignant une erreur relative médiane de complétude de **0.76%** (moyenne **0.77%**, max **1.35%**) sur l'ensemble des **45 planètes de test**. SHAP utilise un arrière-plan déterministe (`seed=42`, `rseed=42`, répétabilité `max_diff = 0.0`) de **50 courbes `Noise (0)`** tirées exclusivement de `train`.

Sur l'ensemble des 45 planètes de test (`docs/reports/xai_consensus_v2.json`) :
- **Énergie du transit central (`[900, 1100]`, 10% des bins de phase) :** Les trois méthodes concentrent une énergie relative comparable dans la fenêtre centrale du transit : **17.07%** (Grad-CAM `conv1d`), **15.56%** (IG `m=300`) et **15.39%** (SHAP).
- **Concordance spatiale (`|IG|` vs `|SHAP|`) :** Les attributions fines au niveau des entrées présentent un fort accord positif, avec un $r$ de Pearson moyen de **$r = 0.8701$** (écart-type `0.0244`, médiane `0.8651`), un $\rho$ de Spearman de **$\rho = 0.6125$** (médiane `0.6563`) et un IoU Top-20% de **0.5238** (médiane `0.5534`). À l'inverse, le Grad-CAM sur `conv1d` montre une faible corrélation point par point avec IG ($r = 0.2270$) et SHAP ($r = 0.2251$), reflétant la résolution spatiale plus grossière des cartes de caractéristiques convolutives rectifiées par ReLU par rapport aux attributions de gradient point par point.

### Ablation causale systématique des EB et double dissociation ($N = 32$)
Pour tester de manière causale quelles régions de phase pilotent la classification EB et écarter les artefacts artificiels de discontinuité en marche dus au masquage strict à zéro, nous avons évalué le masquage contrefactuel sur **l'ensemble des 32 EB de `test`** correctement classées sous MC-Dropout calibré avec normalisation Z-score (`docs/reports/eb_ablation_v2.json`, moyenne de référence déterministe $P_{EB} = 0.9019$, médiane `0.9938`). Trois masques de 200 bins ont été appliqués selon deux régimes de remplissage : **`zero`** (`0.0`) et **`gaussian_mad`** (5 tirages par masque selon Normal(median_out, (1.4826 × MAD_out)²) ajustée au plancher de bruit hors éclipse de chaque étoile) :

| Condition de masquage (200 bins) | Mode de remplissage | $\Delta P_{EB}$ moyen | $\Delta P_{EB}$ médian | Bascule hors EB | Bascule vers Noise (0) | Bascule vers Planet (1) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`central_eclipse_900_1100`** | `zero` | +0.0725 | $5.78 \times 10^{-6}$ | **15.63%** (5/32) | **15.63%** | **0.00%** |
| **`central_eclipse_900_1100`** | `gaussian_mad` | +0.0651 | $4.41 \times 10^{-6}$ | **12.50%** (4/32) | **12.50%** | **0.00%** |
| **`top200_ig_out_of_eclipse`** | `zero` | +0.0289 | +0.0080 | **3.13%** (1/32) | **0.00%** | **3.13%** |
| **`top200_ig_out_of_eclipse`** | `gaussian_mad` | +0.0140 | +0.0006 | **3.13%** (1/32) | **0.00%** | **3.13%** |
| **`random_out_of_eclipse_200`** | `zero` | -0.0010 | +0.0002 | 1.25% | 0.00% | 1.25% |
| **`random_out_of_eclipse_200`** | `gaussian_mad` | +0.0006 | $1.49 \times 10^{-7}$ | 1.88% | 0.00% | 1.88% |

**Observations et tests statistiques :**
1. **Top-200 IG vs hors éclipse aléatoire :** Des tests de rangs signés de Wilcoxon appariés confirment que le masquage des 200 bins IG les plus importants hors éclipse diminue $P_{EB}$ de manière significativement plus marquée que le masquage d'une fenêtre contiguë aléatoire de 200 bins hors éclipse, tant sous `zero` ($W = 87.0$, **$p = 9.34 \times 10^{-4}$**) que sous `gaussian_mad` ($W = 146.0$, **$p = 0.0273$**).
2. **Double dissociation :** Le masquage de `[900, 1100]` entraîne la bascule de **12.5%–15.6%** des EB exclusivement vers **Noise (0)** et **0%** vers **Planet (1)**, tandis que le masquage des 200 bins IG hors éclipse induit des bascules exclusivement vers **Planet (1)** (**3.13%**) et **0%** vers **Noise (0)**. Parallèlement, les amplitudes globales de $\Delta P_{EB}$ entre le masquage central et le masquage Top-200 IG sont statistiquement indiscernables ($p = 0.832$ pour `zero` ; $p = 0.949$ pour `gaussian_mad`).

**Interprétation :** Cette double dissociation apporte une preuve causale que le CNN ternaire sépare les EB des planètes et du bruit en s'appuyant sur des indices de phase distincts et complémentaires : le creux central primaire distingue un système à éclipses du `Noise` plat, tandis que les caractéristiques hors éclipse localisées par IG (compatibles avec des éclipses secondaires ou des modulations continues de phase binaire) distinguent `EB` de `Planet`. Comme tant la significativité par rapport au masquage aléatoire que les directions de transition dissociées persistent sous remplissage par bruit apparié `gaussian_mad`, l'effet n'est pas un artefact dû aux discontinuités de mise à zéro brutale.

![Ablation causale systématique des EB](/portfolio/images/exoplanets/eb_causal_ablation.png)
*Figure 3 : Ablation causale systématique sur l'ensemble des 32 EB de `test` correctement classées sous mise à zéro `zero` (à gauche) et remplissage calibré `gaussian_mad` (à droite). Les barres empilées mettent en évidence la double dissociation entre les bascules vers *Noise* (masquage central `[900, 1100]` : 15.63% sous `zero` / 12.50% sous `gaussian_mad`) et les bascules vers *Planet* (masquage Top-200 IG hors éclipse : 3.13% dans les deux modes, produisant des baisses de $P_{EB}$ significativement plus grandes que les fenêtres aléatoires hors éclipse, Wilcoxon $p = 9.34 \times 10^{-4}$ et $p = 0.0273$).*

> **Note historique exploratoire (`TIC 185259483`) :** Une documentation V1 antérieure illustrait qualitativement l'ablation sur une cible unique, **TIC 185259483** (voir Figure 4). Cette observation sur cible unique est conservée strictement à titre de note historique exploratoire : dans le catalogue de Villanova, `TIC 185259483` possède une période orbitale ultra-courte de **0.310564 jours**, inférieure à la borne inférieure de 1.0 jour de la grille de recherche BLS en direct, ce qui amène l'inférence BLS sur secteur unique à replier le signal sur un **alias de période**. En conséquence, la perturbation sur la cible unique `TIC 185259483` ne peut pas être généralisée ; la preuve causale de l'apprentissage des caractéristiques EB repose sur l'ablation de cohorte sur 32 étoiles présentée ci-dessus.
>
> ![Cartes thermiques XAI pour binaire à éclipses](/portfolio/images/exoplanets/xai_grid_tic185259483.png)
> *Figure 4 (Illustration exploratoire V1) : Visualisation XAI historique sur cible unique pour TIC 185259483 (période de catalogue 0.310564 j, soumise à l'aliasing de période BLS sous 1.0 j).*

## 6. Portée et travaux futurs
### Plafond de période sur secteur unique
Parce que le pipeline v2 figé ingère **1 secteur TESS** (~27 jours) et borne le BLS à `max_period = max(10.0, min(time_span / 2, 60.0))`, son plafond fiable de récupération de période est de **~13.5 jours**.

### Défis ouverts et perspectives
1. **Architectures multi-secteurs pour longues périodes :** Étendre l'inférence fiable au-delà de la limite de ~13.5 jours d'un secteur unique nécessite des jeux de données multi-secteurs et des architectures séquentielles ou à attention capables de gérer les lacunes de données inter-secteurs sans aliasing.
2. **Variations des instants de transit (TTV) :** Un repliement en phase strict suppose des éphémérides strictement périodiques ; dans les systèmes multi-planétaires en interaction dynamique, les TTV étalent les transits repliés, ce qui motive des modèles séquentiels ou à attention sur séries temporelles non repliées.
3. **Exoplanètes rasantes :** Les transits planétaires rasants, peu profonds et en forme de V, demeurent un cas limite non résolu car le modèle ternaire associe les profils en forme de V dépourvus d'éclipses secondaires au voisinage de la frontière `Planet`/`EB`.

## 7. Conclusion
Ce travail démontre qu'un Réseau de Neurones Convolutif 1D léger opérant sur des courbes de lumière TESS SPOC sur secteur unique peut servir de moteur de triage efficace et calibré pour séparer les Binaires à Éclipses, les candidats de transit planétaire et le bruit replié, à condition que l'alignement de phase et l'isolation du partitionnement au niveau de l'étoile soient strictement appliqués. Sur une cohorte de test strictement isolée ($N = 135$, 90 TIC uniques), le moteur atteint **74.81% d'exactitude** et un **ROC-AUC OvR pondéré de 0.8944**, excellant dans l'écrémage automatisé des EB (**précision 1.0000**, **F1 0.8312**) tout en maintenant des estimations de probabilité calibrées via *Temperature Scaling* pré-softmax (**ECE de test de 5.28%**) et une incertitude épistémique informative via 50 passes de Monte Carlo Dropout (`np.std` moyen de **0.0534** sur les prédictions correctes contre **0.0679** sur les erreurs).

Au-delà des métriques prédictives, le consensus XAI pré-softmax unifié et l'ablation contrefactuelle systématique sur 32 EB de test établissent *comment* le modèle parvient à ses décisions : il s'appuie sur une double dissociation causale entre les creux d'éclipse primaire (séparant les systèmes à éclipses du bruit plat) et les caractéristiques de phase hors éclipse (séparant les EB des transits planétaires), robuste au remplissage par bruit gaussien apparié. Dans le même temps, nos résultats définissent des limites opérationnelles claires : le triage sur secteur unique est intrinsèquement contraint aux périodes orbitales $\lesssim 13.5$ jours et présente un rappel réduit sur les transits planétaires à faible SNR (**F1 Planet de 0.6250**, avec 20/45 planètes prudemment routées vers `Noise`). L'extension de ce cadre calibré et interprétable à des lignes de base multi-secteurs et à des architectures sur séries temporelles non repliées constitue la voie principale vers la récupération d'exoplanètes moins profondes et à plus longue période.

## 8. Reproductibilité et artefacts
Tous les tableaux de jeu de données, partitions figées groupées par TIC, poids entraînés, paramètres de calibration, figures à 300 DPI et rapports d'évaluation JSON sont archivés sous le commit `bd58e67bb7afb16ba8ff46c918ddf60d53627409` avec `random_seed = 42` :
- **Manifeste de reproductibilité :** `docs/manifests/v2_reproducibility_manifest.json`
- **Jeu de données (`tess_dataset_ternary.npz`, SHA-256) :** `f874b8f411c7f3ad951b506c551ebce6491a5333b790c3d8f501d4a0e9cf7393`
- **Partitions (`docs/manifests/dataset_splits_v2.json`, SHA-256) :** `d75ea074b335644ac609a330f351810b8a2967028eda0866527b695ff28e7263`
- **Modèle (`exoplanet_cnn_v2_ternary.keras`, SHA-256) :** `cbf18cbcb4d86df9e38743040c0327f9b24f3d99adf44ffd4729e73714f43b39`
- **Calibration (`calibration_params.json`, SHA-256) :** `c2cb5f1141c6f43f8f33b30b11d1942057535751e9ed949e603a2b3e0cbfe33e`
- **Rapport de consensus XAI :** `docs/reports/xai_consensus_v2.json`
- **Rapport d'ablation causale des EB :** `docs/reports/eb_ablation_v2.json`
- **Note de reconstruction des données :** Les artefacts binaires sous `data/` sont ignorés par Git (`.gitignored`) afin de garder le dépôt léger, mais peuvent être reconstruits de façon déterministe à partir de NASA MAST et VizieR en exécutant `src/pipeline/fetch_targets.py`, `src/pipeline/fetch_eb_targets.py`, `src/pipeline/build_ternary_dataset.py`, `src/pipeline/train_model.py` et `src/pipeline/calibrate_model.py`.

---

### Recherches et ingénierie associées
* **[Architecture et tableau de bord du projet Exoplanet ML](/portfolio/fr/projects/exoplanet-ml)**
* **[Article compagnon : Décalage de représentation et analyse du plancher de bruit (Z-Score vs MAD)](/portfolio/fr/blog/mad)**
