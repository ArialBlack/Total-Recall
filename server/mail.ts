import 'server-only';
import nodemailer, { type Transporter } from 'nodemailer';

/**
 * Outgoing mail over SMTP: SMTP_URL (smtp://user:pass@host:587, smtps://… for TLS from the start)
 * and MAIL_FROM. Without SMTP_URL no mail is sent and features that need it are hidden.
 * Locally and on the server for now — Mailpit (docker-compose.local.yml): it keeps the letters
 * and shows them at :8025 instead of delivering.
 */
export const mailEnabled = () => !!process.env.SMTP_URL?.trim();

const from = () => process.env.MAIL_FROM?.trim() || 'Total Recall <no-reply@total-recall.local>';

let transport: Transporter | undefined;
let transportUrl: string | undefined;

function transporter() {
  const url = process.env.SMTP_URL!.trim();
  if (!transport || transportUrl !== url) {
    transport = nodemailer.createTransport(url);
    transportUrl = url;
  }
  return transport;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export async function sendMail(mail: Mail) {
  if (!mailEnabled()) throw new Error('Mail is not configured (SMTP_URL)');
  await transporter().sendMail({ from: from(), ...mail });
}

/** Escapes text for the HTML part of a letter */
export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
