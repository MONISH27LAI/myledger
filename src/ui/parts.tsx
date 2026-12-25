import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BookError } from "../core/book";
import { currencyDecimals, formatMoney } from "../core/money";
import fan from "./fan.png";
import { Icon, type IconName } from "./icons";
import { locale } from "./store";

export function Money({ minor, currency, signed }: { minor: number; currency: string; signed?: boolean }) {
  const text = formatMoney(Math.abs(minor), currency, locale);
  const sign = minor < 0 ? "−" : signed && minor > 0 ? "+" : "";
  return <span className="money">{sign + text}</span>;
}

/** The one large amount on a screen, with the symbol and small change set back. */
export function BigMoney({ minor, currency }: { minor: number; currency: string }) {
  const text = formatMoney(Math.abs(minor), currency, locale);
  const [, before = "", digits = text, after = ""] = /^(\P{Nd}*)(.*\p{Nd})(\P{Nd}*)$/u.exec(text) ?? [];
  const change = currencyDecimals(currency) ? currencyDecimals(currency) + 1 : 0;
  return (
    <strong className="big-money total">
      {minor < 0 && "−"}
      {before && <small>{before}</small>}
      {digits.slice(0, digits.length - change)}
      {change > 0 && <span>{digits.slice(-change)}</span>}
      {after && <small>{after}</small>}
    </strong>
  );
}

/** The green band across the top of every screen, like the cloth cover of a ledger. */
export function Cover({ title, sun, children }: { title: string; sun?: boolean; children?: ReactNode }) {
  return (
    <header className={sun ? "cover sunny" : "cover"}>
      <h1>{title}</h1>
      {children}
      {sun && <img className="sun" src={fan} alt="" width="900" height="450" />}
    </header>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Choice<T extends string>({ label, value, options, onChange, look = "chips", children }: {
  label: string;
  value: T | undefined;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (value: T) => void;
  look?: "chips" | "segments";
  /** Buttons that belong after the options */
  children?: ReactNode;
}) {
  const name = useId();
  return (
    <fieldset className={look}>
      <legend className={look === "segments" ? "sr-only" : undefined}>{label}</legend>
      <div>
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.icon && <Icon name={o.icon} />}{o.label}</span>
          </label>
        ))}
        {children}
      </div>
    </fieldset>
  );
}

export function PinField({ label, value, onChange, hint, isNew, autoFocus }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  isNew?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <input
          id={id} className="pin" type="password" inputMode="numeric" maxLength={12} required
          autoComplete={isNew ? "new-password" : "current-password"} autoFocus={autoFocus}
          value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        />
      )}
    </Field>
  );
}

/** Runs a form's action, blocks double taps and shows what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);

  async function run(action: () => Promise<void> | void) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      if (!(e instanceof BookError)) console.error(e);
      if (mounted.current) {
        setError(e instanceof BookError ? e.message : "That did not work, and nothing was changed. Try again.");
      }
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return {
    busy,
    error,
    run,
    onSubmit: (action: () => Promise<void> | void) => (event: FormEvent) => {
      event.preventDefault();
      void run(action);
    },
  };
}

export function ErrorText({ children }: { children: string }) {
  return children ? <p className="error" role="alert">{children}</p> : null;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // showModal focuses the first button, so forms mark the field to start in.
    dialog.querySelector<HTMLElement>("[data-start]")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref} className="sheet" aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Pressing Back or Escape twice in a row closes it without asking first.
      onClose={() => !ref.current?.open && onClose()}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="quiet" onClick={onClose}>Close</button>
      </header>
      {children}
    </dialog>
  );
}
