'use client';

import { useRouter } from 'next/navigation';
import { useState, type SubmitEvent } from 'react';
import type { Marker } from '@contract';
import { api, send } from '@/lib/send';
import { FormMessage } from './form-message';

interface AllocateFormProps {
  assignmentId: string;
  submissions: { id: string; reference: string }[];
  markers: Marker[];
}

export function AllocateForm({ assignmentId, submissions, markers }: AllocateFormProps) {
  const router = useRouter();
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [firstMarker, setFirstMarker] = useState('');
  const [secondMarker, setSecondMarker] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const chosen = submissions.filter((submission) => !unchecked.includes(submission.id));

  function toggle(id: string) {
    setUnchecked(unchecked.includes(id) ? unchecked.filter((other) => other !== id) : [...unchecked, id]);
  }

  async function allocate(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen.length === 0) {
      setMessage('Choose at least one submission.');
      return;
    }
    setIsSending(true);
    setMessage(null);
    const sent = await send(
      api.POST('/api/assignments/{id}/allocations', {
        params: { path: { id: assignmentId } },
        body: {
          submissionIds: chosen.map((submission) => submission.id),
          markerIds: [firstMarker, secondMarker],
        },
      }),
    );
    setIsSending(false);
    if (sent.ok) router.refresh();
    else setMessage(sent.message);
  }

  return (
    <form onSubmit={allocate} className="sheet grid gap-4 p-4 sm:p-5">
      <fieldset>
        <legend className="label">Submissions</legend>
        <div className="flex max-h-48 flex-wrap gap-x-4 overflow-y-auto">
          {submissions.map((submission) => (
            <label key={submission.id} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5 accent-ink"
                checked={!unchecked.includes(submission.id)}
                onChange={() => toggle(submission.id)}
              />
              <span className="marks">{submission.reference}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <MarkerSelect
          label="First marker"
          value={firstMarker}
          onChange={setFirstMarker}
          markers={markers.filter((marker) => marker.id !== secondMarker)}
        />
        <MarkerSelect
          label="Second marker"
          value={secondMarker}
          onChange={setSecondMarker}
          markers={markers.filter((marker) => marker.id !== firstMarker)}
        />
      </div>
      <FormMessage message={message} />
      <button type="submit" className="button justify-self-start" disabled={isSending}>
        {isSending ? 'Assigning' : `Assign markers to ${chosen.length}`}
      </button>
    </form>
  );
}

interface MarkerSelectProps {
  label: string;
  value: string;
  onChange: (id: string) => void;
  markers: Marker[];
}

function MarkerSelect({ label, value, onChange, markers }: MarkerSelectProps) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select required className="field" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose</option>
        {markers.map((marker) => (
          <option key={marker.id} value={marker.id}>
            {marker.name}
          </option>
        ))}
      </select>
    </label>
  );
}
