# Documentation Drift Report

- **Comparability:** partially-comparable
- **Baseline snapshot:** `snap-a`
- **Candidate snapshot:** `snap-b`
- **Findings:** 17
- **Mutates approved requirements:** false

> Severity is separate from evidence strength. Drift never auto-edits approved requirements.

## Compatibility notes

- Analyzer docs-incremental changed: (missing) → f9.6

## Coverage

- Matched rules: 30
- Added: 0; Removed: 0; Changed: 0
- Unresolved matches: 0

## Findings

### drift:0c3a8784ac242edb

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:e9141800f2f6844d is marked stale (src/features/admin/PublishContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:0dc36ba801039bba

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:1b3f319fa0a22c6e is marked stale (src/features/admin/CreateContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:0e74c88694b40634

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:e80aa258d545faca is marked stale (src/features/billing/OrdersPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:1f6c543e411e4524

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:2559b85808555f9b is marked stale (src/features/admin/PublishContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:3244890b96eb7f24

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:04b80a49ce30997b is marked stale (src/features/local/DraftPreviewPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:46e4bf61112d5164

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:e8fa74f76806bb19 is marked stale (src/features/billing/OrdersPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:7414b76da3e4acc3

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:d3279e39ac7da5fd is marked stale (src/features/admin/PublishContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:7a0270f6ca799bb9

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:a19d0559809558c5 is marked stale (src/features/admin/CreateContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:7a1f8ece6c76c502

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:ad8c41e704d6e4c8 is marked stale (src/features/admin/CreateContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:848d87f897192403

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:b6fe809327099942 is marked stale (src/features/admin/PublishContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:8f74f7800ae02fa1

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:c1a107d0fee01a24 is marked stale (src/features/admin/CreateContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:9c6beeea20a32af7

- **Category:** missing-implementation-evidence
- **Classification:** unresolved
- **Severity:** medium
- **Evidence strength:** low
- **Requirement:** `req:admin-publish-no-republish-v1` rev 1
- **Explanation:** Approved requirement has no linked rules/features in snapshot.
- **Recommended review:** Human review required. Approved requirement text was not modified by drift detection.

### drift:bfbc8c47b42b6913

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:efb50f2333ffee8e is marked stale (src/features/billing/OrdersPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:c72c976dab5620f7

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:2b037ef254cd70f0 is marked stale (src/features/admin/PublishContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:d085cab5849740b5

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:468bbb7fad7f6313 is marked stale (src/features/admin/CreateContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:e2d14c8a1c594c6e

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:1e6a58676fcdf58a is marked stale (src/features/admin/PublishContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

### drift:f1f7ee87c61ee941

- **Category:** stale-evidence-reference
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** high
- **Explanation:** Evidence ev:e493847947acd9fa is marked stale (src/features/admin/PublishContentPage.tsx).
- **Recommended review:** Refresh associations or mark related requirement links unresolved.

## Analysis limitations

- Drift detection is static and deterministic; it does not execute the application.
- Approved requirements are never mutated by this engine.
- Evidence strength is not a calibrated probability.
- Formatting, comments, and line shifts alone are not semantic drift.
- Guard polarity and opaque conditions may yield unresolved comparisons.
- Snapshots are only partially comparable; some removal/add claims may be unresolved.
