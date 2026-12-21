import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { Button } from "../../ui/Button";

export type PanelTab = "objects" | "comments" | "ai" | "history";

const tabs: { id: PanelTab; name: string; empty: string }[] = [
  { id: "objects", name: "Objects", empty: "The objects on this board show here." },
  { id: "comments", name: "Comments", empty: "Comment threads show here." },
  { id: "ai", name: "AI", empty: "The AI facilitator shows here." },
  { id: "history", name: "History", empty: "Saved versions show here." },
];

type SidePanelProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
};

export function SidePanel({ isOpen, onOpenChange, tab, onTabChange }: SidePanelProps) {
  if (!isOpen) {
    return (
      <div className="border-s border-grid bg-rail p-1">
        <Button variant="quiet" aria-label="Open the side panel" onPress={() => onOpenChange(true)}>
          <PanelRightOpen aria-hidden size={18} />
        </Button>
      </div>
    );
  }
  return (
    <aside aria-label="Side panel" className="flex w-80 flex-col border-s border-grid bg-rail">
      <Tabs selectedKey={tab} onSelectionChange={(key) => onTabChange(key as PanelTab)} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b border-grid p-1">
          <TabList aria-label="Panels" className="flex flex-1 gap-1">
            {tabs.map(({ id, name }) => (
              <Tab key={id} id={id} className="cursor-default rounded-control px-2 py-1 hover:bg-grid selected:font-bold selected:text-accent">
                {name}
              </Tab>
            ))}
          </TabList>
          <Button variant="quiet" aria-label="Close the side panel" onPress={() => onOpenChange(false)}>
            <PanelRightClose aria-hidden size={18} />
          </Button>
        </div>
        {tabs.map(({ id, empty }) => (
          <TabPanel key={id} id={id} className="flex-1 overflow-auto p-3">
            <p>{empty}</p>
          </TabPanel>
        ))}
      </Tabs>
    </aside>
  );
}
