"""Sample test for scan_words.py (APP-CHECKLIST 43ad): hand-made folders, including ones that must fail, so a check
that passes everything (or nothing) is caught on this PC before it judges a robot run.

    python3 test_scan_words.py
"""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from scan_words import scan  # noqa: E402

WORDS = ['Mrs Patel', 'Quillfern']


def case(name, files, want_ok, make_folder=True):
    with tempfile.TemporaryDirectory() as d:
        root = Path(d) / 'data'
        if make_folder:
            root.mkdir()
            for rel, data in files.items():
                p = root / rel
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(data)
        _, bad = scan(str(root), WORDS)
        ok = not bad
        return name, ok == want_ok, ok, bad


CASES = [
    ('clean folder passes', {'a.db': b'SQLite format 3\x00 nothing here', 'Caches/x.tmp': b'zz'}, True),
    ('word as UTF-8 in the database fails', {'a.db': b'..Mrs Patel..'}, False),
    ('word as UTF-16 in a cache fails', {'Library/Caches/c.bin': 'Quillfern'.encode('utf-16-le')}, False),
    ('word in the write-ahead log fails', {'a.db': b'clean', 'a.db-wal': b'xxQuillfern Bakeryxx'}, False),
    ('deep nested leftover fails', {'tmp/a/b/c/left.txt': b'Mrs Patel'}, False),
    ('empty folder fails (proves nothing)', {}, False),
    ('part of a word does not count', {'a.db': b'Mrs Pat el Quill fern'}, True),
]


def main():
    wrong = []
    results = [case(n, f, w) for n, f, w in CASES]
    results.append(case('missing folder fails', {}, False, make_folder=False))
    for name, right, ok, bad in results:
        print('%-42s %s%s' % (name, 'ok' if right else 'WRONG', '' if right else ' (passed=%s %s)' % (ok, bad)))
        if not right:
            wrong.append(name)
    if wrong:
        print('FAILED: scan_words.py misjudged: ' + '; '.join(wrong))
        sys.exit(1)
    print('%d of %d samples judged right' % (len(results), len(results)))


if __name__ == '__main__':
    main()
