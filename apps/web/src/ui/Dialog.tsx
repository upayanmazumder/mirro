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
};

export function Dialog({ title, children }: DialogProps) {
  return (
    <ModalOverlay
      isDismissable
      className="bg-ink/30 motion-fade fixed inset-0 z-20 grid place-items-center p-4"
    >
      <Modal className="rounded-card bg-surface text-ink shadow-float motion-pop max-h-[90dvh] w-full max-w-lg overflow-auto p-6">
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
