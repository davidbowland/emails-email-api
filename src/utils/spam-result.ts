import { SpamFilter, SpamResult, SpamSensitivity } from '../types'
import { matchesSenderRule } from './sender-rules'

// isCaughtBySettings and what it uses are an identical copy of the settings decision in emails-inbound-service's
// src/utils/spam-score.ts, so an answer here is what the spam filter would do. Change both copies together: the
// settingsDecisions cases in __tests__/unit/spam-body-vectors.json are pinned by SHA-256 in each repo's tests.

export const SENSITIVITY_THRESHOLDS: Record<SpamSensitivity, number> = { high: 3, low: 8, medium: 5 }

// The two signs the opt-in blockSuspiciousSenders rule needs together
export const SUSPICIOUS_SENDER_SIGNS: string[] = ['display-name-mismatch', 'dmarc-fail']

const getThreshold = (sensitivity: unknown): number =>
  sensitivity === 'low' || sensitivity === 'high' ? SENSITIVITY_THRESHOLDS[sensitivity] : SENSITIVITY_THRESHOLDS.medium

// The settings' part of the decision: the score reaches the sensitivity's threshold, or the owner's opt-in rule is on and
// both suspicious-sender signs fired.
export const isCaughtBySettings = (
  { ruleIds, score }: { ruleIds: string[]; score: number },
  settings: SpamFilter | undefined,
): boolean =>
  score >= getThreshold(settings?.sensitivity) ||
  (settings?.blockSuspiciousSenders === true && SUSPICIOUS_SENDER_SIGNS.every((id) => ruleIds.includes(id)))

/* The recorded result: not part of the inbound copy */

const MAX_RULE_IDS = 50
const MAX_SCORE = 1_000
const MAX_VERIFIED_SENDERS = 10
const MAX_SENDER_LENGTH = 1_000
const RULE_ID = /^[a-z0-9-]{1,64}$/

const isListOf = (value: unknown, maxEntries: number, isValidEntry: (entry: string) => boolean): value is string[] =>
  Array.isArray(value) &&
  value.length <= maxEntries &&
  value.every((entry) => typeof entry === 'string' && isValidEntry(entry))

const isScore = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_SCORE

// A recorded result with only its known fields, or undefined when there is none or it is malformed. It never throws: a
// bad result must not cost the owner the email.
export const parseSpamResult = (value: unknown): SpamResult | undefined => {
  const { ruleIds, score, sesFail, verifiedSenders } = (value ?? {}) as Record<string, unknown>
  const isValid =
    isListOf(ruleIds, MAX_RULE_IDS, (id) => RULE_ID.test(id)) &&
    isScore(score) &&
    [undefined, false, true].includes(sesFail as boolean | undefined) &&
    isListOf(verifiedSenders, MAX_VERIFIED_SENDERS, (sender) => sender.length > 0 && sender.length <= MAX_SENDER_LENGTH)
  return isValid
    ? {
        ruleIds: [...ruleIds],
        score,
        ...(sesFail === true ? { sesFail } : {}),
        verifiedSenders: [...verifiedSenders],
      }
    : undefined
}

// The trusted entries that cover an address our mail service verified on arrival
export const getMatchingTrustedSenders = (
  { verifiedSenders }: Pick<SpamResult, 'verifiedSenders'>,
  { trustedSenders }: Pick<SpamFilter, 'trustedSenders'>,
): string[] => trustedSenders.filter((entry) => verifiedSenders.some((address) => matchesSenderRule(address, entry)))

// What classifyEmail in emails-inbound-service would decide for this message with these settings, in the same order.
export const wouldGoToSpam = (result: SpamResult, spamFilter: SpamFilter, matchesBlockPhrase: boolean): boolean => {
  if (result.sesFail) {
    return true
  }
  if (getMatchingTrustedSenders(result, spamFilter).length > 0) {
    return false
  }
  return matchesBlockPhrase || isCaughtBySettings(result, spamFilter)
}
