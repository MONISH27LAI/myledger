import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { readGoogleReturn } from "./storage/google";
import { App } from "./ui/App";
import "./styles.css";

readGoogleReturn();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

/**
 * Keeps a copy for offline use. An update downloads in the background and takes
 * over the next time the app opens, while it is still locked, so it can never
 * interrupt someone who is typing.
 */
async function keepOfflineCopy() {
  const workers = navigator.serviceWorker;
  const { waiting } = await workers.register("./sw.js");
  if (waiting && workers.controller) {
    workers.addEventListener("controllerchange", () => location.reload(), { once: true });
    waiting.postMessage("activate");
  }
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  keepOfflineCopy().catch((error) => console.error("Offline use is unavailable", error));
}
