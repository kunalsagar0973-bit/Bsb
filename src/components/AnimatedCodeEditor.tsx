import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Terminal } from 'lucide-react';
import { CopyButton } from './BrandMark';
import { tokenizeLine, type CodeLanguage } from './CodeWindow';

interface EditorLanguageSpec {
  id: string;
  order: string;
  label: string;
  filename: string;
  runtime: string;
  language: CodeLanguage;
  dotClass: string;
  underlineClass: string;
  progressClass: string;
  caretClass: string;
  accentTextClass: string;
  idempotencyKey: string;
  messageId: string;
  requestId: string;
  code: string;
}

const EDITOR_LANGUAGES: EditorLanguageSpec[] = [
  {
    id: 'nodejs',
    order: '01',
    label: 'Node.js',
    filename: 'send-email.mjs',
    runtime: 'Node.js 18+ · native fetch',
    language: 'js',
    dotClass: 'bg-emerald-400',
    underlineClass: 'bg-emerald-400',
    progressClass: 'bg-emerald-400',
    caretClass: 'bg-emerald-300',
    accentTextClass: 'text-emerald-300',
    idempotencyKey: 'order-94821-node',
    messageId: '8f2e4c90-7b1a-4d3e-9a0b-51c2d8e4f901',
    requestId: 'req_01node8e4b4c219b12',
    code: `// Node.js 18+ · POST /v1/emails (timeout + idempotency)
const baseUrl = process.env.VARKYRO_BASE_URL ?? 'https://your-host';
const apiKey = process.env.VARKYRO_API_KEY;
if (!apiKey) throw new Error('Missing VARKYRO_API_KEY');

const res = await fetch(\`\${baseUrl}/v1/emails\`, {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${apiKey}\`,
    'Idempotency-Key': 'order-94821-node',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    from: 'VARKYRO <noreply@yourdomain.com>',
    to: ['customer@example.com'],
    subject: 'Order #94821 confirmed',
    html: '<p>Your receipt is ready.</p>',
  }),
  signal: AbortSignal.timeout(10_000),
});

const payload = await res.json();
if (!res.ok) throw new Error(\`HTTP \${res.status}: \${payload.error}\`);
console.log(payload.id, payload.status); // "queued"`,
  },
  {
    id: 'python',
    order: '02',
    label: 'Python',
    filename: 'send_email.py',
    runtime: 'Python 3.9+ · requests',
    language: 'python',
    dotClass: 'bg-sky-400',
    underlineClass: 'bg-sky-400',
    progressClass: 'bg-sky-400',
    caretClass: 'bg-sky-300',
    accentTextClass: 'text-sky-300',
    idempotencyKey: 'order-94821-py',
    messageId: '4a71b2d8-3c90-4f11-8e62-90a1c7f2e314',
    requestId: 'req_02pyth3c904f118e62',
    code: `# Python 3.9+ · POST /v1/emails (timeout + error handling)
import os
import requests

base_url = os.environ.get("VARKYRO_BASE_URL", "https://your-host")
api_key = os.environ["VARKYRO_API_KEY"]

try:
    res = requests.post(
        f"{base_url}/v1/emails",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Idempotency-Key": "order-94821-py",
            "Content-Type": "application/json",
        },
        json={
            "from": "VARKYRO <noreply@yourdomain.com>",
            "to": ["customer@example.com"],
            "subject": "Order #94821 confirmed",
            "html": "<p>Your receipt is ready.</p>",
        },
        timeout=10,
    )
    res.raise_for_status()
    print(res.json()["id"], res.json()["status"])
except requests.RequestException as exc:
    raise SystemExit(f"Send failed: {exc}") from exc`,
  },
  {
    id: 'php',
    order: '03',
    label: 'PHP',
    filename: 'send.php',
    runtime: 'PHP 8.1+ · cURL',
    language: 'php',
    dotClass: 'bg-violet-400',
    underlineClass: 'bg-violet-400',
    progressClass: 'bg-violet-400',
    caretClass: 'bg-violet-300',
    accentTextClass: 'text-violet-300',
    idempotencyKey: 'order-94821-php',
    messageId: '6c19e0f4-8d2a-4b57-a319-72d4e8b10c55',
    requestId: 'req_03php8d2a4b57a319',
    code: `<?php
// PHP 8.1+ · POST /v1/emails (cURL with strict timeout)
$baseUrl = getenv('VARKYRO_BASE_URL') ?: 'https://your-host';
$apiKey  = getenv('VARKYRO_API_KEY');
if (!$apiKey) { throw new RuntimeException('Missing API key'); }

$ch = curl_init($baseUrl . '/v1/emails');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . $apiKey,
        'Idempotency-Key: order-94821-php',
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'from' => 'VARKYRO <noreply@yourdomain.com>',
        'to' => ['customer@example.com'],
        'subject' => 'Order #94821 confirmed',
        'html' => '<p>Your receipt is ready.</p>',
    ], JSON_THROW_ON_ERROR),
]);

$body = curl_exec($ch);
$code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
if ($code !== 202) { throw new RuntimeException("HTTP {$code}"); }`,
  },
  {
    id: 'go',
    order: '04',
    label: 'Go',
    filename: 'main.go',
    runtime: 'Go 1.21+ · net/http',
    language: 'go',
    dotClass: 'bg-cyan-400',
    underlineClass: 'bg-cyan-400',
    progressClass: 'bg-cyan-400',
    caretClass: 'bg-cyan-300',
    accentTextClass: 'text-cyan-300',
    idempotencyKey: 'order-94821-go',
    messageId: '2d84a910-5f6c-4a12-9e08-18b3c5d70e92',
    requestId: 'req_04go5f6c4a129e08',
    code: `// Go 1.21+ · POST /v1/emails (context + timeout)
package main

import ("bytes"; "context"; "fmt"; "net/http"; "os"; "time")

func sendEmail(ctx context.Context, body []byte) error {
    url := os.Getenv("VARKYRO_BASE_URL") + "/v1/emails"
    req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
    if err != nil {
        return err
    }
    req.Header.Set("Authorization", "Bearer "+os.Getenv("VARKYRO_API_KEY"))
    req.Header.Set("Idempotency-Key", "order-94821-go")
    req.Header.Set("Content-Type", "application/json")

    client := &http.Client{Timeout: 10 * time.Second}
    resp, err := client.Do(req)
    if err != nil {
        return err
    }
    defer resp.Body.Close()
    if resp.StatusCode != http.StatusAccepted {
        return fmt.Errorf("unexpected status: %d", resp.StatusCode)
    }
    return nil
}`,
  },
  {
    id: 'java',
    order: '05',
    label: 'Java',
    filename: 'SendEmail.java',
    runtime: 'Java 17+ · HttpClient',
    language: 'java',
    dotClass: 'bg-amber-400',
    underlineClass: 'bg-amber-400',
    progressClass: 'bg-amber-400',
    caretClass: 'bg-amber-300',
    accentTextClass: 'text-amber-300',
    idempotencyKey: 'order-94821-java',
    messageId: '9e53c1b2-1a47-4d89-b720-64f9a2e18c30',
    requestId: 'req_05java1a474d89b7',
    code: `// Java 17+ · POST /v1/emails (java.net.http)
import java.net.URI;
import java.net.http.*;
import java.time.Duration;

public final class SendEmail {
    public static String send(String jsonPayload) throws Exception {
        var client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

        var request = HttpRequest.newBuilder()
            .uri(URI.create(System.getenv("VARKYRO_BASE_URL") + "/v1/emails"))
            .timeout(Duration.ofSeconds(10))
            .header("Authorization", "Bearer " + System.getenv("VARKYRO_API_KEY"))
            .header("Idempotency-Key", "order-94821-java")
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(jsonPayload))
            .build();

        var response = client.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 202) {
            throw new IllegalStateException("HTTP " + response.statusCode());
        }
        return response.body();
    }
}`,
  },
  {
    id: 'ruby',
    order: '06',
    label: 'Ruby',
    filename: 'send.rb',
    runtime: 'Ruby 3.1+ · Net::HTTP',
    language: 'ruby',
    dotClass: 'bg-rose-400',
    underlineClass: 'bg-rose-400',
    progressClass: 'bg-rose-400',
    caretClass: 'bg-rose-300',
    accentTextClass: 'text-rose-300',
    idempotencyKey: 'order-94821-rb',
    messageId: '7b06d4e1-9c83-4e25-8a14-35c0b9f42d78',
    requestId: 'req_06ruby9c834e258a',
    code: `# Ruby 3.1+ · POST /v1/emails (Net::HTTP + JSON)
require 'json'
require 'net/http'
require 'uri'

uri = URI("#{ENV.fetch('VARKYRO_BASE_URL')}/v1/emails")
req = Net::HTTP::Post.new(uri)
req['Authorization']   = "Bearer #{ENV.fetch('VARKYRO_API_KEY')}"
req['Idempotency-Key'] = 'order-94821-rb'
req['Content-Type']    = 'application/json'
req.body = JSON.generate(
  from: 'VARKYRO <noreply@yourdomain.com>',
  to: ['customer@example.com'],
  subject: 'Order #94821 confirmed',
  html: '<p>Your receipt is ready.</p>'
)

res = Net::HTTP.start(uri.hostname, uri.port, use_ssl: uri.scheme == 'https', read_timeout: 10) do |http|
  http.request(req)
end

raise "HTTP #{res.code}: #{res.body}" unless res.code == '202'
puts JSON.parse(res.body).slice('id', 'status')`,
  },
];

