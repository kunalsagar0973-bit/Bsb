import React, { useMemo } from 'react';
import { CopyButton } from './BrandMark';

export type CodeLanguage = 'js' | 'python' | 'php' | 'go' | 'java' | 'ruby' | 'bash' | 'json' | 'generic';

export interface CodeToken {
  text: string;
  cls: string;
}

const JS_KEYWORDS = new Set([
  'async', 'await', 'const', 'let', 'var', 'function', 'return', 'if', 'else',
  'try', 'catch', 'finally', 'throw', 'new', 'import', 'from', 'export', 'true',
  'false', 'null', 'undefined', 'typeof', 'for', 'of', 'in',
]);

const PY_KEYWORDS = new Set([
  'import', 'from', 'as', 'def', 'return', 'if', 'elif', 'else', 'try', 'except',
  'finally', 'raise', 'with', 'for', 'in', 'True', 'False', 'None', 'and', 'or',
  'not', 'async', 'await', 'class',
]);

const PHP_KEYWORDS = new Set([
  'php', 'use', 'namespace', 'function', 'return', 'if', 'else', 'elseif', 'try',
  'catch', 'finally', 'throw', 'new', 'echo', 'array', 'true', 'false', 'null',
  'const', 'public', 'private', 'protected', 'class', 'foreach', 'as', 'require',
]);

const GO_KEYWORDS = new Set([
  'package', 'import', 'func', 'return', 'var', 'const', 'type', 'struct', 'map',
  'interface', 'if', 'else', 'for', 'range', 'defer', 'go', 'select', 'case',
  'default', 'nil', 'true', 'false', 'any', 'string', 'int', 'error', 'byte',
]);

const JAVA_KEYWORDS = new Set([
  'import', 'package', 'public', 'private', 'protected', 'class', 'interface',
  'static', 'final', 'void', 'return', 'if', 'else', 'try', 'catch', 'finally',
  'throw', 'throws', 'new', 'var', 'true', 'false', 'null', 'int', 'long', 'boolean',
]);

const RUBY_KEYWORDS = new Set([
  'require', 'require_relative', 'def', 'end', 'class', 'module', 'if', 'elsif',
  'else', 'unless', 'begin', 'rescue', 'ensure', 'raise', 'return', 'do', 'yield',
  'true', 'false', 'nil', 'and', 'or', 'not', 'puts',
]);

const GENERIC_KEYWORDS = new Set([
  'package', 'func', 'var', 'const', 'return', 'if', 'else', 'for', 'range',
  'use', 'let', 'mut', 'await', 'async', 'fn', 'new', 'public', 'private',
  'class', 'true', 'false', 'null', 'nil', 'require', 'end', 'do', 'echo',
  'import', 'static', 'void', 'string', 'int', 'try', 'catch', 'throw',
  'using', 'namespace', 'struct', 'impl', 'match', 'pub', 'mod', 'final',
]);

