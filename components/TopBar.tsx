'use client';

import { useEffect, useState } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { Moon, Sun, LogOut, KeyRound } from 'lucide-react';

/** Slim header: title, link back to the Kompassi hub, theme toggle, sign out. */
export default function TopBar() {
  const { data: session } = useSession();
  const { resolvedTheme, setTheme } = useTheme();
  // The server can't know the resolved theme, so defer the icon until after
  // mount — otherwise dark/light icons mismatch during hydration.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="service-brand">
          Kolo
        </Link>
        <div className="flex-1" />
        <a
          href="https://kompassi.pitva.fi"
          className="topbar-icon"
          title="Kompassi – PitVan palvelut"
          aria-label="Kompassi – PitVan palvelut"
        >
          <img src="https://kompassi.pitva.fi/favicon-32x32.png" alt="" width="16" height="16" />
        </a>
        {session?.user && (
          <Link href="/admin" className="topbar-link" title="Avainten hallinta">
            <KeyRound size={15} />
            Avaimet
          </Link>
        )}
        <button
          onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          className="topbar-icon"
          title="Vaihda teema"
          aria-label="Vaihda teema"
        >
          {mounted && (resolvedTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />)}
        </button>
        {session?.user && (
          <button
            onClick={() => signOut({ callbackUrl: '/login' })}
            className="topbar-icon"
            title="Kirjaudu ulos"
          >
            <LogOut size={18} />
          </button>
        )}
      </div>
    </header>
  );
}
