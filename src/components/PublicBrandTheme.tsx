// Save as src/components/PublicBrandTheme.tsx
import { useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { BRAND_PRIMARY, DEFAULT_THEME, applyTheme, loadTheme } from "@/lib/theme";

// Public marketing pages always show the Flexiq brand colours, never the colour a
// customer picked for their dashboard. Light/dark mode and text size still follow
// the saved preference. Signup, PIN and the dashboard keep following the theme.
// Sign-in and password reset are public too (anyone can open them signed out), so they are listed.
const PUBLIC_PATHS = [
  "/",
  "/faq",
  "/terms",
  "/policies",
  "/services",
  "/accounts",
  "/transfers",
  "/cards-info",
  "/loans-info",
  "/about",
  "/press",
  "/contact",
  "/security",
 "/compliance",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/signup",
  "/pending",
];

export const PublicBrandTheme = () => {
  const { pathname } = useLocation();
  const wasPublic = useRef(false);

  // Layout effect: the brand colour is in place before the first paint (no colour flash)
  useLayoutEffect(() => {
    const clean = pathname.replace(/\/+$/, "") || "/";
    const isPublic = PUBLIC_PATHS.includes(clean);

    if (isPublic) {
      applyTheme({ ...loadTheme(), color: BRAND_PRIMARY, secondary: DEFAULT_THEME.secondary });
    } else if (wasPublic.current) {
      // Leaving a public page: put the saved theme back
      applyTheme(loadTheme());
    }
    wasPublic.current = isPublic;
  }, [pathname]);

  return null;
};

export default PublicBrandTheme;
