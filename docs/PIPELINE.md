# Le pipeline de données, étape par étape

```
 data/raw/*.xlsx ─► 1 EXTRACT ─► 2 TRANSFORM ─► 3 SEATS ─► 4 VALIDATE ─► 5 METRICS ─► 6 LOAD ─► data/processed/
   (Tafra)           lire         nettoyer       estimer     contrôler      calculer      écrire        │
                                                                                                      ▼
                                                                                        API Flask ──► Next.js
```

Commande unique : `python -m pipeline.run`. La seule entrée est `backend/data/raw/` : rien n'est téléchargé.
Chaque étape est un fichier de `backend/pipeline/steps/`, avec une fonction `run()` testable isolément.

---

## 1. Extract — `s1_extract.py`
- reconnaît les fichiers par leur nom (`config/sources.yaml`) : `parlement-elections-*.xlsx` (résultats),
  `gouvernement-*.xlsx` (gouvernements) ; tout autre fichier est **ignoré** et listé dans le rapport qualité ;
- lit, pour chaque classeur électoral, la feuille de **données**, la feuille **dictionnaire** (définition de chaque colonne)
  et la feuille **notes** (source, version) ;
- l'année vient du nom du fichier (`parlement-elections-2021-…` → 2021) ;
- sauvegarde une copie brute de chaque feuille dans `data/interim/`.

## 2. Transform / clean — `s2_transform.py`

| # | Opération | Pourquoi |
|---|---|---|
| 1 | **Classement des colonnes par le dictionnaire Tafra** : une colonne définie comme « Nombre de voix obtenu par … » est un parti ; `nSieges`, `txParticipation`, `nInscrits`… sont renommées (`column_mapping.yaml`) ; le reste (identifiants, profil des élus `rep*`) est ignoré | éviter de prendre `idCirconscription` ou `txParticipation` pour un parti |
| 2 | **Types de liste** : locale / nationale / régionale → `local` / `national` / `regional` | ne pas mélanger les bulletins |
| 3 | **Format large → long** : une ligne par (circonscription, liste, parti) ; une cellule vide = parti absent | tables « tidy » |
| 4 | **Fusion des codes** d'une même organisation (`parties.yaml` : AFG → FGD, PML1 → PML, IND → SAP) | séries continues |
| 5 | **Identifiant stable** : `idCirconscription` Tafra (régionales : `R-<région>`) | jointures entre années |
| 6 | **Régions harmonisées** : 2011 utilisait les 16 anciennes régions ; chaque circonscription est rattachée à sa région post-2015 (même identifiant) | comparaisons régionales sur 4 scrutins |
| 7 | **Exprimés** = somme des voix ; **inscrits** estimés quand non publiés (exprimés / (1 − nuls) / participation) | participation pondérée |

`nSieges` est le nombre de sièges **à pourvoir** dans la circonscription — jamais les sièges d'un parti.

## 3. Seats — `s3_seats.py`
Les fichiers ne publient pas les sièges gagnés : ils sont **estimés** avec la règle légale (`config/electoral_rules.yaml`),
représentation proportionnelle au **plus fort reste** :

| Scrutin | Listes | Quotient | Seuil |
|---|---|---|---|
| 2011 | locales | exprimés / sièges | 6 % |
| 2016 | locales ; nationale (90 sièges, circonscription unique) | exprimés / sièges | 3 % |
| 2021 | locales ; régionales | **inscrits** / sièges (réforme LO 04-21) | aucun |
| 2026 | idem 2021 (**hypothèse**, fichier provisoire) | inscrits / sièges | aucun |

Vérification : la répartition 2016 obtenue est identique aux résultats officiels ; en 2021 un seul siège sur 395 diffère
(nombre d'inscrits estimé). La même fonction `allocate()` alimente le **simulateur** du dashboard.

## 4. Validate — `s4_validate.py`
Les anomalies sont **signalées, pas supprimées** (sauf voix négatives, physiquement impossibles) :
voix positives et entières ; participation et taux de nuls entre 0 et 1 ; sièges à pourvoir publiés ;
**sièges estimés = sièges à pourvoir** ; mêmes circonscriptions à chaque scrutin ; région renseignée ;
une ligne par (année, liste, circonscription, parti) ; partis absents de `parties.yaml` et inscrits estimés (info).

## 5. Metrics — `s5_metrics.py`

| Indicateur | Formule | Lecture |
|---|---|---|
| Participation | votants / inscrits | mobilisation |
| Part des voix | voix du parti / exprimés (listes locales) | |
| **Nombre effectif de partis (NEP)** | 1 / Σ pᵢ² (Laakso–Taagepera) | ≈ nombre de partis « qui comptent » |
| **Indice de Gallagher** | √(½ Σ (vᵢ − sᵢ)²), en points | 0 = sièges proportionnels aux voix ; > 5 = forte prime aux grands partis |
| **Indice de Pedersen** | ½ Σ \|Δ part des voixᵢ\|, en points | % de l'électorat ayant « changé de parti » ; > 20 = forte volatilité |
| Marge | part du 1er − part du 2e (points et voix) | compétitivité d'une circonscription |
| **Bascule** | le parti en tête change depuis le scrutin précédent | recomposition locale |

Tables produites : `national_results`, `national_summary`, `constituency_summary`, `region_results`, `region_summary`,
`volatility`, `transitions` (qui a pris quelles circonscriptions à qui), `governments`, `government_parties`
(coalitions, sièges de la coalition, part de ministres), plus `results`, `constituencies`, `parties`.

## 6. Load — `s6_load.py`
- un CSV par table dans `data/processed/` + les mêmes tables dans **SQLite** `elections.db` ;
- `quality_report.json` : tout ce que le pipeline a fait (page *Pipeline & qualité*) ;
- `manifest.json` (écrit en dernier) : date, fichiers sources ; l'API recharge ses tables quand il change.

## Interprétation automatique — `app/services/insights.py`
Règles simples et explicites (seuils en constantes) qui transforment les indicateurs en phrases :
parti en tête et majorité, progression / recul, mobilisation et bulletins nuls, prime au premier parti,
**effet du mode de scrutin** (comparaison avec la règle d'avant / d'après 2021), volatilité et bascules,
compétitivité locale, **gouvernement issu du scrutin** (coalition, sièges, ministres).

## Limites à mentionner dans un rapport
- Sièges **estimés** (règle légale appliquée aux voix publiées), inscrits estimés après 2011.
- Les indicateurs de voix portent sur les **listes locales** ; les sièges « Chambre » incluent la liste nationale (2016)
  ou les listes régionales (2021, 2026). Le fichier 2011 ne contient pas la liste nationale.
- Le fichier 2026 de Tafra est **provisoire**.
