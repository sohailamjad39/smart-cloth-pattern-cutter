"""Build reports/Assignment-3_Report.docx. Every number comes from reports/eda_numbers.json (made by the notebook)."""
import json, os, re
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, Inches, RGBColor, Cm, Emu
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N = json.load(open(os.path.join(ROOT, 'reports', 'eda_numbers.json'), encoding='utf8'))
FIG = os.path.join(ROOT, 'reports', 'figures')
SHOT = os.path.join(ROOT, 'reports', 'screenshots')
REPO_URL = os.environ.get('REPO_URL', '[repository link: add after upload]')
NAVY = BLACK = RGBColor(0, 0, 0)
FONT = 'Times New Roman'

# ---------- short forms: full form is written only the first time a short form is used ----------
FULL = {
    'CCP': 'Complex Computing Problem', 'IoU': 'Intersection over Union', 'AI': 'Artificial Intelligence',
    'SAM': 'Segment Anything Model', 'EDA': 'Exploratory Data Analysis', 'CSV': 'Comma-Separated Values',
    'JSON': 'JavaScript Object Notation', 'COCO': 'Common Objects in Context', 'PDF': 'Portable Document Format',
    'PNG': 'Portable Network Graphics', 'ΔE': 'colour difference in the CIELAB colour space',
    'IQR': 'Interquartile Range', 'GB': 'gigabytes', 'ms': 'milliseconds', 'PDPB': 'Personal Data Protection Bill',
    'ML': 'Machine Learning', 'RGB': 'Red, Green, Blue',
}
seen = set()
def expand(text):
    def rep(m):
        k = m.group(1)
        if k in seen: return k
        seen.add(k); return f'{k} ({FULL[k]})'
    return re.sub(r'\[\[(.+?)\]\]', rep, text)

doc = Document()
sec = doc.sections[0]
sec.left_margin = sec.right_margin = Cm(2.2); sec.top_margin = sec.bottom_margin = Cm(2)
st = doc.styles['Normal']; st.font.name = FONT; st.font.size = Pt(11); st.font.color.rgb = BLACK
st.element.rPr.rFonts.set(qn('w:eastAsia'), FONT)
st.paragraph_format.space_after = Pt(4); st.paragraph_format.line_spacing = 1.1
for name, size in (('Heading 1', 14), ('Heading 2', 12), ('Title', 22)):
    s = doc.styles[name]; s.font.name = FONT; s.font.size = Pt(size); s.font.color.rgb = BLACK; s.font.bold = True; s.font.italic = False
    rf = s.element.rPr.rFonts
    for a in ('w:asciiTheme', 'w:hAnsiTheme', 'w:eastAsiaTheme', 'w:cstheme'): rf.attrib.pop(qn(a), None)
    for a in ('w:ascii', 'w:hAnsi', 'w:eastAsia', 'w:cs'): rf.set(qn(a), FONT)
for name in ('List Bullet', 'List Number'):
    doc.styles[name].font.name = FONT; doc.styles[name].font.color.rgb = BLACK

def para(text, bold_lead=None, style=None, size=None, italic=False, align=None, after=None):
    p = doc.add_paragraph(style=style)
    if bold_lead:
        r = p.add_run(expand(bold_lead)); r.bold = True
    r = p.add_run(expand(text)); r.italic = italic
    if size: r.font.size = Pt(size)
    if align: p.alignment = align
    if after is not None: p.paragraph_format.space_after = Pt(after)
    return p

def bullets(items):
    for it in items:
        if isinstance(it, tuple): para(it[1], bold_lead=it[0], style='List Bullet', after=2)
        else: para(it, style='List Bullet', after=2)

def shade(cell, hex_):
    tcPr = cell._tc.get_or_add_tcPr(); sh = OxmlElement('w:shd')
    sh.set(qn('w:val'), 'clear'); sh.set(qn('w:color'), 'auto'); sh.set(qn('w:fill'), hex_); tcPr.append(sh)

def table(head, rows, widths=None, size=9):
    t = doc.add_table(rows=1, cols=len(head)); t.style = 'Table Grid'; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(head):
        c = t.rows[0].cells[i]; c.text = ''; r = c.paragraphs[0].add_run(expand(h)); r.bold = True; r.font.size = Pt(size)

    for k, row in enumerate(rows):
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ''; p = cells[i].paragraphs[0]
            txt = expand(str(v))
            if txt.startswith('**'):
                r = p.add_run(txt.strip('*')); r.bold = True
            else:
                r = p.add_run(txt)
            r.font.size = Pt(size)
    if widths:
        for row in t.rows:
            for i, w in enumerate(widths): row.cells[i].width = Inches(w)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t


