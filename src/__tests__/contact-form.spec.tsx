import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendContactMessage } = vi.hoisted(() => ({
  sendContactMessage: vi.fn(),
}));
vi.mock("@/api/contact", () => ({ sendContactMessage }));

import { ContactForm } from "@/components/contact-form";

const message = {
  name: "Pat Doe",
  email: "pat@example.com",
  message: "Tee times?",
};

function submitForm() {
  render(<ContactForm />);
  fireEvent.change(screen.getByLabelText(/name/i), {
    target: { value: message.name },
  });
  fireEvent.change(screen.getByLabelText(/email/i), {
    target: { value: message.email },
  });
  fireEvent.change(screen.getByLabelText(/message/i), {
    target: { value: message.message },
  });
  fireEvent.click(screen.getByRole("button", { name: /send message/i }));
}

describe("ContactForm", () => {
  beforeEach(() => {
    sendContactMessage.mockReset();
  });

  it("sends the message through the Cloud Function", async () => {
    sendContactMessage.mockResolvedValue(undefined);
    submitForm();
    await waitFor(() => expect(sendContactMessage).toHaveBeenCalledWith(message));
    expect(await screen.findByText(/thanks for reaching out/i)).toBeTruthy();
  });

  it("offers the club's email address when sending fails", async () => {
    sendContactMessage.mockRejectedValue(new Error("unauthenticated"));
    submitForm();
    expect(await screen.findByText(/unable to send the message/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /@gmail\.com/i })).toBeTruthy();
  });
});
