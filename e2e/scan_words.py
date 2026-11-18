"""Looks for words the robot typed anywhere in a folder (APP-CHECKLIST 43ai): database leftovers, write-ahead log,
caches, temporary files. Each word is looked for as UTF-8 and as UTF-16 (how iOS stores some text).

    python3 scan_words.py <folder> <word> [<word> ...]

Prints what it read; exits 1 when a word is found, a file cannot be read, or the folder holds no files at all
(an empty or missing folder proves nothing). Its own sample test is test_scan_words.py (43ad).
"""
import sys
from pathlib import Path


def scan(folder, words):
    """Returns (files read, list of problems)."""
    pats = [w.encode() for w in words] + [w.encode('utf-16-le') for w in words]
    root = Path(folder)
    if not root.is_dir():
        return 0, ['%s is not a folder' % folder]
    bad, n = [], 0
    for p in root.rglob('*'):
        if not p.is_file():
            continue
        n += 1
        try:
            b = p.read_bytes()
        except OSError as e:
            bad.append('%s (unreadable: %s)' % (p, e))
            continue
        hits = [w for w, pat in zip(words * 2, pats) if pat in b]
        if hits:
            bad.append('%s (holds %s)' % (p, ', '.join(sorted(set(hits)))))
    if n == 0:
        bad.append('no files at all in %s' % folder)
    return n, bad


def main():
    if len(sys.argv) < 3:
        sys.exit('usage: scan_words.py <folder> <word> [<word> ...]')
    n, bad = scan(sys.argv[1], sys.argv[2:])
    if bad:
        print('FAILED: words typed in the run found, or the folder could not be checked: ' + '; '.join(bad[:10]))
        sys.exit(1)
    print('Data folder: %d files, none holding %s (ok)' % (n, ', '.join(sys.argv[2:])))


if __name__ == '__main__':
    main()
