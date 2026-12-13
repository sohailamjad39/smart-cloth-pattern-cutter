# Smart Cloth Pattern Cutter

NUTECH · Data Science (theory) · Complex Computing Problem (CCP) / Semester Project · Fall 2026

A tailor takes a photo of a cloth lying flat. The app finds the cloth's 4 corners, turns pixels into inches, draws the dress pattern pieces (kurta, qameez, shalwar) from the customer's body sizes, and places them on the cloth so that less cloth is wasted. It shows the plan on top of the photo and exports a real-size PDF.

## Folder structure

| Folder | What is inside |
|---|---|
| `data/raw/` | Small source tables: size chart, fabric catalogue, dress templates, 40 sample customers, 3 worked jobs, and our 10,000-customer tables (raw, clean, answer key) |
| `data/processed/` | `photos_index.csv` (one row per photo), `jobs_summary.csv`, `detector_test_results.csv`, `dataset_card.json` |
| `data/sample/` | 6 example photos with their labels and masks |
| `notebooks/01_eda.ipynb` | Data quality checks, statistics and all figures for Assignment 3 |
| `src/` | `generate_dataset.py` (makes the full dataset), `make_summaries.py`, `build_notebook.py`, `app_screenshots.py` |
| `tests/` | Detector test on a full split, and tests for the pattern and placement code |
| `app/webapp/` | The web app (plain HTML/CSS/JavaScript) and a small Python server |
| `app/android/` | The Android app (a WebView shell around the same web app) |
| `reports/` | Assignment reports, figures and app screenshots |

The full dataset (1.49 GB: 7,500 photos, 15,000 masks, 80 videos, 10,000 cutting jobs) is **not** in the repository because of its size. Anyone can rebuild it exactly with the same seed.

## How to run

```bash
pip install -r requirements.txt

# 1. rebuild the full dataset (about 75 minutes on a normal laptop, 1.49 GB)
python src/generate_dataset.py --out scpc_dataset --images 7500 --videos 80 --customers 10000

# 2. test the app's cloth detector on all test photos (needs Node.js)
python tests/eval_detector_split.py scpc_dataset test data/processed/detector_test_results.csv

# 3. copy the small tables into data/ and run the EDA notebook
python src/make_summaries.py scpc_dataset data/processed/detector_test_results.csv
jupyter notebook notebooks/01_eda.ipynb

# 4. start the web app (opens http://127.0.0.1:8000)
cd app/webapp && python server.py --dataset ../../scpc_dataset
```

Android: open `app/android` in Android Studio, then run `tools/sync_android_assets.py` (or copy `app/webapp` into `app/src/main/assets/www`) and build.

## Data and privacy

All photos and customers are synthetic (made by our script). No real person's data is stored here. See the AI usage log in `AI_USAGE_LOG.md`.
