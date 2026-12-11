import { useEffect, useState } from "react";
import { type AppInfo, getAppInfo } from "./lib/ipc";
import "./App.css";

function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    let active = true;
    getAppInfo().then(
      (result) => {
        if (active) setInfo(result);
      },
      () => {
        // Leave the status bar on the plain app name.
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="app">
      <aside className="sidebar" data-testid="sidebar">
        <p className="empty">No vault open</p>
      </aside>
      <main className="editor" data-testid="editor">
        <p className="empty">Select or create a note</p>
      </main>
      <footer className="statusbar" data-testid="statusbar">
        {info ? `${info.name} v${info.version}` : "Notez"}
      </footer>
    </div>
  );
}

export default App;
