import path from 'node:path';
import ts from 'typescript';
import {
  Node,
  Project,
  SyntaxKind,
  type ArrowFunction,
  type CallExpression,
  type Expression,
  type FunctionDeclaration,
  type FunctionExpression,
  type Identifier,
  type MethodDeclaration,
  type ObjectLiteralExpression,
  type SourceFile,
  type TypeNode,
} from 'ts-morph';
import {
  isConstVariable,
  moduleSpecifier,
  nodeKey,
  resolveConstString,
  resolveValueDeclaration,
  unwrapExpression,
} from './bindings.js';
import { AnalyzerError } from './errors.js';
import { listFrontendFiles } from './files.js';
import { absentBody, resolveRequestBody, unknownBody } from './resolve-body.js';
import { resolveUrl } from './resolve-url.js';
import { readShape } from './shape.js';
import {
  HTTP_METHODS,
  type AnalyzeOptions,
  type AnalysisResult,
  type CallClient,
  type DetectedCall,
  type HttpMethod,
  type RequestBodyInfo,
} from './types.js';

type FunctionLike = FunctionDeclaration | FunctionExpression | ArrowFunction | MethodDeclaration;

interface InstanceInfo {
  baseURL: string | null;
  baseUnresolved: boolean;
}

interface ClassifiedCall {
  client: Exclude<CallClient, 'wrapper'>;
  method: HttpMethod | null;
  methods: HttpMethod[];
  urlExpr: Expression | undefined;
  bodyExpr: Expression | undefined;
  bodyPresence: RequestBodyInfo['presence'];
  typeNode: TypeNode | undefined;
  instance: InstanceInfo | null;
  evidence: string[];
  dynamicReason: string | null;
}

interface Wrapper {
  method: HttpMethod | null;
  initParamIndex: number | null;
  urlParamIndex: number;
  bodyParamIndex: number | null;
  fixedBody: Expression | null;
  bodyPresence: 'absent' | 'present';
  implementationKey: string;
  fixedTypeNode: TypeNode | null;
  baseURL: string | null;
}

export function analyzeFrontend(options: AnalyzeOptions): AnalysisResult {
  const files = listFrontendFiles(options.frontendRoot, options.include, options.exclude);
  const project = new Project({
    compilerOptions: readCompilerOptions(options.tsconfigPath),
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: false,
  });
  for (const file of files) project.addSourceFileAtPath(file);
  if (files.length > 0) project.getTypeChecker();

  const wrappers = new Map<string, Wrapper>();
  const implementationKeys = new Set<string>();
  for (const sourceFile of project.getSourceFiles()) {
    if (!isScannedFile(sourceFile, files)) continue;
    for (const functionLike of sourceFile.getDescendants().filter(isFunctionLike)) {
      const wrapper = tryBuildWrapper(functionLike);
      if (!wrapper) continue;
      wrappers.set(nodeKey(functionLike), wrapper);
      implementationKeys.add(wrapper.implementationKey);
      const parent = functionLike.getParent();
      if (Node.isVariableDeclaration(parent)) wrappers.set(nodeKey(parent), wrapper);
    }
  }

  const calls: DetectedCall[] = [];
  for (const sourceFile of project.getSourceFiles()) {
    if (!isScannedFile(sourceFile, files)) continue;
    for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      if (implementationKeys.has(nodeKey(call))) continue;
      const classified = classifyHttpCall(call);
      if (classified) {
        calls.push(emitHttpCall(call, classified, options.projectRoot));
        continue;
      }
      const wrapper = matchWrapper(call, wrappers);
      if (wrapper) calls.push(emitWrapperCall(call, wrapper, options.projectRoot));
    }
  }

  calls.sort(
    (left, right) =>
      left.file.localeCompare(right.file) || left.line - right.line || left.column - right.column,
  );
  return {
    filesScanned: files
      .map((file) => relativePosix(options.projectRoot, file))
      .sort((left, right) => left.localeCompare(right)),
    calls,
  };
}

