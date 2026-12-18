# Client notices

## Send an operational notice

1. Sign in as an administrator. Open **Compliance alerts → Client notices**.
2. Select individual active clients by name or account email, or choose all active clients. Search filters the visible page. A selection stays in place across searches until you clear it or switch audiences. The selected option accepts up to 500 client accounts.
3. Pick portal delivery, email, or both. Email is optional and requires the organization mail service, client consent and a verified address. The approved primary contact must be the verified first contact on an approved profile. There is no fallback to a different address. The local Resend inbox test does not enable client mail.
4. Enter a subject and plain text message. Choose the destination that clients will open after signing in. Available links point to the dashboard or one of the five client forms. Keep confidential information out of message text. Each client opens their own records.
5. Select **Preview notice**. Review the audience size, channel counts, skipped email count, text, destination and sample of up to 25 recipients. Counts refer to client accounts. If two accounts use the same contact address, each eligible account creates a message. With both channels selected, clients missing consent or verification still receive a portal notice. If no one can receive email, select portal delivery.
6. Read the confirmation, tick the box and select **Send notice** once. Previews expire after five minutes and changes to the draft or eligible list require a fresh preview. Confirmation posts the portal messages and queues any emails in a single transaction. If the browser loses the response, check delivery history before creating another preview. New confirmations of a fresh preview create a new notice.

## Client controls

Open **Notifications** from the top bar. **Optional email notices** is off by default. Enabling it permits delivery to the verified account or approved primary contact for this client. Switching it off also prevents pending optional emails from being sent when the worker next checks. It cannot recall a message already sent. The setting does not change verification, password recovery, pickup codes, obligatory reminders or portal notifications.

## Delivery history

Administrators can expand each notice and inspect per-client status. **Posted** means the portal stored a notification. **Read** includes marking all inbox items as read. Neither status proves agreement. **Queued** and **sending** are pending. **Accepted** means the provider accepted an email, with no guarantee of delivery or opening. Refresh to see retry counts and failures.

The outbox checks access, consent, address and verification again before each attempt. A changed recipient is stopped with `RECIPIENT_CHANGED`. A provider failure retries with the same event key, up to five attempts. Correct the issue, check history, then preview a fresh notice only for the clients that still need one. Automatic retries require a running worker. Keep organization email disabled until the sender and a real staging delivery have been verified.

The API limits each administrator to 60 preview requests and 10 send attempts in 15 minutes per running server. Confirmation tickets are signed for one administrator, one draft and its previewed audience. The database rejects duplicate event keys across instances. Delivery records use existing notification, outbox and audit tables. The latest client email preference event controls consent. Preserve it when archiving logs or treat missing preferences as opted out. This feature requires no new database migration. No WhatsApp messages or external attachments are sent.
