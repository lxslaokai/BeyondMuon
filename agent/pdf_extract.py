"""Local-only, short-lived PDF worker. Input and output are pipes, not filenames."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys


def main():
    wheel = Path(__file__).with_name('pypdf-7.4.0-py3-none-any.whl')
    if sha256(wheel.read_bytes()).hexdigest() != '3a424a03c8eb7fee05a7224b74db97f117b2fadb1627bfdee0cf5b27561492e9':
        raise ValueError('PDF reader integrity')
    sys.path.insert(0, str(wheel))
    from pypdf import PdfReader
    reader = PdfReader(BytesIO(sys.stdin.buffer.read(12*1024*1024+1)))
    if reader.is_encrypted:
        raise ValueError('encrypted')
    count = len(reader.pages)
    parts = []
    for i in range(min(24, count)):
        text = ' '.join(reader.pages[i].extract_text().split())
        if len(text) >= 12:
            parts.append(dict(label=f'第 {i+1} 页', text=text[:800]))
        if len(parts) == 8:
            break
    print(json.dumps(dict(pages=count, parts=parts)))


if __name__ == '__main__':
    main()
