// lib/mailgun.ts
import formData from 'form-data';
import Mailgun from 'mailgun.js';
import type { MailgunMessageData } from 'mailgun.js/definitions';
import { renderEmailTemplate } from './email/render';

// Lazy initialization to avoid build-time errors when env vars are not set
let mgClient: ReturnType<InstanceType<typeof Mailgun>['client']> | null = null;

function getMailgunClient() {
  if (!mgClient) {
    const key = process.env.MAILGUN_API_KEY;
    if (!key) {
      throw new Error('MAILGUN_API_KEY environment variable is not set');
    }
    const mailgun = new Mailgun(formData);
    mgClient = mailgun.client({
      username: 'api',
      key: key,
    });
  }
  return mgClient;
}

const getDomain = () => process.env.MAILGUN_DOMAIN || '';
const getFromEmail = () => process.env.MAILGUN_FROM_EMAIL || 'booking@egypt-excursionsonline.com';

/**
 * The inbox the team works from: the contact form is delivered here, and an
 * answer to any mail the site sends goes here too, whatever the sender address
 * is. Our mails ask people to reply, so the reply has to reach a person.
 */
export function teamMailbox(): string | undefined {
  const address = process.env.ADMIN_NOTIFICATION_EMAIL;
  return isValidEmailAddress(address) ? address.trim() : undefined;
}

interface InlineAttachment {
  filename: string;
  data: Buffer;
  cid: string;
}

interface Attachment {
  filename: string;
  data: Buffer;
  contentType?: string;
}

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  /** The plain-text alternative. Every message the product sends has one. */
  text: string;
  type: string;
  /**
   * Sender display name. White-label brands send under their own name; the
   * envelope address stays the verified Mailgun sender either way.
   */
  fromName?: string;
  cc?: string;
  bcc?: string;
  /** Where an answer goes. The team's inbox unless the caller names another. */
  replyTo?: string;
  /** Address for the mail program's own unsubscribe button. Only for mails a reader may stop. */
  listUnsubscribe?: string;
  inlineAttachments?: InlineAttachment[];
  attachments?: Attachment[];
}

/** Deliberately strict: an address we cannot parse is never worth an attempt. */
const EMAIL_PATTERN = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;

export class InvalidRecipientError extends Error {
  constructor(readonly field: string) {
    super(`Email not sent: the ${field} address is missing or malformed.`);
    this.name = 'InvalidRecipientError';
  }
}

/** The provider did not accept a mail, or did not answer. Carries none of the provider's text. */
export class MailDeliveryError extends Error {
  /** The provider's answer; absent when there was none, so the mail may still have gone out. */
  readonly status?: number;
  /** Refused because of the files on it: the only case worth sending again without them. */
  readonly attachmentRejected: boolean;

  /** No clear refusal: the mail may have gone out, so nothing may send it again by itself. */
  get outcomeUnknown(): boolean {
    return !this.status || this.status >= 500;
  }

  constructor(cause: unknown) {
    const { status: given, message, details } = (cause ?? {}) as { status?: unknown; message?: unknown; details?: unknown };
    const status = Number.isInteger(Number(given)) && Number(given) > 0 ? Number(given) : undefined;
    super(status ? `The mail provider did not accept the mail (${status}).` : 'The mail provider gave no answer.');
    this.name = 'MailDeliveryError';
    if (status) this.status = status;
    // 413 Payload Too Large / 400 Bad Request are the two answers that a too-large or
    // malformed attachment actually produces.
    this.attachmentRejected = (status === 413 || status === 400)
      && /attach|inline|size|too large|payload/i.test(`${message ?? ''} ${details ?? ''}`);
  }
}

export function isValidEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && EMAIL_PATTERN.test(value.trim());
}

/**
 * A display name goes into a header, so a newline in it would let a caller
 * inject headers of their own. Strip anything that could break the line.
 */
