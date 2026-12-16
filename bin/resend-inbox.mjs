// Check the account inbox without a database connection or client data.
import { env } from '../backend/src/config/env.js';
import { sendInboxTest } from '../backend/src/integrations/email.js';

const args = process.argv.slice(2);
if (!env.inboxTest) {
  console.log('Inbox test is off. Set RESEND_TEST_INBOX and RESEND_TEST_API_KEY in the local .env with NODE_ENV=development and ENABLE_EMAIL=false.');
  process.exitCode = 1;
} else if (args.length === 0) {
  console.log('Local test settings are present. To send one message to the configured Resend account inbox, run npm run email:test -- --send.');
} else if (args.length !== 1 || args[0] !== '--send') {
  console.error('Only --send is supported. No email was sent.');
  process.exitCode = 1;
} else {
  try {
    await sendInboxTest();
    console.log('Resend accepted one test email. Check the account inbox and spam folder.');
  } catch {
    console.error('Resend did not confirm the test. Check the API key and the account inbox address.');
    process.exitCode = 1;
  }
}
