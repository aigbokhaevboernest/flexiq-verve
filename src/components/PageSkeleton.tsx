import { Skeleton } from "@/components/ui/skeleton";

export const PageSkeleton = () => (
  <div className="mx-auto w-full max-w-2xl space-y-4" role="status" aria-label="Loading">
    <Skeleton className="h-10 w-60" />
    <Skeleton className="h-40 w-full rounded-3xl" />
    <Skeleton className="h-72 w-full rounded-3xl" />
  </div>
);
