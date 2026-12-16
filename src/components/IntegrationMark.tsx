import React from 'react';
import {
  Activity,
  Bell,
  Cloud,
  Code2,
  CreditCard,
  Database,
  FileText,
  Globe,
  Headphones,
  Layers,
  Mail,
  MessageSquare,
  Send,
  Shield,
  ShoppingBag,
  Users,
  Workflow,
  Wrench,
} from 'lucide-react';

const MONOGRAM_OVERRIDES: Record<string, string> = {
  google: 'G',
  github: 'GH',
  microsoft: 'MS',
  amazon: 'AZ',
  resend: 'RS',
  smtp: 'ST',
  razorpay: 'RP',
  paddle: 'PD',
  postgresql: 'PG',
  nodejs: 'JS',
  python: 'PY',
  nextjs: 'NX',
  express: 'EX',
  cloudflare: 'CF',
  route53: 'R53',
  vercel: 'VC',
  supabase: 'SB',
  firebase: 'FB',
  shopify: 'SH',
  flipkart: 'FK',
  meesho: 'ME',
  myntra: 'MY',
  woocommerce: 'WC',
  stripe: 'SR',
  zoho: 'ZH',
  hubspot: 'HS',
  salesforce: 'SF',
  slack: 'SL',
  discord: 'DC',
  zapier: 'ZP',
  make: 'MK',
  n8n: 'N8',
  postman: 'PM',
  sentry: 'SN',
  datadog: 'DD',
  grafana: 'GF',
  docker: 'DK',
  kubernetes: 'K8S',
  go: 'GO',
  php: 'PHP',
  ruby: 'RB',
  java: 'JV',
  rust: 'RS',
  dotnet: '.NET',
  twilio: 'TW',
  intercom: 'IC',
  zendesk: 'ZD',
  freshdesk: 'FD',
  linear: 'LN',
  notion: 'NT',
};

function getCategoryIcon(category: string) {
  switch (category) {
    case 'Identity & DNS':
    case 'Identity & Developer':
      return Shield;
    case 'DNS':
      return Globe;
    case 'Delivery Provider':
      return Send;
    case 'Payments':
      return CreditCard;
    case 'Database':
      return Database;
    case 'Language':
    case 'Framework':
      return Code2;
    case 'Commerce':
    case 'Commerce & Cloud':
      return ShoppingBag;
    case 'CRM':
      return Users;
    case 'Automation':
      return Workflow;
    case 'Operations':
      return Bell;
    case 'Observability':
      return Activity;
    case 'Infrastructure':
      return Layers;
    case 'Hosting':
      return Cloud;
    case 'Support':
      return Headphones;
    case 'Messaging':
      return MessageSquare;
    case 'Productivity':
      return FileText;
    case 'Developer Tools':
      return Wrench;
    default:
      return Mail;
  }
}

// Neutral architectural mark (never uses trademarked partner badges that imply endorsement)
export function IntegrationMark({
  slug,
  name,
  category,
  compact = false,
}: {
  slug: string;
  name: string;
  category: string;
  compact?: boolean;
}) {
  const code = MONOGRAM_OVERRIDES[slug] ?? name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  const Icon = getCategoryIcon(category);

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-md bg-[#121215] border border-[#242429] text-[#FAFAFA] font-mono font-semibold shrink-0 select-none ${
        compact ? 'w-8 h-8 text-[10px]' : 'w-9 h-9 text-[11px]'
      }`}
      aria-hidden="true"
    >
      <span className="tracking-tight">{code}</span>
      <Icon className="w-2.5 h-2.5 text-[#71717A] absolute -bottom-1 -right-1 bg-[#0A0A0B] rounded-[2px]" />
    </div>
  );
}

// Crisp monochrome icons strictly for the two permitted OAuth login buttons (Google & GitHub)
export function GoogleMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M21.8 12.23c0-.72-.06-1.41-.19-2.07H12v3.92h5.49a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.05-4.4 3.05-7.49Z" />
      <path d="M12 22c2.76 0 5.07-.91 6.76-2.48l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.2 10.2 0 0 0 12 22Z" />
      <path d="M6.28 13.73A6.12 6.12 0 0 1 5.96 12c0-.6.11-1.19.32-1.73V7.63H2.87A10.2 10.2 0 0 0 1.8 12c0 1.65.4 3.21 1.07 4.37l3.41-2.64Z" />
      <path d="M12 6.06c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2a10.2 10.2 0 0 0-9.13 5.63l3.41 2.64c.81-2.41 3.06-4.21 5.72-4.21Z" />
    </svg>
  );
}

export function GitHubMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.475 2 2 6.588 2 12.253c0 4.53 2.862 8.372 6.837 9.727.5.095.688-.222.688-.493 0-.244-.013-1.056-.013-1.915-2.512.473-3.162-.622-3.362-1.193-.113-.295-.6-1.208-1.025-1.45-.35-.193-.85-.669-.013-.682.788-.013 1.35.744 1.538 1.051.9 1.55 2.337 1.114 2.912.844.088-.669.35-1.119.638-1.375-2.225-.257-4.55-1.14-4.55-5.063 0-1.115.387-2.036 1.025-2.752-.1-.257-.45-1.307.1-2.716 0 0 .837-.27 2.75 1.051A9.38 9.38 0 0 1 12 6.956c.85 0 1.7.116 2.5.347 1.912-1.335 2.75-1.051 2.75-1.051.55 1.409.2 2.459.1 2.716.637.716 1.025 1.624 1.025 2.752 0 3.936-2.337 4.806-4.562 5.063.362.319.675.935.675 1.894 0 1.369-.013 2.469-.013 2.815 0 .271.188.6.688.493C19.138 20.625 22 16.77 22 12.253 22 6.588 17.525 2 12 2Z"
      />
    </svg>
  );
}
