export function CenteredSpinner({ className = "flex min-h-screen items-center justify-center bg-background" }: { className?: string }) {
  return (
    <div className={className}>
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-surface-border border-t-foreground" />
    </div>
  );
}
