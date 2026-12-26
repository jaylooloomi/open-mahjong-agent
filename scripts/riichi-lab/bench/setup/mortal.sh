#!/usr/bin/env bash
# 把 Mortal（AGPL-3.0）和第三方權重 Mortal-S42（Apache-2.0）抓到 repo 外，編譯、裝好。可以重複執行。
# 需要：git、cargo（Rust 1.88 以上）、python3（3.11～3.13）、curl、sha256sum。
# 需要連得到：github.com、crates.io、pypi.org、huggingface.co、us.aws.cdn.hf.co（權重實際的下載主機）。
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="${RIICHI_EXT:-$HERE/../../../../output/riichi-ext}/mortal"
COMMIT=0cff2b52982be5b1163aa9a62fb01f03ce91e0d2
S42=524981f21a929e3c3b269f65af79b84163bd02ca
SHA=e5f6955b6f19007fd65315e53291b36994493046bc118b991b959e9dc596d660

[ -d "$DIR/.git" ] || git clone -q https://github.com/Equim-chan/Mortal "$DIR"
cd "$DIR"
git cat-file -e "$COMMIT^{commit}" 2>/dev/null || git fetch -q origin
git checkout -q "$COMMIT"

[ -x venv/bin/python ] || "${PYTHON:-python3}" -m venv venv
venv/bin/python -m pip install -q --disable-pip-version-check torch==2.16.0 numpy==2.5.5

PYO3_PYTHON="$DIR/venv/bin/python" cargo build --release --locked -p libriichi --lib
if [ -f target/release/libriichi.dylib ]; then cp target/release/libriichi.dylib mortal/libriichi.so; else cp target/release/libriichi.so mortal/libriichi.so; fi

if ! echo "$SHA  s42-inference.pth" | sha256sum -c --status 2>/dev/null; then
  curl -fL --retry 3 --retry-delay 20 -o s42-inference.pth.part "https://huggingface.co/haor/Mortal-S42/resolve/$S42/weights/s42-inference.pth"
  echo "$SHA  s42-inference.pth.part" | sha256sum -c
  mv s42-inference.pth.part s42-inference.pth
fi
echo "好了：$DIR"
