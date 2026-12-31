import vectors from '../spam-body-vectors.json'
import { SpamFilter, SpamResult } from '@types'
import { getMatchingTrustedSenders, isCaughtBySettings, parseSpamResult, wouldGoToSpam } from '@utils/spam-result'

describe('spam-result', () => {
  const spamFilter: SpamFilter = { blockPhrases: [], sensitivity: 'medium', trustedSenders: [] }
  const result: SpamResult = {
    ruleIds: ['display-name-mismatch', 'dmarc-fail'],
    score: 4,
    verifiedSenders: ['bounce@mail.example.com'],
  }

  describe('isCaughtBySettings', () => {
    it.each(vectors.settingsDecisions)('vector: $note', ({ expected, ruleIds, score, spamFilter }) => {
      expect(isCaughtBySettings({ ruleIds, score }, spamFilter as unknown as SpamFilter)).toEqual(expected)
    })
  })

  describe('parseSpamResult', () => {
    it('should keep only the known fields', () => {
      expect(parseSpamResult({ ...result, extra: 'x', sesFail: true })).toEqual({ ...result, sesFail: true })
    })

    it('should leave out a sesFail that is absent or false', () => {
      expect(Object.keys(parseSpamResult(result) as SpamResult)).not.toContain('sesFail')
      expect(Object.keys(parseSpamResult({ ...result, sesFail: false }) as SpamResult)).not.toContain('sesFail')
    })

    it('should keep a result with nothing found', () => {
      const empty = { ruleIds: [], score: 0, verifiedSenders: [] }

      expect(parseSpamResult(empty)).toEqual(empty)
    })

    it.each([
      ['undefined', undefined],
      ['null', null],
      ['a string', 'result'],
      ['an array', []],
      ['an empty object', {}],
      ['ruleIds not a list', { ...result, ruleIds: 'dmarc-fail' }],
      ['a rule id that is not a string', { ...result, ruleIds: [7] }],
      ['a rule id that is not an id', { ...result, ruleIds: ['Not an id!'] }],
      ['an overlong rule id', { ...result, ruleIds: ['a'.repeat(65)] }],
      ['too many rule ids', { ...result, ruleIds: Array(51).fill('dmarc-fail') }],
      ['a score that is not a number', { ...result, score: '4' }],
      ['a score of NaN', { ...result, score: NaN }],
      ['a negative score', { ...result, score: -1 }],
      ['a huge score', { ...result, score: 1e9 }],
      ['a sesFail that is not a boolean', { ...result, sesFail: 'yes' }],
      ['missing verifiedSenders', { ruleIds: [], score: 0 }],
      ['an empty verified sender', { ...result, verifiedSenders: [''] }],
      ['an overlong verified sender', { ...result, verifiedSenders: ['a'.repeat(1_001)] }],
      ['too many verified senders', { ...result, verifiedSenders: Array(11).fill('a@example.com') }],
    ])('should give undefined for %s', (_, value) => {
      expect(parseSpamResult(value)).toBeUndefined()
    })
  })

  describe('getMatchingTrustedSenders', () => {
    it('should give every entry that covers a verified address, as stored', () => {
      const trustedSenders = ['other.example', '@Example.com', 'bounce@mail.example.com']

      expect(getMatchingTrustedSenders(result, { trustedSenders })).toEqual(['@Example.com', 'bounce@mail.example.com'])
    })

    it('should give nothing when no address was verified', () => {
      expect(getMatchingTrustedSenders({ verifiedSenders: [] }, { trustedSenders: ['example.com'] })).toEqual([])
    })
  })

  describe('wouldGoToSpam', () => {
    const trusting: SpamFilter = { ...spamFilter, trustedSenders: ['example.com'] }

    it('should send mail that SES failed to Spam even from a trusted sender', () => {
      expect(wouldGoToSpam({ ...result, sesFail: true }, trusting, false)).toBe(true)
    })

    it('should let a trusted sender through a phrase, the score and the opt-in rule', () => {
      const strict: SpamFilter = { ...trusting, blockSuspiciousSenders: true, sensitivity: 'high' }

      expect(wouldGoToSpam({ ...result, score: 9 }, strict, true)).toBe(false)
    })

    it('should send a block phrase match to Spam at any score', () => {
      expect(wouldGoToSpam({ ...result, score: 0 }, spamFilter, true)).toBe(true)
    })

    it('should otherwise follow the settings', () => {
      expect(wouldGoToSpam(result, spamFilter, false)).toBe(false)
      expect(wouldGoToSpam(result, { ...spamFilter, sensitivity: 'high' }, false)).toBe(true)
      expect(wouldGoToSpam(result, { ...spamFilter, blockSuspiciousSenders: true }, false)).toBe(true)
    })
  })
})
