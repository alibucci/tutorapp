"use client";

/**
 * One answer out of a few, as a row of chips (UI/UX V2): a radio group the
 * eye can scan in one go, where a dropdown would hide the choices. Arrow keys
 * move between chips like any radio group, because each chip is a real radio.
 */
export function ChipChoice<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
}: {
  label: string;
  name: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="block">
      <legend className="label">{label}</legend>
      <div className="v2-chips">
        {options.map((o) => (
          <label key={o.value || "none"} title={o.title} className={o.value === value ? "v2-chip v2-chip-on" : "v2-chip"}>
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A yes/no setting as a switch, with its explanation beside it. */
export function SwitchField({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="v2-switch-row">
      <input type="checkbox" role="switch" className="v2-switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block font-medium">{label}</span>
        {hint && <span className="hint">{hint}</span>}
      </span>
    </label>
  );
}
