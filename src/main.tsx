import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./lib/google-translate-dom-patch";
import "./google-translate.css";
import { initSystemThemeSync } from "./lib/systemTheme";

// Apply light / dark / system before the first paint and keep "System" following the device
initSystemThemeSync();

createRoot(document.getElementById("root")!).render(<App />);
