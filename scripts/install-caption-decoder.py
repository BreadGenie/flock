#!/usr/bin/env python3
"""Install an owned Linux x64 decoder; verify archive and extracted binary."""
import hashlib
import io
from pathlib import Path
import urllib.request
import zipfile

URL = 'https://files.pythonhosted.org/packages/a0/2d/43c8522a2038e9d0e7dbdf3a61195ecc31ca576fb1527a528c877e87d973/imageio_ffmpeg-0.6.0-py3-none-manylinux2014_x86_64.whl'
ARCHIVE_SHA256 = 'c7e46fcec401dd990405049d2e2f475e2b397779df2519b544b8aab515195282'
BINARY_SHA256 = 'e7e7fb30477f717e6f55f9180a70386c62677ef8a4d4d1a5d948f4098aa3eb99'
TARGET = Path(__file__).resolve().parent.parent / '.dev/captions/bin/ffmpeg'

def checked(data, expected):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError('Caption decoder checksum mismatch')
    return data

if TARGET.exists() and hashlib.sha256(TARGET.read_bytes()).hexdigest() == BINARY_SHA256:
    print('Caption decoder verified')
else:
    with urllib.request.urlopen(URL, timeout=60) as response:
        archive = checked(response.read(), ARCHIVE_SHA256)
    with zipfile.ZipFile(io.BytesIO(archive)) as wheel:
        binary = checked(wheel.read('imageio_ffmpeg/binaries/ffmpeg-linux-x86_64-v7.0.2'), BINARY_SHA256)
        TARGET.parent.mkdir(parents=True, exist_ok=True)
        TARGET.write_bytes(binary)
        TARGET.chmod(0o755)
        for name in wheel.namelist():
            if name.endswith(('LICENSE', 'COPYING')):
                (TARGET.parent / Path(name).name).write_bytes(wheel.read(name))
    print('Caption decoder installed')
