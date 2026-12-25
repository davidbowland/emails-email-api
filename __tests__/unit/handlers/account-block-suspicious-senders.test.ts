import { account, accountId } from '../__mocks__'
import patchEventJson from '@events/patch-account-spam-filter.json'
import putEventJson from '@events/put-account.json'
import { patchAccountHandler } from '@handlers/patch-account'
import { putAccountHandler } from '@handlers/put-account'
import * as dynamodb from '@services/dynamodb'
import { Account, APIGatewayProxyEventV2 } from '@types'
import * as events from '@utils/events'

// The two account writes with the real validation, since the setting depends on both halves: what the handler passes as
// stored, and what formatAccount does with it.
jest.mock('@services/dynamodb')
jest.mock('@utils/events', () => ({
  ...jest.requireActual('@utils/events'),
  validateUsernameInEvent: jest.fn(),
}))
jest.mock('@utils/logging')

describe('account blockSuspiciousSenders', () => {
  const { spamFilter } = account
  const withSetting = (blockSuspiciousSenders: boolean): Account => ({
    ...account,
    spamFilter: { ...spamFilter, blockSuspiciousSenders },
  })
  const put = (body: unknown) =>
    putAccountHandler({ ...putEventJson, body: JSON.stringify(body) } as unknown as APIGatewayProxyEventV2)
  const patch = (operations: unknown[]) =>
    patchAccountHandler({ ...patchEventJson, body: JSON.stringify(operations) } as unknown as APIGatewayProxyEventV2)

  beforeAll(() => {
    jest.mocked(dynamodb).getAccountById.mockResolvedValue(withSetting(true))
    jest.mocked(events).validateUsernameInEvent.mockReturnValue(true)
  })

  describe('putAccountHandler', () => {
    test('expect the stored setting kept when the body lacks it', async () => {
      const result = await put({ ...account, spamFilter: { ...spamFilter, sensitivity: 'high' } })

      expect(JSON.parse(result.body).spamFilter).toEqual({
        ...spamFilter,
        blockSuspiciousSenders: true,
        sensitivity: 'high',
      })
      expect(dynamodb.setAccountById).toHaveBeenCalledWith(accountId, JSON.parse(result.body))
    })

    test('expect an explicit false to turn it off', async () => {
      await put(withSetting(false))

      expect(dynamodb.setAccountById).toHaveBeenCalledWith(accountId, withSetting(false))
    })

    test('expect an account that never set it stored without it', async () => {
      jest.mocked(dynamodb).getAccountById.mockResolvedValueOnce(account)
      const result = await put(account)

      expect(JSON.parse(result.body).spamFilter).not.toHaveProperty('blockSuspiciousSenders')
    })

    test('expect BAD_REQUEST and nothing stored for a value that is not a boolean', async () => {
      const result = await put({ ...account, spamFilter: { ...spamFilter, blockSuspiciousSenders: 'on' } })

      expect(result.statusCode).toEqual(400)
      expect(dynamodb.setAccountById).not.toHaveBeenCalled()
    })
  })

  describe('patchAccountHandler', () => {
    const path = '/spamFilter/blockSuspiciousSenders'

    test('expect it added', async () => {
      jest.mocked(dynamodb).getAccountById.mockResolvedValueOnce(account)
      await patch([{ op: 'add', path, value: true }])

      expect(dynamodb.setAccountById).toHaveBeenCalledWith(accountId, withSetting(true))
    })

    test('expect it replaced', async () => {
      await patch([{ op: 'replace', path, value: false }])

      expect(dynamodb.setAccountById).toHaveBeenCalledWith(accountId, withSetting(false))
    })

    test('expect it removed', async () => {
      await patch([{ op: 'remove', path }])

      expect(jest.mocked(dynamodb).setAccountById.mock.calls[0][1].spamFilter).not.toHaveProperty(
        'blockSuspiciousSenders',
      )
    })

    test('expect BAD_REQUEST and nothing stored for a value that is not a boolean', async () => {
      const result = await patch([{ op: 'add', path, value: null }])

      expect(result.statusCode).toEqual(400)
      expect(dynamodb.setAccountById).not.toHaveBeenCalled()
    })
  })
})
