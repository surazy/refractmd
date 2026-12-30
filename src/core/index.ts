export * from './types';
export { decodeHtmlEntities, escapeHtmlAttribute } from './entities';
export {
  findAllElements,
  findElement,
  getTextContent,
  parseHtml,
  type HtmlElementNode,
  type HtmlNode,
  type HtmlTextNode,
  type ParseHtmlOptions,
} from './parser';
export {
  DEFAULT_AI_USER_AGENTS,
  detectAiClient,
  getHeaderValue,
  shouldServeMarkdown,
} from './detector';
export {
  DEFAULT_REMOVE_TAGS,
  estimateTokens,
  HtmlSizeLimitError,
  htmlToMarkdown,
  transformHtml,
} from './transformer';
export {
  actionsToMcpTools,
  actionsToOpenApi,
  generateActionsManifest,
  type ActionsManifest,
  type ActionsManifestConfig,
  type ActionsManifestPage,
  type McpToolDefinition,
  type OpenApiDocument,
  type OpenApiOperation,
  type OpenApiOptions,
  type OpenApiParameter,
  type OpenApiSchema,
} from './actions';
export {
  countLinks,
  extractJsonLdSchemas,
  inferAuthRequired,
  inferContentType,
  parseFormAction,
  renderAgentActionBlock,
  renderJsonLdBlock,
  SelectorRegistry,
  type SelectorKind,
} from './agentic';
export {
  createCache,
  fastHash,
  generateCacheKey,
  LRUCache,
  type CacheLookupResult,
} from './cache';
export {
  appendLinkHeader,
  appendVaryHeader,
  applyVaryAndLinkHeaders,
  buildHeadDiscoveryTags,
  buildMarkdownResponseHeaders,
  deriveMarkdownUrl,
  injectMarkdownLink,
} from './headers';
export {
  generateLlmsFullTxt,
  generateLlmsTxt,
  inferSectionFromPath,
} from './llms';
export { createMirror, type AIMirror, type MirrorConvertResult } from './mirror';
