import { useState, type FormEvent, type KeyboardEvent } from "react";
import "./NewNoteForm.css";

type NewNoteFormProps = {
  onCreate: (fileName: string) => void;
};

/** Returns an error message for an invalid trimmed name, or null if valid. */
function validate(name: string): string | null {
  if (/[/\\]/.test(name)) return "Name cannot contain / or \\";
  if (name.startsWith(".")) return "Name cannot start with .";
  return null;
}

function toFileName(name: string): string {
  return name.toLowerCase().endsWith(".md") ? name : `${name}.md`;
}

export function NewNoteForm({ onCreate }: NewNoteFormProps): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function openForm() {
    setValue("");
    setError(null);
    setIsOpen(true);
  }

  function close() {
    setIsOpen(false);
    setValue("");
    setError(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = value.trim();
    if (name === "") return;
    const message = validate(name);
    if (message) {
      setError(message);
      return;
    }
    onCreate(toFileName(name));
    close();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  if (!isOpen) {
    return (
      <button type="button" className="new-note-button" onClick={openForm}>
        New note
      </button>
    );
  }

  return (
    <form className="new-note-form" onSubmit={handleSubmit}>
      <input
        type="text"
        className="new-note-input"
        aria-label="Note name"
        autoFocus
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onKeyDown={handleKeyDown}
        onBlur={close}
      />
      {error && (
        <div role="alert" className="new-note-error">
          {error}
        </div>
      )}
    </form>
  );
}
