import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowDownLeft, ArrowUpRight, Download, Eye, FileText, Search, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney, useAccount, useProfile } from "@/hooks/useAccount";
import { getBalanceBreakdown } from "@/hooks/useTotalBalance";
import { Skeleton } from "@/components/ui/skeleton";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const ACCOUNT_TYPES = ["checking", "savings", "retirement"] as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const Transactions = () => {
 const { user } = useAuth();
 const navigate = useNavigate();
 const { data: profile } = useProfile();
 const { data: account } = useAccount();
 const [q, setQ] = useState("");
 const [type, setType] = useState("all");
 const [status, setStatus] = useState("all");
 const [range, setRange] = useState("0");

 const { data: txs = [], isLoading: txsLoading } = useQuery({
   queryKey: ["transactions", user?.id],
   enabled: !!user,
   queryFn: async () => {
     const { data, error } = await supabase
       .from("transactions")
       .select("*")
       .eq("user_id", user!.id)
       .order("created_at", { ascending: false });
     if (error) throw error;
     return data || [];
   },
 });

 const filtered = useMemo(() => {
   const days = parseInt(range, 10);
   const cutoff = isNaN(days) || days === 0 ? 0 : Date.now() - days * 86400000;
   return txs.filter((t: any) => {
     const name = (t.description || t.recipient_name || t.reference || "").toLowerCase();
     if (q && !name.includes(q.toLowerCase()) && !t.reference?.toLowerCase().includes(q.toLowerCase())) return false;
     if (type !== "all" && t.type !== type) return false;
     if (status !== "all" && t.status !== status) return false;
     if (cutoff && new Date(t.created_at).getTime() < cutoff) return false;
     return true;
   });
 }, [txs, q, type, status, range]);

 // Always count from ALL transactions regardless of filter
 const totalIn = txs.filter((t: any) => Number(t.amount) > 0).reduce((s: number, t: any) => s + Number(t.amount), 0);
 const totalOut = txs.filter((t: any) => Number(t.amount) < 0).reduce((s: number, t: any) => s + Math.abs(Number(t.amount)), 0);
 const currency = txs[0]?.currency || "USD";

 // Open the existing receipt page (same one used after a transfer) for this transaction
 const openReceipt = (t: any) => {
   const amt = Math.abs(Number(t.amount));
   const key =
     t.status === "awaiting_code" ? "processing" : t.status === "rejected" ? "failed" : t.status;
   const completed = key === "completed";
   const failed = key === "failed" || key === "cancelled";
   const cur = t.currency || currency;
   const ref = t.reference || String(t.id).slice(0, 12).toUpperCase();
   const typeLabel =
     t.type === "transfer_in" ? "Credit" : t.type === "transfer_out" ? "Debit" : String(t.type || "").replace(/_/g, " ");

   const details = [
     { label: "Date", value: new Date(t.created_at).toLocaleString() },
     { label: "Reference", value: ref },
     { label: "Type", value: typeLabel },
     t.recipient_name ? { label: "Recipient", value: t.recipient_name } : null,
     t.recipient_bank ? { label: "Bank", value: t.recipient_bank } : null,
     t.recipient_account ? { label: "Account", value: t.recipient_account } : null,
     t.description ? { label: "Description", value: t.description } : null,
     { label: "Amount", value: formatMoney(amt, cur) },
     t.converted_amount && t.converted_currency
       ? { label: "Received", value: formatMoney(Number(t.converted_amount), t.converted_currency) }
       : null,
     { label: "Status", value: cap(String(key).replace(/_/g, " ")) },
   ].filter(Boolean);

   navigate("/dashboard/success", {
     state: {
       title: completed ? "Transaction Completed" : failed ? "Transaction Unsuccessful" : "Transaction Pending",
       message: completed
         ? "This transaction was completed."
         : failed
         ? "This transaction did not go through."
         : "Pending system verification.",
       success: completed,
       pending: !completed && !failed,
       receipt: true,
       returnTo: "/dashboard/transactions",
       details,
     },
   });
 };

 const exportCsv = () => {
   const rows = [
     ["Reference", "Date", "Type", "Status", "Description", "Amount", "Currency"],
     ...filtered.map((t: any) => [
       t.reference,
       new Date(t.created_at).toISOString(),
       t.type,
       t.status,
       (t.description || t.recipient_name || "").replace(/,/g, ";"),
       t.amount,
       t.currency,
     ]),
   ];
   const csv = rows.map((r) => r.join(",")).join("\n");
   const blob = new Blob([csv], { type: "text/csv" });
   const url = URL.createObjectURL(blob);
   const a = document.createElement("a");
   a.href = url;
   a.download = `transactions-${Date.now()}.csv`;
   a.click();
   URL.revokeObjectURL(url);
 };

 const exportPdf = () => {
   const doc = new jsPDF();
   const pageW = doc.internal.pageSize.getWidth();
   const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || user?.email || "Account holder";
   const periodLabel = range === "0" ? "All time" : `Last ${range} days`;
   const generated = new Date().toLocaleString();

   // Balances: total = primary + every opened secondary account (same rule as the dashboard)
   const acc: any = account;
   const accCurrency = acc?.currency ?? currency;
   const bd = getBalanceBreakdown(acc);
   const signupType = String(acc?.account_type ?? "").toLowerCase();
   const primaryType = (ACCOUNT_TYPES as readonly string[]).includes(signupType) ? signupType : "checking";
   const balanceParts: string[] = [`Primary (${cap(primaryType)}): ${formatMoney(bd.own, accCurrency)}`];
   ACCOUNT_TYPES.filter((k) => k !== primaryType).forEach((k) => {
     if (acc?.[`${k}_opened`] === true) {
       balanceParts.push(`${cap(k)}: ${formatMoney((bd as any)[k], accCurrency)}`);
     }
   });

   doc.setFillColor(15, 23, 42);
   doc.rect(0, 0, pageW, 28, "F");
   doc.setTextColor(255, 255, 255);
   doc.setFont("helvetica", "bold");
   doc.setFontSize(18);
   doc.text("FLEXIQ VERVE", 14, 18);
   doc.setFont("helvetica", "normal");
   doc.setFontSize(10);
   doc.text("Account Statement", pageW - 14, 18, { align: "right" });

   doc.setTextColor(15, 23, 42);
   doc.setFontSize(11);
   doc.setFont("helvetica", "bold");
   doc.text(fullName, 14, 40);
   doc.setFont("helvetica", "normal");
   doc.setFontSize(9);
   doc.setTextColor(80, 80, 80);
   doc.text(`Email: ${user?.email ?? "-"}`, 14, 46);
   doc.text(`Account: ${acc?.account_number ?? "-"}`, 14, 51);
   doc.text(`Currency: ${accCurrency}`, 14, 56);
   doc.text(`Statement period: ${periodLabel}`, pageW - 14, 46, { align: "right" });
   doc.text(`Generated: ${generated}`, pageW - 14, 51, { align: "right" });
   doc.text(`Total balance: ${account ? formatMoney(bd.total, accCurrency) : "-"}`, pageW - 14, 56, { align: "right" });

   doc.setDrawColor(220);
   doc.line(14, 62, pageW - 14, 62);
   doc.setTextColor(15, 23, 42);
   doc.setFont("helvetica", "bold");
   doc.setFontSize(10);
   doc.text(`Money in: +${formatMoney(totalIn, currency)}`, 14, 70);
   doc.text(`Money out: -${formatMoney(totalOut, currency)}`, 75, 70);
   const net = totalIn - totalOut;
   doc.text(`Net: ${net >= 0 ? "+" : "-"}${formatMoney(Math.abs(net), currency)}`, 140, 70);

   // Account balances (primary + opened secondary accounts)
   doc.setFont("helvetica", "normal");
   doc.setFontSize(8.5);
   doc.setTextColor(80, 80, 80);
   const balanceLines = doc.splitTextToSize(`Account balances:  ${balanceParts.join("   |   ")}`, pageW - 28);
   doc.text(balanceLines, 14, 78);
   const tableStartY = 78 + balanceLines.length * 4 + 4;

   autoTable(doc, {
     startY: tableStartY,
     head: [["Date", "Reference", "Type", "Description", "Status", "Amount"]],
     body: filtered.map((t: any) => [
       new Date(t.created_at).toLocaleDateString(),
       t.reference,
       (t.type || "").replace(/_/g, " "),
       (t.description || t.recipient_name || "").substring(0, 40),
       t.status,
       `${Number(t.amount) >= 0 ? "+" : "-"}${formatMoney(Math.abs(Number(t.amount)), t.currency || currency)}`,
     ]),
     styles: { fontSize: 8, cellPadding: 2.5 },
     headStyles: { fillColor: [15, 23, 42], textColor: 255 },
     alternateRowStyles: { fillColor: [248, 250, 252] },
     columnStyles: { 5: { halign: "right" } },
     margin: { left: 14, right: 14 },
   });

   const pageCount = (doc as any).internal.getNumberOfPages();
   for (let i = 1; i <= pageCount; i++) {
     doc.setPage(i);
     doc.setFontSize(8);
     doc.setTextColor(120);
     doc.text(
       `Flexiq Verve Bank • This statement is generated electronically and is valid without signature. Page ${i} of ${pageCount}`,
       pageW / 2,
       doc.internal.pageSize.getHeight() - 8,
       { align: "center" }
     );
   }

   doc.save(`flexiq-statement-${new Date().toISOString().slice(0, 10)}.pdf`);
 };

 const net = totalIn - totalOut;
 const flowTotal = totalIn + totalOut;
 const inPct = flowTotal ? Math.round((totalIn / flowTotal) * 100) : 0;

 const typeLabel = (t: any) =>
   t.type === "transfer_in" ? "Credit" : t.type === "transfer_out" ? "Debit" : String(t.type || "").replace(/_/g, " ");
 const titleOf = (t: any) => t.description || t.recipient_name || typeLabel(t);
 const statusOf = (t: any) =>
   t.status === "awaiting_code" ? "processing" : t.status === "rejected" ? "failed" : String(t.status || "");
 const statusClassOf = (key: string) =>
   key === "completed"
     ? "border-success/30 bg-success/10 text-success"
     : key === "pending"
     ? "border-warning/30 bg-warning/10 text-warning"
     : key === "processing"
     ? "border-blue-500/30 bg-blue-500/10 text-blue-600"
     : "border-destructive/30 bg-destructive/10 text-destructive";
 const dateOf = (t: any) =>
   new Date(t.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

 const filtersActive = !!q || type !== "all" || status !== "all" || range !== "0";
 const clearFilters = () => {
   setQ("");
   setType("all");
   setStatus("all");
   setRange("0");
 };

 const TxIcon = ({ positive }: { positive: boolean }) => (
   <div
     className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
       positive ? "bg-success/15 text-success" : "bg-muted text-foreground/70"
     }`}
   >
     {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
   </div>
 );

 return (
   <div className="min-w-0 space-y-5 sm:space-y-6">
     <div className="flex flex-wrap items-end justify-between gap-4">
       <div>
         <h1 className="font-display text-2xl font-bold sm:text-3xl">Transactions</h1>
         <p className="mt-1 text-sm text-muted-foreground">All your money movements in one place.</p>
       </div>
       <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
         <Button variant="outline" className="gap-2" onClick={exportCsv}>
           <Download className="h-4 w-4" /> CSV
         </Button>
         <Button className="gap-2 bg-gradient-primary" onClick={exportPdf}>
           <FileText className="h-4 w-4" /> PDF Statement
         </Button>
       </div>
     </div>

     {/* Stats: one card. Net on top with an in/out ratio bar, Credit + Debit underneath. */}
     <Card className="overflow-hidden rounded-3xl border-border/60 p-0 shadow-card">
       <div className="p-5 sm:p-6">
         <div className="flex items-center justify-between gap-3">
           <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Net flow</p>
           {!txsLoading && (
             <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
               {txs.length} transaction{txs.length === 1 ? "" : "s"}
             </span>
           )}
         </div>
         {txsLoading ? (
           <Skeleton className="mt-3 h-9 w-40" />
         ) : (
           <p className="mt-2 break-words font-display text-3xl font-bold tracking-tight sm:text-4xl">
             {net >= 0 ? "+" : "−"}
             {formatMoney(Math.abs(net), currency)}
           </p>
         )}
         <div
           className="mt-4 h-2 overflow-hidden rounded-full bg-destructive/20"
           role="img"
           aria-label={`${inPct}% of movement is money in`}
         >
           <div className="h-full rounded-full bg-success transition-all duration-500" style={{ width: `${inPct}%` }} />
         </div>
         <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
           <span>{inPct}% in</span>
           <span>{flowTotal ? 100 - inPct : 0}% out</span>
         </div>
       </div>

       <div className="grid grid-cols-2 divide-x divide-border/60 border-t border-border/60">
         <div className="min-w-0 p-4 sm:p-5">
           <div className="flex items-center gap-2">
             <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-success/15 text-success">
               <ArrowDownLeft className="h-3.5 w-3.5" />
             </span>
             <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Credit</p>
           </div>
           {txsLoading ? (
             <Skeleton className="mt-2 h-6 w-24" />
           ) : (
             <p className="mt-2 break-words font-display text-lg font-bold text-success sm:text-xl">
               +{formatMoney(totalIn, currency)}
             </p>
           )}
         </div>
         <div className="min-w-0 p-4 sm:p-5">
           <div className="flex items-center gap-2">
             <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-destructive/15 text-destructive">
               <ArrowUpRight className="h-3.5 w-3.5" />
             </span>
             <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Debit</p>
           </div>
           {txsLoading ? (
             <Skeleton className="mt-2 h-6 w-24" />
           ) : (
             <p className="mt-2 break-words font-display text-lg font-bold text-destructive sm:text-xl">
               −{formatMoney(totalOut, currency)}
             </p>
           )}
         </div>
       </div>
     </Card>

     <Card className="overflow-hidden rounded-3xl border-border/60 p-4 shadow-card sm:p-6">
       {/* Filters: 2-col grid on phones, one row on desktop. Nothing has a fixed width on mobile. */}
       <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:flex lg:flex-wrap lg:items-center">
         <div className="relative col-span-2 min-w-0 lg:min-w-[220px] lg:flex-1">
           <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
           <Input
             value={q}
             onChange={(e) => setQ(e.target.value)}
             placeholder="Search by name or reference…"
             className="pl-9"
           />
         </div>
         <Select value={type} onValueChange={setType}>
           <SelectTrigger className="w-full lg:w-[150px]"><SelectValue placeholder="Type" /></SelectTrigger>
           <SelectContent>
             <SelectItem value="all">All types</SelectItem>
             <SelectItem value="deposit">Funding</SelectItem>
             <SelectItem value="transfer_out">Debit</SelectItem>
             <SelectItem value="transfer_in">Credit</SelectItem>
             <SelectItem value="fx">FX</SelectItem>
             <SelectItem value="loan_disbursement">Loan</SelectItem>
             <SelectItem value="bill_payment">Bill</SelectItem>
           </SelectContent>
         </Select>
         <Select value={status} onValueChange={setStatus}>
           <SelectTrigger className="w-full lg:w-[150px]"><SelectValue placeholder="Status" /></SelectTrigger>
           <SelectContent>
             <SelectItem value="all">All status</SelectItem>
             <SelectItem value="completed">Completed</SelectItem>
             <SelectItem value="pending">Pending</SelectItem>
             <SelectItem value="processing">Processing</SelectItem>
             <SelectItem value="failed">Failed</SelectItem>
           </SelectContent>
         </Select>
         <Select value={range} onValueChange={setRange}>
           <SelectTrigger className="w-full lg:w-[150px]"><SelectValue /></SelectTrigger>
           <SelectContent>
             <SelectItem value="7">Last 7 days</SelectItem>
             <SelectItem value="30">Last 30 days</SelectItem>
             <SelectItem value="90">Last 90 days</SelectItem>
             <SelectItem value="0">All time</SelectItem>
           </SelectContent>
         </Select>
         {filtersActive && (
           <Button variant="ghost" className="gap-1.5 text-muted-foreground" onClick={clearFilters}>
             <X className="h-4 w-4" /> Clear
           </Button>
         )}
       </div>

       <p className="mt-4 text-xs text-muted-foreground">
         Showing {filtered.length} of {txs.length}
       </p>

       {/* Phones + small tablets: card rows, no horizontal scrolling */}
       <ul className="mt-2 divide-y divide-border/60 md:hidden">
         {txsLoading &&
           [0, 1, 2].map((n) => (
             <li key={n} className="flex items-center gap-3 py-4">
               <Skeleton className="h-10 w-10 rounded-2xl" />
               <div className="flex-1 space-y-2">
                 <Skeleton className="h-4 w-2/3" />
                 <Skeleton className="h-3 w-1/2" />
               </div>
               <Skeleton className="h-5 w-16" />
             </li>
           ))}
         {!txsLoading &&
           filtered.map((t: any) => {
             const positive = Number(t.amount) > 0;
             const key = statusOf(t);
             return (
               <li key={t.id} className="flex items-start gap-3 py-4">
                 <TxIcon positive={positive} />
                 <div className="min-w-0 flex-1">
                   <p className="truncate text-sm font-semibold leading-snug">{titleOf(t)}</p>
                   <p className="mt-0.5 truncate text-xs text-muted-foreground">
                     {dateOf(t)} · {t.reference}
                   </p>
                   <Badge variant="outline" className={`mt-2 capitalize ${statusClassOf(key)}`}>
                     {key.replace(/_/g, " ")}
                   </Badge>
                 </div>
                 <div className="flex shrink-0 flex-col items-end gap-1">
                   <p className={`font-display text-sm font-bold ${positive ? "text-success" : ""}`}>
                     {positive ? "+" : "−"}
                     {formatMoney(Math.abs(Number(t.amount)), t.currency)}
                   </p>
                   <p className="text-[11px] capitalize text-muted-foreground">{typeLabel(t)}</p>
                   <Button
                     type="button"
                     variant="ghost"
                     size="icon"
                     className="h-8 w-8"
                     aria-label="View receipt"
                     onClick={() => openReceipt(t)}
                   >
                     <Eye className="h-4 w-4" />
                   </Button>
                 </div>
               </li>
             );
           })}
         {!txsLoading && filtered.length === 0 && (
           <li className="py-10 text-center text-sm text-muted-foreground">No transactions match your filters.</li>
         )}
       </ul>

       {/* Desktop table */}
       <div className="mt-2 hidden md:block">
         <table className="w-full table-fixed text-sm">
           <colgroup>
             <col className="w-[48%]" />
             <col className="w-[15%]" />
             <col className="w-[27%]" />
             <col className="w-[10%]" />
           </colgroup>
           <thead>
             <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
               <th className="pb-3 font-medium">Transaction</th>
               <th className="pb-3 text-right font-medium">Type</th>
               <th className="pb-3 text-right font-medium">Amount</th>
               <th className="pb-3 text-right font-medium">
                 <span className="sr-only">Receipt</span>
               </th>
             </tr>
           </thead>
           <tbody className="divide-y divide-border/60">
             {filtered.map((t: any) => {
               const positive = Number(t.amount) > 0;
               const key = statusOf(t);
               return (
                 <tr key={t.id} className="align-top">
                   <td className="py-4 pr-3">
                     <div className="flex items-start gap-3">
                       <TxIcon positive={positive} />
                       <div className="min-w-0 flex-1">
                         <p className="break-words font-medium leading-snug">{titleOf(t)}</p>
                         <p className="mt-0.5 break-words text-xs text-muted-foreground">{t.reference}</p>
                         <p className="mt-1 text-xs text-muted-foreground">{dateOf(t)}</p>
                         <Badge variant="outline" className={`mt-2 capitalize ${statusClassOf(key)}`}>
                           {key.replace(/_/g, " ")}
                         </Badge>
                       </div>
                     </div>
                   </td>
                   <td className="whitespace-nowrap py-4 text-right capitalize text-muted-foreground">
                     {typeLabel(t)}
                   </td>
                   <td
                     className={`whitespace-nowrap py-4 text-right font-display font-bold ${
                       positive ? "text-success" : ""
                     }`}
                   >
                     {positive ? "+" : "−"}
                     {formatMoney(Math.abs(Number(t.amount)), t.currency)}
                   </td>
                   <td className="py-3 text-right">
                     <Button
                       type="button"
                       variant="ghost"
                       size="icon"
                       className="h-8 w-8"
                       aria-label="View receipt"
                       onClick={() => openReceipt(t)}
                     >
                       <Eye className="h-4 w-4" />
                     </Button>
                   </td>
                 </tr>
               );
             })}
             {filtered.length === 0 && (
               <tr>
                 <td colSpan={4} className="py-10 text-center text-sm text-muted-foreground">
                   No transactions match your filters.
                 </td>
               </tr>
             )}
           </tbody>
         </table>
       </div>
     </Card>
   </div>
 );
};

export default Transactions;
