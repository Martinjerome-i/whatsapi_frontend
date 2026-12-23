"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CrmContactsSection } from "@/components/crm/CrmContactsSection";
import { CrmFieldSettingsSection } from "@/components/crm/CrmFieldSettingsSection";
import {
  API_BASE_URL,
  type AuthUser,
  type QrStatusResponse,
  type TenantMembershipSummary,
  type WhatsappInstance,
  connectInstance,
  createInstance,
  createTenant,
  disconnectInstance,
  getInstanceQr,
  hasSessionHint,
  listInstances,
  listTenants,
  loginAccount,
  logoutAccount,
  refreshSession,
  registerAccount,
  switchTenant,
} from "@/lib/api";

function resolveConnectionState(
  inst: WhatsappInstance,
  qr?: QrStatusResponse,
): string {
  if (qr?.connectionState) {
    return qr.connectionState;
  }
  if (inst.status === "AUTHORIZED") {
    return qr?.socketConnected === false ? "RECONNECTING" : "AUTHORIZED";
  }
  return inst.status;
}

function getBadgeStyle(state: string): string {
  switch (state) {
    case "CONNECTED":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "CONNECTING":
    case "RECONNECTING":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "QR":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "LOGGED_OUT":
      return "bg-red-50 text-red-700 border-red-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export default function HomePage() {
  const [booting, setBooting] = useState(true);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenants, setTenants] = useState<TenantMembershipSummary[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string>("");
  const [instances, setInstances] = useState<WhatsappInstance[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, QrStatusResponse>>({});

  // Auth form state
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  // Workspace form state
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [workspaceBusy, setWorkspaceBusy] = useState(false);

  // Instance form state
  const [instanceName, setInstanceName] = useState("");
  const [dailyLimit, setDailyLimit] = useState("200");
  const [minDelaySec, setMinDelaySec] = useState("5");
  const [maxDelaySec, setMaxDelaySec] = useState("15");
  const [instanceBusy, setInstanceBusy] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"instances" | "crm-contacts" | "crm-fields">(
    "instances",
  );

  const syncInstancesWithStatus = useCallback(
    async (tenantId: string) => {
      const list = await listInstances(tenantId);
      setInstances(list);
      if (list.length === 0) {
        setQrMap({});
        return;
      }
      const statuses = await Promise.all(
        list.map((inst) =>
          getInstanceQr(tenantId, inst.id).catch(() => null),
        ),
      );
      const nextMap: Record<string, QrStatusResponse> = {};
      statuses.forEach((qr, idx) => {
        if (qr) {
          nextMap[list[idx].id] = qr;
        }
      });
      setQrMap(nextMap);
    },
    [],
  );

  const loadWorkspaceData = useCallback(
    async (preferredTenantId?: string) => {
      const tenantList = await listTenants();
      setTenants(tenantList);
      const chosenId =
        preferredTenantId && tenantList.some((t) => t.id === preferredTenantId)
          ? preferredTenantId
          : tenantList[0]?.id || "";
      setActiveTenantId(chosenId);

      if (chosenId) {
        await syncInstancesWithStatus(chosenId);
      } else {
        setInstances([]);
        setQrMap({});
      }
    },
    [syncInstancesWithStatus],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!hasSessionHint()) {
        if (!cancelled) setBooting(false);
        return;
      }
      try {
        const refreshed = await refreshSession();
        if (!cancelled) {
          setUser(refreshed.user);
          await loadWorkspaceData();
        }
      } catch {
        // Session expired or invalid; show login/register form
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData]);

  // Poll only while any instance is in a transitional state (CONNECTING, QR, RECONNECTING)
  const needsPolling = useMemo(() => {
    return instances.some((inst) => {
      const state = resolveConnectionState(inst, qrMap[inst.id]);
      return state === "CONNECTING" || state === "QR" || state === "RECONNECTING";
    });
  }, [instances, qrMap]);

  useEffect(() => {
    if (!user || !activeTenantId || !needsPolling) {
      return;
    }

    const timer = setInterval(() => {
      void syncInstancesWithStatus(activeTenantId)
        .then(() => {
          setInfoMsg((prev) =>
            prev && prev.startsWith("Connection requested") ? null : prev,
          );
        })
        .catch(() => {});
    }, 2500);

    return () => clearInterval(timer);
  }, [user, activeTenantId, needsPolling, syncInstancesWithStatus]);

  // Clear "Fetching QR status..." banner once no instance is connecting/QR
  useEffect(() => {
    if (!needsPolling && infoMsg && infoMsg.startsWith("Connection requested")) {
      const hasConnected = instances.some(
        (inst) => resolveConnectionState(inst, qrMap[inst.id]) === "CONNECTED",
      );
      setInfoMsg(hasConnected ? "WhatsApp session connected." : null);
    }
  }, [needsPolling, infoMsg, instances, qrMap]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setAuthBusy(true);

    try {
      if (authMode === "register") {
        const res = await registerAccount({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
        });
        setUser(res.user);
        await loadWorkspaceData(res.tenant?.id);
        setInfoMsg("Account and default workspace created.");
      } else {
        const res = await loginAccount({ email: email.trim(), password });
        setUser(res.user);
        await loadWorkspaceData(res.tenant?.id);
        setInfoMsg("Signed in successfully.");
      }
      setPassword("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    setErrorMsg(null);
    setInfoMsg(null);
    await logoutAccount();
    setUser(null);
    setTenants([]);
    setActiveTenantId("");
    setInstances([]);
    setQrMap({});
  }

  async function handleSwitchTenant(tenantId: string) {
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await switchTenant(tenantId);
      setActiveTenantId(tenantId);
      await syncInstancesWithStatus(tenantId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to switch workspace.");
    }
  }

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setWorkspaceBusy(true);
    try {
      const res = await createTenant({ name: newWorkspaceName.trim() });
      setNewWorkspaceName("");
      await loadWorkspaceData(res.tenant.id);
      setInfoMsg(`Workspace "${res.tenant.name}" created.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create workspace.");
    } finally {
      setWorkspaceBusy(false);
    }
  }

  async function handleCreateInstance(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTenantId || !instanceName.trim()) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setInstanceBusy(true);
    try {
      const res = await createInstance(activeTenantId, {
        name: instanceName.trim(),
        dailyLimit: Number(dailyLimit) || 200,
        minDelaySec: Number(minDelaySec) || 5,
        maxDelaySec: Number(maxDelaySec) || 15,
      });
      setInstanceName("");
      setInstances((prev) => [res.instance, ...prev]);
      setInfoMsg(`Instance "${res.instance.name}" created (Code: ${res.instance.instanceCode}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create instance.");
    } finally {
      setInstanceBusy(false);
    }
  }

  async function handleConnect(instanceId: string) {
    if (!activeTenantId) return;
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await connectInstance(activeTenantId, instanceId);
      setInstances((prev) =>
        prev.map((item) => (item.id === instanceId ? res.instance : item)),
      );
      if (res.queueUnavailable) {
        setErrorMsg(res.error || "Worker queue is currently unavailable.");
      } else {
        setInfoMsg("Connection requested. Fetching QR status...");
        const qr = await getInstanceQr(activeTenantId, instanceId);
        setQrMap((prev) => ({ ...prev, [instanceId]: qr }));
        if (qr.connectionState === "CONNECTED") {
          setInfoMsg("WhatsApp session connected.");
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start connection.");
    }
  }

  async function handleRefreshQr(instanceId: string) {
    if (!activeTenantId) return;
    setErrorMsg(null);
    try {
      await syncInstancesWithStatus(activeTenantId);
      const qr = await getInstanceQr(activeTenantId, instanceId);
      setQrMap((prev) => ({ ...prev, [instanceId]: qr }));
      if (qr.connectionState === "CONNECTED") {
        setInfoMsg("WhatsApp session connected.");
      } else if (qr.connectionState === "DISCONNECTED" || qr.connectionState === "LOGGED_OUT") {
        setInfoMsg(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to refresh QR status.");
    }
  }

  async function handleDisconnect(instanceId: string) {
    if (!activeTenantId) return;
    setErrorMsg(null);
    try {
      await disconnectInstance(activeTenantId, instanceId);
      await syncInstancesWithStatus(activeTenantId);
      setInfoMsg("Disconnect requested.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to disconnect instance.");
    }
  }

  if (booting) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-700">
        <p className="text-sm font-medium">Loading WhatsApp API SaaS...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-semibold text-slate-900">WhatsApp API SaaS</h1>
          <p className="mt-1 text-sm text-slate-600">
            {authMode === "login"
              ? "Sign in to manage your workspaces and WhatsApp instances."
              : "Create an account to provision your first workspace."}
          </p>

          <div className="mt-5 flex rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setErrorMsg(null);
              }}
              className={`flex-1 rounded-md py-1.5 transition ${
                authMode === "login"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode("register");
                setErrorMsg(null);
              }}
              className={`flex-1 rounded-md py-1.5 transition ${
                authMode === "register"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Register
            </button>
          </div>

          {errorMsg && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              {infoMsg}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            {authMode === "register" && (
              <div>
                <label className="block text-sm font-medium text-slate-700" htmlFor="fullName">
                  Full Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={authBusy}
              className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {authBusy
                ? "Please wait..."
                : authMode === "login"
                  ? "Sign In"
                  : "Create Account"}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-400">API: {API_BASE_URL}</p>
        </div>
      </main>
    );
  }

  const activeTenant = tenants.find((t) => t.id === activeTenantId) || null;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">WhatsApp API SaaS</h1>
            <p className="text-xs text-slate-500">
              Signed in as {user.fullName} ({user.email})
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Sign Out
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}
        {infoMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {infoMsg}
          </div>
        )}

        {/* Workspace Selection & Creation */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1">
              <label
                htmlFor="workspaceSelect"
                className="block text-sm font-medium text-slate-700"
              >
                Active Workspace
              </label>
              <select
                id="workspaceSelect"
                value={activeTenantId}
                onChange={(e) => handleSwitchTenant(e.target.value)}
                className="mt-1 w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.role})
                  </option>
                ))}
              </select>
            </div>

            <form onSubmit={handleCreateWorkspace} className="flex gap-2">
              <input
                type="text"
                value={newWorkspaceName}
                onChange={(e) => setNewWorkspaceName(e.target.value)}
                placeholder="New workspace name"
                minLength={2}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={workspaceBusy}
                className="rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {workspaceBusy ? "Creating..." : "New Workspace"}
              </button>
            </form>
          </div>
        </section>

        {/* Section Navigation Tabs */}
        <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
          <button
            type="button"
            onClick={() => setActiveTab("instances")}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === "instances"
                ? "bg-emerald-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            WhatsApp Instances
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("crm-contacts")}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === "crm-contacts"
                ? "bg-emerald-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            CRM Contacts
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("crm-fields")}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === "crm-fields"
                ? "bg-emerald-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            CRM Field Settings
          </button>
        </div>

        {activeTab === "crm-contacts" && activeTenant && (
          <CrmContactsSection
            tenantId={activeTenant.id}
            tenantName={activeTenant.name}
            onError={setErrorMsg}
            onInfo={setInfoMsg}
          />
        )}

        {activeTab === "crm-fields" && activeTenant && (
          <CrmFieldSettingsSection
            tenantId={activeTenant.id}
            tenantName={activeTenant.name}
            canManageFields={activeTenant.role === "OWNER" || activeTenant.role === "ADMIN"}
            onError={setErrorMsg}
            onInfo={setInfoMsg}
          />
        )}

        {activeTab === "instances" && (
          <>
        {/* Create WhatsApp Instance */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Create WhatsApp Instance
            {activeTenant ? ` — ${activeTenant.name}` : ""}
          </h2>
          <form
            onSubmit={handleCreateInstance}
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-5"
          >
            <input
              type="text"
              required
              minLength={2}
              value={instanceName}
              onChange={(e) => setInstanceName(e.target.value)}
              placeholder="Instance name (e.g. Support Line)"
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
            <input
              type="number"
              min={1}
              max={10000}
              value={dailyLimit}
              onChange={(e) => setDailyLimit(e.target.value)}
              placeholder="Daily limit"
              title="Daily message limit"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={120}
                value={minDelaySec}
                onChange={(e) => setMinDelaySec(e.target.value)}
                title="Min delay (sec)"
                className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={300}
                value={maxDelaySec}
                onChange={(e) => setMaxDelaySec(e.target.value)}
                title="Max delay (sec)"
                className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={instanceBusy || !activeTenantId}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {instanceBusy ? "Creating..." : "Create Instance"}
            </button>
          </form>
        </section>

        {/* WhatsApp Instances List */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">WhatsApp Instances</h2>
            <button
              type="button"
              onClick={() => activeTenantId && syncInstancesWithStatus(activeTenantId)}
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Refresh List
            </button>
          </div>

          {instances.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No WhatsApp instances in this workspace yet. Create one above to get started.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {instances.map((inst) => {
                const qr = qrMap[inst.id];
                const connectionState = resolveConnectionState(inst, qr);
                const showQr =
                  connectionState === "QR" &&
                  Boolean(qr?.qrDataUrl || qr?.qr || qr?.pairingCode);

                return (
                  <div
                    key={inst.id}
                    className="rounded-lg border border-slate-200 p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-semibold text-slate-900">{inst.name}</span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                            Code: {inst.instanceCode}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium border ${getBadgeStyle(connectionState)}`}
                          >
                            {connectionState}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          ID: {inst.id} · DB Status: {inst.status} · Daily limit: {inst.dailyLimit} · Pacing:{" "}
                          {inst.minDelaySec}–{inst.maxDelaySec}s
                          {inst.phoneNumber ? ` · Phone: +${inst.phoneNumber}` : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {connectionState !== "CONNECTED" && (
                          <button
                            type="button"
                            onClick={() => handleConnect(inst.id)}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                          >
                            {connectionState === "LOGGED_OUT" ? "Re-link" : "Connect"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRefreshQr(inst.id)}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Refresh Status
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDisconnect(inst.id)}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Disconnect
                        </button>
                      </div>
                    </div>

                    {connectionState === "CONNECTING" && (
                      <p className="text-xs text-amber-700">
                        Connecting to WhatsApp Web... Waiting for QR code or session restore.
                      </p>
                    )}

                    {connectionState === "RECONNECTING" && (
                      <p className="text-xs text-amber-700">
                        Session authorized in database, reconnecting live socket...
                      </p>
                    )}

                    {connectionState === "LOGGED_OUT" && (
                      <p className="text-xs text-red-700">
                        WhatsApp device was logged out. Click Re-link to generate a new QR code.
                      </p>
                    )}

                    {showQr && qr && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                        <p className="font-medium">
                          Scan this QR code in WhatsApp → Linked Devices
                          {qr.expiresAt ? ` · Expires: ${qr.expiresAt}` : ""}
                        </p>
                        {qr.qrDataUrl && (
                          <img
                            src={qr.qrDataUrl}
                            alt="WhatsApp QR Code"
                            className="mt-2 h-48 w-48 rounded border border-slate-200 bg-white p-1"
                          />
                        )}
                        {qr.pairingCode && (
                          <p className="mt-2 font-mono text-sm font-semibold text-slate-900">
                            Pairing Code: {qr.pairingCode}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
          </>
        )}
      </div>
    </main>
  );
}
