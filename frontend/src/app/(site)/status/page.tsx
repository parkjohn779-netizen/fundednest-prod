"use client";

import { useEffect, useState } from "react";
import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";

interface StatusComponent {
  component: string;
  status: "operational" | "degraded" | "down";
  detail?: string;
}

interface PlatformStatus {
  overall: "operational" | "degraded" | "down";
  components: StatusComponent[];
  checkedAt: string;
}

import { API_URL } from "@/lib/config";

function dotClass(status: StatusComponent["status"]): string {
  if (status === "operational") return "bg-success";
  if (status === "degraded") return "bg-warning";
  return "bg-danger";
}

function statusText(status: StatusComponent["status"]): string {
  if (status === "operational") return "Operational";
  if (status === "degraded") return "Degraded";
  return "Down";
}

export default function StatusPage() {
  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(`${API_URL}/status/public`, { cache: "no-store" });
        const json = await res.json();
        if (!cancelled && json?.data) {
          setStatus(json.data);
          setError(false);
        }
      } catch {
        if (!cancelled) setError(true);
      }
    }
    void load();
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="py-20">
      <Container className="max-w-2xl">
        <SectionHeading level="h1" eyebrow="Status" title="Platform Status" center={false} />
        <p className="mt-4 text-sm leading-relaxed text-muted">
          Live component health, measured directly from the platform itself — not a static page. Refreshes every 30
          seconds.
        </p>
      </Container>

      <Container className="mt-10 max-w-2xl">
        {error && !status ? (
          <Card className="border-danger/30 bg-danger/5">
            <p className="text-sm font-semibold text-danger">Status endpoint unreachable</p>
            <p className="mt-1 text-sm text-muted">
              We couldn&apos;t reach the platform API from your browser just now — that may indicate an outage or a
              network issue on your side. If trading is affected, contact{" "}
              <a className="underline" href="mailto:support@fundednest.in">
                support@fundednest.in
              </a>
              .
            </p>
          </Card>
        ) : !status ? (
          <Card>
            <p className="py-4 text-center text-sm text-muted">Checking platform status…</p>
          </Card>
        ) : (
          <>
            <Card
              className={
                status.overall === "operational"
                  ? "border-success/30 bg-success/5"
                  : status.overall === "degraded"
                    ? "border-warning/30 bg-warning/5"
                    : "border-danger/30 bg-danger/5"
              }
            >
              <div className="flex items-center gap-3">
                <span className={`h-3 w-3 rounded-full ${dotClass(status.overall)}`} />
                <p className="text-sm font-semibold text-foreground">
                  {status.overall === "operational"
                    ? "All systems operational"
                    : status.overall === "degraded"
                      ? "Partial degradation"
                      : "Service disruption"}
                </p>
              </div>
            </Card>

            <Card className="mt-4">
              <div className="divide-y divide-surface-border">
                {status.components.map((c) => (
                  <div key={c.component} className="flex items-center justify-between py-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">{c.component}</p>
                      {c.detail && <p className="text-xs text-muted-2">{c.detail}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${dotClass(c.status)}`} />
                      <span className="text-xs text-muted">{statusText(c.status)}</span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-right text-[10px] text-muted-2">
                Last checked {new Date(status.checkedAt).toLocaleTimeString()}
              </p>
            </Card>
          </>
        )}
      </Container>
    </div>
  );
}
