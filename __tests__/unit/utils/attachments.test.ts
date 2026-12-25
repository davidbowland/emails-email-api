import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { join } from 'path'

import { attachment, attachmentId } from '../__mocks__'
import vectors from '../attachment-id-vectors.json'
import { getAttachmentId, getStoredAttachmentId } from '@utils/attachments'

interface AttachmentIdVector {
  checksum: string
  cid?: string
  id: string
  name: string
}

describe('attachments', () => {
  describe('getAttachmentId', () => {
    // emails-inbound-service keeps an identical copy of attachment-id-vectors.json and pins the same hash, so both copies
    // of the rule are tested against the same cases. Change both copies together and update both hashes.
    it('should match the hash pinned in both repos', () => {
      const file = readFileSync(join(__dirname, '../attachment-id-vectors.json'))

      expect(createHash('sha256').update(file).digest('hex')).toEqual(
        '18f9703b9f22fd3bbed2a6619e6a92abedb5864d6978604882d67205a2d47168',
      )
    })

    it.each(vectors as AttachmentIdVector[])('vector: $name', ({ checksum, cid, id }) => {
      expect(getAttachmentId({ checksum, cid })).toEqual(id)
    })
  })

  describe('getStoredAttachmentId', () => {
    const rawId = 'images/logo@example.com'
    const digest = '7ee8919ef96b96265ab78da95431e160645406a981b51c37681f7cb3b06ac607'
    const attachments = [attachment, { ...attachment, id: rawId }]

    it('should return the raw id of older mail when asked for its digest', () => {
      expect(getStoredAttachmentId(digest, attachments)).toEqual(rawId)
    })

    it('should return the digest when the digest is stored', () => {
      expect(getStoredAttachmentId(digest, [{ ...attachment, id: digest }])).toEqual(digest)
    })

    it('should return a stored safe id unchanged', () => {
      expect(getStoredAttachmentId(attachmentId, attachments)).toEqual(attachmentId)
    })

    it('should return the requested id when it is not stored', () => {
      expect(getStoredAttachmentId('unlisted@example.com', attachments)).toEqual('unlisted@example.com')
    })

    it('should return the requested id when the email has no attachments', () => {
      expect(getStoredAttachmentId(digest, undefined)).toEqual(digest)
    })
  })
})
