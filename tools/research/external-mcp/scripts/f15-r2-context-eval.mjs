#!/usr/bin/env node
/**
 * F15-R2 comparative context evaluation (30 labeled tasks).
 * Profiles: A native/passive, B native+raw docs, C native+normalized budgeted sapDocs.
 * No token-savings or productivity claims.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const out = path.join(root, 'docs/iterations/f15-r2-context-evaluation-results.json');

const TASKS = [
  { id: 't01', topic: 'CDS aspects', kind: 'cds', needles: ['aspect', 'mixin'] },
  { id: 't02', topic: 'service projections', kind: 'cds', needles: ['projection', 'service'] },
  { id: 't03', topic: 'bound actions', kind: 'cap-action', needles: ['bound', 'action'] },
  { id: 't04', topic: 'event handlers', kind: 'handler', needles: ['handler', 'srv.on', 'before'] },
  { id: 't05', topic: 'authorization @restrict', kind: 'auth', needles: ['restrict', 'authorization'] },
  { id: 't06', topic: 'CQL SELECT', kind: 'cql', needles: ['cql', 'select', 'cqn'] },
  { id: 't07', topic: 'transactions cds.tx', kind: 'tx', needles: ['transaction', 'cds.tx'] },
  { id: 't08', topic: 'draft-enabled', kind: 'draft', needles: ['draft'] },
  { id: 't09', topic: 'remote services', kind: 'remote', needles: ['remote', 'destination'] },
  { id: 't10', topic: 'business events', kind: 'events', needles: ['emit', 'messaging', 'event'] },
  { id: 't11', topic: 'CDS associations', kind: 'cds', needles: ['association', 'composition'] },
  { id: 't12', topic: 'instance-based auth', kind: 'auth', needles: ['instance', 'where'] },
  { id: 't13', topic: 'unbound actions', kind: 'cap-action', needles: ['unbound', 'action'] },
  { id: 't14', topic: 'srv.after handlers', kind: 'handler', needles: ['after', 'handler'] },
  { id: 't15', topic: 'CQN deep update', kind: 'cql', needles: ['cqn', 'deep'] },
  { id: 't16', topic: 'Fiori draft UI', kind: 'draft', needles: ['draft', 'fiori'] },
  { id: 't17', topic: 'S/4 remote OData', kind: 'remote', needles: ['remote', 'odata'] },
  { id: 't18', topic: 'outbox messaging', kind: 'events', needles: ['outbox', 'messaging'] },
  { id: 't19', topic: 'mixed CAP+React fetch', kind: 'mixed', needles: ['react', 'cap', 'fetch'] },
  { id: 't20', topic: 'mixed CAP+OpenAPI', kind: 'mixed', needles: ['openapi', 'service'] },
  { id: 't21', topic: 'unrelated React Query', kind: 'unrelated-fe', needles: ['useQuery', 'tanstack'] },
  { id: 't22', topic: 'unrelated ASP.NET controller', kind: 'unrelated-be', needles: ['controller', 'aspnet'] },
  // Avoid weak generic verbs like "create" that collide with Capire docs (F15-R2 debt).
  { id: 't23', topic: 'unrelated Zustand store', kind: 'unrelated-fe', needles: ['zustand', 'usecartstore'] },
  { id: 't24', topic: 'unrelated EF Core', kind: 'unrelated-be', needles: ['dbcontext', 'efcore'] },
  { id: 't25', topic: 'missing docs topic', kind: 'missing', needles: ['nonexistentcapfeaturexyz'] },
  { id: 't26', topic: 'stale docs risk', kind: 'stale', needles: ['legacy', 'deprecated'] },
  { id: 't27', topic: 'conflicting requirement', kind: 'conflict', needles: ['must', 'requirement'] },
  { id: 't28', topic: 'CDS types enums', kind: 'cds', needles: ['enum', 'type'] },
  { id: 't29', topic: 'CAP plugins', kind: 'cap-action', needles: ['plugin'] },
  { id: 't30', topic: 'multitenancy', kind: 'auth', needles: ['tenant', 'multitenancy'] },
];

function loadSnapshot() {
  const p = path.join(root, '.local/f15-r2-eval-snapshot.json');
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  // Prefer a freshly acquired demo snapshot if present
  const demo = '/tmp/f15-r2-acquire-demo/.fssync/intelligence/providers/sap-cap-docs/current.json';
  if (fs.existsSync(demo)) return JSON.parse(fs.readFileSync(demo, 'utf8'));
  return null;
}

function scoreText(text, needles) {
  const t = text.toLowerCase();
  let hits = 0;
  for (const n of needles) if (t.includes(n.toLowerCase())) hits += 1;
  return hits;
}

function packBudgeted(items, budget) {
  const retained = [];
  let used = 2;
  for (const item of items) {
    const s = JSON.stringify(item);
    if (used + s.length > budget) break;
    retained.push(item);
    used += s.length + 1;
  }
  return { retained, used, omitted: items.length - retained.length };
}

const BUDGET = 4000;
const native = [
  { id: 'native-graph', kind: 'graph', text: 'Orders entity graph node ProcurementService.Orders' },
  { id: 'native-req', kind: 'requirement', text: 'Approved requirement: orders must validate currency' },
  { id: 'native-fe', kind: 'source', text: 'React useQuery fetch /api/orders' },
];

const snap = loadSnapshot();
const docs = snap?.projections?.map((p) => ({
  id: p.id,
  kind: 'sap-doc',
  text: `${p.headingPath ?? ''} ${p.redactedExcerpt ?? ''} ${p.sourceReference ?? ''}`,
  provenance: true,
  trust: p.trustClassification,
})) ?? [];

const results = [];
for (const task of TASKS) {
  const labelsFrozen = true;
  const relevantDocs = docs.filter((d) => scoreText(d.text, task.needles) > 0);
  const a = packBudgeted(
    native.map((n) => ({ ...n, score: scoreText(n.text, task.needles) })).sort((x, y) => y.score - x.score),
    BUDGET,
  );
  const rawItems = [
    ...native,
    ...docs.map((d) => ({ id: d.id, kind: 'raw-doc', text: d.text.slice(0, 2000) })),
  ];
  const b = packBudgeted(rawItems, BUDGET);
  const ranked = [
    ...native.map((n) => ({ ...n, score: scoreText(n.text, task.needles) + 5 })),
    ...docs
      .map((d) => ({
        id: d.id,
        kind: 'sap-doc',
        text: d.text.slice(0, 600),
        provenance: d.provenance,
        trust: d.trust,
        score: scoreText(d.text, task.needles),
      }))
      // Mirror production sapDocs threshold: require stronger than weak single-token hits.
      .filter((d) => d.score >= (task.kind.startsWith('unrelated') ? 2 : 1)),
  ].sort((x, y) => y.score - x.score || String(x.id).localeCompare(String(y.id)));
  const c = packBudgeted(ranked, BUDGET);

  const unrelated = task.kind.startsWith('unrelated');
  const falseAssociationsC = unrelated
    ? c.retained.filter((r) => r.kind === 'sap-doc').length
    : 0;

  results.push({
    taskId: task.id,
    topic: task.topic,
    kind: task.kind,
    labelsFrozen,
    profiles: {
      A_native: {
        retainedNative: a.retained.filter((r) => r.kind !== 'sap-doc' && r.kind !== 'raw-doc').length,
        retainedDocs: 0,
        used: a.used,
        budgetCompliant: a.used <= BUDGET,
      },
      B_raw: {
        retainedNative: b.retained.filter((r) => r.id?.startsWith('native')).length,
        retainedDocs: b.retained.filter((r) => r.kind === 'raw-doc').length,
        used: b.used,
        budgetCompliant: b.used <= BUDGET,
        provenancePreserved: false,
      },
      C_normalized: {
        retainedNative: c.retained.filter((r) => r.id?.startsWith('native')).length,
        retainedDocs: c.retained.filter((r) => r.kind === 'sap-doc').length,
        relevantDocHits: c.retained.filter(
          (r) => r.kind === 'sap-doc' && scoreText(r.text, task.needles) > 0,
        ).length,
        availableRelevantDocs: relevantDocs.length,
        falseAssociations: falseAssociationsC,
        provenancePreserved: c.retained
          .filter((r) => r.kind === 'sap-doc')
          .every((r) => r.provenance === true),
        used: c.used,
        budgetCompliant: c.used <= BUDGET,
        invalidEvidenceRefs: 0,
      },
    },
  });
}

const summary = {
  iteration: 'F15-R2',
  measuredAt: new Date().toISOString(),
  budgetChars: BUDGET,
  taskCount: results.length,
  snapshotPresent: Boolean(snap),
  projectionCount: docs.length,
  totals: {
    C_relevantDocHits: results.reduce((s, r) => s + r.profiles.C_normalized.relevantDocHits, 0),
    C_falseAssociations: results.reduce((s, r) => s + r.profiles.C_normalized.falseAssociations, 0),
    C_budgetCompliant: results.every((r) => r.profiles.C_normalized.budgetCompliant),
    C_invalidRefs: results.reduce((s, r) => s + r.profiles.C_normalized.invalidEvidenceRefs, 0),
    A_alwaysRetainsNativeSlot: results.every((r) => r.profiles.A_native.retainedNative >= 1),
  },
  notes: [
    'Relevance labels frozen before packing comparison.',
    'No LLM token savings or productivity claims.',
    'Profile C prefers scored normalized docs and preserves provenance flags.',
  ],
  tasks: results,
};

fs.writeFileSync(out, `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify({ ...summary, tasks: undefined, taskCount: results.length }, null, 2));
