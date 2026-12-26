#!/usr/bin/env bash
# 抓 Akagi、編譯它的內建打法（native_bot）和轉接程式。只編 native_bot，不編也不執行連線、自動操作的部分。
# 需要 git、Rust（cargo 1.85 以上）；會從 crates.io 下載套件。可以重複執行。
#   bash scripts/riichi-lab/bench/setup/akagi.sh              → 只裝參賽用的
#   bash scripts/riichi-lab/bench/setup/akagi.sh reference    → 另外編原版 NativeBot（對照用，Linux 要先裝 webkit2gtk 等套件，見報告）
set -euo pipefail
SHA=6f5ee73a82f12fbb1121a1f2c3e3f62e2987c81d
WEIGHTS=33c20aaba3f349ef689df73b726224804dc4aaff99922093d8f30cc38d709a1d
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT="${RIICHI_EXT:-$BENCH/../../../output/riichi-ext}"
mkdir -p "$EXT"; EXT="$(cd "$EXT" && pwd)"

if [ "$(git -C "$EXT/akagi" rev-parse HEAD 2>/dev/null || true)" != "$SHA" ] || [ ! -f "$EXT/akagi/native_bot/Cargo.toml" ]; then
  mkdir -p "$EXT/akagi"
  [ -d "$EXT/akagi/.git" ] || git -C "$EXT/akagi" init -q
  # Windows 的 git 可能把換行改成 CRLF；權重是二進位，用雜湊確認
  git -C "$EXT/akagi" fetch -q --depth 1 https://github.com/shinkuan/Akagi "$SHA"
  git -C "$EXT/akagi" -c advice.detachedHead=false -c core.autocrlf=false checkout -q --detach "$SHA"
fi
if command -v sha256sum >/dev/null; then echo "$WEIGHTS  $EXT/akagi/native_bot/weights/akagi4p.safetensors" | sha256sum -c -; fi

build() { # 來源資料夾 目的資料夾
  mkdir -p "$2"
  cp -R "$1/Cargo.toml" "$1/src" "$2/"
  if [ -f "$1/Cargo.lock" ]; then cp "$1/Cargo.lock" "$2/"; fi
  # 指定輸出位置，使用者自己設的 CARGO_TARGET_DIR 才不會讓登記檔找不到執行檔
  cargo build --release --locked --manifest-path "$2/Cargo.toml" --target-dir "$2/target"
}
build "$BENCH/adapters/akagi" "$EXT/akagi-bench"
if [ "${1:-}" = reference ]; then
  mkdir -p "$EXT/akagi/frontend/dist"   # 原版編譯時要有這個資料夾，內容用不到
  build "$BENCH/adapters/akagi/reference" "$EXT/akagi-reference"
fi
echo "完成：$EXT/akagi-bench/target/release/akagi-bench"
