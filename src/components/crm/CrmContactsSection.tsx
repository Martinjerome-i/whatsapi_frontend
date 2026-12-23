"use client";

import { useCallback, useEffect, useState } from "react";
import {
  type CrmContact,
  type CrmFieldDefinition,
  type CrmTag,
  archiveCrmContact,
  archiveCrmTag,
  assignCrmContactTags,
  createCrmContact,
  createCrmTag,
  listCrmContacts,
  listCrmFields,
  listCrmTags,
  removeCrmContactTag,
  unarchiveCrmContact,
  updateCrmContact,
} from "@/lib/api";
import { CrmDynamicForm } from "./CrmDynamicForm";

interface Props {
  tenantId: string;
  tenantName: string;
  onError: (msg: string | null) => void;
  onInfo: (msg: string | null) => void;
}

export function CrmContactsSection({ tenantId, tenantName, onError, onInfo }: Props) {
  const [fields, setFields] = useState<CrmFieldDefinition[]>([]);
  const [tags, setTags] = useState<CrmTag[]>([]);
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingContact, setEditingContact] = useState<CrmContact | null>(null);
  const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
  const [formBusy, setFormBusy] = useState(false);

  const [newTagName, setNewTagName] = useState("");
  const [tagBusy, setTagBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [fieldList, tagList, contactRes] = await Promise.all([
        listCrmFields(tenantId),
        listCrmTags(tenantId, false),
        listCrmContacts(tenantId, {
          search: search.trim() || undefined,
          tagId: tagFilter || undefined,
          archived: showArchived,
          limit: 50,
        }),
      ]);
      setFields(fieldList);
      setTags(tagList);
      setContacts(contactRes.contacts);
      setTotal(contactRes.total);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load CRM contacts.");
    } finally {
      setLoading(false);
    }
  }, [tenantId, search, tagFilter, showArchived, onError]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSaveContact(
    payload: Record<string, unknown>,
    selectedTagIds: string[],
  ) {
    onError(null);
    onInfo(null);
    setFormBusy(true);
    try {
      if (editingContact) {
        await updateCrmContact(tenantId, editingContact.id, payload);
        const currentIds = new Set(editingContact.tags.map((t) => t.id));
        const nextIds = new Set(selectedTagIds);
        const toAdd = selectedTagIds.filter((id) => !currentIds.has(id));
        const toRemove = Array.from(currentIds).filter((id) => !nextIds.has(id));
        if (toAdd.length > 0) {
          await assignCrmContactTags(tenantId, editingContact.id, toAdd);
        }
        for (const tid of toRemove) {
          await removeCrmContactTag(tenantId, editingContact.id, tid);
        }
        onInfo("Contact updated.");
      } else {
        await createCrmContact(tenantId, payload);
        onInfo("Contact created.");
      }
      setShowForm(false);
      setEditingContact(null);
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save contact.");
    } finally {
      setFormBusy(false);
    }
  }

  async function handleArchiveToggle(contact: CrmContact) {
    onError(null);
    try {
      if (contact.archivedAt) {
        await unarchiveCrmContact(tenantId, contact.id);
        onInfo(`Restored "${contact.name}".`);
      } else {
        await archiveCrmContact(tenantId, contact.id);
        onInfo(`Archived "${contact.name}".`);
      }
      if (selectedContact?.id === contact.id) setSelectedContact(null);
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update contact status.");
    }
  }

  async function handleCreateTag(e: React.FormEvent) {
    e.preventDefault();
    if (!newTagName.trim()) return;
    onError(null);
    setTagBusy(true);
    try {
      await createCrmTag(tenantId, { name: newTagName.trim() });
      setNewTagName("");
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to create tag.");
    } finally {
      setTagBusy(false);
    }
  }

  async function handleArchiveTag(tagId: string) {
    onError(null);
    try {
      await archiveCrmTag(tenantId, tagId);
      if (tagFilter === tagId) setTagFilter("");
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to archive tag.");
    }
  }

  return (
    <div className="space-y-6">
      {/* Tags Management Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Contact Tags — {tenantName}
            </h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {tags.length === 0 ? (
                <span className="text-xs text-slate-500">No tags yet.</span>
              ) : (
                tags.map((tag) => (
                  <span
                    key={tag.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700"
                  >
                    {tag.name}
                    <button
                      type="button"
                      onClick={() => handleArchiveTag(tag.id)}
                      title="Archive tag"
                      className="text-slate-400 hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleCreateTag} className="flex gap-2">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="New tag (e.g. VIP)"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={tagBusy}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              {tagBusy ? "Adding..." : "Add Tag"}
            </button>
          </form>
        </div>
      </section>

      {/* Add / Edit Contact Dynamic Form */}
      {showForm && (
        <section className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            {editingContact ? `Edit Contact — ${editingContact.name}` : "Add Contact"}
          </h2>
          <CrmDynamicForm
            fields={fields}
            tags={tags}
            initialContact={editingContact}
            busy={formBusy}
            onSubmit={handleSaveContact}
            onCancel={() => {
              setShowForm(false);
              setEditingContact(null);
            }}
          />
        </section>
      )}

      {/* Contact List */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">
            Contacts ({total})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, email..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value="">All Tags</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              Archived
            </label>
            <button
              type="button"
              onClick={() => {
                setEditingContact(null);
                setShowForm(true);
              }}
              className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
            >
              + Add Contact
            </button>
          </div>
        </div>

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading contacts...</p>
        ) : contacts.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">
            No contacts match the current filters.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {contacts.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3.5"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{c.name}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                      {c.phone}
                    </span>
                    {c.tags.map((t) => (
                      <span
                        key={t.id}
                        className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200"
                      >
                        {t.name}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {[c.email, c.company, c.address].filter(Boolean).join(" · ") || "No extra details"}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedContact(selectedContact?.id === c.id ? null : c)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingContact(c);
                      setShowForm(true);
                    }}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchiveToggle(c)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {c.archivedAt ? "Unarchive" : "Archive"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Contact Details Panel */}
      {selectedContact && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Contact Details — {selectedContact.name}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedContact(null)}
              className="text-xs text-slate-500 hover:underline"
            >
              Close
            </button>
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            {fields
              .filter((f) => f.isEnabled)
              .map((f) => {
                const raw = f.isBuiltIn
                  ? (selectedContact as unknown as Record<string, unknown>)[f.fieldKey]
                  : selectedContact.customFields?.[f.fieldKey];
                const display = Array.isArray(raw)
                  ? raw.join(", ")
                  : typeof raw === "boolean"
                    ? raw
                      ? "Yes"
                      : "No"
                    : String(raw ?? "—");
                return (
                  <div key={f.id}>
                    <dt className="text-xs font-medium text-slate-500">{f.label}</dt>
                    <dd className="text-slate-900">{display || "—"}</dd>
                  </div>
                );
              })}
          </dl>
        </section>
      )}
    </div>
  );
}

