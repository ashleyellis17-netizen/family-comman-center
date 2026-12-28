import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { pool } from '@/lib/db';

const DAY = 60 * 60 * 24;

export const auth = betterAuth({
  database: pool,
  baseURL:
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : process.env.V0_RUNTIME_URL),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 1800,
    sendResetPassword: async ({ user, token }) => {
      const key = process.env.RESEND_API_KEY;
      if (!key) return;
      const link = new URL('/sign-in/recover', process.env.BETTER_AUTH_URL || 'https://v0-family-command-center.vercel.app');
      link.hash = new URLSearchParams({ token }).toString();
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.RESET_EMAIL_FROM || 'Family Command Center <onboarding@resend.dev>',
          to: [user.email],
          subject: 'Reset your Family Command Center password',
          text: 'Open this single-use link within 30 minutes to choose a new password.\n\n' + link.href + '\n\nIf you did not request this, ignore this email.',
        }),
      });
      if (!response.ok) console.error('Recovery email delivery failed', response.status);
    },
  },
  trustedOrigins: [
    ...(process.env.NODE_ENV === 'development'
      ? [
          'http://localhost:3000',
          ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
          ...(process.env.V0_DEV_APP_URL ? [process.env.V0_DEV_APP_URL] : []),
          ...(process.env.V0_BUILD_URL ? [process.env.V0_BUILD_URL] : []),
          ...(process.env.V0_SANDBOX_URL ? [process.env.V0_SANDBOX_URL] : []),
        ]
      : []),
    ...(process.env.NODE_ENV === 'production'
      ? [
          ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
          ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
            : []),
        ]
      : []),
  ],
  session: {
    // Rolling session: any use after a day pushes expiry another 90 days out,
    // so phones and laptops in regular use stay signed in indefinitely.
    expiresIn: 90 * DAY,
    updateAge: DAY,
  },
  ...(process.env.NODE_ENV === 'development'
    ? {
        advanced: {
          // Required by the cross-site v0 preview iframe. Without these
          // attributes, login succeeds but the next request appears signed out.
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        },
      }
    : {}),
  // Must stay last: lets server actions (e.g. demo sign-in) set session cookies.
  plugins: [nextCookies()],
});
