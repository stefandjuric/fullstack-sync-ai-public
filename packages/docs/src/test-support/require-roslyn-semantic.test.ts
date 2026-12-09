import { describe, expect, it } from 'vitest';
import {
  assertRoslynSemanticMode,
  requireRoslynAnalyzerForAccuracyGates,
} from './require-roslyn-semantic.js';

describe('F14-R12.1 Roslyn accuracy-gate prerequisite', () => {
  it('resolves a built analyzer DLL for F9 accuracy gates', () => {
    const { analyzerPath } = requireRoslynAnalyzerForAccuracyGates();
    expect(analyzerPath.length).toBeGreaterThan(0);
    expect(analyzerPath.endsWith('Fssync.CSharpAnalyzer.dll')).toBe(true);
  });

  it('rejects static-subset fallback as an accuracy-gate mode', () => {
    expect(() => assertRoslynSemanticMode('static-subset-fallback')).toThrow(/roslyn-semantic/);
    expect(() => assertRoslynSemanticMode('roslyn-semantic')).not.toThrow();
  });
});
