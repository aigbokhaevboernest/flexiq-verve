import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./lib/google-translate-dom-patch";
import "./google-translate.css";
import { initSystemThemeSync } from "./lib/systemTheme";
import { routeToPinBeforeRender } from "./hooks/useSessionTimeout";
import { initErrorReporting } from "./lib/reportError";

// Report unexpected errors to the admin panel
initErrorReporting();

// Apply light / dark / system before the first paint and keep "System" following the device
initSystemThemeSync();

// Locked or idle? Go straight to the PIN page, before any splash
routeToPinBeforeRender();

createRoot(document.getElementById("root")!).render(<App />);
