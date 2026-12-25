import { EmailBatch, SpamFilter, SpamImpactChange, SpamResult } from '@types'
import { buildChangeImpacts, needsText } from '@utils/spam-change-impact'

describe('spam-change-impact', () => {
  const spamFilter: SpamFilter = { blockPhrases: [], sensitivity: 'medium', trustedSenders: [] }
  const withPhrases: SpamFilter = { ...spamFilter, blockPhrases: ['act now'] }
  const raise: SpamImpactChange = { kind: 'raiseSensitivity', value: 'high' }
  const rule: SpamImpactChange = { kind: 'blockSuspiciousSenders', value: 'on' }
  const remove = (value: string): SpamImpactChange => ({ kind: 'removeTrustedSender', value })
  const makeEmail = (id: string, result?: Partial<SpamResult>): EmailBatch => ({
    accountId: 'account',
    data: {
      from: `${id}@example.com`,
      subject: `Subject ${id}`,
      timestamp: 1_000,
      to: [],
      viewed: false,
      ...(result && { spamResult: { ruleIds: [], score: 0, verifiedSenders: [], ...result } }),
    },
    id,
  })
  const suspicious = { ruleIds: ['dmarc-fail', 'display-name-mismatch'], score: 4 }
  const shown = (id: string) => ({ from: `${id}@example.com`, id, subject: `Subject ${id}` })

  describe('needsText', () => {
    test.each([
      ['a raise the score reaches, with phrases saved', makeEmail('a', { score: 4 }), [raise], withPhrases, true],
      ['a raise the score reaches, with none saved', makeEmail('a', { score: 4 }), [raise], spamFilter, false],
      ['a raise the score does not reach', makeEmail('a', { score: 2 }), [raise], withPhrases, false],
      ['any change when it is caught already', makeEmail('a', { score: 5 }), [raise, rule], withPhrases, false],
      ['mail with no recorded result', makeEmail('a'), [raise, rule], withPhrases, false],
      ['one change of two that needs it', makeEmail('a', suspicious), [remove('b.example'), rule], withPhrases, true],
    ])('should answer for %s', (_, email, changes, filter, expected) => {
      expect(needsText(email, changes, filter)).toBe(expected)
    })

    test('should read trusted mail only when removing the sender leaves the answer to a phrase', () => {
      const trusting = { ...withPhrases, trustedSenders: ['example.com'] }
      const lowScore = makeEmail('a', { verifiedSenders: ['a@example.com'] })
      const highScore = makeEmail('b', { score: 5, verifiedSenders: ['b@example.com'] })

      expect(needsText(lowScore, [remove('example.com')], trusting)).toBe(true)
      expect(needsText(highScore, [remove('example.com')], trusting)).toBe(false)
      expect(needsText(lowScore, [raise], trusting)).toBe(false)
    })
  })

  describe('buildChangeImpacts', () => {
    const noReads = new Map<string, boolean>()

    test('should count per change, in request order, the emails it would newly send to Spam', () => {
      const inbox = [
        makeEmail('both-signs', suspicious),
        makeEmail('score-3', { score: 3 }),
        makeEmail('clean', {}),
        makeEmail('caught-anyway', { score: 5 }),
        makeEmail('old'),
      ]

      expect(buildChangeImpacts([rule, raise], inbox, spamFilter, noReads)).toEqual([
        { ...rule, checked: 4, inbox: { count: 1, emails: [shown('both-signs')] }, unknown: 1 },
        { ...raise, checked: 4, inbox: { count: 2, emails: [shown('both-signs'), shown('score-3')] }, unknown: 1 },
      ])
    })

    test('should show at most 5 emails and count them all', () => {
      const inbox = Array.from({ length: 7 }, (_, index) => makeEmail(`e${index}`, { score: 4 }))
      const [{ inbox: impact }] = buildChangeImpacts([raise], inbox, spamFilter, noReads)

      expect(impact.count).toEqual(7)
      expect(impact.emails.map(({ id }) => id)).toEqual(['e0', 'e1', 'e2', 'e3', 'e4'])
    })

    test('should count an email a phrase already catches as not new, and an unread one as unknown', () => {
      const inbox = ['has-phrase', 'no-phrase', 'unread'].map((id) => makeEmail(id, { score: 4 }))
      const reads = new Map([
        ['has-phrase', true],
        ['no-phrase', false],
      ])

      expect(buildChangeImpacts([raise], inbox, withPhrases, reads)).toEqual([
        { ...raise, checked: 2, inbox: { count: 1, emails: [shown('no-phrase')] }, unknown: 1 },
      ])
    })

    test('should count nothing for a level that is not a raise', () => {
      const [impact] = buildChangeImpacts(
        [{ kind: 'raiseSensitivity', value: 'medium' }],
        [makeEmail('a', { score: 4 }), makeEmail('b', { score: 6 })],
        { ...spamFilter, sensitivity: 'high' },
        noReads,
      )

      expect(impact).toEqual(expect.objectContaining({ checked: 2, inbox: { count: 0, emails: [] }, unknown: 0 }))
    })

    describe('removing trusted senders', () => {
      const trusting = { ...spamFilter, trustedSenders: ['example.com', 'pat@example.com', 'other.example'] }
      const pat = makeEmail('pat', { score: 5, verifiedSenders: ['pat@example.com'] })
      const sam = makeEmail('sam', { score: 5, verifiedSenders: ['sam@example.com'] })
      const other = makeEmail('other', { score: 5, verifiedSenders: ['news@other.example'] })
      const inbox = [pat, sam, other]
      const idsFor = (changes: SpamImpactChange[], filter = trusting): string[][] =>
        buildChangeImpacts(changes, inbox, filter, noReads).map((impact) => impact.inbox.emails.map(({ id }) => id))

      test('should remove every requested entry together and count each for its own mail', () => {
        expect(idsFor([remove('example.com'), remove('Pat@Example.com')])).toEqual([['pat', 'sam'], ['pat']])
      })

      test('should count nothing for mail another entry still covers', () => {
        expect(idsFor([remove('pat@example.com')])).toEqual([[]])
      })

      test('should count nothing for an entry that is not on the list', () => {
        expect(idsFor([remove('example.com'), remove('sam@example.com')])).toEqual([['sam'], []])
      })

      // Neither change alone catches this mail, so without this both rows would show nothing for mail they catch
      // together.
      test('should judge other changes as if the requested removals were made', () => {
        const trusted = [makeEmail('a', { score: 4, verifiedSenders: ['a@other.example'] }), other]

        expect(
          buildChangeImpacts([remove('other.example'), raise], trusted, trusting, noReads).map(({ inbox: impact }) =>
            impact.emails.map(({ id }) => id),
          ),
        ).toEqual([['other'], ['a']])
      })

      test('should judge other changes with the sender still trusted when no removal is requested', () => {
        const trusted = [makeEmail('a', { score: 4, verifiedSenders: ['a@other.example'] })]
        const [impact] = buildChangeImpacts([raise], trusted, trusting, noReads)

        expect(impact.inbox.count).toEqual(0)
      })
    })
  })
})
