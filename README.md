# Élections législatives au Maroc (2011 – 2026)

**Pipeline de données + tableau de bord interactif + assistant IA** pour comprendre quatre élections législatives
marocaines, même sans connaître la politique.

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/API-Flask-000000?logo=flask)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![Tests](https://img.shields.io/badge/tests-31%20pytest-2ea44f)
![Données](https://img.shields.io/badge/donn%C3%A9es-Tafra%20CC%20BY%204.0-orange)

![Vue d'ensemble du tableau de bord](docs/screenshots/overview.png)

---

## Sommaire

1. [Le projet](#1-le-projet)
2. [Fonctionnalités](#2-fonctionnalités)
3. [Démarrage rapide](#3-démarrage-rapide)
4. [Configuration](#4-configuration)
5. [Architecture](#5-architecture)
6. [Données sources](#6-données-sources)
7. [Points méthodologiques](#7-points-méthodologiques)
8. [Assistant IA (RAG)](#8-assistant-ia-rag)
9. [API](#9-api)
10. [Tests](#10-tests)
11. [Où modifier quoi ?](#11-où-modifier-quoi-)
12. [Documentation](#12-documentation)
13. [Licence et sources](#13-licence-et-sources)

---

## 1. Le projet

Les résultats des élections législatives marocaines sont publics. Ils sont pourtant difficiles à exploiter : il faut
lire des classeurs Excel différents d'une année à l'autre et appliquer des règles d'attribution des sièges qui changent
d'un scrutin à l'autre. De plus, les fichiers donnent les voix mais pas les sièges gagnés.

Ce projet :

- **nettoie et harmonise** les fichiers de [Tafra](https://tafra.ma/donnees/) (2011, 2016, 2021, 2026 provisoire) avec un
  pipeline reproductible et testé ;
- **reconstitue les sièges** en appliquant la règle légale de chaque scrutin. Il retrouve les sièges officiels de 2016 et
  s'en écarte d'un seul siège sur 395 en 2021 ;
- **calcule des indicateurs** : participation, nombre effectif de partis, indice de Gallagher, volatilité de Pedersen,
  circonscriptions qui changent de mains, etc. ;
- **présente le tout** dans un tableau de bord clair, avec un guide pour non-spécialistes et un assistant qui répond aux
  questions en langage courant.

## 2. Fonctionnalités

| Page | Ce qu'on y voit |
|---|---|
| **Vue d'ensemble** | indicateurs clés, hémicycle, **constructeur de coalition** (la majorité est-elle atteinte ?), voix vs sièges, évolution N-1 → N, participation des 92 circonscriptions |
| **Assistant** | questions en langage courant, **réponse dans la langue de la question** (français, arabe, darija, anglais…), liens vers les graphiques, sources |
| **Évolution 2011 → 2026** | voix, sièges, circonscriptions gagnées, participation, fragmentation, volatilité, matrice « qui a pris les circonscriptions à qui » |
| **Régions** | carte de chaleur parti × région, détail d'une région, participation |
| **Circonscriptions** | 92 circonscriptions filtrables (région, parti, bascules), élus estimés, historique de chacune |
| **Partis** | trajectoire voix + sièges, bastions, circonscriptions gagnées / perdues, participation aux gouvernements |
| **Statistiques** | statistique descriptive : résumé (moyenne, écart-type, quartiles, CV, asymétrie, aplatissement), histogrammes, boîtes à moustaches, tableau de contingence région × vainqueur |
| **Simulateur de sièges** | autre quotient (exprimés / inscrits), autre seuil : qui gagne, qui perd ? |
| **Gouvernements** | frise des gouvernements, poids électoral vs poids ministériel, féminisation |
| **Pipeline & qualité** | fichiers lus, colonnes reconnues, contrôles de cohérence, export CSV |

<table>
  <tr>
    <td><img src="docs/screenshots/assistant.png" alt="Assistant"><br><sub><b>Assistant</b> : questions en langage courant</sub></td>
    <td><img src="docs/screenshots/trends.png" alt="Évolution"><br><sub><b>Évolution</b> 2011 → 2026</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/regions.png" alt="Régions"><br><sub><b>Régions</b> : carte de chaleur parti × région</sub></td>
    <td><img src="docs/screenshots/stats.png" alt="Statistiques"><br><sub><b>Statistiques</b> descriptives</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/simulator.png" alt="Simulateur"><br><sub><b>Simulateur</b> de sièges</sub></td>
    <td><img src="docs/screenshots/quality.png" alt="Pipeline et qualité"><br><sub><b>Pipeline & qualité</b> des données</sub></td>
  </tr>
</table>

## 3. Démarrage rapide

**Prérequis** : [Python](https://www.python.org/downloads/) ≥ 3.10 et [Node.js](https://nodejs.org/) ≥ 20.
Un guide pas à pas, avec une section de dépannage, se trouve dans **[HOW_TO_RUN.md](HOW_TO_RUN.md)** (en anglais).

```bash
git clone <url-du-depot>
cd morocco-elections
```

**Terminal 1 : backend** (API sur http://localhost:5000)

Windows (PowerShell) :

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
.venv\Scripts\python -m pipeline.run
.venv\Scripts\python run.py
```

macOS / Linux :

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env
.venv/bin/python -m pipeline.run
.venv/bin/python run.py
```

**Terminal 2 : frontend** (tableau de bord sur http://localhost:3000)

```bash
cd frontend
copy .env.local.example .env.local      # macOS / Linux : cp .env.local.example .env.local
npm install
npm run dev
```

Ouvrez ensuite **http://localhost:3000**.

> - `python -m pipeline.run` lit `backend/data/raw/` et écrit `backend/data/processed/` en quelques secondes.
>   Inutile de redémarrer l'API ensuite : elle recharge les tables automatiquement.
> - Sous Windows, appeler directement `.venv\Scripts\python` évite d'activer l'environnement, que la politique
>   d'exécution de PowerShell bloque parfois.
> - Version de production du frontend : `npm run build` puis `npm start`.

## 4. Configuration

Le backend lit `backend/.env`, à créer en copiant `backend/.env.example`. Le frontend lit `frontend/.env.local`, à
créer en copiant `frontend/.env.local.example`.

| Variable | Fichier | Défaut | Rôle |
|---|---|---|---|
| `HOST`, `PORT` | `backend/.env` | `127.0.0.1`, `5000` | adresse de l'API |
| `FLASK_DEBUG` | `backend/.env` | `1` | mode debug de Flask |
| `CORS_ORIGINS` | `backend/.env` | `http://localhost:3000` | origines autorisées à appeler l'API (séparées par des virgules) |
| `PROCESSED_DIR` | `backend/.env` | `./data/processed` | dossier des tables produites par le pipeline (facultatif) |
| `OPENAI_API_KEY` | `backend/.env` | *(vide)* | clé OpenAI de l'assistant (facultative) |
| `OPENAI_CHAT_MODEL` | `backend/.env` | `gpt-5.4-mini` | modèle qui rédige les réponses |
| `OPENAI_EMBED_MODEL` | `backend/.env` | `text-embedding-3-small` | modèle de recherche (embeddings) |
| `NEXT_PUBLIC_API_URL` | `frontend/.env.local` | `http://localhost:5000` | adresse de l'API vue par le navigateur |

> **Sécurité** : `backend/.env` contient votre clé OpenAI. Il est exclu par `.gitignore` : ne le committez jamais
> et ne l'envoyez à personne. Sans clé, seul l'assistant est désactivé ; le reste du tableau de bord fonctionne.

## 5. Architecture

```mermaid
flowchart LR
    A["data/raw/<br/>classeurs Tafra .xlsx"] --> B["Pipeline Python<br/>extract → transform → seats<br/>→ validate → metrics → load"]
    B --> C["data/processed/<br/>CSV + SQLite + rapport qualité"]
    C --> D["API Flask<br/>:5000"]
    D --> E["Tableau de bord Next.js<br/>:3000"]
    C --> F["Assistant RAG<br/>fiches + embeddings"]
    F -->|OpenAI| D
```

| Étape | Fichier | Ce qu'elle fait |
|---|---|---|
| 1. Extract | `s1_extract.py` | lit les classeurs (données, dictionnaire, notes) ; garde une copie brute dans `data/interim/` |
| 2. Transform | `s2_transform.py` | nettoyage, format long, régions harmonisées (découpage de 2015), inscrits estimés |
| 3. Seats | `s3_seats.py` | sièges estimés au plus fort reste, selon la règle de chaque scrutin |
| 4. Validate | `s4_validate.py` | contrôles de cohérence (totaux, doublons, sièges…) |
| 5. Metrics | `s5_metrics.py` | participation, nombre effectif de partis, Gallagher, Pedersen, bascules |
| 6. Load | `s6_load.py` | écriture CSV + SQLite + `manifest.json` + `quality_report.json` |

Le détail du pipeline et des indicateurs est dans [docs/PIPELINE.md](docs/PIPELINE.md).

<details>
<summary><b>Arborescence du projet</b></summary>

```
morocco-elections/
├── backend/
│   ├── config/
│   │   ├── sources.yaml           fichiers de data/raw/ à lire (motifs de noms)
│   │   ├── column_mapping.yaml    colonnes Tafra → noms standard
│   │   ├── electoral_rules.yaml   règle d'attribution des sièges de chaque scrutin
│   │   └── parties.yaml           partis : noms FR/AR, couleurs, codes fusionnés
│   ├── data/
│   │   ├── raw/                   classeurs Tafra (seule entrée du pipeline)
│   │   ├── interim/               copie brute de chaque feuille lue (traçabilité)
│   │   └── processed/             tables propres (CSV + SQLite) lues par l'API
│   ├── pipeline/
│   │   ├── run.py                 point d'entrée du pipeline
│   │   └── steps/                 s1_extract … s6_load
│   ├── app/
│   │   ├── routes/api.py          endpoints de l'API
│   │   └── services/
│   │       ├── analytics.py       requêtes et agrégations
│   │       ├── insights.py        textes d'interprétation automatiques
│   │       ├── statistics.py      statistique descriptive
│   │       └── rag.py             assistant : fiches, recherche, réponse
│   ├── tests/                     pytest (pipeline + API, sur les vrais fichiers)
│   ├── requirements.txt
│   ├── .env.example
│   └── run.py                     lance l'API
├── frontend/
│   ├── app/                       une page par dossier (assistant, trends, regions, stats…)
│   ├── components/                hémicycle, graphiques, UI, bouton assistant
│   ├── lib/                       client API, types, formatage, état de l'assistant
│   └── .env.local.example
├── docs/
│   ├── PIPELINE.md                pipeline et indicateurs en détail
│   ├── Presentation_Elections_Maroc.pptx
│   └── screenshots/
├── DASHBOARD_GUIDE.md             guide de lecture pour non-spécialistes
├── HOW_TO_RUN.md                  installation pas à pas (en anglais)
└── README.md
```

</details>

**Technologies** : Python (pandas, NumPy, Flask, openpyxl, PyYAML, pytest, SDK OpenAI) et TypeScript
(Next.js App Router, React 19, Recharts).

## 6. Données sources

Tous les fichiers viennent de [Tafra — Données](https://tafra.ma/donnees/). Ils sont fournis dans
`backend/data/raw/`, et le pipeline ne lit rien d'autre.

| Fichier | Contenu | Utilisation |
|---|---|---|
| `parlement-elections-2011-1-0.xlsx` | listes locales (92 circonscriptions) | résultats 2011 |
| `parlement-elections-2016-1-1.xlsx` | listes locales + liste nationale | résultats 2016 |
| `parlement-elections-2021-1-0.xlsx` | listes locales + régionales | résultats 2021 |
| `parlement-elections-2026-provisional-0-1.xlsx` | listes locales + régionales (**provisoire**) | résultats 2026 |
| `gouvernement-tafra-1-0-1.xlsx` | ministres et partis, 2012 – 2021+ | coalitions gouvernementales |
| `dataset-smiig-communes-2024-1.1.xlsx` | transparence des communes | ignoré (hors sujet) |

## 7. Points méthodologiques

À citer dans un rapport :

- **Les sièges sont estimés.** Tafra publie les voix et les sièges *à pourvoir*, pas les sièges gagnés. Le pipeline
  applique la règle légale de chaque scrutin (`config/electoral_rules.yaml`). Il retrouve les sièges officiels de 2016
  et s'en écarte d'un siège sur 395 en 2021, parce que le nombre d'inscrits, utilisé par le quotient de 2021, est estimé.
- **Les inscrits** ne sont publiés qu'en 2011. Ensuite, ils sont estimés par exprimés ÷ taux de participation. C'est une
  borne basse, car les bulletins nuls ne sont pas publiés. La participation nationale est la moyenne pondérée des taux publiés.
- **2011** : seules les listes locales sont dans le fichier (305 sièges). La Chambre compte 395 sièges à partir de 2016.
- **2026** : résultats **provisoires**. Les règles de 2021 sont supposées inchangées (modifiable dans `electoral_rules.yaml`).
- **Comparabilité** : les 92 circonscriptions locales gardent les mêmes identifiants de 2011 à 2026. Celles de 2011 sont
  rattachées aux 12 régions du découpage de 2015.
- **Statistiques** : uniquement descriptives, sur les 92 circonscriptions. Elles décrivent les écarts mais ne les expliquent pas.

## 8. Assistant IA (RAG)

La page **Assistant** est accessible depuis le menu ou le bouton **« Une question ? »** présent sur chaque page. Elle
permet à un non-spécialiste de poser ses questions. Les réponses sont en mots simples, **dans la langue de la question**,
tirées **uniquement des données**, avec des liens « Explorer » et la liste des sources.

1. **Base de connaissances** (`backend/app/services/rag.py`) : environ 220 fiches texte, construites à partir des tables du
   pipeline (élections, partis, régions, circonscriptions, gouvernements, règles électorales, statistiques) et du guide.
2. **Recherche** : chaque fiche est transformée en vecteur avec `text-embedding-3-small`. Les vecteurs sont mis en cache
   dans `data/processed/rag_index.npz`, qui est recalculé automatiquement quand les données changent. Pour chaque
   question, l'assistant retient les 8 fiches les plus proches (similarité cosinus) et un résumé national.
3. **Réponse** : `gpt-5.4-mini` rédige la réponse sous des consignes strictes : neutralité politique, aucun chiffre
   inventé, aucune explication causale, sièges présentés comme estimés.

Pour l'activer, mettez votre clé dans `OPENAI_API_KEY` (`backend/.env`) et redémarrez l'API. Sans clé, `/api/ask`
répond `503` et le reste du site fonctionne normalement.

## 9. API

| Endpoint | Rôle |
|---|---|
| `GET /api/health` | état + années disponibles |
| `GET /api/meta` | années, régions, partis (noms FR/AR, couleurs), règles de chaque scrutin |
| `GET /api/overview?year=2021` | indicateurs clés, résultats nationaux, interprétations automatiques |
| `GET /api/trends` | séries toutes années (voix, sièges, participation, volatilité, bascules) |
| `GET /api/regions?year=` | résultats et participation par région |
| `GET /api/constituencies?year=&region=&q=&party=&flipped=1` | liste filtrable des circonscriptions |
| `GET /api/constituencies/<circ_id>` | détail et historique d'une circonscription |
| `GET /api/parties/<code>?year=` | profil d'un parti |
| `GET /api/governments` | gouvernements et composition partisane |
| `GET /api/simulate?year=&quota=valid\|registered&threshold=0.03` | simulateur de sièges |
| `GET /api/stats?year=` | statistique descriptive (unité : circonscription locale) |
| `POST /api/ask` `{question, history}` | assistant RAG |
| `GET /api/quality` | rapport complet du pipeline |
| `GET /api/download/<table>.csv` | export d'une table nettoyée |

## 10. Tests

```bash
# backend : 31 tests (allocation des sièges, nettoyage, indicateurs, API, assistant sans appel OpenAI)
cd backend
python -m pytest -q          # ou .venv\Scripts\python -m pytest -q

# frontend : vérification des types et build de production
cd frontend
npm run typecheck
npm run build
```

Les tests tournent sur les vrais fichiers de `data/raw/` et n'ont pas besoin de clé OpenAI.

## 11. Où modifier quoi ?

| Je veux… | Fichier |
|---|---|
| ajouter un scrutin | déposer `parlement-elections-AAAA-….xlsx` dans `backend/data/raw/`, ajouter sa règle dans `config/electoral_rules.yaml`, relancer le pipeline |
| changer la règle de sièges d'une année | `backend/config/electoral_rules.yaml` |
| fusionner deux codes de parti, changer une couleur | `backend/config/parties.yaml` |
| reconnaître une nouvelle colonne Tafra | `backend/config/column_mapping.yaml` |
| ajouter un contrôle qualité | `backend/pipeline/steps/s4_validate.py` |
| ajouter un indicateur | `backend/pipeline/steps/s5_metrics.py` puis `backend/app/services/analytics.py` |
| changer les textes d'interprétation | `backend/app/services/insights.py` |
| changer le comportement de l'assistant | `backend/app/services/rag.py` |
| ajouter une page au tableau de bord | `frontend/app/<page>/page.tsx` + lien dans `frontend/components/Shell.tsx` |

## 12. Documentation

| Document | Pour qui | Contenu |
|---|---|---|
| [HOW_TO_RUN.md](HOW_TO_RUN.md) | qui installe le projet | installation pas à pas, Windows et macOS / Linux, dépannage (en anglais) |
| [DASHBOARD_GUIDE.md](DASHBOARD_GUIDE.md) | non-spécialistes | chaque page et chaque graphique expliqués simplement |
| [docs/PIPELINE.md](docs/PIPELINE.md) | développeurs, data | pipeline, nettoyage, règles de sièges, indicateurs |

## 13. Licence et sources

Données : **[TAFRA](https://tafra.ma/donnees/)**, licence Creative Commons **CC BY 4.0**. La réutilisation est libre à
condition de citer la source.

Les sièges, inscrits et indicateurs présentés sont des **estimations calculées par ce projet**. Ce ne sont pas des
résultats officiels.
