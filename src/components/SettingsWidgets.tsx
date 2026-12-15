import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { fetchDailyLimit } from "@/lib/dailyLimit";

// The customer's real tier, daily limit, what they have sent in the last 24 hours and what is
// left. Comes from the same database function that enforces the limit, so the screen and the
// rule can never disagree.
export const useDailyLimit = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["daily-limit", user?.id],
    enabled: !!user,
    staleTime: 15_000,
    refetchInterval: 60_000,
    queryFn: () => fetchDailyLimit(0),
  });
};
