# F14-R4 — Model2Vec provisioning plan

**Status:** APPROVED and COMPLETED (owner-authorized 2026-12-08).

## Spec conflict resolution

| Source | Statement |
| --- | --- |
| `f14-r4-model2vec-evaluation-specification.md` | Fail closed on model download unless owner-approved cached fixture present |
| F14-R4 instruction §5 | Report packages/versions/destinations; require explicit owner approval before install |
| F14-R4 instruction arms | Broader A–G ablation (includes Nomic historical compare) vs original sketch A/E/G |

**Resolution:** Used instruction A–G arms. Fresh local Nomic on the same synthetic corpus for speed comparison. F8.21b retained as **HISTORICAL** (non-equivalent; no direct speedup ratio from it).

## Installed identity

| Field | Value |
| --- | --- |
| Model id | `minishlab/potion-code-16M-v2` |
| Pinned revision | `e9d2a44ca6a05ac6685f3b23709ea57eb7352d5b` |
| License | MIT |
| Dimensions | 256 (verified) |
| Runtime | `model2vec==0.12.1` in `.local/f14-r4-model2vec/venv` |
| Destinations | `.local/f14-r4-model2vec/{venv,hf-home,cache}/` |
| Artifact hashes | `.local/f14-r4-model2vec/model-artifact-hashes.json` |
| Pip freeze | `.local/f14-r4-model2vec/pip-freeze.txt` |
| Offline | Verified with `local_files_only=True` |

**Substitution note:** Model2Vec `from_pretrained` lacks `revision=`; provisioner uses `snapshot_download(revision=…)` then loads the snapshot path. Model and package versions were **not** substituted.
