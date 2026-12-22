import {
  History,
  type LucideIcon,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Shapes,
  Sparkles,
  X,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import {
  Dialog,
  Modal,
  ModalOverlay,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from "react-aria-components";
import { Button } from "../../ui/Button";

export type PanelTab = "objects" | "comments" | "ai" | "history";

const tabs: { id: PanelTab; name: string; icon: LucideIcon }[] = [
  { id: "objects", name: "Objects", icon: Shapes },
  { id: "comments", name: "Comments", icon: MessageSquare },
  { id: "ai", name: "AI", icon: Sparkles },
  { id: "history", name: "History", icon: History },
];

/** A drag down by more than this closes the sheet. */
const CLOSE_DRAG_PX = 96;

type SidePanelProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Phones show the panel as a sheet over the bottom of the board. */
  isSheet: boolean;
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

type PanelTabsProps = Omit<SidePanelProps, "isOpen">;

function PanelTabs({
  onOpenChange,
  isSheet,
  tab,
  onTabChange,
  ...content
}: PanelTabsProps) {
  return (
    <Tabs
      selectedKey={tab}
      onSelectionChange={(key) => onTabChange(key as PanelTab)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="border-line flex items-center gap-1 border-b p-1.5">
        <TabList aria-label="Panels" className="flex flex-1 gap-1">
          {tabs.map(({ id, name, icon: Icon }) => (
            <Tab
              key={id}
              id={id}
              className="rounded-control text-muted hovered:bg-paper hovered:text-ink selected:bg-accent-soft selected:text-ink selected:font-bold flex min-h-12 flex-1 cursor-default flex-col items-center justify-center gap-0.5 px-1 text-xs transition-colors duration-(--dur-fast)"
            >
              <Icon aria-hidden size={18} />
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
          {isSheet ? (
            <X aria-hidden size={20} />
          ) : (
            <PanelRightClose aria-hidden size={20} />
          )}
        </Button>
      </div>
      {tabs.map(({ id }) => (
        <TabPanel
          key={id}
          id={id}
          className="min-h-0 flex-1 overflow-auto p-4 outline-offset-[-2px]"
        >
          {content[id]}
        </TabPanel>
      ))}
    </Tabs>
  );
}

/** A bottom sheet that the handle drags down to close. Keyboard users close it with Escape or the close button. */
function Sheet({
  isOpen,
  onOpenChange,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  children: ReactNode;
}) {
  const [drag, setDrag] = useState(0);
  const from = useRef<number | null>(null);
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      className="bg-ink/30 motion-fade fixed inset-0 z-30"
    >
      <Modal
        className="rounded-t-card bg-surface text-ink shadow-float motion-sheet fixed inset-x-0 bottom-0 flex h-[70dvh] flex-col outline-none"
        style={{ translate: drag === 0 ? undefined : `0 ${drag}px` }}
      >
        <Dialog
          aria-label="Panels"
          className="flex min-h-0 flex-1 flex-col outline-none"
        >
          <div
            aria-hidden
            className="grid h-6 shrink-0 cursor-grab touch-none place-items-center"
            onPointerDown={(event) => {
              from.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (from.current !== null)
                setDrag(Math.max(0, event.clientY - from.current));
            }}
            onPointerUp={() => {
              from.current = null;
              if (drag > CLOSE_DRAG_PX) onOpenChange(false);
              setDrag(0);
            }}
            onPointerCancel={() => {
              from.current = null;
              setDrag(0);
            }}
          >
            <span className="bg-line h-1 w-10 rounded-full" />
          </div>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function SidePanel({ isOpen, ...props }: SidePanelProps) {
  if (props.isSheet)
    return (
      <Sheet isOpen={isOpen} onOpenChange={props.onOpenChange}>
        <PanelTabs {...props} />
      </Sheet>
    );
  if (!isOpen)
    return (
      <div className="border-line bg-surface border-s p-1">
        <Button
          variant="quiet"
          isIconOnly
          aria-label="Open the side panel"
          onPress={() => props.onOpenChange(true)}
        >
          <PanelRightOpen aria-hidden size={20} />
        </Button>
      </div>
    );
  // Between 768 and 1024 px the panel covers the end of the board, so the board keeps room for the dock.
  return (
    <aside
      aria-label="Side panel"
      className="border-line bg-surface motion-slide max-lg:shadow-float flex w-[340px] shrink-0 flex-col border-s max-lg:absolute max-lg:inset-y-0 max-lg:end-0 max-lg:z-20"
    >
      <PanelTabs {...props} />
    </aside>
  );
}