function emitHttpCall(
  call: CallExpression,
  classified: ClassifiedCall,
  projectRoot: string,
): DetectedCall {
  const location = locationOf(call, projectRoot);
  if (classified.dynamicReason || classified.methods.length === 0) {
    return unresolvedCall(
      location,
      classified.client,
      classified.dynamicReason ?? 'HTTP method is not statically known.',
      classified.evidence,
    );
  }
  if (classified.instance?.baseUnresolved) {
    return unresolvedCall(
      location,
      classified.client,
      'axios baseURL is not a static string and was not evaluated.',
      classified.evidence,
    );
  }
  if (!classified.urlExpr) {
    return unresolvedCall(
      location,
      classified.client,
      'The call has no URL argument.',
      classified.evidence,
    );
  }
  const url = resolveUrl(classified.urlExpr, classified.instance?.baseURL);
  if ('error' in url)
    return unresolvedCall(location, classified.client, url.error, classified.evidence);
  const responseType = responseFrom(call, classified.typeNode);
  return resolvedCall({
    methods: classified.methods,
    paths: url.paths,
    query: url.query,
    requestBody: resolveRequestBody(classified.bodyExpr, classified.bodyPresence),
    responseType,
    location,
    client: classified.client,
    evidence: [
      ...classified.evidence,
      ...methodEvidence(classified.methods),
      ...urlEvidence(url.path, url.query),
    ],
  });
}

function emitWrapperCall(
  call: CallExpression,
  wrapper: Wrapper,
  projectRoot: string,
): DetectedCall {
  const location = locationOf(call, projectRoot);
  const evidence = [
    wrapper.method
      ? `Resolved through a local wrapper that calls HTTP ${wrapper.method}`
      : 'Resolved through a local wrapper that forwards request options',
  ];
  const argument = call.getArguments()[wrapper.urlParamIndex];
  if (!argument || !Node.isExpression(argument)) {
    return unresolvedCall(location, 'wrapper', 'Wrapper URL argument is missing.', evidence);
  }
  const url = resolveUrl(argument, wrapper.baseURL);
  if ('error' in url) return unresolvedCall(location, 'wrapper', url.error, evidence);

  let methods: HttpMethod[] = wrapper.method ? [wrapper.method] : [];
  let requestBody = absentBody();
  if (wrapper.bodyParamIndex !== null) {
    const bodyArgument = call.getArguments()[wrapper.bodyParamIndex];
    requestBody =
      bodyArgument && Node.isExpression(bodyArgument)
        ? resolveRequestBody(bodyArgument, 'present')
        : absentBody();
  } else if (wrapper.bodyPresence === 'present' && wrapper.fixedBody) {
    requestBody = resolveRequestBody(wrapper.fixedBody, 'present');
  }
  if (wrapper.initParamIndex !== null && wrapper.bodyPresence !== 'present') {
    const initArgument = call.getArguments()[wrapper.initParamIndex];
    const forwarded = readForwardedInit(
      initArgument && Node.isExpression(initArgument) ? initArgument : undefined,
    );
    if (methods.length === 0) {
      if (!forwarded.methods) {
        return unresolvedCall(
          location,
          'wrapper',
          forwarded.methodReason ?? 'HTTP method is not statically known.',
          evidence,
        );
      }
      methods = forwarded.methods;
    }
    requestBody = forwarded.body;
  }
  if (methods.length === 0) {
    return unresolvedCall(location, 'wrapper', 'HTTP method is not statically known.', evidence);
  }
  return resolvedCall({
    methods,
    paths: url.paths,
    query: url.query,
    requestBody,
    responseType: responseFrom(
      call,
      call.getTypeArguments()[0] ?? wrapper.fixedTypeNode ?? undefined,
    ),
    location,
    client: 'wrapper',
    evidence: [...evidence, ...methodEvidence(methods), ...urlEvidence(url.path, url.query)],
  });
}

