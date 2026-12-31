import {
  actionsToMcpTools,
  createMirror,
  estimateTokens,
  type ActionsManifest,
  type AgentAction,
  type RefractMD,
  type LlmsConfig,
  type McpToolDefinition,
  type MirrorOptions,
} from '../core/index';

export interface McpServerOptions extends MirrorOptions {
  /** Server name advertised in MCP `initialize`. @default 'refractmd-mcp' */
  name?: string;
  /** Server version advertised in MCP `initialize`. @default '0.2.0' */
  version?: string;
  /** Optional pre-configured {@link RefractMD} instance. */
  mirror?: RefractMD;
  /** Static `LlmsConfig` or async loader used by `search_llms_txt` and resources. */
  llms?: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>);
  /** Optional discovered actions or manifest exposed as executable MCP tools. */
  actions?:
    | AgentAction[]
    | ActionsManifest
    | (() => AgentAction[] | ActionsManifest | Promise<AgentAction[] | ActionsManifest>);
  /** Base URL used when resolving relative action endpoints. */
  siteUrl?: string;
  /** Optional custom fetcher for `read_page`. Defaults to global `fetch`. */
  fetcher?: (url: string) => Promise<string>;
  /**
   * Optional custom executor for discovered form action tools.
   * When omitted and `allowActionExecution` is `false` (default), calling an action
   * tool returns a dry-run HTTP request specification instead of mutating live endpoints.
   */
  actionExecutor?: (info: {
    tool: McpToolDefinition;
    args: Record<string, unknown>;
    url: string;
  }) => Promise<unknown> | unknown;
  /** Allow executing real HTTP requests against action endpoints. @default false */
  allowActionExecution?: boolean;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface RefractMDMcpServer {
  handleRequest(request: JsonRpcRequest): Promise<JsonRpcResponse | null>;
  listTools(): Promise<McpToolDefinition[]>;
}

const BUILTIN_READ_PAGE_TOOL: McpToolDefinition = {
  name: 'read_page',
  description: 'Fetch a web page URL and return its clean Agentic Markdown twin.',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', format: 'uri', description: 'URL of the page to read' },
      maxTokens: { type: 'number', description: 'Optional token budget cap' },
    },
    required: ['url'],
  },
  _meta: {
    method: 'GET',
    endpoint: 'read_page',
    contentType: 'text/markdown',
  },
};

const BUILTIN_SEARCH_LLMS_TOOL: McpToolDefinition = {
  name: 'search_llms_txt',
  description: 'Search indexed site pages from llms.txt by title, URL, section, or description.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Case-insensitive search query' },
    },
    required: ['query'],
  },
  _meta: {
    method: 'GET',
    endpoint: '/llms.txt',
    contentType: 'text/plain',
  },
};

async function resolveActions(options: McpServerOptions): Promise<McpToolDefinition[]> {
  if (!options.actions) return [];
  const raw = typeof options.actions === 'function' ? await options.actions() : options.actions;
  if (Array.isArray(raw)) {
    return actionsToMcpTools(raw);
  }
  return raw.mcpTools ?? [];
}

async function resolveLlms(options: McpServerOptions): Promise<LlmsConfig | undefined> {
  if (!options.llms) return undefined;
  return typeof options.llms === 'function' ? options.llms() : options.llms;
}

/**
 * Create a zero-dependency JSON-RPC 2.0 Model Context Protocol (MCP) server
 * exposing `read_page`, `search_llms_txt`, and one tool per discovered form action.
 */
