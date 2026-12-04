import type { InputHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils.ts'

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium uppercase tracking-[0.14em] text-muted">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  )
}

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'min-h-11 w-full rounded-2xl border border-line bg-bg px-3 text-base text-ink outline-none focus:border-accent',
        className,
      )}
      {...props}
    />
  )
}
