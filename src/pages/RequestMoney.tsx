import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NewRequestForm } from "@/components/requests/NewRequestForm";
import { RequestsList, useRequests } from "@/components/requests/RequestsList";
import { ShareLink } from "@/components/requests/ShareLink";

const RequestMoney = () => {
  const [tab, setTab] = useState("requests");
  const { data } = useRequests();
  const waiting = (data ?? []).filter((r) => r.direction === "incoming" && r.status === "pending").length;

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Request money</h1>
        <p className="mt-1 text-sm text-muted-foreground">Ask a Flexiq Verve customer to pay you, or pay a request you received.</p>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="requests" className="gap-1.5">
            Requests
            {waiting > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{waiting}</span>}
          </TabsTrigger>
          <TabsTrigger value="new">New</TabsTrigger>
          <TabsTrigger value="link">Share link</TabsTrigger>
        </TabsList>
        <TabsContent value="requests"><RequestsList /></TabsContent>
        <TabsContent value="new"><NewRequestForm onSent={() => setTab("requests")} /></TabsContent>
        <TabsContent value="link"><ShareLink /></TabsContent>
      </Tabs>
    </div>
  );
};

export default RequestMoney;
