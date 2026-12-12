import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NewNoteForm } from "./NewNoteForm";

// NOTE: the story asks for `userEvent`, but `@testing-library/user-event` is not
// a dependency and this story carries no `lockfile` lock. These tests drive the
// same interactions with `fireEvent` and real DOM focus changes instead.

function renderForm() {
  const onCreate = vi.fn<(fileName: string) => void>();
  const utils = render(
    <div>
      <NewNoteForm onCreate={onCreate} />
      <button type="button">Elsewhere</button>
    </div>,
  );
  return { ...utils, onCreate };
}

function newNoteButton(): HTMLElement {
  return screen.getByRole("button", { name: "New note" });
}

function queryNewNoteButton(): HTMLElement | null {
  return screen.queryByRole("button", { name: "New note" });
}

function nameField(): HTMLInputElement {
  return screen.getByRole("textbox", { name: "Note name" }) as HTMLInputElement;
}

function queryNameField(): HTMLElement | null {
  return screen.queryByRole("textbox", { name: "Note name" });
}

function open(): HTMLInputElement {
  fireEvent.click(newNoteButton());
  return nameField();
}

function type(input: HTMLInputElement, value: string): void {
  fireEvent.change(input, { target: { value } });
}

/** Simulate pressing Enter in the field: submits the enclosing form. */
function pressEnter(input: HTMLInputElement): void {
  const form = input.form;
  expect(form).not.toBeNull();
  fireEvent.submit(form as HTMLFormElement);
}

function submitName(value: string) {
  const utils = renderForm();
  const input = open();
  type(input, value);
  pressEnter(input);
  return utils;
}

describe("<NewNoteForm />", () => {
  describe("initial state", () => {
    it("renders a New note button and no textbox", () => {
      renderForm();
      expect(newNoteButton()).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    });

    it("shows no alert initially", () => {
      renderForm();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("open", () => {
    it("clicking New note shows a focused, empty textbox labelled Note name", () => {
      renderForm();
      const input = open();
      expect(input).toBeInTheDocument();
      expect(input).toHaveAttribute("aria-label", "Note name");
      expect(input).toHaveValue("");
      expect(input).toHaveFocus();
    });

    it("hides the New note button while the field is open", () => {
      renderForm();
      open();
      expect(queryNewNoteButton()).not.toBeInTheDocument();
    });

    it("places the field inside a form", () => {
      renderForm();
      const input = open();
      expect(input.closest("form")).not.toBeNull();
    });
  });

  describe("submit", () => {
    it("calls onCreate once with Ideas.md when Ideas is submitted", () => {
      const { onCreate } = submitName("Ideas");
      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(onCreate).toHaveBeenCalledWith("Ideas.md");
    });

    it("closes the field and shows the New note button again after submitting", () => {
      submitName("Ideas");
      expect(queryNameField()).not.toBeInTheDocument();
      expect(newNoteButton()).toBeInTheDocument();
    });

    it("prevents the default form submission", () => {
      renderForm();
      const input = open();
      type(input, "Ideas");
      const form = input.form as HTMLFormElement;
      const event = new Event("submit", { bubbles: true, cancelable: true });
      act(() => {
        form.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe("extension handling", () => {
    it.each([
      ["ideas.md", "ideas.md"],
      ["Plan.MD", "Plan.MD"],
      ["Notes.Md", "Notes.Md"],
      ["notes.txt", "notes.txt.md"],
      ["v1.2", "v1.2.md"],
      ["mdfile", "mdfile.md"],
    ])("input %j produces %j", (input, expected) => {
      const { onCreate } = submitName(input);
      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(onCreate).toHaveBeenCalledWith(expected);
    });
  });

  describe("trimming", () => {
    it("trims surrounding whitespace before adding the extension", () => {
      const { onCreate } = submitName("  My note  ");
      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(onCreate).toHaveBeenCalledWith("My note.md");
    });

    it("trims surrounding whitespace around a name that already ends in .md", () => {
      const { onCreate } = submitName("  ideas.md  ");
      expect(onCreate).toHaveBeenCalledWith("ideas.md");
    });
  });

  describe("empty input", () => {
    it.each([[""], ["   "], ["\t"]])("does not call onCreate for %j and keeps the field open", (value) => {
      const { onCreate } = submitName(value);
      expect(onCreate).not.toHaveBeenCalled();
      expect(nameField()).toBeInTheDocument();
      expect(queryNewNoteButton()).not.toBeInTheDocument();
    });
  });

  describe("invalid names", () => {
    it.each([
      ["a/b", "Name cannot contain / or \\"],
      ["a\\b", "Name cannot contain / or \\"],
      ["/leading", "Name cannot contain / or \\"],
      ["trailing\\", "Name cannot contain / or \\"],
      [".hidden", "Name cannot start with ."],
      ["  .hidden  ", "Name cannot start with ."],
      [".md", "Name cannot start with ."],
      ["  .md  ", "Name cannot start with ."],
    ])("input %j does not call onCreate, keeps the field open, and alerts %j", (value, message) => {
      const { onCreate } = submitName(value);
      expect(onCreate).not.toHaveBeenCalled();
      expect(nameField()).toBeInTheDocument();
      expect(queryNewNoteButton()).not.toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(message);
    });

    it("keeps the typed value after a validation error", () => {
      submitName("a/b");
      expect(nameField()).toHaveValue("a/b");
    });

    it("can still submit a valid name after a validation error", () => {
      const { onCreate } = submitName("a/b");
      const input = nameField();
      type(input, "ab");
      pressEnter(input);
      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(onCreate).toHaveBeenCalledWith("ab.md");
    });
  });

  describe("clearing the error", () => {
    it("editing the field after a validation error removes the alert", () => {
      submitName("a/b");
      expect(screen.getByRole("alert")).toBeInTheDocument();
      type(nameField(), "ab");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("cancel", () => {
    it("Escape closes the field without calling onCreate and shows New note again", () => {
      const { onCreate } = renderForm();
      const input = open();
      type(input, "Ideas");
      fireEvent.keyDown(input, { key: "Escape", code: "Escape" });
      expect(onCreate).not.toHaveBeenCalled();
      expect(queryNameField()).not.toBeInTheDocument();
      expect(newNoteButton()).toBeInTheDocument();
    });

    it("reopening after Escape shows an empty value and no alert", () => {
      const { onCreate } = renderForm();
      let input = open();
      type(input, ".hidden");
      pressEnter(input);
      expect(screen.getByRole("alert")).toBeInTheDocument();
      fireEvent.keyDown(nameField(), { key: "Escape", code: "Escape" });

      input = open();
      expect(input).toHaveValue("");
      expect(input).toHaveFocus();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(onCreate).not.toHaveBeenCalled();
    });

    it("reopening after a successful submit shows an empty value", () => {
      submitName("Ideas");
      expect(open()).toHaveValue("");
    });
  });

  describe("blur", () => {
    it("moving focus out of the field closes it without calling onCreate", () => {
      const { onCreate } = renderForm();
      const input = open();
      type(input, "Ideas");
      act(() => {
        screen.getByRole("button", { name: "Elsewhere" }).focus();
      });
      expect(onCreate).not.toHaveBeenCalled();
      expect(queryNameField()).not.toBeInTheDocument();
      expect(newNoteButton()).toBeInTheDocument();
    });

    it("reopening after blur shows an empty value and no alert", () => {
      renderForm();
      const input = open();
      type(input, "a/b");
      pressEnter(input);
      act(() => {
        screen.getByRole("button", { name: "Elsewhere" }).focus();
      });
      const reopened = open();
      expect(reopened).toHaveValue("");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
