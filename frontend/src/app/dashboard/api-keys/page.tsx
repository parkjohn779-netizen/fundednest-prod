"use client";

import { useState } from "react";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { ApiKeyRecord } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";
import { WebhookModal } from "@/components/dashboard/WebhookModal";
import { Copy, KeyRound } from "lucide-react";

export default function ApiKeysPage() {
  const { data: keys, loading, error, reload } = useFetch<ApiKeyRecord[]>("/api-keys");
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [webhookTarget, setWebhookTarget] = useState<ApiKeyRecord | null>(null);

  async function createKey() {
    if (!label.trim()) return;
    setCreating(true);
    try {
      const result = await api.post<{ key: string }>("/api-keys", { label });
      setNewKey(result.key);
      setLabel("");
      reload();
    } catch (err) {
      toast.error("Failed to create API key", err instanceof ApiError ? err.message : undefined);
    } finally {
      setCreating(false);
    }
  }

  async function revokeKey(id: string, keyLabel: string) {
    const result = await confirmAction({
      title: `Revoke "${keyLabel}"?`,
      confirmLabel: "Revoke",
      tone: "danger",
      description: "Any scripts or bots using this key will immediately lose access. This can't be undone.",
    });
    if (!result.confirmed) return;

    try {
      await api.delete(`/api-keys/${id}`);
      toast.success("API key revoked");
      reload();
    } catch (err) {
      toast.error("Failed to revoke key", err instanceof ApiError ? err.message : undefined);
    }
  }

  const columns: Column<ApiKeyRecord>[] = [
    { header: "Label", cell: (k) => k.label },
    { header: "Key", cell: (k) => <span className="font-mono text-xs text-muted">{k.keyPrefix}…</span> },
    { header: "Created", cell: (k) => new Date(k.createdAt).toLocaleDateString() },
    { header: "Last Used", cell: (k) => (k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never") },
    {
      header: "Status",
      cell: (k) => <Badge tone={k.revokedAt ? "danger" : "success"}>{k.revokedAt ? "Revoked" : "Active"}</Badge>,
    },
    {
      header: "Webhook",
      cell: (k) =>
        !k.revokedAt && (
          <div className="flex items-center gap-2">
            <Badge tone={k.webhookUrl ? "success" : "neutral"}>{k.webhookUrl ? "Configured" : "Off"}</Badge>
            <Button size="sm" variant="secondary" onClick={() => setWebhookTarget(k)}>
              {k.webhookUrl ? "Edit" : "Add"}
            </Button>
          </div>
        ),
    },
    {
      header: "",
      cell: (k) =>
        !k.revokedAt && (
          <Button size="sm" variant="danger" onClick={() => revokeKey(k._id, k.label)}>
            Revoke
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">API Keys</h1>
      <p className="max-w-2xl text-sm text-muted">
        Trade programmatically by sending an <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">X-API-Key</code>{" "}
        header instead of logging in — every trading endpoint (place/close orders, positions, history) accepts a key the same way
        it accepts your session. Keys can only trade on accounts you own. Add a webhook to any key to have trade events pushed to
        your own server in real time instead of polling for them.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Create A Key</CardTitle>
        </CardHeader>
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-64">
            <Label htmlFor="label">Label</Label>
            <Input id="label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Momentum Bot" />
          </div>
          <Button onClick={createKey} disabled={creating || !label.trim()}>
            <KeyRound size={15} className="mr-1.5" />
            {creating ? "Creating..." : "Create Key"}
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your Keys</CardTitle>
        </CardHeader>
        {loading ? (
          <PageLoadingSkeleton withStats={false} />
        ) : error ? (
          <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load your API keys ({error}).
          </div>
        ) : (
          <DataTable columns={columns} rows={keys ?? []} emptyLabel="No API keys yet" />
        )}
      </Card>

      <Modal open={!!newKey} onClose={() => setNewKey(null)} title="API Key Created">
        <p className="mb-4 text-sm text-muted">
          Copy this key now — for your security, we can&apos;t show it to you again.
        </p>
        <div className="flex items-center gap-2 rounded-[var(--radius)] border border-surface-border bg-surface-2 px-3.5 py-2.5">
          <code className="flex-1 overflow-x-auto whitespace-nowrap font-mono text-sm text-foreground">{newKey}</code>
          <button
            onClick={() => {
              if (newKey) navigator.clipboard.writeText(newKey);
              toast.success("Copied to clipboard");
            }}
            className="text-muted hover:text-foreground"
            aria-label="Copy key"
          >
            <Copy size={16} />
          </button>
        </div>
        <Button className="mt-6 w-full" onClick={() => setNewKey(null)}>
          Done
        </Button>
      </Modal>

      <WebhookModal
        apiKey={webhookTarget}
        onClose={() => {
          setWebhookTarget(null);
          reload();
        }}
      />
    </div>
  );
}
