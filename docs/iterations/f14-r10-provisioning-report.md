# F14-R10.2 — Provisioning Report

- **Date:** 2026-12-09
- **Starting HEAD:** `0902995a982ee7b3468a65d001972c05947322d9`
- **Branch:** `feature/f14-retrieval-optimization`
- **Gate accepted:** `F14_R10_BENCHMARK_READY_FOR_PROVISIONING`

## Install root

All installs under gitignored `.local/competitive-benchmark/`. No global installs. No `semble install` / `codegraph install` agent wiring. Isolated `HOME` for DevLens. Telemetry disabled where configurable (`HF_HUB_DISABLE_TELEMETRY`, `DO_NOT_TRACK`, `CODEGRAPH_NO_DAEMON=1`).

## Competitor pins (resolved)

| Arm | Tool | Version | Resolved SHA | Status |
| --- | --- | --- | --- | --- |
| E | Semble | 0.9.0 | `22a6c4c6ec1a35ada3ac9dac7682df26f302576c` | Installed + executed |
| F | CodeGraph | 1.6.7 | `1dd70eb2f9987e2110f8962557f467f6107a94ae` | Installed + executed |
| G | DevLens | 1.0.3 | `8164fb47db591e1f13b6bcbb812e2d39d6840dea` | Installed + executed (AGPL isolated) |
| B | FSSync public alpha | 0.1.0-alpha.1 | `e24308c09aa8a8bc2fe45269f33b09094f59bcef` | Cloned + built + executed |

### Models / lockfiles

- Semble dense: `minishlab/blink-code-16M-int8`; sparse: `minishlab/shimmer`; `model2vec==0.12.1`
- Semble pip freeze: `.local/competitive-benchmark/logs/semble-pip-freeze.txt`
- CodeGraph / DevLens: package-lock.json under each isolated npm prefix
- Semble HF cache ≈ 71 MiB under `.local/competitive-benchmark/semble/hf-cache`

## Public repositories

| Repo | SHA | License | Indexed corpus | Notes |
| --- | --- | --- | --- | --- |
| Excalidraw | `f50332d53b64180fa3907308a477120cf9559632` | MIT | `packages/excalidraw` bounded | Original clone unmodified |
| Dub | `d491d094ff6d0285916338ce9df27a21690df4e8` | AGPL-3.0 (non-ee) | `packages/` only; `ee/` excluded | Original unmodified |
| .NET eShop | `f75cb1d7f56b6a65dbe0eb578a3e8317a542d6bd` | MIT | full tree for CodeGraph | DevLens C# unsupported (JS misdetect) |
| FSSync public alpha | `e24308c…` | Apache-2.0 | source tree | Also Arm B install |

No suitable public React/.NET dual-stack monorepo with reliable dual labels found; specialized cross-layer remains on `fixtures/react-aspnet-preview`.

## Reproducible commands (selected)

```bash
# Semble (isolated)
uv venv .local/competitive-benchmark/semble/.venv
HF_HOME=.local/competitive-benchmark/semble/hf-cache \
SEMBLE_CACHE_LOCATION=.local/competitive-benchmark/semble/hf-cache \
uv pip install -e .local/competitive-benchmark/semble/src --python .local/competitive-benchmark/semble/.venv/bin/python
.local/competitive-benchmark/semble/.venv/bin/semble search -k 20 --format json "QUERY" CORPUS

# CodeGraph (isolated; no agent install)
npm install @colbymchenry/codegraph@1.6.7 --prefix .local/competitive-benchmark/codegraph/prefix
CODEGRAPH_NO_DAEMON=1 \
  .local/competitive-benchmark/codegraph/prefix/node_modules/.bin/codegraph init -y --local-only CORPUS
CODEGRAPH_NO_DAEMON=1 \
  .local/competitive-benchmark/codegraph/prefix/node_modules/.bin/codegraph query -p CORPUS -l 20 -j "QUERY"

# DevLens (isolated HOME; no --summarize)
HOME=.local/competitive-benchmark/isolated-home \
  .local/competitive-benchmark/devlens/prefix/node_modules/.bin/devlens analyze --quiet CORPUS
HOME=.local/competitive-benchmark/isolated-home \
  .local/competitive-benchmark/devlens/prefix/node_modules/.bin/devlens find-nodes "QUERY" -g GRAPH_ID --json --quiet
```

## Licensing limitations (publication)

- DevLens AGPL-3.0: separate process only; no import/copy into FSSync; redistribution of combined artifacts requires legal review.
- Dub AGPL-3.0 (non-ee): isolated benchmark corpus; proprietary `ee/` paths excluded; publication of derived indexes needs AGPL compliance review.
- FSSync remains Apache-2.0; competitor code not incorporated.

## Failed / unavailable arms

- Arm A: intentionally not scored deterministically.
- DevLens on eShop: language misdetect → **unsupported** for C# common-capability ranking (not scored as failure).
- No competitor required external corpus transmission; none blocked for that reason.
