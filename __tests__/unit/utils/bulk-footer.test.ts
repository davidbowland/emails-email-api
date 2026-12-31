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

    // As the HTML-derived text reads: each tag has become a space, so a link leaves two spaces inside its sentence.
    it.each([
      'To stop these emails,  unsubscribe .',
      'If you would rather not get these emails,  unsubscribe .',
      'If you no longer want these emails,  unsubscribe  here.',
      'To stop these emails,  click here .',
      "You're receiving this because you signed up at our store.   Unsubscribe ",
      'If you would like to  unsubscribe , write to us.',
    ])('should remove the whole of a footer sentence with a link in it - %p', (footer) => {
      expect(words(stripBulkFooter(` ${pitch}   ${footer} `)).replace(pitch, '')).not.toMatch(/emails|receiving|would/)
      expect(stripBulkFooter(` ${pitch}   ${footer} `)).toContain(pitch)
    })

    it.each([
      'To be removed from our list, click here.',
      'If you wish to be removed from future mailings, reply REMOVE.',
      'Click here to remove yourself from this list.',
      'You are receiving this email at owner@example.net because you opted in.',
      'Click here to stop receiving mail from us.',
      'To leave this group, visit the link below.',
      'You are subscribed as owner@example.net.',
      'You are on our email list.',
      'Manage email notifications.',
      'We sent this because you are a member.',
      'If you are having trouble viewing this email, click here.',
      'View this email as a web page.',
      'See the web version.',
      'Ask to be taken off our list.',
      'Take me off this list.',
      'This email was intended for owner@example.net.',
      'If you would prefer not to receive emails like this, tell us.',
      'Cancel your subscription.',
      'Update your profile.',
      'Our mailing address is: 12 Sample Street.',
      'Forward to a friend.',
      'Add news@example.com to your address book.',
    ])('should remove an ordinary footer line - %p', (footer) => {
      expect(words(stripBulkFooter(`${pitch} ${footer}`))).toEqual(pitch)
      expect(mentionsBulkFooter(footer)).toBe(true)
    })

    it('should remove a footer question and the link that follows it', () => {
      const text = `Having trouble viewing this email?  View it in your browser  ${pitch}`

      expect(words(stripBulkFooter(text))).toEqual(pitch)
    })

    it('should keep a pitch without a period that sits in its own block before a link', () => {
      expect(words(stripBulkFooter(' Custom cedar gazebos at half price  Unsubscribe '))).toEqual(
        'Custom cedar gazebos at half price',
      )
    })

    it.each([
      ['Your email settings are out of date.', 'Verify your password at the portal.'],
      ['You are receiving this message because your mailbox is full.', 'Verify your password today.'],
      ['Update your subscription now.', 'Confirm your card at our portal.'],
      ['Copyright 2026 notice.', 'Your site infringes our images, so pay the settlement.'],
      ['This email was sent to owner@example.net.', 'Your parcel is held until you pay a fee.'],
    ])('should keep the scam that follows %p', (opening, scam) => {
      expect(words(stripBulkFooter(`${opening} ${scam}`))).toEqual(scam)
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

    it.each([
      ['a link above it', `Unsubscribe | View in browser\n\n${pitch}`],
      ['a link above it in its own HTML block', `  Unsubscribe   ${pitch}  `],
      ['a short name and a link above it', `Acme News\nUnsubscribe\n${pitch}`],
      ['links above and below it', `Unsubscribe\n${pitch}\nUnsubscribe\nExample Company, 12 Sample Street`],
    ])('should keep a short pitch with %s', (_, text) => {
      const stripped = stripBulkFooter(text)

      expect(stripped).toContain(pitch)
      expect(stripped).not.toMatch(/unsubscribe|sample street/i)
    })

    it('should remove the address after a footer that follows a message', () => {
      const text = `${pitch}\nUnsubscribe | Email preferences\nExample Company, 12 Sample Street`

      expect(words(stripBulkFooter(text))).toEqual(pitch)
    })

    it('should leave no footer wording of a message that is only a footer', () => {
      const text = 'Unsubscribe | Email preferences\nExample Company, 12 Sample Street'

      expect(words(stripBulkFooter(text))).toEqual('Example Company, 12 Sample Street')
    })

    it('should give an empty text back', () => {
      expect(stripBulkFooter('')).toEqual('')
    })

    // Each is 400 KB, about 6 times the most a caller passes. Linear work takes a few seconds at worst here, even on a
    // slow machine; the test's own timeout is the check for quadratic work.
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
      ['unfinished sentences', 'opt out to  '],
    ])(
      'should finish on a long hostile input of %s',
      (_, unit) => {
        const text = unit.repeat(Math.floor(400_000 / unit.length))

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
      'to stop these emails',
      'rather not get these emails',
      "you're receiving this because you signed up",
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
      'get our service',
      'email marketing',
      'remove bad reviews from your site',
      'top of the list',
      'leave this market',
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
