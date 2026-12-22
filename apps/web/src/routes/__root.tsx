import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { loadClientConfig } from "../api/client";
import { CommandPalette } from "../app/CommandPalette";
import { RouteFocus } from "../app/RouteFocus";
import { ShortcutsSheet } from "../app/ShortcutsSheet";
import { restoreSession } from "../features/auth/restore";
import { PaletteProvider } from "../features/palette/PaletteProvider";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    beforeLoad: async ({ context }) => {
      await loadClientConfig(context.queryClient);
      await restoreSession();
    },
    // The palette and the shortcuts sheet sit inside the router, so their dialogs can open pages.
    component: () => (
      <PaletteProvider>
        <RouteFocus />
        <Outlet />
        <CommandPalette />
        <ShortcutsSheet />
      </PaletteProvider>
    ),
  },
);
