"""Fetch CC0 one-shots for offline rendering. Never needed for playback."""
from pathlib import Path
from hashlib import sha256
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote
from subprocess import run

from py7zr import SevenZipFile

CACHE = Path(__file__).resolve().parent / '.cache'
PACKS = {
    'bass': (
        'https://github.com/freepats/electric-bass-YR/releases/download/2019-09-30/FingerBassYR-SFZ+FLAC-20190930.7z',
        '36f87ec9eb086ef25050312522aacf71213c582f46989e0c5a12681304596587'),
    'guitar': (
        'https://freepats.zenvoid.org/Guitar/SpanishClassicalGuitar/SpanishClassicalGuitar-SFZ+FLAC-20190618.7z',
        '903916921a21662d2237ade7f0e98e55de93cb7b86da219e4e10f4ad385b8f5e'),
    'percussion': (
        'https://github.com/freepats/world-percussion/releases/download/2020-09-05/WorldPercussion-SFZ+FLAC-20200905.7z',
        '6e103538dc729a52122911d9ed1006a7e156e62cc12f916a91fe18e5b891d2f6'),
}
VCSL = 'https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/'
KIT = {
    'Idiophones/Struck Idiophones/Hi-Hat Cymbal': ['HiHat_HitC_v1', 'HiHat_HitC_v2', 'HiHat_HitLoose'],
    'Membranophones/Struck Membranophones/Snare Drum, Modern 3': ['Snare4_HitSN_v2', 'Snare4_HitSN_v4', 'Snare4_Xstick_v2'],
}


def download(url):
    target = CACHE / url.split('/')[-1]
    if not target.exists():
        temp = target.with_suffix('.part')
        run(['curl', '--fail', '--silent', '--show-error', '--location', '--retry', '2',
             '--max-time', '90', url, '-o', temp], check=True)
        temp.replace(target)
    return target


def prepare():
    CACHE.mkdir(exist_ok=True)
    for name, (url, digest) in PACKS.items():
        archive = download(url)
        if sha256(archive.read_bytes()).hexdigest() != digest:
            raise ValueError(f'Unexpected archive for {name}')
        folder = CACHE / name
        if not (folder / 'ready').exists():
            with SevenZipFile(archive) as source:
                source.extract(folder, targets=[p for p in source.getnames() if p.endswith(".flac")])
            (folder / 'ready').touch()

    with ThreadPoolExecutor(4) as pool:
        urls = [VCSL + quote(f'{folder}/{hit}_rr{rr}_Mid.wav')
                for folder, hits in KIT.items() for hit in hits for rr in (1, 2)]
        list(pool.map(download, urls))


if __name__ == '__main__':
    prepare()
