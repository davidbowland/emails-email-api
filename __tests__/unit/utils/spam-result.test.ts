import vectors from '../spam-body-vectors.json'
import { SpamFilter } from '@types'
import { isCaughtBySettings } from '@utils/spam-result'

describe('spam-result', () => {
  describe('isCaughtBySettings', () => {
    it.each(vectors.settingsDecisions)('vector: $note', ({ expected, ruleIds, score, spamFilter }) => {
      expect(isCaughtBySettings({ ruleIds, score }, spamFilter as unknown as SpamFilter)).toEqual(expected)
    })
  })
})
