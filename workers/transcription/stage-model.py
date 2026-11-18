"""Stream and verify the pinned F32 checkpoint while staging it at inference precision."""

import hashlib
import json
import shutil
import struct
import sys
import urllib.request
from pathlib import Path

import numpy as np

from protocol import MODEL, REVISION

SHARDS = {
    'model-00001-of-00002.safetensors': '084aa9aadbf48503a73cee2d5a2960bb272428e33fc96fcb7cc09cad53fcdfe4',
    'model-00002-of-00002.safetensors': 'c0d42c5d57befad7b259b42a9061bf8c157c8a65b2c444a68cfddf15bd4ba5c2',
}
ORIGIN = 'https://huggingface.co/' + MODEL


def convert(target, name, expected):
    destination = target / name
    temporary = destination.with_suffix('.tmp')
    sha = hashlib.sha256()
    with urllib.request.urlopen(f'{ORIGIN}/resolve/{REVISION}/{name}', timeout=45) as upstream:
        def read(length):
            data = upstream.read(length)
            if len(data) != length:
                raise ValueError('Incomplete checkpoint')
            sha.update(data)
            return data

        length = struct.unpack('<Q', read(8))[0]
        metadata = json.loads(read(length))
        fields = [(key, entry) for key, entry in metadata.items() if key != '__metadata__']
        fields.sort(key=lambda pair: pair[1]['data_offsets'][0])
        converted = {'__metadata__': metadata.get('__metadata__', {})}
        offset = 0
        for key, entry in fields:
            start, end = entry['data_offsets']
            if entry['dtype'] != 'F32':
                raise ValueError('Unexpected tensor type in pinned model')
            size = (end - start) // 2
            converted[key] = dict(dtype='F16', shape=entry['shape'], data_offsets=[offset, offset + size])
            offset += size
        header = json.dumps(converted, separators=(',', ':')).encode()
        header += b' ' * (-len(header) % 8)
        with temporary.open('wb') as output:
            output.write(struct.pack('<Q', len(header)))
            output.write(header)
            cursor = 0
            for _, entry in fields:
                start, end = entry['data_offsets']
                if start != cursor:
                    raise ValueError('Unexpected checkpoint tensor offsets')
                while cursor < end:
                    chunk = read(min(16 * 1024**2, end - cursor))
                    output.write(np.frombuffer(chunk, '<f4').astype('<f2').tobytes())
                    cursor += len(chunk)
        if upstream.read(1) or sha.hexdigest() != expected:
            temporary.unlink(missing_ok=True)
            raise ValueError('Pinned checkpoint hash mismatch')
    temporary.replace(destination)
    return destination.stat().st_size


def stage(target):
    if shutil.disk_usage(target.parent).free < 13 * 1024**3:
        raise ValueError('Insufficient disk for verified checkpoint staging')
    target.mkdir(mode=0o700, exist_ok=True)
    with urllib.request.urlopen(f'{ORIGIN.replace("huggingface.co/", "huggingface.co/api/models/")}/revision/{REVISION}',
                                timeout=15) as upstream:
        names = [item['rfilename'] for item in json.load(upstream)['siblings']]
    size = 0
    for name, expected in SHARDS.items():
        size += convert(target, name, expected)
        print('Verified and staged', name, flush=True)
    for name in names:
        if name.endswith(('.json', '.txt')):
            with urllib.request.urlopen(f'{ORIGIN}/resolve/{REVISION}/{name}', timeout=15) as upstream:
                data = upstream.read()
            if name == 'model.safetensors.index.json':
                index = json.loads(data)
                index['metadata']['total_size'] //= 2
                data = json.dumps(index).encode()
            (target / name).write_bytes(data)
    (target / 'jetbridge-revision').write_text(REVISION + '\n')
    print('Staged model bytes:', size, flush=True)


if __name__ == '__main__':
    stage(Path(sys.argv[1]))
