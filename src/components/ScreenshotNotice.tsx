import { useEffect } from "react";
import { toast } from "sonner";

/**
 * Shows a notice when a desktop screenshot shortcut reaches the page.
 * Browsers have no screenshot event: phone screenshots, and shortcuts the OS
 * keeps to itself, can't be detected. This is a reminder, not a security control.
 */
export default function ScreenshotNotice() {
  useEffect(() => {
    let lastAt = 0;
    const notify = () => {
      const now = Date.now();
      if (now - lastAt < 1500) return;
      lastAt = now;
      toast.warning("Screenshot detected", {
        description: "Keep your account details private. Share screenshots with care.",
        duration: 5000,
      });
    };

    const isShot = (e: KeyboardEvent) =>
      e.key === "PrintScreen" ||
      // macOS: Cmd+Shift+3/4/5. Windows: Win+Shift+S.
      (e.metaKey && e.shiftKey && ["Digit3", "Digit4", "Digit5", "KeyS"].includes(e.code));

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.repeat && isShot(e)) notify();
    };
    // Windows only reports PrintScreen on keyup.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen") notify();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  return null;
}