export function createMcpServer(options: McpServerOptions = {}): RefractMDMcpServer {
  const mirror = options.mirror ?? createMirror(options);
  const name = options.name ?? 'refractmd-mcp';
  const version = options.version ?? '0.2.0';
  const fetcher =
    options.fetcher ??
    (async (url: string) => {
      const res = await fetch(url, { headers: { accept: 'text/html,text/markdown' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return res.text();
    });

  const listTools = async (): Promise<McpToolDefinition[]> => {
    const actionTools = await resolveActions(options);
    const tools: McpToolDefinition[] = [BUILTIN_READ_PAGE_TOOL];
    if (options.llms) {
      tools.push(BUILTIN_SEARCH_LLMS_TOOL);
    }
    tools.push(...actionTools);
    return tools;
  };

  return {
    listTools,

    async handleRequest(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
      const id = req.id ?? null;

      // Notifications (no id) do not receive a JSON-RPC response
      if (req.id === undefined) {
        return null;
      }

      try {
        if (req.method === 'initialize') {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: {
                tools: {},
                resources: {},
              },
              serverInfo: { name, version },
            },
          };
        }

        if (req.method === 'ping') {
          return { jsonrpc: '2.0', id, result: {} };
        }

        if (req.method === 'tools/list') {
          const tools = await listTools();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              tools: tools.map(({ name: tName, description, inputSchema }) => ({
                name: tName,
                description,
                inputSchema,
              })),
            },
          };
        }

        if (req.method === 'resources/list') {
          const llms = await resolveLlms(options);
          const resources = (llms?.pages ?? []).map((p) => ({
            uri: p.url,
            name: p.title,
            description: p.description,
            mimeType: 'text/markdown',
          }));
          return { jsonrpc: '2.0', id, result: { resources } };
        }

        if (req.method === 'resources/read') {
          const uri = String(req.params?.uri ?? '');
          if (!uri) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: 'Missing required parameter: uri' },
            };
          }
          const llms = await resolveLlms(options);
          const page = llms?.pages.find((p) => p.url === uri);
          const text = page?.content ?? mirror.convert(uri, await fetcher(uri)).markdown;
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [{ uri, mimeType: 'text/markdown', text }],
            },
          };
        }

        if (req.method === 'tools/call') {
          const toolName = String(req.params?.name ?? '');
          const args = (req.params?.arguments ?? {}) as Record<string, unknown>;

          if (toolName === 'read_page') {
            const url = String(args.url ?? '');
            if (!url) {
              return {
                jsonrpc: '2.0',
                id,
                error: { code: -32602, message: 'Missing required argument: url' },
              };
            }
            const raw = await fetcher(url);
            const isHtml = /<[a-z][\s\S]*>/i.test(raw);
            let markdown = isHtml ? mirror.convert(url, raw).markdown : raw;
            if (typeof args.maxTokens === 'number' && args.maxTokens > 0 && isHtml) {
              const limited = createMirror({
                ...options,
                transform: { ...options.transform, maxTokens: args.maxTokens },
                cache: false,
              }).convert(url, raw);
              markdown = limited.markdown;
            }
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: markdown }],
                isError: false,
                _meta: { estimatedTokens: estimateTokens(markdown) },
              },
            };
          }

          if (toolName === 'search_llms_txt') {
            const query = String(args.query ?? '').toLowerCase().trim();
            const llms = await resolveLlms(options);
            const matches = (llms?.pages ?? []).filter((p) => {
              const haystack = `${p.title} ${p.url} ${p.description ?? ''} ${p.section ?? ''}`.toLowerCase();
              return haystack.includes(query);
            });
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify(matches, null, 2) }],
                isError: false,
              },
            };
          }

          const actionTools = await resolveActions(options);
          const matched = actionTools.find((t) => t.name === toolName);
          if (!matched) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32601, message: `Unknown tool: ${toolName}` },
            };
          }

          const targetUrl =
            options.siteUrl && !matched._meta.endpoint.startsWith('http')
              ? new URL(matched._meta.endpoint, options.siteUrl).toString()
              : matched._meta.endpoint;

          if (options.actionExecutor) {
            const output = await options.actionExecutor({
              tool: matched,
              args,
              url: targetUrl,
            });
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: typeof output === 'string' ? output : JSON.stringify(output, null, 2) }],
                isError: false,
              },
            };
          }

          if (!options.allowActionExecution) {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(
                      {
                        mode: 'dry-run',
                        message:
                          'Set allowActionExecution: true or supply actionExecutor to execute live requests.',
                        request: {
                          method: matched._meta.method,
                          url: targetUrl,
                          contentType: matched._meta.contentType,
                          parameters: args,
                        },
                      },
                      null,
                      2,
                    ),
                  },
                ],
                isError: false,
              },
            };
          }

          const method = matched._meta.method.toUpperCase();
          let res: Response;
          if (method === 'GET' || method === 'HEAD') {
            const u = new URL(targetUrl);
            for (const [k, v] of Object.entries(args)) {
              if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
            }
            res = await fetch(u.toString(), { method });
          } else {
            const ct = matched._meta.contentType || 'application/json';
            const body = ct.includes('application/x-www-form-urlencoded')
              ? new URLSearchParams(
                  Object.entries(args).map(([k, v]) => [k, String(v ?? '')]),
                ).toString()
              : JSON.stringify(args);
            res = await fetch(targetUrl, {
              method,
              headers: { 'content-type': ct },
              body,
            });
          }
          const responseText = await res.text();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: responseText }],
              isError: !res.ok,
            },
          };
        }

        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${req.method}` },
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message: (err as Error).message || 'Internal error' },
        };
      }
    },
  };
}

/**
 * Create a Streamable HTTP (`POST`) handler for mounting the MCP server inside
 * Fastify, Next.js App Router, Hono, Cloudflare Workers, or Node HTTP servers.
 */
export function createMcpHttpHandler(
  server: RefractMDMcpServer,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method.toUpperCase() !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    let payload: JsonRpcRequest;
    try {
      payload = (await request.json()) as JsonRpcRequest;
    } catch {
      return Response.json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
        { status: 400 },
      );
    }

    const response = await server.handleRequest(payload);
    if (response === null) {
      return new Response(null, { status: 202 });
    }
    return Response.json(response, { status: 200 });
  };
}

/**
 * Attach an {@link RefractMDMcpServer} to Node `process.stdin` / `process.stdout`
 * using newline-delimited JSON-RPC 2.0 (compatible with Claude Desktop and Cursor).
 */
export function startMcpStdioServer(server: RefractMDMcpServer): void {
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => {
    buffer += chunk;
    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      newlineIdx = buffer.indexOf('\n');
      if (!line) continue;

      let req: JsonRpcRequest;
      try {
        req = JSON.parse(line) as JsonRpcRequest;
      } catch {
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`,
        );
        continue;
      }

      void server.handleRequest(req).then((res) => {
        if (res !== null) {
          process.stdout.write(`${JSON.stringify(res)}\n`);
        }
      });
    }
  });
}
