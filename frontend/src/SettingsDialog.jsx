import { useState } from "react";
import { Cpu, Download, Moon, Sun, Trash2, X } from "lucide-react";

const tabs = ["General", "Appearance", "Privacy & data", "Model"];

export default function SettingsDialog({ open, onClose, displayName, setDisplayName, theme, setTheme, onClearHistory, onExportData }) {
  const [tab, setTab] = useState("General");
  if (!open) return null;

  return (
    <div className="settings-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="settings-header">
          <div><h2 id="settings-title">Settings</h2><p>Personalize your Max Power AI workspace.</p></div>
          <button className="quiet-icon-button" onClick={onClose} aria-label="Close settings"><X size={19} /></button>
        </header>
        <div className="settings-body">
          <nav className="settings-tabs" aria-label="Settings sections">
            {tabs.map((item) => <button key={item} className={tab === item ? "selected" : ""} onClick={() => setTab(item)}>{item}</button>)}
          </nav>
          <div className="settings-content">
            {tab === "General" && (
              <div className="settings-section">
                <h3>General</h3>
                <p>Set how Max Power AI appears in your local workspace.</p>
                <label className="settings-field">Display name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={40} /></label>
                <div className="settings-row"><div><strong>Keyboard shortcut</strong><small>Start a new conversation</small></div><kbd>Ctrl K</kbd></div>
              </div>
            )}
            {tab === "Appearance" && (
              <div className="settings-section">
                <h3>Appearance</h3>
                <p>Choose the color theme for this browser.</p>
                <div className="theme-options">
                  <button className={theme === "light" ? "chosen" : ""} onClick={() => setTheme("light")}><Sun size={19} /><span>Light</span></button>
                  <button className={theme === "dark" ? "chosen" : ""} onClick={() => setTheme("dark")}><Moon size={19} /><span>Dark</span></button>
                </div>
              </div>
            )}
            {tab === "Privacy & data" && (
              <div className="settings-section">
                <h3>Privacy & data</h3>
                <p>Conversations are saved in the local Max Power AI database on the computer running FastAPI.</p>
                <div className="settings-actions">
                  <button className="secondary-action" onClick={onExportData}><Download size={16} />Export conversations</button>
                  <button className="danger-action" onClick={onClearHistory}><Trash2 size={16} />Delete all conversations</button>
                </div>
              </div>
            )}
            {tab === "Model" && (
              <div className="settings-section">
                <h3>Model</h3>
                <p>The model is served by Ollama on your computer.</p>
                <div className="settings-row model-settings-row"><Cpu size={19} /><div><strong>Qwen2.5 Local</strong><small>Configured model: qwen2.5:7b</small></div><span className="plugin-status active">Local</span></div>
                <p className="settings-note">To change models, update OLLAMA_MODEL in the backend environment and restart FastAPI.</p>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