function tryBuildWrapper(functionLike: FunctionLike): Wrapper | null {
  const calls = functionLike
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((call) => nearestFunction(call) === functionLike && classifyHttpCall(call));
  const call = calls[0];
  if (calls.length !== 1 || !call) return null;
  const classified = classifyHttpCall(call);
  if (
    !classified?.method ||
    classified.dynamicReason ||
    classified.instance?.baseUnresolved ||
    !classified.urlExpr
  )
    return null;
  const urlExpression = unwrapExpression(classified.urlExpr);
  if (!Node.isIdentifier(urlExpression)) return null;
  const urlParamIndex = parameterIndex(functionLike, urlExpression);
  if (urlParamIndex < 0) return null;
  if (classified.bodyPresence === 'unknown') return null;

  let bodyParamIndex: number | null = null;
  let fixedBody: Expression | null = null;
  if (classified.bodyPresence === 'present' && classified.bodyExpr) {
    const bodyExpression = unwrapJson(classified.bodyExpr);
    if (Node.isIdentifier(bodyExpression)) {
      const index = parameterIndex(functionLike, bodyExpression);
      if (index >= 0) bodyParamIndex = index;
      else fixedBody = classified.bodyExpr;
    } else {
      fixedBody = classified.bodyExpr;
    }
  }

  const initParamIndex = forwardedInitParameter(call, functionLike);
  return {
    method: initParamIndex !== null && !hasOwnMethod(call) ? null : classified.method,
    initParamIndex,
    urlParamIndex,
    bodyParamIndex,
    fixedBody,
    bodyPresence: classified.bodyPresence,
    implementationKey: nodeKey(call),
    fixedTypeNode: classified.typeNode ?? null,
    baseURL: classified.instance?.baseURL ?? null,
  };
}

function hasOwnMethod(call: CallExpression): boolean {
  const init = call.getArguments()[1];
  if (!init || !Node.isExpression(init)) return false;
  const expression = unwrapExpression(init);
  return (
    Node.isObjectLiteralExpression(expression) && Boolean(propertyInitializer(expression, 'method'))
  );
}

function forwardedInitParameter(call: CallExpression, functionLike: FunctionLike): number | null {
  if (!isFetchCallee(unwrapExpression(call.getExpression()))) return null;
  const init = call.getArguments()[1];
  if (!init || !Node.isExpression(init)) return null;
  const expression = unwrapExpression(init);
  if (!Node.isObjectLiteralExpression(expression)) return null;
  for (const property of expression.getProperties()) {
    if (!Node.isSpreadAssignment(property)) continue;
    const spread = unwrapExpression(property.getExpression());
    if (!Node.isIdentifier(spread)) continue;
    const index = parameterIndex(functionLike, spread);
    if (index >= 0) return index;
  }
  return null;
}

function readForwardedInit(expression: Expression | undefined): {
  methods: HttpMethod[] | null;
  methodReason: string | null;
  body: RequestBodyInfo;
} {
  if (!expression) return { methods: ['GET'], methodReason: null, body: absentBody() };
  const current = unwrapExpression(expression);
  if (!Node.isObjectLiteralExpression(current)) {
    return {
      methods: null,
      methodReason:
        'Forwarded request options are not an object literal, so the HTTP method was not assumed.',
      body: unknownBody(),
    };
  }
  const methodValue = propertyInitializer(current, 'method');
  const methods: HttpMethod[] | null = methodValue ? resolveHttpMethods(methodValue) : ['GET'];
  const bodyValue = propertyInitializer(current, 'body');
  return {
    methods,
    methodReason: methods
      ? null
      : 'Forwarded request method is not a finite set of static HTTP methods.',
    body: bodyValue ? resolveRequestBody(bodyValue, 'present') : absentBody(),
  };
}

