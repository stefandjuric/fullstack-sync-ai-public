#!/usr/bin/env python3
"""F14-R4 research-only Model2Vec stdin/stdout worker.

Long-lived process: one JSON request per line, one JSON response per line.
Not a FullStack Sync AI production dependency. Offline after model is cached.

Note: model2vec StaticModel.from_pretrained does not accept `revision=`.
Pinned revisions are resolved via huggingface_hub.snapshot_download into a
local directory, then loaded with local_files_only semantics.
"""

from __future__ import annotations

import json
import sys
import time
import traceback
from typing import Any


def _respond(payload: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def _resolve_model_path(req: dict[str, Any]) -> tuple[str, str | None]:
    """Return (load_path, resolved_revision)."""
    local_path = req.get("localPath")
    if isinstance(local_path, str) and local_path.strip():
        return local_path, req.get("revision")

    model_id = req["modelId"]
    revision = req.get("revision")
    local_files_only = bool(req.get("localFilesOnly", True))

    # Prefer huggingface_hub snapshot so revision pins work.
    from huggingface_hub import snapshot_download  # type: ignore

    path = snapshot_download(
        repo_id=model_id,
        revision=revision,
        local_files_only=local_files_only,
    )
    return path, revision


def main() -> int:
    model = None
    model_id = None
    model_revision = None
    model_path = None
    dimensions = None
    normalize = True

    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        started = time.perf_counter()
        try:
            req = json.loads(line)
            op = req.get("op")
            if op == "ping":
                _respond({"ok": True, "op": "ping", "loaded": model is not None})
                continue
            if op == "load":
                from model2vec import StaticModel  # type: ignore

                model_id = req.get("modelId")
                model_revision = req.get("revision")
                normalize = bool(req.get("normalize", True))
                model_path, model_revision = _resolve_model_path(req)
                model = StaticModel.from_pretrained(
                    model_path,
                    normalize=normalize,
                    force_download=False,
                )
                probe = model.encode(["probe"])
                dimensions = int(len(probe[0]))
                _respond(
                    {
                        "ok": True,
                        "op": "load",
                        "modelId": model_id,
                        "revision": model_revision,
                        "modelPath": model_path,
                        "dimensions": dimensions,
                        "normalize": normalize,
                        "elapsedMs": (time.perf_counter() - started) * 1000.0,
                    }
                )
                continue
            if op == "embed":
                if model is None:
                    raise RuntimeError("model-not-loaded")
                texts = req.get("texts")
                if not isinstance(texts, list):
                    raise ValueError("texts-must-be-list")
                vectors = model.encode(texts)
                out = []
                for row in vectors:
                    vals = [float(x) for x in row]
                    if any(not (v == v) or v in (float("inf"), float("-inf")) for v in vals):
                        raise ValueError("non-finite-vector")
                    if dimensions is not None and len(vals) != dimensions:
                        raise ValueError(
                            f"dimension-mismatch:expected={dimensions}:actual={len(vals)}"
                        )
                    out.append(vals)
                _respond(
                    {
                        "ok": True,
                        "op": "embed",
                        "dimensions": dimensions,
                        "vectors": out,
                        "elapsedMs": (time.perf_counter() - started) * 1000.0,
                    }
                )
                continue
            if op == "shutdown":
                _respond({"ok": True, "op": "shutdown"})
                return 0
            raise ValueError(f"unknown-op:{op}")
        except Exception as exc:  # noqa: BLE001 — research worker surface
            _respond(
                {
                    "ok": False,
                    "error": str(exc),
                    "errorType": type(exc).__name__,
                    "traceback": traceback.format_exc(limit=5),
                    "elapsedMs": (time.perf_counter() - started) * 1000.0,
                }
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
