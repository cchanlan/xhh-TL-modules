#!/usr/bin/env python3
"""从 Nanoka 生成星铁图鉴资源快照。只写入空目录，确认后自行同步至资源仓。"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess


def fetch(route):
    if not re.fullmatch(r'[\w./-]+', route) or '..' in route:
        raise ValueError(route)
    return subprocess.check_output(['curl', '-fsSL', '--retry', '2', '--max-time', '30',
                                    'https://static.nanoka.cc/' + route])


def save(target, data):
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = (json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
    target.write_bytes(payload)
    return payload


def generate(root, read=fetch):
    if not root.is_dir() or any(root.iterdir()):
        raise ValueError('请指定已存在的空目录')
    manifest = json.loads(read('manifest.json'))['hsr']
    versions = dict.fromkeys([manifest['live'], manifest['latest']])
    records = {}
    for version in versions:
        for kind in ('lightcone', 'relicset', 'item'):
            prefix = f'hsr/{version}/'
            filename = 'zh/item_all.json' if kind == 'item' else kind + '.json'
            listing = json.loads(read(prefix + filename))
            for number, row in listing.items():
                key = kind + '-' + number
                if key in records or not number.isdigit():
                    continue
                name = row.get('item_name' if kind == 'item' else 'zh') or ''
                name = re.sub('</?unbreak>', '', name).replace('{NICKNAME}', '开拓者')
                name = name.replace('<大守护者>', '《大守护者》')
                if not name.strip() or name == '...' or '{' in name:
                    continue
                entry = dict(id=key, gameId=number, kind=kind, name=name, version=version)
                records[key] = (entry, row, f'{prefix}zh/{kind}/{number}.json')

    def detail(record):
        entry, row, route = record
        page = row if entry['kind'] == 'item' else json.loads(read(route))
        return entry, page, route

    def image(filename):
        route = 'assets/hsr/' + filename
        data = read(route)
        if data[:4] != b'RIFF' or data[8:12] != b'WEBP' or int.from_bytes(data[4:8], 'little') + 8 != len(data):
            raise ValueError(route)
        path = root / route
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)

    images, entries, digest = set(), [], sha256()
    with ThreadPoolExecutor(4) as pool:
        for entry, page, route in pool.map(detail, records.values()):
            number = entry['gameId']
            if entry['kind'] == 'item':
                entry['category'] = 'item'
                images.add('itemfigures/' + Path(page['item_figure_icon_path']).stem + '.webp')
            elif entry['kind'] == 'lightcone':
                entry['category'] = 'lightcone'
                images.add(f'lightconemaxfigures/{number}.webp')
            else:
                entry['category'] = 'planar' if len(page['parts']) == 2 else 'relic'
                entry['parts'] = [p['name'] for p in page['parts'].values()]
                for part in page['parts']:
                    images.add(f'relicfigures/IconRelic_{number}_{part[-1]}.webp')
            digest.update(save(root / route, page))
            entries.append(entry)
        list(pool.map(image, sorted(images)))
    counts = Counter(e['category'] for e in entries)
    labels = {'lightcone': '光锥', 'relic': '隧洞遗器', 'planar': '位面饰品', 'item': '物品'}
    categories = [dict(id=k, name=v, count=counts[k]) for k, v in labels.items()]
    save(root / 'index.json', dict(schema=2, source='nanoka', game='hsr', live=manifest['live'],
                                   latest=manifest['latest'], updatedAt=digest.hexdigest()[:20],
                                   categories=categories, entries=entries))
    print(f'生成 {len(entries)} 条图鉴，{len(images)} 张图片')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    generate(parser.parse_args().directory.resolve(strict=True))
