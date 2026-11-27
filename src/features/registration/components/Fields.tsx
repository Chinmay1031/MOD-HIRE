import { Eye, EyeOff, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isRequired, resolveText, type FieldDef } from '../flows';
import type { FormValues, Option } from '../types';
import styles from './Fields.module.css';

export type OptionLists = Record<string, Option[]>;

interface FieldProps {
  field: FieldDef;
  values: FormValues;
  error?: string;
  options: OptionLists;
  onChange: (name: string, value: unknown) => void;
  /** 'calm': sentence-case labels and slightly smaller controls (dashboard). */
  tone?: 'default' | 'calm';
}

/** Renders any field from a flow definition, with label, help and error. */
export function Field({ field, values, error, options, onChange, tone = 'default' }: FieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const label = resolveText(field.label, values);
  const help = resolveText(field.help, values);
  const required = isRequired(field, values);
  const value = values[field.name];
  const set = (v: unknown) => onChange(field.name, v);
  const describedBy = [help && helpId, error && errorId].filter(Boolean).join(' ') || undefined;
  const a11y = { 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy };

  if (field.kind === 'checkbox') {
    return (
      <div className={`${styles.field} ${styles.wide} ${tone === 'calm' ? styles.calm : ''}`}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={value === true}
            onChange={(e) => set(e.target.checked)}
            required={required}
            {...a11y}
          />
          <span>
            {label}
            {required && <RequiredMark />}
          </span>
        </label>
        <Feedback help={help} helpId={helpId} error={error} errorId={errorId} />
      </div>
    );
  }

  // Groups of controls get a fieldset + legend instead of a single label.
  const grouped = ['chips', 'cards', 'height', 'length', 'shoe'].includes(field.kind);
  const control = renderControl();
  const className = `${styles.field} ${field.wide ? styles.wide : ''} ${tone === 'calm' ? styles.calm : ''}`;

  return grouped ? (
    <fieldset className={className} aria-describedby={describedBy}>
      <legend className={styles.label}>
        {label}
        {required && <RequiredMark />}
      </legend>
      {control}
      <Feedback help={help} helpId={helpId} error={error} errorId={errorId} />
    </fieldset>
  ) : (
    <div className={className}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && <RequiredMark />}
      </label>
      {control}
      <Feedback help={help} helpId={helpId} error={error} errorId={errorId} />
    </div>
  );

  function renderControl(): ReactNode {
    const text = typeof value === 'string' ? value : '';
    switch (field.kind) {
      case 'text':
      case 'email':
      case 'tel':
      case 'url':
      case 'date':
        return (
          <input
            id={id}
            className={styles.input}
            type={field.kind}
            value={text}
            onChange={(e) => set(e.target.value)}
            autoComplete={field.autoComplete}
            maxLength={field.maxLength}
            placeholder={field.placeholder}
            required={required}
            inputMode={field.kind === 'tel' ? 'tel' : undefined}
            max={field.kind === 'date' ? new Date().toISOString().slice(0, 10) : undefined}
            {...a11y}
          />
        );
      case 'password':
        return (
          <PasswordInput
            id={id}
            value={text}
            onChange={set}
            autoComplete={field.autoComplete}
            required={required}
            a11y={a11y}
          />
        );
      case 'textarea':
        return (
          <>
            <textarea
              id={id}
              className={`${styles.input} ${styles.textarea}`}
              value={text}
              onChange={(e) => set(e.target.value)}
              maxLength={field.maxLength}
              placeholder={field.placeholder}
              rows={5}
              {...a11y}
            />
            {field.maxLength && (
              <span className={styles.counter} aria-hidden="true">
                {text.length} / {field.maxLength}
              </span>
            )}
          </>
        );
      case 'select':
      case 'country':
        return (
          <select
            id={id}
            className={`${styles.input} ${styles.select}`}
            value={text}
            onChange={(e) => set(e.target.value)}
            required={required}
            {...a11y}
          >
            <option value="">Select…</option>
            {(field.kind === 'country' ? options.countries : options[field.options]).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        );
      case 'multiselect':
        return <MultiSelectInput id={id} options={options[field.options]} value={value} onChange={set} a11y={a11y} />;
      case 'number':
        return (
          <div className={styles.withSuffix}>
            <input
              id={id}
              className={styles.input}
              type="number"
              inputMode="numeric"
              min={field.min}
              max={field.max}
              value={typeof value === 'number' ? value : ''}
              onChange={(e) => set(e.target.value === '' ? undefined : Number(e.target.value))}
              {...a11y}
            />
            {field.suffix && <span className={styles.suffix}>{field.suffix}</span>}
          </div>
        );
      case 'chips':
        return <ChipsInput options={options[field.options]} value={value} onChange={set} />;
      case 'cards':
        return <CardsInput name={field.name} options={options[field.options]} value={text} onChange={set} />;
      case 'tags':
        return <TagsInput id={id} value={value} onChange={set} max={field.max} placeholder={field.placeholder} a11y={a11y} />;
      case 'length':
        return <LengthInput value={value} onChange={set} label={label} />;
      case 'height':
        return <HeightInput value={value} onChange={set} label={label} />;
      case 'shoe':
        return <ShoeInput value={value} onChange={set} />;
    }
  }
}

