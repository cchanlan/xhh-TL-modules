#!/usr/bin/env python3
"""保存 nanoka 原神公开 JSON 字段；不下载图片。Python 3.8+。"""
import argparse
import concurrent.futures
import json
import time
import urllib.request
from pathlib import Path

BASE = 'https://static.nanoka.cc/'
LISTS = ['character.json', 'weapon.json', 'artifact.json', 'monster.json', 'zh/item.json', 'furniture.json', 'suite.json', 'gcg.json', 'zh/beyond/costume.json', 'zh/beyond/costume_suit.json', 'zh/beyond/item.json']
BULK = ['zh/item_all.json', 'zh/beyond/costume_all.json', 'zh/beyond/costume_suit_all.json', 'zh/beyond/item_all.json', 'zh/beyond/lang_map.json', 'zh/gcg/card.json', 'zh/gcg/skill.json', 'zh/gcg/keyword.json']

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', help='已存在的专用数据目录')
    parser.add_argument('--index-only', action='store_true', help='只更新目录与版本清单')
    args = parser.parse_args()
    root = Path(args.directory).resolve(strict=True)
    if not root.is_dir():
        parser.error('数据目录必须已存在')
    failed = []
    def download(route, cached=False):
        target = root / route
        if root not in target.resolve().parents:
            raise ValueError('路径越界')
        if target.is_symlink():
            raise ValueError('目标不能是符号链接')
        if cached and target.is_file():
            try:
                return json.loads(target.read_text(encoding='utf-8'))
            except (ValueError, OSError):
                pass
        for attempt in range(3):
            try:
                with urllib.request.urlopen(BASE + route, timeout=25) as response:
                    data = json.load(response)
                if not isinstance(data, dict):
                    raise ValueError('不是JSON对象')
                target.parent.mkdir(parents=True, exist_ok=True)
                tmp = target.with_suffix(target.suffix + '.tmp')
                tmp.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
                tmp.replace(target)
                return data
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(attempt + 1)
    manifest = download('manifest.json')['gi']
    versions = list(dict.fromkeys([manifest['live'], manifest['latest']]))
    tasks = []
    for version in versions:
        prefix = 'gi/' + version + '/'
        for name in LISTS:
            index = download(prefix + name)
            if name.split('.')[0] in ['weapon', 'artifact', 'monster', 'furniture', 'suite', 'gcg']:
                kind = name.split('.')[0]
                tasks.extend(prefix + 'zh/' + kind + '/' + item_id + '.json' for item_id, item in index.items() if item_id.isdigit())
        tasks.extend(prefix + name for name in BULK)
    if args.index_only:
        print('目录已保存；版本：' + '、'.join(versions))
        return
    def run(route):
        try:
            download(route, cached=True)
            return True
        except Exception as error:
            failed.append({'route': route, 'error': str(error)})
            return False
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        result = list(pool.map(run, tasks))
    (root / 'crawl-report.json').write_text(json.dumps({'versions': versions, 'succeeded': sum(result), 'failed': failed}, ensure_ascii=False, indent=2), encoding='utf-8')
    print('详情完成：%d；失败：%d；只保存JSON，未下载图片' % (sum(result), len(failed)))
    if failed:
        raise SystemExit(1)

if __name__ == '__main__':
    main()
