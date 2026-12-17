"""Build both perk pages and print them to PDF through headless Edge.

    python docs/concepts/perk-page/pdf.py

Writes out/perk-baeume.pdf (players) and out/perk-baeume-sl.pdf (GM, with the
hidden tiers). Needs network access for the Google fonts; the print layout
lives in template.html's @media print block.
"""
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out'

EDGE = next((p for p in [
    shutil.which('msedge'),
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    shutil.which('chrome'), shutil.which('chromium'), shutil.which('google-chrome'),
] if p and Path(p).exists()), None)
if not EDGE:
    sys.exit('No Edge/Chromium found for printing.')

for flags, name in [([], 'perk-baeume'), (['--gm'], 'perk-baeume-sl')]:
    subprocess.run([sys.executable, str(HERE / 'build.py'), *flags], check=True)
    html_file = OUT / f'{name}.html'
    pdf_file = OUT / f'{name}.pdf'
    subprocess.run([EDGE, '--headless', '--disable-gpu', '--no-pdf-header-footer',
                    '--virtual-time-budget=15000', f'--print-to-pdf={pdf_file}',
                    html_file.as_uri()], check=True, capture_output=True)
    print(pdf_file, pdf_file.stat().st_size // 1024, 'KB')
