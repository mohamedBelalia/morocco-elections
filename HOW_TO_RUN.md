# How to run the project

Dashboard of the Moroccan legislative elections, 2011 – 2026. The project has two parts that run at the same time:

- **backend/**: Python. It cleans the election data and serves it through an API on `http://localhost:5000`.
- **frontend/**: Next.js. The dashboard you open in the browser, on `http://localhost:3000`.

You need **two terminals**, one for each part. Setting it up the first time takes about 10 minutes.

---

## 1. Install the requirements (once)

| Tool | Version | Check it with | Download |
|---|---|---|---|
| Python | 3.10 or newer | `python --version` | https://www.python.org/downloads/ (on Windows, tick **"Add python.exe to PATH"** during installation) |
| Node.js | 20 or newer | `node --version` | https://nodejs.org/ (take the **LTS** version) |

On Windows, if `python` is not found, try `py` instead, and use `py` wherever these instructions say `python`.

---

## 2. Start the backend (terminal 1)

Open a terminal **in the `backend` folder** of the project.

**Windows (PowerShell)**

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
.venv\Scripts\python -m pipeline.run
.venv\Scripts\python run.py
```

**macOS / Linux**

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env
.venv/bin/python -m pipeline.run
.venv/bin/python run.py
```

What each line does:
1. creates a private Python environment for the project (`.venv`);
2. installs the libraries (pandas, Flask…);
3. creates the settings file `.env`;
4. runs the data pipeline: it reads the Excel files in `data/raw/` and writes the cleaned tables to `data/processed/` (a few seconds);
5. starts the API.

The backend is ready when you see `Running on http://127.0.0.1:5000`. **Leave this terminal open.**

---

## 3. Start the dashboard (terminal 2)

Open a **second** terminal **in the `frontend` folder**.

**Windows (PowerShell)**

```powershell
copy .env.local.example .env.local
npm install
npm run dev
```

**macOS / Linux**

```bash
cp .env.local.example .env.local
npm install
npm run dev
```

`npm install` downloads the libraries (1 – 3 minutes the first time). When you see `Ready`, open
**http://localhost:3000** in your browser. **Leave this terminal open too.**

---

## 4. Optional: the AI assistant

The **Assistant** page answers questions using OpenAI. It needs **your own OpenAI API key**, which is not
included in the zip. Without a key, everything else works and only the assistant shows an error message.

1. Create a key on https://platform.openai.com/api-keys (an OpenAI account with credit is required).
2. Open `backend/.env` in a text editor and fill in this line:
   ```
   OPENAI_API_KEY=sk-...your key...
   ```
3. Stop the backend (`Ctrl + C` in terminal 1) and start it again with the last command of step 2 (`... run.py`).

The first question takes about 15 seconds while the assistant prepares its data; the next ones are faster.
Each question costs a fraction of a cent. **Never share or publish your key.**

---

## 5. Next time

The installation is done, so you only need two commands:

| | Windows | macOS / Linux |
|---|---|---|
| Terminal 1, in `backend` | `.venv\Scripts\python run.py` | `.venv/bin/python run.py` |
| Terminal 2, in `frontend` | `npm run dev` | `npm run dev` |

To stop, press `Ctrl + C` in each terminal.

---

## 6. If something goes wrong

| Problem | Solution |
|---|---|
| `python` or `py` is not recognised | Reinstall Python and tick **"Add python.exe to PATH"**, then open a new terminal. |
| The dashboard shows **"API injoignable"** | The backend is not running: start it (step 2) and reload the page. |
| The dashboard says there is no processed data | Run the pipeline again in `backend`: `.venv\Scripts\python -m pipeline.run` (macOS / Linux: `.venv/bin/python -m pipeline.run`). |
| `EADDRINUSE` / **port 3000 already in use** | Another copy of the dashboard is still running: close its terminal. Or use port 3001: in `backend/.env` set `CORS_ORIGINS=http://localhost:3001`, restart the backend, run `npm run dev -- -p 3001` and open http://localhost:3001. |
| **Port 5000 already in use** (often on macOS, used by AirPlay) | In `backend/.env` set `PORT=5001`, and in `frontend/.env.local` set `NEXT_PUBLIC_API_URL=http://localhost:5001`. Restart both. |
| The assistant says `OPENAI_API_KEY` is missing | Add your key to `backend/.env` (step 4) and restart the backend. |
| `npm install` fails | Check that `node --version` is 20 or newer, then delete the `node_modules` folder if one exists and try again. |

Optional check: in `backend`, run `.venv\Scripts\python -m pytest -q` (macOS / Linux: `.venv/bin/python -m pytest -q`).
All tests should pass.

---

## More information

- **README.md**: technical documentation (architecture, API, methodology).
- **DASHBOARD_GUIDE.md**: what each page and chart of the dashboard means, for non-specialists (in French).
- **docs/Presentation_Elections_Maroc.pptx**: the project presentation.

Data: Tafra (tafra.ma), licence CC BY 4.0.
