import { useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  Clock3,
  Code2,
  Compass,
  FileText,
  FolderOpen,
  Lightbulb,
  Palette,
  Plug,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

export const NAV_ITEMS = [
  { id: "search", label: "Search", icon: Search },
  { id: "projects", label: "Projects", icon: FolderOpen },
  { id: "meetings", label: "Meetings", badge: "Beta", icon: CalendarDays },
  { id: "artifacts", label: "Artifacts", icon: FileText },
  { id: "scheduled", label: "Scheduled", icon: Clock3 },
  { id: "design", label: "Design", icon: Palette },
  { id: "explore", label: "Explore", badge: "Beta", icon: Compass },
  { id: "plugins", label: "Plugins", icon: Plug },
];

const titleBySection = Object.fromEntries(NAV_ITEMS.map((item) => [item.id, item.label]));

const designPrompts = [
  { title: "Plan a landing page", prompt: "Help me design a modern landing page. Ask about the audience, product, and visual style, then outline the page." },
  { title: "Explore a color system", prompt: "Help me create an accessible color system for a product interface. Ask about its brand and audience first." },
  { title: "Review a user flow", prompt: "Help me improve a user flow. Ask me to describe the steps and where people get stuck." },
];

const explorePrompts = [
  { title: "Learn something new", prompt: "Teach me an interesting subject in small steps. Start by asking what I already know." },
  { title: "Write and edit", prompt: "Help me improve a piece of writing. Ask me to paste it and tell you the audience." },
  { title: "Analyze an idea", prompt: "Help me evaluate an idea by listing its assumptions, benefits, risks, and next experiment." },
];

function PanelHeader({ title, description, children }) {
  return (
    <div className="workspace-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children}
    </div>
  );
}

function ConversationResults({ conversations, query, onSelect }) {
  const term = query.trim().toLowerCase();
  const matches = conversations.filter((item) => !term || item.title.toLowerCase().includes(term));
  return matches.length ? (
    <div className="workspace-list">
      {matches.map((item) => (
        <button key={item.id} className="workspace-list-row" onClick={() => onSelect(item.id)}>
          <span className="workspace-list-icon"><FileText size={17} /></span>
          <span className="workspace-list-copy"><strong>{item.title}</strong><small>Conversation</small></span>
          <ArrowUpRight size={16} />
        </button>
      ))}
    </div>
  ) : <div className="workspace-empty">No matching conversations yet.</div>;
}

export default function WorkspacePanel({ section, conversations, messages, onSelectConversation, onStartPrompt }) {
  const [query, setQuery] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projects, setProjects] = useState(() => {
    try { return JSON.parse(localStorage.getItem("maxpower.projects") || "[]"); } catch { return []; }
  });
  const [meetingNotes, setMeetingNotes] = useState("");
  const [reminderTitle, setReminderTitle] = useState("");
  const [reminderWhen, setReminderWhen] = useState("");
  const [reminders, setReminders] = useState(() => {
    try { return JSON.parse(localStorage.getItem("maxpower.reminders") || "[]"); } catch { return []; }
  });

  if (section === "search") {
    return (
      <section className="workspace-page">
        <PanelHeader title="Search" description="Find a conversation in your local workspace." />
        <label className="workspace-search">
          <Search size={18} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search conversations" autoFocus />
        </label>
        <ConversationResults conversations={conversations} query={query} onSelect={onSelectConversation} />
      </section>
    );
  }

  if (section === "projects") {
    function addProject(event) {
      event.preventDefault();
      const name = projectName.trim();
      if (!name) return;
      const next = [{ id: Date.now(), name, createdAt: new Date().toISOString() }, ...projects];
      setProjects(next);
      localStorage.setItem("maxpower.projects", JSON.stringify(next));
      setProjectName("");
    }
    function removeProject(id) {
      const next = projects.filter((project) => project.id !== id);
      setProjects(next);
      localStorage.setItem("maxpower.projects", JSON.stringify(next));
    }
    return (
      <section className="workspace-page">
        <PanelHeader title="Projects" description="Keep related work together in this browser." />
        <form className="workspace-create-row" onSubmit={addProject}>
          <input value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="Name a project" aria-label="Project name" />
          <button className="primary-small" type="submit" disabled={!projectName.trim()}>Create project</button>
        </form>
        {projects.length ? (
          <div className="workspace-card-grid">
            {projects.map((project) => (
              <article className="workspace-card project-card" key={project.id}>
                <FolderOpen size={19} />
                <h2>{project.name}</h2>
                <p>Local project space</p>
                <div className="workspace-card-actions">
                  <button onClick={() => onStartPrompt("I am working on the project: " + project.name + ". Help me plan the next step.")}>Start a chat</button>
                  <button className="quiet-icon-button" onClick={() => removeProject(project.id)} aria-label={"Delete " + project.name}><Trash2 size={15} /></button>
                </div>
              </article>
            ))}
          </div>
        ) : <div className="workspace-empty">Create a project to give a piece of work a name and a starting point.</div>}
      </section>
    );
  }

  if (section === "meetings") {
    return (
      <section className="workspace-page">
        <PanelHeader title="Meetings" description="Turn meeting notes into a clear summary and action list." />
        <div className="workspace-card notes-card">
          <label htmlFor="meeting-notes">Paste meeting notes or a transcript</label>
          <textarea id="meeting-notes" className="workspace-textarea" value={meetingNotes} onChange={(event) => setMeetingNotes(event.target.value)} placeholder="Paste notes here..." />
          <button className="primary-small" disabled={!meetingNotes.trim()} onClick={() => onStartPrompt("Summarize these meeting notes. Give me key decisions, open questions, and action items with owners and dates where available.\n\n" + meetingNotes)}>Summarize with Max Power AI</button>
        </div>
        <p className="workspace-footnote">This local workspace processes the notes through your configured local model.</p>
      </section>
    );
  }

  if (section === "artifacts") {
    const artifacts = [];
    const fence = String.fromCharCode(96).repeat(3);
    const pattern = new RegExp(fence + "([a-zA-Z0-9_+#.-]*)\\s*\\n([\\s\\S]*?)" + fence, "g");
    messages.forEach((message) => {
      for (const match of message.content.matchAll(pattern)) {
        artifacts.push({ id: message.id + artifacts.length, language: match[1] || "text", code: match[2].trim() });
      }
    });
    return (
      <section className="workspace-page">
        <PanelHeader title="Artifacts" description="Code and formatted outputs from the open conversation." />
        {artifacts.length ? (
          <div className="artifact-grid">
            {artifacts.map((artifact) => (
              <article className="workspace-card artifact-card" key={artifact.id}>
                <div className="artifact-label"><Code2 size={16} />{artifact.language}</div>
                <pre>{artifact.code}</pre>
                <button onClick={() => navigator.clipboard?.writeText(artifact.code)}>Copy code</button>
              </article>
            ))}
          </div>
        ) : (
          <div className="workspace-empty">
            <Sparkles size={22} />
            <strong>No artifacts in this conversation yet</strong>
            <span>Ask Max Power AI for code or a formatted document, then it will appear here.</span>
            <button className="primary-small" onClick={() => onStartPrompt("Create a useful small code artifact for me. Ask what language I prefer.")}>Create an artifact</button>
          </div>
        )}
      </section>
    );
  }

  if (section === "scheduled") {
    function addReminder(event) {
      event.preventDefault();
      if (!reminderTitle.trim() || !reminderWhen) return;
      const next = [{ id: Date.now(), title: reminderTitle.trim(), when: reminderWhen }, ...reminders];
      setReminders(next);
      localStorage.setItem("maxpower.reminders", JSON.stringify(next));
      setReminderTitle("");
      setReminderWhen("");
    }
    function removeReminder(id) {
      const next = reminders.filter((reminder) => reminder.id !== id);
      setReminders(next);
      localStorage.setItem("maxpower.reminders", JSON.stringify(next));
    }
    return (
      <section className="workspace-page">
        <PanelHeader title="Scheduled" description="Save reminders in this browser for your local workspace." />
        <form className="workspace-create-row reminder-form" onSubmit={addReminder}>
          <input value={reminderTitle} onChange={(event) => setReminderTitle(event.target.value)} placeholder="Reminder" aria-label="Reminder" />
          <input type="datetime-local" value={reminderWhen} onChange={(event) => setReminderWhen(event.target.value)} aria-label="Reminder date and time" />
          <button className="primary-small" type="submit" disabled={!reminderTitle.trim() || !reminderWhen}>Save</button>
        </form>
        <p className="workspace-footnote">Reminders are stored locally and do not send alerts while the site is closed.</p>
        {reminders.map((reminder) => (
          <div className="workspace-list-row reminder-row" key={reminder.id}>
            <span className="workspace-list-icon"><Clock3 size={17} /></span>
            <span className="workspace-list-copy"><strong>{reminder.title}</strong><small>{new Date(reminder.when).toLocaleString()}</small></span>
            <button className="quiet-icon-button" onClick={() => removeReminder(reminder.id)} aria-label="Delete reminder"><Trash2 size={15} /></button>
          </div>
        ))}
      </section>
    );
  }

  if (section === "design" || section === "explore") {
    const cards = section === "design" ? designPrompts : explorePrompts;
    const isDesign = section === "design";
    return (
      <section className="workspace-page">
        <PanelHeader
          title={isDesign ? "Design" : "Explore"}
          description={isDesign ? "Think through visual ideas and product experiences with your local model." : "Choose a starting point for your next conversation."}
        />
        <div className="workspace-card-grid">
          {cards.map((card, index) => (
            <button className="workspace-card prompt-card" key={card.title} onClick={() => onStartPrompt(card.prompt)}>
              {isDesign ? <Palette size={19} /> : index === 0 ? <Lightbulb size={19} /> : <Sparkles size={19} />}
              <h2>{card.title}</h2>
              <p>{card.prompt}</p>
              <span>Start a chat <ArrowUpRight size={14} /></span>
            </button>
          ))}
        </div>
      </section>
    );
  }

  if (section === "plugins") {
    const plugins = [
      { name: "Local Qwen model", detail: "Answer prompts with Ollama on your computer.", active: true },
      { name: "Conversation search", detail: "Find chats by title in this workspace.", active: true },
      { name: "Markdown and code", detail: "Render formatted answers and code blocks.", active: true },
      { name: "External integrations", detail: "No external services are connected.", active: false },
    ];
    return (
      <section className="workspace-page">
        <PanelHeader title="Plugins" description="Tools available in this Max Power AI workspace." />
        <div className="workspace-card-grid">
          {plugins.map((plugin) => (
            <article className="workspace-card plugin-card" key={plugin.name}>
              <Plug size={18} />
              <div><h2>{plugin.name}</h2><p>{plugin.detail}</p></div>
              <span className={plugin.active ? "plugin-status active" : "plugin-status"}>{plugin.active ? "Active" : "Not connected"}</span>
            </article>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="workspace-page">
      <PanelHeader title={titleBySection[section] || "Workspace"} description="Your local AI workspace." />
      <ConversationResults conversations={conversations} query="" onSelect={onSelectConversation} />
    </section>
  );
}