function resolveHttpMethods(
  expression: Expression,
  seen = new Set<string>(),
  depth = 0,
): HttpMethod[] | null {
  if (depth > 6) return null;
  const current = unwrapExpression(expression);
  if (Node.isStringLiteral(current) || Node.isNoSubstitutionTemplateLiteral(current)) {
    return asMethods([current.getLiteralText()]);
  }
  if (Node.isConditionalExpression(current)) {
    const whenTrue = resolveHttpMethods(current.getWhenTrue(), seen, depth + 1);
    const whenFalse = resolveHttpMethods(current.getWhenFalse(), seen, depth + 1);
    if (!whenTrue || !whenFalse) return null;
    return uniqueMethods([...whenTrue, ...whenFalse]);
  }
  if (Node.isIdentifier(current)) {
    const literal = resolveConstString(current, seen, depth);
    if (literal) return asMethods([literal]);
    const declaration = resolveValueDeclaration(current);
    if (declaration && Node.isVariableDeclaration(declaration) && isConstVariable(declaration)) {
      const key = nodeKey(declaration);
      if (!seen.has(key)) {
        seen.add(key);
        const initializer = declaration.getInitializer();
        if (initializer) {
          const fromInitializer = resolveHttpMethods(initializer, seen, depth + 1);
          if (fromInitializer) return fromInitializer;
        }
      }
    }
  }
  return methodsFromType(current);
}

function methodsFromType(expression: Expression): HttpMethod[] | null {
  try {
    const type = expression.getType();
    const parts = type.isUnion() ? type.getUnionTypes() : [type];
    if (parts.some((part) => part.isUndefined() || part.isNull() || part.isString())) return null;
    const values: string[] = [];
    for (const part of parts) {
      if (!part.isStringLiteral()) return null;
      const value = part.getLiteralValue();
      if (typeof value !== 'string') return null;
      values.push(value);
    }
    return asMethods(values);
  } catch {
    return null;
  }
}

function asMethods(values: string[]): HttpMethod[] | null {
  const methods: HttpMethod[] = [];
  for (const value of values) {
    if (!isHttpMethodName(value.toLowerCase())) return null;
    methods.push(value.toUpperCase() as HttpMethod);
  }
  return uniqueMethods(methods);
}

function uniqueMethods(methods: HttpMethod[]): HttpMethod[] | null {
  const unique = [...new Set(methods)];
  return unique.length > 0 ? unique : null;
}

function methodEvidence(methods: HttpMethod[]): string[] {
  return methods.length > 1 ? [`Finite HTTP methods ${methods.join(' | ')}`] : [];
}

function matchWrapper(call: CallExpression, wrappers: Map<string, Wrapper>): Wrapper | null {
  const callee = unwrapExpression(call.getExpression());
  if (Node.isIdentifier(callee)) {
    const declaration = resolveValueDeclaration(callee);
    if (!declaration) return null;
    return wrappers.get(nodeKey(declaration)) ?? null;
  }
  if (!Node.isPropertyAccessExpression(callee)) return null;
  const object = unwrapExpression(callee.getExpression());
  if (!Node.isIdentifier(object)) return null;
  const declaration = resolveValueDeclaration(object);
  if (!declaration || !Node.isVariableDeclaration(declaration) || !isConstVariable(declaration))
    return null;
  const initializer = declaration.getInitializer();
  if (!initializer) return null;
  const literal = unwrapExpression(initializer);
  if (!Node.isObjectLiteralExpression(literal)) return null;
  const method = findObjectMethod(literal, callee.getName());
  if (!method) return null;
  return wrappers.get(nodeKey(method)) ?? null;
}

