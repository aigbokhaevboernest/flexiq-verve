import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

// The account tier (1 Bronze, 2 Silver, 3 Gold) is stored in profiles.tier and only an admin can change it.
export const useTier = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["tier", user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("profiles").select("tier").eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return Math.min(3, Math.max(1, Number(data?.tier) || 1));
    },
  });
};
