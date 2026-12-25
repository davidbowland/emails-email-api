import { EmailBatch, SpamChangeImpact, SpamFilter, SpamImpactChange, SpamResult } from '../types'
import { toFolderImpact } from './spam-impact'
import { getMatchingTrustedSenders, parseSpamResult, wouldGoToSpam } from './spam-result'

// true: the change would have sent the email to Spam. false: it would not. undefined: it depends on whether a current
// block phrase is in the email's text, or nobody can say because no result was recorded.
type Answer = boolean | undefined

const isSameEntry = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

// Every removal in a request counts as made together: two entries that cover the same mail would otherwise each show
// nothing, since the other still lets it through.
const withoutRemovedEntries = (spamFilter: SpamFilter, changes: SpamImpactChange[]): SpamFilter => ({
  ...spamFilter,
  trustedSenders: spamFilter.trustedSenders.filter(
    (entry) => !changes.some(({ kind, value }) => kind === 'removeTrustedSender' && isSameEntry(entry, value)),
  ),
})

// The settings to compare for one change. A removal is judged against the current filter. Any other change is judged as if
// the request's removals were already made: while a sender is trusted no other change can catch their mail, so each row
// would show nothing for mail that the changes catch together.
const getSettings = (
  spamFilter: SpamFilter,
  change: SpamImpactChange,
  changes: SpamImpactChange[],
): { after: SpamFilter; before: SpamFilter } => {
  const untrusted = withoutRemovedEntries(spamFilter, changes)
  if (change.kind === 'removeTrustedSender') {
    return { after: untrusted, before: spamFilter }
  }
  return change.kind === 'raiseSensitivity'
    ? { after: { ...untrusted, sensitivity: change.value }, before: untrusted }
    : { after: { ...untrusted, blockSuspiciousSenders: true }, before: untrusted }
}

// A removal counts only the emails its own entry covers.
const isAffected = (change: SpamImpactChange, result: SpamResult, spamFilter: SpamFilter): boolean =>
  change.kind !== 'removeTrustedSender' ||
  getMatchingTrustedSenders(result, spamFilter).some((entry) => isSameEntry(entry, change.value))

const getAnswer = (
  email: EmailBatch,
  change: SpamImpactChange,
  changes: SpamImpactChange[],
  spamFilter: SpamFilter,
  matchesBlockPhrase: Answer,
): Answer => {
  const result = parseSpamResult(email.data.spamResult)
  if (result === undefined) {
    return undefined
  }
  if (!isAffected(change, result, spamFilter)) {
    return false
  }
  const { after, before } = getSettings(spamFilter, change, changes)
  const isNewlySpam = (matches: boolean): boolean =>
    wouldGoToSpam(result, after, matches) && !wouldGoToSpam(result, before, matches)
  // With no phrases saved, none can match.
  const possibleMatches =
    spamFilter.blockPhrases.length === 0
      ? [false]
      : matchesBlockPhrase === undefined
        ? [true, false]
        : [matchesBlockPhrase]
  const answers = possibleMatches.map(isNewlySpam)
  return answers.every((answer) => answer === answers[0]) ? answers[0] : undefined
}

// Whether an email's text has to be read to answer for every change. An email with no recorded result is not worth
// reading: its text alone cannot say what the filter decided.
export const needsText = (email: EmailBatch, changes: SpamImpactChange[], spamFilter: SpamFilter): boolean =>
  parseSpamResult(email.data.spamResult) !== undefined &&
  changes.some((change) => getAnswer(email, change, changes, spamFilter, undefined) === undefined)

// inbox is the emails to consider, newest first. phraseMatches says, by email id, whether a current block phrase is in
// the text of each email that was read.
export const buildChangeImpacts = (
  changes: SpamImpactChange[],
  inbox: EmailBatch[],
  spamFilter: SpamFilter,
  phraseMatches: Map<string, boolean>,
): SpamChangeImpact[] =>
  changes.map((change) => {
    const answers = inbox.map((email) => ({
      answer: getAnswer(email, change, changes, spamFilter, phraseMatches.get(email.id)),
      email,
    }))
    const unknown = answers.filter(({ answer }) => answer === undefined).length
    return {
      ...change,
      checked: inbox.length - unknown,
      inbox: toFolderImpact(answers.filter(({ answer }) => answer === true).map(({ email }) => email)),
      unknown,
    }
  })
