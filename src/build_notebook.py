"""Write notebooks/01_eda.ipynb (run it afterwards with nbclient). Keeping the cells here makes the notebook easy to rebuild."""
import os, nbformat as nbf

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
nb = nbf.v4.new_notebook()
C = []
md = lambda s: C.append(nbf.v4.new_markdown_cell(s))
code = lambda s: C.append(nbf.v4.new_code_cell(s))

md("""# Smart Cloth Pattern Cutter: data understanding and EDA (Assignment 3)
This notebook makes every number and figure in the Assignment 3 report.
Data: our own synthetic dataset, made by `src/generate_dataset.py` (seed 2026). Run `src/make_summaries.py` first to copy its small tables into `data/`.""")
code("""import json, os
import numpy as np, pandas as pd, matplotlib.pyplot as plt, seaborn as sns
sns.set_theme(style='whitegrid', font_scale=0.95)
NAVY, MAROON, GOLD, GREEN = '#262262', '#7f151a', '#bf8b2e', '#00a650'
PAL = [NAVY, GOLD, MAROON, GREEN, '#7a78c2']
FIG = '../reports/figures'; os.makedirs(FIG, exist_ok=True)
OUT = {}   # numbers quoted in the report
def save(fig, name):
    fig.tight_layout(); fig.savefig(f'{FIG}/{name}.png', dpi=170, bbox_inches='tight'); plt.show()
photos = pd.read_csv('../data/processed/photos_index.csv')
det = pd.read_csv('../data/processed/detector_test_results.csv')
raw = pd.read_csv('../data/raw/customers_raw.csv', dtype=str)
clean = pd.read_csv('../data/raw/customers_clean.csv')
key = pd.read_csv('../data/raw/customers_answer_key.csv')
jobs = pd.read_csv('../data/processed/jobs_summary.csv')
card = json.load(open('../data/processed/dataset_card.json'))
print(photos.shape, det.shape, raw.shape, clean.shape, key.shape, jobs.shape)""")

md("## 1. Data quality audit")
code("""q = {}
q['photo_rows'] = len(photos); q['photo_missing_cells'] = int(photos.drop(columns=['occluder']).isna().sum().sum())
q['photo_dup_images'] = int(photos['image'].duplicated().sum())
q['occluder_share'] = round(photos['occluder'].notna().mean()*100, 1)
q['cut_off_share'] = round((photos['cut_off'].astype(str)=='True').mean()*100, 1)
q['difficulty_pct'] = (photos['difficulty'].value_counts(normalize=True)*100).round(1).to_dict()
q['typed_case_pct'] = (photos['typed_case'].value_counts(normalize=True)*100).round(1).to_dict()
q['split_counts'] = photos['split'].value_counts().to_dict()
# customers: raw vs clean
num = [c for c in clean.columns if c.endswith('_in')]
q['raw_rows'], q['clean_rows'] = len(raw), len(clean)
q['raw_missing_cells'] = int((raw[num].isna()).sum().sum())
q['raw_dup_rows'] = int(raw.duplicated().sum())
q['issues'] = key['issue'].value_counts().to_dict()
q['gender_labels_raw'] = raw['gender'].value_counts().to_dict()
r = raw[num].apply(pd.to_numeric, errors='coerce')
lo, hi = clean[num].quantile(0.25)-3*(clean[num].quantile(0.75)-clean[num].quantile(0.25)), clean[num].quantile(0.75)+3*(clean[num].quantile(0.75)-clean[num].quantile(0.25))
q['raw_outlier_cells_3iqr'] = int(((r < lo) | (r > hi)).sum().sum())
q['jobs_case'] = jobs['case'].value_counts().to_dict()
q['template_counts'] = clean['template'].value_counts().to_dict()
q['gender_counts'] = clean['gender'].value_counts().to_dict()
OUT['quality'] = q; q""")

md("## 2. Summary statistics")
code("""desc = photos[['real_length_in','real_width_in','contrast_deltaE','pitch_deg','blur_sigma']].describe().T.round(2)
OUT['photo_desc'] = desc[['mean','std','min','50%','max']].to_dict('index'); display(desc)
cdesc = clean.groupby('gender')[['height_in','chest_in','waist_in','hip_in','shoulder_in','sleeve_in']].agg(['mean','std']).round(2)
OUT['cust_desc'] = {g: {c: [cdesc.loc[g,(c,'mean')], cdesc.loc[g,(c,'std')]] for c in ['height_in','chest_in','waist_in','hip_in','shoulder_in','sleeve_in']} for g in ['M','F']}
display(cdesc)
d = det.merge(photos, on='image')
OUT['det'] = {'n': len(d), 'mean_iou': round(d.iou.mean(),3), 'median_iou': round(d.iou.median(),3),
  'share_ge_090': round((d.iou>=0.9).mean()*100,1), 'mean_ms': round(d.ms.mean(),0),
  'q1': round(d.iou.quantile(.25),3), 'q3': round(d.iou.quantile(.75),3), 'min': round(d.iou.min(),3),
  'share_lt_05': round((d.iou<0.5).mean()*100,1)}
OUT['det']""")

