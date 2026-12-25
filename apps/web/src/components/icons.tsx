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

export function PauseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 5v10M13 5v10" />
    </Icon>
  );
}

export function ChevronIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.5 8l4.5 4.5L14.5 8" />
    </Icon>
  );
}

export function RestartIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 10a5.5 5.5 0 105.5-5.5H5.5M8 2L5.5 4.5 8 7" />
    </Icon>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.75 9L10 3.75 16.25 9v7.25h-4.5v-4.5h-3.5v4.5h-4.5V9z" />
    </Icon>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 5.5h12M4 10h12M4 14.5h7" />
    </Icon>
  );
}

export function BenchmarkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 16v-4.5M10 16V4M15.5 16V8" />
    </Icon>
  );
}

export function FlowIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="5" cy="5" r="1.75" />
      <circle cx="15" cy="15" r="1.75" />
      <path d="M5 6.75V12a3 3 0 003 3h5.25" />
    </Icon>
  );
}

/**
 * Icons that trade places, such as play and pause. All of them stay on the
 * page in one spot, so one fades out while the next fades in, and a quick
 * second click simply turns the change around.
 */
export function IconSwap({ shown, icons }: { shown: number; icons: readonly ReactNode[] }) {
  return (
    <span className="grid shrink-0 place-items-center">
      {icons.map((icon, index) => (
        <span key={index} className={`icon-swap ${index === shown ? '' : 'icon-swap-hidden'}`}>
          {icon}
        </span>
      ))}
    </span>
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
        <circle cx="4" cy="4" r="4" />
        <circle cx="15" cy="4" r="4" />
        <circle cx="26" cy="4" r="4" />
      </g>
      <g fill="var(--good)">
        <circle cx="4" cy="16" r="4" />
        <circle cx="15" cy="16" r="4" />
        <circle cx="26" cy="16" r="4" />
      </g>
    </svg>
  );
}
