import type { ReactNode } from 'react';
import type { RunView } from '@reprolab/shared';
import { statusLook, type StatusLook } from '../lib/runText';
import { AlertIcon, CheckIcon, ClockIcon, CrossIcon, DashIcon } from './icons';

/**
 * The design system's building blocks. Pages are made from these, so the
 * whole site shares one look. Colours, type sizes and radii come from the
 * tokens in index.css. Nothing here uses a raw colour value.
 *
 * The rules, in short:
 *  - One filled (primary) button per screen. Everything else is secondary.
 *  - Every control is at least 44px tall, so it is easy to tap.
 *  - A status is never shown by colour alone: it always has an icon and words.
 *  - Text lines stay under about 70 characters.
 */

export type Tone = StatusLook['tone'];

const BUTTON_BASE =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control px-4 text-sm font-semibold transition-colors duration-150 disabled:cursor-not-allowed';

const BUTTON_VARIANT = {
  /** The one main action on a screen. */
  primary: 'bg-brand text-on-brand hover:bg-brand-strong disabled:bg-sunken disabled:text-ink-2',
  /** Any other action. */
  secondary:
    'border border-line-strong bg-surface text-ink hover:bg-sunken disabled:border-line disabled:bg-sunken disabled:text-ink-2',
} as const;

/** Class names for a button, or for a link that should look like one. */
export function buttonClass(variant: keyof typeof BUTTON_VARIANT = 'secondary'): string {
  return `${BUTTON_BASE} ${BUTTON_VARIANT[variant]}`;
}

/** A text link. Underlined, so it does not depend on colour. */
export const LINK =
  'font-medium text-brand underline decoration-1 underline-offset-[3px] hover:decoration-2';

/** Quieter text: helper lines, captions, table headers. */
export const MUTED = 'text-ink-2';

/** The longest comfortable line of text. */
export const MEASURE = 'max-w-[68ch]';

/** A raised surface that holds one thing: a verdict, a table, a list. */
export function Panel({
  children,
  className = '',
  labelledBy,
  as: Tag = 'section',
}: {
  children: ReactNode;
  className?: string;
  labelledBy?: string;
  as?: 'section' | 'div' | 'aside';
}) {
  return (
    <Tag
      aria-labelledby={labelledBy}
      className={`rounded-panel border border-line bg-surface p-5 sm:p-6 ${className}`}
    >
      {children}
    </Tag>
  );
}

export function PanelHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-lg font-semibold">
      {children}
    </h2>
  );
}

/** The top of a page: its title and one or two sentences about it. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="space-y-3">
      {/* tabIndex lets the app move keyboard focus here after a page change. */}
      <h1 id="page-title" tabIndex={-1} className="text-3xl font-semibold tracking-tight sm:text-4xl">
        {title}
      </h1>
      {children !== undefined && <p className={`text-lg ${MUTED} ${MEASURE}`}>{children}</p>}
    </header>
  );
}

const TONE_CLASS: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink',
  active: 'bg-brand-soft text-brand',
  good: 'bg-good-soft text-good',
  bad: 'bg-bad-soft text-bad',
  warn: 'bg-warn-soft text-warn',
};

function ToneIcon({ tone }: { tone: Tone }) {
  const className = 'size-4';
  switch (tone) {
    case 'good':
      return <CheckIcon className={className} />;
    case 'bad':
      return <CrossIcon className={className} />;
    case 'warn':
      return <AlertIcon className={className} />;
    case 'active':
      return <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-current" />;
    case 'neutral':
      return <DashIcon className={className} />;
  }
}

/** A short status word with an icon. The icon's shape differs for every tone. */
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-sm leading-none font-semibold whitespace-nowrap ${TONE_CLASS[tone]}`}
    >
      <ToneIcon tone={tone} />
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: RunView['status'] }) {
  const look = statusLook(status);
  return <Badge tone={look.tone}>{look.label}</Badge>;
}

const CALLOUT_CLASS = {
  warn: 'border-warn bg-warn-soft',
  bad: 'border-bad bg-bad-soft',
  info: 'border-brand bg-brand-soft',
} as const;

/** A message that needs to be noticed: a recording label, a problem, a limit. */
export function Callout({
  tone,
  role,
  children,
}: {
  tone: keyof typeof CALLOUT_CLASS;
  /** "alert" for a problem that just happened, "note" for a standing remark. */
  role?: 'alert' | 'note' | 'status';
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className={`flex gap-3 rounded-control border-l-4 px-4 py-3 text-sm text-ink ${CALLOUT_CLASS[tone]}`}
    >
      <span className={tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-brand'}>
        {tone === 'info' ? <ClockIcon /> : <AlertIcon />}
      </span>
      <div className="min-w-0 flex-1 space-y-2">{children}</div>
    </div>
  );
}

/** What a page shows when there is nothing to list yet, and what to do next. */
export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel as="div" className="border-dashed">
      <p className="text-lg font-semibold">{title}</p>
      <div className={`mt-2 text-sm ${MUTED} ${MEASURE}`}>{children}</div>
    </Panel>
  );
}

/** A quiet line for "Loading…" and similar. Announced to screen readers. */
export function StatusLine({ children }: { children: ReactNode }) {
  return (
    <p role="status" className={`text-sm ${MUTED}`}>
      {children}
    </p>
  );
}
