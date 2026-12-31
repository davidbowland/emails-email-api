import { simpleParser } from 'mailparser'

import vectors from '../spam-body-vectors.json'
import { ParsedMail } from '@types'
import { matchesPhrases } from '@utils/email-phrases'
import { toWords } from '@utils/phrase-matching'

interface RepeatedText {
  repeatChar: string
  repeatCount: number
}

type VectorText = string | RepeatedText | (string | RepeatedText)[]

type ParsedParts = Pick<ParsedMail, 'subject' | 'text' | 'html'>

// A vector string is literal, repeated text, or a list of both to join, as in spam-body.test.ts
const resolveText = (value: VectorText | undefined): string | undefined =>
  Array.isArray(value)
    ? value.map(resolveText).join('')
    : typeof value === 'object'
      ? value.repeatChar.repeat(value.repeatCount)
      : value

// The raw MIME builder from emails-inbound-service's spam-body-vectors.test.ts, so both repos parse the same bytes
const part = (type: string, content: string): string =>
  `--b\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${content}\r\n`

const rawMessage = (subject: string, text?: string, html?: string): Buffer =>
  Buffer.from(
    [
      'From: Pat Sender <sender@example.org>',
      'To: user@example.net',
      `Subject: ${subject}`,
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="b"',
      '',
      text === undefined ? '' : part('text/plain', text),
      html === undefined ? '' : part('text/html', html),
      '--b--',
      '',
    ].join('\r\n'),
    'utf-8',
  )

describe('email-phrases', () => {
  describe('matchesPhrases', () => {
    const phraseWords = [toWords('free money')]

    it.each(vectors.wholeEmail)('vector: $note', ({ expected, html, phrase, subject, text }) => {
      const parsed = {
        html: resolveText(html),
        subject: resolveText(subject),
        text: resolveText(text),
      } as unknown as ParsedParts

      expect(matchesPhrases(parsed, [toWords(phrase)])).toEqual([expected])
    })

    it.each(vectors.wholeEmail)(
      'vector through simpleParser: $note',
      async ({ expected, html, phrase, subject, text }) => {
        const parsed = await simpleParser(
          rawMessage(resolveText(subject) as string, resolveText(text), resolveText(html)),
        )

        expect(matchesPhrases(parsed, [toWords(phrase)])).toEqual([expected])
      },
    )

    it.each([
      ['the text part', { subject: 'Hello', text: 'Get free money now' }],
      ['the HTML part', { html: '<p>Get <b>free</b> money now</p>', subject: 'Hello', text: 'Nothing' }],
      ['the subject', { subject: 'Free money inside', text: 'Nothing' }],
    ])('should match a phrase found only in %s', (_, parsed) => {
      expect(matchesPhrases(parsed as ParsedParts, phraseWords)).toEqual([true])
    })

    it('should not match a phrase spanning the subject and the body', () => {
      expect(matchesPhrases({ subject: 'Claim your free', text: 'money now' } as ParsedParts, phraseWords)).toEqual([
        false,
      ])
    })

    it('should not match a phrase inside a script', () => {
      const parsed = { html: '<script>free money</script><p>safe</p>', subject: 'Hello' } as ParsedParts

      expect(matchesPhrases(parsed, phraseWords)).toEqual([false])
    })

    it('should not match words past character 1,024 of the subject', () => {
      const parsed = { subject: `${'x '.repeat(512)}free money`, text: 'safe' } as ParsedParts

      expect(matchesPhrases(parsed, phraseWords)).toEqual([false])
    })

    it('should answer every phrase in order, duplicates included', () => {
      const parsed = { subject: 'Hello', text: 'Get free money now' } as ParsedParts

      expect(
        matchesPhrases(parsed, [toWords('free money'), toWords('absent'), toWords('free money'), toWords('hello')]),
      ).toEqual([true, false, true, true])
    })

    it('should match nothing in an email with no subject or body', () => {
      expect(matchesPhrases({} as ParsedParts, phraseWords)).toEqual([false])
    })
  })
})