function sanitizeDisplayName(value: string | undefined, fallback: string): string {
  const cleaned = String(value ?? '').replace(/[\r\n<>"]/g, ' ').trim().slice(0, 78);
  return cleaned || fallback;
}

/** RFC 2369 and RFC 8058. Anything but a clean https address is left out, never sent half right. */
function unsubscribeHeaders(address: string | undefined): Record<string, string> {
  if (!address || !/^https:\/\/[^\s<>,]+$/.test(address)) return {};
  return {
    'h:List-Unsubscribe': `<${address}>`,
    'h:List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

export async function sendEmail(options: EmailOptions): Promise<void> {
  // Validated before the client is built: a bad address must fail the same way
  // whether or not the provider happens to be configured.
  if (!isValidEmailAddress(options.to)) throw new InvalidRecipientError('recipient');
  if (options.cc && !isValidEmailAddress(options.cc)) throw new InvalidRecipientError('cc');
  if (options.bcc && !isValidEmailAddress(options.bcc)) throw new InvalidRecipientError('bcc');
  if (options.replyTo && !isValidEmailAddress(options.replyTo)) throw new InvalidRecipientError('reply-to');

  // Outside the try: a missing key is our own fault and says so itself.
  const mg = getMailgunClient();
  try {
    const DOMAIN = getDomain();
    const FROM_EMAIL = getFromEmail();
    const fromName = sanitizeDisplayName(options.fromName, 'Egypt Excursions Online');

    const replyTo = options.replyTo?.trim() || teamMailbox();

    const messageData: MailgunMessageData = {
      from: `${fromName} <${FROM_EMAIL}>`,
      to: [options.to.trim()],
      subject: options.subject,
      html: options.html,
      text: options.text,
      ...(options.cc && { cc: [options.cc.trim()] }),
      ...(options.bcc && { bcc: [options.bcc.trim()] }),
      ...(replyTo && { 'h:Reply-To': replyTo }),
      'h:X-Mailgun-Tag': options.type, // For analytics
      ...unsubscribeHeaders(options.listUnsubscribe),
    };

    // Add inline attachments if present (for embedded images like QR codes)
    if (options.inlineAttachments && options.inlineAttachments.length > 0) {
      // Mailgun expects inline attachments with filename matching the CID
      messageData.inline = options.inlineAttachments.map(attachment => {
        console.log(`📎 Adding inline attachment: ${attachment.cid}, size: ${attachment.data.length} bytes`);
        // The filename should match the CID for proper embedding
        return {
          filename: attachment.cid, // Use CID as filename for Mailgun inline images
          data: attachment.data,
          knownLength: attachment.data.length
        };
      });
    }

    // Add regular attachments if present (for PDFs, etc.)
    if (options.attachments && options.attachments.length > 0) {
      messageData.attachment = options.attachments.map(attachment => {
        console.log(`📄 Adding attachment: ${attachment.filename}, size: ${attachment.data.length} bytes`);
        return {
          filename: attachment.filename,
          data: attachment.data,
          knownLength: attachment.data.length,
          contentType: attachment.contentType || 'application/octet-stream'
        };
      });
    }

    const inlineCount = Array.isArray(messageData.inline) ? messageData.inline.length : messageData.inline ? 1 : 0;
    const attachmentCount = Array.isArray(messageData.attachment) ? messageData.attachment.length : messageData.attachment ? 1 : 0;
    console.log(`Sending email type=${options.type} inline=${inlineCount} attachments=${attachmentCount}`);
    const result = await mg.messages.create(DOMAIN, messageData);
    console.log(`Email accepted type=${options.type} providerId=${result.id || 'unavailable'}`);
  } catch (error) {
    const safeCode = typeof error === 'object' && error !== null && 'status' in error
      ? String((error as { status?: unknown }).status || 'unknown')
      : 'unknown';
    console.error(`Email failed type=${options.type} status=${safeCode}`);
    // The provider's own text can name the recipient, and callers log this error and keep
    // its message on the booking. Only the status and what it was about leave this file.
    throw new MailDeliveryError(error);
  }
}

interface ContactFormData {
  name: string;
  fromEmail: string;
  message?: string;
  /** Printed on both the internal copy and the sender's acknowledgement. */
  reference?: string;
  [key: string]: unknown;
}

/**
 * The internal copy of a website enquiry.
 *
 * The destination is an operations inbox configured in the environment. It is
 * checked explicitly rather than asserted with `!`, because an unset variable
 * previously produced a send to the literal string "undefined".
 */
export async function sendContactFormEmail(data: ContactFormData) {
  const adminEmail = teamMailbox();
  if (!adminEmail) {
    throw new InvalidRecipientError('ADMIN_NOTIFICATION_EMAIL');
  }
  if (!isValidEmailAddress(data.fromEmail)) {
    throw new InvalidRecipientError('sender');
  }

  const reference = data.reference ? ` [${data.reference}]` : '';
  await sendEmail({
    to: adminEmail,
    subject: `New Contact Message from ${data.name}${reference}`,
    html: generateContactFormHTML(data),
    text: generateContactFormText(data),
    type: 'contact-form',
    replyTo: data.fromEmail,
  });
}

/**
 * Account recovery. Rendered through the shared layout like every other
 * message, so a reset link is no longer the one email with no plain-text part,
 * no dark mode and no Outlook-safe button.
 */
export async function sendPasswordResetEmail(email: string, resetUrl: string) {
  if (!isValidEmailAddress(email)) throw new InvalidRecipientError('recipient');

  const template = renderEmailTemplate('password-reset', {
    customerEmail: email,
    resetUrl,
    expiresInMinutes: 15,
  });
  await sendEmail({
    to: email,
    subject: template.subject,
    html: template.html,
    text: template.text,
    type: 'password-reset',
  });
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function generateContactFormHTML(data: ContactFormData): string {
  const safeName = escapeHtml(data.name);
  const safeEmail = escapeHtml(data.fromEmail);
  const safeMessage = escapeHtml(data.message).replace(/\r?\n/g, '<br>');
  const safeReference = data.reference ? escapeHtml(data.reference) : '';

  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>New Contact Form Submission</h2>
      ${safeReference ? `<p><strong>Reference:</strong> ${safeReference}</p>` : ''}
      <p><strong>Name:</strong> ${safeName}</p>
      <p><strong>Email:</strong> ${safeEmail}</p>
      <p><strong>Message:</strong></p>
      <div style="background: #f5f5f5; padding: 15px; border-radius: 5px;">
        ${safeMessage}
      </div>
    </div>
  `;
}

function generateContactFormText(data: ContactFormData): string {
  return [
    'New Contact Form Submission',
    data.reference ? `Reference: ${data.reference}` : '',
    `Name: ${data.name}`,
    `Email: ${data.fromEmail}`,
    '',
    'Message:',
    String(data.message ?? ''),
  ].filter((line) => line !== '').join('\n');
}
