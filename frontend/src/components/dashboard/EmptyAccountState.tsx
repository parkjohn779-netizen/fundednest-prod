import { LinkButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Target } from "lucide-react";

export function EmptyAccountState() {
  return (
    <Card className="flex flex-col items-center py-20 text-center">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">
        <Target size={24} />
      </span>
      <h3 className="text-lg font-semibold text-foreground">No trading accounts yet</h3>
      <p className="mt-2 max-w-sm text-sm text-muted">
        Purchase a challenge to get your first evaluation account and start trading.
      </p>
      <LinkButton href="/pricing" className="mt-6">
        Browse Challenges
      </LinkButton>
    </Card>
  );
}
