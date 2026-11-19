// Server component: fetches location contact info so the footer can never
// diverge from what admins edit on /admin/locations. Pathname-based
// admin-route hiding needs a client hook, so the actual markup lives in
// FooterShell.
import { getLocations } from '@/lib/locations';
import FooterShell from './FooterShell';

export default async function Footer() {
  const locations = await getLocations();
  // FooterShell is a client component, so whatever it receives is serialized
  // into every public page's HTML. Strip the password hashes and salts
  // (counter and manager) before they cross that boundary.
  const safe = locations.map(
    ({ password_hash, password_salt, manager_password_hash, manager_password_salt, ...rest }) => {
      void password_hash;
      void password_salt;
      void manager_password_hash;
      void manager_password_salt;
      return { ...rest, password_hash: null, password_salt: null };
    }
  );
  return <FooterShell locations={safe} />;
}
