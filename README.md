<p align="center">
  <img src="docs/assets/banner.png" alt="ScreenWeave — turn a screenshot of any interface into an editable website, then export real code" width="100%">
</p>

<p align="center">
  <a href="https://screen-weave.vercel.app"><img alt="Live app" src="https://img.shields.io/badge/live-screen--weave.vercel.app-d8ec9b?style=for-the-badge&labelColor=0b1412"></a>
  <a href="https://github.com/AyushPandey218/ScreenWeave/actions/workflows/checks.yml"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/AyushPandey218/ScreenWeave/checks.yml?branch=main&style=for-the-badge&label=checks&labelColor=0b1412"></a>
  <img alt="React + TypeScript" src="https://img.shields.io/badge/React_19-TypeScript-8fd3ff?style=for-the-badge&logo=react&logoColor=white&labelColor=0b1412">
  <img alt="FastAPI + OpenCV" src="https://img.shields.io/badge/FastAPI-OpenCV-7ee0b0?style=for-the-badge&logo=fastapi&logoColor=white&labelColor=0b1412">
  <img alt="Licence" src="https://img.shields.io/badge/licence-MIT-ffc861?style=for-the-badge&labelColor=0b1412">
</p>

<p align="center">
  <b>A screenshot is the starting point.</b><br>
  Upload a PNG or JPEG of an interface, refine the layers it finds, and leave with HTML/CSS or a React project.
</p>

<p align="center">
  <a href="https://screen-weave.vercel.app"><b>▶ Open ScreenWeave</b></a>
  &nbsp;·&nbsp;
  <a href="https://screen-weave.vercel.app/examples">Examples</a>
  &nbsp;·&nbsp;
  <a href="https://screenweave-api.onrender.com/dashboard">Backend dashboard</a>
  &nbsp;·&nbsp;
  <a href="docs/evaluation/README.md">Evaluation</a>
</p>

<table>
  <tr>
    <td width="58%" valign="middle">
      <a href="https://screen-weave.vercel.app"><img src="docs/assets/preview.webp" alt="ScreenWeave home page and editor, comparing an original screenshot with its reconstruction" width="100%"></a>
    </td>
    <td width="42%" valign="middle">
      <h2>From pixels<br>to editable code.</h2>
      <p>🧩 Text, controls, cards and images found for you<br>✏️ A visual editor to fix the details<br>📦 HTML/CSS, React, Tailwind, Vue, Svelte or Next.js out</p>
    </td>
  </tr>
</table>

> Experimental reconstruction, not a pixel-perfect clone. ScreenWeave uses pretrained RapidOCR and computer-vision heuristics, and keeps you in the editing loop. **No paid inference API is needed**, and the backend runs on CPU.

---

## ✨ Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Reconstruct</h3>
      Finds text, buttons, inputs, containers and photo regions, and estimates colours, corner radii, font size, weight and font family (system fonts plus six popular web fonts). Textured areas are kept as image crops.
    </td>
    <td width="50%" valign="top">
      <h3>✏️ Refine</h3>
      Drag, resize, align and edit every layer, with undo/redo and arrow-key nudging. Review mode walks you through the layers the detector was unsure about. Add missing elements or re-run detection on just one region.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🔍 Compare and check</h3>
      Slide between the original and your draft, or overlay them. Quality checks highlight pixel differences, overflow and tiny text.
    </td>
    <td valign="top">
      <h3>🔤 Editable text inside images</h3>
      OCR finds lettering inside a picture, OpenCV inpainting rebuilds the background, and the words come back as separate text layers. Preview first; undo any time.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>📦 Real code out</h3>
      Download static HTML/CSS, a React + TypeScript + Vite project, React + Tailwind, Vue 3, Svelte 5, or a Next.js app that builds to a static site. Tick **Add a dark mode version** and every export also gets dark colours, worked out from yours with readable text, that follow the visitor's system setting. Any of them can also open straight in StackBlitz to run in the browser. Text comes out as headings, paragraphs, menu links and lists where it can be told apart. React exports share typed components such as <code>ReconstructedButton</code> and <code>ReconstructedCard</code>.
    </td>
    <td valign="top">
      <h3>🔒 Your projects stay with you</h3>
      Projects live in your browser's IndexedDB, with no account. The backend doesn't keep uploaded images, and backups are a single <code>.screenweave.json</code> file.
    </td>
  </tr>
</table>

## 🖥️ Screens

<p align="center">
  <img src="docs/assets/screen-home.webp" width="49%" alt="Home page with the animated reconstruction demo">
  <img src="docs/assets/screen-editor.webp" width="49%" alt="Editor comparing the original screenshot with the draft">
</p>
<p align="center">
  <img src="docs/assets/screen-examples.webp" width="49%" alt="Examples gallery with a before/after slider">
  <img src="docs/assets/screen-projects.webp" width="49%" alt="Projects saved in the browser">
</p>
<p align="center"><sub>Home · Editor (compare original) · Examples gallery · Projects</sub></p>

## ⚙️ How it works

```mermaid
flowchart LR
    A[PNG / JPEG] --> B[Validate upload]
    B --> C[RapidOCR text detection]
    C --> D[Media and shape detection]
    D --> E[Typography and component heuristics]
    E --> F[Editable layout JSON]
    F --> G[Visual editor]
    G --> H[HTML / React / Tailwind / Vue / Svelte / Next.js]
    G --> I[Optional text extraction]
    I --> G
```

