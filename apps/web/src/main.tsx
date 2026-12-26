import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource-variable/newsreader/wght.css";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { configureClient } from "./api/client";
import { App } from "./app/providers";
import { createQueryClient } from "./app/queryClient";
import { createAppRouter } from "./app/router";
import { watchForUpdates } from "./app/updates";
import { syncPreferences } from "./features/auth/preferences";
import { dropPushOnSignOut } from "./features/notifications/signOutPush";
import { captureInstall } from "./lib/install";
import { startTheme } from "./lib/theme";

configureClient();
startTheme();
syncPreferences();
dropPushOnSignOut();
watchForUpdates();
// The browser can offer the install soon after the page loads, before the first render.
captureInstall();
const queryClient = createQueryClient();
const router = createAppRouter(queryClient);

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");
createRoot(root).render(
  <StrictMode>
    <App queryClient={queryClient} router={router} />
  </StrictMode>,
);
