/** What the open tabs of this browser tell each other. It never has points or comments in it. */
export type TabMessage = { type: 'saved'; submissionId: string } | { type: 'session'; userId: string | null };

/** An event of the window that asks every open sheet to save now. */
export const SAVE_NOW = 'second-marker:save-now';

let channel: BroadcastChannel | undefined;
// One for the whole page, because a second one would hear the messages of the first.
const theChannel = () => (channel ??= new BroadcastChannel('second-marker'));

export const tellOtherTabs = (message: TabMessage) => theChannel().postMessage(message);

export function onOtherTab(handle: (message: TabMessage) => void): () => void {
  const hear = (event: MessageEvent<TabMessage>) => handle(event.data);
  const own = theChannel();
  own.addEventListener('message', hear);
  return () => own.removeEventListener('message', hear);
}
