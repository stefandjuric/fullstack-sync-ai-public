import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractCapHandlerObservations,
  listCapHandlerFiles,
  type CapHandlerRegistrationObservation,
} from './cap-handlers.js';

const roots: string[] = [];

function project(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-cap-handlers-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return root;
}

function registrations(root: string): CapHandlerRegistrationObservation[] {
  return extractCapHandlerObservations({ projectRoot: root }).files.flatMap((f) => f.registrations);
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('CAP handler scopes', () => {
  it('detects a cds.ApplicationService subclass with init registrations', () => {
    const root = project({
      'srv/cat-service.js': `const cds = require('@sap/cds')
class CatalogService extends cds.ApplicationService {
  init() {
    this.before('CREATE', 'Books', (req) => { req.data.stock })
    return super.init()
  }
}
module.exports = CatalogService
`,
    });
    const result = extractCapHandlerObservations({ projectRoot: root });
    expect(result.files).toHaveLength(1);
    const [file] = result.files;
    expect(file?.scopes).toEqual([
      expect.objectContaining({
        kind: 'service-class',
        exportForm: 'module-exports',
        name: 'CatalogService',
        baseClass: 'cds.ApplicationService',
        baseClassEvidence: 'require-binding',
      }),
    ]);
    const [reg] = file?.registrations ?? [];
    expect(reg).toMatchObject({
      phase: 'before',
      receiver: { kind: 'this-class-init' },
      event: { form: 'literal', values: ['CREATE'] },
      target: { form: 'literal', values: ['Books'] },
      callback: { form: 'inline-arrow', body: { requestParameter: 'req', reqDataFields: ['stock'] } },
      conditional: false,
      inLoop: false,
    });
    expect(reg?.id).toBe('srv/cat-service.js#4:5#before');
  });

  it('detects named ESM imports of ApplicationService and export default', () => {
    const root = project({
      'srv/admin.ts': `import { ApplicationService } from '@sap/cds'
export default class AdminService extends ApplicationService {
  async init() {
    this.on('discontinue', 'Products', async (req) => req.reject(400))
    return super.init()
  }
}
`,
    });
    const [file] = extractCapHandlerObservations({ projectRoot: root }).files;
    expect(file?.language).toBe('ts');
    expect(file?.scopes[0]).toMatchObject({
      exportForm: 'export-default',
      baseClass: 'cds.ApplicationService',
      baseClassEvidence: 'import-binding',
    });
    expect(file?.registrations[0]).toMatchObject({
      phase: 'on',
      event: { values: ['discontinue'] },
      callback: { body: { reqMembers: ['reject'] } },
    });
  });

  it('detects cds.service.impl function form with srv parameter receiver', () => {
    const root = project({
      'srv/orders.js': `const cds = require('@sap/cds')
module.exports = cds.service.impl(function (srv) {
  srv.after('READ', 'Orders', each => each)
})
`,
    });
    const [file] = extractCapHandlerObservations({ projectRoot: root }).files;
    expect(file?.scopes[0]).toMatchObject({ kind: 'impl-function', serviceImplWrapper: true });
    expect(file?.registrations[0]).toMatchObject({
      phase: 'after',
      receiver: { kind: 'impl-parameter', text: 'srv' },
    });
  });

  it('records keyed object exports for multi-service implementation modules', () => {
    const root = project({
      'srv/multi.js': `const cds = require('@sap/cds')
class A extends cds.ApplicationService { init() { this.on('ping', () => 1); return super.init() } }
class B extends cds.ApplicationService { init() { this.on('pong', () => 2); return super.init() } }
module.exports = { AService: A, BService: B }
`,
    });
    const [file] = extractCapHandlerObservations({ projectRoot: root }).files;
    expect(file?.scopes.map((s) => [s.name, s.exportForm, s.exportKey])).toEqual([
      ['A', 'export-object-key', 'AService'],
      ['B', 'export-object-key', 'BService'],
    ]);
  });

  it('does not treat an unrelated class with init and on() as a CAP service', () => {
    const root = project({
      'srv/emitter.js': `const { EventEmitter } = require('node:events')
class Bus extends EventEmitter {
  init() { this.on('CREATE', () => {}) }
}
module.exports = Bus
`,
    });
    const result = extractCapHandlerObservations({ projectRoot: root });
    expect(result.files).toEqual([]);
  });

  it('does not trust a locally shadowed cds binding', () => {
    const root = project({
      'srv/fake.js': `const cds = require('./not-cap')
class S extends cds.ApplicationService { init() { this.on('CREATE', () => {}) } }
module.exports = S
`,
    });
    expect(registrations(root)).toEqual([]);
  });
});

describe('CAP selector forms', () => {
  it('captures list, wildcard, absent target and const-alias selectors', () => {
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
const EVENT = 'UPDATE'
module.exports = class S extends cds.ApplicationService {
  init() {
    this.before(['CREATE', 'UPDATE'], 'Books', () => {})
    this.on('*', () => {})
    this.on('submitOrder', () => {})
    this.before(EVENT, 'Books', () => {})
    return super.init()
  }
}
`,
    });
    const regs = registrations(root);
    expect(regs.map((r) => [r.event.form, r.event.values, r.target.form])).toEqual([
      ['list', ['CREATE', 'UPDATE'], 'literal'],
      ['wildcard', ['*'], 'absent'],
      ['literal', ['submitOrder'], 'absent'],
      ['const-alias', ['UPDATE'], 'literal'],
    ]);
  });

  it('captures this.entities destructuring and cds.entities namespace members', () => {
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService {
  init() {
    const { Books } = this.entities
    const { Authors } = cds.entities('sap.capire.bookshop')
    this.after('READ', Books, () => {})
    this.after('READ', Authors, () => {})
    return super.init()
  }
}
`,
    });
    const regs = registrations(root);
    expect(regs[0]?.target).toMatchObject({ form: 'entities-member', values: ['Books'] });
    expect(regs[1]?.target).toMatchObject({
      form: 'cds-entities-member',
      values: ['Authors'],
      namespace: 'sap.capire.bookshop',
    });
  });

  it('marks computed selectors dynamic and never invents a value', () => {
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService {
  init() {
    for (const e of ['A', 'B']) this.on('READ', e, () => {})
    if (process.env.X) this.on(\`ev\${1}\`, () => {})
    return super.init()
  }
}
`,
    });
    const regs = registrations(root);
    expect(regs).toHaveLength(2);
    expect(regs[0]).toMatchObject({ inLoop: true, target: { form: 'dynamic', values: [] } });
    expect(regs[1]).toMatchObject({ conditional: true, event: { form: 'dynamic', values: [] } });
  });

  it('bounds untrusted selector text', () => {
    const long = 'x'.repeat(400);
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService {
  init() { this.on(compute('${long}'), () => {}); return super.init() }
}
`,
    });
    const [reg] = registrations(root);
    expect(reg?.event.form).toBe('dynamic');
    expect(reg?.event.text.length).toBeLessThanOrEqual(81);
  });
});

describe('CAP callback forms', () => {
  it('resolves local functions, class methods and imported callbacks', () => {
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
const { validate } = require('./lib/validate')
function audit(req) { return req.user }
module.exports = class S extends cds.ApplicationService {
  init() {
    this.before('CREATE', 'Books', audit)
    this.before('UPDATE', 'Books', this.check)
    this.before('DELETE', 'Books', validate)
    this.before('UPSERT', 'Books', missing)
    return super.init()
  }
  check(req) { return req.data.title }
}
`,
      'srv/lib/validate.js': `exports.validate = function validate(req) { return req.data.price }
`,
    });
    const regs = registrations(root);
    expect(regs.map((r) => r.callback.form)).toEqual([
      'local-function',
      'class-method',
      'imported',
      'unresolved',
    ]);
    expect(regs[2]?.callback).toMatchObject({
      file: 'srv/lib/validate.js',
      name: 'validate',
      body: { reqDataFields: ['price'] },
    });
    expect(regs[3]?.callback.unresolvedReason).toBeDefined();
  });

  it('bounds callback body evidence', () => {
    const fields = Array.from({ length: 40 }, (_, i) => `req.data.f${i}`).join('; ');
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService {
  init() { this.before('CREATE', 'Books', (req) => { ${fields} }); return super.init() }
}
`,
    });
    const [reg] = registrations(root);
    expect(reg?.callback.body?.reqDataFields.length).toBe(16);
  });
});

describe('CAP handler diagnostics and safety limits', () => {
  it('reports unverified receivers instead of guessing', () => {
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
const other = cds.connect.to('X')
other.on('CREATE', () => {})
`,
    });
    const result = extractCapHandlerObservations({ projectRoot: root });
    expect(result.files).toEqual([]);
    expect(result.diagnostics.map((d) => d.code)).toContain('CAP_HANDLER_RECEIVER_UNVERIFIED');
  });

  it('excludes tests, generated folders, declaration files and dot-directories', () => {
    const svc = `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService { init() { this.on('x', () => {}); return super.init() } }
`;
    const root = project({
      'srv/s.js': svc,
      'srv/s.test.js': svc,
      'test/s.js': svc,
      'gen/srv/s.js': svc,
      'node_modules/pkg/s.js': svc,
      '.hidden/s.js': svc,
      'srv/types.d.ts': 'export {}',
    });
    const { files } = listCapHandlerFiles(root);
    expect(files.map((f) => path.relative(fs.realpathSync(root), f))).toEqual([path.join('srv', 's.js')]);
  });

  it('prefers TypeScript source over a compiled twin', () => {
    const root = project({
      'srv/s.ts': `import cds from '@sap/cds'
export default class S extends cds.ApplicationService { init() { this.on('x', () => {}); return super.init() } }
`,
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService { init() { this.on('x', () => {}); return super.init() } }
`,
    });
    const result = extractCapHandlerObservations({ projectRoot: root });
    expect(result.files.map((f) => f.file)).toEqual(['srv/s.ts']);
    expect(result.diagnostics.map((d) => d.code)).toContain('CAP_HANDLER_DUPLICATE_COMPILED_COPY');
  });

  it('does not follow symlinks out of the project root', () => {
    const outside = project({
      'evil.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService { init() { this.on('x', () => {}); return super.init() } }
`,
    });
    const root = project({ 'srv/.keep': '' });
    try {
      fs.symlinkSync(path.join(outside, 'evil.js'), path.join(root, 'srv', 'evil.js'));
      fs.symlinkSync(outside, path.join(root, 'srv', 'linked'));
    } catch {
      return;
    }
    const result = extractCapHandlerObservations({ projectRoot: root });
    expect(result.filesDiscovered).toBe(0);
    expect(result.files).toEqual([]);
  });

  it('enforces file size, file count and registration limits', () => {
    const svc = (n: number) => `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService { init() { ${Array.from(
      { length: n },
      (_, i) => `this.on('e${i}', () => {});`,
    ).join(' ')} return super.init() } }
`;
    const root = project({
      'srv/a.js': svc(5),
      'srv/b.js': svc(1),
      'srv/c.js': svc(1),
      'srv/big.js': `// ${'x'.repeat(2_000)}\n${svc(1)}`,
    });
    const result = extractCapHandlerObservations({
      projectRoot: root,
      limits: { maxFileBytes: 1_500, maxFiles: 2, maxRegistrationsPerFile: 3 },
    });
    const codes = result.diagnostics.map((d) => d.code);
    expect(codes).toContain('CAP_HANDLER_FILE_TOO_LARGE');
    expect(codes).toContain('CAP_HANDLER_FILE_LIMIT');
    expect(codes).toContain('CAP_HANDLER_REGISTRATION_LIMIT');
    expect(result.truncated).toBe(true);
    expect(result.files.find((f) => f.file === 'srv/a.js')?.registrations).toHaveLength(3);
  });

  it('enforces the directory depth limit', () => {
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService { init() { this.on('x', () => {}); return super.init() } }
`,
      'srv/a/b/c/d/deep.js': `const cds = require('@sap/cds')
module.exports = class D extends cds.ApplicationService { init() { this.on('y', () => {}); return super.init() } }
`,
    });
    const result = extractCapHandlerObservations({ projectRoot: root, limits: { maxDirectoryDepth: 2 } });
    expect(result.files.map((f) => f.file)).toEqual(['srv/s.js']);
    expect(result.diagnostics.map((d) => d.code)).toContain('CAP_HANDLER_DIRECTORY_DEPTH_LIMIT');
  });

  it('survives malformed source without inventing registrations elsewhere', () => {
    const root = project({
      'srv/broken.js': `const cds = require('@sap/cds')
module.exports = class B extends cds.ApplicationService { init() { this.on('ok', () => {}); this.on(( , => }}} {{
`,
      'srv/good.js': `const cds = require('@sap/cds')
module.exports = class G extends cds.ApplicationService { init() { this.on('fine', () => {}); return super.init() } }
`,
      'srv/garbage.ts': '\u0000\u0001 class extends extends ( ) => => @@@ \n'.repeat(50),
    });
    const a = extractCapHandlerObservations({ projectRoot: root });
    const b = extractCapHandlerObservations({ projectRoot: root });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.files.find((f) => f.file === 'srv/good.js')?.registrations.map((r) => r.event.values)).toEqual([['fine']]);
    expect(a.files.some((f) => f.file === 'srv/garbage.ts')).toBe(false);
  });

  it('stops following service base classes beyond the bounded depth', () => {
    const chain = (n: number) =>
      `const cds = require('@sap/cds')
class L0 extends cds.ApplicationService {}
${Array.from({ length: n }, (_, i) => `class L${i + 1} extends L${i} {}`).join('\n')}
module.exports = class S extends L${n} { init() { this.on('x', () => {}); return super.init() } }
`;
    expect(registrations(project({ 'srv/s.js': chain(1) }))).toHaveLength(1);
    expect(registrations(project({ 'srv/s.js': chain(8) }))).toEqual([]);
  });

  it('bounds deeply nested selector and callback expressions without overflowing', () => {
    const nested = `${'('.repeat(400)}'x'${')'.repeat(400)}`;
    const body = `${'['.repeat(400)}1${']'.repeat(400)}`;
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService { init() { this.on(${nested}, (req) => { const v = ${body}; return req.data.ID }); return super.init() } }
`,
    });
    const regs = registrations(root);
    expect(regs).toHaveLength(1);
    expect(JSON.stringify(regs).length).toBeLessThan(20_000);
  });

  it('is deterministic and records hashes for every candidate file', () => {
    const root = project({
      'srv/s.js': `const cds = require('@sap/cds')
module.exports = class S extends cds.ApplicationService { init() { this.on('x', () => {}); return super.init() } }
`,
      'srv/util.js': 'module.exports = 1\n',
    });
    const a = extractCapHandlerObservations({ projectRoot: root });
    const b = extractCapHandlerObservations({ projectRoot: root });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(Object.keys(a.fileHashes).sort()).toEqual(['srv/s.js', 'srv/util.js']);
    expect(a.filesParsed).toBe(1);
  });
});
