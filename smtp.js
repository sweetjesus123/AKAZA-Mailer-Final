// language: JavaScript, file: lib/smtp.js
import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transporter = null;

export function getTransport() {
  if (!transporter) {
    const options = {
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      requireTLS: config.smtp.requireTLS,
      ignoreTLS: config.smtp.ignoreTLS,
      pool: config.smtp.pool,
      maxConnections: config.smtp.maxConnections,
      maxMessages: config.smtp.maxMessages,
      connectionTimeout: config.smtp.connectionTimeout,
      greetingTimeout: config.smtp.greetingTimeout,
      socketTimeout: config.smtp.socketTimeout,
      tls: config.smtp.tls,
    };

    if (config.smtp.auth.user && config.smtp.auth.pass) {
      options.auth = config.smtp.auth;
    }

    transporter = nodemailer.createTransport(options);
  }
  return transporter;
}

export async function verifyTransport() {
  await getTransport().verify();
}

export async function sendMail({ to, subject, html, text, attachments }) {
  const t = getTransport();
  const payload = {
    from: `"${config.from.name}" <${config.from.address}>`,
    to, subject, html, text, attachments,
    priority: config.priority,
    headers: {
      'X-Priority': config.priority === 'high' ? '1' : config.priority === 'low' ? '5' : '3',
      'X-MSMail-Priority': config.priority === 'high' ? 'High' : 'Normal',
      'Importance': config.priority === 'high' ? 'High' : 'Normal',
    }
  };
  if (config.replyTo) payload.replyTo = config.replyTo;
  return t.sendMail(payload);
}

export function closeTransport() {
  if (transporter) { transporter.close(); transporter = null; }
}

export function extractCode(err) {
  if (err && typeof err.responseCode === 'number') return err.responseCode;
  if (err && typeof err.code === 'string' && /^\d+$/.test(err.code)) return parseInt(err.code, 10);
  return '';
}