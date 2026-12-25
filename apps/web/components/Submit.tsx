"use client";
import { useFormStatus } from "react-dom";

/** A submit button that says it's working while the server action runs. */
export function Submit({ children, busy, className, disabled }: { children: React.ReactNode; busy: string; className?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending || disabled} aria-busy={pending}>{pending ? busy : children}</button>;
}
