const nodemailer = require('nodemailer');

// Create transporter — gracefully no-op if email isn't configured
const createTransporter = () => {
  if (!process.env.EMAIL_USER || process.env.EMAIL_USER === 'your_gmail@gmail.com') {
    return null;
  }
  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
};

const transporter = createTransporter();

const isEmailConfigured = () => !!transporter;

// ── Base HTML layout ─────────────────────────────────────────────────────────
const baseTemplate = (content) => `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>StudyAI</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:40px 0;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#4f46e5,#7c3aed);border-radius:16px 16px 0 0;padding:32px;text-align:center;">
            <div style="font-size:28px;font-weight:800;color:#fff;letter-spacing:-0.5px;">🧠 StudyAI</div>
            <div style="font-size:13px;color:rgba(255,255,255,0.7);margin-top:4px;">Your AI-Powered Study Assistant</div>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="background:#ffffff;padding:36px 40px;">
            ${content}
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="background:#f8fafc;border-radius:0 0 16px 16px;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0;">
            <p style="margin:0;font-size:12px;color:#94a3b8;">© ${new Date().getFullYear()} StudyAI · You are receiving this because you have email alerts enabled.</p>
            <p style="margin:6px 0 0;font-size:12px;color:#94a3b8;">Disable alerts anytime in <a href="#" style="color:#4f46e5;text-decoration:none;">Settings</a></p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

// ── Email Templates ───────────────────────────────────────────────────────────

const templates = {
  // 1. Welcome email on registration
  welcome: (name) => ({
    subject: '🎉 Welcome to StudyAI – Let\'s start learning!',
    html: baseTemplate(`
      <h2 style="margin:0 0 8px;color:#1e293b;font-size:22px;font-weight:700;">Welcome, ${name}! 🎓</h2>
      <p style="color:#64748b;margin:0 0 24px;line-height:1.6;">We're thrilled to have you join StudyAI. You're one step closer to smarter, faster studying.</p>
      <div style="background:#f0f4ff;border-radius:12px;padding:20px 24px;margin-bottom:24px;">
        <p style="margin:0 0 12px;font-weight:700;color:#4f46e5;font-size:14px;">🚀 Get started in 3 easy steps:</p>
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="background:#fff;border-radius:8px;padding:12px 16px;border-left:3px solid #4f46e5;">
            <strong style="color:#1e293b;">1. Upload a PDF</strong>
            <p style="margin:2px 0 0;color:#64748b;font-size:13px;">Upload any study material — textbook chapters, lecture notes, past papers.</p>
          </div>
          <div style="background:#fff;border-radius:8px;padding:12px 16px;border-left:3px solid #7c3aed;">
            <strong style="color:#1e293b;">2. Generate Study Materials</strong>
            <p style="margin:2px 0 0;color:#64748b;font-size:13px;">AI creates flashcards, study notes, and quiz questions instantly.</p>
          </div>
          <div style="background:#fff;border-radius:8px;padding:12px 16px;border-left:3px solid #06b6d4;">
            <strong style="color:#1e293b;">3. Chat & Learn</strong>
            <p style="margin:2px 0 0;color:#64748b;font-size:13px;">Ask your AI assistant anything about your uploaded content.</p>
          </div>
        </div>
      </div>
      <div style="text-align:center;">
        <a href="http://localhost:5173" style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;text-decoration:none;padding:14px 32px;border-radius:50px;font-weight:600;font-size:15px;display:inline-block;">Start Studying Now →</a>
      </div>
    `),
  }),

  // 2. Password reset link
  passwordReset: (name, resetLink) => ({
    subject: '🔐 Your StudyAI Password Reset Link',
    html: baseTemplate(`
      <h2 style="margin:0 0 8px;color:#1e293b;font-size:22px;font-weight:700;">Password Reset Request</h2>
      <p style="color:#64748b;margin:0 0 24px;line-height:1.6;">Hi ${name}, we received a request to reset your StudyAI password. Click the button below to set a new password:</p>
      <div style="text-align:center;margin-bottom:24px;">
        <a href="${resetLink}" style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;text-decoration:none;padding:14px 32px;border-radius:50px;font-weight:600;font-size:15px;display:inline-block;">Reset Password</a>
      </div>
      <p style="color:#64748b;margin:0 0 24px;line-height:1.6;font-size:13px;">Or copy and paste this link into your browser:<br/>
      <a href="${resetLink}" style="color:#4f46e5;word-break:break-all;">${resetLink}</a></p>
      <p style="color:#94a3b8;font-size:13px;line-height:1.5;margin:0;">⏱ This link expires in <strong>15 minutes</strong>.<br/>If you didn't request this, you can safely ignore this email.</p>
    `),
  }),

  // 3. Study reminder (email alerts)
  studyReminder: (name, documentName) => ({
    subject: '📚 Time to study! Your materials are ready on StudyAI',
    html: baseTemplate(`
      <h2 style="margin:0 0 8px;color:#1e293b;font-size:22px;font-weight:700;">Hey ${name}, ready to study? 📖</h2>
      <p style="color:#64748b;margin:0 0 24px;line-height:1.6;">
        ${documentName
          ? `You recently uploaded <strong style="color:#4f46e5;">${documentName}</strong>. Your AI study materials are ready!`
          : 'Don\'t forget to keep up with your studies. Your AI assistant is ready to help!'}
      </p>
      <div style="background:#f0f4ff;border-radius:12px;padding:20px 24px;margin-bottom:24px;">
        <p style="margin:0 0 12px;font-weight:700;color:#4f46e5;font-size:14px;">📋 What you can do right now:</p>
        <ul style="margin:0;padding-left:20px;color:#475569;font-size:14px;line-height:2;">
          <li>Review AI-generated <strong>flashcards</strong></li>
          <li>Read your personalized <strong>study notes</strong></li>
          <li>Test yourself with a <strong>quiz</strong></li>
          <li>Ask the AI <strong>any question</strong> about your material</li>
        </ul>
      </div>
      <div style="text-align:center;">
        <a href="http://localhost:5173" style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;text-decoration:none;padding:14px 32px;border-radius:50px;font-weight:600;font-size:15px;display:inline-block;">Open StudyAI →</a>
      </div>
    `),
  }),

  // 4. Document processed confirmation
  documentReady: (name, documentName) => ({
    subject: `✅ "${documentName}" is ready — AI materials generated!`,
    html: baseTemplate(`
      <h2 style="margin:0 0 8px;color:#1e293b;font-size:22px;font-weight:700;">Your document is ready! ✅</h2>
      <p style="color:#64748b;margin:0 0 24px;line-height:1.6;">
        Hi ${name}, <strong style="color:#4f46e5;">${documentName}</strong> has been processed and your AI study materials are ready.
      </p>
      <div style="background:#f0fff4;border:1px solid #bbf7d0;border-radius:12px;padding:20px 24px;margin-bottom:24px;">
        <p style="margin:0 0 12px;font-weight:700;color:#16a34a;font-size:14px;">🎯 Generated for you:</p>
        <div style="display:grid;gap:8px;">
          <div style="background:#fff;border-radius:8px;padding:10px 14px;display:flex;align-items:center;gap:10px;">
            <span style="font-size:18px;">🃏</span><span style="color:#1e293b;font-size:14px;"><strong>Flashcards</strong> – Key terms and definitions</span>
          </div>
          <div style="background:#fff;border-radius:8px;padding:10px 14px;display:flex;align-items:center;gap:10px;">
            <span style="font-size:18px;">📝</span><span style="color:#1e293b;font-size:14px;"><strong>Study Notes</strong> – Comprehensive summaries</span>
          </div>
          <div style="background:#fff;border-radius:8px;padding:10px 14px;display:flex;align-items:center;gap:10px;">
            <span style="font-size:18px;">🧠</span><span style="color:#1e293b;font-size:14px;"><strong>Quiz</strong> – Multiple-choice questions</span>
          </div>
        </div>
      </div>
      <div style="text-align:center;">
        <a href="http://localhost:5173" style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;text-decoration:none;padding:14px 32px;border-radius:50px;font-weight:600;font-size:15px;display:inline-block;">View My Materials →</a>
      </div>
    `),
  }),

  // 5. Auth OTP
  authOtp: (name, otp, type) => ({
    subject: `🔐 Your StudyAI ${type === 'register' ? 'Registration' : 'Login'} OTP`,
    html: baseTemplate(`
      <h2 style="margin:0 0 8px;color:#1e293b;font-size:22px;font-weight:700;">${type === 'register' ? 'Verify your email' : 'Login to StudyAI'}</h2>
      <p style="color:#64748b;margin:0 0 24px;line-height:1.6;">Hi ${name}, use the OTP below to complete your ${type === 'register' ? 'registration' : 'login'}:</p>
      <div style="background:#f0f4ff;border-radius:12px;padding:28px;text-align:center;margin-bottom:24px;">
        <p style="margin:0 0 8px;font-size:13px;color:#64748b;font-weight:600;letter-spacing:1px;text-transform:uppercase;">Your One-Time Password</p>
        <div style="font-size:42px;font-weight:800;letter-spacing:12px;color:#4f46e5;font-family:monospace;">${otp}</div>
        <p style="margin:12px 0 0;font-size:13px;color:#94a3b8;">⏱ Expires in <strong>10 minutes</strong></p>
      </div>
      <p style="color:#94a3b8;font-size:13px;line-height:1.5;margin:0;">If you didn't request this, you can safely ignore this email.</p>
    `),
  }),
};

// ── Send helper ───────────────────────────────────────────────────────────────
const sendEmail = async ({ to, subject, html }) => {
  if (!transporter) {
    console.log(`[Email] Not configured — would have sent: "${subject}" to ${to}`);
    return { skipped: true };
  }
  const info = await transporter.sendMail({
    from: process.env.EMAIL_FROM || `StudyAI <${process.env.EMAIL_USER}>`,
    to,
    subject,
    html,
  });
  console.log(`[Email] Sent: "${subject}" → ${to} (${info.messageId})`);
  return info;
};

// ── Exported convenience functions ───────────────────────────────────────────
module.exports = {
  isEmailConfigured,
  sendWelcomeEmail: (to, name) => {
    const t = templates.welcome(name);
    return sendEmail({ to, ...t });
  },
  sendPasswordResetEmail: (to, name, resetLink) => {
    const t = templates.passwordReset(name, resetLink);
    return sendEmail({ to, ...t });
  },
  sendStudyReminderEmail: (to, name, documentName = null) => {
    const t = templates.studyReminder(name, documentName);
    return sendEmail({ to, ...t });
  },
  sendDocumentReadyEmail: (to, name, documentName) => {
    const t = templates.documentReady(name, documentName);
    return sendEmail({ to, ...t });
  },
  sendAuthOtpEmail: (to, name, otp, type) => {
    const t = templates.authOtp(name, otp, type);
    return sendEmail({ to, ...t });
  },
};