md("## 3. Figures")
code("""# Fig 1: what is in the photo dataset (class balance)
fig, ax = plt.subplots(1, 2, figsize=(10, 3.6))
ct = pd.crosstab(photos.background, photos.difficulty)[['easy','medium','hard']]
ct.plot.barh(stacked=True, ax=ax[0], color=[GREEN, GOLD, MAROON], width=.7)
ax[0].set_title('Photos by table type and difficulty'); ax[0].set_xlabel('Number of photos'); ax[0].set_ylabel('Table type (background)')
ax[0].legend(title='Difficulty', fontsize=8)
tc = photos.typed_case.value_counts()
ax[1].barh(tc.index.str.replace('_',' '), tc.values, color=NAVY); ax[1].set_xscale('log')
ax[1].set_title('Typed cloth size: right vs wrong'); ax[1].set_xlabel('Number of photos (log scale)'); ax[1].set_ylabel('Typed size case')
for i, v in enumerate(tc.values): ax[1].text(v, i, f' {v}', va='center', fontsize=8)
save(fig, 'fig1_balance')""")
code("""# Fig 2: target variables - true cloth size, and how much of the photo the cloth fills
fig, ax = plt.subplots(1, 2, figsize=(10, 3.4))
ax[0].hist(photos.real_length_in, bins=40, color=NAVY, alpha=.85, label='Length')
ax[0].hist(photos.real_width_in, bins=40, color=GOLD, alpha=.85, label='Width')
ax[0].set_title('True cloth size (target for measuring)'); ax[0].set_xlabel('Inches'); ax[0].set_ylabel('Number of photos'); ax[0].legend()
ax[1].hist(photos.contrast_deltaE, bins=40, color=MAROON)
ax[1].axvline(25, color='k', ls='--', lw=1); ax[1].text(26, ax[1].get_ylim()[1]*.9, 'below 25 = hard', fontsize=8)
ax[1].set_title('Colour difference between cloth and table'); ax[1].set_xlabel('Contrast (ΔE, CIELAB)'); ax[1].set_ylabel('Number of photos')
save(fig, 'fig2_targets')""")
code("""# Fig 3: does contrast change how well the app finds the cloth?
d['contrast_band'] = pd.cut(d.contrast_deltaE, [0, 15, 25, 40, 60, 200], labels=['<15','15-25','25-40','40-60','60+'])
fig, ax = plt.subplots(1, 2, figsize=(10, 3.6))
ax[0].scatter(d.contrast_deltaE, d.iou, s=8, alpha=.45, color=NAVY)
ax[0].axhline(.9, color=GREEN, ls='--', lw=1.2); ax[0].text(d.contrast_deltaE.max(), .905, 'goal 0.90', ha='right', fontsize=8, color=GREEN)
ax[0].set_ylim(0, 1.02); ax[0].set_title('Shape match vs contrast (test photos)'); ax[0].set_xlabel('Contrast (ΔE)'); ax[0].set_ylabel('IoU with true cloth outline')
g = d.groupby('contrast_band', observed=True).iou.agg(['mean','count'])
ax[1].bar(g.index.astype(str), g['mean'], color=GOLD)
for i,(m,n) in enumerate(zip(g['mean'], g['count'])): ax[1].text(i, m+.005, f'{m:.3f}\\nn={n}', ha='center', fontsize=8)
ax[1].set_ylim(.5, 1); ax[1].set_title('Average IoU by contrast band'); ax[1].set_xlabel('Contrast band (ΔE)'); ax[1].set_ylabel('Mean IoU')
save(fig, 'fig3_contrast_iou')
OUT['corr_contrast_iou'] = round(d[['contrast_deltaE','iou']].corr(method='spearman').iloc[0,1], 3)
OUT['iou_by_band'] = g.round(3).to_dict('index')""")
code("""# Fig 4: hand / tape on the cloth, corner cut off, difficulty
d['condition'] = np.select([d.cut_off.astype(str)=='True', d.occluder.notna()], ['corner cut off', 'hand or tape on top'], 'clean photo')
order = ['clean photo','hand or tape on top','corner cut off']
fig, ax = plt.subplots(figsize=(8, 3.2))
sns.boxplot(data=d, y='condition', x='iou', order=order, ax=ax, color=GOLD, fliersize=2, width=.55)
ax.axvline(.9, color=GREEN, ls='--', lw=1.2)
ax.set_title('Shape match by photo condition (test photos)'); ax.set_xlabel('IoU with true cloth outline'); ax.set_ylabel('Photo condition')
save(fig, 'fig4_condition_iou')
OUT['iou_by_condition'] = d.groupby('condition').iou.agg(['mean','median','count']).round(3).to_dict('index')
OUT['iou_by_difficulty'] = d.groupby('difficulty').iou.agg(['mean','count']).round(3).to_dict('index')
OUT['iou_by_background'] = d.groupby('background').iou.agg(['mean','count']).round(3).to_dict('index')""")
code("""# Fig 5: body sizes - how strongly do they move together?
cols = ['height_in','chest_in','waist_in','hip_in','shoulder_in','neck_in','sleeve_in']
cm = clean[cols].corr().round(2); cm.index = cm.columns = [c.replace('_in','') for c in cols]
fig, ax = plt.subplots(1, 2, figsize=(10.5, 3.9))
sns.heatmap(cm, annot=True, fmt='.2f', cmap='Blues', ax=ax[0], cbar=False, annot_kws={'size':7})
ax[0].set_title('Correlation between body sizes (10,000 customers)'); ax[0].set_xlabel('Body size'); ax[0].set_ylabel('Body size')
for g_, col in (('M', NAVY), ('F', MAROON)):
    s = clean[clean.gender==g_]; ax[1].scatter(s.chest_in, s.shoulder_in, s=4, alpha=.25, color=col, label={'M':'Men','F':'Women'}[g_])
ax[1].set_title('Chest vs shoulder'); ax[1].set_xlabel('Chest (in)'); ax[1].set_ylabel('Shoulder (in)'); ax[1].legend(markerscale=4)
save(fig, 'fig5_body_corr')
OUT['corr_chest'] = cm['chest'].to_dict()""")
code("""# Fig 6: problems in the raw customer table, and cloth vs pieces area in the cutting jobs
fig, ax = plt.subplots(1, 2, figsize=(10.5, 3.6))
iss = key.issue.value_counts()
ax[0].barh(iss.index.str.replace('_',' '), iss.values, color=MAROON)
for i, v in enumerate(iss.values): ax[0].text(v, i, f' {v}', va='center', fontsize=8)
ax[0].set_title('Problems found in raw customer table'); ax[0].set_xlabel('Number of cells or rows'); ax[0].set_ylabel('Problem type')
ax[0].set_xlim(0, iss.max()*1.18)
jobs['need_pct'] = jobs.pieces_area_in2 / jobs.cloth_area_in2 * 100
for c, col in (('normal', GREEN), ('tight', GOLD), ('too_small_by_area', MAROON)):
    ax[1].hist(jobs.loc[jobs.case==c, 'need_pct'], bins=np.arange(58, 134, 1.5), alpha=.9, color=col, label=c.replace('_',' '))
ax[1].axvline(100, color='k', ls='--', lw=1)
ax[1].set_title('Pieces area as % of cloth area (10,000 jobs)'); ax[1].set_xlabel('Pieces area ÷ cloth area (%)'); ax[1].set_ylabel('Number of jobs'); ax[1].legend(fontsize=8)
save(fig, 'fig6_quality_jobs')
OUT['need_pct_by_case'] = jobs.groupby('case').need_pct.describe()[['min','50%','max']].round(1).to_dict('index')""")
code("""# Check against real-world numbers: heights vs NCD-RisC averages for Pakistan, sizes vs our size chart
OUT['height_mean_in'] = clean.groupby('gender').height_in.mean().round(2).to_dict()
chart = pd.read_csv('../data/raw/size_chart.csv')
inside = {}
for g_ in ['M','F']:
    c = chart[chart.gender==g_]; s = clean[clean.gender==g_]
    inside[g_] = round(((s.chest_in >= c.chest_in.min()-2) & (s.chest_in <= c.chest_in.max()+2)).mean()*100, 1)
OUT['chest_inside_chart_pct'] = inside
json.dump(OUT, open('../reports/eda_numbers.json','w'), indent=1, default=str); print(json.dumps(OUT, indent=1, default=str)[:3000])""")
nb.cells = C
nb.metadata['kernelspec'] = {'name': 'python3', 'display_name': 'Python 3', 'language': 'python'}
os.makedirs(os.path.join(root, 'notebooks'), exist_ok=True)
nbf.write(nb, os.path.join(root, 'notebooks', '01_eda.ipynb'))
print('notebook written')