| Step | What happens |
|---|---|
| **Read the text** | RapidOCR (ONNX Runtime, CPU) finds words and their boxes. |
| **Find the shapes** | OpenCV edges and contours are fitted as rounded rectangles or ellipses; photos and textured areas become image crops. |
| **Name the parts** | Heuristics decide what each box is: a container holds other boxes, a box with one centred label is a button, and so on. |
| **Edit** | Everything lands in a versioned layout JSON that the editor changes; `/render` turns it back into every export (`?only=vue` builds just one; `&files=true` returns its files unzipped). |

## 📏 Measured results

![Visual-error and processing-time comparison](docs/evaluation/comparison.png)

Exploratory results on **six synthetic screenshots**, compared with baseline commit `23c5ebd` in the same local OCR environment:

| Metric | Baseline | Current |
|---|---:|---:|
| Mean per-case RGB MAE, 0–255 ↓ | 23.953 | 7.092 |
| Mean per-case median reconstruction time, seconds | 2.466 | 2.542 |

Most of the improvement comes from keeping textured image regions. Login and rounded-control errors were unchanged. Three timing runs per case exclude exports, network latency and hosted start-up.

**These are development fixtures, not a held-out real-world benchmark.** They don't establish model accuracy, generalisation or production latency. Text extraction and responsive stacking were off for this comparison. [Methodology](docs/evaluation/README.md) · [CSV](docs/evaluation/results.csv) · [Raw data](docs/evaluation/results.json) · [Visual examples](docs/evaluation/visual-comparison.png)

## 🚀 Try it

1. Open **[screen-weave.vercel.app](https://screen-weave.vercel.app)** — no account needed.
2. Upload a screenshot (or paste one with Ctrl/⌘+V), or start from one of the [six examples](https://screen-weave.vercel.app/examples).
3. Fix what it got wrong in the editor, then open **Export** for HTML/CSS, React, React + Tailwind, Vue, Svelte or Next.js.

Clear, simple screens work best: forms, cards, readable text and visible borders. The free backend can sleep when idle, so the first request may take a little longer.

## 🛠️ Built with (all free)

| Part | Tool |
|---|---|
| Frontend | React 19 + TypeScript 5.9 + Vite 7, custom CSS, projects in IndexedDB |
| Backend | Python 3.12, FastAPI, Uvicorn |
| Vision | RapidOCR on ONNX Runtime (CPU), OpenCV, Pillow |
| Exports | Generated HTML/CSS, React + TypeScript + Vite, React + Tailwind CSS 4 |
| Hosting | Vercel (frontend) and Render (backend, Docker) |

## ⚠️ Practical limits

- PNG/JPEG up to 5 MiB and 4 megapixels; one reconstruction runs at a time.
- Up to 500 editable elements; large embedded images may be downscaled.
- Text recognition, fonts, image boundaries and component types are estimates.
- Inpainting can damage busy backgrounds, so preview before applying.
- Clearing browser data removes local projects; download backups to keep them.
- Exports give you the appearance, not sign-in, payments or backend logic.

## 👩‍💻 Develop

Needs Python 3.12 and Node.js 20.19+ or 22.12+.

```bash
git clone https://github.com/AyushPandey218/ScreenWeave.git
cd ScreenWeave
python -m venv .venv
# Windows: .venv\Scripts\activate   ·   macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements-ocr.txt
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

In another terminal:

```bash
cd frontend
npm ci
npm run dev
```

The frontend uses `http://127.0.0.1:8000` by default; copy `frontend/.env.example` to `frontend/.env` to change `VITE_API_URL`. Linux also needs the OpenCV system libraries and Liberation fonts (see the [Dockerfile](backend/Dockerfile)).

<details>
<summary><b>Tests</b></summary>

```bash
pip install httpx
python -m unittest discover -s backend -p "test_*.py"
npm --prefix frontend run build
```

Browser tests and contribution notes: [`CONTRIBUTING.md`](CONTRIBUTING.md). Evaluation scripts: [`scripts/`](scripts).
</details>

<details>
<summary><b>Deployment</b></summary>

- **Vercel:** root `frontend`, build `npm run build`, output `dist`; set `VITE_API_URL` before building.
- **Render:** use `render.yaml` and the backend Dockerfile; set `ALLOWED_ORIGINS` to your exact frontend origin, without a trailing slash.
- **Backend routes:** `/health`, `/dashboard`, `/docs`, `/reconstruct`, `/render`, `/extract-text`.

Full guide: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
</details>

<details>
<summary><b>Project layout</b></summary>

```text
backend/        API, OCR, detection and exporters
frontend/       Editor, local projects and quality checks
scripts/        Evaluation and chart generation
tests/fixtures/ Synthetic screenshots
docs/           Deployment notes and measured results
```
</details>

## 🔭 Research direction

Next: an annotated real-world screenshot set split by unseen template family; component precision/recall/IoU; OCR character error rate; and human correction effort. A lightweight trained UI detector and learned background cleanup remain future work. Training curves will be reported only after an actual training experiment.

## 📄 Licence

[MIT](LICENSE).

<p align="center"><sub>ScreenWeave · FROM PIXELS TO EDITABLE CODE · built by <a href="https://github.com/AyushPandey218">Ayush Pandey</a></sub></p>
