"""Copy the small tables from the full generated dataset into data/ so the notebook runs without the 1.5 GB folder.
usage: python src/make_summaries.py <path-to-scpc_dataset> [detector_results.csv]"""
import csv, json, os, shutil, sys

ds = sys.argv[1]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
raw, proc = os.path.join(root, 'data', 'raw'), os.path.join(root, 'data', 'processed')
os.makedirs(raw, exist_ok=True); os.makedirs(proc, exist_ok=True)

for f in ('customers_raw.csv', 'customers_clean.csv', 'customers_answer_key.csv'):
    shutil.copy(os.path.join(ds, 'tables', f), os.path.join(raw, f))
shutil.copy(os.path.join(ds, 'labels', 'index.csv'), os.path.join(proc, 'photos_index.csv'))
shutil.copy(os.path.join(ds, 'dataset_card.json'), os.path.join(proc, 'dataset_card.json'))

with open(os.path.join(ds, 'jobs', 'jobs.jsonl'), encoding='utf8') as f, \
     open(os.path.join(proc, 'jobs_summary.csv'), 'w', newline='', encoding='utf8') as g:
    w = csv.writer(g)
    w.writerow(['job_id', 'customer_id', 'template', 'fabric', 'cloth_length_in', 'cloth_width_in', 'cloth_area_in2',
                'pieces_count', 'pieces_area_in2', 'best_possible_utilization_pct', 'every_piece_fits_alone', 'case'])
    for line in f:
        j = json.loads(line)
        c = j['cloth']
        w.writerow([j['job_id'], j['customer_id'], j['template'], c['fabric'], c['length_in'], c['width_in'], c['area_in2'],
                    j['pieces_count'], j['pieces_area_in2'], j['best_possible_utilization_pct'], j['every_piece_fits_alone'], j['case']])

if len(sys.argv) > 2:
    shutil.copy(sys.argv[2], os.path.join(proc, 'detector_test_results.csv'))
print('done:', sorted(os.listdir(raw)), sorted(os.listdir(proc)))
