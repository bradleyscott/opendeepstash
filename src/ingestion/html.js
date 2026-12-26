import { normalizeText, stripHtml } from './text.js';

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'nav', 'aside', 'footer', 'header',
  'form', 'button', 'select', 'option', 'textarea', 'figure', 'figcaption', 'table', 'thead',
  'tbody', 'tr', 'td', 'th', 'video', 'audio', 'iframe', 'object', 'embed', 'map', 'area',
]);
const BLOCK_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'p', 'li', 'div', 'section', 'article', 'main', 'ul', 'ol', 'blockquote', 'pre']);
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4']);

export function sliceHtml(html, startPattern, endPattern) {
  const start = findIndex(html, startPattern);
  if (start < 0) return '';
  const rest = html.slice(start);
  if (!endPattern) return rest;
  const end = findIndex(rest.slice(startPatternLength(startPattern)), endPattern);
  if (end < 0) return rest;
  return rest.slice(0, startPatternLength(startPattern) + end);
}

function startPatternLength(pattern) {
  if (typeof pattern !== 'string') return 0;
  return pattern.length;
}

function findIndex(html, pattern) {
  if (typeof pattern === 'string') return html.indexOf(pattern);
  const flags = pattern.flags.replaceAll('g', '');
  const regex = new RegExp(pattern.source, flags);
  const match = regex.exec(html);
  return match ? match.index : -1;
}

export function extractHtmlTitle(html) {
  const tree = parseHtml(html);
  const heading = findFirst(tree, (node) => node.type === 'element' && node.tag === 'h1');
  if (heading) {
    const text = normalizeText(textAndLinks(heading).text);
    if (text) return text;
  }
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return title ? stripHtml(title[1]) : '';
}

export function extractReadableContent(html, {
  ignorePatterns = [],
  skipClassPatterns = [],
  minParagraphLength = 20,
  linkDensityThreshold = 0.55,
} = {}) {
  const tree = parseHtml(html);
  const blocks = [];
  const ignore = ignorePatterns.map((pattern) => (pattern instanceof RegExp ? pattern : new RegExp(pattern, 'i')));
  const skipClasses = skipClassPatterns.map((pattern) => (pattern instanceof RegExp ? pattern : new RegExp(pattern, 'i')));

  const emit = (block) => {
    if (!block.text) return;
    if (ignore.some((pattern) => pattern.test(block.text))) return;
    if (block.type !== 'heading' && block.text.length < minParagraphLength) return;
    if (block.type !== 'heading' && block.linkText.length > 20 && block.linkText.length / block.text.length > linkDensityThreshold) return;
    const previous = blocks[blocks.length - 1];
    if (previous && previous.type === block.type && previous.text === block.text) return;
    const cleaned = { type: block.type, text: block.text };
    if (block.level) cleaned.level = block.level;
    blocks.push(cleaned);
  };

  const walk = (node) => {
    if (!node || node.type === 'text') return;
    if (node.type !== 'element') {
      for (const child of node.children || []) walk(child);
      return;
    }
    if (SKIP_TAGS.has(node.tag)) return;
    if (node.attrs.class && skipClasses.some((pattern) => pattern.test(node.attrs.class))) return;

    if (HEADING_TAGS.has(node.tag)) {
      const { text, linkText } = textAndLinks(node);
      emit({ type: 'heading', text: normalizeText(text), linkText: normalizeText(linkText), level: Number(node.tag[1]) });
      return;
    }
    if (node.tag === 'p' || node.tag === 'li' || node.tag === 'blockquote') {
      const { text, linkText } = textAndLinks(node);
      emit({ type: 'paragraph', text: normalizeText(text), linkText: normalizeText(linkText) });
      return;
    }
    if (node.tag === 'div' || node.tag === 'section' || node.tag === 'article' || node.tag === 'main' || node.tag === 'ul' || node.tag === 'ol') {
      if (!hasBlockDescendant(node)) {
        const { text, linkText } = textAndLinks(node);
        emit({ type: 'paragraph', text: normalizeText(text), linkText: normalizeText(linkText) });
        return;
      }
    }
    for (const child of node.children || []) walk(child);
  };

  walk(tree);
  return blocks;
}

export function extractLinks(html, baseUrl) {
  const cleaned = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const links = [];
  const pattern = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of cleaned.matchAll(pattern)) {
    const href = decodeAttribute(match[1]).trim();
    if (!href || href.startsWith('#') || /^javascript:/i.test(href) || /^mailto:/i.test(href)) continue;
    try {
      const url = new URL(href, baseUrl);
      if (!['http:', 'https:'].includes(url.protocol)) continue;
      url.hash = '';
      links.push({ url: url.toString(), text: stripHtml(match[2]) });
    } catch {
      // Ignore malformed links.
    }
  }
  return links;
}

function decodeAttribute(value) {
  return normalizeText(value).replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&apos;', "'");
}

function parseHtml(html) {
  const cleaned = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const root = { type: 'root', children: [] };
  const stack = [root];
  const tokenPattern = /<\/?[a-zA-Z][^>]*>|[^<]+/g;
  for (const match of cleaned.matchAll(tokenPattern)) {
    const token = match[0];
    if (!token.startsWith('<')) {
      stack[stack.length - 1].children.push({ type: 'text', text: token });
      continue;
    }
    if (token.startsWith('<!') || token.startsWith('<?')) continue;
    const closing = token.startsWith('</');
    const tagMatch = /^<\/?\s*([a-zA-Z0-9:-]+)([\s\S]*?)>?$/.exec(token);
    if (!tagMatch) continue;
    const tag = tagMatch[1].toLowerCase();
    if (closing) {
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index].tag === tag) {
          stack.length = index;
          break;
        }
      }
      continue;
    }
    const attrs = parseAttributes(tagMatch[2] || '');
    const node = { type: 'element', tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    const selfClosing = /\/\s*$/.test(tagMatch[2] || '') || VOID_TAGS.has(tag);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

function parseAttributes(source) {
  const attrs = {};
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of source.matchAll(pattern)) {
    const name = match[1].toLowerCase();
    if (name === '/') continue;
    attrs[name] = decodeAttribute(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attrs;
}

function hasBlockDescendant(node) {
  for (const child of node.children || []) {
    if (child.type !== 'element') continue;
    if (BLOCK_TAGS.has(child.tag)) return true;
    if (SKIP_TAGS.has(child.tag)) continue;
    if (hasBlockDescendant(child)) return true;
  }
  return false;
}

function textAndLinks(node, insideLink = false) {
  if (!node) return { text: '', linkText: '' };
  if (node.type === 'text') {
    return insideLink ? { text: node.text, linkText: node.text } : { text: node.text, linkText: '' };
  }
  if (node.type === 'element') {
    if (SKIP_TAGS.has(node.tag)) return { text: '', linkText: '' };
    const nextInsideLink = insideLink || node.tag === 'a';
    let text = '';
    let linkText = '';
    for (const child of node.children || []) {
      const part = textAndLinks(child, nextInsideLink);
      text += part.text;
      linkText += part.linkText;
    }
    return { text, linkText };
  }
  let text = '';
  let linkText = '';
  for (const child of node.children || []) {
    const part = textAndLinks(child, insideLink);
    text += part.text;
    linkText += part.linkText;
  }
  return { text, linkText };
}

function findFirst(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const found = findFirst(child, predicate);
    if (found) return found;
  }
  return null;
}
