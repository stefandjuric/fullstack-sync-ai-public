import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { extractFrontendRuleObservations } from './frontend-rule-observations.js';

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeProject(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-fe-obs-'));
  temps.push(root);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        jsx: 'react-jsx',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
      },
      include: ['src/**/*.tsx', 'src/**/*.ts'],
    }),
  );
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

describe('F9.9 frontend rule observation patterns', () => {
  it('captures Zod property bounds, email, refine, and isAdmin helpers with rich descriptions', () => {
    const root = writeProject({
      'src/Form.tsx': `
declare const z: {
  object: (shape: Record<string, unknown>) => unknown;
  string: () => {
    min: (n: number) => { max: (n: number) => unknown };
    trim: () => { email: () => unknown };
    refine: (fn: (v: string) => boolean) => unknown;
  };
};
function isAdmin(user: { role?: string } | null) { return user?.role === 'admin'; }
export const schema = z.object({
  title: z.string().min(8).max(140),
  email: z.string().trim().email(),
  sourceUrl: z.string().refine((v) => /^https?:\\/\\//.test(v)),
});
export function Form(props: { user: { role?: string } | null }) {
  const admin = isAdmin(props.user);
  const actions = { isAdmin: admin };
  return admin && actions.isAdmin ? <button>Publish</button> : null;
}
`,
    });

    const { observations } = extractFrontendRuleObservations({
      projectRoot: root,
      frontendRoot: root,
      tsconfigPath: path.join(root, 'tsconfig.json'),
    });

    const title = observations.find(
      (o) => /title/i.test(o.description) && /min=8/i.test(o.description),
    );
    const email = observations.find(
      (o) => /email/i.test(o.description) && o.kind === 'form-schema-constraint',
    );
    const url = observations.find(
      (o) => /sourceUrl/i.test(o.description) && /refine/i.test(o.description),
    );
    const helper = observations.find(
      (o) => o.kind === 'ui-role-check' && /isAdmin/i.test(o.description),
    );
    const flag = observations.find(
      (o) => o.kind === 'ui-permission-check' && /isAdmin/i.test(o.description),
    );

    expect(title, JSON.stringify(observations.map((o) => o.description), null, 2)).toBeTruthy();
    expect(email).toBeTruthy();
    expect(url).toBeTruthy();
    expect(helper).toBeTruthy();
    expect(flag).toBeTruthy();
    expect(title!.categoryHint).toBe('validation');
    expect(helper!.categoryHint).toBe('authorization');
    expect(helper!.limitations.some((l) => /backend enforcement/i.test(l))).toBe(true);
  });

  it('negative: trivial isAdmin literal and loading-only guards are not promoted as auth rules', () => {
    const root = writeProject({
      'src/Busy.tsx': `
export function Busy({ loading }: { loading: boolean }) {
  const _cfg = { isAdmin: true as const };
  return <button disabled={loading}>Go</button>;
}
`,
    });

    const { observations } = extractFrontendRuleObservations({
      projectRoot: root,
      frontendRoot: root,
      tsconfigPath: path.join(root, 'tsconfig.json'),
    });

    expect(observations.some((o) => /isAdmin:\s*true/i.test(o.description))).toBe(false);
    expect(observations.some((o) => o.kind === 'ui-permission-check')).toBe(false);
    const loading = observations.filter(
      (o) => o.kind === 'ui-loading-guard' || /loading/i.test(o.description),
    );
    expect(loading.every((o) => o.categoryHint !== 'authorization')).toBe(true);
  });
});
