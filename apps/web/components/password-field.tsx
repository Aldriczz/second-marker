'use client';

import { useId } from 'react';

interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Tells a password manager whether to fill in the old one or to offer a new one. */
  autoComplete: 'current-password' | 'new-password';
  hint?: string;
}

export const MIN_PASSWORD = 15;

export function PasswordField({ label, value, onChange, autoComplete, hint }: PasswordFieldProps) {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="password"
        autoComplete={autoComplete}
        required
        minLength={autoComplete === 'new-password' ? MIN_PASSWORD : undefined}
        maxLength={200}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="field"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-soft">
          {hint}
        </p>
      )}
    </div>
  );
}

export const NEW_PASSWORD_HINT = `At least ${MIN_PASSWORD} characters. A few words that do not belong together are easy to remember.`;
