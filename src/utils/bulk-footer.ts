import { toWords } from './phrase-matching'

// Footer wording that bulk mail carries whether or not it is spam, so a block phrase taken from it would catch wanted
// newsletters and lists. These patterns only ever remove text or drop a phrase; none is ever suggested. English only.

// ReDoS guard: every pattern has bounded quantifiers only, and every search around a match looks at a bounded window,
// so time stays linear in the text (callers cap it at 64 KB).

// HTML tags become spaces and plain text wraps, so any short run of whitespace may stand between two words.
const toPattern = (source: string): RegExp => new RegExp(source.replaceAll(' ', '\\s{1,8}'), 'giu')

const MAIL = '(?:(?:e-?)?mails?|messages?|newsletters?|mailings?)'

// Wording found only in a footer. The text around these is footer too: see stripBulkFooter.
const STRONG_PATTERNS = [
  'un[-\\s]?subscrib',
  '\\bmailing[-\\s]list',
  '\\byou are (?:currently )?subscribed to\\b',
  "\\b(?:no longer|don['’]?t|do not) (?:wish|want) to (?:receive|get|hear)\\b",
  `\\bstop receiving (?:these |this |our |all |any |such )?(?:${MAIL}|updates|notifications)\\b`,
  '\\bgoogle groups\\b',
  '\\bgroups\\.google\\.com\\b',
  '\\bto view this discussion\\b',
  '\\b(?:e-?mail|subscription|communication|notification|mailing)s? preferences?\\b',
  '\\b(?:manage|update|change|edit) (?:your |my )?preferences\\b',
  '\\ball rights reserved\\b',
  '(?:©|\\(c\\))\\s{0,8}(?:19|20)\\d\\d\\b',
  '\\badd us to your (?:address book|contacts|safe senders?)\\b',
].map(toPattern)

// Wording that also appears at the top of a message or in a pitch, so only its own sentence is footer
const WEAK_PATTERNS = [
  `\\bremov(?:e|ed|al) (?:(?:me|us|you|yourself|(?:my|your) (?:name|address|e-?mail(?: address)?)) )?from (?:(?:all|any|further|future|my|our|the|these|this|your) ){0,3}(?:${MAIL}|(?:e-?mail |contact |mail )?lists?|group|database)\\b`,
  '\\b(?:ask|like|prefer|request|want|wish) to be removed\\b',
  '\\bleav(?:e|ing) (?:the|this|our) (?:group|list)\\b',
  '\\bsubscribed (?:as|at|to|with)\\b',
  '\\b(?:contact|distribution|e-?mail|mail) list\\b',
  `\\breceiv(?:ed|ing) (?:this|these)(?: ${MAIL})? (?:because|as|since)\\b`,
  `\\breceiv(?:ed|ing) (?:this|these) ${MAIL}\\b`,
  `\\b(?:difficulty|issues|problems?|trouble) (?:reading|seeing|viewing) (?:the |this |our )?${MAIL}\\b`,
  '\\b(?:as|in|on) a web ?page\\b',
  '\\bweb version\\b',
  '\\b(?:remove|take|taken) (?:me )?off (?:our|this|your|the) (?:e-?mail )?list\\b',
  '\\bto your address book\\b',
  '\\bbecause you (?:have |are |were )?(?:an? (?:customer|member|subscriber)|opted|registered|signed up|subscribed)\\b',
  '\\bstop receiving\\b',
  `\\b(?:change|edit|manage|turn off|update) (?:my |your )?(?:${MAIL} )?(?:alerts|notifications?)\\b`,
  '\\breply (?:with )?["“‘]?(?:remove|stop)\\b',
  `\\b(?:stop|get|getting|want|receive|receiving) (?:these|our|such|any|future|further|more) ${MAIL}\\b`,
  `\\bth(?:is|ese) ${MAIL} (?:is|are|was|were) (?:delivered|intended|mailed|sent) (?:by|for|to)\\b`,
  '\\b(?:prefer|rather) not (?:to )?(?:get|hear|receive)\\b',
  '\\b(?:cancel|change|edit|manage|update) (?:my |your )?(?:e-?mail )?subscriptions?\\b',
  '\\bupdate (?:my |your )?profile\\b',
  '\\bmailing address is\\b',
  '\\bforward (?:this )?to a friend\\b',
  '\\b(?:e-?mail|subscription|communication|notification|mailing)s? settings\\b',
  '\\bcopyright\\s{1,8}(?:19|20)\\d\\d\\b',
  `\\b(?:view|read|see|open) (?:(?:this|the|it) )?(?:${MAIL} )?(?:in|with) (?:a |your |the )?(?:web )?browser\\b`,
  `\\b(?:view|read|see|open) (?:(?:this |the )?${MAIL}|it) online\\b`,
  '\\bview online\\b',
  '\\bprivacy (?:policy|notice|statement)\\b',
  '\\bopt(?:ing|ed)?[-\\s]{1,8}(?:in|out)\\b',
].map(toPattern)

