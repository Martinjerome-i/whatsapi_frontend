"use client";

import { useState } from "react";
import type { CrmContact, CrmFieldDefinition, CrmFieldOption, CrmTag } from "@/lib/api";

interface Props {
  fields: CrmFieldDefinition[];
  tags: CrmTag[];
  initialContact?: CrmContact | null;
  busy: boolean;
  onSubmit: (payload: Record<string, unknown>, selectedTagIds: string[]) => Promise<void>;
  onCancel: () => void;
}

function normalizeOptions(raw: CrmFieldOption[] | string[] | null): CrmFieldOption[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : { value: opt.value, label: opt.label || opt.value },
  );
}

function getInitialValue(
  def: CrmFieldDefinition,
  contact?: CrmContact | null,
): unknown {
  if (contact) {
    if (def.isBuiltIn) {
      return (contact as unknown as Record<string, unknown>)[def.fieldKey] ?? "";
    }
    const val = contact.customFields?.[def.fieldKey];
    if (val !== undefined && val !== null) return val;
  }
  if (def.defaultValue !== undefined && def.defaultValue !== null) {
    return def.defaultValue;
  }
  if (def.fieldType === "CHECKBOX") return false;
  if (def.fieldType === "MULTI_SELECT") return [];
  return "";
}

export function CrmDynamicForm({
  fields,
  tags,
  initialContact,
  busy,
  onSubmit,
  onCancel,
}: Props) {
  const enabledFields = fields
    .filter((f) => f.isEnabled)
    .sort((a, b) => a.displayOrder - b.displayOrder);

  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const f of enabledFields) {
      init[f.fieldKey] = getInitialValue(f, initialContact);
    }
    return init;
  });

  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(() =>
    initialContact ? initialContact.tags.map((t) => t.id) : [],
  );

  function setField(key: string, val: unknown) {
    setValues((prev) => ({ ...prev, [key]: val }));
  }

  function toggleMultiSelect(key: string, optionVal: string) {
    const current = Array.isArray(values[key]) ? (values[key] as string[]) : [];
    const next = current.includes(optionVal)
      ? current.filter((v) => v !== optionVal)
      : [...current, optionVal];
    setField(key, next);
  }

  function toggleTag(tagId: string) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload: Record<string, unknown> = {};
    const customFields: Record<string, unknown> = {};

    for (const f of enabledFields) {
      const raw = values[f.fieldKey];
      if (f.isBuiltIn) {
        if (raw !== "" && raw !== undefined && raw !== null) {
          payload[f.fieldKey] = raw;
        } else if (initialContact) {
          payload[f.fieldKey] = null;
        }
      } else {
        if (f.fieldType === "NUMBER") {
          if (raw === "" || raw === null || raw === undefined) {
            customFields[f.fieldKey] = null;
          } else {
            customFields[f.fieldKey] = Number(raw);
          }
        } else if (f.fieldType === "CHECKBOX") {
          customFields[f.fieldKey] = Boolean(raw);
        } else if (f.fieldType === "MULTI_SELECT") {
          customFields[f.fieldKey] = Array.isArray(raw) ? raw : [];
        } else {
          customFields[f.fieldKey] = raw === "" ? null : raw;
        }
      }
    }

    payload.customFields = customFields;
    if (!initialContact) {
      payload.tagIds = selectedTagIds;
    }

    await onSubmit(payload, selectedTagIds);
  }

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {enabledFields.map((def) => {
          const val = values[def.fieldKey];
          const opts = normalizeOptions(def.options);
          const inputId = `crm-field-${def.fieldKey}`;

          return (
            <div
              key={def.id}
              className={
                def.fieldType === "TEXTAREA" || def.fieldType === "MULTI_SELECT"
                  ? "sm:col-span-2"
                  : ""
              }
            >
              <label htmlFor={inputId} className="block text-sm font-medium text-slate-700">
                {def.label}
                {def.isRequired && <span className="ml-1 text-red-600">*</span>}
              </label>

              {def.fieldType === "TEXTAREA" && (
                <textarea
                  id={inputId}
                  rows={2}
                  required={def.isRequired}
                  value={String(val ?? "")}
                  onChange={(e) => setField(def.fieldKey, e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              )}

              {def.fieldType === "DROPDOWN" && (
                <select
                  id={inputId}
                  required={def.isRequired}
                  value={String(val ?? "")}
                  onChange={(e) => setField(def.fieldKey, e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="">Select {def.label}</option>
                  {opts.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}

              {def.fieldType === "MULTI_SELECT" && (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {opts.map((o) => {
                    const checked = Array.isArray(val) && val.includes(o.value);
                    return (
                      <button
                        key={o.value}
                        type="button"
                        onClick={() => toggleMultiSelect(def.fieldKey, o.value)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium ${
                          checked
                            ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                            : "border-slate-300 bg-white text-slate-700"
                        }`}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {def.fieldType === "CHECKBOX" && (
                <label className="mt-2 inline-flex items-center gap-2 text-sm text-slate-700">
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => setField(def.fieldKey, e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <span>Yes</span>
                </label>
              )}

              {!["TEXTAREA", "DROPDOWN", "MULTI_SELECT", "CHECKBOX"].includes(def.fieldType) && (
                <input
                  id={inputId}
                  type={
                    def.fieldType === "NUMBER"
                      ? "number"
                      : def.fieldType === "EMAIL"
                        ? "email"
                        : def.fieldType === "PHONE"
                          ? "tel"
                          : def.fieldType === "DATE"
                            ? "date"
                            : def.fieldType === "DATETIME"
                              ? "datetime-local"
                              : def.fieldType === "URL"
                                ? "url"
                                : "text"
                  }
                  required={def.isRequired}
                  value={String(val ?? "")}
                  onChange={(e) => setField(def.fieldKey, e.target.value)}
                  placeholder={def.fieldType === "PHONE" ? "+919876543210" : undefined}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              )}
            </div>
          );
        })}
      </div>

      {tags.length > 0 && (
        <div>
          <span className="block text-sm font-medium text-slate-700">Tags</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {tags.map((tag) => {
              const active = selectedTagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    active
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-slate-300 bg-white text-slate-600"
                  }`}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {busy ? "Saving..." : initialContact ? "Update Contact" : "Create Contact"}
        </button>
      </div>
    </form>
  );
}

