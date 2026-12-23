"use client";

import { useCallback, useEffect, useState } from "react";
import {
  type CrmFieldDefinition,
  type CrmFieldType,
  createCrmField,
  deleteCrmField,
  listCrmFields,
  reorderCrmFields,
  updateCrmField,
} from "@/lib/api";

const FIELD_TYPES: CrmFieldType[] = [
  "TEXT",
  "TEXTAREA",
  "NUMBER",
  "EMAIL",
  "PHONE",
  "DATE",
  "DATETIME",
  "DROPDOWN",
  "MULTI_SELECT",
  "CHECKBOX",
  "URL",
];

interface Props {
  tenantId: string;
  tenantName: string;
  canManageFields: boolean;
  onError: (msg: string | null) => void;
  onInfo: (msg: string | null) => void;
}

export function CrmFieldSettingsSection({
  tenantId,
  tenantName,
  canManageFields,
  onError,
  onInfo,
}: Props) {
  const [fields, setFields] = useState<CrmFieldDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState<Record<string, { label: string; isEnabled: boolean; isRequired: boolean; optionsText: string }>>({});

  const [newKey, setNewKey] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState<CrmFieldType>("TEXT");
  const [newRequired, setNewRequired] = useState(false);
  const [newOptionsText, setNewOptionsText] = useState("");
  const [adding, setAdding] = useState(false);

  const loadFields = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listCrmFields(tenantId);
      setFields(list);
      const map: typeof edits = {};
      for (const f of list) {
        const opts = Array.isArray(f.options)
          ? f.options.map((o) => (typeof o === "string" ? o : o.label || o.value)).join(", ")
          : "";
        map[f.id] = {
          label: f.label,
          isEnabled: f.isEnabled,
          isRequired: f.isRequired,
          optionsText: opts,
        };
      }
      setEdits(map);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load CRM field definitions.");
    } finally {
      setLoading(false);
    }
  }, [tenantId, onError]);

  useEffect(() => {
    loadFields();
  }, [loadFields]);

  async function handleSaveField(field: CrmFieldDefinition) {
    const draft = edits[field.id];
    if (!draft) return;
    onError(null);
    onInfo(null);
    try {
      const payload: Parameters<typeof updateCrmField>[2] = {
        label: draft.label.trim(),
        isEnabled: draft.isEnabled,
        isRequired: draft.isRequired,
      };
      if (field.fieldType === "DROPDOWN" || field.fieldType === "MULTI_SELECT") {
        payload.options = draft.optionsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      }
      await updateCrmField(tenantId, field.id, payload);
      onInfo(`Saved field "${draft.label}".`);
      await loadFields();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save field.");
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    const reordered = [...fields];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setFields(reordered);
    try {
      await reorderCrmFields(
        tenantId,
        reordered.map((f) => f.id),
      );
      onInfo("Field order updated.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to reorder fields.");
      await loadFields();
    }
  }

  async function handleDeleteCustomField(field: CrmFieldDefinition) {
    onError(null);
    try {
      await deleteCrmField(tenantId, field.id);
      onInfo(`Deleted custom field "${field.label}".`);
      await loadFields();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete field.");
    }
  }

  async function handleAddCustomField(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    onInfo(null);
    setAdding(true);
    try {
      const options =
        newType === "DROPDOWN" || newType === "MULTI_SELECT"
          ? newOptionsText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;

      await createCrmField(tenantId, {
        fieldKey: newKey.trim().toLowerCase(),
        label: newLabel.trim(),
        fieldType: newType,
        isRequired: newRequired,
        options,
      });
      setNewKey("");
      setNewLabel("");
      setNewType("TEXT");
      setNewRequired(false);
      setNewOptionsText("");
      onInfo("Custom CRM field created.");
      await loadFields();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to create custom field.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          CRM Field Configuration — {tenantName}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Configure built-in and custom fields for this workspace. Disabling a field hides it from
          the form without deleting stored contact values.
        </p>

        {!canManageFields && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Only workspace OWNER or ADMIN roles can modify CRM field definitions.
          </p>
        )}

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading fields...</p>
        ) : (
          <div className="mt-4 space-y-3">
            {fields.map((field, idx) => {
              const draft = edits[field.id] ?? {
                label: field.label,
                isEnabled: field.isEnabled,
                isRequired: field.isRequired,
                optionsText: "",
              };
              const hasOptions =
                field.fieldType === "DROPDOWN" || field.fieldType === "MULTI_SELECT";

              return (
                <div
                  key={field.id}
                  className="rounded-lg border border-slate-200 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                      {field.fieldKey}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                      {field.fieldType}
                    </span>
                    <span className="text-xs text-slate-500">
                      {field.isBuiltIn ? "Built-in" : "Custom"}
                    </span>

                    <input
                      type="text"
                      disabled={!canManageFields}
                      value={draft.label}
                      onChange={(e) =>
                        setEdits((prev) => ({
                          ...prev,
                          [field.id]: { ...draft, label: e.target.value },
                        }))
                      }
                      className="min-w-[180px] flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-sm text-slate-900"
                    />

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        disabled={!canManageFields}
                        checked={draft.isEnabled}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [field.id]: { ...draft, isEnabled: e.target.checked },
                          }))
                        }
                      />
                      Enabled
                    </label>

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        disabled={!canManageFields}
                        checked={draft.isRequired}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [field.id]: { ...draft, isRequired: e.target.checked },
                          }))
                        }
                      />
                      Required
                    </label>

                    {canManageFields && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleMove(idx, -1)}
                          disabled={idx === 0}
                          className="rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-40"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, 1)}
                          disabled={idx === fields.length - 1}
                          className="rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-40"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveField(field)}
                          className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          Save
                        </button>
                        {!field.isBuiltIn && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomField(field)}
                            className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {hasOptions && (
                    <div>
                      <label className="block text-xs text-slate-500">
                        Options (comma-separated)
                      </label>
                      <input
                        type="text"
                        disabled={!canManageFields}
                        value={draft.optionsText}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [field.id]: { ...draft, optionsText: e.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {canManageFields && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-base font-semibold text-slate-900">Add Custom Field</h3>
          <form
            onSubmit={handleAddCustomField}
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4"
          >
            <input
              type="text"
              required
              pattern="^[a-z][a-z0-9_]*$"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="field_key (e.g. shirt_size)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <input
              type="text"
              required
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Display Label (e.g. Shirt Size)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as CrmFieldType)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={newRequired}
                  onChange={(e) => setNewRequired(e.target.checked)}
                />
                Required
              </label>
              <button
                type="submit"
                disabled={adding}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                {adding ? "Adding..." : "Add Field"}
              </button>
            </div>
            {(newType === "DROPDOWN" || newType === "MULTI_SELECT") && (
              <input
                type="text"
                required
                value={newOptionsText}
                onChange={(e) => setNewOptionsText(e.target.value)}
                placeholder="Comma-separated options (e.g. Small, Medium, Large)"
                className="sm:col-span-4 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            )}
          </form>
        </section>
      )}
    </div>
  );
}

