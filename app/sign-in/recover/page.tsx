import { Recovery } from './recovery';
export const dynamic = 'force-dynamic';
export default function Page() {
  return <Recovery ready={!!process.env.RESEND_API_KEY} />;
}