const HOLD_MS = 2800;
const TICK_MS = 22;
const CHARS_PER_TICK = 14;
const MANUAL_PAUSE_MS = 9000;

function buildSimulatedResponse(spec: EditorLanguageSpec): string {
  return JSON.stringify(
    {
      id: spec.messageId,
      status: 'queued',
      environment: 'test',
      recipientCount: 1,
      suppressedRecipients: [],
      idempotentReplay: false,
      requestId: spec.requestId,
    },
    null,
    2,
  );
}

export function AnimatedCodeEditor() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [charCount, setCharCount] = useState(() => EDITOR_LANGUAGES[0]!.code.length);
  const [isHovered, setIsHovered] = useState(false);

  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const manualPauseUntilRef = useRef<number>(0);

  const spec = EDITOR_LANGUAGES[activeIndex]!;
  const totalChars = spec.code.length;
  const isComplete = reducedMotion || charCount >= totalChars;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      const reduced = mq.matches;
      setReducedMotion(reduced);
      if (reduced) {
        setCharCount(EDITOR_LANGUAGES[activeIndex]!.code.length);
      }
    };
    sync();
    // Kick off typing animation from 0 on initial mount when motion is allowed
    if (!mq.matches) {
      setCharCount(0);
    }
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // Update progress bar transform via ref (zero inline JSX style)
  useEffect(() => {
    const el = progressBarRef.current;
    if (!el) return;
    const ratio = totalChars > 0 ? Math.min(1, Math.max(0.02, charCount / totalChars)) : 1;
    el.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }, [charCount, totalChars]);

  // Progressive typing loop + smooth sequential auto-advance across all 6 languages
  useEffect(() => {
    if (reducedMotion) return;

    if (charCount < totalChars) {
      const timer = window.setTimeout(() => {
        setCharCount((prev) => Math.min(totalChars, prev + CHARS_PER_TICK));
      }, TICK_MS);
      return () => window.clearTimeout(timer);
    }

    // Typing finished — wait HOLD_MS, unless hovered or recently clicked manually
    const now = Date.now();
    const extraWait = Math.max(0, manualPauseUntilRef.current - now);
    if (isHovered) return;

    const timer = window.setTimeout(() => {
      if (Date.now() < manualPauseUntilRef.current) return;
      setActiveIndex((prev) => (prev + 1) % EDITOR_LANGUAGES.length);
      setCharCount(0);
    }, Math.max(HOLD_MS, extraWait));

    return () => window.clearTimeout(timer);
  }, [activeIndex, charCount, totalChars, isHovered, reducedMotion]);

  const handleSelectTab = (idx: number) => {
    manualPauseUntilRef.current = Date.now() + MANUAL_PAUSE_MS;
    setActiveIndex(idx);
    setCharCount(reducedMotion ? EDITOR_LANGUAGES[idx]!.code.length : 0);
  };

  const visibleCode = isComplete ? spec.code : spec.code.slice(0, charCount);
  const visibleLines = useMemo(() => {
    const split = visibleCode.split('\n');
    return split.map((line) => tokenizeLine(line, spec.language));
  }, [visibleCode, spec.language]);

  const responseLines = useMemo(() => {
    return buildSimulatedResponse(spec)
      .split('\n')
      .map((line) => tokenizeLine(line, 'json'));
  }, [spec]);

  const hasAuth = visibleCode.includes('Authorization');
  const hasIdem = visibleCode.includes('Idempotency-Key');
  const hasTimeout = visibleCode.includes('10');
  const hasErrorGuard = isComplete;

  return (
    <div
      data-theme-keep="dark"
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      className="rgb-card rounded-xl bg-[#07070A] border border-[#202029] overflow-hidden shadow-[0_24px_80px_-28px_rgba(56,189,248,0.22)]"
    >
      {/* Top IDE Tab Bar */}
      <div className="bg-[#0B0B10] border-b border-[#1A1A22] px-3 sm:px-4 flex items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Programming languages in sequential editor preview"
          className="flex items-center gap-0.5 overflow-x-auto no-scrollbar min-w-0"
        >
          <div className="hidden md:flex items-center gap-1.5 pr-3.5 mr-2 border-r border-[#1D1D25] shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2A2A34]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#2A2A34]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#2A2A34]" />
          </div>
          {EDITOR_LANGUAGES.map((item, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`editor-tab-${item.id}`}
                aria-selected={active}
                aria-controls="editor-code-panel"
                onClick={() => handleSelectTab(idx)}
                className={`relative px-3 py-3 text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active ? 'text-white' : 'text-[#8B8B98] hover:text-[#E4E4EC]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-opacity ${item.dotClass} ${
                    active ? 'opacity-100' : 'opacity-35'
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
                {active && (
                  <span
                    className={`absolute inset-x-1.5 bottom-0 h-[2px] rounded-full ${item.underlineClass}`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 shrink-0 py-2">
          <span className="hidden lg:inline font-mono text-[11px] text-[#7A7A88]">
            {spec.filename}
          </span>
          <CopyButton value={spec.code} label={`Copy ${spec.label}`} />
        </div>
      </div>

      {/* Typing Progress Bar (ref-driven transform, zero inline JSX style) */}
      <div className="h-[2px] w-full bg-[#121218] overflow-hidden" aria-hidden="true">
        <div
          ref={progressBarRef}
          className={`h-full w-full origin-left transition-transform duration-75 ease-linear ${spec.progressClass}`}
        />
      </div>

      {/* Main Split Editor Body */}
      <div
        id="editor-code-panel"
        role="tabpanel"
        aria-labelledby={`editor-tab-${spec.id}`}
        className="grid lg:grid-cols-12"
      >
        {/* Code Pane */}
        <div className="lg:col-span-7 relative overflow-x-auto bg-[#07070A] min-w-0">
          <div className="px-4 sm:px-5 pt-3.5 pb-1 flex items-center justify-between gap-2 text-[11px] font-mono text-[#6F6F7D]">
            <span>
              {spec.order} / 06 · <span className={spec.accentTextClass}>{spec.filename}</span>
            </span>
            <span className="truncate">{spec.runtime}</span>
          </div>
          <pre className="p-4 sm:px-5 sm:pb-5 sm:pt-2 text-[11.5px] sm:text-[12.5px] leading-[1.68] font-mono min-h-[420px] sm:min-h-[470px]">
            <code>
              {visibleLines.map((lineTokens, idx) => {
                const isLastLine = idx === visibleLines.length - 1;
                return (
                  <div
                    key={idx}
                    className={`flex min-w-max rounded-xs ${
                      isLastLine && !isComplete ? 'bg-white/[0.035]' : ''
                    }`}
                  >
                    <span
                      className="w-7 pr-3 text-right text-[#3B3B47] select-none shrink-0 tabular-nums"
                      aria-hidden="true"
                    >
                      {idx + 1}
                    </span>
                    <span className="flex-1 whitespace-pre">
                      {lineTokens.map((tok, ti) => (
                        <span key={ti} className={tok.cls}>
                          {tok.text}
                        </span>
                      ))}
                      {isLastLine && !reducedMotion && (
                        <span
                          className={`inline-block w-[7px] h-[14px] align-middle ml-0.5 rounded-[1px] animate-caret ${spec.caretClass}`}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </div>
                );
              })}
            </code>
          </pre>
        </div>

        {/* Synchronized Simulated Response Pane */}
        <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-[#1A1A22] bg-[#0A0A0F] flex flex-col justify-between min-w-0">
          <div className="p-4 sm:p-5 space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#181820]">
              <div className="inline-flex items-center gap-2 text-xs font-mono text-white">
                <Terminal className="w-3.5 h-3.5 text-[#8B8B98]" />
                <span>POST /v1/emails</span>
              </div>
              <span
                className={`font-mono text-[11px] font-medium transition-colors ${
                  isComplete ? 'text-emerald-400' : 'text-[#7A7A88]'
                }`}
              >
                {isComplete ? '202 Accepted (simulated)' : 'Typing request...'}
              </span>
            </div>

            {/* Request guardrails checklist lighting up in sync with typed code */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11.5px]">
              {[
                { label: 'Bearer auth header', ready: hasAuth },
                { label: 'Idempotency-Key', ready: hasIdem },
                { label: '10s request timeout', ready: hasTimeout },
                { label: 'HTTP status guard', ready: hasErrorGuard },
              ].map((check) => (
                <div
                  key={check.label}
                  className={`flex items-center gap-1.5 transition-colors duration-200 ${
                    check.ready ? 'text-[#E4E4EC]' : 'text-[#52525E]'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                      check.ready ? 'text-emerald-400' : 'text-[#32323D]'
                    }`}
                  />
                  <span className="truncate">{check.label}</span>
                </div>
              ))}
            </div>

            {/* Simulated response headers & JSON body */}
            <div className="rounded-lg bg-[#060609] border border-[#191922] overflow-hidden">
              <div className="px-3.5 py-2 border-b border-[#15151D] flex items-center justify-between text-[11px] font-mono text-[#7A7A88]">
                <span>Simulated response body</span>
                <span>{isComplete ? 'application/json' : 'waiting'}</span>
              </div>
              <div
                className={`p-3.5 font-mono text-[11.5px] leading-[1.68] overflow-x-auto transition-opacity duration-300 ${
                  isComplete ? 'opacity-100' : 'opacity-30'
                }`}
              >
                <div className="text-[10.5px] text-[#6B6B7A] pb-2 mb-2 border-b border-[#14141B] space-y-0.5">
                  <div>x-request-id: {spec.requestId}</div>
                  <div>x-ratelimit-remaining: 119</div>
                  <div>idempotency-key: {spec.idempotencyKey}</div>
                </div>
                <pre className="whitespace-pre">
                  <code>
                    {responseLines.map((lineTokens, idx) => (
                      <div key={idx}>
                        {lineTokens.map((tok, ti) => (
                          <span key={ti} className={tok.cls}>
                            {tok.text}
                          </span>
                        ))}
                      </div>
                    ))}
                  </code>
                </pre>
              </div>
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3 border-t border-[#181820] bg-[#07070B] text-[11px] text-[#848492] leading-relaxed">
            <span className="text-[#C8C8D4] font-medium">Simulated code demonstration</span> — preview only, not executed on the server. Hover or select any tab to inspect a language at your own pace.
          </div>
        </div>
      </div>

      {/* Bottom Sequence Strip */}
      <div className="px-4 py-2.5 border-t border-[#181820] bg-[#09090D] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#767684]">
        <span>
          Sequential cycle: {EDITOR_LANGUAGES.map((l) => l.label).join(' → ')}
        </span>
        <span>
          {reducedMotion
            ? 'Reduced motion active · select any tab'
            : isHovered
            ? 'Paused while hovering'
            : `Auto-advancing · ${spec.order} of 06`}
        </span>
      </div>
    </div>
  );
}
