# Lambda Emails API

Lambdas for emails API, which is the back-end for emails-ui.

## Setup

The `developer` role is required to deploy this project.

### Node / NPM

1. [Node](https://nodejs.org/en/)
1. [NPM](https://www.npmjs.com/)

### AWS Credentials

To run locally, [AWS CLI](https://aws.amazon.com/cli/) is required in order to assume a role with permission to update resources. Install AWS CLI with:

```brew
brew install awscli
```

If file `~/.aws/credentials` does not exist, create it and add a default profile:

```toml
[default]
aws_access_key_id=<YOUR_ACCESS_KEY_ID>
aws_secret_access_key=<YOUR_SECRET_ACCESS_KEY>
region=us-east-1
```

If necessary, generate a [new access key ID and secret access key](https://docs.aws.amazon.com/general/latest/gr/aws-sec-cred-types.html#access-keys-and-secret-access-keys).

Add a `developer` profile to the same credentials file:

```toml
[developer]
role_arn=arn:aws:iam::<account number>:role/developer
source_profile=default
mfa_serial=<YOUR_MFA_ARN>
region=us-east-1
```

If necessary, retrieve the ARN of the primary MFA device attached to the default profile:

```bash
aws iam list-mfa-devices --query 'MFADevices[].SerialNumber' --output text
```

## Developing Locally

### Unit Tests

[Jest](https://jestjs.io/) tests are run automatically on commit and push. If the test coverage threshold is not met, the push will fail. See `jest.config.ts` for coverage threshold.

Manually run tests with:

```bash
npm run test
```

### Prettier / Linter

Both [Prettier](https://prettier.io/) and [ESLint](https://eslint.org/) are executed on commit. Manually prettify and lint code with:

```bash
npm run lint
```

### Deploying to Production

When a pull request is merged into `master`, GitHub Actions (`.github/workflows/pipeline.yaml`) builds the Lambda functions with `sam build` (esbuild), packages them with `sam package`, and deploys with `sam deploy`.

In extreme cases, lambdas can be built and deployed locally with:

```bash
npm run deploy
```

Deploy this API before `emails-inbound-service`, and `emails-inbound-service` before `emails-ui`: the inbound service stores each email's `folder` and reads the account's `spamFilter` through this API, and the UI calls the folder and spam filter routes below. The inbound service also stores attachments under the ids described in [Received attachment ids](#received-attachment-ids), and one with a replaced id cannot be downloaded until this API is live.

## Infrastructure

Infrastructure specific to this API lives in this repo's `template.yaml`. Infrastructure shared across the `emails` project (Cognito, IAM, DNS) lives in the separate `emails-infrastructure` repo.

### Received attachment ids

A received attachment's id is a segment of both its S3 key and its download URL. It is the `Content-ID`, except that a missing or blank one becomes the checksum, and one that contains `/` or `%`, is `.` or `..`, or is longer than 255 bytes, becomes its SHA-256 in hex. The rule is `getAttachmentId` in `src/utils/attachments.ts`, and `emails-inbound-service` has its own copy, which names the S3 objects. Both repos hold the same `__tests__/unit/attachment-id-vectors.json`, and each repo's tests check its hash. Change both copies of the code, the vectors and both hashes together.

Mail stored before this rule keeps the raw `Content-ID` in its record and S3 key, so the download route looks up the stored id that matches the requested one.

### Spam folder and spam filter

- **Folder.** A received email carries `folder` (`inbox` or `spam`); an email stored before the field existed has none and reads as `inbox`. `GET /v1/accounts/{accountId}/emails/received?folder=spam` lists one folder (default `inbox`; any other value is 400). `PATCH` on a received email may `replace` `/folder` with `inbox` or `spam` (other values are 400, other ops on `/folder` are 403), alongside the existing `/viewed`.
- **Recorded result.** A received email may carry `spamResult: { ruleIds, score, sesFail?, verifiedSenders }`, which `emails-inbound-service` records when the message arrives: the signals that fired, their total, whether SES failed the message, and the sender addresses SPF or DMARC verified. Only the API-key `PUT` can store it, so neither the sender nor a browser can change it. A malformed one is left out rather than refused, because refusing the request would lose the mail. Older email has none. `src/utils/spam-result.ts` reads it, and `wouldGoToSpam` there repeats the inbound filter's decision for any settings.
- **Spam filter.** An account carries `spamFilter: { blockPhrases, sensitivity, trustedSenders, blockSuspiciousSenders? }`, defaulting to `{ blockPhrases: [], sensitivity: 'medium', trustedSenders: [] }` for accounts stored before it existed. `PATCH` may change `/spamFilter` as a whole or by member, but may not remove it; `move` and `copy` are refused on every path. A `PUT` without `spamFilter` keeps the stored one. `blockSuspiciousSenders` is an opt-in rule, off when absent or false, that sends mail with both the `dmarc-fail` and `display-name-mismatch` signals to Spam. A `PUT` whose `spamFilter` lacks it keeps the stored value, so a client that predates it cannot turn it off; send an explicit `false`, or `remove` it with `PATCH`. Every save is validated: `blockSuspiciousSenders`, when present, is a boolean; `sensitivity` is `low`, `medium` or `high`; each list has at most 100 entries of at most 100 characters; a block phrase needs a letter or digit; a trusted sender is an address, an `@domain` or a domain, and every domain needs a dot.

### Spam rule suggestions

`POST /v1/accounts/{accountId}/emails/received/{emailId}/spam-suggestions` (HTTP API, Cognito only — there is no `x-api-key` route, because the internal domain skips the ownership check) asks a model for stricter spam filter settings based on one received email. The UI calls it after a message is moved to Spam. It returns `{ suggestions: [{ id, kind, level, value, reason }], explanation? }` and never saves anything; accepted suggestions go through the normal validated account update.

| Status | When                                                                     |
| ------ | ------------------------------------------------------------------------ |
| 200    | Suggestions, possibly an empty list                                      |
| 403    | The caller does not own `accountId`                                      |
| 404    | The email or account does not exist                                      |
| 429    | The account has used its daily limit (`SPAM_SUGGESTION_DAILY_LIMIT`, 20) |
| 500    | Any other failure                                                        |
| 503    | Bedrock is denied (kill switch), throttling, unavailable or timed out    |

- **Explanation.** When the email has a recorded result, the response has `explanation: { outcome, removalIsEnough?, sensitivity, signals }`. `outcome` is `caughtNow` (the current settings, block phrases included, already send it to Spam), `trusted` (a trusted sender covers a verified address) or `belowThreshold`. `removalIsEnough`, sent only for `trusted`, says whether the filter would catch the email with those trusted entries removed and nothing else changed. `sensitivity` is the current setting. `signals` are the recorded rule ids, after `ses-fail` when SES failed the message. It carries facts only; the UI writes the words. The result is read from the email's DynamoDB record, never from its headers or text, so a sender cannot fake it.
- **Who decides settings.** With a recorded result, the server decides every suggestion that is not a phrase, even when the model's answer is malformed. The model is asked for phrases only, sees only the current block phrases, and any other kind it returns is dropped.
  - `removeTrustedSender` for each trusted entry that covers a verified address, but only when removing them would have caught the message or another suggestion is offered beside it. Not offered for mail SES failed, which trusted senders do not let through.
  - `raiseSensitivity` to the lowest level above the current one that the score reaches, unless the message is already caught. If a trusted sender let the message through, this is judged as if that entry were removed.
  - `blockSuspiciousSenders` (value `on`, `targeted`) when both signals fired, the rule is off and sensitivity is not High, where the two signals are already enough. Not offered for mail SES failed.
  - Without a recorded result (older mail), the model suggests phrases, removals and raises itself, there is no `explanation`, and `blockSuspiciousSenders` is never offered.
- **No footers.** `src/utils/bulk-footer.ts` removes bulk-mail footers (unsubscribe lines, mailing-list and Google Groups notices, email preferences, copyright lines and the like) from the body before the model reads it, with up to 300 characters after the last one, such as an address. When less than 20 characters of message come before footer wording, as with an unsubscribe link at the top, only its own sentence is removed. Wording that also appears outside footers, such as "view in browser", "privacy policy", "opt out" or "email settings", removes only its own sentence. A sentence with a link in it counts as one sentence. A suggested phrase with footer wording is dropped wherever it appears in the email. A phrase that is in both the footer and the message is allowed if it has no footer wording. The patterns are English; the prompt asks the same for every language.
- **Stricter only.** The only kinds are `addBlockPhrase`, `removeTrustedSender`, `raiseSensitivity` and `blockSuspiciousSenders`. The email is untrusted and may try to steer the model, so `src/utils/spam-suggestions.ts` re-validates everything the model returns: unknown kinds are dropped, every entry must pass the same rules as an account save, sensitivity must go up, duplicates are dropped and at most 12 are returned. The rest of the checks are below.
- **Levels.** Every suggestion has a `level`: `targeted` (a distinctive phrase that rarely catches wanted mail), `broader` (a shorter phrase naming what the spam sells or impersonates) or `aggressive` (a single risky word, or the like). The model sets the level of a block phrase (trimmed and lowercased), and a phrase with a missing or unknown level is dropped. A single word the model calls `targeted` is moved to `broader`. The server sets the rest: removing a trusted sender and `blockSuspiciousSenders` are `targeted`, raising sensitivity to Medium is `broader` and to High is `aggressive`. Every other kind is placed before phrases, so the per-level cap never crowds them out. At most 5 suggestions share a level, except that the changes the server decides from a recorded result (up to 10 removals, the rule and a raise) are never cut, since one may be needed for another to work. Past 12, the last phrase of the largest level is dropped, one at a time, from the most aggressive level first on a tie, so no level is cut just for coming last; another kind is never dropped while a phrase is left. The response is sorted targeted, broader, aggressive; within a level, the other kinds come first, then phrases, each in the order they were given.
- **What the model reads.** The body is up to 12,000 characters (`MAX_BODY_LENGTH`), taken from the HTML-derived text (`getHtmlText` in `src/utils/spam-body.ts`, which skips inlined images so they cannot use up the 64 KB it reads) when there is any and from the text part otherwise. This matches what the viewer shows, so a stub text part no longer hides an HTML pitch. A cut inside a word drops that partial word. The body, subject, From and Reply-To go through `sanitizeEmailText` (`src/utils/email-text.ts`), which deletes invisible format characters (zero-width, bidi and tag characters) and replaces other control characters with a space. Before the cut, `compactForModel` turns every run of whitespace in the body and subject into one space and drops every token that holds 40 or more base64 characters in a row (inline images, `data:` URIs, long tracking tokens), so the 12,000 characters go to words.
- **Grounded in this email.**
  - A block phrase must match both the raw text and the text the model read, in the subject or the body, because the inbound filter reads the raw email. The raw text is capped only as the filter caps it (1,024 characters of subject, 65,536 of body), not at 12,000. This also rejects a phrase whose words sit next to each other only because compacting dropped a token between them. Phrases under 3 characters (spaces not counted) are dropped, and so is a phrase that is a single everyday word such as "you", "the", "email", "www" or "unsubscribe".
  - A removed trusted sender must already be in the account's list and must match a verified address in the recorded result or, without a result, an address in the email's From or Return-Path headers, using the inbound filter's sender rules (`src/utils/sender-rules.ts`). Without a result, a forged From can still name a trusted sender, because no authentication results are read here.
  - A reason that contains a link, a domain, an address, a phone number or markup is replaced with a fixed sentence for its kind, so the model cannot put a contact in front of the owner. A false positive only swaps in the fixed sentence.
- **Bedrock.** Calls go through `src/services/bedrock.ts` (Converse, `maxTokens` 1536, no thinking, a 20-second timeout per attempt and at most 2 attempts) with the model in `BEDROCK_MODEL_ID` (default Haiku 4.5, `us.anthropic.claude-haiku-4-5-20251001-v1:0`). The role may invoke any foundation model or inference profile, so the model can be changed through the environment variable alone. Logs carry the account id, message id, model id, token usage and suggestion count — never prompt or response text.
- **Kill switch.** The function's role attaches the fleet's `kill-switch-bedrock-${Environment}` managed policy. Flipping it makes every call fail with `AccessDeniedException`, which the endpoint answers with 503; the policy is the only spend cap on Bedrock.
- **Quota table.** `SpamSuggestionUsageTable` (`emails-email-api-spam-suggestion-usage[-test]`) holds one item per account per UTC day (`Account`, `Day`). A conditional `UpdateItem` increments `Count` only while it is under the limit, so concurrent calls cannot overshoot, and the counter never lives in the account item, so saving the account cannot reset it. DynamoDB TTL on `Expires` removes each item two days later. A request that fails with a 500 or 503 after it was counted gives its use back. The route is also throttled at a burst of 5 and 1 request per second.

### Spam impact check

`POST /v1/accounts/{accountId}/spam-impact` shows which recent emails some block phrases would match, and which Inbox emails a settings change would have sent to Spam, so the owner can judge a change before saving it. The UI calls it from the spam suggestions dialog and from Settings. It reads mail and returns counts and a few examples; it never saves or changes anything.

Request body: `{ phrases: string[], changes?: { kind, value }[], excludeEmailId?: string }`.

- `phrases` has 1 to 100 entries, or none when `changes` is present. Each entry passes the same rules as a block phrase on account save (at most 100 characters, at least one letter or digit after NFKC).
- `changes`, if present, has 1 to 12 entries: `raiseSensitivity` (`medium` or `high`), `blockSuspiciousSenders` (`on`) or `removeTrustedSender` (a string of 1 to 100 characters).
- `excludeEmailId`, if present, is a string of 1 to 256 characters. The UI sends the email it just moved to Spam, so the check leaves it out.

Response body:

```
{
  checked: { inbox: { checked, total }, spam: { checked, total } },
  inboxIncomplete: boolean,
  phrases: [{ phrase, inbox: { count, emails }, spam: { count, emails } }],
  changes?: [{ kind, value, checked, unknown, inbox: { count, emails } }]
}
```

- The top-level `checked` and `inboxIncomplete` describe the phrase check only. Without phrases, nothing is `checked` there and `inboxIncomplete` is false.
- `checked` counts the emails read in time. `total` counts the emails in the folder, not counting `excludeEmailId` or any email whose raw file no longer exists in S3. Such an email has nothing to check, so it is left out of both counts.
- `inboxIncomplete` is true when a read failed (a timeout, a parse error or any S3 error other than a missing file, including AccessDenied) or the deadline cut the reads short, so `inbox.checked` is below the smaller of `inbox.total` and 100. A missing raw file never sets it.
- `phrases` has one entry per request phrase, in the same order, with `phrase` echoed as sent. `count` is every match among the emails checked. `emails` holds the newest 5 matches as `{ id, from, subject }`, with `from` and `subject` sanitized and cut to 200 characters.
- `changes` is there only when the request has it, one entry per change in the same order. It covers the newest 100 Inbox emails and counts each one the change would send to Spam that the current filter does not, judged from the email's recorded result. `checked` is the emails with an answer. `unknown` is the emails with no recorded result, or whose text was needed and could not be read. All `removeTrustedSender` entries in a request count as removed together, and each counts only the emails its own entry covers; the other kinds are counted as if those removals were already made, since no other change can catch mail from a trusted sender.

| Status                          | When                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| 200                             | The check ran. After failed reads or a passed deadline, `checked` is lower than expected |
| 400                             | The body is not a valid request                                                          |
| 403                             | The caller does not own `accountId`                                                      |
| 404                             | `changes` is present and the account does not exist                                      |
| 503 `{ code: 'CHECK_TIMEOUT' }` | The deadline passed while the email list was loading                                     |
| 500                             | Any other failure                                                                        |

- **Caps.** The check covers the newest 100 Inbox emails and the newest 25 Spam emails. It reads them in a 4:1 order (four Inbox emails, then one Spam email), so a deadline cuts both folders about equally. It downloads the first 256 KB of each raw email, and attachments are never matched. At most 5 matching emails are shown per phrase and folder, and per change. Words past the first 256 KB, such as after a large image written into the HTML itself, are missed.
- **What is read.** With phrases, every email in the caps is read once, and that read also answers for `changes`. With `changes` alone, an email is read only when the answer depends on whether one of the account's current block phrases is in it. The account is read only when `changes` is present.
- **Deadline.** The check stops at 20 seconds after the request arrives (`SPAM_IMPACT_DEADLINE_MS`). No page of the email list and no batch of 10 reads starts after that, and each read is also limited to 3 seconds. If the list has not finished loading, the answer is 503 `CHECK_TIMEOUT`. If reads stop early, the answer is 200 with a lower `checked`. The function timeout is 29 seconds, under the HTTP API's 30-second limit.
- **Matching follows the inbound filter.** A phrase matches when it matches the subject (first 1,024 characters) or any one body part, so it never spans two parts. Body parts come from `src/utils/spam-body.ts` and sender rules from `src/utils/sender-rules.ts`, and the settings decision is `isCaughtBySettings` in `src/utils/spam-result.ts`; all are identical copies of the code in `emails-inbound-service`. `__tests__/unit/spam-body-vectors.json` pins the behavior. `emails-inbound-service` holds the same file, a byte copy with the same SHA-256, and each repo's tests check the hash. Change both copies of the code, the vectors and both hashes together. In the phrase check, trusted senders are not removed, because the filter's exemption depends on SPF and DMARC results that this check does not read, so a listed email may still pass the filter.
- **Access and cost.** The route is HTTP API only (Cognito), with no `x-api-key` route, because the internal domain skips the ownership check. It is throttled at a burst of 5 and 1 request per second, because each call makes up to 125 S3 reads. The function has no Bedrock permission, so mail read here cannot reach a model, and its role allows S3 `GetObject` only on `received/*` and read-only access to the account and received-email tables. It also has `s3:ListBucket` on the email bucket, only so that a missing raw file reads as `NoSuchKey` (404) rather than `AccessDenied` (403); that exposes key names but no content. The grant has no `s3:prefix` condition, because a `GetObject` request carries no prefix for one to match, so a conditioned grant would still give 403.
- **Logs.** One line per check with the account id, counts, duration and whether the deadline was reached. The counts include `changeCount` when settings were checked, `failed` and `missing` per folder, and `failedReasons`, the number of failed reads per error name (such as `{ TimeoutError: 1 }`). Phrases, trusted senders, email text, keys and email ids are never logged. Errors are logged by name only, and a name that is not a plain identifier of up to 64 letters and digits is logged as `Unknown`.

## Secrets

Application secrets live in SSM Parameter Store and are read at runtime by the Lambdas that need them. GitHub keeps only what is needed to authenticate a deploy.

| Path                                  | `-test` sibling                            | Type         | Read by                                      |
| ------------------------------------- | ------------------------------------------ | ------------ | -------------------------------------------- |
| `/emails/queue-api-key`               | `/emails-test/queue-api-key`               | SecureString | `emails-email-api`, `emails-inbound-service` |
| `/emails/emails-api-key`              | `/emails-test/emails-api-key`              | SecureString | `emails-inbound-service`                     |
| `/emails-email-api/vapid-public-key`  | `/emails-email-api-test/vapid-public-key`  | SecureString | `emails-email-api`                           |
| `/emails-email-api/vapid-private-key` | `/emails-email-api-test/vapid-private-key` | SecureString | `emails-email-api`                           |

The two API keys sit at shared `/emails/` paths on purpose: each is one credential used by more than one service, and a per-repo path would mean two places to edit on every rotation. Neither is a value anyone chooses — both are API Gateway keys issued to a stack in this account by SAM's `CreateUsagePlan: PER_API`, and `scripts/putSsmParameters.sh` copies them into SSM so the other services can read them:

| Path                     | Issued by                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `/emails/queue-api-key`  | the `emails-queue-api` stack                                                                         |
| `/emails/emails-api-key` | this repo's own stack — `emails-inbound-service` sends it as `x-api-key` on every call it makes here |

Nothing in the consuming repos writes either one. To read a value back by hand:

```bash
aws apigateway get-api-key --api-key <id> --include-value --region us-east-1 | jq -r .value
```

### Provisioning

**Parameters must exist before the first deploy of the stacks that read them, in this repo and in `emails-inbound-service`.** A stack whose parameters are missing deploys successfully and then fails on the first invocation.

Write everything for one environment:

```bash
./scripts/putSsmParameters.sh test
./scripts/putSsmParameters.sh prod
```

A normal run is answered entirely by AWS and needs no secret typed into it. The script reads each API key out of the stack that issued it, and generates a VAPID keypair when the environment has none.

The script prints the AWS account the current credentials belong to and waits for a yes before it writes anything — the parameter paths say `prod` or `test`, but nothing in them picks an account.

A prompt appears only where a lookup fails, which on a fresh environment means the stack issuing that key has not been deployed yet. That is also the only order that can work: the key does not exist until the stack does. So bring up a new environment by skipping the key (leave the prompt empty), deploying, then running the script again — leaving a prompt empty always leaves that parameter as it is, so rotating one secret never means retyping the others.

An environment holding exactly one half of a VAPID keypair is refused rather than repaired. Completing it means generating a new pair over the half already there, which is a rotation, so it goes through `--rotate-vapid` like any other.

Or write a single parameter by hand — with `--region`, because SSM parameters are region-scoped and one written outside `us-east-1` looks correct and is read by nothing:

```bash
aws ssm put-parameter --region us-east-1 --type SecureString --overwrite \
  --name /emails-email-api-test/vapid-public-key --value 'BN...'
```

A `SecureString` cannot be resolved by CloudFormation at deploy time (`{{resolve:ssm:…}}` handles `String` only), so the runtime-read machinery in `src/services/ssm.ts` is mandatory rather than chosen.

### Rotation

Each parameter is memoized per warm Lambda container and the cache never expires, so a rotated value does not reach a warm function. Rotate in this order:

1. Write the new value to SSM.
2. Force cold starts — redeploy the consuming stacks, or touch an environment variable.
3. Retire the old credential.

Rotating the **VAPID keypair invalidates every existing push subscription**. The UI's self-heal recovers browsers that still have notification permission granted; nobody else. Do not rotate it casually — the script refuses to overwrite a VAPID key that already exists unless you ask for it by name:

```bash
./scripts/putSsmParameters.sh prod --rotate-vapid
```

A rotation is the one case that still takes a pasted pair, because it is the one case where an operator has a specific pair in mind. Generate one with:

```bash
npx web-push generate-vapid-keys
```

It takes both halves in a single run: the script reads both prompts before it writes either parameter, and aborts without writing anything if only one arrives. A new public key stored beside the old private key breaks push for every device in the environment and nothing reports it — the push service rejects each send, no subscription is pruned, and the settings page still says notifications are on.

## Additional Documentation

- [AWS Lambda](https://aws.amazon.com/lambda/)

- [ESLint](https://eslint.org/)

- [Jest](https://jestjs.io/)

- [Prettier](https://prettier.io/)