function classifyHttpCall(call: CallExpression): ClassifiedCall | null {
  const callee = unwrapExpression(call.getExpression());
  if (isFetchCallee(callee)) return classifyFetch(call);
  if (Node.isIdentifier(callee) && isAxiosExpression(callee))
    return classifyAxiosConfig(call, 'axios', null);
  if (!Node.isPropertyAccessExpression(callee)) return null;
  const name = callee.getName();
  const object = callee.getExpression();
  if (isAxiosExpression(object)) {
    if (isHttpMethodName(name)) return classifyAxiosMethod(call, name, 'axios', null);
    if (name === 'request') return classifyAxiosConfig(call, 'axios', null);
    return null;
  }
  const instance = resolveAxiosInstance(object);
  if (!instance) return null;
  if (isHttpMethodName(name)) return classifyAxiosMethod(call, name, 'axios-instance', instance);
  if (name === 'request') return classifyAxiosConfig(call, 'axios-instance', instance);
  return null;
}

function classifyFetch(call: CallExpression): ClassifiedCall {
  const evidence = ['Call uses fetch()'];
  let methods: HttpMethod[] = ['GET'];
  let dynamicReason: string | null = null;
  let bodyPresence: RequestBodyInfo['presence'] = 'absent';
  let bodyExpr: Expression | undefined;
  const init = call.getArguments()[1];
  if (init && Node.isExpression(init)) {
    const expression = unwrapExpression(init);
    if (!Node.isObjectLiteralExpression(expression)) {
      methods = [];
      bodyPresence = 'unknown';
      dynamicReason = 'fetch options are not an object literal.';
    } else {
      const methodValue = propertyInitializer(expression, 'method');
      if (methodValue) {
        const resolved = resolveHttpMethods(methodValue);
        if (resolved) methods = resolved;
        else {
          methods = [];
          dynamicReason = 'fetch method is not a finite set of static HTTP methods.';
        }
      }
      const bodyValue = propertyInitializer(expression, 'body');
      if (bodyValue) {
        bodyPresence = 'present';
        bodyExpr = bodyValue;
      }
      if (propertyInitializer(expression, 'headers'))
        evidence.push('Request headers were not copied into the report');
    }
  }
  const urlExpr = call.getArguments()[0];
  return {
    client: 'fetch',
    method: methods.length === 1 ? (methods[0] ?? null) : null,
    methods,
    urlExpr: urlExpr && Node.isExpression(urlExpr) ? urlExpr : undefined,
    bodyExpr,
    bodyPresence,
    typeNode: undefined,
    instance: null,
    evidence,
    dynamicReason,
  };
}

function classifyAxiosMethod(
  call: CallExpression,
  methodName: string,
  client: 'axios' | 'axios-instance',
  instance: InstanceInfo | null,
): ClassifiedCall {
  const method = methodName.toUpperCase() as HttpMethod;
  const sendsBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
  const urlExpr = call.getArguments()[0];
  const data = call.getArguments()[1];
  return {
    client,
    method,
    methods: [method],
    urlExpr: urlExpr && Node.isExpression(urlExpr) ? urlExpr : undefined,
    bodyExpr: sendsBody && data && Node.isExpression(data) ? data : undefined,
    bodyPresence: sendsBody ? (data ? 'present' : 'absent') : 'absent',
    typeNode: call.getTypeArguments()[0],
    instance,
    evidence: [
      `HTTP method taken from ${client === 'axios' ? 'axios' : 'axios instance'}.${methodName}()`,
    ],
    dynamicReason: null,
  };
}

