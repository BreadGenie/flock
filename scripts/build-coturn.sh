#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
PREFIX="$ROOT/.dev/turn"
mkdir -p .dev/sources .dev/build "$PREFIX"
export PATH="$HOME/.local/bin:$HOME/.local/opt/system/bin:$PATH"
node --input-type=module <<'JS'
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
for(const s of JSON.parse(readFileSync('scripts/turn-sources.json'))){
 const f=`.dev/sources/${s.name}-${s.version}.tar.gz`;
 if(!existsSync(f)) execFileSync('curl',['--fail','--location','--retry','3',s.url,'-o',f],{stdio:'inherit'});
 if(createHash('sha256').update(readFileSync(f)).digest('hex')!==s.sha256)throw Error(`Checksum mismatch: ${f}`);
 execFileSync('tar',['xf',f,'-C','.dev/build'],{stdio:'inherit'});
}
JS
for patchfile in native/coturn/*.patch; do patch -d .dev/build/coturn-4.18.0 -p1 < "$patchfile"; done
export LD_LIBRARY_PATH="$PREFIX/lib:$HOME/.local/opt/system/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
export CC="${CC:-gcc}" CXX="${CXX:-g++}"
export PKGCONFIG="${PKGCONFIG:-$(command -v pkg-config)}"
export PKG_CONFIG_PATH="$PREFIX/lib/pkgconfig"
export CFLAGS="-O2 -I$PREFIX/include"
export CPPFLAGS="-I$PREFIX/include" LDFLAGS="-L$PREFIX/lib -Wl,-rpath,$PREFIX/lib"
JOBS="${BUILD_JOBS:-4}"
(cd .dev/build/openssl-3.5.9; ./Configure --prefix="$PREFIX" --libdir=lib no-tests; make -j"$JOBS"; make install_sw)
(cd .dev/build/libevent-2.1.13-stable; ./configure --prefix="$PREFIX" --disable-samples --disable-libevent-regress; make -j"$JOBS"; make install)
(cd .dev/build/coturn-4.18.0; export TURN_NO_MYSQL=1 TURN_NO_PQ=1 TURN_NO_SQLITE=1 TURN_NO_MONGO=1 TURN_NO_HIREDIS=1 TURN_NO_PROMETHEUS=1; ./configure --prefix="$PREFIX"; make -j"$JOBS"; make install)
"$PREFIX/bin/turnserver" --version
