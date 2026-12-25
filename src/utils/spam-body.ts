import type { ParsedMail } from '../types'

// Identical copy of the body-part helpers in emails-inbound-service's src/utils/spam-score.ts, so a preview here sees
// the same text the spam filter scores. Change both copies together: __tests__/unit/spam-body-vectors.json is an
// identical copy in both repos, pinned by SHA-256 in each repo's tests.

// ReDoS guard: every input is capped before any processing except HTML's linear long-markup pass, and every pattern below is fixed with bounded
// quantifiers only.
export const MAX_SCORED_TEXT_LENGTH = 65_536
// The inbound filter (classifyEmail) matches only the first 1,024 characters of a subject. Not part of the inbound
// copy of these helpers; it lives here so spam-impact.ts and spam-suggestions.ts share it without importing each other.
export const SUBJECT_MATCH_LENGTH = 1_024

const HTML_TAG = /<[^<>]{0,2048}>/g
// Long markup (see dropLongMarkup): a tag longer than HTML_TAG can match, such as an <img> holding an inlined image as a
// data: URI, and a base64 payload left outside a matched tag by a ">" inside an attribute
const MAX_TAG_LENGTH = 2_048
const MIN_BASE64_LENGTH = 1_024
const LONG_MARKUP_START = /;base64,|<\/?[a-z][a-z0-9]{0,31}(?![a-z0-9])/gi
const TAG_NAME_END = /[\s/>]/
const TAG_END = /[<>]/g
const BASE64_END = /[^a-z0-9+/=]/gi
// Opening and closing <script>/<style> tags only; the blocks between them are cut by position, not by a regex
const HTML_HIDDEN_BLOCK_TAG = /<(\/?)(script|style)\b[^<>]{0,2048}>/gi
// &amp; is decoded last, on its own, so "&amp;#8203;" stays literal text instead of becoming a zero-width character
const HTML_NAMED_ENTITY = /&(nbsp|lt|gt|quot|apos|zwnj|zwj);/gi
const HTML_AMP_ENTITY = /&amp;/gi
const HTML_DECIMAL_ENTITY = /&#(\d{1,7});/g
const HTML_HEX_ENTITY = /&#x([0-9a-f]{1,6});/gi
const NAMED_ENTITIES: Record<string, string> = {
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
  zwj: '\u200D',
  zwnj: '\u200C',
}

const decodeCodePoint = (value: number): string => (value <= 0x10ffff ? String.fromCodePoint(value) : ' ')

// One linear pass over the opening/closing tags: text inside <script> or <style> is dropped, as is everything after
// an unterminated one. A closing tag only ends the block it matches (</style> does not end a <script>).
const stripHiddenBlocks = (html: string): string => {
  const final = Array.from(html.matchAll(HTML_HIDDEN_BLOCK_TAG)).reduce(
    (state: { inside?: string; kept: string[]; keepFrom: number }, match) => {
      const [tag, closing, rawName] = match
      const name = rawName.toLowerCase()
      const index = Number(match.index)
      if (state.inside === undefined && !closing) {
        return { inside: name, kept: [...state.kept, html.slice(state.keepFrom, index)], keepFrom: index }
      }
      if (state.inside === name && closing) {
        return { inside: undefined, kept: state.kept, keepFrom: index + tag.length }
      }
      return state
    },
    { inside: undefined, kept: [], keepFrom: 0 },
  )
  const tail = final.inside === undefined ? [html.slice(final.keepFrom)] : []
  return [...final.kept, ...tail].join(' ')
}

export const htmlToText = (html: string): string =>
  stripHiddenBlocks(html)
    .replace(HTML_TAG, ' ')
    .replace(HTML_NAMED_ENTITY, (_, name: string) => NAMED_ENTITIES[name.toLowerCase()])
    .replace(HTML_DECIMAL_ENTITY, (_, digits: string) => decodeCodePoint(parseInt(digits, 10)))
    .replace(HTML_HEX_ENTITY, (_, digits: string) => decodeCodePoint(parseInt(digits, 16)))
    .replace(HTML_AMP_ENTITY, '&')

const isString = (value: unknown): value is string => typeof value === 'string'

// The index of the first match at or after `from`, or the end of the text. Each pattern is a single character class, so a
// search never backtracks, however long the text.
const findFrom = (pattern: RegExp, text: string, from: number): number =>
  Object.assign(new RegExp(pattern), { lastIndex: from }).exec(text)?.index ?? text.length

// Runs before the 64 KB cut, so an inlined image cannot use up the text that is read. A long tag keeps only its name, so
// a long <style ...> still hides its block, but a longer name such as <style-x ...> is not kept, since it hides nothing. A
// tag that never closes loses the rest, as in a browser. Other HTML is
// unchanged. Scans stop at the next tag or once enough is kept, so time is linear and no more than needed is read. No
// regex runs across the markup itself: one that did would overflow the stack on an image of a few megabytes.
const dropLongMarkup = (html: string): string => {
  const kept: string[] = []
  let keptLength = 0
  let position = 0
  for (const { 0: start, index } of html.matchAll(LONG_MARKUP_START)) {
    if (keptLength + index - position >= MAX_SCORED_TEXT_LENGTH) {
      break
    }
    if (index >= position) {
      const isTag = start.startsWith('<')
      const contentStart = index + start.length
      const end = findFrom(isTag ? TAG_END : BASE64_END, html, contentStart)
      const isLong = isTag
        ? end - index - 1 > MAX_TAG_LENGTH && html.charAt(end) !== '<'
        : end - contentStart >= MIN_BASE64_LENGTH
      if (isLong) {
        const tag = TAG_NAME_END.test(html.charAt(contentStart)) ? `${start}>` : '<>'
        const piece = `${html.slice(position, index)}${isTag ? tag : ''}`
        kept.push(piece)
        keptLength += piece.length
        position = isTag ? end + 1 : end
      }
    }
  }
  return `${kept.join('')}${html.slice(position, position + MAX_SCORED_TEXT_LENGTH)}`
}

// The HTML part is capped at 64 KB once long markup is dropped, and the text derived from it is capped again.
export const getHtmlText = (html: unknown): string =>
  isString(html)
    ? htmlToText(dropLongMarkup(html).slice(0, MAX_SCORED_TEXT_LENGTH)).slice(0, MAX_SCORED_TEXT_LENGTH)
    : ''

// The text part and the HTML part are both scored (AC-048): spam can hide in either.
export const getBodyParts = (parsed: ParsedMail): string[] => {
  const text = isString(parsed.text) ? parsed.text.slice(0, MAX_SCORED_TEXT_LENGTH) : ''
  return [text, getHtmlText(parsed.html)].filter((part) => part.length > 0)
}
