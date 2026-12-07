const nodemailer = require('nodemailer');
const env = require('../config/env');

let cachedInboxId = env.MAILTRAP_INBOX_ID || null;

function normalizeSmtpHost(host) {
  if (!host || host === 'sandbox.api.mailtrap.io') {
    return 'sandbox.smtp.mailtrap.io';
  }
  return host;
}

function hasValidSmtpCredentials() {
  return Boolean(
    env.MAILTRAP_USER &&
    env.MAILTRAP_PASS &&
    !env.MAILTRAP_USER.startsWith('YOUR_') &&
    !env.MAILTRAP_PASS.startsWith('YOUR_')
  );
}

const transporter = hasValidSmtpCredentials()
  ? nodemailer.createTransport({
      host: normalizeSmtpHost(env.MAILTRAP_HOST),
      port: env.MAILTRAP_PORT,
      auth: {
        user: env.MAILTRAP_USER,
        pass: env.MAILTRAP_PASS
      },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 8000
    })
  : null;

/**
 * Resolve the Mailtrap Sandbox inbox ID from the Mailtrap API when not explicitly configured.
 */
async function resolveSandboxInboxId(apiKey) {
  if (cachedInboxId) return cachedInboxId;

  const accountsRes = await fetch('https://mailtrap.io/api/accounts', {
    headers: { 'Api-Token': apiKey },
    signal: AbortSignal.timeout(5000)
  });
  if (!accountsRes.ok) {
    throw new Error(`Mailtrap accounts lookup failed (${accountsRes.status})`);
  }
  const accounts = await accountsRes.json();
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error('No Mailtrap accounts found for API key');
  }

  const inboxesRes = await fetch(`https://mailtrap.io/api/accounts/${accounts[0].id}/inboxes`, {
    headers: { 'Api-Token': apiKey },
    signal: AbortSignal.timeout(5000)
  });
  if (!inboxesRes.ok) {
    throw new Error(`Mailtrap inboxes lookup failed (${inboxesRes.status})`);
  }
  const inboxes = await inboxesRes.json();
  if (!Array.isArray(inboxes) || inboxes.length === 0) {
    throw new Error('No Mailtrap sandbox inboxes found for account');
  }

  cachedInboxId = String(inboxes[0].id);
  return cachedInboxId;
}

/**
 * Send email via Mailtrap HTTPS API (works on hosts like Render that block outbound SMTP ports).
 */
async function sendViaHttpApi(to, subject, text, html) {
  const apiKey = env.MAILTRAP_API_KEY;
  const isSandbox = Boolean(env.MAILTRAP_INBOX_ID) || !env.MAILTRAP_HOST || env.MAILTRAP_HOST.includes('sandbox');

  let url = 'https://send.api.mailtrap.io/api/send';
  if (isSandbox) {
    const inboxId = await resolveSandboxInboxId(apiKey);
    url = `https://sandbox.api.mailtrap.io/api/send/${inboxId}`;
  }

  const payload = {
    from: {
      email: env.MAILTRAP_FROM_EMAIL,
      name: env.MAILTRAP_FROM_NAME
    },
    to: [{ email: to }],
    subject,
    text,
    ...(html ? { html } : {})
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000)
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Mailtrap API error ${response.status}: ${JSON.stringify(body)}`);
  }

  console.log(`[MAILER] Message sent via Mailtrap API to ${to}`);
  return body;
}

/**
 * Send an email using Mailtrap HTTPS API (preferred) with bounded-timeout SMTP fallback.
 * @param {string} to - Recipient email address
 * @param {string} subject - Email subject
 * @param {string} text - Plain text body
 * @param {string} html - HTML body (optional)
 * @returns {Promise<object|null>}
 */
const sendMail = async (to, subject, text, html = '') => {
  if (!to) return null;
  if (env.NODE_ENV === 'test') {
    return { mocked: true, to, subject };
  }

  if (env.MAILTRAP_API_KEY) {
    try {
      return await sendViaHttpApi(to, subject, text, html);
    } catch (apiErr) {
      console.error(`[MAILER API ERROR] Failed sending via Mailtrap API to ${to}:`, apiErr.message);
      if (!transporter) throw apiErr;
    }
  }

  if (!transporter) {
    console.warn(`[MAILER] Skipping email to ${to}: no Mailtrap API key or valid SMTP credentials configured.`);
    return null;
  }

  try {
    const mailOptions = {
      from: `"${env.MAILTRAP_FROM_NAME}" <${env.MAILTRAP_FROM_EMAIL}>`,
      to,
      subject,
      text,
      html: html || text
    };

    const info = await transporter.sendMail(mailOptions);
    console.log(`[MAILER] Message sent via SMTP: ${info.messageId}`);
    return info;
  } catch (error) {
    console.error(`[MAILER ERROR] Error sending email to ${to}:`, error);
    throw error;
  }
};

module.exports = {
  sendMail
};
