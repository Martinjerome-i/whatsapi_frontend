export const API_BASE_URL =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  emailVerified?: boolean;
}

export interface TenantMembershipSummary {
  id: string;
  name: string;
  slug: string;
  role: "OWNER" | "ADMIN" | "MEMBER";
  status?: string;
}

export interface WhatsappInstance {
  id: string;
  tenantId: string;
  instanceCode: string;
  name: string;
  status: string;
  phoneNumber: string | null;
  dailyLimit: number;
  minDelaySec: number;
  maxDelaySec: number;
  lastConnectedAt: string | null;
  lastDisconnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QrStatusResponse {
  instanceId: string;
  instanceCode?: string;
  status: string;
  connectionState?: string;
  socketConnected?: boolean;
  phoneNumber?: string | null;
  qr: string | null;
  qrDataUrl?: string | null;
  pairingCode?: string | null;
  expiresAt?: string | null;
}

export class ApiClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let inMemoryAccessToken: string | null = null;
let inFlightRefresh: Promise<{ user: AuthUser; accessToken: string }> | null = null;
const SESSION_HINT_KEY = "whatsapi_session_hint";

export function hasSessionHint(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

function setSessionHint(active: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (active) {
      window.localStorage.setItem(SESSION_HINT_KEY, "1");
    } else {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    tenantId?: string | null;
    auth?: boolean;
  } = {},
): Promise<T> {
  const { method = "GET", body, tenantId, auth = true } = options;
  const headers: Record<string, string> = {};

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (auth && inMemoryAccessToken) {
    headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;
  }
  if (tenantId) {
    headers["X-Tenant-Id"] = tenantId;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    credentials: "include",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const isJson = (res.headers.get("content-type") || "").includes("application/json");
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    const msg =
      (Array.isArray(data?.message) ? data.message.join(", ") : data?.message) ||
      data?.error?.message ||
      `Request failed (${res.status})`;
    throw new ApiClientError(msg, res.status);
  }

  return data as T;
}

export async function registerAccount(payload: {
  email: string;
  password: string;
  fullName: string;
}) {
  const data = await apiRequest<{
    user: AuthUser;
    tenant: TenantMembershipSummary;
    accessToken: string;
  }>("/auth/register", { method: "POST", body: payload, auth: false });
  setAccessToken(data.accessToken);
  setSessionHint(true);
  return data;
}

export async function loginAccount(payload: { email: string; password: string }) {
  const data = await apiRequest<{
    user: AuthUser;
    tenants?: TenantMembershipSummary[];
    tenant?: TenantMembershipSummary;
    accessToken: string;
  }>("/auth/login", { method: "POST", body: payload, auth: false });
  setAccessToken(data.accessToken);
  setSessionHint(true);
  return data;
}

export async function refreshSession() {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }
  inFlightRefresh = apiRequest<{
    user: AuthUser;
    accessToken: string;
  }>("/auth/refresh", { method: "POST", auth: false })
    .then((data) => {
      setAccessToken(data.accessToken);
      setSessionHint(true);
      return data;
    })
    .catch((err) => {
      setAccessToken(null);
      setSessionHint(false);
      throw err;
    })
    .finally(() => {
      inFlightRefresh = null;
    });
  return inFlightRefresh;
}

export async function logoutAccount() {
  try {
    await apiRequest("/auth/logout", { method: "POST", auth: false });
  } finally {
    setAccessToken(null);
    setSessionHint(false);
  }
}

export async function listTenants() {
  const data = await apiRequest<{ tenants: TenantMembershipSummary[] }>("/tenants");
  return data.tenants ?? [];
}

export async function createTenant(payload: { name: string; slug?: string }) {
  return apiRequest<{ tenant: TenantMembershipSummary }>("/tenants", {
    method: "POST",
    body: payload,
  });
}

export async function switchTenant(tenantId: string) {
  return apiRequest<{ tenant: TenantMembershipSummary }>(`/tenants/${tenantId}/switch`, {
    method: "POST",
    tenantId,
  });
}

export async function listInstances(tenantId: string) {
  const data = await apiRequest<{ instances: WhatsappInstance[] }>("/instances", {
    tenantId,
  });
  return data.instances ?? [];
}

export async function createInstance(
  tenantId: string,
  payload: { name: string; dailyLimit?: number; minDelaySec?: number; maxDelaySec?: number },
) {
  return apiRequest<{ instance: WhatsappInstance }>("/instances", {
    method: "POST",
    tenantId,
    body: payload,
  });
}

export async function connectInstance(
  tenantId: string,
  instanceId: string,
  payload: { phoneNumber?: string } = {},
) {
  return apiRequest<{
    instance: WhatsappInstance;
    queued: boolean;
    queueUnavailable: boolean;
    error?: string;
  }>(`/instances/${instanceId}/connect`, {
    method: "POST",
    tenantId,
    body: payload,
  });
}

export async function getInstanceQr(tenantId: string, instanceId: string) {
  return apiRequest<QrStatusResponse>(`/instances/${instanceId}/qr`, {
    tenantId,
  });
}

export async function disconnectInstance(tenantId: string, instanceId: string) {
  return apiRequest<{ instance: WhatsappInstance; queued: boolean }>(
    `/instances/${instanceId}/disconnect`,
    { method: "POST", tenantId },
  );
}

// ============================================================================
// CRM Types & API Helpers (Phase 5.3.1)
// ============================================================================

export type CrmFieldType =
  | "TEXT"
  | "TEXTAREA"
  | "NUMBER"
  | "EMAIL"
  | "PHONE"
  | "DATE"
  | "DATETIME"
  | "DROPDOWN"
  | "MULTI_SELECT"
  | "CHECKBOX"
  | "URL";

export interface CrmFieldOption {
  value: string;
  label: string;
}

export interface CrmFieldDefinition {
  id: string;
  tenantId: string;
  fieldKey: string;
  label: string;
  fieldType: CrmFieldType;
  isBuiltIn: boolean;
  isEnabled: boolean;
  isRequired: boolean;
  displayOrder: number;
  defaultValue: unknown;
  options: CrmFieldOption[] | string[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface CrmTag {
  id: string;
  tenantId?: string;
  name: string;
  color: string | null;
  archivedAt: string | null;
}

export interface CrmContact {
  id: string;
  tenantId: string;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  company: string | null;
  notes: string | null;
  source: string;
  customFields: Record<string, unknown>;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tags: CrmTag[];
}

export async function listCrmFields(tenantId: string) {
  const data = await apiRequest<{ fields: CrmFieldDefinition[] }>("/crm/fields", { tenantId });
  return data.fields ?? [];
}

export async function createCrmField(
  tenantId: string,
  payload: {
    fieldKey: string;
    label: string;
    fieldType: CrmFieldType;
    isEnabled?: boolean;
    isRequired?: boolean;
    defaultValue?: unknown;
    options?: Array<string | CrmFieldOption>;
  },
) {
  return apiRequest<{ field: CrmFieldDefinition }>("/crm/fields", {
    method: "POST",
    tenantId,
    body: payload,
  });
}

export async function updateCrmField(
  tenantId: string,
  fieldId: string,
  payload: {
    label?: string;
    isEnabled?: boolean;
    isRequired?: boolean;
    displayOrder?: number;
    defaultValue?: unknown;
    options?: Array<string | CrmFieldOption>;
  },
) {
  return apiRequest<{ field: CrmFieldDefinition }>(`/crm/fields/${fieldId}`, {
    method: "PATCH",
    tenantId,
    body: payload,
  });
}

export async function reorderCrmFields(tenantId: string, fieldIds: string[]) {
  return apiRequest<{ fields: CrmFieldDefinition[] }>("/crm/fields/reorder", {
    method: "POST",
    tenantId,
    body: { fieldIds },
  });
}

export async function deleteCrmField(tenantId: string, fieldId: string) {
  return apiRequest<{ deleted: boolean; id: string }>(`/crm/fields/${fieldId}`, {
    method: "DELETE",
    tenantId,
  });
}

export async function listCrmTags(tenantId: string, includeArchived = false) {
  const qs = includeArchived ? "?includeArchived=true" : "";
  const data = await apiRequest<{ tags: CrmTag[] }>(`/crm/tags${qs}`, { tenantId });
  return data.tags ?? [];
}

export async function createCrmTag(
  tenantId: string,
  payload: { name: string; color?: string },
) {
  return apiRequest<{ tag: CrmTag }>("/crm/tags", {
    method: "POST",
    tenantId,
    body: payload,
  });
}

export async function archiveCrmTag(tenantId: string, tagId: string) {
  return apiRequest<{ tag: CrmTag }>(`/crm/tags/${tagId}/archive`, {
    method: "POST",
    tenantId,
  });
}

export async function listCrmContacts(
  tenantId: string,
  params: {
    search?: string;
    tagId?: string;
    archived?: boolean;
    page?: number;
    limit?: number;
  } = {},
) {
  const qs = new URLSearchParams();
  if (params.search) qs.set("search", params.search);
  if (params.tagId) qs.set("tagId", params.tagId);
  if (params.archived) qs.set("archived", "true");
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<{
    contacts: CrmContact[];
    total: number;
    page: number;
    limit: number;
  }>(`/crm/contacts${suffix}`, { tenantId });
}

export async function createCrmContact(
  tenantId: string,
  payload: Record<string, unknown>,
) {
  return apiRequest<{ contact: CrmContact }>("/crm/contacts", {
    method: "POST",
    tenantId,
    body: payload,
  });
}

export async function updateCrmContact(
  tenantId: string,
  contactId: string,
  payload: Record<string, unknown>,
) {
  return apiRequest<{ contact: CrmContact }>(`/crm/contacts/${contactId}`, {
    method: "PATCH",
    tenantId,
    body: payload,
  });
}

export async function archiveCrmContact(tenantId: string, contactId: string) {
  return apiRequest<{ contact: CrmContact }>(`/crm/contacts/${contactId}/archive`, {
    method: "POST",
    tenantId,
  });
}

export async function unarchiveCrmContact(tenantId: string, contactId: string) {
  return apiRequest<{ contact: CrmContact }>(`/crm/contacts/${contactId}/unarchive`, {
    method: "POST",
    tenantId,
  });
}

export async function assignCrmContactTags(
  tenantId: string,
  contactId: string,
  tagIds: string[],
) {
  return apiRequest<{ contact: CrmContact }>(`/crm/contacts/${contactId}/tags`, {
    method: "POST",
    tenantId,
    body: { tagIds },
  });
}

export async function removeCrmContactTag(
  tenantId: string,
  contactId: string,
  tagId: string,
) {
  return apiRequest<{ contact: CrmContact }>(`/crm/contacts/${contactId}/tags/${tagId}`, {
    method: "DELETE",
    tenantId,
  });
}
