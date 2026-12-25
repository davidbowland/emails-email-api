import { createHash } from 'crypto'

import { AttachmentCommon, EmailAttachment } from '../types'

// An attachment id is one S3 key segment and one URL path segment. The sender chooses the cid, so one that would break
// either is replaced by its digest.
const toSafeId = (cid: string): string =>
  /[/%]/.test(cid) || cid === '.' || cid === '..' ? createHash('sha256').update(cid).digest('hex') : cid

// emails-inbound-service names the S3 objects with its own copy of this rule, getAttachmentId in
// src/utils/attachments.ts. Change both together, along with attachment-id-vectors.json.
export const getAttachmentId = ({ checksum, cid }: Pick<AttachmentCommon, 'checksum' | 'cid'>): string =>
  cid?.trim() ? toSafeId(cid) : checksum

// Older mail is stored under the raw cid, in both its record and its S3 key, but is listed with the id from the rule
export const getStoredAttachmentId = (attachmentId: string, attachments?: EmailAttachment[]): string =>
  attachments?.find(({ id }) => toSafeId(id) === attachmentId)?.id ?? attachmentId
