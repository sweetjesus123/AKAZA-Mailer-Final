// language: JavaScript, file: config.js
import 'dotenv/config';

function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`missing required env var: ${name}`);
  return v;
}

function deriveSecure(port) {
  // 465 = implicit TLS (raw TLS socket). 587/25 = STARTTLS upgrade.
  if (process.env.SMTP_SECURE !== undefined) {
    return process.env.SMTP_SECURE === 'true';
  }
  return parseInt(port, 10) === 465;
}

const SMTP_PORT = requireEnv('SMTP_PORT');

export const config = {
  smtp: {
    host: requireEnv('SMTP_HOST'),
    port: parseInt(SMTP_PORT, 10),
    secure: deriveSecure(SMTP_PORT),
    requireTLS: true,
    ignoreTLS: false,
    auth: {
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
    },
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    // relay at 157.254.221.36 serves the Debian snakeoil self-signed cert.
    // accept it until the relay has a real cert for mail.trustiacapital.com,
    // then swap to { ca: fs.readFileSync('/path/to/ca.crt') }.
    tls: {
      rejectUnauthorized: false,
    },
  },

  from: {
    name: process.env.SMTP_FROM_NAME || process.env.SMTP_USER,
    address: process.env.SMTP_FROM_ADDRESS || process.env.SMTP_USER,
  },

  replyTo: process.env.SMTP_REPLY_TO || '',
  priority: process.env.EMAIL_PRIORITY || 'normal',

  subject: 'Account activity check — {{email}}',

  pdf: {
    enabled: false,
    template: './templates/pdf.hbs',
    format: 'A4',
    margin: { top: '20mm', bottom: '20mm', left: '15mm', right: '15mm' },
  },

  paths: {
    recipients: './data/recipients.csv',
    sendLog: './data/sends.csv',
    emailTemplate: './templates/email.hbs',
  },

  concurrency: 5,
  delayMs: 3000,
  progressEvery: 25,
  attachmentName: 'FYI {{domain}}',
};