// The job a user wants: ready choices, up to three, and a line for any other.
// Used by /start after the CV is read, and by Jobs to change it later.
import { useState } from "react";
import { MAX_ROLES, ownRole, ROLE_CHOICES, roleLabel } from "../../lib/targetRole.ts";

export default function RolePicker({ roles, onChange, disabled = false, name = "role" }: {
  roles: readonly string[];
  onChange: (roles: string[]) => void;
  disabled?: boolean;
  name?: string;
}) {
  const [typed, setTyped] = useState("");
  const full = roles.length >= MAX_ROLES;
  const own = roles.filter((id) => !ROLE_CHOICES.some((role) => role.id === id));
  function toggle(id: string) {
    onChange(roles.includes(id) ? roles.filter((role) => role !== id) : [...roles, id].slice(0, MAX_ROLES));
  }
  // Leaving the box adds the job too, so nothing typed is lost for want of a button.
  function add() {
    const id = ownRole(typed);
    if (!id || full) return;
    if (!roles.includes(id)) onChange([...roles, id]);
    setTyped("");
  }
  return (
    <div className="rolePick">
      <div className="startChips">
        {[...ROLE_CHOICES.map((role) => role.id), ...own].map((id) => (
          <label key={id} className="startChip" data-role={id} data-selected={roles.includes(id) ? "true" : undefined}>
            <input type="checkbox" className="srOnly" checked={roles.includes(id)}
              disabled={disabled || (full && !roles.includes(id))} onChange={() => toggle(id)} />
            {roleLabel(id)}
          </label>
        ))}
      </div>
      <div className="rolePick__own">
        <input type="text" aria-label="Another job title" placeholder="Another job title" value={typed} maxLength={60}
          id={name + "-own"} disabled={disabled || full} onChange={(e) => setTyped(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            add();
          }} />
        <button type="button" onClick={add} disabled={disabled || full || !ownRole(typed)}>Add</button>
      </div>
      {full && <p className="cvHelp" role="status">Three is the most. Take one off to change it.</p>}
    </div>
  );
}
