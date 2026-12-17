import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

// One place for "biometric login" (a passkey on THIS browser/device).
// The PIN page, the full-screen menu and Settings all read the same saved credential id,
// so the toggle always shows what this browser really has.
//
// A passkey is bound to the device, so "is it on?" = "was a credential created here for this user?".

/** Same key the PIN page already uses (pinBio:<userId>), so every screen agrees. */
export const passkeyKey = (userId?: string | null) => `pinBio:${userId || "anon"}`;

export const toB64Url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export const readPasskey = (userId?: string | null): boolean => {
  try {
    return !!localStorage.getItem(passkeyKey(userId));
  } catch {
    return false;
  }
};

export const forgetPasskey = (userId?: string | null) => {
  try {
    localStorage.removeItem(passkeyKey(userId));
    // the "Unlock faster?" sheet on the PIN page may offer it again after a manual turn-off
    localStorage.removeItem(`pinBioAsk:${userId || "anon"}`);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event("passkey-change"));
};

export const passkeySupported = async (): Promise<boolean> => {
  try {
    return (
      typeof window !== "undefined" &&
      !!window.PublicKeyCredential &&
      !!(await (window.PublicKeyCredential as any).isUserVerifyingPlatformAuthenticatorAvailable?.())
    );
  } catch {
    return false;
  }
};

/** Asks the device to create a passkey (Face ID / fingerprint / screen lock) and saves it. */
export const createPasskey = async (opts: { userId: string; email?: string | null; name?: string | null }) => {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "Flexiq Verve", id: window.location.hostname },
      user: {
        id: new TextEncoder().encode(opts.userId),
        name: opts.email || opts.userId,
        displayName: opts.name || opts.email || "Account holder",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "discouraged",
      },
      timeout: 60_000,
      attestation: "none",
    },
  } as any)) as PublicKeyCredential | null;
  if (!cred) throw new Error("No credential returned");
  localStorage.setItem(passkeyKey(opts.userId), toB64Url(cred.rawId));
  window.dispatchEvent(new Event("passkey-change"));
};

/**
 * Hook used by the menu and Settings.
 *  - `on` is true only when a passkey really exists on this browser.
 *  - toggling ON when none exists prompts the device to create one.
 *  - toggling OFF forgets it on this browser.
 */
export const usePasskey = (user?: { id: string; email?: string | null } | null, displayName?: string) => {
  const userId = user?.id;
  const [on, setOn] = useState<boolean>(() => readPasskey(userId));
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => setOn(readPasskey(userId)), [userId]);

  useEffect(() => {
    refresh();
    // stay in step with other screens, other tabs, and coming back to the tab
    window.addEventListener("passkey-change", refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("passkey-change", refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const setEnabled = async (next: boolean) => {
    if (busy || !userId) return;

    if (!next) {
      forgetPasskey(userId);
      setOn(false);
      toast.success("Biometric login turned off on this browser");
      return;
    }

    // Already created on this browser: just switch on
    if (readPasskey(userId)) {
      setOn(true);
      return;
    }

    if (!(await passkeySupported())) {
      toast.error("Passkeys aren't available here", {
        description: "This browser or device doesn't support Face ID, fingerprint or screen-lock sign-in.",
      });
      return;
    }

    setBusy(true);
    try {
      await createPasskey({ userId, email: user?.email, name: displayName });
      setOn(true);
      toast.success("Passkey created", { description: "You can now unlock with your biometrics on this browser." });
    } catch (err: any) {
      setOn(false);
      if (err?.name === "NotAllowedError" || err?.name === "AbortError") {
        toast("Passkey setup cancelled");
      } else if (err?.name === "InvalidStateError") {
        toast.error("A passkey already exists for this account on this device");
      } else {
        toast.error("Couldn't create a passkey", { description: "Please try again." });
      }
    } finally {
      setBusy(false);
    }
  };

  return { on, busy, setEnabled };
};
