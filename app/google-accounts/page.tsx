import { requireParentPage } from '@/lib/household';
import { GooglePanel } from '@/components/google-family';
export default async function Accounts() {
  await requireParentPage();
  return <GooglePanel />;
}
