import nodemailer from 'nodemailer';
import { env } from '../../config/env';

export interface ResetEmailResult {
  deliveryMode: 'EMAIL' | 'DEV_PREVIEW';
  devCode?: string;
}

export async function sendPasswordResetCodeEmail(
  recipientEmail: string,
  recipientName: string,
  code: string,
): Promise<ResetEmailResult> {
  const hasSmtp = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

  if (!hasSmtp) {
    console.info(
      `[NEC Elite Mailer] Password reset verification code for ${recipientEmail}: ${code} (valid 15 minutes)`,
    );
    return {
      deliveryMode: 'DEV_PREVIEW',
      ...(env.NODE_ENV !== 'production' ? { devCode: code } : {}),
    };
  }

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
    from: env.SMTP_FROM,
    to: recipientEmail,
    subject: 'NEC Elite Platform — Password Reset Verification Code',
    text: `Hello ${recipientName},\n\nYour password reset verification code is: ${code}\n\nThis code expires in 15 minutes. If you did not request a password reset, please ignore this email.\n\n— NEC Elite Training Platform`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
        <h2 style="margin-top: 0; color: #1e3a8a;">NEC Elite Training Platform</h2>
        <p>Hello <strong>${recipientName}</strong>,</p>
        <p>Use the verification code below to reset your account password:</p>
        <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 14px 20px; background: #eff6ff; color: #1d4ed8; border-radius: 8px; text-align: center; margin: 16px 0;">
          ${code}
        </div>
        <p style="color: #64748b; font-size: 13px;">This code expires in 15 minutes. Never share this code with anyone.</p>
      </div>
    `,
  });

  return { deliveryMode: 'EMAIL' };
}

export async function sendStudentActivationEmail(params: {
  recipientEmail: string;
  recipientName: string;
  rollNumber: string;
  batchName: string;
  departmentCode: string;
}): Promise<void> {
  const hasSmtp = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
  const textBody = `Hello ${params.recipientName},\n\nYour NEC Elite Training Platform student account (${params.rollNumber} • ${params.departmentCode} ${params.batchName}) has been approved and activated.\n\nSign in using your registered institutional email (${params.recipientEmail}) and your issued initial password, then change your password upon first login.\n\n— NEC Elite Training Platform`;

  if (!hasSmtp) {
    console.info(
      `[NEC Elite Mailer] Account activation notice queued for ${params.recipientEmail} (${params.rollNumber} • ${params.departmentCode})`,
    );
    return;
  }

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });

  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: params.recipientEmail,
    subject: 'NEC Elite Platform — Account Approved & Activated',
    text: textBody,
  });
}
