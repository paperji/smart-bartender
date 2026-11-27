# -*- coding: utf-8 -*-
"""무납땜 '바로 만들기' 가이드 — 부품 검수·브레드보드 시험을 건너뛰고 만드는 순서대로만 (글씨·그림 크게).

사용: python build_quick.py
- 원본: src/quick/*.md (파일 이름 순서대로 이어 붙임: 00_…, 01_…, …)
- 결과: hardware/guide/무납땜_바로만들기.md, 무납땜_바로만들기.html (md2html 크게 보기)
- 그림: hardware/guide/figures/q*.svg (새 그림) + 기존 figures/*.svg 일부
- 내용의 근거는 제작가이드_무납땜기준.md (전체판) — 숫자·전선 번호·순서가 다르면 전체판을 고친 뒤 여기도 맞춤
"""
import glob
import os
import re
import sys

sys.stdout.reconfigure(encoding='utf-8')
HERE = os.path.dirname(os.path.abspath(__file__))
GUIDE = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import md2html  # noqa: E402
from build_guides import check_md  # noqa: E402

BASE = '무납땜_바로만들기'
KEY = 'smartbartender-quick-nosolder-v1'


def main():
    parts = sorted(glob.glob(os.path.join(HERE, 'quick', '[0-9][0-9]_*.md')))
    if not parts:
        raise SystemExit('src/quick/ 에 장 파일이 없음')
    chunks = []
    for p in parts:
        t = open(p, encoding='utf-8').read().strip('\n')
        if '\t' in t:
            raise SystemExit(f'{os.path.basename(p)}: 탭 문자')
        chunks.append(t)
    md = '\n\n<!-- pagebreak -->\n\n'.join(chunks) + '\n'
    md = re.sub(r'\n{3,}', '\n\n', md)
    if not md.startswith('# '):
        raise SystemExit('첫 줄은 "# 제목" 이어야 함 (00_ 파일)')
    ids = re.findall(r'\{#([\w\-]+)\}', md)
    dup = sorted({i for i in ids if ids.count(i) > 1})
    if dup:
        raise SystemExit(f'겹치는 앵커 {dup}')
    p_md = os.path.join(GUIDE, BASE + '.md')
    with open(p_md, 'w', encoding='utf-8', newline='\n') as f:
        f.write(md)
    check_md(md, BASE)
    md2html.render(p_md, os.path.join(GUIDE, BASE + '.html'), KEY, big=True)
    print('parts:', len(parts), [os.path.basename(p) for p in parts])


if __name__ == '__main__':
    main()
