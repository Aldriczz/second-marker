/** role="alert" makes a screen reader say the text as soon as it is added to the page. */
export function FormMessage({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="border-2 border-ink bg-highlight px-3 py-2 font-bold text-ink">
      {message}
    </p>
  );
}
