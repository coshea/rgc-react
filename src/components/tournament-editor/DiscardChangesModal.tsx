import React from "react";
import { Button, Modal } from "@heroui/react";

interface DiscardChangesModalProps {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  unsavedCount: number;
  onDiscard: () => void;
}

export const DiscardChangesModal: React.FC<DiscardChangesModalProps> = ({
  isOpen,
  setIsOpen,
  unsavedCount,
  onDiscard,
}) => (
  <Modal.Backdrop isOpen={isOpen} onOpenChange={setIsOpen}>
    <Modal.Container size="sm">
      <Modal.Dialog>
        <Modal.Header>Discard unsaved changes?</Modal.Header>
        <Modal.Body>
          <p className="text-sm text-muted">
            You have {unsavedCount} unsaved{" "}
            {unsavedCount === 1 ? "change" : "changes"}. If you leave now, they
            will be lost.
          </p>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="tertiary" onPress={() => setIsOpen(false)}>
            Keep Editing
          </Button>
          <Button
            variant="danger"
            onPress={() => {
              setIsOpen(false);
              onDiscard();
            }}
          >
            Discard Changes
          </Button>
        </Modal.Footer>
      </Modal.Dialog>
    </Modal.Container>
  </Modal.Backdrop>
);
