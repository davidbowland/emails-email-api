import { getReceivedById } from '../../../services/dynamodb'
import { getSignedS3Url } from '../../../services/s3'
import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from '../../../types'
import { getStoredAttachmentId } from '../../../utils/attachments'
import { validateUsernameInEvent } from '../../../utils/events'
import { log, redactEvent } from '../../../utils/logging'
import status from '../../../utils/status'

export const getAttachmentHandler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2<any>> => {
  log('Received event', redactEvent(event))
  try {
    const accountId = event.pathParameters?.accountId as string
    const attachmentId = event.pathParameters?.attachmentId as string
    const emailId = event.pathParameters?.emailId as string
    if (!validateUsernameInEvent(event, accountId)) {
      return status.FORBIDDEN
    }

    try {
      const { attachments } = await getReceivedById(accountId, emailId)
      try {
        const storedId = getStoredAttachmentId(attachmentId, attachments)
        const url = await getSignedS3Url(`received/${accountId}/${emailId}/${storedId}`)
        return {
          ...status.OK,
          body: JSON.stringify({ url }),
        }
      } catch (error) {
        log(error)
        return status.INTERNAL_SERVER_ERROR
      }
    } catch {
      return status.NOT_FOUND
    }
  } catch (error) {
    log(error)
    return status.INTERNAL_SERVER_ERROR
  }
}
