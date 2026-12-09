import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Loader2,
} from 'lucide-react';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export const SHELL_WIDTH = 'mx-auto w-full max-w-6xl px-4 sm:px-6';

export interface SpinnerProps {
  className?: string;
  label?: string;
}

export function Spinner({ className, label }: SpinnerProps) {
  return (
    <span className="inline-flex items-center gap-2">
      <Loader2
        aria-hidden="true"
        className={cx('h-4 w-4 animate-spin shrink-0', className)}
      />
      {label ? <span className="text-sm">{label}</span> : null}
    </span>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
  block?: boolean;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900 dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 shadow-xs border border-transparent',
  secondary:
    'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 active:bg-slate-100 dark:bg-[#161d27] dark:text-slate-100 dark:border-[#2c384a] dark:hover:bg-[#1d2634] dark:active:bg-[#242e3d]',
  danger:
    'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500 shadow-xs border border-transparent',
  ghost:
    'bg-transparent text-slate-700 border border-transparent hover:bg-slate-100 active:bg-slate-200 dark:text-slate-200 dark:hover:bg-[#1d2634] dark:active:bg-[#242e3d]',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: 'min-h-[44px] px-4 py-2 text-sm rounded-lg gap-2',
  sm: 'min-h-[36px] px-3 py-1.5 text-xs rounded-lg gap-1.5',
};

export function Button({
  variant = 'primary',
  size = 'md',
  busy = false,
  block = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex items-center justify-center font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        block && 'w-full',
        className
      )}
      {...rest}
    >
      {busy ? <Spinner className="h-4 w-4" /> : null}
      {children}
    </button>
  );
}

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { href: string; label: string } | ReactNode;
  action?: ReactNode;
  className?: string;
}

function isBackLinkObject(
  back: PageHeaderProps['back']
): back is { href: string; label: string } {
  return (
    typeof back === 'object' &&
    back !== null &&
    'href' in back &&
    'label' in back &&
    typeof (back as { href: unknown }).href === 'string'
  );
}

export function PageHeader({
  title,
  subtitle,
  back,
  action,
  className,
}: PageHeaderProps) {
  return (
    <header className={cx('mb-5 sm:mb-6', className)}>
      {back ? (
        <div className="mb-2">
          {isBackLinkObject(back) ? (
            <Link
              href={back.href}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-teal-400 dark:hover:text-teal-300 transition-colors"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{back.label}</span>
            </Link>
          ) : (
            back
          )}
        </div>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {subtitle}
            </p>
          ) : null}
        </div>
        {action ? (
          <div className="flex shrink-0 items-center gap-2">{action}</div>
        ) : null}
      </div>
    </header>
  );
}

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  as?: 'div' | 'section' | 'article';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const CARD_PADDING = {
  none: '',
  sm: 'p-3 sm:p-4',
  md: 'p-4 sm:p-5',
  lg: 'p-5 sm:p-6',
};

export function Card({
  as: Tag = 'div',
  padding = 'md',
  className,
  children,
  ...rest
}: CardProps) {
  return (
    <Tag
      className={cx(
        'rounded-xl border border-slate-200 bg-white shadow-xs dark:border-[#242e3d] dark:bg-[#161d27]',
        CARD_PADDING[padding],
        className
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export interface PanelProps {
  title?: ReactNode;
  titleId?: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
  as?: 'section' | 'div' | 'article';
}

export function Panel({
  title,
  titleId,
  subtitle,
  action,
  className,
  bodyClassName,
  children,
  as: Tag = 'section',
}: PanelProps) {
  const hasHeader = Boolean(title || subtitle || action);
  return (
    <Tag
      aria-labelledby={title && titleId ? titleId : undefined}
      className={cx(
        'rounded-xl border border-slate-200 bg-white shadow-xs dark:border-[#242e3d] dark:bg-[#161d27]',
        className
      )}
    >
      {hasHeader ? (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-[#242e3d]">
          <div className="min-w-0">
            {title ? (
              <h2
                id={titleId}
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {title}
              </h2>
            ) : null}
            {subtitle ? (
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                {subtitle}
              </p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      <div className={cx('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </Tag>
  );
}

export type AlertKind = 'info' | 'success' | 'warning' | 'error';

export interface AlertProps {
  kind?: AlertKind;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

const ALERT_STYLES: Record<
  AlertKind,
  { container: string; icon: string; Icon: typeof Info }
> = {
  info: {
    container:
      'border-teal-200 bg-teal-50/80 text-teal-950 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-100',
    icon: 'text-brand-700 dark:text-teal-400',
    Icon: Info,
  },
  success: {
    container:
      'border-emerald-200 bg-emerald-50/80 text-emerald-950 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-100',
    icon: 'text-emerald-700 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  warning: {
    container:
      'border-amber-200 bg-amber-50/90 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100',
    icon: 'text-amber-700 dark:text-amber-400',
    Icon: AlertTriangle,
  },
  error: {
    container:
      'border-red-200 bg-red-50/90 text-red-950 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-100',
    icon: 'text-red-600 dark:text-red-400',
    Icon: AlertCircle,
  },
};

export function Alert({
  kind = 'info',
  title,
  children,
  action,
  className,
}: AlertProps) {
  const { container, icon, Icon } = ALERT_STYLES[kind];
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={cx(
        'flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between rounded-xl border px-4 py-3 text-sm overflow-hidden min-w-0',
        container,
        className
      )}
    >
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <Icon className={cx('mt-0.5 h-4 w-4 shrink-0', icon)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {title ? <p className="font-semibold">{title}</p> : null}
          {children ? (
            <div className={cx(title ? 'mt-0.5' : '', 'text-xs sm:text-sm opacity-90')}>
              {children}
            </div>
          ) : null}
        </div>
      </div>
      {action ? (
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          {action}
        </div>
      ) : null}
    </div>
  );
}

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  brand:
    'bg-brand-50 text-brand-800 border-brand-100 dark:bg-teal-950/70 dark:text-teal-300 dark:border-teal-800/70',
  success:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800/70',
  warning:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/70',
  danger:
    'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/70 dark:text-red-300 dark:border-red-800/70',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 whitespace-nowrap',
        BADGE_TONES[tone],
        className
      )}
      {...rest}
    >
      {children}
    </span>
  );
}

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Skeleton({ className, ...rest }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cx(
        'animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800',
        className
      )}
      {...rest}
    />
  );
}
