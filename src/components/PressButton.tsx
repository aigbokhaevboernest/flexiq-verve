import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

/**
 * Button for transaction steps. While `pressed` it eases in, shows a light sweep and a spinner
 * with `pressedLabel`, so the next step (PIN, review) never appears with a jump.
 */
export const PressButton = React.forwardRef<
  HTMLButtonElement,
  ButtonProps & { pressed?: boolean; pressedLabel?: string }
>(({ pressed = false, pressedLabel = "Securing your transfer…", className = "", disabled, children, ...props }, ref) => (
  <Button
    ref={ref}
    disabled={disabled || pressed}
    className={`relative overflow-hidden transition-all duration-300 ease-out active:scale-[0.97] disabled:opacity-100 ${
      pressed ? "scale-[0.97] shadow-none" : ""
    } ${disabled && !pressed ? "disabled:opacity-50" : ""} ${className}`}
    {...props}
  >
    {pressed && (
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-[sendsweep_650ms_ease-in-out_forwards] bg-gradient-to-r from-transparent via-white/40 to-transparent"
      />
    )}
    {pressed ? (
      <>
        <Loader2 className="h-4 w-4 animate-spin" />
        {pressedLabel}
      </>
    ) : (
      children
    )}
  </Button>
));
PressButton.displayName = "PressButton";
