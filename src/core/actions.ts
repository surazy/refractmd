import type { ActionParameter, AgentAction } from './types';

export interface OpenApiSchema {
  type: string;
  format?: string;
  enum?: string[];
  default?: string | boolean | number;
  description?: string;
}

export interface OpenApiParameter {
  name: string;
  in: 'query';
  required: boolean;
  description?: string;
  schema: OpenApiSchema;
}

export interface OpenApiOperation {
  operationId: string;
  summary: string;
  parameters?: OpenApiParameter[];
  requestBody?: {
    required: boolean;
    content: Record<string, { schema: { type: 'object'; properties: Record<string, OpenApiSchema>; required?: string[] } }>;
  };
  responses: Record<string, { description: string }>;
}

export interface OpenApiDocument {
  openapi: '3.1.0';
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string }>;
  paths: Record<string, Record<string, OpenApiOperation>>;
}

export interface OpenApiOptions {
  title?: string;
  version?: string;
  description?: string;
  serverUrl?: string;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, OpenApiSchema>;
    required?: string[];
  };
  _meta: {
    method: string;
    endpoint: string;
    contentType: string;
    selector?: string;
  };
}

export interface ActionsManifestPage {
  title: string;
  url: string;
  markdownUrl?: string;
  contentType?: string;
  authRequired?: boolean;
  estimatedTokens?: number;
  actions: AgentAction[];
}

export interface ActionsManifestConfig {
  title: string;
  description?: string;
  siteUrl?: string;
  version?: string;
  pages: ActionsManifestPage[];
}

export interface ActionsManifest {
  version: string;
  title: string;
  description?: string;
  siteUrl?: string;
  generatedAt: string;
  totalActions: number;
  pages: ActionsManifestPage[];
  mcpTools: McpToolDefinition[];
}

function parameterToSchema(param: ActionParameter): OpenApiSchema {
  const schema: OpenApiSchema = { type: 'string' };

  if (param.type === 'checkbox') {
    schema.type = 'boolean';
  } else if (param.type === 'number' || param.type === 'range') {
    schema.type = 'number';
  } else {
    schema.type = 'string';
    if (param.type === 'email') schema.format = 'email';
    else if (param.type === 'url') schema.format = 'uri';
    else if (param.type === 'date') schema.format = 'date';
    else if (param.type === 'password') schema.format = 'password';
  }

  if (param.options && param.options.length > 0) {
    schema.enum = [...param.options];
  }

  if (param.defaultValue !== undefined) {
    if (schema.type === 'boolean') {
      schema.default = param.defaultValue === 'true';
    } else if (schema.type === 'number') {
      const n = Number(param.defaultValue);
      if (Number.isFinite(n)) schema.default = n;
    } else {
      schema.default = param.defaultValue;
    }
  }

  const descParts: string[] = [];
  if (param.label) descParts.push(param.label);
  if (param.placeholder) descParts.push(`Placeholder: ${param.placeholder}`);
  if (descParts.length > 0) {
    schema.description = descParts.join(' — ');
  }

  return schema;
}

function sanitizeIdentifier(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function splitEndpointPath(endpoint: string): string {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    try {
      return new URL(endpoint).pathname || '/';
    } catch {
      return endpoint;
    }
  }
  const qIdx = endpoint.indexOf('?');
  const pathOnly = qIdx === -1 ? endpoint : endpoint.slice(0, qIdx);
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
}

function uniqueName(base: string, seen: Set<string>): string {
  if (!seen.has(base)) {
    seen.add(base);
    return base;
  }
  let counter = 2;
  while (seen.has(`${base}_${counter}`)) {
    counter++;
  }
  const name = `${base}_${counter}`;
  seen.add(name);
  return name;
}

/**
 * Convert detected {@link AgentAction} entries into an OpenAPI 3.1.0 document.
 */
export function actionsToOpenApi(
  actions: AgentAction[],
  options: OpenApiOptions = {},
): OpenApiDocument {
  const paths: Record<string, Record<string, OpenApiOperation>> = {};
  const seenOpIds = new Set<string>();

  for (const action of actions) {
    const pathKey = splitEndpointPath(action.endpoint);
    const methodKey = action.method.toLowerCase();
    const opBase = sanitizeIdentifier(`${methodKey}_${action.title}`, `${methodKey}_action`);
    const operationId = uniqueName(opBase, seenOpIds);

    const visibleParams = action.parameters;
    const isQueryMethod = methodKey === 'get' || methodKey === 'head' || methodKey === 'delete';

    const operation: OpenApiOperation = {
      operationId,
      summary: action.title,
      responses: {
        '200': { description: 'Action completed successfully.' },
      },
    };

    if (isQueryMethod) {
      if (visibleParams.length > 0) {
        operation.parameters = visibleParams.map((param) => {
          const schema = parameterToSchema(param);
          return {
            name: param.name,
            in: 'query',
            required: param.required,
            ...(schema.description ? { description: schema.description } : {}),
            schema,
          };
        });
      }
    } else if (visibleParams.length > 0) {
      const properties: Record<string, OpenApiSchema> = {};
      const required: string[] = [];

      for (const param of visibleParams) {
        properties[param.name] = parameterToSchema(param);
        if (param.required) {
          required.push(param.name);
        }
      }

      const contentType = action.contentType || 'application/x-www-form-urlencoded';
      operation.requestBody = {
        required: required.length > 0,
        content: {
          [contentType]: {
            schema: {
              type: 'object',
              properties,
              ...(required.length > 0 ? { required } : {}),
            },
          },
        },
      };
    }

    if (!paths[pathKey]) {
      paths[pathKey] = {};
    }
    paths[pathKey]![methodKey] = operation;
  }

  const doc: OpenApiDocument = {
    openapi: '3.1.0',
    info: {
      title: options.title ?? 'refractmd Actions API',
      version: options.version ?? '1.0.0',
      ...(options.description ? { description: options.description } : {}),
    },
    ...(options.serverUrl ? { servers: [{ url: options.serverUrl }] } : {}),
    paths,
  };

  return doc;
}

