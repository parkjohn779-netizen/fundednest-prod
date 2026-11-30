import { Skeleton, SkeletonCard, SkeletonStatTiles } from "./Skeleton";

export function PageLoadingSkeleton({ withStats = true }: { withStats?: boolean }) {
  return (
    <div className="space-y-6">
      <Skeleton className="h-8 w-48" />
      {withStats && <SkeletonStatTiles />}
      <SkeletonCard />
    </div>
  );
}
