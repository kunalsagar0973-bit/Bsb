import React, { useEffect } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicLayout } from './components/PublicLayout';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AdminPage } from './pages/AdminPage';
import {
  AboutPage,
  ContactPage,
  DevelopersPage,
  DocsPage,
  IntegrationDetailPage,
  IntegrationsPage,
  LegalPage,
  PricingPage,
  ProductsPage,
  SecurityPage,
  ServiceDetailPage,
  StatusPage,
  UnsubscribePage,
} from './pages/PublicPages';
import { ALL_SERVICES, INTEGRATIONS } from './shared/catalog';

const CANONICAL_ORIGIN = 'https://varkyro.com';

function normalizePath(raw: string): string {
  const clean = raw.replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

function getRouteMeta(path: string): { title: string; description: string; noindex?: boolean } {
  if (path === '/') {
    return {
      title: 'VARKYRO — Email Infrastructure. Built for the World.',
      description:
        'Developer-first email infrastructure for transactional API, SMTP relay, real DNS verification, durable queues, webhooks, inbound routing, and analytics.',
    };
  }
  if (path.startsWith('/products/')) {
    const slug = decodeURIComponent(path.slice('/products/'.length));
    const svc = ALL_SERVICES.find((s) => s.slug === slug);
    if (svc) {
      return {
        title: `${svc.name} — VARKYRO`,
        description: `${svc.shortDescription} Status: ${svc.status}.`,
      };
    }
    return {
      title: 'Service — VARKYRO',
      description: 'Architecture, API surface, metering impact, and truthful availability status on VARKYRO.',
    };
  }
  if (path === '/products') {
    return {
      title: 'Products — VARKYRO',
      description: 'Nine core email services and fifteen additional operational modules built on PostgreSQL.',
    };
  }
  if (path.startsWith('/integrations/')) {
    const slug = decodeURIComponent(path.slice('/integrations/'.length));
    const item = INTEGRATIONS.find((i) => i.slug === slug);
    if (item) {
      return {
        title: `${item.name} Integration — VARKYRO`,
        description: `${item.summary} (${item.status})`,
      };
    }
    return {
      title: 'Integrations — VARKYRO',
      description: 'Integration directory detailing supported workflows, credentials, and verified compatibility.',
    };
  }
  if (path === '/integrations') {
    return {
      title: 'Integrations — VARKYRO',
      description: '50-entry integration directory detailing supported workflows, credentials, and honest readiness labels.',
    };
  }
  if (path === '/developers') {
    return {
      title: 'Developers — VARKYRO',
      description: 'Versioned REST API, SMTP relay examples, and honest SDK roadmap for VARKYRO.',
    };
  }
  if (path === '/docs') {
    return {
      title: 'Documentation — VARKYRO',
      description: 'Quickstart, OpenAPI 3.1 reference, DNS verification, webhook HMAC signatures, and error codes.',
    };
  }
  if (path === '/pricing') {
    return {
      title: 'Pricing — VARKYRO',
      description: 'Proposed monthly plans, overage tiers, add-ons, and seven-currency localization.',
    };
  }
  if (path === '/security') {
    return {
      title: 'Security — VARKYRO',
      description: 'Authentication, tenant isolation, SPF/DKIM/DMARC verification, encryption, and abuse controls.',
    };
  }
  if (path === '/status') {
    return {
      title: 'Status — VARKYRO',
      description: 'Live component readiness and published incident history for VARKYRO.',
    };
  }
  if (path === '/about') {
    return { title: 'About — VARKYRO', description: 'Built for reliable, transparent, developer-first email operations.' };
  }
  if (path === '/contact') {
    return { title: 'Contact — VARKYRO', description: 'Reach the VARKYRO team for enterprise inquiries or support.' };
  }
  if (path === '/legal/terms') {
    return { title: 'Terms of Service — VARKYRO', description: 'Terms of Service for the VARKYRO platform.' };
  }
  if (path === '/legal/privacy') {
    return { title: 'Privacy Policy — VARKYRO', description: 'Privacy Policy and data handling practices for VARKYRO.' };
  }
  if (path === '/legal/aup') {
    return { title: 'Acceptable Use Policy — VARKYRO', description: 'Consent-based sending and anti-abuse policy for VARKYRO.' };
  }
  if (path.startsWith('/unsubscribe/')) {
    return {
      title: 'Unsubscribe — VARKYRO',
      description: 'Manage email unsubscribe preferences.',
      noindex: true,
    };
  }
  if (path === '/login' || path === '/signup' || path === '/auth/callback' || path === '/auth/reset-password') {
    return {
      title:
        path === '/auth/reset-password'
          ? 'Reset Password — VARKYRO'
          : path === '/signup'
            ? 'Create account — VARKYRO'
            : 'Sign in — VARKYRO',
      description: 'Access your VARKYRO workspace with Google, GitHub, or email.',
      noindex: true,
    };
  }
  if (path === '/dashboard') {
    return {
      title: 'Console — VARKYRO',
      description: 'Manage domains, API keys, sends, templates, and webhooks.',
      noindex: true,
    };
  }
  if (path === '/admin') {
    return {
      title: 'Admin — VARKYRO',
      description: 'Platform operations, queue control, and backup restore drills.',
      noindex: true,
    };
  }
  return { title: 'Not Found — VARKYRO', description: 'The requested page could not be found.', noindex: true };
}

function NotFoundView() {
  const { navigate } = useApp();
  return (
    <section className="max-w-3xl mx-auto px-6 py-28 text-center space-y-5">
      <div className="font-mono text-xs text-[#8B8B94]">404</div>
      <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white">Page not found</h1>
      <p className="text-sm text-[#A1A1AA]">
        The route you requested does not exist on this VARKYRO deployment.
      </p>
      <div className="pt-2 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-5 py-2.5 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
        >
          Back to Home
        </button>
        <button
          type="button"
          onClick={() => navigate('/docs')}
          className="px-5 py-2.5 text-xs text-[#D4D4D8] border border-[#242429] hover:border-[#3F3F46] rounded-md cursor-pointer"
        >
          Read Docs
        </button>
      </div>
    </section>
  );
}

function RouterView() {
  const { path, navigate, firebaseUser, authLoading, profile, profileLoading } = useApp();
  const normalized = normalizePath(path);

  useEffect(() => {
    const meta = getRouteMeta(normalized);
    const canonicalUrl = `${CANONICAL_ORIGIN}${normalized === '/' ? '/' : normalized}`;
    document.title = meta.title;
    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', meta.description);
    setMeta('meta[name="robots"]', meta.noindex ? 'noindex, nofollow' : 'index, follow');
    setMeta('meta[property="og:title"]', meta.title);
    setMeta('meta[property="og:description"]', meta.description);
    setMeta('meta[property="og:url"]', canonicalUrl);
    setMeta('meta[name="twitter:title"]', meta.title);
    setMeta('meta[name="twitter:description"]', meta.description);
    const canonicalEl = document.querySelector('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.setAttribute('href', canonicalUrl);
  }, [normalized]);

  useEffect(() => {
    if (authLoading) return;
    if ((normalized === '/dashboard' || normalized === '/admin') && !firebaseUser) {
      navigate('/login', true);
    }
    if ((normalized === '/login' || normalized === '/signup') && firebaseUser) {
      navigate('/dashboard', true);
    }
  }, [authLoading, firebaseUser, navigate, normalized]);

  if (
    normalized === '/login' ||
    normalized === '/signup' ||
    normalized === '/auth/callback' ||
    normalized === '/auth/reset-password'
  ) {
    return <LoginPage />;
  }

  if (normalized === '/dashboard') {
    if (authLoading || !firebaseUser) {
      return (
        <div className="min-h-screen bg-[#050505] text-[#A1A1AA] flex items-center justify-center text-sm">
          Checking session...
        </div>
      );
    }
    return <DashboardPage />;
  }

  if (normalized === '/admin') {
    if (authLoading || !firebaseUser || (profileLoading && !profile)) {
      return (
        <div className="min-h-screen bg-[#050505] text-[#A1A1AA] flex items-center justify-center text-sm">
          Verifying administrator access...
        </div>
      );
    }
    if (!profile?.isPlatformAdmin) {
      return (
        <div className="min-h-screen bg-[#050505] text-[#FAFAFA] flex flex-col items-center justify-center px-6 text-center space-y-4">
          <div className="font-mono text-xs text-red-400">403 Forbidden</div>
          <h1 className="font-display text-2xl font-semibold">Administrator access required</h1>
          <p className="text-sm text-[#A1A1AA] max-w-md">
            Your signed-in account does not hold platform administrator privileges.
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer"
          >
            Return to Console
          </button>
        </div>
      );
    }
    return <AdminPage />;
  }

  const unsubMatch = normalized.match(/^\/unsubscribe\/([^/]+)$/);
  if (unsubMatch) {
    return (
      <PublicLayout>
        <UnsubscribePage token={decodeURIComponent(unsubMatch[1]!)} />
      </PublicLayout>
    );
  }

  const serviceMatch = normalized.match(/^\/products\/([^/]+)$/);
  if (serviceMatch) {
    return (
      <PublicLayout>
        <ServiceDetailPage slug={decodeURIComponent(serviceMatch[1]!)} />
      </PublicLayout>
    );
  }

  const integrationMatch = normalized.match(/^\/integrations\/([^/]+)$/);
  if (integrationMatch) {
    return (
      <PublicLayout>
        <IntegrationDetailPage slug={decodeURIComponent(integrationMatch[1]!)} />
      </PublicLayout>
    );
  }

  let page: React.ReactNode;
  switch (normalized) {
    case '/':
      page = <HomePage />;
      break;
    case '/products':
      page = <ProductsPage />;
      break;
    case '/integrations':
      page = <IntegrationsPage />;
      break;
    case '/developers':
      page = <DevelopersPage />;
      break;
    case '/docs':
      page = <DocsPage />;
      break;
    case '/pricing':
      page = <PricingPage />;
      break;
    case '/security':
      page = <SecurityPage />;
      break;
    case '/status':
      page = <StatusPage />;
      break;
    case '/about':
      page = <AboutPage />;
      break;
    case '/contact':
      page = <ContactPage />;
      break;
    case '/legal/terms':
      page = <LegalPage doc="terms" />;
      break;
    case '/legal/privacy':
      page = <LegalPage doc="privacy" />;
      break;
    case '/legal/aup':
      page = <LegalPage doc="aup" />;
      break;
    default:
      page = <NotFoundView />;
  }

  return <PublicLayout>{page}</PublicLayout>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <RouterView />
      </AppProvider>
    </ErrorBoundary>
  );
}
