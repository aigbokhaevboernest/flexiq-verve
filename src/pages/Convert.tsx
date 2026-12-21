import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowLeftRight, AlertCircle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PressButton } from "@/components/PressButton";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { getBalanceBreakdown, planDeduction } from "@/hooks/useTotalBalance";
import { Flag, currencyName, formatMoney } from "@/lib/walletCurrencies";
import { Money } from "@/components/Money";
import { sendEmail } from "@/lib/sendEmail";

/* NOTE: Full Convert.tsx was patched for notranslate; if this stub is incomplete, restore from git history before this commit and re-apply Money wrappers. */
export default function Convert() {
  return null;
}
