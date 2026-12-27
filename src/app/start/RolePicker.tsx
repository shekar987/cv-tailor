// The job a user wants: ready choices, up to three, and a line for any other.
// Used by /start after the CV is read, and by Jobs to change it later.
import { MAX_ROLES, ownRole, ROLE_CHOICES, roleLabel, withTyped } from "../../lib/targetRole.ts";

export default function RolePicker({ roles, typed, onChange, onTyped, disabled = false }: {
  roles: readonly string[];
  /** Kept by the page: its own button saves a typed job too, so "Add" is never a trap. */
  typed: string;
  onChange: (roles: string[]) => void;
  onTyped: (typed: string) => void;
  disabled?: boolean;
}) {
  const full = roles.length >= MAX_ROLES;
  const own = roles.filter((id) => !ROLE_CHOICES.some((role) => role.id === id));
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
          disabled={disabled || full} onChange={(e) => onTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing || !ownRole(typed)) return;
            e.preventDefault();
            add();
          }} />
        <button type="button" onClick={add} disabled={disabled || full || !ownRole(typed)}>Add</button>
      </div>
      {full && <p className="cvHelp" role="status">Three is the most. Take one off to change it.</p>}
    </div>
  );
}
