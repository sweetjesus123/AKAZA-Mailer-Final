import fs from 'fs';
import path from 'path';
import { config } from '../config.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function loadRecipients() {
  const p = path.resolve(config.paths.recipients);
  if (!fs.existsSync(p)) throw new Error(`recipients file not found: ${p}`);

  const raw = fs.readFileSync(p, 'utf8');
  
  // Split by newline, remove empty lines
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  
  // Remove header if it exists
  if (lines[0] && lines[0].toLowerCase().includes('email')) {
    lines.shift();
  }

  const seen = new Set();
  const valid = [];

  for (const line of lines) {
    // If the line has a comma, take the first part as email, second as name
    const parts = line.split(',');
    const email = (parts[0] || '').toLowerCase().trim();
    let name = (parts[1] || '').trim();

    if (!email || !EMAIL_RE.test(email)) {
      console.warn(`skip invalid email row: ${email}`);
      continue;
    }
    if (seen.has(email)) {
      console.warn(`skip duplicate: ${email}`);
      continue;
    }
    seen.add(email);

    // If no name was provided, generate one from the email prefix
    if (!name) {
      const prefix = email.split('@')[0];
      // capitalize first letter (e.g., "robert" -> "Robert")
      name = prefix.charAt(0).toUpperCase() + prefix.slice(1); 
    }

    valid.push({ email, name });
  }

  return valid;
}

export function loadSentSet() {
  const p = path.resolve(config.paths.sendLog);
  if (!fs.existsSync(p)) return new Set();
  const lines = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean);
  const sent = new Set();
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols[2] === 'sent') sent.add(cols[1]);
  }
  return sent;
}
