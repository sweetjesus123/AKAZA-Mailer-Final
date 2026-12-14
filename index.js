// language: JavaScript, file: index.js
import 'dotenv/config';
import Handlebars from 'handlebars';
import { config } from './config.js';
import { loadRecipients, loadSentSet } from './lib/recipients.js';
import { render } from './lib/template.js';
import { renderPdf, closeBrowser } from './lib/pdf.js';
import { verifyTransport, sendMail, closeTransport, extractCode } from './lib/smtp.js';
import { logSend } from './lib/log.js';

const RESUME = process.argv.includes('--resume');

let interrupted = false;
process.on('SIGINT', () => {
  if (interrupted) return;
  interrupted = true;
  console.log('\ninterrupt received — finishing in-flight sends...');
});

function htmlToText(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function pool(items, size, worker) {
  let i = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

async function processRecipient(recipient, total, stats) {
  if (interrupted) return;

  // Extract custom variables for placeholders
  const firstName = (recipient.name || recipient.email.split('@')[0]).split(' ')[0];
  const domain = recipient.email.split('@')[1];

  const vars = {
    ...recipient,
    firstName,
    domain,
    fromName: config.from.name,
    pdfEnabled: config.pdf.enabled,
    issuedAt: new Date().toLocaleString(),
    date: new Date().toLocaleDateString(),
    time: new Date().toLocaleTimeString(),
  };

  // Compile the subject using the full vars object, not just the raw recipient
  const subject = Handlebars.compile(config.subject)(vars);

  // Set the subject in vars so it's available in the templates
  vars.subject = subject;

  // Now render the HTML body
  const emailHtml = render(config.paths.emailTemplate, vars);
  const emailText = htmlToText(emailHtml);

  let attachments = [];
  if (config.pdf.enabled) {
    const pdfHtml = render(config.pdf.template, vars);
    const pdfBuf = await renderPdf(pdfHtml);
    // 1. Render the filename using Handlebars so {{email}}, {{domain}}, etc. work
    const rawFilename = Handlebars.compile(config.attachmentName)(vars);
    
    // 2. Sanitize it (removes special characters like @, /, etc., that break attachments)
    const safeFilename = rawFilename.replace(/[^a-zA-Z0-9-_\s]/g, '').trim().replace(/\s+/g, '_');

    attachments = [{
      filename: `${safeFilename}.pdf`,
      content: pdfBuf,
      contentType: 'application/pdf',
    }];
  }

  try {
    const info = await sendMail({
      to: recipient.email,
      subject,
      html: emailHtml,
      text: emailText,
      attachments,
    });
    logSend({
      email: recipient.email, status: 'sent', attempts: 1,
      messageId: info.messageId, error: '', code: '', subject,
    });
    stats.sent++;
  } catch (err) {
    const code = extractCode(err);
    logSend({
      email: recipient.email, status: 'failed', attempts: 1,
      messageId: '', error: err.message, code, subject,
    });
    stats.failed++;
  }

  const done = stats.sent + stats.failed;
  
  // Real-time Loading Bar
  if (done <= total) {
    const percent = Math.round((done / total) * 100);
    const barLength = 30;
    const filledLength = Math.round((barLength * done) / total);
    const bar = '█'.repeat(filledLength) + '░'.repeat(barLength - filledLength);
    
    // \r resets the cursor to the beginning of the line so it overwrites
    process.stdout.write(`\r\x1b[36m[${bar}] ${percent}% | Sent: ${stats.sent} | Failed: ${stats.failed}\x1b[0m`);
    
    // If it's the last one, print a newline so the terminal doesn't overwrite the last line
    if (done === total) process.stdout.write('\n');
  }

  if (config.delayMs > 0 && !interrupted) {
    await new Promise(r => setTimeout(r, config.delayMs));
  }
}

async function main() {
  console.log(`
\x1b[36m╔═══════════════════════════════════════════════════════╗
║                                                       ║
║      █████╗ ██╗  ██╗ █████╗ ███████╗ █████╗           ║
║     ██╔══██╗██║ ██╔╝██╔══██╗╚══███╔╝██╔══██╗          ║
║     ███████║█████╔╝ ███████║  ███╔╝ ███████║          ║
║     ██╔══██║██╔═██╗ ██╔══██║ ███╔╝  ██╔══██║          ║
║     ██║  ██║██║  ██╗██║  ██║███████╗██║  ██║          ║
║     ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝          ║
║                                                       ║
║      ⚡ AKAZA MAILER v1.0 | BY ABOKI ZUMA ⚡           ║
║                                                       ║
╚═══════════════════════════════════════════════════════╝\x1b[0m
`);
  console.log('verifying SMTP...');
  await verifyTransport();
  console.log(`SMTP ok — ${config.smtp.host}:${config.smtp.port} secure=${config.smtp.secure}`);

  let recipients = loadRecipients();

  if (RESUME) {
    const sent = loadSentSet();
    const before = recipients.length;
    recipients = recipients.filter(r => !sent.has(r.email));
    console.log(`--resume: ${before - recipients.length} already sent, ${recipients.length} to go`);
  }

  if (!recipients.length) {
    console.log('nothing to send.');
    closeTransport();
    await closeBrowser();
    return;
  }

  console.log(`sending to ${recipients.length} recipients, concurrency ${config.concurrency}, delay ${config.delayMs}ms, pdf=${config.pdf.enabled}`);

  const stats = { sent: 0, failed: 0 };
  const total = recipients.length;
  await pool(recipients, config.concurrency, (r) => processRecipient(r, total, stats));

  closeTransport();
  await closeBrowser();

  if (interrupted) {
    console.log(`interrupted. sent ${stats.sent}, failed ${stats.failed}. run with --resume to continue.`);
  } else {
    console.log(`done. sent ${stats.sent}, failed ${stats.failed}`);
  }
}

main().catch(async err => {
  console.error('fatal:', err.message);
  try { closeTransport(); } catch {}
  try { await closeBrowser(); } catch {}
  process.exit(1);
});