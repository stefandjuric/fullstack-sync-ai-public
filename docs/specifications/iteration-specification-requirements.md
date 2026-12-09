# Future iteration specification requirements

Every new iteration specification under `docs/specifications/` must include (or explicitly inherit) the following:

## Git and publication

1. **History policy:** Prefer preserving meaningful Git history. Do not plan a full-history squash unless the owner explicitly approves a last-resort snapshot after audit failure of history-preserving options. See `docs/development-workflow.md`.
2. **Commit policy:** The iteration must produce Conventional Commits for each completed logical unit. Multiple finished iterations must not be collapsed into one commit.
3. **Completion gate:** The iteration is not complete until reviewed changes are committed and the iteration report records SHAs.
4. **Public push:** After the OSS transition is approved and completed, push reviewed iteration commits to the public remote and verify the remote tip. Until then, record push status as local-only / gated.
5. **Security gate:** Do not expose previously private history, credentials, private datasets, or unauthorized third-party code. The F14-OSS.1 publication audit still gates initial public history exposure.

## Required report fields

Iteration completion reports must include the eight fields in `docs/templates/iteration-completion-report.md`.
