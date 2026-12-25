import { mentionsBulkFooter, stripBulkFooter } from '@utils/bulk-footer'

describe('bulk-footer', () => {
  const words = (text: string): string => text.replace(/\s+/g, ' ').trim()

  describe('stripBulkFooter', () => {
    const pitch = 'We build custom cedar gazebos at half price.'

    it('should leave text without a footer exactly as it is', () => {
      const text = `Hello,\n\n${pitch}\n  Call the workshop today.\n`

      expect(stripBulkFooter(text)).toEqual(text)
    })

    it.each([
      [
        'a Google Groups footer',
        `${pitch}

--
You received this message because you are subscribed to the Google Groups "Garden Friends" group.
To unsubscribe from this group and stop receiving emails from it, send an email to garden+unsubscribe@example.com.
To view this discussion visit https://groups.google.com/d/msgid/garden/abc%40example.com.
For more options, visit https://groups.google.com/d/optout.`,
      ],
      [
        'a Google Groups footer wrapped mid-sentence',
        `${pitch}\n\nYou received this message because you are subscribed to the Google\nGroups "Garden Friends" group.\nTo unsubscribe from this group, send an email to\ngarden+leave@example.com.`,
      ],
      [
        'a marketing footer in plain text',
        `${pitch}\n\nIf you no longer wish to receive these emails, unsubscribe here.\nExample Garden Company\n12 Sample Street, Springfield\n© 2026 Example Garden Company. All rights reserved.\nPrivacy Policy`,
      ],
      [
        'a marketing footer made of HTML cells',
        `  ${pitch}   Manage your preferences  |  Unsubscribe    Example Garden Company   12 Sample Street  Springfield  `,
      ],
      [
        'a mailing-list footer',
        `${pitch}\n_______________________________________________\nGardeners mailing list\nGardeners@lists.example.org\nhttps://lists.example.org/listinfo/gardeners`,
      ],
    ])('should remove %s and keep the message', (_, text) => {
      expect(words(stripBulkFooter(text)).replace(/[-_ ]+$/, '')).toEqual(pitch)
    })

    it.each([
      `View this email in your browser\n\n${pitch}`,
      `  View in browser   ${pitch}`,
      `View online. ${pitch}`,
      `${pitch} See our privacy policy. `,
      `${pitch} Reply to opt out. `,
    ])('should remove only the sentence of wording that is not always a footer - %p', (text) => {
      expect(words(stripBulkFooter(text))).toEqual(pitch)
    })

    it('should keep a pitch more than 300 characters after footer wording at the top', () => {
      const text = `Unsubscribe\n${'filler '.repeat(50)}\n${pitch}`

      expect(stripBulkFooter(text)).toContain(pitch)
    })

    it('should keep a long gap between two footers', () => {
      const text = `Unsubscribe here.\n${pitch} ${'Cedar lasts. '.repeat(30)}\nUnsubscribe here.`

      expect(stripBulkFooter(text)).toContain(pitch)
    })

    it('should keep a sentence from the body that the footer repeats', () => {
      const text = `Cedar gazebos on sale.\n${'More about wood. '.repeat(5)}\nUnsubscribe from Cedar gazebos on sale.`

      expect(words(stripBulkFooter(text))).toMatch(/^Cedar gazebos on sale\. More/)
    })

    it('should never leave half a word where the removed text ends', () => {
      const stripped = stripBulkFooter(`Unsubscribe ${'abcdefghij '.repeat(60)}`)

      expect(words(stripped)).toMatch(/^(?:abcdefghij ?)+$/)
    })

    it('should leave nothing of a message that is only a footer', () => {
      expect(stripBulkFooter('Unsubscribe | Email preferences\nExample Company, 12 Sample Street').trim()).toEqual('')
    })

    it('should give an empty text back', () => {
      expect(stripBulkFooter('')).toEqual('')
    })

    // Each is 4 MB, about 60 times the most a caller passes. Linear work takes seconds at worst here; quadratic work
    // takes hours, so the test's own timeout is the check.
    it.each([
      ['whitespace', ' '],
      ['line breaks', '\n'],
      ['one unbroken word', 'a'],
      ['sentence ends', '.'],
      ['a repeated footer word', 'unsubscribe '],
      ['an unfinished footer phrase', 'you received this '],
      ['widely spaced footer words', 'view       this       email       in       '],
      ['a repeated weak phrase', 'opt out '],
      ['copyright signs', '© (c) '],
    ])(
      'should finish on a long hostile input of %s',
      (_, unit) => {
        const text = unit.repeat(Math.floor(4_000_000 / unit.length))

        expect(stripBulkFooter(text).length).toBeLessThanOrEqual(text.length)
      },
      30_000,
    )
  })

  describe('mentionsBulkFooter', () => {
    it.each([
      'unsubscribe',
      'click here to UNSUBSCRIBE',
      'un-subscribe',
      'our mailing list',
      'You received this message because',
      'are receiving this email because you',
      'subscribed to the Google Groups',
      'stop receiving emails from it',
      'no longer wish to receive',
      "don't want to receive",
      'Email Preferences',
      'manage your subscription',
      'All rights reserved',
      'Copyright © 2026',
      'view in browser',
      'view this email in your browser',
      'read this newsletter online',
      'privacy policy',
      'opt-out',
      'ｕｎｓｕｂｓｃｒｉｂｅ',
    ])('should be true for %p', (phrase) => {
      expect(mentionsBulkFooter(phrase)).toBe(true)
    })

    it.each([
      'custom cedar gazebos',
      'subscribe to our service',
      'app development',
      'browser extension',
      'read online reviews',
      'private policy',
      'an option for you',
      'you received this prize',
      'rights',
    ])('should be false for %p', (phrase) => {
      expect(mentionsBulkFooter(phrase)).toBe(false)
    })

    it('should give the same answer every time for the same phrase', () => {
      expect([1, 2, 3].map(() => mentionsBulkFooter('please unsubscribe'))).toEqual([true, true, true])
    })
  })
})
