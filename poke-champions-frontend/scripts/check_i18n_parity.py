# -*- coding: utf-8 -*-
"""驗證 zh-TW / en / ja 三個 locale 檔在本次新增子樹的 key 結構一致。"""
import json
import os
import sys

BASE = os.path.join(os.path.dirname(__file__), '..', 'src', 'i18n', 'locales')


def load(loc):
    with open(os.path.join(BASE, f'{loc}.json'), encoding='utf-8') as f:
        return json.load(f)


def shape(node):
    if isinstance(node, dict):
        return {k: shape(v) for k, v in sorted(node.items())}
    if isinstance(node, list):
        return [shape(x) for x in node]
    return 'str'


def get(d, path):
    cur = d
    for part in path.split('.'):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


PATHS = [
    'typesPage', 'pokemon.types', 'pokemonDetail.matchup', 'offlineDamage',
    'install', 'offlineApp', 'support', 'battleAdvisor',
    'starter', 'generation', 'share', 'teamShareCard',
    'footer.credits',
    'home.unofficialNote', 'home.introTitle', 'home.introBody1', 'home.introBody2',
    'routes.credits',
    'pokemonDetail.speedRef',
    'toolInfo',
    'credits',
    'vgcMetaPage',
    'pokemonDetail.vgcMeta',
    'teamBuilder.vgcMeta',
    'metaTrendsPage',
    'admin.schedule',
    'guides.updatedLabel', 'guides.exampleLabel', 'guides.relatedLabel', 'guides.sourcesLabel',
    'guides.team_building', 'guides.speed_control_doubles', 'guides.damage_factors',
    'guides.team_analysis', 'guides.meta_reading', 'guides.showdown_export', 'guides.common_mistakes',
    'guides.vgc_basics.updated', 'guides.vgc_basics.sources', 'guides.vgc_basics.related',
    'guides.ev_training.updated', 'guides.ev_training.sources', 'guides.ev_training.related',
    'guides.speed_tiers', 'guides.rain_selection', 'guides.rillaboom_partners',
    'about.siteSections',
]

zh = load('zh-TW')
ok = True
for loc in ['en', 'ja']:
    other = load(loc)
    for p in PATHS:
        a, b = get(zh, p), get(other, p)
        if b is None:
            print(f'[{loc}] MISSING: {p}')
            ok = False
        elif shape(a) != shape(b):
            print(f'[{loc}] SHAPE MISMATCH: {p}')
            ok = False

print('PARITY OK' if ok else 'PARITY FAILED')
sys.exit(0 if ok else 1)
