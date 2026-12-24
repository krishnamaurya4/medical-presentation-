import type { ModelChoices } from "@/lib/models";

const cost = (usd: number, free: boolean) => (free ? "free" : usd < 0.005 ? "under $0.01 a run" : `about $${usd.toFixed(2)} a run`);

/** A model picker for one AI task. Works inside server forms (name) or controlled (value and onChange). */
export function ModelSelect({ choices, task, confidential, name = "model", value, onChange, disabled }: {
  choices: ModelChoices | null; task: string; confidential: boolean; name?: string;
  value?: string; onChange?: (key: string) => void; disabled?: boolean;
}) {
  const t = choices?.tasks[task];
  if (!t) return null;
  const opts = t.allowed.filter((m) => !(m.free && (confidential || !t.free_models_allowed)));
  if (opts.length < 2) return null;
  const def = opts.find((m) => m.key === choices?.chosen[task]) ?? opts.find((m) => m.key === t.default.key) ?? opts[0];
  const props = value !== undefined ? { value: value || def.key, onChange: (e: { target: { value: string } }) => onChange?.(e.target.value) } : { defaultValue: def.key };
  return (
    <label className="f" style={{ margin: 0 }}>
      <span>Model</span>
      <select name={name} disabled={disabled} aria-label={`Model for ${t.label}`} {...props}>
        {opts.map((m) => <option key={m.key} value={m.key}>{m.name}{m.key === def.key ? " (default)" : ""} · {cost(m.est_usd, m.free)}</option>)}
      </select>
    </label>
  );
}
