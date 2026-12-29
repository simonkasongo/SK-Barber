// Champ téléphone des pages client : on saisit seulement des chiffres, mis en forme au fur et à mesure → (514) 555-1234.
import { typePhone } from '../lib/format'

const digits = (s: string) => s.replace(/\D/g, '').length

export default function PhoneInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = e.target
    const caret = el.selectionStart ?? el.value.length
    const atEnd = caret === el.value.length
    const before = digits(el.value.slice(0, caret))
    const v = typePhone(el.value)
    // Correction au milieu du numéro : le curseur reste après le même chiffre au lieu de sauter à la fin
    el.value = v
    let pos = v.length
    if (!atEnd) for (pos = 0; pos < v.length && digits(v.slice(0, pos)) < before; pos++);
    el.setSelectionRange(pos, pos)
    onChange(v)
  }
  return <input id={id} className="input" type="tel" inputMode="numeric" autoComplete="tel" value={value} onChange={handle} />
}
