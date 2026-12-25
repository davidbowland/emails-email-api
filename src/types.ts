// These re-exports must be `export type`: this module now also exports runtime constants, so it is
// emitted as a real module rather than erased, and `aws-lambda` is a types-only package with nothing
// to require at runtime.
export type * from 'aws-lambda'
export type { AxiosResponse } from 'axios'
export type { ParsedMail } from 'mailparser'
export type { Operation as PatchOperation } from 'fast-json-patch'
export type { PushSubscription } from 'web-push'

export interface StringObject {
  [key: string]: string
}

// Attachments

export interface AttachmentCommon {
  checksum: string
  cid?: string
  content: Buffer | { data: number[]; type: string }
  contentDisposition: string
  contentId?: string
  contentType: string
  filename?: string
  headerLines: Record<string, string>
  headers: StringObject
  related?: boolean
  size: number
  type: 'attachment'
}

export interface AttachmentContents {
  body: Buffer
  metadata?: Record<string, string>
}

// Accounts

export type NotificationPreview = 'sender-and-subject' | 'sender-only' | 'none'

export const NOTIFICATION_PREVIEWS: NotificationPreview[] = ['sender-and-subject', 'sender-only', 'none']

export const DEFAULT_NOTIFICATION_PREVIEW: NotificationPreview = 'sender-and-subject'

export type SpamSensitivity = 'low' | 'medium' | 'high'

export interface SpamFilter {
  blockPhrases: string[]
  // Sends mail that shows both suspicious-sender signs to Spam. Absent (every account saved before it) means off.
  blockSuspiciousSenders?: boolean
  sensitivity: SpamSensitivity
  trustedSenders: string[]
}

export interface Account {
  bounceSenders: string[]
  forwardTargets: string[]
  name: string
  notificationPreview: NotificationPreview
  spamFilter: SpamFilter
}

export interface AccountBatch {
  data: Account
  id: string
}

// Emails

export interface EmailAttachment {
  filename: string
  id: string
  size: number
  type: string
}

export type EmailFolder = 'inbox' | 'spam'

// Why a message was filed where it was, recorded by emails-inbound-service when it arrived. Nothing the sender writes
// can set it: only the API-key PUT stores it, and PATCH cannot change it.
export interface SpamResult {
  ruleIds: string[] // ids of the content signals that fired, recorded even for trusted mail
  score: number // their weighted total
  sesFail?: true // SES failed the message for spam or a virus
  verifiedSenders: string[] // sender addresses that SPF or DMARC verified; never logged
}

export interface Email {
  attachments?: EmailAttachment[]
  bcc?: string[]
  bounced?: boolean
  cc?: string[]
  // Absent on every email stored before the spam filter existed; absent reads as 'inbox'.
  folder?: EmailFolder
  from: string
  // Absent on every email stored before results were recorded.
  spamResult?: SpamResult
  subject: string
  timestamp: number
  to: string[]
  viewed: boolean
}

export interface EmailAddress {
  address: string
  name: string
}

export interface EmailAddressParsed {
  html: string
  text: string
  value: EmailAddress[]
}

export interface EmailAddressReplyTo {
  display: string
  value: {
    address: string
    group?: string[]
    name: string
  }[]
}

export interface EmailBatch {
  accountId: string
  data: Email
  id: string
}

export interface EmailHeaders {
  [key: string]: string
}

export interface EmailContents {
  attachments?: EmailAttachment[]
  bccAddress?: EmailAddressParsed
  bodyHtml: string
  bodyText: string
  ccAddress?: EmailAddressParsed
  date?: string
  fromAddress: EmailAddressParsed
  headers: EmailHeaders
  id: string
  inReplyTo?: string
  references: string[]
  replyToAddress: EmailAddressReplyTo
  subject?: string
  toAddress?: EmailAddressParsed
}

export interface EmailOutbound {
  attachments?: AttachmentCommon[]
  bcc?: EmailAddress[]
  cc?: EmailAddress[]
  from: EmailAddress
  headers?: StringObject
  html: string
  inReplyTo?: string
  references?: string[]
  replyTo: EmailAddress
  sender: EmailAddress
  subject: string
  text: string
  to: EmailAddress[]
}

// Spam suggestions

// Every kind only ever tightens the filter: a suggestion derived from a hostile email must not be
// able to loosen it.
export type SpamSuggestionKind =
  'addBlockPhrase' | 'blockSuspiciousSenders' | 'removeTrustedSender' | 'raiseSensitivity'

// How far a suggestion reaches, mildest first: targeted rarely catches wanted mail, aggressive catches the most.
export type SpamSuggestionLevel = 'targeted' | 'broader' | 'aggressive'

