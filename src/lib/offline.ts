import { toast } from "sonner";

/** Call at the start of a money action. Returns true (and tells the user) when there is no connection. */
export function blockIfOffline(): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    toast.error("You're offline", {
      description: "Reconnect to the internet and try again. Nothing was sent.",
    });
    return true;
  }
  return false;
}