function classifyAxiosConfig(
  call: CallExpression,
  client: 'axios' | 'axios-instance',
  instance: InstanceInfo | null,
): ClassifiedCall {
  const config = asExpression(call.getArguments()[0]);
  const evidence = [`Call uses ${client === 'axios' ? 'axios' : 'axios instance'} config object`];
  if (!config || !Node.isObjectLiteralExpression(unwrapExpression(config))) {
    return {
      client,
      method: null,
      methods: [],
      urlExpr: undefined,
      bodyExpr: undefined,
      bodyPresence: 'unknown',
      typeNode: call.getTypeArguments()[0],
      instance,
      evidence,
      dynamicReason: 'axios config is not an object literal.',
    };
  }
  const literal = unwrapExpression(config) as ObjectLiteralExpression;
  const methodValue = propertyInitializer(literal, 'method');
  let methods: HttpMethod[] = ['GET'];
  let dynamicReason: string | null = null;
  if (methodValue) {
    const resolved = resolveHttpMethods(methodValue);
    if (resolved) methods = resolved;
    else {
      methods = [];
      dynamicReason = 'axios method is not a finite set of static HTTP methods.';
    }
  }
  const data = propertyInitializer(literal, 'data');
  if (propertyInitializer(literal, 'headers'))
    evidence.push('Request headers were not copied into the report');
  return {
    client,
    method: methods.length === 1 ? (methods[0] ?? null) : null,
    methods,
    urlExpr: propertyInitializer(literal, 'url'),
    bodyExpr: data,
    bodyPresence: data ? 'present' : 'absent',
    typeNode: call.getTypeArguments()[0],
    instance,
    evidence,
    dynamicReason,
  };
}

function resolveAxiosInstance(expression: Expression, depth = 0): InstanceInfo | null {
  if (depth > 5) return null;
  const current = unwrapExpression(expression);
  if (!Node.isIdentifier(current)) return null;
  const declaration = resolveValueDeclaration(current);
  if (!declaration || !Node.isVariableDeclaration(declaration) || !isConstVariable(declaration))
    return null;
  const initializer = declaration.getInitializer();
  if (!initializer || !Node.isCallExpression(unwrapExpression(initializer))) return null;
  const call = unwrapExpression(initializer) as CallExpression;
  const callee = unwrapExpression(call.getExpression());
  if (
    !Node.isPropertyAccessExpression(callee) ||
    callee.getName() !== 'create' ||
    !isAxiosExpression(callee.getExpression())
  ) {
    return null;
  }
  const argument = asExpression(call.getArguments()[0]);
  if (!argument || !Node.isObjectLiteralExpression(unwrapExpression(argument)))
    return { baseURL: null, baseUnresolved: false };
  const base = propertyInitializer(
    unwrapExpression(argument) as ObjectLiteralExpression,
    'baseURL',
  );
  if (!base) return { baseURL: null, baseUnresolved: false };
  const value = resolveConstString(base);
  if (value === undefined) return { baseURL: null, baseUnresolved: true };
  return { baseURL: value, baseUnresolved: false };
}

function responseFrom(
  call: CallExpression,
  explicit: TypeNode | undefined,
): DetectedCall['responseType'] {
  const typeNode = explicit ?? findFetchJsonAssertion(call) ?? findParentAssertion(call);
  if (!typeNode) return null;
  return { text: typeNode.getText(), shape: readShape(typeNode) };
}

function findParentAssertion(call: CallExpression): TypeNode | undefined {
  let current: Node | undefined = call.getParent();
  while (current && (Node.isAwaitExpression(current) || Node.isParenthesizedExpression(current))) {
    current = current.getParent();
  }
  return current ? assertionTypeNode(current) : undefined;
}

function findFetchJsonAssertion(call: CallExpression): TypeNode | undefined {
  let current: Node = call;
  const parent = current.getParent();
  if (parent && Node.isAwaitExpression(parent)) current = parent;
  const declaration = current.getParent();
  if (!Node.isVariableDeclaration(declaration) || !Node.isIdentifier(declaration.getNameNode()))
    return undefined;
  if (!isConstVariable(declaration)) return undefined;
  const name = declaration.getName();
  const owner = nearestFunction(call) ?? call.getSourceFile();
  for (const candidate of owner.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const callee = candidate.getExpression();
    if (!Node.isPropertyAccessExpression(callee) || callee.getName() !== 'json') continue;
    const receiver = unwrapExpression(callee.getExpression());
    const identifier = Node.isAwaitExpression(receiver)
      ? unwrapExpression(receiver.getExpression())
      : receiver;
    if (!Node.isIdentifier(identifier) || identifier.getText() !== name) continue;
    let assertionParent: Node | undefined = candidate.getParent();
    while (
      assertionParent &&
      (Node.isAwaitExpression(assertionParent) || Node.isParenthesizedExpression(assertionParent))
    ) {
      assertionParent = assertionParent.getParent();
    }
    if (assertionParent) {
      const typeNode = assertionTypeNode(assertionParent);
      if (typeNode) return typeNode;
    }
  }
  return undefined;
}

