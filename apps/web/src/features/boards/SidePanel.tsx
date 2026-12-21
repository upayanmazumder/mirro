import { PanelRightClose, PanelRightOpen } from "lucide-react";
import type { ReactNode } from "react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { Button } from "../../ui/Button";

export type PanelTab = "objects" | "comments" | "ai" | "history";

const tabs: { id: PanelTab; name: string; empty: string }[] = [
  { id: "objects", name: "Objects", empty: "" },
  { id: "comments", name: "Comments", empty: "" },
  { id: "ai", name: "AI", empty: "" },
  { id: "history", name: "History", empty: "" },
];

type SidePanelProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  /** The content of the Objects tab. */
  objects: ReactNode;
  /** The content of the Comments tab. */
  comments: ReactNode;
  /** The content of the History tab. */
  history: ReactNode;
  /** The content of the AI tab. */
  ai: ReactNode;
};

export function SidePanel({
  isOpen,
  onOpenChange,
  tab,
  onTabChange,
  objects,
  comments,
  history,
  ai,
}: SidePanelProps) {
  const content: Partial<Record<PanelTab, ReactNode>> = {
    objects,
    comments,
    ai,
    history,
  };
  if (!isOpen) {
    return (
      <div className="border-line bg-surface border-s p-1">
        <Button
          variant="quiet"
          isIconOnly
          aria-label="Open the side panel"
          onPress={() => onOpenChange(true)}
        >
          <PanelRightOpen aria-hidden size={18} />
        </Button>
      </div>
    );
  }
  return (
    <aside
      aria-label="Side panel"
      className="border-line bg-surface flex w-80 flex-col border-s"
    >
      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => onTabChange(key as PanelTab)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="border-line flex items-center gap-1 border-b p-1">
          <TabList aria-label="Panels" className="flex flex-1 gap-1">
            {tabs.map(({ id, name }) => (
              <Tab
                key={id}
                id={id}
                className="rounded-control hovered:bg-paper selected:bg-accent-soft selected:text-ink selected:font-bold flex min-h-9 cursor-default items-center px-2.5 text-sm transition-colors duration-(--dur-fast)"
              >
                {name}
              </Tab>
            ))}
          </TabList>
          <Button
            variant="quiet"
            isIconOnly
            aria-label="Close the side panel"
            onPress={() => onOpenChange(false)}
          >
            <PanelRightClose aria-hidden size={18} />
          </Button>
        </div>
        {tabs.map(({ id, empty }) => (
          <TabPanel key={id} id={id} className="flex-1 overflow-auto p-3">
            {content[id] ?? <p>{empty}</p>}
          </TabPanel>
        ))}
      </Tabs>
    </aside>
  );
}
