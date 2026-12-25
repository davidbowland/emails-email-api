import { SpamFilter, SpamSensitivity } from '../types'

// Identical copy of the threshold and settings decision in emails-inbound-service's src/utils/spam-score.ts, so an answer
// here is what the spam filter would do. Change both copies together: the settingsDecisions cases in
// __tests__/unit/spam-body-vectors.json are pinned by SHA-256 in each repo's tests.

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
