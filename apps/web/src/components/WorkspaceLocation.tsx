export default function WorkspaceLocation({ names, onOpen }: { names: string[]; onOpen: () => void }) {
  const last = names.at(-1);
  if (!last) return null;
  const full = names.join(" › ");
  return <button type="button" className="text-button files-location" title={full} aria-label={full} onClick={onOpen}>
    {names.length > 1 && <span className="files-location-parent" aria-hidden="true">{names.slice(0, -1).join(" › ")}</span>}
    {names.length > 1 && <span aria-hidden="true">›</span>}
    <span className="files-location-leaf" aria-hidden="true">{last}</span>
  </button>;
}
