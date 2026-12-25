// 通用 UI 片段与 className 常量。

import type { ButtonHTMLAttributes } from "react";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

const BTN_BASE =
  "inline-flex cursor-pointer items-center justify-center rounded-lg border font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-55";

const BTN_VARIANTS = {
  primary: "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700",
  default: "border-slate-200 bg-white text-slate-900 hover:bg-slate-100",
  danger: "border-red-600 bg-red-600 text-white hover:bg-red-700",
  ghost: "border-transparent bg-transparent text-indigo-600 hover:bg-indigo-50",
} as const;

export type BtnVariant = keyof typeof BTN_VARIANTS;

export function btnClass(
  variant: BtnVariant = "default",
  opts: { sm?: boolean; block?: boolean; subtle?: boolean } = {}
): string {
  return cx(
    BTN_BASE,
    BTN_VARIANTS[variant],
    opts.sm ? "px-2 py-0.5 text-xs" : "px-3 py-1.5 text-[13px]",
    opts.subtle && "text-xs",
    opts.block && "mt-2 w-full"
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  sm?: boolean;
  block?: boolean;
  subtle?: boolean;
};

export function Button({ variant = "default", sm, block, subtle, className, ...rest }: ButtonProps) {
  return <button className={cx(btnClass(variant, { sm, block, subtle }), className)} {...rest} />;
}

export const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/25";

export const cardClass =
  "rounded-[10px] border border-slate-200 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";

export const stackClass = "flex flex-col gap-2.5";
