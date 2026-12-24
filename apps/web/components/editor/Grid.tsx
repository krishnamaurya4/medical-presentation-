"use client";
/** A small spreadsheet for table, chart and forest-plot data. */
export function Grid({ rows, onChange, disabled }: { rows: string[][]; onChange: (r: string[][]) => void; disabled?: boolean }) {
  const w = Math.max(1, ...rows.map((r) => r.length));
  const norm = rows.map((r) => [...r, ...Array(w - r.length).fill("")]);
  const set = (i: number, j: number, v: string) => onChange(norm.map((r, a) => (a === i ? r.map((c, b) => (b === j ? v : c)) : r)));
  return (
    <div>
      <div className="ge"><table><tbody>
        {norm.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j}><input value={c} disabled={disabled} aria-label={`Row ${i + 1}, column ${j + 1}`} onChange={(e) => set(i, j, e.target.value)} /></td>)}
            <td className="x"><button disabled={disabled || norm.length < 2} onClick={() => onChange(norm.filter((_, a) => a !== i))} aria-label={`Remove row ${i + 1}`}>✕</button></td></tr>
        ))}
      </tbody></table></div>
      <div className="wrapb" style={{ marginTop: 6 }}>
        <button className="sm" disabled={disabled} onClick={() => onChange([...norm, Array(w).fill("")])}>Add row</button>
        <button className="sm" disabled={disabled} onClick={() => onChange(norm.map((r) => [...r, ""]))}>Add column</button>
        <button className="sm" disabled={disabled || w < 2} onClick={() => onChange(norm.map((r) => r.slice(0, -1)))}>Remove last column</button>
      </div>
    </div>
  );
}
