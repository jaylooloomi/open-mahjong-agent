# 只有工具（Python、Rust、Go、Node），不含任何參賽專案；專案由同一層的 *.sh 裝進掛載的 /ext。
FROM rust:1-bookworm AS rust
FROM golang:1-bookworm AS go
FROM node:24-bookworm-slim AS node
FROM python:3.12-bookworm
COPY --from=rust /usr/local/cargo /usr/local/cargo
COPY --from=rust /usr/local/rustup /usr/local/rustup
COPY --from=go /usr/local/go /usr/local/go
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV PATH=/usr/local/cargo/bin:/usr/local/go/bin:$PATH RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo RIICHI_EXT=/ext
WORKDIR /repo
