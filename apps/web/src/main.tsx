import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource-variable/newsreader/wght.css";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { configureClient } from "./api/client";
import { App } from "./app/providers";
import { createQueryClient } from "./app/queryClient";
import { createAppRouter } from "./app/router";
import { watchForInstall } from "./app/install";
import { watchForUpdates } from "./app/updates";

configureClient();
watchForUpdates();
watchForInstall();
const queryClient = createQueryClient();
const router = createAppRouter(queryClient);

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");
createRoot(root).render(
  <StrictMode>
    <App queryClient={queryClient} router={router} />
  </StrictMode>,
);
