import type { Finding, ReportFormat, ScanReport } from '@fssync/core';

export function renderReport(format: ReportFormat, report: ScanReport): string {
  if (format === 'json') return renderJson(report);
  if (format === 'markdown') return renderMarkdown(report);
  return renderConsole(report);
}

export function renderJson(report: ScanReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function renderConsole(report: ScanReport): string {
  const lines = [
    'FullStack Sync AI',
    '',
    `Files scanned: ${report.summary.filesScanned}`,
    `Calls detected: ${report.summary.totalCalls}`,
    `Calls matched: ${report.summary.matchedCalls}`,
    `Calls unresolved: ${report.summary.unresolvedCalls}`,
    `Calls fully resolved: ${report.summary.fullyResolvedCalls}`,
    `Calls partially resolved: ${report.summary.partiallyResolvedCalls}`,
    `Operations matched: ${report.summary.operationsMatched}`,
    `Request bodies checked: ${report.summary.requestBodiesChecked}`,
    `Request bodies partially checked: ${report.summary.requestBodiesPartial}`,
    `Response schemas checked: ${report.summary.responseSchemasChecked}`,
    `Response schemas partially checked: ${report.summary.responseSchemasPartial}`,
    `Unsupported patterns: ${report.summary.unsupportedPatterns}`,
    `Errors: ${report.summary.errors}`,
    `Warnings: ${report.summary.warnings}`,
    `Info: ${report.summary.infos}`,
    '',
  ];
  if (report.findings.length === 0) {
    lines.push('No findings.');
    lines.push('');
    return lines.join('\n');
  }
  for (const finding of report.findings) lines.push(...formatFinding(finding), '');
  return lines.join('\n');
}

export function renderMarkdown(report: ScanReport): string {
  const lines = [
    '# FullStack Sync AI report',
    '',
    '## Summary',
    '',
    `- Files scanned: ${report.summary.filesScanned}`,
    `- Calls detected: ${report.summary.totalCalls}`,
    `- Calls matched: ${report.summary.matchedCalls}`,
    `- Calls unresolved: ${report.summary.unresolvedCalls}`,
    `- Calls fully resolved: ${report.summary.fullyResolvedCalls}`,
    `- Calls partially resolved: ${report.summary.partiallyResolvedCalls}`,
    `- Operations matched: ${report.summary.operationsMatched}`,
    `- Request bodies checked: ${report.summary.requestBodiesChecked}`,
    `- Request bodies partially checked: ${report.summary.requestBodiesPartial}`,
    `- Response schemas checked: ${report.summary.responseSchemasChecked}`,
    `- Response schemas partially checked: ${report.summary.responseSchemasPartial}`,
    `- Unsupported patterns: ${report.summary.unsupportedPatterns}`,
    `- Errors: ${report.summary.errors}`,
    `- Warnings: ${report.summary.warnings}`,
    `- Info: ${report.summary.infos}`,
    '',
    '## Scanned files',
    '',
  ];
  if (report.filesScanned.length === 0) lines.push('- (none)', '');
  else for (const file of report.filesScanned) lines.push(`- \`${file}\``);
  lines.push('', '## Findings', '');
  if (report.findings.length === 0) {
    lines.push('No findings.', '');
    return `${lines.join('\n')}\n`;
  }
  for (const finding of report.findings) {
    lines.push(
      `### ${finding.ruleId} (${finding.severity})`,
      '',
      finding.description,
      '',
      `- File: \`${location(finding)}\``,
      `- Expected: ${finding.expected ?? '(not recorded)'}`,
      `- Observed: ${finding.observed ?? '(not recorded)'}`,
      `- Confidence: ${finding.confidence}`,
      `- Evidence: ${finding.evidence.join('; ') || '(none)'}`,
      `- Next step: ${finding.suggestion}`,
      '',
    );
  }
  return `${lines.join('\n')}\n`;
}

function formatFinding(finding: Finding): string[] {
  return [
    `${finding.severity.toUpperCase()} ${finding.ruleId}`,
    `  ${location(finding)}`,
    `  ${finding.description}`,
    `  Expected: ${finding.expected ?? '(not recorded)'}`,
    `  Observed: ${finding.observed ?? '(not recorded)'}`,
    `  Confidence: ${finding.confidence}`,
    `  Evidence: ${finding.evidence.join('; ') || '(none)'}`,
    `  Next: ${finding.suggestion}`,
  ];
}

function location(finding: Finding): string {
  if (!finding.file) return '(no location)';
  if (finding.line === null) return finding.file;
  if (finding.column === null) return `${finding.file}:${finding.line}`;
  return `${finding.file}:${finding.line}:${finding.column}`;
}