function asExpression(node: Node | undefined): Expression | undefined {
  return node && Node.isExpression(node) ? node : undefined;
}

function assertionTypeNode(node: Node): TypeNode | undefined {
  if (Node.isAsExpression(node) || node.getKind() === SyntaxKind.TypeAssertionExpression) {
    return (node as unknown as { getTypeNode(): TypeNode }).getTypeNode();
  }
  return undefined;
}

function isFetchCallee(expression: Expression): boolean {
  if (Node.isPropertyAccessExpression(expression) && expression.getName() === 'fetch') {
    const target = expression.getExpression().getText();
    return target === 'window' || target === 'globalThis' || target === 'global';
  }
  if (!Node.isIdentifier(expression) || expression.getText() !== 'fetch') return false;
  const declaration = resolveValueDeclaration(expression);
  if (!declaration) return true;
  const specifier = moduleSpecifier(expression);
  return specifier === 'undici' || specifier === 'node:undici';
}

function isAxiosExpression(expression: Expression): boolean {
  const current = unwrapExpression(expression);
  if (!Node.isIdentifier(current)) return false;
  if (moduleSpecifier(current) === 'axios') return true;
  if (current.getText() !== 'axios') return false;
  return resolveValueDeclaration(current) === undefined;
}

function propertyInitializer(
  object: ObjectLiteralExpression,
  name: string,
): Expression | undefined {
  for (const property of object.getProperties()) {
    if (Node.isPropertyAssignment(property) && property.getName() === name)
      return property.getInitializer();
    if (Node.isShorthandPropertyAssignment(property) && property.getName() === name) {
      const declaration = property
        .getValueSymbol()
        ?.getDeclarations()
        .find(Node.isVariableDeclaration);
      const nameNode = declaration?.getNameNode();
      if (nameNode && Node.isIdentifier(nameNode)) return nameNode;
      return property.getNameNode();
    }
  }
  return undefined;
}

function findObjectMethod(object: ObjectLiteralExpression, name: string): FunctionLike | undefined {
  for (const property of object.getProperties()) {
    if (Node.isMethodDeclaration(property) && property.getName() === name) return property;
    if (Node.isPropertyAssignment(property) && property.getName() === name) {
      const initializer = property.getInitializer();
      if (
        initializer &&
        (Node.isArrowFunction(initializer) || Node.isFunctionExpression(initializer))
      )
        return initializer;
    }
  }
  return undefined;
}

function parameterIndex(functionLike: FunctionLike, identifier: Identifier): number {
  const declaration = resolveValueDeclaration(identifier);
  const parameters = functionLike.getParameters();
  for (let index = 0; index < parameters.length; index += 1) {
    const parameter = parameters[index];
    if (!parameter) continue;
    if (declaration && parameter === declaration) return index;
    if (!declaration && parameter.getName() === identifier.getText()) return index;
  }
  return -1;
}

function unwrapJson(expression: Expression): Expression {
  const current = unwrapExpression(expression);
  if (!Node.isCallExpression(current)) return current;
  const callee = unwrapExpression(current.getExpression());
  if (
    Node.isPropertyAccessExpression(callee) &&
    callee.getName() === 'stringify' &&
    callee.getExpression().getText() === 'JSON'
  ) {
    const argument = current.getArguments()[0];
    if (argument && Node.isExpression(argument)) return unwrapExpression(argument);
  }
  return current;
}

function nearestFunction(node: Node): FunctionLike | undefined {
  return node.getAncestors().find(isFunctionLike);
}