export interface SpamSuggestion {
  id: string
  kind: SpamSuggestionKind
  level: SpamSuggestionLevel
  reason: string
  value: string
}

// Why the message was where it was, judged by the current settings. Facts only: the UI owns the words.
// caughtNow: the current settings already send it to Spam. trusted: a trusted sender let it through.
export type SpamExplanationOutcome = 'belowThreshold' | 'trusted' | 'caughtNow'

export interface SpamExplanation {
  outcome: SpamExplanationOutcome
  removalIsEnough?: boolean // only when trusted: whether the filter would catch it with its trusted entries removed
  sensitivity: SpamSensitivity
  signals: string[] // SpamResult.ruleIds, after 'ses-fail' when SES failed the message
}

export interface SpamSuggestionsResponse {
  explanation?: SpamExplanation // absent when no result was recorded for the email
  suggestions: SpamSuggestion[]
}

// Spam impact

export interface SpamFolderCounts {
  inbox: number
  spam: number
}

// One email read successfully, with one match flag per request phrase
export interface SpamEmailImpactResult {
  email: EmailBatch
  matches: boolean[]
}

// A setting to try on recent Inbox mail. The values are those a suggestion of the same kind carries.
export type SpamImpactChange =
  | { kind: 'blockSuspiciousSenders'; value: 'on' }
  | { kind: 'raiseSensitivity'; value: 'medium' | 'high' }
  | { kind: 'removeTrustedSender'; value: string }

export interface SpamImpactRequest {
  changes?: SpamImpactChange[] // 1 to 12, when present
  excludeEmailId?: string // an email to leave out, such as the one just moved to Spam
  phrases: string[] // empty only when changes is present
}

export interface SpamImpactEmail {
  from: string // Email.from, sanitized, cut to 200 characters
  id: string
  subject: string // Email.subject, sanitized, cut to 200 characters
}

export interface SpamFolderImpact {
  count: number // every match among the emails checked
  emails: SpamImpactEmail[] // the newest SPAM_IMPACT_EMAILS_SHOWN (5) matches
}

export interface SpamPhraseImpact {
  inbox: SpamFolderImpact
  phrase: string // echoed exactly as sent
  spam: SpamFolderImpact
}

// checked + unknown is the number of Inbox emails considered: the newest 100, or fewer when there are fewer.
export type SpamChangeImpact = SpamImpactChange & {
  checked: number // emails with an answer
  inbox: SpamFolderImpact // the emails this change would have sent to Spam
  unknown: number // emails with no recorded result, or whose text was needed and could not be read
}

export interface SpamCheckedCount {
  checked: number // emails read successfully in time
  total: number // emails in the folder, not counting excludeEmailId or an email whose raw file is missing
}

export interface SpamImpactResponse {
  changes?: SpamChangeImpact[] // one per requested change, same order; absent when none was requested
  // checked and inboxIncomplete describe the phrase check only.
  checked: { inbox: SpamCheckedCount; spam: SpamCheckedCount }
  // true when a read failed or the deadline cut reads short, so inbox.checked < the smaller of inbox.total and 100.
  // An email whose raw file is missing has nothing to check, so it is left out of total and never sets this.
  inboxIncomplete: boolean
  phrases: SpamPhraseImpact[] // one per request phrase, same order
}

// Per-folder counts for buildImpactResponse. totals counts every candidate email; missing counts reads that found no
// raw file, failed counts reads that went wrong (timeouts, parse errors, other S3 errors) and notAttempted counts
// emails the deadline left unread.
export interface SpamImpactCounts {
  failed: SpamFolderCounts
  missing: SpamFolderCounts
  notAttempted: SpamFolderCounts
  totals: SpamFolderCounts
}

// Injected into createPostSpamImpactHandler. createAbortSignal makes the signal that limits the email list's pages
// and each email read, given the milliseconds allowed.
export interface SpamImpactDependencies {
  clock: () => number
  createAbortSignal: (ms: number) => AbortSignal
}

// Push

// The push carries facts, not sentences: the service worker assembles the English. These three
// fields are the only ones ever sent to a browser.
export interface PushPayload {
  emailId: string
  senderLabel?: string
  subject?: string
}

// Bounces

export interface BounceOutbound {
  messageId: string
  recipients: string[]
  bounceSender: string
  bounceType?: BounceType
}

export type BounceType =
  'ContentRejected' | 'DoesNotExist' | 'ExceededQuota' | 'MessageTooLarge' | 'TemporaryFailure' | 'Undefined'

// Queue API

export interface QueueResponse {
  messageId: string
}

// Signed URLs

export interface PostSignedUrl {
  fields: StringObject
  url: string
}
