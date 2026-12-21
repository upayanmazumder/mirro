import type { ReactNode } from "react";
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components";

type DialogProps = {
  title: string;
  children: ReactNode | ((options: { close: () => void }) => ReactNode);
};

export function Dialog({ title, children }: DialogProps) {
  return (
    <ModalOverlay isDismissable className="fixed inset-0 z-20 grid place-items-center bg-ink/30 p-4">
      <Modal className="max-h-[90dvh] w-full max-w-lg overflow-auto rounded-control bg-rail p-5 text-ink shadow-lg">
        <AriaDialog className="flex flex-col gap-4 outline-none">
          {({ close }) => (
            <>
              <Heading slot="title" className="text-xl font-bold">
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
