/**
 * Lightweight HTML entity decoder (named + decimal + hexadecimal).
 * Zero runtime dependencies and fully Edge-runtime compatible.
 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '\u2013',
  mdash: '\u2014',
  lsquo: '\u2018',
  rsquo: '\u2019',
  sbquo: '\u201A',
  ldquo: '\u201C',
  rdquo: '\u201D',
  bdquo: '\u201E',
  hellip: '\u2026',
  bull: '\u2022',
  middot: '\u00B7',
  copy: '\u00A9',
  reg: '\u00AE',
  trade: '\u2122',
  deg: '\u00B0',
  plusmn: '\u00B1',
  times: '\u00D7',
  divide: '\u00F7',
  frac14: '\u00BC',
  frac12: '\u00BD',
  frac34: '\u00BE',
  euro: '\u20AC',
  pound: '\u00A3',
  yen: '\u00A5',
  cent: '\u00A2',
  sect: '\u00A7',
  para: '\u00B6',
  laquo: '\u00AB',
  raquo: '\u00BB',
  iexcl: '\u00A1',
  iquest: '\u00BF',
  larr: '\u2190',
  uarr: '\u2191',
  rarr: '\u2192',
  darr: '\u2193',
  harr: '\u2194',
  lArr: '\u21D0',
  rArr: '\u21D2',
  ne: '\u2260',
  le: '\u2264',
  ge: '\u2265',
  asymp: '\u2248',
  infin: '\u221E',
  check: '\u2713',
  cross: '\u2717',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  zwnj: '',
  zwj: '',
  shy: '',
  lrm: '',
  rlm: '',
  tilde: '~',
  circ: '^',
  dagger: '\u2020',
  Dagger: '\u2021',
  permil: '\u2030',
  prime: '\u2032',
  Prime: '\u2033',
  lsaquo: '\u2039',
  rsaquo: '\u203A',
  oline: '\u203E',
  frasl: '/',
  micro: '\u00B5',
  not: '\u00AC',
  sup1: '\u00B9',
  sup2: '\u00B2',
  sup3: '\u00B3',
  acute: '\u00B4',
  cedil: '\u00B8',
  macr: '\u00AF',
  uml: '\u00A8',
  ordf: '\u00AA',
  ordm: '\u00BA',
  brvbar: '\u00A6',
  curren: '\u00A4',
  minus: '\u2212',
  lowast: '*',
  radic: '\u221A',
  sum: '\u2211',
  prod: '\u220F',
  part: '\u2202',
  int: '\u222B',
  and: '\u2227',
  or: '\u2228',
  cap: '\u2229',
  cup: '\u222A',
  empty: '\u2205',
  nabla: '\u2207',
  isin: '\u2208',
  notin: '\u2209',
  sub: '\u2282',
  sup: '\u2283',
  equiv: '\u2261',
  alpha: '\u03B1',
  beta: '\u03B2',
  gamma: '\u03B3',
  delta: '\u03B4',
  epsilon: '\u03B5',
  lambda: '\u03BB',
  mu: '\u03BC',
  pi: '\u03C0',
  sigma: '\u03C3',
  omega: '\u03C9',
  Delta: '\u0394',
  Sigma: '\u03A3',
  Omega: '\u03A9',
  // Common Latin accented characters
  Agrave: '\u00C0',
  Aacute: '\u00C1',
  Acirc: '\u00C2',
  Atilde: '\u00C3',
  Auml: '\u00C4',
  Aring: '\u00C5',
  AElig: '\u00C6',
  Ccedil: '\u00C7',
  Egrave: '\u00C8',
  Eacute: '\u00C9',
  Ecirc: '\u00CA',
  Euml: '\u00CB',
  Igrave: '\u00CC',
  Iacute: '\u00CD',
  Ntilde: '\u00D1',
  Ograve: '\u00D2',
  Oacute: '\u00D3',
  Ocirc: '\u00D4',
  Ouml: '\u00D6',
  Oslash: '\u00D8',
  Ugrave: '\u00D9',
  Uacute: '\u00DA',
  Uuml: '\u00DC',
  szlig: '\u00DF',
  agrave: '\u00E0',
  aacute: '\u00E1',
  acirc: '\u00E2',
  atilde: '\u00E3',
  auml: '\u00E4',
  aring: '\u00E5',
  aelig: '\u00E6',
  ccedil: '\u00E7',
  egrave: '\u00E8',
  eacute: '\u00E9',
  ecirc: '\u00EA',
  euml: '\u00EB',
  igrave: '\u00EC',
  iacute: '\u00ED',
  icirc: '\u00EE',
  iuml: '\u00EF',
  ntilde: '\u00F1',
  ograve: '\u00F2',
  oacute: '\u00F3',
  ocirc: '\u00F4',
  otilde: '\u00F5',
  ouml: '\u00F6',
  oslash: '\u00F8',
  ugrave: '\u00F9',
  uacute: '\u00FA',
  ucirc: '\u00FB',
  uuml: '\u00FC',
  yacute: '\u00FD',
  yuml: '\u00FF',
  // Common HTML punctuation aliases
  sol: '/',
  bsol: '\\',
  vert: '|',
  lcub: '{',
  rcub: '}',
  lsqb: '[',
  rsqb: ']',
  num: '#',
  dollar: '$',
  percnt: '%',
  commat: '@',
  equals: '=',
  plus: '+',
  colon: ':',
  semi: ';',
  excl: '!',
  quest: '?',
  period: '.',
  comma: ',',
  lpar: '(',
  rpar: ')',
  ast: '*',
  lowbar: '_',
  grave: '`',
  newline: '\n',
  tab: '\t',
};

const ENTITY_REGEX = /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g;

/**
 * Decode HTML entities in a string.
 */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;

  return input.replace(ENTITY_REGEX, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return match;
    }

    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return match;
    }

    const mapped = NAMED_ENTITIES[entity];
    return mapped !== undefined ? mapped : match;
  });
}

/**
 * Escape text for safe use inside HTML attribute values.
 */
export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
