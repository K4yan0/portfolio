---
title: "Quand la mise à l'échelle robuste devient un décalage de représentation : étude empirique de la normalisation Z-Score et MAD pour la classification des transits TESS"
description: "Pourquoi le remplacement de la normalisation Z-score par une mise à l'échelle MAD sans réentraînement induit un décalage de représentation dans un CNN 1D ternaire, provoquant un effondrement des binaires à éclipses dans la classification des transits TESS."
pubDate: 2026-12-08
tags: ["Astrophysique", "Machine Learning", "TESS", "Normalisation des données", "Décalage de représentation"]
coverImage: "/portfolio/images/exoplanets/TESS.jpg"
coverCredit: "Vue d'artiste du satellite TESS. NASA"
---

> **Plateforme d'ingénierie interactive :** Explorez le tableau de bord en direct, le visualiseur Grad-CAM 1D et l'architecture du pipeline dans la [Présentation du projet Exoplanet ML](/portfolio/fr/projects/exoplanet-ml).
>
> **Article de recherche principal :** Pour la publication centrale sur le CNN ternaire calibré, l'incertitude par Monte Carlo Dropout et l'ablation causale des binaires à éclipses, consultez [Un moteur de triage ternaire basé sur la XAI et conscient de l'incertitude](/portfolio/fr/blog/exoplanet-research).

*🔗 Code source : [github.com/K4yan0/exoplanet-detection-ml](https://github.com/K4yan0/exoplanet-detection-ml)*

## 1. Résumé
En apprentissage automatique appliqué aux séries temporelles astronomiques, la mise à l'échelle robuste est couramment présentée comme l'antidote aux valeurs aberrantes à queue lourde telles que les éruptions stellaires. Remplacer la **normalisation Z-score** standard par une mise à l'échelle fondée sur l'**Écart Absolu Médian (`MAD * 1.4826`)** apparaît donc comme une amélioration directe séduisante pour la classification des transits d'exoplanètes de TESS.

Dans cette étude empirique contrôlée menée sur le **CNN 1D ternaire** figé et sur le **jeu de test strictement isolé (`test`, $N = 135$ courbes, 90 TIC uniques)**, nous montrons que la substitution du Z-score par `MAD * 1.4826` sans réentraînement déclenche un décalage de représentation statistiquement significatif (test binomial exact de McNemar $p = 0.001831$). L'exactitude globale (accuracy) chute de **8.89 points de pourcentage** (de **74.81%** à **65.93%**, IC bootstrap par grappes TIC à 95% : `[-14.64, -3.65]` pts), l'erreur de calibration attendue (ECE) se dégrade de **5.28%** à **9.49%**, et l'écart-type prédictif moyen (`np.std` sur 50 passes de MC-Dropout) augmente de **0.0571** à **0.0738**. De manière décisive, les diagnostics par Gradients Intégrés (IG) révèlent le mécanisme exact de cette défaillance : la perte d'exactitude est massivement entraînée par un **effondrement du score F1 sur les Binaires à Éclipses (EB) de -21.58 points** (**0.8312 $\rightarrow$ 0.6154**), à mesure que **12 EB correctement classées** perdent de l'énergie d'attribution hors éclipse (**60.34% $\rightarrow$ 40.67%**) et basculent de **+19.67 points de pourcentage** vers l'éclipse centrale (`[900, 1100]`), conduisant **10 d'entre elles sur 12** à être reclassées à tort comme des faux positifs **Planet**.

## 2. Pourquoi la normalisation compte pour la classification des transits
Le satellite TESS (*Transiting Exoplanet Survey Satellite*) enregistre une photométrie continue sur un secteur unique s'étendant sur ~27 jours par secteur. Avant l'inférence par le CNN 1D, chaque courbe de lumière aplatie par filtre de Savitzky-Golay (`window_length=101`), repliée en phase et rééchantillonnée sur 2 000 bins doit être normalisée sur une échelle sans dimension.

### La référence Z-Score (contrat d'entraînement `TERNARY_V1`)
Notre modèle de référence figé (`data/models/exoplanet_cnn_v2_ternary.keras`) a été entraîné exclusivement sur des entrées standardisées par Z-score par échantillon :
$$ z = \frac{x - \mu}{\sigma + 10^{-8}} $$
où $\mu$ et $\sigma$ sont respectivement la moyenne et l'écart-type par échantillon calculés sur les 2 000 bins de phase, sans écrêtage des valeurs aberrantes (`outlier_removal = false`). Parce que $\sigma$ reflète la variance totale sur l'ensemble de la courbe de phase — incluant les éclipses profondes et les éruptions — les grandes excursions de flux augmentent $\sigma$ et compriment l'amplitude normalisée des structures moins profondes.

### L'hypothèse MAD
Afin d'éviter que des valeurs aberrantes extrêmes ou des éruptions n'enflent le dénominateur d'échelle, nous avons testé le remplacement de la normalisation Z-score au moment de l'inférence par une mise à l'échelle par **Écart Absolu Médian (MAD)** cohérente avec une gaussienne :
$$ \text{MAD}(X) = \text{median}\left(|x_i - \text{median}(X)|\right) $$
$$ x_{\text{robust}} = \frac{x - \text{median}(X)}{\text{MAD}(X) \times 1.4826} $$
où le facteur $1.4826$ correspond à l'écart-type d'une loi normale. **Hypothèse :** Comme la MAD est ancrée sur le plancher de bruit médian hors transit plutôt que sur les excursions extrêmes, elle devrait préserver le contraste des transits sur les étoiles actives et maintenir ou améliorer le rappel planétaire.

## 3. Plan expérimental et contrôles
Pour isoler la transformation de normalisation comme unique variable indépendante, nous avons évalué les deux mises à l'échelle sur le même modèle figé, la même cohorte `test` strictement isolée ($N = 135$, **90 TIC uniques** : 45 Noise, 45 Planet, 45 EB), la même graine de MC-Dropout à 50 passes (`random_seed = 42`) et le même *Temperature Scaling* sur les logits en sortie ($T = 1.3986$, ajusté exclusivement sur `val_cal`) :

```mermaid
flowchart LR
    A[Secteur SPOC TESS brut] --> B("Filtre polynomial SG101")
    B --> C("Repliement en phase")
    C --> D("2 000 bins de phase")

    D -->|Contrat d'entraînement| E["Z-Score par échantillon"]
    E --> G{"CNN 1D figé + T=1.3986"}

    D -->|Intervention| F["Mise à l'échelle MAD * 1.4826"]
    F --> G

    G --> H["MC-Dropout 50 passes"]
    H --> I["IC bootstrap + McNemar + XAI"]
```

| Composante expérimentale | Référence Z-Score | Intervention MAD |
| :--- | :--- | :--- |
| **Cohorte de test (`test`)** | $N = 135$ (90 TIC ; 45/45/45) | Identique |
| **Secteurs / Détendance** | 1 secteur SPOC / SG `window_length=101` | Identique |
| **Bins de phase / Écrêtage** | 2 000 bins / Aucun | Identique |
| **Poids du modèle & Température** | CNN v2 figé / $T = 1.3986$ sur les logits | Identique |
| **Protocole MC-Dropout** | 50 passes (`seed = 42`), `np.std` | Identique |
| **Variable indépendante** | **Z-Score ($\mu, \sigma$)** | **`MAD * 1.4826`** |

L'incertitude statistique a été quantifiée via **2 000 rééchantillonnages bootstrap par grappes groupés par identifiant TIC unique** (préservant l'appariement `Planet`+`Noise` au sein d'une même étoile), et la concordance des classifications appariées a été testée à l'aide du **test binomial exact de McNemar** (`docs/reports/zscore_vs_mad_v2_evaluation.json`).

## 4. Résultats Z-Score vs MAD (`test`, $N = 135$)
**Observation :** L'intervention a nettement réfuté notre hypothèse. Au lieu d'améliorer le rappel planétaire, `MAD * 1.4826` a dégradé l'exactitude globale, le ROC-AUC et le F1 sur la classe `Planet`, tout en provoquant un effondrement disproportionné de la reconnaissance des Binaires à Éclipses :

| Métrique (Calibrée, $T = 1.3986$) | Z-Score [IC 95%] | MAD $\times 1.4826$ [IC 95%] | $\Delta$ (MAD $-$ Z) [IC 95%] |
| :--- | :---: | :---: | :---: |
| **Exactitude (Accuracy)** | **0.7481** `[0.6794, 0.8112]` | **0.6593** `[0.5814, 0.7368]` | **-0.0889** `[-0.1464, -0.0365]` |
| **ROC-AUC (OvR pondéré)** | **0.8944** `[0.8460, 0.9339]` | **0.8467** `[0.7928, 0.8911]` | **-0.0477** `[-0.0814, -0.0185]` |
| **F1 EB** (`EB (2)`) | **0.8312** | **0.6154** | **-0.2158** |
| **F1 Planet** (`Planet (1)`) | **0.6250** `[0.4922, 0.7391]` | **0.5556** `[0.4198, 0.6739]` | **-0.0694** `[-0.1343, -0.0046]` |
| **F1 Noise** (`Noise (0)`) | **0.7788** | **0.7652** | **-0.0135** |

- **Test de McNemar apparié :** Sur les 135 courbes de test, les deux régimes s'accordent sur 88 prédictions correctes et 33 prédictions erronées, tandis que **13 courbes ont été correctement classées uniquement sous Z-score** contre **1 courbe uniquement sous MAD** (14 paires discordantes ; $\chi^2$ avec correction de continuité $= 8.6429$, test binomial exact **$p = 0.001831$**).
- **Décomposition asymétrique par classe :** Le rappel de `Noise` et de `Planet` reste identique sous les deux mises à l'échelle (`Noise` 44/45 = `0.9778` ; `Planet` 25/45 = `0.5556`), laissant `Noise F1` quasiment inchangé (-1.35 points). L'intégralité de la baisse d'exactitude (-8.89 points) provient de la **classe des Binaires à Éclipses**, où le rappel EB plonge de **0.7111 (32/45)** à **0.4444 (20/45)** (-21.58 points de F1) et où **10 EB mal classées basculent directement dans `Planet`**, faisant chuter la précision sur `Planet` de `0.7143` à `0.5556`.

## 5. Calibration, incertitude et mécanisme de l'effondrement des EB
### Calibration et écart-type prédictif (`np.std`)
Parce que le *Temperature Scaling* ($T = 1.3986$) a été calibré sur les logits de `val_cal` normalisés par Z-score, le changement d'échelle d'entrée au moment du test dégrade également la fiabilité des probabilités et accroît la dispersion épistémique sur les 50 passes de MC-Dropout :

| Métrique de fiabilité / d'incertitude (Calibrée) | Z-Score [IC 95%] | MAD $\times 1.4826$ [IC 95%] | $\Delta$ (MAD $-$ Z) [IC 95%] |
| :--- | :---: | :---: | :---: |
| **Erreur de calibration attendue (ECE, 10 bins)** | **0.0528** `[0.0376, 0.1281]` | **0.0949** `[0.0580, 0.1879]` | **+0.0421** `[-0.0329, +0.1124]` |
| **Score de Brier multiclasse** | **0.3550** `[0.2915, 0.4242]` | **0.4572** `[0.3733, 0.5485]` | **+0.1022** `[+0.0455, +0.1712]` |
| **Écart-type prédictif moyen (`np.std`, 50 passes)** | **0.0571** `[0.0522, 0.0610]` | **0.0738** `[0.0644, 0.0836]` | **+0.0168** `[+0.0075, +0.0276]` |

Sous normalisation Z-score, l'écart-type prédictif moyen (`np.std`) est de **0.0534** sur les prédictions correctes contre **0.0679** sur les prédictions erronées. Sous `MAD * 1.4826`, l'incertitude sur les prédictions erronées grimpe à **0.1041** (contre **0.0582** sur les prédictions correctes), confirmant une confusion accrue du modèle face à une représentation hors distribution. *(Note : l'ECE non calibrée se dégrade également de `0.0764` sous Z-score à `0.1648` sous MAD.)*

![Incertitude prédictive : Z-Score vs MAD](/portfolio/images/exoplanets/mad_uncertainty_plot.png)
*Figure 1 : L'écart-type prédictif moyen (`np.std`) sur 50 passes de MC-Dropout augmente significativement sous mise à l'échelle `MAD * 1.4826` (+0.0168, IC 95% `[+0.0075, +0.0276]`), en se concentrant sur les cibles mal classées.*

### Mécanisme prouvé de l'effondrement des EB (diagnostic par Gradients Intégrés)
Pour comprendre *pourquoi* 12 EB correctement classées échouent sous `MAD * 1.4826` (**10/12 basculant vers des faux positifs `Planet` et 2/12 vers `Noise`**), nous avons calculé les **Gradients Intégrés** pré-softmax (`m_steps = 300`, référence nulle) à la fois sur les entrées normalisées par Z-score et par MAD (`docs/reports/xai_consensus_v2.json`, Expérience 2). La convergence de la quadrature a été vérifiée via l'axiome de complétude des IG, donnant une erreur relative médiane de complétude de **0.18%** sous Z-score (`0.00178`) comme sous MAD (`0.00180`) sur les 12 EB ayant basculé (avec une erreur absolue bornée : max `0.0139` sous Z-score et `0.0998` sous `MAD * 1.4826` ; erreur relative moyenne sous Z-score de `2.12%`, max `20.36%` près de la frontière de décision).

**Observation sur les 12 EB ayant basculé (`Z-correct` $\rightarrow$ `MAD-erroné`) :**
- **Énergie d'attribution hors éclipse (`bins hors [900, 1100]`) :** Chute brutalement de **60.34%** (médiane `54.81%`) sous Z-score à **40.67%** (médiane `40.98%`) sous `MAD * 1.4826` (**-19.67 points de pourcentage**).
- **Énergie d'attribution de l'éclipse centrale (`bins [900, 1100]`) :** Bondit symétriquement de **+19.67 points de pourcentage**, passant de **39.66%** sous Z-score à **59.33%** sous `MAD * 1.4826`, tandis que l'entropie de Shannon normalisée se contracte de **0.8215** à **0.6963** (-0.1252).
- À l'inverse, sur les **20 EB stables** qui restent correctement classées sous les deux mises à l'échelle, l'attribution IG hors éclipse démarre plus haut sous Z-score (**71.76%**) et conserve **62.37%** sous `MAD * 1.4826` (la région centrale `[900, 1100]` augmente plus modestement de `28.24%` à `37.63%`).

**Interprétation :** Dans les binaires à éclipses présentant des creux profonds marqués ou des modulations de marée, l'écart-type global $\sigma$ est plus grand que l'échelle ancrée sur la médiane `MAD * 1.4826`. Le passage à `MAD * 1.4826` rééchelonne l'éclipse primaire centrale à une amplitude négative nettement plus grande par rapport au niveau de référence ; évalué par un CNN dont les poids ont été ajustés aux distributions d'amplitudes Z-score, ce décalage concentre l'attribution des gradients sur le creux primaire central (+19.67 pts) au détriment des indices binaires subtils hors éclipse (éclipses secondaires et variations continues de phase). Privé des preuves hors éclipse, le CNN classe **10 des 12** EB affectées comme des **transits planétaires** isolés.

![Mécanisme de l'effondrement des EB induit par la MAD](/portfolio/images/exoplanets/mad_eb_flip_ig.png)
*Figure 2 : Mécanisme de l'effondrement des EB induit par la MAD. À gauche : redistribution de l'énergie `|IG|` à l'échelle de la cohorte sur les 12 EB du jeu de test ayant basculé (l'attribution hors éclipse chute de 60.34% à 40.67%, tandis que l'énergie centrale `[900, 1100]` bondit de 39.66% à 59.33%, +19.67 pts). À droite : exemple concret du jeu de test `TIC 387178621`, où $P(\text{EB})$ s'effondre de 95.07% (EB correcte) à 8.00% (basculée en faux positif Planet) lorsque l'énergie IG centrale `[900, 1100]` passe de 47.55% à 93.57%.*

## 6. Analyse quantitative Grad-CAM sur les planètes de test ($N = 45$)
Pour vérifier si `MAD * 1.4826` perturbe également la localisation spatiale sur les véritables transits planétaires, nous avons évalué le **Grad-CAM** pré-softmax sur l'ensemble des **45 planètes** du jeu `test` (`docs/reports/gradcam_zscore_vs_mad_v2.json`), à la fois sur la première (`conv1d`) et la dernière (`conv1d_2`) couches convolutives :

| Couche conv. | Régime | Énergie `[900, 1100]` (Moy. $\pm$ Écart-type) | Énergie `[850, 1150]` (Moy.) | Entropie de Shannon normalisée | $r$ de Pearson apparié (Moy. / Médiane) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`conv1d`** | Z-Score | **17.07%** $\pm$ 18.73% | 21.34% | **0.8939** $\pm$ 0.0658 | `0.9105` / `0.9738` |
| **`conv1d`** | `MAD * 1.4826` | **12.20%** $\pm$ 8.18% | 16.72% | **0.9151** $\pm$ 0.0173 | — |
| **`conv1d_2`** | Z-Score | **8.06%** $\pm$ 3.78% | 12.96% | **0.9633** $\pm$ 0.0394 | **`0.9512`** / `0.9936` |
| **`conv1d_2`** | `MAD * 1.4826` | **7.97%** $\pm$ 3.28% | 12.79% | **0.9711** $\pm$ 0.0255 | — |

**Observation et interprétation :** Sur les transits planétaires, le premier extracteur de caractéristiques (`conv1d`) présente une légère diffusion spatiale sous `MAD * 1.4826` — l'énergie centrale `[900, 1100]` diminue de **17.07% à 12.20%** et l'entropie de Shannon normalisée passe de **0.8939 à 0.9151** — tandis que la couche convolutive profonde (`conv1d_2`) reste **quasi invariante** (`8.06%` contre `7.97%`, $r$ de Pearson apparié moyen **$r = 0.9512$**, médiane `0.9936`). La Figure 3 illustre ce comportement sur une planète représentative du jeu de test (**TIC 91555165**). Ainsi, `MAD * 1.4826` n'efface pas la localisation des transits planétaires (le rappel sur `Planet` reste à `0.5556`) ; son mode de défaillance décisif réside plutôt dans le décalage de représentation sur les **Binaires à Éclipses**, où la réévaluation d'échelle écrase les signatures binaires hors éclipse.

![Comparaison Grad-CAM : Z-Score vs MAD](/portfolio/images/exoplanets/mad_gradcam_comparison.png)
*Figure 3 : Comparaison Grad-CAM 2 × 2 sur une planète représentative du jeu de test (`TIC 91555165`) opposant Z-score (à gauche) et `MAD * 1.4826` (à droite) selon la profondeur : la ligne 1 montre la couche précoce `conv1d` ($r$ moyen sur la cohorte $N = 45$ de `0.9105`), et la ligne 2 montre la couche profonde `conv1d_2` ($r$ moyen sur la cohorte $N = 45$ de `0.9512`).*

## 7. Ce que cette expérience prouve / ne prouve pas

> [!IMPORTANT]
> **Portée et limites (absence de réentraînement natif sous MAD) :**
> Cette expérience ne prouve **pas** que la normalisation MAD soit intrinsèquement inférieure à la normalisation Z-score pour la détection des transits d'exoplanètes.
>
> Elle prouve que substituer `MAD * 1.4826` à la normalisation Z-score **au moment de l'inférence sans réentraîner le CNN** induit un décalage de représentation statistiquement significatif ($p = 0.001831$), effondrant le score F1 des Binaires à Éclipses de 21.58 points, gonflant les faux positifs `Planet`, et dégradant la calibration (ECE `5.28%` $\rightarrow$ `9.49%`) ainsi que l'écart-type prédictif (`0.0571` $\rightarrow$ `0.0738`).
>
> Entraîner un CNN dédié nativement à partir de zéro sur des courbes de lumière normalisées par `MAD * 1.4826` demeure une question expérimentale distincte.

## 8. Conclusion et reproductibilité
Même des estimateurs robustes mathématiquement bien fondés peuvent agir comme des décalages de distribution néfastes lorsqu'ils sont injectés dans un pipeline neuronal figé. Ici, le remplacement de la normalisation Z-score par `MAD * 1.4826` a modifié l'amplitude relative entre les éclipses centrales et les modulations hors éclipse, déplaçant l'attribution des Gradients Intégrés vers le creux primaire (+19.67 pts) et amenant des Binaires à Éclipses à se faire passer pour des transits planétaires.

Tous les chiffres, intervalles de confiance, figures à 300 DPI et diagnostics XAI de cette étude sont reproductibles de manière déterministe (`random_seed = 42`) à partir du commit `bd58e67bb7afb16ba8ff46c918ddf60d53627409` :
- **Manifeste de reproductibilité :** `docs/manifests/v2_reproducibility_manifest.json`
- **Jeu de données et partitions figés :** `data/tess_ml_arrays/tess_dataset_ternary.npz` (SHA-256 `f874b8f411c7f3ad951b506c551ebce6491a5333b790c3d8f501d4a0e9cf7393`), `docs/manifests/dataset_splits_v2.json` (SHA-256 `d75ea074b335644ac609a330f351810b8a2967028eda0866527b695ff28e7263`)
- **Rapports d'évaluation :** `docs/reports/zscore_vs_mad_v2_evaluation.json`, `docs/reports/gradcam_zscore_vs_mad_v2.json` et `docs/reports/xai_consensus_v2.json`
- **Note de reconstruction des données :** Les artefacts binaires sous `data/` sont ignorés par Git (`.gitignored`) afin de garder le dépôt léger, mais peuvent être reconstruits de façon déterministe à partir de NASA MAST et VizieR via `src/pipeline/fetch_targets.py`, `src/pipeline/fetch_eb_targets.py`, `src/pipeline/build_ternary_dataset.py`, `src/pipeline/train_model.py` et `src/pipeline/calibrate_model.py`.

---

### Recherches et ingénierie associées
* **[Architecture et tableau de bord du projet Exoplanet ML](/portfolio/fr/projects/exoplanet-ml)**
* **[Article de recherche principal : Moteur de triage ternaire calibré et incertitude épistémique](/portfolio/fr/blog/exoplanet-research)**
