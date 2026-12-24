# 外部機器人的執行環境：只有 Python 與套件，不含任何外部專案的程式（執行時唯讀掛載）。
#   base    numpy／PyYAML：正式評估用（執行時 --network none）
#   torch   只用來把 .pt 權重（weights_only=True）轉成 npz
#   cpp     編譯 C++ 專案
FROM python:3.12-slim AS net
# 建置環境若走 TLS 代理，把 CA 放進建置目錄的 ca.crt（空檔案表示不需要）
COPY ca.crt /tmp/ca.crt
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1
RUN if [ -s /tmp/ca.crt ]; then cp /tmp/ca.crt /usr/local/share/ca-certificates/build.crt && update-ca-certificates; fi

FROM net AS base
RUN PIP_CERT=/etc/ssl/certs/ca-certificates.crt pip install --index-url https://pypi.org/simple numpy==2.2.6 PyYAML==6.0.2
ENV OPENBLAS_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1

FROM base AS torch
RUN PIP_CERT=/etc/ssl/certs/ca-certificates.crt pip install --index-url https://pypi.org/simple torch==2.7.1

# Ubuntu 官方套件站（Debian 的套件站不一定在允許連線的清單裡）；有 ca.crt 時改走 HTTPS
FROM ubuntu:24.04 AS cpp
COPY ca.crt /tmp/ca.crt
RUN if [ -s /tmp/ca.crt ]; then \
      sed -i 's#http://#https://#' /etc/apt/sources.list.d/ubuntu.sources && \
      echo 'Acquire::https::CaInfo "/tmp/ca.crt";' > /etc/apt/apt.conf.d/99ca; fi; \
    apt-get update && apt-get install -y --no-install-recommends g++ make
