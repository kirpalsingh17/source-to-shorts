"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import { Spinner } from "./Spinner";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "success";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary: "btn-gradient text-accent-ink shadow-[0_8px_24px_-10px_rgba(192,51,79,0.7)] hover:shadow-[0_10px_28px_-10px_rgba(192,51,79,0.9)]",
  secondary: "border border-line-strong bg-bg-elevated text-ink hover:bg-panel-hover hover:border-line-strong",
  ghost: "text-muted hover:text-ink hover:bg-panel-hover",
  danger: "border border-[rgba(249,112,102,0.35)] bg-danger-soft text-danger hover:bg-[rgba(249,112,102,0.2)]",
  success: "border border-[rgba(52,211,153,0.35)] bg-success-soft text-success hover:bg-[rgba(52,211,153,0.2)]",
};

const SIZE: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-xl",
  lg: "h-12 px-6 text-base gap-2.5 rounded-xl",
};

interface CommonProps {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}

type ButtonProps = CommonProps & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
type LinkProps = CommonProps & { href: string; disabled?: boolean; onClick?: undefined; type?: undefined };

function classes({ variant = "secondary", size = "md", className = "", disabled }: CommonProps & { disabled?: boolean }) {
  return `inline-flex items-center justify-center font-medium whitespace-nowrap transition-all select-none ${VARIANT[variant]} ${SIZE[size]} ${
    disabled ? "opacity-50 pointer-events-none" : "active:scale-[0.98]"
  } ${className}`;
}

export function Button(props: ButtonProps | LinkProps) {
  const { variant, size, loading, icon, children, className } = props;
  if ("href" in props && props.href) {
    return (
      <Link href={props.href} className={classes({ variant, size, className, disabled: props.disabled })} aria-disabled={props.disabled}>
        {icon}
        {children}
      </Link>
    );
  }
  // Strip the presentational props so only real attributes reach the DOM.
  const { disabled, type = "button", variant: _v, size: _s, loading: _l, icon: _i, className: _c, children: _ch, ...rest } = props as ButtonProps;
  return (
    <button
      type={type}
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes({ variant, size, className, disabled: disabled || loading })}
    >
      {loading ? <Spinner className="h-4 w-4" /> : icon}
      {children}
    </button>
  );
}
