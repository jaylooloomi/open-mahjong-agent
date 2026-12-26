# 只有工具（Python 3.12、Rust、Node），不含 Mortal-S42 本身；它由 mortal-s42.sh 裝進掛載的資料夾。
FROM rust:1-bookworm AS rust
FROM node:24-bookworm-slim AS node
FROM python:3.12-bookworm
COPY --from=rust /usr/local/cargo /usr/local/cargo
COPY --from=rust /usr/local/rustup /usr/local/rustup
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV PATH=/usr/local/cargo/bin:$PATH RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo RIICHI_EXT=/ext
WORKDIR /repo
