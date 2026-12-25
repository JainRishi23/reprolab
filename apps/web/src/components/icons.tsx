import type { ReactNode } from 'react';

/**
 * The site's icons. One small set, drawn the same way: a 20 by 20 box, lines
 * 1.75 wide, round ends. They are decoration next to a text label, so they are
 * hidden from screen readers. A control with no visible text gets its name
 * from an aria-label on the control, not from the icon.
 */
function Icon({ children, className = 'size-5' }: { children: ReactNode; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {children}
    </svg>
  );
}

interface IconProps {
  className?: string;
}

export function CheckIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 10.5l3.5 3.5 7.5-8" />
    </Icon>
  );
}

export function CrossIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
    </Icon>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 5.5v5.5M10 14.25v.25" />
    </Icon>
  );
}

export function DashIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.5 10h9" />
    </Icon>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10" cy="10" r="6.75" />
      <path d="M10 6.5V10l2.5 1.75" />
    </Icon>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10" cy="10" r="3.25" />
      <path d="M10 2.5v1.75M10 15.75v1.75M2.5 10h1.75M15.75 10h1.75M4.7 4.7l1.25 1.25M14.05 14.05l1.25 1.25M4.7 15.3l1.25-1.25M14.05 5.95l1.25-1.25" />
    </Icon>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M16.5 11.75A6.75 6.75 0 018.25 3.5a6.75 6.75 0 108.25 8.25z" />
    </Icon>
  );
}

export function ExternalIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 4.5H4.5v11h11V12M11.5 4.5h4v4M15.5 4.5l-6.5 6.5" />
    </Icon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="7" y="7" width="9" height="9" rx="1.5" />
      <path d="M13 7V5.5A1.5 1.5 0 0011.5 4h-6A1.5 1.5 0 004 5.5v6A1.5 1.5 0 005.5 13H7" />
    </Icon>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 4.75v10.5l8.5-5.25L7 4.75z" />
    </Icon>
  );
}

/**
 * The mark: the six test runs that decide a verdict. Three that fail with the
 * bug on, three that pass with it off.
 */
export function LogoMark({ className = 'h-5 w-[1.875rem]' }: IconProps) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 30 20" className={`shrink-0 ${className}`}>
      <g fill="var(--bad)">
        <rect x="0" y="0" width="8" height="8" rx="1.5" />
        <rect x="11" y="0" width="8" height="8" rx="1.5" />
        <rect x="22" y="0" width="8" height="8" rx="1.5" />
      </g>
      <g fill="var(--good)">
        <rect x="0" y="12" width="8" height="8" rx="1.5" />
        <rect x="11" y="12" width="8" height="8" rx="1.5" />
        <rect x="22" y="12" width="8" height="8" rx="1.5" />
      </g>
    </svg>
  );
}
