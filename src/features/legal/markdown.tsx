import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * A small Markdown subset for legal documents, rendered as React elements
 * (never as HTML strings, so document text can't inject markup):
 *   ## / ### / ####  headings (a single # is treated as ##: the page title is the h1)
 *   - item / 1. item lists, > quotes, --- rules, blank-line paragraphs
 *   **bold**, *italic*, [text](https://… | mailto:… | /legal/…)
 */

export type Block =
  | { type: 'heading'; level: 2 | 3 | 4; text: string; id: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'rule' };

export interface Section {
  /** The ## heading, or null for text before the first one. */
  heading: Extract<Block, { type: 'heading' }> | null;
  blocks: Block[];
  /** ### headings inside, for the table of contents. */
  subheadings: Extract<Block, { type: 'heading' }>[];
  /** Plain text for search. */
  text: string;
}

export const MISSING_MARKER = 'Missing content';

export function slugify(text: string) {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'section'
  );
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  const used = new Map<string, number>();
  let paragraph: string[] = [];
  let quote: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
    if (quote.length) blocks.push({ type: 'quote', text: quote.join(' ') });
    if (list) blocks.push({ type: 'list', ...list });
    paragraph = [];
    quote = [];
    list = null;
  };

  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    let m: RegExpMatchArray | null;
    if (!line.trim()) {
      flush();
    } else if ((m = line.match(/^(#{1,4})\s+(.+)$/))) {
      flush();
      const text = m[2].trim();
      const base = slugify(stripInline(text));
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      blocks.push({ type: 'heading', level: Math.max(2, m[1].length) as 2 | 3 | 4, text, id: n > 1 ? `${base}-${n}` : base });
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flush();
      blocks.push({ type: 'rule' });
    } else if ((m = line.match(/^\s*[-*]\s+(.+)$/)) || (m = line.match(/^\s*\d+[.)]\s+(.+)$/))) {
      const ordered = /^\s*\d/.test(line);
      if (paragraph.length || quote.length || (list && list.ordered !== ordered)) flush();
      list = list ?? { ordered, items: [] };
      list.items.push(m[1]);
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      if (paragraph.length || list) flush();
      quote.push(m[1]);
    } else if (list && /^\s{2,}\S/.test(raw)) {
      // Indented continuation of the previous list item.
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else {
      if (quote.length || list) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return blocks;
}

export function toSections(blocks: Block[]): Section[] {
  const sections: Section[] = [];
  let current: Section = { heading: null, blocks: [], subheadings: [], text: '' };
  const textOf = (b: Block) => ('text' in b ? stripInline(b.text) : 'items' in b ? b.items.map(stripInline).join(' ') : '');
  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      if (current.heading || current.blocks.length) sections.push(current);
      current = { heading: block, blocks: [], subheadings: [], text: stripInline(block.text) };
      continue;
    }
    if (block.type === 'heading' && block.level === 3) current.subheadings.push(block);
    current.blocks.push(block);
    current.text += ` ${textOf(block)}`;
  }
  if (current.heading || current.blocks.length) sections.push(current);
  return sections;
}

/** Text without Markdown markers, for ids and search. */
export function stripInline(text: string) {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1');
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const matches = (text: string, query: string) => !query || fold(text).includes(fold(query));

/** Wraps search matches in <mark>; comparison ignores case and accents. */
function highlight(text: string, query: string): ReactNode {
  if (!query) return text;
  const hay = fold(text);
  const needle = fold(query);
  const out: ReactNode[] = [];
  let from = 0;
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, from)) {
    if (at > from) out.push(text.slice(from, at));
    out.push(<mark key={at}>{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
  }
  out.push(text.slice(from));
  return out;
}

function safeHref(href: string) {
  if (/^(https?:|mailto:)/i.test(href)) return { external: true, href };
  if (href.startsWith('/legal')) return { external: false, href };
  return null;
}

export function renderInline(text: string, query = ''): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    const at = m.index ?? 0;
    if (at > last) nodes.push(<Fragment key={`t${at}`}>{highlight(text.slice(last, at), query)}</Fragment>);
    if (m[1] !== undefined) {
      const link = safeHref(m[2]);
      const label = highlight(m[1], query);
      nodes.push(
        !link ? (
          <Fragment key={at}>{label}</Fragment>
        ) : link.external ? (
          <a key={at} href={link.href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        ) : (
          <Link key={at} to={link.href}>
            {label}
          </Link>
        ),
      );
    } else if (m[3] !== undefined) {
      nodes.push(<strong key={at}>{highlight(m[3], query)}</strong>);
    } else {
      nodes.push(<em key={at}>{highlight(m[4], query)}</em>);
    }
    last = at + m[0].length;
  }
  if (last < text.length) nodes.push(<Fragment key="end">{highlight(text.slice(last), query)}</Fragment>);
  return nodes;
}
