import { ParsedMail } from '../types'
import { createPhraseMatcher, toWords } from './phrase-matching'
import { getBodyParts, SUBJECT_MATCH_LENGTH } from './spam-body'

const isString = (value: unknown): value is string => typeof value === 'string'

// The same rule as the inbound filter's classifyEmail: one matcher for the subject and one for each body part, and a
// phrase matches if any one of them matches, so a phrase never spans two parts. Attachments are never read.
export const matchesPhrases = (
  parsed: Pick<ParsedMail, 'subject' | 'text' | 'html'>,
  phraseWords: string[][],
): boolean[] => {
  const subject = isString(parsed.subject) ? parsed.subject.slice(0, SUBJECT_MATCH_LENGTH) : ''
  const matchers = [subject, ...getBodyParts(parsed as ParsedMail)].map((part) => createPhraseMatcher(toWords(part)))
  return phraseWords.map((words) => matchers.some((matcher) => matcher(words)))
}
