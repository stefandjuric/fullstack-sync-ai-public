/** Default production MCP tools (experimental tools are opt-in separately). */
export const PRODUCTION_TOOL_NAMES = [
  'detect_documentation_drift',
  'detect_test_gaps',
  'generate_tests',
  'get_affected_tests',
  'get_business_rules',
  'get_change_impact',
  'get_contract_operation',
  'get_dependency_graph',
  'get_documentation_status',
  'get_feature_context',
  'get_findings',
  'get_requirements',
  'get_scan_summary',
  'get_task_context',
  'get_test_context',
  'get_test_quality',
  'list_features',
  'plan_tests',
  'scan_project',
] as const;

export const ORIGINAL_SCANNER_TOOL_NAMES = [
  'get_change_impact',
  'get_contract_operation',
  'get_dependency_graph',
  'get_findings',
  'get_scan_summary',
  'get_task_context',
  'scan_project',
] as const;

export const DOCUMENTATION_TOOL_NAMES = [
  'detect_documentation_drift',
  'get_business_rules',
  'get_documentation_status',
  'get_feature_context',
  'get_requirements',
  'list_features',
] as const;

export const TEST_INTELLIGENCE_TOOL_NAMES = [
  'detect_test_gaps',
  'generate_tests',
  'get_affected_tests',
  'get_test_context',
  'get_test_quality',
  'plan_tests',
] as const;
