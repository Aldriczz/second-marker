'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type SubmitEvent } from 'react';
import type { Role } from '@contract';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';

export function InviteForm() {
  const router = useRouter();
  const nameField = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('marker');
  const [message, setMessage] = useState<string | null>(null);
  const [invited, setInvited] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function invite(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSending(true);
    setMessage(null);
    const sent = await send(api.POST('/api/people', { body: { name, email, role } }));
    setIsSending(false);
    if (!sent.ok) {
      setMessage(sent.message);
      return;
    }
    setInvited(email);
    setName('');
    setEmail('');
    nameField.current?.focus();
    router.refresh();
  }

  return (
    <form onSubmit={invite} className="grid gap-5">
      <div>
        <label className="label" htmlFor="name">
          Name
        </label>
        <input
          ref={nameField}
          id="name"
          required
          maxLength={80}
          autoComplete="off"
          className="field"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
          className="field"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <fieldset>
        <legend className="label">Role</legend>
        <RoleChoice role="marker" text="Marker, gives marks" chosen={role} onChoose={setRole} />
        <RoleChoice role="coordinator" text="Coordinator, makes assignments and decides" chosen={role} onChoose={setRole} />
      </fieldset>
      <FormMessage message={message} />
      <button type="submit" className="button justify-self-start" disabled={isSending}>
        {isSending ? 'Inviting' : 'Send invitation'}
      </button>
      <p role="status" className="text-sm text-soft">
        {invited && `The invitation to ${invited} is on its way.`}
      </p>
    </form>
  );
}

interface RoleChoiceProps {
  role: Role;
  text: string;
  chosen: Role;
  onChoose: (role: Role) => void;
}

function RoleChoice({ role, text, chosen, onChoose }: RoleChoiceProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input
        type="radio"
        name="role"
        value={role}
        checked={chosen === role}
        onChange={() => onChoose(role)}
        className="size-6 accent-ink"
      />
      {text}
    </label>
  );
}
