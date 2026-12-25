// 通用 UI 片段与 className 常量。

import * as SelectPrimitive from "@radix-ui/react-select";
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

// ---------- Select（Radix，shadcn 风格） ----------
// 不用原生 <select>：Chrome 侧边栏里原生下拉弹层会错位，Radix 用 portal 自己定位。

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" aria-hidden="true" className={className}>
      <path
        d="M2.5 4.5 L6 8 L9.5 4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" aria-hidden="true">
      <path
        d="M2.5 6.2 L5 8.7 L9.5 3.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  id,
  value,
  options,
  onValueChange,
  className,
}: {
  id?: string;
  value: string;
  options: SelectOption[];
  onValueChange: (value: string) => void;
  className?: string;
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange}>
      <SelectPrimitive.Trigger
        id={id}
        type="button"
        className={cx(inputClass, "flex cursor-pointer items-center justify-between gap-1 text-left", className)}
      >
        <SelectPrimitive.Value />
        <SelectPrimitive.Icon asChild>
          <ChevronIcon className="shrink-0 text-slate-400" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg"
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                className="relative flex cursor-pointer select-none items-center rounded-md px-2 py-1.5 pr-7 text-[13px] text-slate-900 outline-none data-[highlighted]:bg-indigo-50 data-[state=checked]:font-semibold data-[state=checked]:text-indigo-700"
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex items-center">
                  <CheckIcon />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