/**
 * Convert detected {@link AgentAction} entries into Model Context Protocol (MCP)
 * tool definitions suitable for LLM tool calling.
 */
export function actionsToMcpTools(actions: AgentAction[]): McpToolDefinition[] {
  const seen = new Set<string>();
  const tools: McpToolDefinition[] = [];

  for (const action of actions) {
    const base = sanitizeIdentifier(action.title, `${action.method.toLowerCase()}_action`);
    const name = uniqueName(base, seen);
    const properties: Record<string, OpenApiSchema> = {};
    const required: string[] = [];

    for (const param of action.parameters) {
      properties[param.name] = parameterToSchema(param);
      if (param.required) {
        required.push(param.name);
      }
    }

    tools.push({
      name,
      description: `${action.title} (${action.method} ${action.endpoint})`,
      inputSchema: {
        type: 'object',
        properties,
        ...(required.length > 0 ? { required } : {}),
      },
      _meta: {
        method: action.method,
        endpoint: action.endpoint,
        contentType: action.contentType,
        ...(action.selector ? { selector: action.selector } : {}),
      },
    });
  }

  return tools;
}

/**
 * Generate a companion `/actions.json` manifest describing all interactive actions
 * discovered across a site along with ready-to-use MCP tool definitions.
 */
export function generateActionsManifest(
  config: ActionsManifestConfig,
): ActionsManifest {
  const allActions: AgentAction[] = [];
  for (const page of config.pages) {
    allActions.push(...page.actions);
  }

  return {
    version: config.version ?? '1.0',
    title: config.title,
    ...(config.description ? { description: config.description } : {}),
    ...(config.siteUrl ? { siteUrl: config.siteUrl } : {}),
    generatedAt: new Date().toISOString(),
    totalActions: allActions.length,
    pages: config.pages,
    mcpTools: actionsToMcpTools(allActions),
  };
}

/**
 * Tool descriptor aligned with the W3C WebMCP (`navigator.modelContext.registerTool`)
 * specification for in-browser AI agent invocation.
 */
export interface WebMcpToolDescriptor {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, OpenApiSchema>;
    required?: string[];
  };
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
  };
  method: string;
  endpoint: string;
  contentType: string;
  selector?: string;
}

/**
 * Convert detected {@link AgentAction} entries into W3C WebMCP tool descriptors
 * with inferred read-only / destructive / idempotent hints.
 */
export function actionsToWebMcp(actions: AgentAction[]): WebMcpToolDescriptor[] {
  const seen = new Set<string>();
  const descriptors: WebMcpToolDescriptor[] = [];

  for (const action of actions) {
    const base = sanitizeIdentifier(action.title, `${action.method.toLowerCase()}_action`);
    const name = uniqueName(base, seen);
    const properties: Record<string, OpenApiSchema> = {};
    const required: string[] = [];

    for (const param of action.parameters) {
      properties[param.name] = parameterToSchema(param);
      if (param.required) required.push(param.name);
    }

    const upper = action.method.toUpperCase();
    descriptors.push({
      name,
      description: `${action.title} (${upper} ${action.endpoint})`,
      inputSchema: {
        type: 'object',
        properties,
        ...(required.length > 0 ? { required } : {}),
      },
      annotations: {
        readOnlyHint: upper === 'GET' || upper === 'HEAD',
        destructiveHint: upper === 'DELETE',
        idempotentHint: upper === 'GET' || upper === 'HEAD' || upper === 'PUT' || upper === 'DELETE',
      },
      method: upper,
      endpoint: action.endpoint,
      contentType: action.contentType,
      ...(action.selector ? { selector: action.selector } : {}),
    });
  }

  return descriptors;
}

/**
 * Generate a lightweight, zero-dependency inline browser script that registers
 * discovered actions via the W3C WebMCP API (`navigator.modelContext.registerTool`)
 * when available in the user's browser.
 */
export function generateWebMcpScript(actions: AgentAction[]): string {
  const descriptors = actionsToWebMcp(actions);
  if (descriptors.length === 0) return '';

  // Safely escape closing script tags inside JSON payload
  const json = JSON.stringify(descriptors).replace(/<\/script/gi, '<\\/script');
  return `(function(){if(typeof navigator==='undefined'||!navigator.modelContext||typeof navigator.modelContext.registerTool!=='function')return;var tools=${json};tools.forEach(function(t){try{navigator.modelContext.registerTool({name:t.name,description:t.description,inputSchema:t.inputSchema,annotations:t.annotations,execute:async function(args){var isGet=t.method==='GET'||t.method==='HEAD';var url=t.endpoint;if(isGet&&args){var q=new URLSearchParams(args).toString();if(q)url+=(url.indexOf('?')===-1?'?':'&')+q;}var res=await fetch(url,{method:t.method,headers:isGet?undefined:{'content-type':t.contentType},body:isGet?undefined:(t.contentType.indexOf('urlencoded')!==-1?new URLSearchParams(args||{}).toString():JSON.stringify(args||{}))});return await res.text();}});}catch(_){}});})();`;
}
