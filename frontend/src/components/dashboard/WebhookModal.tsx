"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { ApiKeyRecord } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { Copy } from "lucide-react";

export function WebhookModal({ apiKey, onClose }: { apiKey: ApiKeyRecord | null; onClose: () => void }) {
  const [url, setUrl] = useState(apiKey?.webhookUrl ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  if (apiKey && apiKey._id !== openedFor) {
    setOpenedFor(apiKey._id);
    setUrl(apiKey.webhookUrl ?? "");
    setError(null);
    setRevealedSecret(null);
  }

  async function save() {
    if (!apiKey) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.patch<{ webhookUrl: string | null; webhookSecret: string | null }>(`/api-keys/${apiKey._id}/webhook`, {
        webhookUrl: url.trim() || null,
      });
      if (result.webhookSecret) {
        setRevealedSecret(result.webhookSecret);
      } else {
        toast.success("Webhook removed");
        onClose();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save webhook");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={apiKey !== null} onClose={onClose} title={apiKey ? `Webhook — ${apiKey.label}` : ""}>
      {revealedSecret ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Every <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">trade:update</code> event on your accounts will be
            POSTed here, signed with this secret. Copy it now — verify inbound requests with an{" "}
            <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">X-FundedNest-Signature</code> header (HMAC-SHA256 of
            the raw JSON body).
          </p>
          <div className="flex items-center gap-2 rounded-[var(--radius)] border border-surface-border bg-surface-2 px-3.5 py-2.5">
            <code className="flex-1 overflow-x-auto whitespace-nowrap font-mono text-sm text-foreground">{revealedSecret}</code>
            <button
              onClick={() => {
                navigator.clipboard.writeText(revealedSecret);
                toast.success("Copied to clipboard");
              }}
              className="text-muted hover:text-foreground"
              aria-label="Copy secret"
            >
              <Copy size={16} />
            </button>
          </div>
          <Button className="w-full" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <Label htmlFor="webhookUrl">Webhook URL</Label>
            <Input
              id="webhookUrl"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://your-server.example.com/webhooks/fundednest"
            />
            <p className="mt-1 text-xs text-muted-2">Leave blank to remove the webhook. Must be a public https URL.</p>
          </div>

          {error && <p className="text-sm text-danger">{error}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={save} disabled={submitting}>
              {submitting ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
