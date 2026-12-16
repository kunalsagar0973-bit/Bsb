import React from 'react';

export type SpotlightAccent =
  | 'blue'
  | 'cyan'
  | 'indigo'
  | 'purple'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'multi';

const ACCENT_CLASS_MAP: Record<SpotlightAccent, string> = {
  blue: 'spotlight-card accent-blue',
  cyan: 'spotlight-card accent-cyan',
  indigo: 'spotlight-card accent-indigo',
  purple: 'spotlight-card accent-purple',
  emerald: 'spotlight-card accent-emerald',
  amber: 'spotlight-card accent-amber',
  rose: 'spotlight-card accent-rose',
  multi: 'rgb-card',
};

export const ACCENT_TEXT_MAP: Record<Exclude<SpotlightAccent, 'multi'>, string> = {
  blue: 'text-blue-400',
  cyan: 'text-cyan-300',
  indigo: 'text-indigo-400',
  purple: 'text-purple-400',
  emerald: 'text-emerald-400',
  amber: 'text-amber-300',
  rose: 'text-rose-400',
};

export const ACCENT_BAR_MAP: Record<Exclude<SpotlightAccent, 'multi'>, string> = {
  blue: 'bg-blue-400',
  cyan: 'bg-cyan-300',
  indigo: 'bg-indigo-400',
  purple: 'bg-purple-400',
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-300',
  rose: 'bg-rose-400',
};

export function accentClass(accent: SpotlightAccent): string {
  return ACCENT_CLASS_MAP[accent];
}

/**
 * Updates CSS custom properties directly on the DOM element for zero-inline-JSX
 * radial spotlight tracking on both pointer hover and mobile touch interactions.
 */
export function handleSpotlightMove<T extends HTMLElement>(e: React.PointerEvent<T>): void {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const x = Math.round(e.clientX - rect.left);
  const y = Math.round(e.clientY - rect.top);
  el.style.setProperty('--spot-x', `${x}px`);
  el.style.setProperty('--spot-y', `${y}px`);
}

export function handleSpotlightTouch<T extends HTMLElement>(e: React.PointerEvent<T>): void {
  if (e.pointerType !== 'touch') return;
  handleSpotlightMove(e);
  const el = e.currentTarget;
  el.setAttribute('data-spot-active', 'true');
  window.setTimeout(() => {
    el.removeAttribute('data-spot-active');
  }, 520);
}

interface SpotlightBaseProps {
  accent?: SpotlightAccent;
  className?: string;
  children: React.ReactNode;
}

type SpotlightDivProps = SpotlightBaseProps &
  Omit<React.HTMLAttributes<HTMLDivElement>, 'className' | 'children'> & {
    as?: 'div';
  };

type SpotlightButtonProps = SpotlightBaseProps &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children'> & {
    as: 'button';
  };

type SpotlightAnchorProps = SpotlightBaseProps &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'className' | 'children'> & {
    as: 'a';
  };

export type SpotlightCardProps = SpotlightDivProps | SpotlightButtonProps | SpotlightAnchorProps;

export function SpotlightCard(props: SpotlightCardProps) {
  if (props.as === 'button') {
    const { as: _as, accent = 'cyan', className = '', children, onPointerMove, onPointerDown, type = 'button', ...rest } = props;
    return (
      <button
        type={type}
        {...rest}
        onPointerMove={(e) => {
          handleSpotlightMove(e);
          onPointerMove?.(e);
        }}
        onPointerDown={(e) => {
          handleSpotlightTouch(e);
          onPointerDown?.(e);
        }}
        className={`${accentClass(accent)} ${className}`}
      >
        {children}
      </button>
    );
  }

  if (props.as === 'a') {
    const { as: _as, accent = 'cyan', className = '', children, onPointerMove, onPointerDown, ...rest } = props;
    return (
      <a
        {...rest}
        onPointerMove={(e) => {
          handleSpotlightMove(e);
          onPointerMove?.(e);
        }}
        onPointerDown={(e) => {
          handleSpotlightTouch(e);
          onPointerDown?.(e);
        }}
        className={`${accentClass(accent)} ${className}`}
      >
        {children}
      </a>
    );
  }

  const { as: _as, accent = 'cyan', className = '', children, onPointerMove, onPointerDown, ...rest } = props;
  return (
    <div
      {...rest}
      onPointerMove={(e) => {
        handleSpotlightMove(e);
        onPointerMove?.(e);
      }}
      onPointerDown={(e) => {
        handleSpotlightTouch(e);
        onPointerDown?.(e);
      }}
      className={`${accentClass(accent)} ${className}`}
    >
      {children}
    </div>
  );
}
