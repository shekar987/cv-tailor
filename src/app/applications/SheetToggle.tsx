export default function SheetToggle({spreadsheet, onToggle}: {spreadsheet: boolean; onToggle: () => void}) {
  return (
    <button type="button" className="linkBtn" onClick={onToggle} data-stage-sheet>
      {spreadsheet ? "← Back to the list" : "Open as a table →"}
    </button>
  );
}
