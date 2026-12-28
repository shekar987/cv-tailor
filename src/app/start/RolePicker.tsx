// The job a user wants: eight ready choices, then "More kinds of jobs" with the rest and a line for any
// other. Up to three. Used by /try and /start after the CV is read, and by Jobs to change it later.
import { useEffect, useRef, useState } from "react";
import { MAX_ROLES, ownRole, ROLE_CHOICES, roleLabel, SHOWN_FIRST, withTyped } from "../../lib/targetRole.ts";

export default function RolePicker({ roles, typed, onChange, onTyped, disabled = false }: {
  roles: readonly string[];
  /** Kept by the page: its own button saves a typed job too, so "Add" is never a trap. */
  typed: string;
  onChange: (roles: string[]) => void;
  onTyped: (typed: string) => void;
  disabled?: boolean;
}) {
  // What the CV says, or what was saved, comes first. The order then stays: a choice never moves under a finger.
  const [order] = useState(() => [...new Set([...roles, ...ROLE_CHOICES.map((role) => role.id)])]);
  const [all, setAll] = useState(false);
  const next = useRef<HTMLInputElement>(null);
  // The button goes when it is pressed. The keyboard goes on at the first new choice.
  useEffect(() => { if (all) next.current?.focus({ preventScroll: true }); }, [all]);
  const full = roles.length >= MAX_ROLES;
  const listed = all ? order : order.slice(0, SHOWN_FIRST);
  const shown = [...listed, ...roles.filter((id) => !listed.includes(id))];
  function toggle(id: string) {
    // Picking from the list answers the question: a word half typed is not a second answer.
    onTyped("");
    onChange(roles.includes(id) ? roles.filter((role) => role !== id) : [...roles, id].slice(0, MAX_ROLES));
  }
  function add() {
    if (!ownRole(typed) || full) return;
    onChange(withTyped(roles, typed));
    onTyped("");
  }
  return (
    <div className="rolePick">
      <div className="startChips">
        {shown.map((id) => (
          <label key={id} className="startChip" data-role={id} data-selected={roles.includes(id) ? "true" : undefined}>
            <input ref={id === order[SHOWN_FIRST] ? next : undefined} type="checkbox" className="srOnly" checked={roles.includes(id)}
              disabled={disabled || (full && !roles.includes(id))} onChange={() => toggle(id)} />
            {roleLabel(id)}
          </label>
        ))}
        {!all && <button type="button" className="rolePick__more" disabled={disabled || full} onClick={() => setAll(true)}>More kinds of jobs</button>}
      </div>
      {all && <div className="rolePick__own">
        <input type="text" aria-label="Another job title" placeholder="Another job title" value={typed} maxLength={60}
          disabled={disabled || full} onChange={(e) => onTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing || !ownRole(typed)) return;
            e.preventDefault();
            add();
          }} />
        <button type="button" onClick={add} disabled={disabled || full || !ownRole(typed)}>Add</button>
      </div>}
      {full && <p className="cvHelp" role="status">Three is the most. Take one off to change it.</p>}
    </div>
  );
}