export function tokenizeLine(line: string, lang: CodeLanguage): CodeToken[] {
  const tokens: CodeToken[] = [];
  let i = 0;
  const n = line.length;

  const push = (text: string, cls: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.cls === cls) {
      prev.text += text;
    } else {
      tokens.push({ text, cls });
    }
  };

  while (i < n) {
    const ch = line[i]!;
    const next = line[i + 1] ?? '';

    // PHP opening tag
    if (lang === 'php' && ch === '<' && line.slice(i, i + 5) === '<?php') {
      push('<?php', 'text-rose-300 font-medium');
      i += 5;
      continue;
    }

    // Line comments
    const isSlashComment =
      (lang === 'js' || lang === 'php' || lang === 'go' || lang === 'java' || lang === 'generic') &&
      ch === '/' &&
      next === '/';
    const isHashComment =
      (lang === 'python' || lang === 'ruby' || lang === 'bash' || lang === 'php') && ch === '#';
    if (isSlashComment || isHashComment) {
      push(line.slice(i), 'text-[#636674] italic');
      break;
    }

    // Strings (', ", `)
    if (ch === '"' || ch === "'" || ((lang === 'js' || lang === 'go') && ch === '`')) {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      const literal = line.slice(i, j);
      const after = line.slice(j).trimStart();
      if ((lang === 'json' || lang === 'js') && after.startsWith(':')) {
        push(literal, 'text-sky-200');
      } else {
        push(literal, 'text-emerald-300');
      }
      i = j;
      continue;
    }

    // Python f-string prefix
    if (lang === 'python' && (ch === 'f' || ch === 'r') && (next === '"' || next === "'")) {
      push(ch, 'text-violet-300');
      i++;
      continue;
    }

    // Ruby symbols (:from)
    if (lang === 'ruby' && ch === ':' && /[A-Za-z_]/.test(next) && (i === 0 || line[i - 1] !== ':')) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_?!]/.test(line[j]!)) j++;
      push(line.slice(i, j), 'text-cyan-200');
      i = j;
      continue;
    }

    // Bash CLI flags
    if (lang === 'bash' && ch === '-' && /[A-Za-z-]/.test(next) && (i === 0 || /\s/.test(line[i - 1]!))) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9-]/.test(line[j]!)) j++;
      push(line.slice(i, j), 'text-amber-300');
      i = j;
      continue;
    }

    // Numbers
    if (/\d/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]!))) {
      let j = i;
      while (j < n && /[\d_.]/.test(line[j]!)) j++;
      push(line.slice(i, j), 'text-amber-300');
      i = j;
      continue;
    }

    // PHP variables ($response)
    if (lang === 'php' && ch === '$' && /[A-Za-z_]/.test(next)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(line[j]!)) j++;
      push(line.slice(i, j), 'text-cyan-200');
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(line[j]!)) j++;
      const word = line.slice(i, j);
      const isJsonBool = lang === 'json' && (word === 'true' || word === 'false' || word === 'null');
      const isKw =
        (lang === 'js' && JS_KEYWORDS.has(word)) ||
        (lang === 'python' && PY_KEYWORDS.has(word)) ||
        (lang === 'php' && PHP_KEYWORDS.has(word)) ||
        (lang === 'go' && GO_KEYWORDS.has(word)) ||
        (lang === 'java' && JAVA_KEYWORDS.has(word)) ||
        (lang === 'ruby' && RUBY_KEYWORDS.has(word)) ||
        (lang === 'generic' && GENERIC_KEYWORDS.has(word)) ||
        (lang === 'bash' && word === 'curl');

      if (isJsonBool) {
        push(word, 'text-amber-300');
      } else if (isKw) {
        push(word, 'text-violet-300 font-medium');
      } else if (line[j] === '(') {
        push(word, 'text-sky-300');
      } else if (/^[A-Z][A-Z0-9_]+$/.test(word)) {
        push(word, 'text-cyan-200');
      } else if (/^[A-Z][A-Za-z0-9]+$/.test(word)) {
        push(word, 'text-blue-200');
      } else {
        push(word, 'text-[#D4D4DC]');
      }
      i = j;
      continue;
    }

    // Punctuation & whitespace
    push(ch, 'text-[#71717F]');
    i++;
  }

  return tokens.length ? tokens : [{ text: ' ', cls: '' }];
}

interface CodeWindowProps {
  code: string;
  language: CodeLanguage;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  showLineNumbers?: boolean;
  className?: string;
  copyLabel?: string;
}

export function CodeWindow({
  code,
  language,
  title,
  subtitle,
  footer,
  showLineNumbers = true,
  className = '',
  copyLabel = 'Copy',
}: CodeWindowProps) {
  const lines = useMemo(() => {
    const raw = code.split('\n');
    return raw.map((line) => tokenizeLine(line, language));
  }, [code, language]);

  return (
    <div data-theme-keep="dark" className={`rgb-card bg-[#08080B] border border-[#1E1E26] rounded-xl flex flex-col overflow-hidden min-w-0 ${className}`}>
      <div className="px-4 py-3 border-b border-[#191920] bg-[#0B0B0F] flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="hidden sm:flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-[#27272E]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#27272E]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#27272E]" />
          </div>
          <div className="flex items-center gap-2 min-w-0 font-mono text-xs truncate">
            <span className="text-white font-medium truncate">{title}</span>
            {subtitle && (
              <>
                <span className="text-[#3F3F48] shrink-0" aria-hidden="true">·</span>
                <span className="text-[#8B8B96] truncate hidden sm:inline">{subtitle}</span>
              </>
            )}
          </div>
        </div>
        <CopyButton value={code} label={copyLabel} />
      </div>

      <div className="relative overflow-x-auto flex-1">
        <div className="code-scan-bar" aria-hidden="true" />
        <pre className="relative z-[1] p-4 sm:p-5 text-[11.5px] sm:text-[12.5px] leading-[1.7] font-mono min-w-0">
          <code>
            {lines.map((lineTokens, idx) => (
              <div key={idx} className="flex min-w-max rounded-xs hover:bg-white/[0.03] transition-colors">
                {showLineNumbers && (
                  <span
                    className="w-7 pr-3 text-right text-[#3F3F4A] select-none shrink-0 tabular-nums"
                    aria-hidden="true"
                  >
                    {idx + 1}
                  </span>
                )}
                <span className="flex-1 whitespace-pre">
                  {lineTokens.map((tok, ti) => (
                    <span key={ti} className={tok.cls}>
                      {tok.text}
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </code>
        </pre>
      </div>

      {footer && (
        <div className="px-4 sm:px-5 py-2.5 border-t border-[#191920] bg-[#060609] text-[11.5px] text-[#8B8B96]">
          {footer}
        </div>
      )}
    </div>
  );
}
