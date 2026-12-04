"use client";

import { useRef, useState } from "react";

export function LeadNoteText({ content, hasImages, canEdit, disabled, onSave }: {
  content: string; hasImages: boolean; canEdit: boolean; disabled: boolean;
  onSave: (content: string, originalContent: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const [original, setOriginal] = useState(content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);

  if (!editing || !canEdit) return <>
    {content && <p className="lead-note-content">{content}</p>}
    {canEdit && <button type="button" className="text-link lead-note-edit-button" disabled={disabled} onClick={() => {
      setOriginal(content); setDraft(content); setError(""); setEditing(true);
    }}>Edit note</button>}
  </>;

  return <form className="lead-note-edit-form" onSubmit={async event => {
    event.preventDefault();
    if (!canEdit || pending.current || disabled || (!draft.trim() && !hasImages)) return;
    pending.current = true; setSaving(true); setError("");
    try { await onSave(draft.trim(), original); setEditing(false); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save the note."); }
    finally { pending.current = false; setSaving(false); }
  }}>
    <label className="form-field">Edit note<textarea aria-label="Edit note" maxLength={10000} rows={4} value={draft} disabled={disabled || saving} onChange={event => setDraft(event.target.value)} /></label>
    <small>Existing image attachments are kept.</small>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="lead-note-edit-actions">
      <button type="submit" className="button button-primary button-small" disabled={disabled || saving || (!draft.trim() && !hasImages)}>{saving ? "Saving..." : "Save note"}</button>
      <button type="button" className="button button-secondary button-small" disabled={saving} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
    </div>
  </form>;
}
