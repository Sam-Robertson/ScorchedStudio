'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

// Pages where the visitor is in the middle of a task (signing, uploading,
// paying, logging in). A floating "Book my spot" here only gets tapped by
// mistake, and the header already has BOOK NOW.
const HIDDEN_PREFIXES = [
  '/admin',
  '/book',
  '/waiver',
  '/print-design',
  '/account',
  '/contact',
  '/careers',
  '/courses',
  '/memberships/success',
  '/unsubscribe',
];

function isHiddenPath(pathname: string | null) {
  if (!pathname) return false;
  return HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

const FIELD_SELECTOR = 'input, textarea, select';

export default function MobileStickyCTA() {
  const pathname = usePathname();
  const hiddenPath = isHiddenPath(pathname);
  const [nearBottom, setNearBottom] = useState(false);
  const [formInView, setFormInView] = useState(false);
  const [fieldFocused, setFieldFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Hide at the bottom of the page, where the footer takes over.
  useEffect(() => {
    const THRESHOLD = 100;
    function check() {
      const distFromBottom =
        document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
      setNearBottom(distFromBottom < THRESHOLD);
    }
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check, { passive: true });
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, []);

  // Hide while any form is on screen (group event inquiry, VIP signup, footer
  // signup and so on), so it never sits over a field or a submit button.
  useEffect(() => {
    if (hiddenPath) return;
    const visible = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      setFormInView(visible.size > 0);
    });
    const observed = new Set<Element>();
    function scan() {
      document.querySelectorAll('main form, footer form').forEach((el) => {
        if (!observed.has(el)) {
          observed.add(el);
          io.observe(el);
        }
      });
    }
    scan();
    // Forms that render after data loads still get picked up.
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
      setFormInView(false);
    };
  }, [hiddenPath, pathname]);

  // Hide while typing: the on-screen keyboard pushes fixed elements up over
  // the field being filled in.
  useEffect(() => {
    function sync() {
      const el = document.activeElement;
      setFieldFocused(Boolean(el && el.matches(FIELD_SELECTOR)));
    }
    const onFocusOut = () => setTimeout(sync, 0);
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  // Hide while the mobile menu is open; it would float over the menu links.
  useEffect(() => {
    const toggle = document.querySelector('[aria-controls="mobile-menu"]');
    if (!toggle) return;
    const sync = () => setMenuOpen(toggle.getAttribute('aria-expanded') === 'true');
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(toggle, { attributes: true, attributeFilter: ['aria-expanded'] });
    return () => mo.disconnect();
  }, [pathname]);

  if (hiddenPath || nearBottom || formInView || fieldFocused || menuOpen) return null;

  return (
    <div
      className="md:hidden fixed inset-x-0 z-[60] pointer-events-none"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0) + 16px)' }}
    >
      <div className="container-px flex justify-center">
        <Link
          href="/book"
          className="pointer-events-auto btn-display bg-green text-white px-6 py-4 rounded-full font-semibold shadow-lg shadow-black/20"
        >
          Book my spot
        </Link>
      </div>
    </div>
  );
}
