'use client';

import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { cn } from '../utils/cn';

const FIELD_BASE =
  'w-full rounded-[4px] border border-[#CED4DA] bg-white px-2.5 text-[13px] text-[#111827] placeholder:text-[#6B7280] ' +
  'focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 ' +
  'disabled:cursor-not-allowed disabled:bg-[#F1F3F5] disabled:text-[#6B7280]';

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  hasError?: boolean;
};

export function Input({ className, hasError, ...rest }: InputProps) {
  return (
    <input
      aria-invalid={hasError ? true : undefined}
      className={cn(
        FIELD_BASE,
        'h-9',
        hasError && 'border-[#B91C1C] focus:border-[#B91C1C] focus:ring-[#B91C1C]/20',
        className,
      )}
      {...rest}
    />
  );
}

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  hasError?: boolean;
};

export function Select({ className, hasError, ...rest }: SelectProps) {
  return (
    <select
      aria-invalid={hasError ? true : undefined}
      className={cn(
        FIELD_BASE,
        'h-9 pr-7',
        hasError && 'border-[#B91C1C] focus:border-[#B91C1C] focus:ring-[#B91C1C]/20',
        className,
      )}
      {...rest}
    />
  );
}

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  hasError?: boolean;
};

export function Textarea({ className, hasError, ...rest }: TextareaProps) {
  return (
    <textarea
      aria-invalid={hasError ? true : undefined}
      className={cn(
        FIELD_BASE,
        'min-h-[76px] py-2',
        hasError && 'border-[#B91C1C] focus:border-[#B91C1C] focus:ring-[#B91C1C]/20',
        className,
      )}
      {...rest}
    />
  );
}

export interface FormFieldProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}

export function FormField({
  id,
  label,
  required,
  hint,
  error,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-[12px] font-medium text-[#374151]">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-[#B91C1C]">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[12px] text-[#B91C1C]">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12px] text-[#6B7280]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
