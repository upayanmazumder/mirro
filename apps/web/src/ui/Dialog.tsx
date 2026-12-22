import type { ReactNode } from "react";
import {
  Dialog as AriaDialog,
  Heading,
  Modal,
  ModalOverlay,
} from "react-aria-components";

type DialogProps = {
  title: string;
  children: ReactNode | ((options: { close: () => void }) => ReactNode);
  /** Opens the dialog without a DialogTrigger, such as from a menu item. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /** Wide dialogs hold galleries and side-by-side previews. */
  size?: "md" | "lg" | "xl";
};

const widths = { md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-[49rem]" };

export function Dialog({
  title,
  children,
  isOpen,
  onOpenChange,
  size = "md",
}: DialogProps) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      className="bg-ink/30 motion-fade fixed inset-0 z-20 grid place-items-center p-4"
    >
      <Modal
        className={`rounded-card bg-surface text-ink shadow-float motion-pop max-h-[90dvh] w-full overflow-auto p-6 ${widths[size]}`}
      >
        <AriaDialog className="flex flex-col gap-4 outline-none">
          {({ close }) => (
            <>
              <Heading slot="title" level={2} className="text-2xl">
                {title}
              </Heading>
              {typeof children === "function" ? children({ close }) : children}
            </>
          )}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
