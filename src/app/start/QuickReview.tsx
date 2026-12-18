import { useEffect, useState } from "react";
import Button from "../../components/ui/Button.tsx";
import Card from "../../components/ui/Card.tsx";
import Input from "../../components/ui/Input.tsx";
import type { Decisions, UncertainItem } from "../../lib/quickStart.ts";

function Kept() {
  const [stamp, setStamp] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setStamp(false), 950);
    return () => clearTimeout(timer);
  }, []);
  return stamp ? (
    <span data-look="verdict"><span className="jh-stamp jh-stamp--ready">KEPT</span></span>
  ) : <span className="startKept">Kept</span>;
}

type Props = {
  items: UncertainItem[];
  decisions: Decisions;
  onChange: (decisions: Decisions) => void;
  saving: boolean;
};

export default function QuickReview({ items, decisions, onChange, saving }: Props) {
  const [edit, setEdit] = useState<{ id: string; draft: string } | null>(null);

  function answer(id: string, value?: string | null) {
    const next = { ...decisions };
    if (value === undefined) delete next[id];
    else next[id] = value;
    onChange(next);
    if (edit?.id === id) setEdit(null);
  }

  return items.map(({ id, kind, label, value, sourceLine, reason }) => {
    const section = kind === "section";
    const choice = decisions[id];
    if (choice !== undefined) {
      return (
        <div key={id} className="startResolved">
          <span role="status">
            {section ? (choice ? "Looks right" : "Add later") : choice ? <Kept /> : "Dropped"}
          </span>
          <span>{choice || value}</span>
          <Button type="button" variant="ghost" disabled={saving} onClick={() => answer(id)}>Undo</Button>
        </div>
      );
    }
    const editing = edit?.id === id;
    return (
      <Card key={id} className="startReview" aria-label={label}>
        <span className="startReviewLabel">{label}</span>
        {editing ? (
          <Input
            aria-label={label}
            autoFocus
            value={edit.draft}
            onChange={(e) => setEdit({ id, draft: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEdit(null);
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (!saving && edit.draft.trim()) answer(id, edit.draft.trim());
            }}
          />
        ) : !section && <strong>{value}</strong>}
        <p>{reason}</p>
        {sourceLine && <blockquote>Your CV says: <q>{sourceLine}</q></blockquote>}
        <div className="startReviewActions">
          {section ? (
            <>
              <Button variant="secondary" type="button" disabled={saving} onClick={() => answer(id, value)}>Looks right</Button>
              <Button variant="ghost" type="button" disabled={saving} onClick={() => answer(id, null)}>Add it later on My CV</Button>
            </>
          ) : editing ? (
            <>
              <Button variant="secondary" type="button" disabled={saving || !edit.draft.trim()} onClick={() => answer(id, edit.draft.trim())}>Keep fix</Button>
              <Button variant="ghost" type="button" disabled={saving} onClick={() => setEdit(null)}>Cancel</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" type="button" disabled={saving} onClick={() => answer(id, value)}>Keep</Button>
              <Button variant="secondary" type="button" disabled={saving} onClick={() => setEdit({ id, draft: value })}>Fix</Button>
              <Button variant="ghost" type="button" disabled={saving} onClick={() => answer(id, null)}>Drop</Button>
            </>
          )}
        </div>
      </Card>
    );
  });
}
