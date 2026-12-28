import { useEffect } from "react";
import { Button, Modal } from "@heroui/react";
import { Icon } from "@iconify/react";

import { AnalyticsEvent, trackEvent } from "@/utils/analytics";

interface InstallStepsModalProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

/** How to install on iPhone and iPad, where a site can't open an install dialog. */
export function InstallStepsModal({
  isOpen,
  onOpenChange,
}: InstallStepsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    trackEvent(AnalyticsEvent.PWA_INSTALL_PROMPT_VIEW, {
      method: "ios_instructions",
    });
  }, [isOpen]);

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container>
        <Modal.Dialog>
          <Modal.Header className="flex flex-row items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10">
              <Icon
                icon="lucide:smartphone"
                className="text-2xl text-accent"
              />
            </div>
            <Modal.Heading>Get the RGC app</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
              <li>
                Tap{" "}
                <Icon
                  icon="lucide:share"
                  aria-hidden
                  className="inline-block align-[-2px] text-base"
                />{" "}
                Share in your browser.
              </li>
              <li>Tap Add to Home Screen.</li>
              <li>Open the RGC app and sign in.</li>
            </ol>
            <p className="text-xs text-muted">
              Notifications on iPhone only work from the home screen app.
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button
              className="min-h-11 w-full"
              onPress={() => onOpenChange(false)}
            >
              Got it
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
