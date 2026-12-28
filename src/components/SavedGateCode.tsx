import { useState } from "react";

const KEY = "flexiq:gate-code";

/** Call this only AFTER the gate has accepted the code. */
export const rememberGateCode = (code: string) => {
  try {
    localStorage.setItem(KEY, code);
  } catch {
    // Storage blocked: the gate still works, nothing is saved
  }
};

const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** Put under the code input. onUse fills the input. */
export const SavedGateCode = ({ onUse }: { onUse: (code: string) => void }) => {
  const [code, setCode] = useState(read);
  const [copied, setCopied] = useState(false);
  if (!code) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const forget = () => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      return;
    }
    setCode(null);
  };

  return (
    <div className="mt-3 rounded-xl bg-muted p-3 text-sm">
      <p className="text-xs text-muted-foreground">Saved on this device</p>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate font-mono font-semibold">{code}</span>
        <button type="button" className="min-h-11 font-semibold text-primary" onClick={() => onUse(code)}>
          Autofill
        </button>
        <button type="button" className="min-h-11 font-semibold text-primary" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className="min-h-11 text-muted-foreground" onClick={forget}>
          Forget
        </button>
      </div>
    </div>
  );
};