// How much text near a strong match is footer too: between two of them, and after the last (an address, a company name)
const MAX_FOOTER_GAP = 300
// A footer follows a message. With less text than this kept before it, a strong match is a link at the top, and what
// follows it may be the message itself.
const MIN_MESSAGE_LENGTH = 20
// A sentence longer than this on either side of a match is cut at the nearest word
const MAX_SENTENCE_REACH = 300
const MAX_WORD_REACH = 100
// HTML tags become spaces, so two or more in a row usually mean a new block
const SENTENCE_BREAK = /[.!?]["'”’)\]]{0,2}(?=\s)|\n|\s{2,8}/gu
// An HTML link inside a sentence, or a wrapped line, also leaves such whitespace. A sentence does not end after these.
const UNFINISHED = /(?:[,:;]|\b(?:and|can|may|or|please|the|to|you|your))$/iu
const MAX_UNFINISHED_LENGTH = 10
const WHITESPACE = /\s/u

interface Range {
  end: number
  start: number
}

interface FooterRange extends Range {
  // Where the footer text around the match ends, when the match is in a footer and not at the top
  footerEnd: number
}

const findRanges = (patterns: RegExp[], text: string): Range[] =>
  patterns
    .flatMap((pattern) => Array.from(text.matchAll(pattern)))
    .map(({ 0: match, index }) => ({ end: index + match.length, start: index }))
    .sort((a, b) => a.start - b.start)

// The nearest whitespace at or after `from`, so a cut never leaves half a word; `from` itself when there is none near
const endOfWord = (text: string, from: number): number => {
  const offset = text.slice(from, from + MAX_WORD_REACH).search(WHITESPACE)
  return offset === -1 ? Math.min(from + MAX_WORD_REACH, text.length) : from + offset
}

const findBreaks = (text: string): RegExpExecArray[] =>
  Array.from(text.matchAll(SENTENCE_BREAK)).filter(
    ({ 0: found, index }) =>
      found.trim().length > 0 || !UNFINISHED.test(text.slice(Math.max(0, index - MAX_UNFINISHED_LENGTH), index)),
  )

const sentenceStart = (text: string, index: number): number => {
  const windowStart = Math.max(0, index - MAX_SENTENCE_REACH)
  const lastBreak = findBreaks(text.slice(windowStart, index)).at(-1)
  if (lastBreak) {
    return windowStart + lastBreak.index + lastBreak[0].length
  }
  return windowStart === 0 ? 0 : Math.min(endOfWord(text, windowStart), index)
}

const sentenceEnd = (text: string, index: number): number => {
  const reach = text.slice(index, index + MAX_SENTENCE_REACH)
  const [nextBreak] = findBreaks(reach)
  return nextBreak ? index + nextBreak.index + nextBreak[0].length : endOfWord(text, index + reach.length)
}

const toSentence = (text: string, { end, start }: Range): Range => ({
  end: sentenceEnd(text, end),
  start: sentenceStart(text, start),
})

// In a footer, a strong match also covers the gap to the next one when it is short; the last one covers what follows it.
const getFooterEnd = (text: string, { end }: Range, next: Range | undefined): number => {
  if (next === undefined) {
    return endOfWord(text, end + MAX_FOOTER_GAP)
  }
  return next.start - end <= MAX_FOOTER_GAP ? next.start : end
}

// Removes bulk-mail footer text. Give it text that still has its line breaks. Each removed part leaves a line break, so
// the words on either side do not run together.
export const stripBulkFooter = (text: string): string => {
  const strong = findRanges(STRONG_PATTERNS, text)
  const ranges: FooterRange[] = [
    ...strong.map((range, index) => ({
      ...toSentence(text, range),
      footerEnd: getFooterEnd(text, range, strong[index + 1]),
    })),
    ...findRanges(WEAK_PATTERNS, text).map((range) => ({ ...toSentence(text, range), footerEnd: range.end })),
  ].sort((a, b) => a.start - b.start)
  const kept: string[] = []
  let keptLength = 0
  let position = 0
  for (const { end, footerEnd, start } of ranges) {
    if (start > position) {
      const piece = text.slice(position, start)
      kept.push(piece)
      keptLength += piece.trim().length
    }
    position = Math.max(position, end, keptLength >= MIN_MESSAGE_LENGTH ? footerEnd : 0)
  }
  return [...kept, text.slice(position)].join('\n')
}

// Also checked as the filter reads it, so punctuation or unusual characters do not hide footer wording.
export const mentionsBulkFooter = (phrase: string): boolean =>
  [phrase, toWords(phrase).join(' ')].some((form) =>
    [...STRONG_PATTERNS, ...WEAK_PATTERNS].some((pattern) => form.search(pattern) !== -1),
  )
