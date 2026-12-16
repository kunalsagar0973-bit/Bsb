import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandLockup } from './BrandMark';

const NAV_LINKS = [
  { label: 'Products', to: '/products' },
  { label: 'Integrations', to: '/integrations' },
  { label: 'Developers', to: '/developers' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Docs', to: '/docs' },
];

export function PublicLayout({ children }: { children: React.ReactNode }) {
  const { path, navigate, firebaseUser } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cookieDismissed, setCookieDismissed] = useState(() => {
    try {
      return localStorage.getItem('varkyro_cookie_ack') === '1';
    } catch {
      return true;
    }
  });

  const handleLink = (to: string) => {
    setMenuOpen(false);
    navigate(to);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#050505] text-[#FAFAFA] overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-white focus:text-[#050505] focus:text-xs focus:font-semibold focus:rounded-md"
      >
        Skip to main content
      </a>
      {/* Strict 3-zone top bar contract */}
      <header className="sticky top-0 z-40 header-sheen bg-[#050505]/85 backdrop-blur-md border-b border-[#1D1D23]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleLink('/');
            }}
            className="text-base whitespace-nowrap shrink-0"
            aria-label="VARKYRO home"
          >
            <BrandLockup />
          </a>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-8 text-[13.5px] font-medium text-[#9D9DA8]">
            {NAV_LINKS.map((item) => {
              const active = path === item.to || (item.to !== '/' && path.startsWith(item.to + '/'));
              return (
                <a
                  key={item.to}
                  href={item.to}
                  onClick={(e) => {
                    e.preventDefault();
                    handleLink(item.to);
                  }}
                  className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                    active ? 'text-white underline underline-offset-[10px] decoration-sky-400/80 decoration-2' : ''
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {!firebaseUser && (
              <a
                href="/login"
                onClick={(e) => {
                  e.preventDefault();
                  handleLink('/login');
                }}
                className="hidden md:inline-flex items-center text-[13.5px] font-medium text-[#A1A1AE] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Log in
              </a>
            )}
            <button
              type="button"
              onClick={() => handleLink(firebaseUser ? '/dashboard' : '/signup')}
              className="btn-primary-glow hidden md:inline-flex items-center justify-center px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#F1F1F4] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {firebaseUser ? 'Open Console' : 'Start Free'}
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 text-[#FAFAFA] hover:bg-[#141419] rounded-md cursor-pointer"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="md:hidden border-t border-[#1D1D23] bg-[#08080B] px-6 py-5 space-y-4">
            <div className="flex flex-col space-y-2.5 text-sm">
              {[...NAV_LINKS, { label: 'Security', to: '/security' }, { label: 'Status', to: '/status' }, { label: 'Contact', to: '/contact' }].map(
                (item) => (
                  <a
                    key={item.to}
                    href={item.to}
                    onClick={(e) => {
                      e.preventDefault();
                      handleLink(item.to);
                    }}
                    className="py-1.5 text-[#D4D4DC] hover:text-white"
                  >
                    {item.label}
                  </a>
                ),
              )}
            </div>
            <div className="pt-3 border-t border-[#1D1D23] space-y-2.5">
              {!firebaseUser && (
                <button
                  type="button"
                  onClick={() => handleLink('/login')}
                  className="w-full min-h-[44px] py-2.5 px-4 text-sm font-medium text-white border border-[#2B2B33] hover:border-[#4B4B57] rounded-md cursor-pointer"
                >
                  Log in
                </button>
              )}
              <button
                type="button"
                onClick={() => handleLink(firebaseUser ? '/dashboard' : '/signup')}
                className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold bg-white text-[#050505] rounded-md cursor-pointer"
              >
                {firebaseUser ? 'Open Console' : 'Start Free'}
              </button>
            </div>
          </div>
        )}
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 outline-none">{children}</main>

      <footer className="border-t border-[#1D1D21] bg-[#050505]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-16 grid grid-cols-2 md:grid-cols-6 gap-10">
          <div className="col-span-2 space-y-4">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleLink('/');
              }}
              className="inline-flex text-sm whitespace-nowrap"
              aria-label="VARKYRO home"
            >
              <BrandLockup className="text-sm" />
            </a>
            <p className="text-sm text-[#A1A1AA] max-w-xs leading-relaxed">
              Developer email infrastructure with truthful delivery state tracking, real DNS verification, and PostgreSQL-backed durability.
            </p>
            <div className="text-xs text-[#71717A] space-y-1">
              <p>© {new Date().getFullYear()} VARKYRO. MIT-licensed source; third-party notices preserved.</p>
              <p>
                <a href="https://varkyro.com" className="hover:text-white transition-colors">
                  varkyro.com
                </a>
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Product</h3>
            <ul className="space-y-2.5 text-sm text-[#A1A1AA]">
              <li><a href="/products" onClick={(e) => { e.preventDefault(); handleLink('/products'); }} className="hover:text-white">All Services</a></li>
              <li><a href="/products/email-api" onClick={(e) => { e.preventDefault(); handleLink('/products/email-api'); }} className="hover:text-white">Email API</a></li>
              <li><a href="/products/smtp-relay" onClick={(e) => { e.preventDefault(); handleLink('/products/smtp-relay'); }} className="hover:text-white">SMTP Relay</a></li>
              <li><a href="/products/domains-deliverability" onClick={(e) => { e.preventDefault(); handleLink('/products/domains-deliverability'); }} className="hover:text-white">Domains & DNS</a></li>
              <li><a href="/pricing" onClick={(e) => { e.preventDefault(); handleLink('/pricing'); }} className="hover:text-white">Pricing</a></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Developers</h3>
            <ul className="space-y-2.5 text-sm text-[#A1A1AA]">
              <li><a href="/docs" onClick={(e) => { e.preventDefault(); handleLink('/docs'); }} className="hover:text-white">Documentation</a></li>
              <li><a href="/developers" onClick={(e) => { e.preventDefault(); handleLink('/developers'); }} className="hover:text-white">REST & SDKs</a></li>
              <li><a href="/integrations" onClick={(e) => { e.preventDefault(); handleLink('/integrations'); }} className="hover:text-white">Integrations</a></li>
              <li><a href="/v1/openapi.json" target="_blank" rel="noreferrer" className="hover:text-white">OpenAPI Spec</a></li>
              <li><a href="/llms.txt" target="_blank" rel="noreferrer" className="hover:text-white">llms.txt</a></li>
              <li><a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-white">Sitemap</a></li>
              <li><a href="/status" onClick={(e) => { e.preventDefault(); handleLink('/status'); }} className="hover:text-white">System Status</a></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Company</h3>
            <ul className="space-y-2.5 text-sm text-[#A1A1AA]">
              <li><a href="/about" onClick={(e) => { e.preventDefault(); handleLink('/about'); }} className="hover:text-white">About</a></li>
              <li><a href="/security" onClick={(e) => { e.preventDefault(); handleLink('/security'); }} className="hover:text-white">Security</a></li>
              <li><a href="/contact" onClick={(e) => { e.preventDefault(); handleLink('/contact'); }} className="hover:text-white">Contact</a></li>
              <li><a href="/login" onClick={(e) => { e.preventDefault(); handleLink(firebaseUser ? '/dashboard' : '/login'); }} className="hover:text-white">{firebaseUser ? 'Console' : 'Log in'}</a></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-white">Legal</h3>
            <ul className="space-y-2.5 text-sm text-[#A1A1AA]">
              <li><a href="/legal/terms" onClick={(e) => { e.preventDefault(); handleLink('/legal/terms'); }} className="hover:text-white">Terms of Service</a></li>
              <li><a href="/legal/privacy" onClick={(e) => { e.preventDefault(); handleLink('/legal/privacy'); }} className="hover:text-white">Privacy Policy</a></li>
              <li><a href="/legal/aup" onClick={(e) => { e.preventDefault(); handleLink('/legal/aup'); }} className="hover:text-white">Acceptable Use</a></li>
            </ul>
          </div>
        </div>
      </footer>

      {!cookieDismissed && (
        <div
          role="dialog"
          aria-label="Storage notice"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-50 sm:max-w-sm bg-[#111113] border border-[#2A2A30] rounded-lg p-4 flex items-start justify-between gap-4"
        >
          <p className="text-xs text-[#D4D4D8] leading-relaxed">
            VARKYRO uses strictly necessary browser storage for authentication state and workspace selection. No third-party advertising trackers are loaded.
          </p>
          <button
            type="button"
            onClick={() => {
              setCookieDismissed(true);
              try {
                localStorage.setItem('varkyro_cookie_ack', '1');
              } catch {
                // ignore
              }
            }}
            className="px-3 py-1.5 text-xs font-medium bg-white text-[#050505] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