function RequiredMark() {
  return (
    <span className={styles.required}>
      <span aria-hidden="true"> *</span>
      <span className={styles.srOnly}> (required)</span>
    </span>
  );
}

function Feedback({ help, helpId, error, errorId }: { help: string; helpId: string; error?: string; errorId: string }) {
  return (
    <>
      {help && (
        <p id={helpId} className={styles.help}>
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className={styles.error} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

type A11y = { 'aria-invalid'?: boolean; 'aria-describedby'?: string };

function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  required,
  a11y,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
  required: boolean;
  a11y: A11y;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={styles.withButton}>
      <input
        id={id}
        className={styles.input}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required={required}
        spellCheck={false}
        {...a11y}
      />
      <button
        type="button"
        className={styles.inlineButton}
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

const asList = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);

function ChipsInput({
  options,
  value,
  onChange,
}: {
  options: Option[];
  value: unknown;
  onChange: (update: (prev: unknown) => string[]) => void;
}) {
  const selected = asList(value);
  // Updater form, so quick successive clicks never work from a stale selection.
  const toggle = (v: string) =>
    onChange((prev) => {
      const list = asList(prev);
      return list.includes(v) ? list.filter((s) => s !== v) : [...list, v];
    });
  return (
    <div className={styles.chips}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={styles.chip}
          aria-pressed={selected.includes(o.value)}
          onClick={() => toggle(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A select-style button that opens a list of checkboxes. */
function MultiSelectInput({
  id,
  options,
  value,
  onChange,
  a11y,
}: {
  id: string;
  options: Option[];
  value: unknown;
  onChange: (update: (prev: unknown) => string[]) => void;
  a11y: A11y;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = `${id}-list`;
  const selected = asList(value);
  // Shown in option order, not click order.
  const summary = options
    .filter((o) => selected.includes(o.value))
    .map((o) => o.label)
    .join(', ');

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const toggle = (v: string) =>
    onChange((prev) => {
      const list = asList(prev);
      return list.includes(v) ? list.filter((s) => s !== v) : [...list, v];
    });
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    }
  };

  return (
    <div
      ref={rootRef}
      className={styles.multiselect}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className={`${styles.input} ${styles.select} ${styles.multiselectButton}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        {...a11y}
      >
        <span>{summary || 'Select…'}</span>
      </button>
      {open && (
        <div id={listId} className={styles.multiselectPanel} role="group" aria-labelledby={id}>
          {options.map((o) => (
            <label key={o.value} className={`${styles.checkbox} ${styles.multiselectOption}`}>
              <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function CardsInput({
  name,
  options,
  value,
  onChange,
}: {
  name: string;
  options: Option[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className={styles.cards}>
      {options.map((o) => (
        <label key={o.value} className={styles.card} data-checked={value === o.value || undefined}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className={styles.srOnly}
          />
          <span className={styles.cardLabel}>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

function TagsInput({
  id,
  value,
  onChange,
  max,
  placeholder,
  a11y,
}: {
  id: string;
  value: unknown;
  onChange: (v: string[]) => void;
  max: number;
  placeholder?: string;
  a11y: A11y;
}) {
  const tags = Array.isArray(value) ? (value as string[]) : [];
  const [draft, setDraft] = useState('');

  const add = () => {
    const tag = draft.trim().replace(/,$/, '').trim();
    if (tag && tags.length < max && !tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      onChange([...tags, tag.slice(0, 60)]);
    }
    setDraft('');
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && draft === '' && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  };

  return (
    <div className={`${styles.input} ${styles.tags}`}>
      {tags.map((tag) => (
        <span key={tag} className={styles.tag}>
          {tag}
          <button
            type="button"
            className={styles.tagRemove}
            onClick={() => onChange(tags.filter((t) => t !== tag))}
            aria-label={`Remove ${tag}`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </span>
      ))}
      {tags.length < max && (
        <input
          id={id}
          className={styles.tagInput}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={add}
          placeholder={tags.length === 0 ? placeholder : ''}
          {...a11y}
        />
      )}
    </div>
  );
}

// ---------- Measurements: shown in the chosen unit, stored in cm / EU ----------

const CM_PER_INCH = 2.54;
const roundHalf = (n: number) => Math.round(n * 2) / 2;

function UnitToggle<T extends string>({
  units,
  unit,
  onChange,
  label,
}: {
  units: readonly T[];
  unit: T;
  onChange: (u: T) => void;
  label: string;
}) {
  return (
    <div className={styles.units} role="group" aria-label={label}>
      {units.map((u) => (
        <button key={u} type="button" aria-pressed={u === unit} onClick={() => onChange(u)}>
          {u}
        </button>
      ))}
    </div>
  );
}

function LengthInput({ value, onChange, label }: { value: unknown; onChange: (v: number | undefined) => void; label: string }) {
  const [unit, setUnit] = useState<'cm' | 'in'>('cm');
  const cm = typeof value === 'number' ? value : undefined;
  const shown = cm === undefined ? '' : unit === 'cm' ? cm : roundHalf(cm / CM_PER_INCH);
  return (
    <div className={styles.measure}>
      <input
        className={styles.input}
        type="number"
        inputMode="decimal"
        step="0.5"
        aria-label={`${label} in ${unit === 'cm' ? 'centimetres' : 'inches'}`}
        value={shown}
        onChange={(e) => {
          const n = e.target.value === '' ? undefined : Number(e.target.value);
          onChange(n === undefined ? undefined : unit === 'cm' ? n : roundHalf(n * CM_PER_INCH));
        }}
      />
      <UnitToggle units={['cm', 'in'] as const} unit={unit} onChange={setUnit} label={`${label} unit`} />
    </div>
  );
}

function HeightInput({ value, onChange, label }: { value: unknown; onChange: (v: number | undefined) => void; label: string }) {
  const [unit, setUnit] = useState<'cm' | 'ft/in'>('cm');
  const cm = typeof value === 'number' ? value : undefined;
  const totalInches = cm === undefined ? undefined : Math.round(cm / CM_PER_INCH);
  const feet = totalInches === undefined ? '' : Math.floor(totalInches / 12);
  const inches = totalInches === undefined ? '' : totalInches % 12;

  const fromImperial = (ft: number, inch: number) => onChange(roundHalf((ft * 12 + inch) * CM_PER_INCH));

  return (
    <div className={styles.measure}>
      {unit === 'cm' ? (
        <input
          className={styles.input}
          type="number"
          inputMode="decimal"
          step="0.5"
          aria-label={`${label} in centimetres`}
          value={cm ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
        />
      ) : (
        <div className={styles.imperial}>
          <input
            className={styles.input}
            type="number"
            inputMode="numeric"
            aria-label={`${label}, feet`}
            value={feet}
            onChange={(e) => fromImperial(Number(e.target.value || 0), Number(inches || 0))}
          />
          <span className={styles.suffix}>ft</span>
          <input
            className={styles.input}
            type="number"
            inputMode="numeric"
            min={0}
            max={11}
            aria-label={`${label}, inches`}
            value={inches}
            onChange={(e) => fromImperial(Number(feet || 0), Number(e.target.value || 0))}
          />
          <span className={styles.suffix}>in</span>
        </div>
      )}
      <UnitToggle units={['cm', 'ft/in'] as const} unit={unit} onChange={setUnit} label={`${label} unit`} />
    </div>
  );
}

// Approximate unisex conversions; stored as EU.
const SHOE_OFFSET = { EU: 0, UK: 33.5, US: 32.5 } as const;
type ShoeSystem = keyof typeof SHOE_OFFSET;

function ShoeInput({ value, onChange }: { value: unknown; onChange: (v: number | undefined) => void }) {
  const [system, setSystem] = useState<ShoeSystem>('EU');
  const eu = typeof value === 'number' ? value : undefined;
  const shown = eu === undefined ? '' : roundHalf(eu - SHOE_OFFSET[system]);
  return (
    <>
      <div className={styles.measure}>
        <input
          className={styles.input}
          type="number"
          inputMode="decimal"
          step="0.5"
          aria-label={`Shoe size, ${system}`}
          value={shown}
          onChange={(e) =>
            onChange(e.target.value === '' ? undefined : roundHalf(Number(e.target.value) + SHOE_OFFSET[system]))
          }
        />
        <UnitToggle units={['EU', 'UK', 'US'] as const} unit={system} onChange={setSystem} label="Shoe size system" />
      </div>
      {system !== 'EU' && <p className={styles.help}>Saved as EU {eu ?? '—'} (approximate conversion).</p>}
    </>
  );
}
