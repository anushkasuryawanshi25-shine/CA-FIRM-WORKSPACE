import crypto from 'node:crypto';
import { env } from '../../config/env.js';

const MAX_DEV_OUTBOX_ITEMS = 25;
const devOutbox = [];

export function isEmailProviderConfigured() {
  return env.hasSmtpConfig;
}

function pushDevOutboxMessage({ type, recipientEmail, recipientName, subject, actionUrl, expiresAt }) {
  // Strictly disable dev-only token delivery in production.
  if (env.isProduction || env.isTest) {
    return null;
  }

  const entry = {
    id: crypto.randomUUID(),
    type,
    recipientEmail,
    recipientName,
    subject,
    actionUrl,
    expiresAt: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
    createdAt: new Date().toISOString(),
  };

  devOutbox.unshift(entry);
  if (devOutbox.length > MAX_DEV_OUTBOX_ITEMS) {
    devOutbox.length = MAX_DEV_OUTBOX_ITEMS;
  }
  return entry;
}

export function getDevOutboxMessages() {
  if (!env.isDevelopment || env.hasSmtpConfig) {
    return [];
  }
  return [...devOutbox];
}

export function clearDevOutboxMessages() {
  devOutbox.length = 0;
}

async function deliverMessage({ type, recipientEmail, recipientName, subject, actionUrl, expiresAt }) {
  if (env.hasSmtpConfig) {
    // Real SMTP transport hook when EMAIL_PROVIDER=smtp and SMTP credentials are configured.
    // Intentionally fails safely if an SMTP transport driver (e.g. nodemailer) is not yet installed.
    try {
      const nodemailerModule = await import('nodemailer');
      const nodemailer = nodemailerModule.default || nodemailerModule;
      const transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      });

      await transporter.sendMail({
        from: env.EMAIL_FROM,
        to: recipientEmail,
        subject,
        text: `Hello ${recipientName},\n\nUse the following single-use link (valid until ${expiresAt.toISOString()}):\n${actionUrl}\n\nIf you did not expect this request, please contact your CA firm administrator.`,
      });

      return {
        deliveryMode: 'SMTP',
        emailSent: true,
        devActionUrl: null,
      };
    } catch (error) {
      console.error('[EmailDelivery Error]', error?.message || 'SMTP delivery failed');
      return {
        deliveryMode: 'SMTP_FAILED',
        emailSent: false,
        devActionUrl: null,
      };
    }
  }

  if (env.isProduction) {
    return {
      deliveryMode: 'DISABLED',
      emailSent: false,
      devActionUrl: null,
    };
  }

  pushDevOutboxMessage({
    type,
    recipientEmail,
    recipientName,
    subject,
    actionUrl,
    expiresAt,
  });

  return {
    deliveryMode: 'DEV_OUTBOX',
    emailSent: false,
    devActionUrl: env.isDevelopment ? actionUrl : null,
  };
}

export async function deliverActivationInvitation({ user, rawToken, expiresAt }) {
  const actionUrl = `${env.clientBaseUrl}/activate?token=${encodeURIComponent(rawToken)}`;
  return deliverMessage({
    type: 'ACTIVATION',
    recipientEmail: user.email,
    recipientName: user.fullName,
    subject: 'Activate your CA Practice Hub account',
    actionUrl,
    expiresAt,
  });
}

export async function deliverPasswordResetInstructions({ user, rawToken, expiresAt }) {
  const actionUrl = `${env.clientBaseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
  return deliverMessage({
    type: 'PASSWORD_RESET',
    recipientEmail: user.email,
    recipientName: user.fullName,
    subject: 'Reset your CA Practice Hub password',
    actionUrl,
    expiresAt,
  });
}