def link(p, text, url, size=None):
    """Clickable hyperlink, kept black and underlined (all report text is black)."""
    rid = p.part.relate_to(url, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', is_external=True)
    h = OxmlElement('w:hyperlink'); h.set(qn('r:id'), rid)
    r = OxmlElement('w:r'); rpr = OxmlElement('w:rPr')
    for tag, val in (('w:rFonts', None), ('w:color', '000000'), ('w:u', 'single')):
        e = OxmlElement(tag)
        if tag == 'w:rFonts':
            for a in ('w:ascii', 'w:hAnsi', 'w:cs'): e.set(qn(a), FONT)
        else: e.set(qn('w:val'), val)
        rpr.append(e)
    if size:
        sz = OxmlElement('w:sz'); sz.set(qn('w:val'), str(int(size * 2))); rpr.append(sz)
    r.append(rpr); t = OxmlElement('w:t'); t.text = text; t.set(qn('xml:space'), 'preserve'); r.append(t); h.append(r)
    p._p.append(h)
NB_URL = REPO_URL + '/blob/main/notebooks/01_eda.ipynb'
fig_no = [0]
def figure(path, caption, width=6.4, crop=None):
    if crop:
        im = Image.open(path); w, h = im.size
        box = tuple(int(v) for v in (crop[0]*w, crop[1]*h, crop[2]*w, crop[3]*h))
        tmp = path.replace('.png', '_crop.png'); im.crop(box).save(tmp); path = tmp
    doc.add_picture(path, width=Inches(width)); doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    fig_no[0] += 1
    p = para(caption, bold_lead=f'Figure {fig_no[0]}. ', size=9, italic=True, after=8)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER

q = N['quality']; det = N['det']
pct = lambda d, k: d.get(k, 0)

# =============================== TITLE PAGE (same layout as our earlier assignments) ===============================
from docx.enum.text import WD_BREAK
def tline(parts=(), blank=False):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(0); p.paragraph_format.line_spacing = 1.0
    for txt, bold in parts:
        r = p.add_run(txt); r.bold = bold; r.font.size = Pt(18); r.font.name = FONT; r.font.color.rgb = BLACK
    if blank: p.add_run('').font.size = Pt(18)
    return p
lp = doc.add_paragraph(); lp.alignment = WD_ALIGN_PARAGRAPH.CENTER
lp.add_run().add_picture(os.path.join(ROOT, 'reports', 'nutech_logo.png'), width=Emu(1446662))
tline(blank=True)
tline([('National University of Technology, Islamabad', True)]); tline(blank=True)
tline([('Data Science (Theory)', False)]); tline(blank=True)
tline([('Assignment 3', True)])
tline([('Problem Definition, Data Understanding and Requirements', False)])
tline([('Project: Smart Cloth Pattern Cutter', False)]); tline(blank=True)
tline([('Group Members:', True)])
for nm, rn in (('Sohail Amjad', 'F24608046'), ('Usman Ibadat', 'F246080XX'), ('Hashim Tanveer', 'F24608025'), ('Farhan Ali', 'F246080XX'), ('Hamza Ali', 'F246080XX')):
    tline([(f'{nm} ({rn})', False)])
tline([('Department:', True), (' Software Engineering', False)])
tline([('Batch:', True), (' 2024', False)])
tline([('Semester:', True), (' 5th (Fall-2026)', False)])
tline([('Submitted to:', True), (' Ms. Syeda Hafsa Ali', False)])
last = tline([('Submission Date:', True), (' December 13, 2026', False)])
last.add_run().add_break(WD_BREAK.PAGE)

# =============================== PRIOR WORK ===============================
doc.add_heading('Prior work vs new work', level=1)
table(['Task', 'Already done before this report', 'New in this report'], [
    ['1. Problem and scope', 'Yes: problem idea, goals and project brief (late Nov 2026)', 'Rewritten as a data science problem with scope, limits and success targets'],
    ['2. Stakeholders', 'Partly: users (tailors) named in our presentation', 'Full stakeholder table, main conflict and main ethical concern'],
    ['3. Data sources', 'Yes: dataset kit, generator script and guide (Nov 2026); full 1.49 [[GB]] dataset made in Dec 2026', 'Source descriptions, why it fits, where it falls short'],
    ['4. Data quality', 'No', 'Full audit of photos, labels, customer tables and jobs'],
    ['5. [[EDA]]', 'Partly: a first detector test on 200 photos (Dec 2026)', 'Test on all 1,097 test photos, 6 figures, insights and hypotheses (notebook)'],
    ['6. Repository', 'No (code was in local folders)', 'Group repository with data, notebooks, src, reports, README and requirements.txt'],
], widths=[1.3, 2.6, 2.8])

# =============================== TASK 1 ===============================
doc.add_heading('1. Problem formulation and scope', level=1)
para('In small tailor shops, the cutting plan is drawn by eye with chalk. Gaps between pieces become waste, and the waste is paid for by the shop or the customer. '
     'Our app takes one phone photo of a cloth lying flat, finds the cloth, measures it in inches, draws the pattern pieces for a kurta, qameez or shalwar from the customer\'s body sizes, '
     'and places the pieces so that less cloth is wasted. As a data science problem, we ask: ',
     after=2)
para('"From one photo, can we find the cloth outline accurately enough to measure it, and use that to make a cutting plan that wastes less cloth than cutting by eye?"', italic=True, after=6)
para('', bold_lead='Type of problem. ')
bullets([
    ('Image analysis (segmentation): ', 'for every photo, decide which pixels are cloth and where its 4 corners are. This fits because the answer is a shape in the image, and we have the true shape for every photo.'),
    ('Measurement (regression-like): ', 'turn the corners into the real length and width in inches. The output is a number, so we judge it by the size error.'),
    ('Optimisation, checked with descriptive analytics: ', 'place pieces to use most of the cloth. There is no "label" here; we compare % of cloth used and count overlaps over 10,000 cutting jobs.'),
])
table(['In scope', 'Out of scope'], [
    ['One flat, rectangular, plain cloth per photo; 4 corners can be found', 'Printed or checked cloth where the print must line up; non-rectangular leftover pieces'],
    ['Kurta, qameez and shalwar for adults; sizes in inches (cm shown too)', 'Children\'s clothes, western clothes, made-to-fit body scanning'],
    ['A cutting plan on screen, a real-size [[PDF]] and a [[PNG]] picture', 'Cutting machines, stock and order management, online payments, user accounts'],
    ['A hand-written cloth finder (colour groups + corner fitting)', '[[AI]] models such as [[SAM]]: we compare against one in Assignment 4'],
], widths=[3.3, 3.3])
para('', bold_lead='Assumptions. ')
bullets(['The cloth is laid flat and is mostly a different colour from the table.',
         'The tailor\'s typed size is close to the true size; the app warns when the photo shape does not match it.',
         'The body sizes and dress formulas in our size chart follow common tailoring practice (to be checked with 2–3 local tailors).'])
para('', bold_lead='Constraints. ')
bullets([('Time: ', '3 weeks for this project, alongside other courses.'),
         ('Data: ', 'no public dataset of cloth photos with true corners and sizes exists, so we made our own synthetic dataset (Section 3).'),
         ('Compute: ', 'one normal laptop; everything must run on a phone without internet.'),
         ('Privacy: ', 'body sizes and photos are personal; the app keeps them on the device only.')])
para('', bold_lead='Success criteria (measured on the 1,097 test photos and 10,000 cutting jobs). ')
table(['Criterion', 'Target', 'How we measure it'], [
    ['Shape match of the cloth outline', 'mean [[IoU]] ≥ 0.90, and ≥ 90% of photos at 0.90 or more', 'Overlap of our outline with the true outline ÷ their union'],
    ['Size error', 'median ≤ 2% (length and width)', '|our size − true size| ÷ true size'],
    ['Overlapping pieces', '0 in every plan', 'Polygon overlap check on all 10,000 jobs'],
    ['Cloth used', 'At least 5 percentage points more than a by-eye layout', 'Pieces area ÷ used cloth area, compared on the same jobs'],
    ['Speed', '< 30 seconds per job on a laptop', 'Timer from photo to finished plan'],
], widths=[1.8, 2.2, 2.6])
figure(os.path.join(SHOT, '02_boundary.png'), 'Our web app finds the 4 cloth corners (gold dots) and shows a flat, top-down view. Real screenshot.', width=5.6, crop=(0.06, 0.13, 0.94, 0.89))
figure(os.path.join(SHOT, '04_layout_on_photo.png'), 'The app draws the 12 kurta pieces on the cloth photo in true size: 0 overlaps, 69.4% of the cloth used. Real screenshot.', width=5.6, crop=(0.06, 0.13, 0.94, 0.96))

# =============================== TASK 2 ===============================
doc.add_heading('2. Stakeholder analysis', level=1)
table(['Stakeholder group', 'Role', 'What they want', 'How the data touches them'], [
    ['Tailors and cutting masters', 'Use the results', 'Fast, simple plan they can trust; works on a phone', 'They take the photos and type the cloth and body sizes'],
    ['Customers', 'Described by the data; affected', 'A good fit; lower cost; their body sizes kept private', 'Their body sizes make the pattern pieces'],
    ['Shop owners', 'Decision makers', 'Less cloth bought per suit, more profit', 'They decide whether the app is used'],
    ['Cloth sellers', 'Affected', 'Same or more sales', 'Less waste may mean less cloth sold per suit'],
    ['Our group and teacher', 'Make and check the data', 'A correct, honest and well-tested project', 'We generated the dataset and its labels'],
    ['Government (Pakistan [[PDPB]] 2023 draft)', 'Regulator', 'Personal data used only with consent, kept safe', 'Body sizes and photos are personal data'],
], widths=[1.4, 1.1, 2.0, 2.1])
para('Shop owners want the highest % of cloth used, so they want pieces turned in every direction and packed tightly. Tailors and customers want pieces cut along the straight grain of the cloth, '
     'because a piece turned 90° can hang and stretch badly, and they want a quick plan. More turning means less waste but a worse fit and a slower search. '
     'Our first choice: allow 0° and 180° for all pieces and 90° only where the tailor allows it, and show both numbers so the shop can choose.',
     bold_lead='Main conflict (trade-off). ')
para('Customer body sizes and cloth photos (which may show a hand, a face or a home) are personal data. If they leak, they can embarrass people, '
     'and women\'s measurements are especially sensitive. The app keeps all data on the phone, uploads nothing, and the dataset we share is fully synthetic. '
     'A second concern is over-trust: results on synthetic photos may look better than on real ones, so we will test on real photos before making any claim.',
     bold_lead='Main ethical and privacy concern. ')

# =============================== TASK 3 ===============================
doc.add_heading('3. Data acquisition and documentation', level=1)
para('We searched Kaggle, Google Dataset Search, Hugging Face and the UCI Machine Learning Repository. Existing datasets show clothes on people, '
     'or document pages; none show a plain cloth on a table with its true corners and true size in inches. So our project falls under "synthetic data" in Section 5 of the brief. '
     'Our generator draws every photo itself, so every label is exactly right.')
table(['Source', 'Origin and access', 'Size and format'], [
    ['S1. Cloth photos', 'Made by our script generate_dataset.py (numpy + OpenCV), seed 2026. Each photo: one of 5 table types, 22 cloth colours, 8 fabrics; a random phone camera (tilt, turn, distance); then shadow, uneven light, blur, noise and sometimes a hand or tape on top.', f"{q['photo_rows']:,} photos (1280×960 JPG), 15,000 masks, 1 [[JSON]] label per photo, an index [[CSV]], [[COCO]] files; split 70/15/15"],
    ['S2. Videos', 'Same script; short phone-like clips of a cloth', '80 clips, 4,800 labelled frames'],
    ['S3. Customers', 'Same script. Body sizes drawn from typical adult values, linked by rules (e.g. shoulder ≈ 0.31 × chest + 5.2 for men), rounded to ¼ inch like a tape.', '10,000 customers (clean); a dirty copy with 10,020 planted problems; an answer key'],
    ['S4. Cutting jobs', 'Same script: one job per customer, with pattern pieces from templates.json and a cloth of a common market width', '10,000 jobs: 7,528 normal, 1,447 tight, 1,025 too small'],
    ['S5. Reference tables', 'Project kit: size chart (12 sizes), fabric catalogue (8 fabrics), dress templates (formulas and allowed ranges)', 'Small CSV and JSON files'],
    ['S6. Detector results', 'Our app\'s own cloth finder run on every test photo (tests/eval_detector_split.py)', f"{det['n']:,} rows: IoU, corner error, time"],
], widths=[1.15, 3.35, 2.1])
para('', bold_lead='Why the data suits our problem. ')
bullets(['Every photo comes with the exact corners, mask and real size, so we can measure IoU and size error without hand-labelling.',
         'We control the hard cases (low contrast, tilt, blur, hands, cut-off corners) and can make as many as we need.',
         'Body sizes and jobs cover all three dress types, so the pattern and placing code is tested on many people, not only a few examples.'])
para('', bold_lead='Where it falls short (limitations statement). ')
bullets(['The photos are drawn, not taken. Real phones add lens distortion, folds, creases and mixed lighting that our script does not fully copy.',
         'Only plain one-colour cloth and 5 table types; no prints, stripes on the cloth or patterned bedsheets.',
         f"Body sizes are not survey data. Average heights in our data are {N['height_mean_in']['M']} in (men) and {N['height_mean_in']['F']} in (women), about 1–1.5 inches taller than published averages for Pakistan (about 167 cm and 154 cm, NCD-RisC 2016).",
         'So we will not claim real-world accuracy until we test on 30–100 real photos taken by us (planned for the final submission).'])

# =============================== TASK 4 ===============================
doc.add_heading('4. Data quality assessment', level=1)
iss = q['issues']
table(['Check', 'What we found', 'Action'], [
    ['Missing values', f"Photos: {q['photo_missing_cells']} missing cells (only 'occluder' is empty when there is no hand or tape). Raw customers: {iss.get('missing',0):,} empty cells and {iss.get('disguised_missing',0):,} 'disguised' missing values (0, 99 or 999).", 'Treat 0/99/999 as missing; fill from the size chart or ask the tailor'],
    ['Duplicates', f"No duplicate photo names. Raw customers: {q['raw_dup_rows']} exact duplicate rows ({q['raw_rows']:,} rows for {q['clean_rows']:,} customers).", 'Drop duplicates by customer ID'],
    ['Outliers', f"{iss.get('decimal_point_slip',0):,} decimal slips (e.g. hip 402.5 instead of 40.25); {q['raw_outlier_cells_3iqr']:,} cells outside 3×[[IQR]] in total.", 'Divide by 10 when that brings the value into range'],
    ['Formats and units', f"{iss.get('entered_in_cm',0):,} values typed in cm instead of inches; gender written {len(q['gender_labels_raw'])} ways (M, Male, male, m, F, …).", 'Convert cm ÷ 2.54; map gender to M/F'],
    ['Invalid values', f"{iss.get('noise',0):,} small random errors (±1.5 in). The app also blocks values outside each field's allowed range.", 'Range checks in the app form'],
    ['Class imbalance', f"Difficulty: easy {pct(q['difficulty_pct'],'easy')}%, medium {pct(q['difficulty_pct'],'medium')}%, hard {pct(q['difficulty_pct'],'hard')}%. Typed size: {pct(q['typed_case_pct'],'exact')}% exact, only {pct(q['typed_case_pct'],'length_width_swapped')}% swapped and {pct(q['typed_case_pct'],'wrong_width_aspect_mismatch')}% wrong width. Jobs: only 10% too small.", 'Report results per group, not only the overall mean'],
    ['Label errors', 'Labels are computed by the script, so none are wrong. But a corner hidden by a hand is still labelled at its true place, which a human could not see.', 'Keep corner visibility flags; report hidden-corner photos apart'],
    ['Data leakage', 'Each photo is made on its own, and splits are fixed before testing. Video frames from one clip are close copies, so a clip must stay in one split.', 'We never tune on test photos; split videos by clip'],
    ['How up to date', 'Made in December 2026; fabric widths and sizes reflect today\'s market (to be checked with a shop).', 'Re-run the script if values change'],
], widths=[1.15, 3.6, 1.85])
para('Under-represented: printed cloth, very light cloth on a light table (only some photos below [[ΔE]] 25), very long cloths over 120 in, and people at the edges of the size chart. '
     'Also, every photo is synthetic. This means our test scores are likely higher than on real photos, and the app may fail more on light-on-light or printed cloth. '
     f"On the plus side, the 5 table types are almost equal in number, and men and women are balanced ({q['gender_counts'].get('M',0):,} vs {q['gender_counts'].get('F',0):,}).",
     bold_lead='Representativeness. ')

# =============================== TASK 5 ===============================
doc.add_heading('5. Exploratory data analysis', level=1)
pd_ = N['photo_desc']; cd = N['cust_desc']
doc.add_heading('5.1 Summary of the data', level=2)
table(['Variable', 'Mean', 'Std. dev.', 'Min', 'Median', 'Max'], [
    ['Cloth length (in)'] + [pd_['real_length_in'][k] for k in ('mean', 'std', 'min', '50%', 'max')],
    ['Cloth width (in)'] + [pd_['real_width_in'][k] for k in ('mean', 'std', 'min', '50%', 'max')],
    ['Contrast ΔE'] + [pd_['contrast_deltaE'][k] for k in ('mean', 'std', 'min', '50%', 'max')],
    ['Camera tilt (degrees)'] + [pd_['pitch_deg'][k] for k in ('mean', 'std', 'min', '50%', 'max')],
    ['Detector IoU, test photos', det['mean_iou'], '–', det['min'], det['median_iou'], '1.0'],
], widths=[1.9, 0.8, 0.9, 0.8, 0.8, 0.8], size=8.5)
para(f"Body sizes (inches, mean ± std. dev.): men chest {cd['M']['chest_in'][0]} ± {cd['M']['chest_in'][1]}, shoulder {cd['M']['shoulder_in'][0]} ± {cd['M']['shoulder_in'][1]}; "
     f"women chest {cd['F']['chest_in'][0]} ± {cd['F']['chest_in'][1]}, hip {cd['F']['hip_in'][0]} ± {cd['F']['hip_in'][1]}. "
     f"Our targets are (a) the cloth outline, judged by IoU, and (b) the real size. Over all {det['n']:,} test photos the app's IoU has mean {det['mean_iou']}, median {det['median_iou']}, "
     f"and {det['share_ge_090']}% of photos reach 0.90. The middle half of photos lies between {det['q1']} and {det['q3']}, so most photos are very good, "
     f"but a small tail ({det['share_lt_05']}% below 0.5) pulls the mean down. Average time: {det['mean_ms']:.0f} [[ms]] per photo.")
doc.add_heading('5.2 Figures', level=2)
figure(os.path.join(FIG, 'fig1_balance.png'), f"Left: the 5 table types are balanced, but 'hard' photos are the biggest group. Right: almost all typed sizes are correct, so the 'size does not match' warning has very few wrong cases to learn from.")
figure(os.path.join(FIG, 'fig2_targets.png'), 'Left: true cloth lengths spread from about 30 to 130 in, with peaks at common market lengths; widths stay near usual cloth widths (36–60 in). Right: most photos have a clear colour difference, but a real group is below ΔE 25, where finding the edge is hard.')
bb = N['iou_by_band']
figure(os.path.join(FIG, 'fig3_contrast_iou.png'), f"Above ΔE 25, contrast hardly changes the shape match (overall Spearman ρ = {N['corr_contrast_iou']}). Below it, results fall fast: ΔE 15–25 averages {bb['15-25']['mean']} and ΔE below 15 only {bb['<15']['mean']} ({bb['<15']['count']} photos). Very low contrast is our biggest weakness.")
ic = N['iou_by_condition']
figure(os.path.join(FIG, 'fig4_condition_iou.png'), f"A hand or tape on the cloth and a corner cut off by the photo edge both lower the shape match (means: clean {ic.get('clean photo',{}).get('mean','–')}, hand/tape {ic.get('hand or tape on top',{}).get('mean','–')}, cut off {ic.get('corner cut off',{}).get('mean','–')}, but only {ic.get('corner cut off',{}).get('count','–')} test photos). The app should ask the user to retake such photos.", width=5.4)
cc = N['corr_chest']
figure(os.path.join(FIG, 'fig5_body_corr.png'), f"Chest is strongly linked to shoulder (r = {cc['shoulder']}), waist (r = {cc['waist']}) and hip (r = {cc['hip']}), but weakly to height (r = {cc['height']}). This is why the app can estimate missing sizes such as armhole and wrist from chest.")
nc = N['need_pct_by_case']
figure(os.path.join(FIG, 'fig6_quality_jobs.png'), f"Left: the raw customer table has 7 kinds of problems; missing values are the largest. Right: 'too small' jobs need more than 100% of the cloth area (median {nc.get('too_small_by_area',{}).get('50%','–')}%), while normal jobs need a median {nc.get('normal',{}).get('50%','–')}%. Area alone already predicts many failures.")
doc.add_heading('5.3 Key insights', level=2)
bullets([
    ('Very low contrast is the main failure. ', 'Most photos are fine, but photos with ΔE below 25 cause most bad results. We will add a "low contrast, please use a darker or lighter table" warning and test an AI model on these photos in Assignment 4.'),
    ('The mean hides the tail. ', f"The mean IoU ({det['mean_iou']}) meets our 0.90 goal, but {det['share_ge_090']}% of photos reach 0.90, just under our 90% target. The median ({det['median_iou']}) is well above the mean. We will report the median, the % of photos at 0.90 and the worst cases, not only the mean."),
    ('The size warning needs more wrong examples. ', 'Only a few % of typed sizes are wrong, and swapped length/width cannot be caught by shape at all. We will make more wrong-size test cases and change the success target for this warning to a recall measure.'),
    ('Dirty customer data is common. ', 'Unit mix-ups (cm) and decimal slips are as common as missing values, so cleaning rules must come before any modelling.'),
])
doc.add_heading('5.4 Hypotheses to test in Assignment 4', level=2)
table(['#', 'Hypothesis', 'How we will test it'], [
    ['H1', 'Photos with contrast ΔE < 25 have a mean IoU at least 0.05 lower than photos with ΔE ≥ 25.', 'Compare the two groups on the test split (Mann-Whitney test)'],
    ['H2', 'An AI segmentation model (e.g. SAM) beats our hand-written cloth finder on low-contrast and hand/tape photos.', 'Run both on the same test photos; compare IoU per group'],
    ['H3', 'Chest alone predicts shoulder and neck within ±0.75 in for 90% of customers.', 'Linear regression on the train split, error on the test split'],
    ['H4', 'A job fails (no valid layout) mainly when pieces area > 90% of cloth area.', 'Logistic regression of failure on the area ratio'],
], widths=[0.4, 3.6, 2.6])

# =============================== TASK 6 ===============================
doc.add_heading('6. Repository', level=1)
p = para('', bold_lead='Repository: '); link(p, REPO_URL, REPO_URL)
p = para('', bold_lead='EDA notebook: '); link(p, NB_URL, NB_URL)
para("Folders: data/ (raw, processed and a small sample; the full 1.49 GB dataset is rebuilt by one command), notebooks/01_eda.ipynb (every number and figure in this report), "
     "src/ (dataset generator and helper scripts), tests/, app/ (web app and Android app), reports/. It has a README with run steps, a requirements.txt, and our AI usage log. "
     "No private data is stored: all photos and customers are synthetic.")

doc.add_heading('References', level=1)
for ref, url in [
    ('NCD Risk Factor Collaboration (NCD-RisC) (2016). A century of trends in adult human height. eLife, 5, e13410. ', 'https://doi.org/10.7554/eLife.13410'),
    ('Gebru, T. et al. (2021). Datasheets for Datasets. Communications of the ACM, 64(12), 86–92. ', 'https://doi.org/10.1145/3458723'),
    ('Kirillov, A. et al. (2023). Segment Anything. Proceedings of ICCV 2023. ', 'https://arxiv.org/abs/2304.02643'),
    ('Bradski, G. (2000). The OpenCV Library. Dr. Dobb\'s Journal of Software Tools. ', 'https://opencv.org'),
    ('pandas documentation. ', 'https://pandas.pydata.org/docs/'),
    ('Matplotlib and Seaborn documentation. ', 'https://seaborn.pydata.org'),
    ('Government of Pakistan, Ministry of IT & Telecom (2023). Personal Data Protection Bill (draft). ', 'https://moitt.gov.pk'),
    ('Our project kit and code: Dataset Guide, generate_dataset.py, size_chart.csv, fabric_catalog.csv, templates.json. ', REPO_URL),
]:
    p = para(ref, style='List Number', size=9, after=1); link(p, url, url, size=9)
p = para('AI tools were used for parts of this work. Every use is listed in ', bold_lead='AI use. ', size=9); link(p, 'AI_USAGE_LOG.md', REPO_URL + '/blob/main/AI_USAGE_LOG.md', size=9); para_end = p.add_run(' in the repository.'); para_end.font.size = Pt(9)

out = os.environ.get('OUT_DOCX') or os.path.join(ROOT, 'reports', 'Assignment-3_Report.docx')
doc.save(out); print('saved', out)
