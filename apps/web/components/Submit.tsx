"use client";
import { useFormStatus } from "react-dom";

/** A submit button that says it's working while the server action runs; with `confirm`, it asks first. */
export function Submit({ children, busy, className, disabled, confirm }: { children: React.ReactNode; busy: string; className?: string; disabled?: boolean; confirm?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending || disabled} aria-busy={pending}
    onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>{pending ? busy : children}</button>;
}
