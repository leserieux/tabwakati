import React from "react";
import { Td } from "@/components/ui";

/**
 * Cellules de tableau « une ligne = un formulaire » : les champs de la ligne appartiennent au formulaire `form`,
 * déclaré dans la dernière cellule (SaveCell). Évite un <form> par cellule et garde le tableau lisible.
 */
export function NumCell({ form, name, value, label, step = "any" }: { form: string; name: string; value: number | string | null | undefined; label: string; step?: string }) {
  return (
    <Td right label={label}>
      <input form={form} name={name} type="number" step={step} defaultValue={value ?? ""} aria-label={label} className="wk-input-sm" />
    </Td>
  );
}

export function TextCell({ form, name, value, label, width = 260 }: { form: string; name: string; value: string | null | undefined; label: string; width?: number }) {
  return (
    <Td label={label}>
      <input form={form} name={name} type="text" defaultValue={value ?? ""} aria-label={label} className="wk-input-sm" style={{ width, textAlign: "left" }} />
    </Td>
  );
}

export function CheckCell({ form, name, checked, label }: { form: string; name: string; checked: boolean; label: string }) {
  return (
    <Td label={label}>
      <input form={form} name={name} type="checkbox" defaultChecked={checked} aria-label={label} style={{ width: 16, height: 16 }} />
    </Td>
  );
}

export function SaveCell({ form, action, kind, hidden = {} }: { form: string; action: (fd: FormData) => void | Promise<void>; kind: string; hidden?: Record<string, string | number> }) {
  return (
    <Td label="Enregistrer">
      <form id={form} action={action}>
        <input type="hidden" name="kind" value={kind} />
        {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      </form>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input form={form} name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="Motif (obligatoire)" aria-label="Motif" className="wk-input-sm" style={{ width: 170, textAlign: "left" }} />
        <button form={form} type="submit" className="wk-submit-sm">Enregistrer</button>
      </div>
    </Td>
  );
}
