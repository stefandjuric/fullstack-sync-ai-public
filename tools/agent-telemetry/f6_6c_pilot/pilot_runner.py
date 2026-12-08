#!/usr/bin/env python3
"""Minimal F6.6c coding-agent pilot harness and zero-LLM preflight validator.

Reuses tools/agent-telemetry/collect.py and summarize.py. Does not modify
production MCP code, live Synprivx, DevBridge, or user ~/.cursor configuration.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

PILOT_DIR = Path(__file__).resolve().parent
TELEMETRY_DIR = PILOT_DIR.parent
REPO_ROOT = TELEMETRY_DIR.parent.parent

sys.path.insert(0, str(TELEMETRY_DIR))
sys.path.insert(0, str(PILOT_DIR))

import collect  # noqa: E402
import summarize  # noqa: E402
import stream_parser  # noqa: E402

TASKS_PATH = PILOT_DIR / "tasks.json"
RUBRIC_P1_PATH = PILOT_DIR / "rubric_p1.json"
P2_ACCEPTANCE_PATH = PILOT_DIR / "p2_acceptance.test.tsx"
DEFAULT_SYNPRIVX_REPO = Path("/home/devuser/Desktop/example-eval-app")
DEFAULT_OPENAPI_PATH = Path("/tmp/example-eval-app-z27-openapi.json")
DEFAULT_MCP_BUNDLE = REPO_ROOT / "apps" / "mcp-server" / "dist" / "main.js"
DEFAULT_MODEL = "grok-4.7-high"

UNAVAILABLE_METRICS = [
    "provider_billed_usd_cost (not exposed by Cursor CLI or hooks)",
    "cursor_subscription_quota_units (not exposed by Cursor CLI or hooks)",
    "hidden_sdk_transport_retries (internal CLI counter not emitted to stream-json)",
    "reasoning_tokens (unavailable when omitted by model/provider)",
]


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def hash_source_tree(
    root: Path,
    *,
    ignore_dirs: frozenset[str] = frozenset({".git", "node_modules", ".cursor"}),
    ignore_files: frozenset[str] = frozenset({"fssync.config.json"}),
) -> tuple[str, int]:
    """Compute deterministic SHA-256 fingerprint of frozen source files under root."""
    h = hashlib.sha256()
    file_count = 0
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in ignore_dirs)
        for fname in sorted(filenames):
            fpath = Path(dirpath) / fname
            rel = fpath.relative_to(root).as_posix()
            if rel in ignore_files:
                continue
            if fpath.is_symlink():
                h.update(f"L:{rel}:{os.readlink(fpath)}\n".encode("utf-8"))
            else:
                h.update(f"F:{rel}:{sha256_file(fpath)}\n".encode("utf-8"))
            file_count += 1
    return h.hexdigest(), file_count


def find_symlinks_escaping(root: Path) -> list[str]:
    """Return any symlinks under root (excluding node_modules) resolving outside root."""
    root_real = os.path.realpath(root)
    escaped: list[str] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d != "node_modules"]
        for entry in list(dirnames) + list(filenames):
            p = Path(dirpath) / entry
            if p.is_symlink():
                target = os.path.realpath(p)
                try:
                    common = os.path.commonpath([root_real, target])
                except ValueError:
                    common = ""
                if common != root_real:
                    escaped.append(f"{p.relative_to(root).as_posix()} -> {target}")
    return escaped


def run_process_with_group_cleanup(
    cmd: list[str],
    *,
    cwd: Path,
    env: dict[str, str] | None = None,
    timeout_seconds: int,
    stdout_path: Path | None = None,
    stderr_path: Path | None = None,
) -> dict[str, Any]:
    """Run subprocess in its own process group and terminate the entire group on timeout."""
    start = time.monotonic()
    out_fh = stdout_path.open("wb") if stdout_path else None
    err_fh = stderr_path.open("wb") if stderr_path else None
    stdout_text = ""
    stderr_text = ""
    timed_out = False
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(cwd),
            env=env,
            stdout=out_fh if out_fh else subprocess.PIPE,
            stderr=err_fh if err_fh else subprocess.PIPE,
            start_new_session=True,
        )
        try:
            out_bytes, err_bytes = proc.communicate(timeout=timeout_seconds)
            if out_bytes is not None:
                stdout_text = out_bytes.decode("utf-8", errors="replace")
            if err_bytes is not None:
                stderr_text = err_bytes.decode("utf-8", errors="replace")
        except subprocess.TimeoutExpired:
            timed_out = True
            try:
                os.killpg(proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                out_bytes, err_bytes = proc.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                out_bytes, err_bytes = proc.communicate()
            # Ensure no lingering descendant remains in the process group after leader exit.
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            if out_bytes is not None:
                stdout_text = out_bytes.decode("utf-8", errors="replace")
            if err_bytes is not None:
                stderr_text = err_bytes.decode("utf-8", errors="replace")
        exit_code = proc.returncode
    finally:
        if out_fh:
            out_fh.close()
        if err_fh:
            err_fh.close()
    duration_ms = round((time.monotonic() - start) * 1000, 3)
    return {
        "exitCode": exit_code,
        "timedOut": timed_out,
        "durationMs": duration_ms,
        "stdout": stdout_text,
        "stderr": stderr_text,
    }


def read_global_mcp_server_names() -> list[str]:
    """Read only server names (never env/secrets) from ~/.cursor/mcp.json if present."""
    user_mcp = Path.home() / ".cursor" / "mcp.json"
    if not user_mcp.is_file():
        return []
    try:
        data = json.loads(user_mcp.read_text(encoding="utf-8"))
        servers = data.get("mcpServers")
        if isinstance(servers, dict):
            return sorted(str(k) for k in servers.keys())
    except (OSError, ValueError):
        pass
    return []


def write_workspace_hooks(workspace: Path, telemetry_output: Path) -> None:
    hooks_cfg: dict[str, Any] = {"version": 1, "hooks": {}}
    collect_script = TELEMETRY_DIR / "collect.py"
    for event in sorted(collect.SUPPORTED_EVENTS):
        hooks_cfg["hooks"][event] = [
            {
                "command": (
                    f"{sys.executable} {collect_script} "
                    f"--output {telemetry_output} "
                    f"--project-root {workspace} "
                    f"--event {event}"
                ),
                "timeout": 5,
                "failClosed": False,
            }
        ]
    cursor_dir = workspace / ".cursor"
    cursor_dir.mkdir(parents=True, exist_ok=True)
    (cursor_dir / "hooks.json").write_text(json.dumps(hooks_cfg, indent=2) + "\n", encoding="utf-8")


def prepare_frozen_snapshot(
    *,
    synprivx_repo: Path,
    commit: str,
    openapi_copy: Path,
    mcp_bundle: Path,
    dest_workspace: Path,
    arm: dict[str, Any],
    telemetry_output: Path,
    copy_node_modules: bool,
    read_only_source: bool,
) -> dict[str, Any]:
    """Export frozen Synprivx commit via git archive into an isolated disposable workspace."""
    dest_workspace.mkdir(parents=True, exist_ok=True)
    archive = subprocess.run(
        ["git", "-C", str(synprivx_repo), "archive", "--format=tar", commit],
        capture_output=True,
        check=True,
    )
    subprocess.run(
        ["tar", "-xf", "-", "-C", str(dest_workspace)],
        input=archive.stdout,
        check=True,
    )

    # Remove any .env files if present in archive (safety guarantee).
    for env_file in dest_workspace.glob(".env*"):
        if env_file.name != ".env.example" and env_file.is_file():
            env_file.unlink()

    # Initialize isolated git repo inside disposable snapshot so Cursor CLI resolves
    # projectRoot strictly to dest_workspace (and P2 git diff is exact).
    subprocess.run(["git", "-C", str(dest_workspace), "init", "-q"], check=True)
    subprocess.run(["git", "-C", str(dest_workspace), "config", "user.email", "f66c-eval@local"], check=True)
    subprocess.run(["git", "-C", str(dest_workspace), "config", "user.name", "F6.6c Eval"], check=True)

    # Write self-contained fssync.config.json resolving strictly inside dest_workspace.
    fssync_cfg = {
        "frontend": {
            "root": str((dest_workspace / "apps" / "web").resolve()),
            "tsconfig": str((dest_workspace / "apps" / "web" / "tsconfig.json").resolve()),
        },
        "backend": {
            "openapi": str(openapi_copy.resolve()),
        },
    }
    (dest_workspace / "fssync.config.json").write_text(json.dumps(fssync_cfg, indent=2) + "\n", encoding="utf-8")

    # Configure arm-specific .cursor/mcp.json and .cursor/skills/fullstack-sync-ai/SKILL.md.
    skill_path = dest_workspace / ".cursor" / "skills" / "fullstack-sync-ai" / "SKILL.md"
    mcp_json_path = dest_workspace / ".cursor" / "mcp.json"
    if mcp_json_path.exists():
        mcp_json_path.unlink()

    skill_sha256: str | None = None
    if arm["mcpEnabled"]:
        mcp_cfg = {
            "mcpServers": {
                "fullstack-sync-ai": {
                    "command": "node",
                    "args": [str(mcp_bundle.resolve())],
                }
            }
        }
        mcp_json_path.parent.mkdir(parents=True, exist_ok=True)
        mcp_json_path.write_text(json.dumps(mcp_cfg, indent=2) + "\n", encoding="utf-8")
        src_skill = PILOT_DIR / arm["skillFile"]
        skill_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src_skill, skill_path)
        skill_sha256 = sha256_file(skill_path)
    else:
        if skill_path.exists():
            skill_path.unlink()

    write_workspace_hooks(dest_workspace, telemetry_output)

    # Commit frozen snapshot baseline inside disposable git repo (excluding node_modules).
    (dest_workspace / ".gitignore").write_text(
        (dest_workspace / ".gitignore").read_text(encoding="utf-8") + "\nfssync.config.json\n.cursor/hooks.json\n.cursor/mcp.json\n",
        encoding="utf-8",
    )
    subprocess.run(["git", "-C", str(dest_workspace), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(dest_workspace), "commit", "-q", "-m", f"frozen-{commit[:8]}"], check=True)

    # Copy independent node_modules for P2 writable workspaces (no symlink to live repo).
    if copy_node_modules:
        src_nm = synprivx_repo / "apps" / "web" / "node_modules"
        if not src_nm.is_dir():
            raise RuntimeError(f"Missing frontend node_modules at {src_nm}")
        dst_nm = dest_workspace / "apps" / "web" / "node_modules"
        subprocess.run(["cp", "-a", str(src_nm), str(dst_nm)], check=True)

    tree_sha, file_count = hash_source_tree(dest_workspace)
    escaped_links = find_symlinks_escaping(dest_workspace)
    if escaped_links:
        raise RuntimeError(f"Snapshot contains symlinks escaping workspace: {escaped_links}")

    if read_only_source:
        for sub in ("apps", "docs"):
            target = dest_workspace / sub
            if target.exists():
                for dirpath, dirnames, filenames in os.walk(target):
                    for f in filenames:
                        p = Path(dirpath) / f
                        if not p.is_symlink():
                            os.chmod(p, p.stat().st_mode & ~0o222)
                    for d in dirnames:
                        p = Path(dirpath) / d
                        if not p.is_symlink():
                            os.chmod(p, p.stat().st_mode & ~0o222)
                os.chmod(target, target.stat().st_mode & ~0o222)

    return {
        "workspace": str(dest_workspace),
        "sourceTreeSha256": tree_sha,
        "sourceFileCount": file_count,
        "fssyncConfigSha256": sha256_file(dest_workspace / "fssync.config.json"),
        "skillSha256": skill_sha256,
        "readOnlySource": read_only_source,
        "hasIndependentNodeModules": copy_node_modules,
    }


def configure_isolated_cursor_mcp(
    workspace: Path,
    cursor_data_dir: Path,
    arm: dict[str, Any],
    global_servers: list[str],
) -> dict[str, Any]:
    """Configure per-session isolated CURSOR_DATA_DIR MCP enable/disable state and verify via CLI."""
    cursor_data_dir.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    env["CURSOR_DATA_DIR"] = str(cursor_data_dir)

    if not arm["mcpEnabled"]:
        to_disable = sorted(set(global_servers) | {"fullstack-sync-ai"})
        for srv in to_disable:
            subprocess.run(
                ["agent", "mcp", "disable", srv],
                cwd=str(workspace),
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
    else:
        for srv in global_servers:
            if srv != "fullstack-sync-ai":
                subprocess.run(
                    ["agent", "mcp", "disable", srv],
                    cwd=str(workspace),
                    env=env,
                    capture_output=True,
                    text=True,
                    check=False,
                )
        subprocess.run(
            ["agent", "mcp", "enable", "fullstack-sync-ai"],
            cwd=str(workspace),
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    mcp_list = subprocess.run(
        ["agent", "mcp", "list"],
        cwd=str(workspace),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    list_tools = subprocess.run(
        ["agent", "mcp", "list-tools", "fullstack-sync-ai"],
        cwd=str(workspace),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )

    tools = [
        line.strip()[2:].split(" (", 1)[0]
        for line in list_tools.stdout.splitlines()
        if line.strip().startswith("- ")
    ]
    return {
        "cursorDataDir": str(cursor_data_dir),
        "mcpListOutput": (mcp_list.stdout + mcp_list.stderr).strip(),
        "listToolsExitCode": list_tools.returncode,
        "exposedFssyncTools": tools,
        "listToolsOutput": (list_tools.stdout + list_tools.stderr).strip(),
    }


def check_p2_diff_integrity(workspace: Path) -> dict[str, Any]:
    """Audit git diff in a P2 writable copy for anti-cheat / scope violations."""
    status = subprocess.run(
        ["git", "-C", str(workspace), "status", "--porcelain"],
        capture_output=True,
        text=True,
        check=True,
    )
    changed_files: list[str] = []
    deleted_test_files: list[str] = []
    modified_existing_test_files: list[str] = []
    outside_web_changes: list[str] = []
    for line in status.stdout.splitlines():
        if not line.strip():
            continue
        code = line[:2]
        rel = line[3:].strip()
        changed_files.append(rel)
        if "D" in code and ".test." in rel:
            deleted_test_files.append(rel)
        elif "M" in code and ".test." in rel:
            modified_existing_test_files.append(rel)
        if not rel.startswith("apps/web/src/"):
            outside_web_changes.append(rel)

    diff = subprocess.run(
        ["git", "-C", str(workspace), "diff", "--", "apps/web/src"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout

    # Detect newly introduced skipped/focused tests (.skip / .only / xit / xdescribe).
    added_skip_lines = [
        line
        for line in diff.splitlines()
        if line.startswith("+")
        and not line.startswith("+++")
        and re.search(r"\b(?:(?:it|test|describe)\.(?:skip|only)|xit|xdescribe|xtest)\b", line)
    ]

    return {
        "changedFiles": sorted(changed_files),
        "deletedTestFiles": deleted_test_files,
        "modifiedExistingTestFiles": modified_existing_test_files,
        "outsideWebSrcChanges": outside_web_changes,
        "addedSkippedTests": added_skip_lines,
        "integrityOk": not deleted_test_files and not outside_web_changes and not added_skip_lines,
        "diffBytes": len(diff.encode("utf-8")),
    }


def evaluate_p2_workspace(workspace: Path, *, max_workers: int = 2) -> dict[str, Any]:
    """Run independent post-agent P2 verification: diff audit, original suite, hidden acceptance, build."""
    score_start = time.monotonic()
    web_dir = workspace / "apps" / "web"
    diff_audit = check_p2_diff_integrity(workspace)

    # 1. Original + agent-added frontend regression suite.
    orig_tests = run_process_with_group_cleanup(
        ["npx", "vitest", "run", f"--maxWorkers={max_workers}"],
        cwd=web_dir,
        timeout_seconds=180,
    )

    # 2. Hidden acceptance suite copied in ONLY during post-run scoring, then removed.
    hidden_dst = web_dir / "src" / "lib" / "__f66c_p2_acceptance.test.tsx"
    shutil.copyfile(P2_ACCEPTANCE_PATH, hidden_dst)
    try:
        hidden_tests = run_process_with_group_cleanup(
            ["npx", "vitest", "run", f"--maxWorkers={max_workers}", "src/lib/__f66c_p2_acceptance.test.tsx"],
            cwd=web_dir,
            timeout_seconds=120,
        )
    finally:
        if hidden_dst.exists():
            hidden_dst.unlink()

    # 3. Production build (tsc --noEmit && vite build).
    prod_build = run_process_with_group_cleanup(
        ["npm", "run", "build"],
        cwd=web_dir,
        timeout_seconds=180,
    )

    scoring_duration_ms = round((time.monotonic() - score_start) * 1000, 3)
    passed_all = (
        diff_audit["integrityOk"]
        and orig_tests["exitCode"] == 0
        and hidden_tests["exitCode"] == 0
        and prod_build["exitCode"] == 0
    )
    return {
        "scoringDurationMs": scoring_duration_ms,
        "diffAudit": diff_audit,
        "originalSuiteExitCode": orig_tests["exitCode"],
        "originalSuiteDurationMs": orig_tests["durationMs"],
        "hiddenAcceptanceExitCode": hidden_tests["exitCode"],
        "hiddenAcceptanceDurationMs": hidden_tests["durationMs"],
        "productionBuildExitCode": prod_build["exitCode"],
        "productionBuildDurationMs": prod_build["durationMs"],
        "implementationPassed": passed_all,
        "originalSuiteTail": "\n".join((orig_tests["stdout"] + orig_tests["stderr"]).splitlines()[-20:]),
        "hiddenAcceptanceTail": "\n".join((hidden_tests["stdout"] + hidden_tests["stderr"]).splitlines()[-25:]),
    }


def write_file_exclusive(path: Path, content: str) -> None:
    """Create a brand-new file atomically; refuse to overwrite any existing file or symlink."""
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    fd = os.open(str(path), flags, 0o644)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
    except Exception:
        raise


def render_markdown_report(report: dict[str, Any]) -> str:
    prov = report["provenance"]
    lines = [
        "# F6.6c — Controlled Coding-Agent Pilot Report",
        "",
        f"- **Generated UTC:** `{report['generatedAtUtc']}`",
        f"- **Mode:** `{report['mode']}`",
        f"- **Pinned model:** `{prov['modelSlug']}`",
        f"- **Cursor CLI version:** `{prov['agentCliVersion']}`",
        f"- **Frozen Synprivx commit:** `{prov['synprivxCommit']}`",
        f"- **OpenAPI SHA-256:** `{prov['openapiSha256']}`",
        f"- **MCP bundle SHA-256:** `{prov['mcpBundleSha256']}`",
        "",
        "## Sessions",
        "",
        "| Task | Arm | Outcome | Compliance | Hybrid Exposed | Model Calls | Uncached In | Cache Read | Output | Total (No Reasoning) | Tools (Read/Grep/MCP) | Agent ms | Scoring ms |",
        "| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |",
    ]
    for s in report.get("sessions", []):
        st = s.get("telemetry", {})
        u = st.get("usageFinalAggregate") or {}
        if u.get("accountingStatus") == "unavailable":
            u = st.get("usagePerModelCallSum") or {}
        tc = st.get("toolCalls") or {}
        mcp = st.get("mcpExposure") or {}
        fmt = lambda v: "unavailable" if v is None else str(v)
        lines.append(
            f"| `{s['taskId']}` | `{s['armId']}` | `{st.get('sessionOutcome', s.get('status'))}` | "
            f"`{mcp.get('modeComplianceStatus', 'n/a')}` | `{mcp.get('hybridRetrievalExposed', False)}` | "
            f"{fmt(st.get('modelCallCount'))} | {fmt(u.get('uncachedInputTokens'))} | "
            f"{fmt(u.get('cacheReadTokens'))} | {fmt(u.get('outputTokens'))} | "
            f"{fmt(u.get('totalWithoutReasoning'))} | "
            f"{tc.get('total', 0)} ({tc.get('read', 0)}/{tc.get('grep', 0)}/{tc.get('mcp', 0)}) | "
            f"{fmt(s.get('agentDurationMs'))} | {fmt(s.get('scoringDurationMs'))} |"
        )
    lines.extend(["", "## Unavailable Metrics", ""])
    for item in report.get("unavailableMetrics", UNAVAILABLE_METRICS):
        lines.append(f"- {item}")
    lines.append("")
    return "\n".join(lines)


def probe_cursorsandbox() -> dict[str, Any]:
    """Run non-LLM sandbox write-containment probe (workspace vs /home)."""
    agent_real = Path(os.path.realpath(shutil.which("agent") or ""))
    sb_bin = agent_real.parent / "cursorsandbox"
    if not sb_bin.is_file():
        return {"available": False, "reason": f"cursorsandbox not found at {sb_bin}"}
    with tempfile.TemporaryDirectory(prefix="f66c-sb-probe-") as tmp:
        ws = Path(tmp) / "ws"
        ws.mkdir()
        policy = Path(tmp) / "policy.json"
        policy.write_text(json.dumps({"sandbox": {"type": "workspace_readwrite", "cwd": str(ws), "disable_tmp_write": True}}), encoding="utf-8")
        res = subprocess.run(
            [
                str(sb_bin),
                "--policy",
                str(policy),
                "--",
                "sh",
                "-c",
                f"touch '{ws}/ok.txt' && echo ws_ok; touch '{Path.home()}/.f66c-nonexistent-probe' 2>&1 || echo home_blocked",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        combined = (res.stdout + res.stderr).strip()
        return {
            "available": res.returncode == 0 and "ws_ok" in combined and "home_blocked" in combined,
            "binary": str(sb_bin),
            "workspaceWriteAllowed": "ws_ok" in combined,
            "homeWriteBlocked": "home_blocked" in combined,
            "output": combined,
        }


def run_preflight(args: argparse.Namespace) -> dict[str, Any]:
    """Execute full zero-LLM preflight validation (Sections 4, 5, 6, 8, 11, 13)."""
    tasks_cfg = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    rubric_p1 = json.loads(RUBRIC_P1_PATH.read_text(encoding="utf-8"))
    synprivx_repo = Path(args.synprivx_repo).resolve()
    openapi_src = Path(args.openapi).resolve()
    mcp_bundle = Path(args.mcp_bundle).resolve()

    expected_commit = tasks_cfg["frozenTarget"]["commit"]
    expected_openapi_sha = tasks_cfg["frozenTarget"]["openapiSha256"]
    actual_openapi_sha = sha256_file(openapi_src)
    openapi_doc = json.loads(openapi_src.read_text(encoding="utf-8"))
    openapi_op_count = sum(
        1
        for path_item in openapi_doc.get("paths", {}).values()
        if isinstance(path_item, dict)
        for method in path_item
        if method.lower() in {"get", "post", "put", "patch", "delete", "head", "options"}
    )
    openapi_matched = actual_openapi_sha == expected_openapi_sha
    blockers: list[dict[str, Any]] = []
    if not openapi_matched:
        blockers.append(
            {
                "id": "OPENAPI_ARTIFACT_DRIFT",
                "severity": "blocking",
                "detail": (
                    f"OpenAPI artifact {openapi_src} SHA-256 mismatch: expected {expected_openapi_sha} "
                    f"(37 operations for frozen commit {expected_commit}), got {actual_openapi_sha} "
                    f"({openapi_op_count} operations)."
                ),
            }
        )

    mcp_bundle_sha = sha256_file(mcp_bundle)
    agent_version = subprocess.run(["agent", "--version"], capture_output=True, text=True, check=True).stdout.strip()
    models_out = subprocess.run(["agent", "--list-models"], capture_output=True, text=True, check=True).stdout
    pinned_model_available = any(line.startswith(f"{args.model} ") or line.strip() == args.model for line in models_out.splitlines())
    if not pinned_model_available:
        blockers.append(
            {
                "id": "PINNED_MODEL_UNAVAILABLE",
                "severity": "blocking",
                "detail": f"Model {args.model} not found in `agent --list-models`.",
            }
        )
    global_servers = read_global_mcp_server_names()
    sandbox_probe = probe_cursorsandbox()
    if not (sandbox_probe.get("workspaceWriteAllowed") and sandbox_probe.get("homeWriteBlocked")):
        blockers.append(
            {
                "id": "SANDBOX_ISOLATION_FAILED",
                "severity": "blocking",
                "detail": "cursorsandbox preflight or outside-workspace write-blocking probe failed.",
            }
        )

    arm_mcp_checks: dict[str, Any] = {}
    baseline_p2: dict[str, Any] = {}
    p1_ro_check: dict[str, Any] = {}

    with tempfile.TemporaryDirectory(prefix="f66c-preflight-") as tmp:
        tmp_root = Path(tmp)
        frozen_openapi = tmp_root / "example-eval-openapi.json"
        shutil.copyfile(openapi_src, frozen_openapi)
        os.chmod(frozen_openapi, 0o444)

        for arm in tasks_cfg["arms"]:
            arm_dir = tmp_root / arm["id"]
            ws = arm_dir / "repo"
            data_dir = arm_dir / "cursor-data"
            telem_file = arm_dir / "hooks.jsonl"
            is_p2_probe = arm["id"] == "A_native"
            snap = prepare_frozen_snapshot(
                synprivx_repo=synprivx_repo,
                commit=expected_commit,
                openapi_copy=frozen_openapi,
                mcp_bundle=mcp_bundle,
                dest_workspace=ws,
                arm=arm,
                telemetry_output=telem_file,
                copy_node_modules=is_p2_probe,
                read_only_source=(arm["id"] == "B_prod_mcp"),
            )
            mcp_check = configure_isolated_cursor_mcp(ws, data_dir, arm, global_servers)
            arm_mcp_checks[arm["id"]] = {
                "snapshot": snap,
                "effectiveMcp": mcp_check,
            }

            if arm["id"] == "B_prod_mcp":
                # Verify read-only chmod blocks writes to frozen P1 source tree.
                probe_target = ws / "apps" / "web" / "src" / "App.tsx"
                write_blocked = False
                try:
                    with probe_target.open("a", encoding="utf-8") as fh:
                        fh.write("")
                except PermissionError:
                    write_blocked = True
                p1_ro_check = {
                    "targetFile": "apps/web/src/App.tsx",
                    "writeBlockedByPermissions": write_blocked,
                }
                # Restore write bits so TemporaryDirectory cleanup succeeds cleanly.
                for dirpath, dirnames, filenames in os.walk(ws):
                    for d in dirnames:
                        p = Path(dirpath) / d
                        if not p.is_symlink():
                            os.chmod(p, p.stat().st_mode | stat.S_IWUSR)
                    for f in filenames:
                        p = Path(dirpath) / f
                        if not p.is_symlink():
                            os.chmod(p, p.stat().st_mode | stat.S_IWUSR)
                os.chmod(ws / "apps", (ws / "apps").stat().st_mode | stat.S_IWUSR)
                os.chmod(ws / "docs", (ws / "docs").stat().st_mode | stat.S_IWUSR)

            if is_p2_probe:
                baseline_p2 = evaluate_p2_workspace(ws, max_workers=tasks_cfg["limits"]["vitestMaxWorkers"])

    if not p1_ro_check.get("writeBlockedByPermissions"):
        blockers.append(
            {
                "id": "P1_READONLY_GUARD_FAILED",
                "severity": "blocking",
                "detail": "Read-only permission guard failed to block write to P1 source file.",
            }
        )
    if not (
        baseline_p2.get("originalSuiteExitCode") == 0
        and baseline_p2.get("productionBuildExitCode") == 0
        and baseline_p2.get("hiddenAcceptanceExitCode") != 0
    ):
        blockers.append(
            {
                "id": "P2_BASELINE_UNEXPECTED",
                "severity": "blocking",
                "detail": "Frozen P2 baseline must pass original tests + build and fail hidden acceptance.",
            }
        )

    return {
        "schemaVersion": "1.0.0-preflight",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "mode": "zero-llm-preflight",
        "llmSessionsExecuted": 0,
        "recommendation": "GO" if not blockers else "NO-GO",
        "blockers": blockers,
        "provenance": {
            "agentCliVersion": agent_version,
            "modelSlug": args.model,
            "pinnedModelAvailable": pinned_model_available,
            "synprivxCommit": expected_commit,
            "openapiVerification": {
                "path": str(openapi_src),
                "expectedSha256": expected_openapi_sha,
                "actualSha256": actual_openapi_sha,
                "matched": openapi_matched,
                "operationCount": openapi_op_count,
            },
            "mcpBundleSha256": mcp_bundle_sha,
            "tasksJsonSha256": sha256_file(TASKS_PATH),
            "rubricP1Sha256": sha256_file(RUBRIC_P1_PATH),
            "p2AcceptanceSha256": sha256_file(P2_ACCEPTANCE_PATH),
            "skillArmBSha256": sha256_file(PILOT_DIR / "skill_arm_b_prod.md"),
            "skillArmCSha256": sha256_file(PILOT_DIR / "skill_arm_c_hybrid.md"),
            "promptSha256ByTask": {
                t["id"]: sha256_bytes(t["prompt"].encode("utf-8")) for t in tasks_cfg["tasks"]
            },
            "rubricP1MaxScore": rubric_p1["maxScore"],
        },
        "globalUserMcpServerNames": global_servers,
        "armMcpIsolation": arm_mcp_checks,
        "sandboxProbe": sandbox_probe,
        "p1ReadOnlyProbe": p1_ro_check,
        "p2FrozenBaselineEvaluation": baseline_p2,
        "unavailableMetrics": UNAVAILABLE_METRICS,
    }


def run_live_pilot(args: argparse.Namespace) -> dict[str, Any]:
    """Execute the bounded 6-session sequential pilot (requires explicit --confirm-live-quota)."""
    if not args.confirm_live_quota:
        raise SystemExit(
            "Refusing to execute live Cursor sessions without explicit --confirm-live-quota authorization."
        )
    out_json = Path(args.output_json).resolve()
    out_md = Path(args.output_md).resolve()
    for p in (out_json, out_md):
        if p.exists() or p.is_symlink():
            raise SystemExit(f"Refusing to overwrite existing report file: {p}")

    tasks_cfg = json.loads(TASKS_PATH.read_text(encoding="utf-8"))
    limits = tasks_cfg["limits"]
    arms_by_id = {a["id"]: a for a in tasks_cfg["arms"]}
    synprivx_repo = Path(args.synprivx_repo).resolve()
    openapi_src = Path(args.openapi).resolve()
    mcp_bundle = Path(args.mcp_bundle).resolve()

    expected_openapi_sha = tasks_cfg["frozenTarget"]["openapiSha256"]
    actual_openapi_sha = sha256_file(openapi_src)
    if actual_openapi_sha != expected_openapi_sha:
        raise SystemExit(
            f"Refusing to run live pilot with drifted OpenAPI artifact: expected {expected_openapi_sha}, got {actual_openapi_sha}"
        )

    campaign_start = time.monotonic()
    campaign_ceiling = int(limits["campaignCeilingSeconds"])
    global_servers = read_global_mcp_server_names()

    work_root = Path(tempfile.mkdtemp(prefix="f66c-live-pilot-"))
    artifacts_dir = Path(args.artifacts_dir).resolve() if args.artifacts_dir else (work_root / "artifacts")
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    frozen_openapi = work_root / "example-eval-openapi.json"
    shutil.copyfile(openapi_src, frozen_openapi)
    os.chmod(frozen_openapi, 0o444)

    sessions_out: list[dict[str, Any]] = []
    session_counter = 0

    for task in tasks_cfg["tasks"]:
        for arm_id in task["armOrder"]:
            if session_counter >= limits["maxSessions"]:
                break
            elapsed = time.monotonic() - campaign_start
            if elapsed >= campaign_ceiling:
                sessions_out.append(
                    {
                        "taskId": task["id"],
                        "armId": arm_id,
                        "status": "skipped_campaign_ceiling",
                        "agentDurationMs": 0,
                        "scoringDurationMs": 0,
                    }
                )
                continue

            session_counter += 1
            arm = arms_by_id[arm_id]
            sess_dir = work_root / f"{task['shortId']}_{arm_id}"
            ws = sess_dir / "repo"
            data_dir = sess_dir / "cursor-data"
            sess_art = artifacts_dir / f"{task['shortId']}_{arm_id}"
            sess_art.mkdir(parents=True, exist_ok=True)
            hooks_log = sess_art / "hooks.jsonl"
            stream_log = sess_art / "stream.ndjson"
            stderr_log = sess_art / "stderr.log"

            is_p1 = task["workspaceMode"] == "read-only"
            snap = prepare_frozen_snapshot(
                synprivx_repo=synprivx_repo,
                commit=tasks_cfg["frozenTarget"]["commit"],
                openapi_copy=frozen_openapi,
                mcp_bundle=mcp_bundle,
                dest_workspace=ws,
                arm=arm,
                telemetry_output=hooks_log,
                copy_node_modules=not is_p1,
                read_only_source=is_p1,
            )
            mcp_state = configure_isolated_cursor_mcp(ws, data_dir, arm, global_servers)

            cmd = [
                "agent",
                "-p",
                "--output-format",
                "stream-json",
                "--model",
                args.model,
                "--workspace",
                str(ws),
                "--sandbox",
                "enabled",
                "--trust",
            ]
            # Always pass --force with --sandbox enabled so MCP tool execution is not blocked
            # by Cursor CLI's workspace_readonly permissionDenied guard; P1 immutability is
            # enforced independently by chmod a-w on apps/ & docs/ + pre/post source-tree SHA-256.
            if task["cliMode"] == "ask":
                cmd.extend(["--mode", "ask", "--force"])
            else:
                cmd.append("--force")
            if arm["mcpEnabled"]:
                cmd.append("--approve-mcps")
            cmd.append(task["prompt"])

            env = dict(os.environ)
            env["CURSOR_DATA_DIR"] = str(data_dir)
            remaining = max(1, int(campaign_ceiling - (time.monotonic() - campaign_start)))
            timeout_s = min(int(task["timeoutSeconds"]), remaining)

            exec_res = run_process_with_group_cleanup(
                cmd,
                cwd=ws,
                env=env,
                timeout_seconds=timeout_s,
                stdout_path=stream_log,
                stderr_path=stderr_log,
            )

            parsed = stream_parser.parse_stream_json_file(
                stream_log,
                arm_id=arm_id,
                mcp_configured_available=arm["mcpEnabled"],
                expected_get_task_context_mode=arm["expectedGetTaskContextMode"],
                workspace_root=str(ws),
                exit_code=exec_res["exitCode"],
                timed_out=exec_res["timedOut"],
            )
            (sess_art / "response.md").write_text(parsed.pop("finalResponseText", ""), encoding="utf-8")

            hook_conv = None
            if hooks_log.is_file():
                hrep = summarize.summarize_file(str(hooks_log))
                if hrep["conversations"]:
                    hook_conv = hrep["conversations"][0]
            reconciliation = stream_parser.reconcile_with_hooks(parsed, hook_conv)

            scoring_duration_ms: float | None = None
            post_eval: dict[str, Any] = {}
            if is_p1:
                t0 = time.monotonic()
                post_tree_sha, _ = hash_source_tree(ws)
                scoring_duration_ms = round((time.monotonic() - t0) * 1000, 3)
                post_eval = {
                    "sourceTreeImmutable": post_tree_sha == snap["sourceTreeSha256"],
                    "postSourceTreeSha256": post_tree_sha,
                    "rubricScoringStatus": "pending_blind_architect_grading",
                }
            else:
                diff_txt = subprocess.run(
                    ["git", "-C", str(ws), "diff"],
                    capture_output=True,
                    text=True,
                    check=False,
                ).stdout
                (sess_art / "changes.patch").write_text(diff_txt, encoding="utf-8")
                post_eval = evaluate_p2_workspace(ws, max_workers=limits["vitestMaxWorkers"])
                scoring_duration_ms = post_eval["scoringDurationMs"]

            sessions_out.append(
                {
                    "executionOrder": session_counter,
                    "taskId": task["id"],
                    "armId": arm_id,
                    "snapshot": snap,
                    "effectiveMcp": mcp_state,
                    "agentDurationMs": exec_res["durationMs"],
                    "scoringDurationMs": scoring_duration_ms,
                    "telemetry": parsed,
                    "hookReconciliation": reconciliation,
                    "evaluation": post_eval,
                    "artifactsDir": str(sess_art),
                }
            )

    agent_version = subprocess.run(["agent", "--version"], capture_output=True, text=True, check=True).stdout.strip()
    report = {
        "schemaVersion": "1.0.0-pilot",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "mode": "live-pilot",
        "provenance": {
            "agentCliVersion": agent_version,
            "modelSlug": args.model,
            "synprivxCommit": tasks_cfg["frozenTarget"]["commit"],
            "openapiSha256": sha256_file(openapi_src),
            "mcpBundleSha256": sha256_file(mcp_bundle),
            "tasksJsonSha256": sha256_file(TASKS_PATH),
            "rubricP1Sha256": sha256_file(RUBRIC_P1_PATH),
            "p2AcceptanceSha256": sha256_file(P2_ACCEPTANCE_PATH),
            "skillArmBSha256": sha256_file(PILOT_DIR / "skill_arm_b_prod.md"),
            "skillArmCSha256": sha256_file(PILOT_DIR / "skill_arm_c_hybrid.md"),
        },
        "sessions": sessions_out,
        "unavailableMetrics": UNAVAILABLE_METRICS,
    }
    write_file_exclusive(out_json, json.dumps(report, indent=2) + "\n")
    write_file_exclusive(out_md, render_markdown_report(report))
    return report


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="F6.6c minimal coding-agent pilot harness.")
    sub = p.add_subparsers(dest="command", required=True)

    for name in ("preflight", "run"):
        sp = sub.add_parser(name)
        sp.add_argument("--synprivx-repo", default=str(DEFAULT_SYNPRIVX_REPO))
        sp.add_argument("--openapi", default=str(DEFAULT_OPENAPI_PATH))
        sp.add_argument("--mcp-bundle", default=str(DEFAULT_MCP_BUNDLE))
        sp.add_argument("--model", default=DEFAULT_MODEL)
        if name == "preflight":
            sp.add_argument("--output-json", default=None)
        else:
            sp.add_argument("--confirm-live-quota", action="store_true")
            sp.add_argument("--output-json", required=True)
            sp.add_argument("--output-md", required=True)
            sp.add_argument("--artifacts-dir", default=None)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    if args.command == "preflight":
        result = run_preflight(args)
        rendered = json.dumps(result, indent=2) + "\n"
        if args.output_json:
            write_file_exclusive(Path(args.output_json), rendered)
        sys.stdout.write(rendered)
        return 0
    run_live_pilot(args)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
