import { useCallback, useRef, useState } from "react";

/**
 * Press-then-open for transaction buttons.
 *
 *   const { pressed, press } = usePress();
 *   <PressButton pressed={pressed} onClick={() => void press(handleSend)} />
 *
 * `action` does the quick checks (and shows its own error toasts). If it returns a function,
 * that function opens the next step (PIN, review dialog...) once the button animation has
 * played for at least `minMs`. If it returns anything else (a failed check), the button
 * simply settles back and nothing opens.
 */
export function usePress(minMs = 650) {
  const [pressed, setPressed] = useState(false);
  const busy = useRef(false);

  const press = useCallback(
    async (action: () => any) => {
      if (busy.current) return;
      busy.current = true;
      const started = Date.now();
      setPressed(true);

      let open: unknown;
      try {
        open = await action();
      } catch (err) {
        console.error("press action failed:", err);
      }

      if (typeof open === "function") {
        const wait = Math.max(0, minMs - (Date.now() - started));
        if (wait) await new Promise((r) => window.setTimeout(r, wait));
        setPressed(false);
        busy.current = false;
        (open as () => void)();
      } else {
        setPressed(false);
        busy.current = false;
      }
    },
    [minMs],
  );

  return { pressed, press };
}