function isFunctionLike(node: Node): node is FunctionLike {
  return (
    Node.isFunctionDeclaration(node) ||
    Node.isFunctionExpression(node) ||
    Node.isArrowFunction(node) ||
    Node.isMethodDeclaration(node)
  );
}

function isHttpMethodName(value: string): value is Lowercase<HttpMethod> | HttpMethod {
  return HTTP_METHODS.includes(value.toUpperCase() as HttpMethod);
}

function resolvedCall(input: {
  methods: HttpMethod[];
  paths: string[];
  query: DetectedCall['query'];
  requestBody: RequestBodyInfo;
  responseType: DetectedCall['responseType'];
  location: { file: string; line: number; column: number };
  client: CallClient;
  evidence: string[];
}): DetectedCall {
  const path = input.paths.length === 1 ? (input.paths[0] ?? null) : input.paths.join(' | ');
  return {
    method: input.methods.length === 1 ? (input.methods[0] ?? null) : null,
    methods: input.methods,
    path,
    paths: input.paths,
    query: input.query,
    requestBody: input.requestBody,
    responseType: input.responseType,
    unresolved: false,
    unresolvedReason: null,
    file: input.location.file,
    line: input.location.line,
    column: input.location.column,
    client: input.client,
    confidence:
      input.methods.length > 1 || input.paths.length > 1 || (path ?? '').includes('{')
        ? 'medium'
        : 'high',
    evidence: input.evidence,
  };
}

function unresolvedCall(
  location: { file: string; line: number; column: number },
  client: CallClient,
  reason: string,
  evidence: string[],
): DetectedCall {
  return {
    method: null,
    methods: [],
    path: null,
    paths: [],
    query: [],
    requestBody: unknownBody(),
    responseType: null,
    unresolved: true,
    unresolvedReason: reason,
    file: location.file,
    line: location.line,
    column: location.column,
    client,
    confidence: 'low',
    evidence: [...evidence, reason],
  };
}

function urlEvidence(urlPath: string, query: DetectedCall['query']): string[] {
  const lines = [`URL pattern ${urlPath}`];
  for (const parameter of query) {
    if (parameter.valueKind === 'literal' && parameter.literal !== undefined) {
      lines.push(`query ${parameter.name}=${parameter.literal}`);
    } else {
      lines.push(`query ${parameter.name} is dynamic or omitted from the report`);
    }
  }
  return lines;
}

function locationOf(
  call: CallExpression,
  projectRoot: string,
): { file: string; line: number; column: number } {
  const position = call.getSourceFile().getLineAndColumnAtPos(call.getStart());
  return {
    file: relativePosix(projectRoot, call.getSourceFile().getFilePath()),
    line: position.line,
    column: position.column,
  };
}

function relativePosix(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function isScannedFile(sourceFile: SourceFile, files: string[]): boolean {
  const filePath = sourceFile.getFilePath();
  return files.some((file) => path.resolve(file) === path.resolve(filePath));
}

function readCompilerOptions(tsconfigPath: string | undefined): ts.CompilerOptions {
  const defaults: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    incremental: false,
    skipLibCheck: true,
    esModuleInterop: true,
  };
  if (!tsconfigPath) return defaults;
  const read = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (read.error) {
    throw new AnalyzerError(`Cannot read TypeScript config: ${diagnosticText(read.error)}`);
  }
  const parsed = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    path.dirname(tsconfigPath),
    undefined,
    tsconfigPath,
  );
  const errors = parsed.errors.filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length > 0) {
    throw new AnalyzerError(
      `Invalid TypeScript config: ${errors.map((diagnostic) => diagnosticText(diagnostic)).join('; ')}`,
    );
  }
  const options: ts.CompilerOptions = {
    ...parsed.options,
    noEmit: true,
    incremental: false,
    composite: false,
    skipLibCheck: true,
  };
  delete options.plugins;
  delete options.tsBuildInfoFile;
  options.allowJs = false;
  return options;
}

function diagnosticText(diagnostic: ts.Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
}
