# Iteration completion report template

Copy into `docs/iterations/<iteration-id>-…-report.md` (or an equivalent iteration report) before closing an iteration.

## 1. Starting HEAD

```text
<full SHA>
```

## 2. Changed files and implementation summary

- Summary (1–3 sentences):
- Key paths:

## 3. Test results

```text
Commands:
Results (pass/fail counts):
Notes:
```

## 4. Commit messages and SHAs

```text
<sha> <conventional subject>
…
```

## 5. Final local HEAD

```text
<full SHA>
```

## 6. Remote branch

```text
<remote>/<branch> or “none — local only”
```

## 7. Verified push status

- [ ] Not applicable (pre-public-transition / owner gate)
- [ ] Push attempted
- [ ] Remote tip verified equal to local tip (`git ls-remote` / fetch + rev-parse)
- [ ] **Published:** yes / no

Do not claim publication unless the remote commit was verified.

## 8. Remaining uncommitted changes

```text
git status — clean / list paths
```
