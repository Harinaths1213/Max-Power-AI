import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import WorkspacePanel, { NAV_ITEMS } from "./WorkspacePanels";
import SettingsDialog from "./SettingsDialog";
import {
  ArrowUp,
  Bot,
  ChevronDown,
  CircleHelp,
  Code2,
  Lightbulb,
  ImagePlus,
  LoaderCircle,
  Mic,
  MicOff,
  MessageSquare,
  PanelLeft,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  UserRound,
  X,
  Zap,
} from "lucide-react";

const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL
  || (import.meta.env.PROD ? "https://max-power-ai.onrender.com/api" : "/api");
const LOCAL_API_BASE = "http://127.0.0.1:8000/api";
let API_BASE = DEFAULT_API_BASE;
const IMAGE_API_BASE = import.meta.env.VITE_IMAGE_API_URL || "https://max-power-ai-images.harinaths1312.workers.dev";

async function api(path, options) {
  const response = await fetch(API_BASE + path, {
    ...options,
    headers: {
      "ngrok-skip-browser-warning": "1",
      ...(options?.headers || {}),
    },
  });
  if (!response.ok) {
    let message = "Something went wrong. Please try again.";
    try {
      const body = await response.json();
      message = body.detail || message;
    } catch {
      // Keep the readable fallback when the response has no JSON body.
    }
    throw new Error(message);
  }
  return response.json();
}

const suggestions = [
  { icon: Lightbulb, label: "Explain a complex idea simply", prompt: "Explain a complex idea simply. Pick an interesting topic and make it easy to understand." },
  { icon: Code2, label: "Help me solve a coding problem", prompt: "Help me solve a coding problem. Ask me what language and challenge I'm working with." },
  { icon: Sparkles, label: "Brainstorm something creative", prompt: "Let's brainstorm something creative. Give me a few fresh ideas for a small weekend project." },
  { icon: CircleHelp, label: "Help me plan my next steps", prompt: "Help me plan my next steps for a goal. Ask me what I want to accomplish." },
];

function isImageGenerationRequest(text) {
  return /\b(?:generate|create|draw|make|render|show|give|produce|need|want)\b[\s\S]{0,120}\b(?:image|picture|photo|illustration|artwork|painting|3d|render)\b/i.test(text);
}

function readLocal(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function localId(prefix) {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return prefix + globalThis.crypto.randomUUID();
  }
  return prefix + Date.now() + Math.random().toString(16).slice(2);
}

function App() {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [imageMode, setImageMode] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeSection, setActiveSection] = useState("new");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [theme, setTheme] = useState(() => readLocal("maxpower.theme.v2", "dark"));
  const [displayName, setDisplayName] = useState(() => readLocal("maxpower.displayName", "Local user"));
  const [pinnedIds, setPinnedIds] = useState(() => readLocal("maxpower.pinned", []));
  const [loadError, setLoadError] = useState("");
  const [streamError, setStreamError] = useState("");
  const [apiReady, setApiReady] = useState(false);
  const [usingLocalApi, setUsingLocalApi] = useState(false);
  const textareaRef = useRef(null);
  const recognitionRef = useRef(null);
  const scrollRef = useRef(null);
  const skipNextLoadRef = useRef(null);
  const sendLockRef = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("maxpower.theme.v2", JSON.stringify(theme));
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("maxpower.displayName", JSON.stringify(displayName));
  }, [displayName]);

  useEffect(() => {
    localStorage.setItem("maxpower.pinned", JSON.stringify(pinnedIds));
  }, [pinnedIds]);

  useEffect(() => {
    let cancelled = false;
    async function selectApi() {
      try {
        const response = await fetch(LOCAL_API_BASE + "/health", {
          mode: "cors",
          cache: "no-store",
          targetAddressSpace: "loopback",
        });
        const health = await response.json();
        if (!cancelled && response.ok && health.status === "ok") {
          API_BASE = LOCAL_API_BASE;
          setUsingLocalApi(true);
        }
      } catch {
        // Use the configured remote API when this browser cannot reach the local companion.
      } finally {
        if (!cancelled) setApiReady(true);
      }
    }
    selectApi();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!apiReady) return undefined;
    let cancelled = false;
    api("/conversations")
      .then((items) => {
        if (cancelled) return;
        setConversations(items);
        if (items.length) setActiveConversationId(items[0].id);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message);
      });
    return () => { cancelled = true; };
  }, [apiReady]);

  useEffect(() => {
    if (!apiReady) return undefined;
    if (activeConversationId === null) {
      setMessages([]);
      setIsLoadingHistory(false);
      return undefined;
    }
    if (skipNextLoadRef.current === activeConversationId) {
      skipNextLoadRef.current = null;
      return undefined;
    }

    let cancelled = false;
    setMessages([]);
    setIsLoadingHistory(true);
    api("/conversations/" + activeConversationId + "/messages")
      .then((items) => {
        if (!cancelled) setMessages(items);
      })
      .catch((error) => {
        if (!cancelled && error.message === "Conversation not found") {
          setConversations((items) => items.filter((item) => item.id !== activeConversationId));
          setActiveConversationId((current) => current === activeConversationId ? null : current);
          setLoadError("This conversation expired after a server restart. Start a new chat to continue.");
        } else if (!cancelled) {
          setLoadError(error.message);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHistory(false);
      });
    return () => { cancelled = true; };
  }, [activeConversationId, apiReady]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isLoadingHistory]);

  useEffect(() => () => {
    const recognition = recognitionRef.current;
    if (recognition) {
      recognition.onend = null;
      recognition.abort();
      recognitionRef.current = null;
    }
  }, []);

  useEffect(() => {
    function onShortcut(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        startNewChat();
      }
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [isStreaming]);

  function startNewChat() {
    if (isStreaming) return;
    setActiveSection("new");
    setProfileOpen(false);
    setActiveConversationId(null);
    setMessages([]);
    setInput("");
    setImageMode(false);
    if (textareaRef.current) textareaRef.current.style.height = "35px";
    setStreamError("");
    setLoadError("");
    setSidebarOpen(false);
    if (textareaRef.current) textareaRef.current.focus();
  }

  async function removeConversation(id) {
    if (isStreaming || !window.confirm("Delete this conversation? This cannot be undone.")) return;
    try {
      await api("/conversations/" + id, { method: "DELETE" });
      setConversations((items) => items.filter((item) => item.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (error) {
      setLoadError(error.message);
    }
  }

  async function sendMessage(overrideText) {
    const text = (overrideText === undefined ? input : overrideText).trim();
    const generateImage = imageMode || isImageGenerationRequest(text);
    if (!text || !apiReady || sendLockRef.current || isLoadingHistory) return;
    sendLockRef.current = true;
    setIsStreaming(true);
    setIsGeneratingImage(generateImage);
    if (generateImage) setImageMode(false);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "35px";
    setStreamError("");
    setLoadError("");

    let assistantId = null;
    try {
      let conversationId = activeConversationId;
      if (conversationId === null) {
        const created = await api("/conversations", { method: "POST" });
        conversationId = created.id;
        skipNextLoadRef.current = created.id;
        setConversations((items) => [created, ...items]);
        setMessages([]);
        setActiveConversationId(created.id);
        setSidebarOpen(false);
      }

      const userMessage = { id: localId("user-"), role: "user", content: text };
      assistantId = localId("assistant-");
      setMessages((items) => [
        ...items,
        userMessage,
        { id: assistantId, role: "assistant", content: "", pending: true },
      ]);

      if (generateImage) {
        if (!IMAGE_API_BASE) throw new Error("Image generation is not configured for this deployment.");
        const imageResponse = await fetch(IMAGE_API_BASE, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: text }),
        });
        let imageResult = {};
        try { imageResult = await imageResponse.json(); } catch { /* Keep the fallback below. */ }
        if (!imageResponse.ok) throw new Error(imageResult.error || "The image generator could not complete this request.");
        if (!imageResult.image) throw new Error("The image generator returned no image. Please try again.");

        const generatedMessage = {
          id: assistantId,
          role: "assistant",
          content: "Here is your generated image.",
          image_data: imageResult.image,
          image_mime_type: imageResult.mime_type || "image/jpeg",
          pending: false,
        };
        setMessages((items) => items.map((item) => item.id === assistantId ? generatedMessage : item));
        try {
          await api(`/conversations/${conversationId}/images`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt: text, image_data: imageResult.image, mime_type: imageResult.mime_type || "image/jpeg" }),
          });
          setConversations(await api("/conversations"));
        } catch {
          setStreamError("The image was generated, but could not be saved to conversation history.");
        }
        return;
      }

      const sendToChatEndpoint = (id) => fetch(API_BASE + "/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "1" },
        body: JSON.stringify({ conversation_id: id, message: text }),
      });
      let response = await sendToChatEndpoint(conversationId);
      let errorBody = null;
      if (!response.ok) {
        try { errorBody = await response.json(); } catch { /* Use the fallback below. */ }
        if (response.status === 404 && errorBody?.detail === "Conversation not found") {
          const replacement = await api("/conversations", { method: "POST" });
          conversationId = replacement.id;
          if (replacement.id !== activeConversationId) skipNextLoadRef.current = replacement.id;
          setConversations((items) => [
            replacement,
            ...items.filter((item) => item.id !== replacement.id),
          ]);
          setActiveConversationId(replacement.id);
          response = await sendToChatEndpoint(conversationId);
          errorBody = null;
          if (!response.ok) {
            try { errorBody = await response.json(); } catch { /* Use the fallback below. */ }
          }
        }
        if (!response.ok) {
          throw new Error(errorBody?.detail || "The message could not be sent.");
        }
      }
      if (!response.body) throw new Error("This browser does not support streamed responses.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      function applyEvent(block) {
        let eventName = "message";
        let data = "";
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          if (line.startsWith("data:")) data += line.slice(5).trim();
        }
        if (!data) return;
        const payload = JSON.parse(data);
        if (eventName === "token") {
          setMessages((items) => items.map((item) =>
            item.id === assistantId ? { ...item, content: item.content + payload.token } : item,
          ));
        } else if (eventName === "error") {
          throw new Error(payload.message || "The model could not complete this response.");
        } else if (eventName === "conversation") {
          if (payload.id !== activeConversationId) skipNextLoadRef.current = payload.id;
          setConversations((items) => [
            payload,
            ...items.filter((item) => item.id !== payload.id),
          ]);
          setActiveConversationId(payload.id);
        } else if (eventName === "done") {
          setMessages((items) => items.map((item) =>
            item.id === assistantId ? { ...item, pending: false } : item,
          ));
        }
      }

      while (true) {
        const result = await reader.read();
        buffer += decoder.decode(result.value || new Uint8Array(), { stream: !result.done });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() || "";
        for (const block of blocks) applyEvent(block);
        if (result.done) break;
      }
      if (buffer.trim()) applyEvent(buffer);
      setMessages((items) => items.map((item) =>
        item.id === assistantId ? { ...item, pending: false } : item,
      ));
      try {
        setConversations(await api("/conversations"));
      } catch {
        // The response is complete; a later refresh can update the sidebar.
      }
    } catch (error) {
      setStreamError(error.message);
      if (assistantId) {
        setMessages((items) => items.map((item) =>
          item.id === assistantId && item.pending
            ? {
                ...item,
                pending: false,
                content: item.content || (generateImage ? "I could not generate the image. Please try again in a moment." : "I couldn't complete that response. Please check that Ollama is running and try again."),
              }
            : item,
        ));
      }
    } finally {
      sendLockRef.current = false;
      setIsStreaming(false);
      setIsGeneratingImage(false);
      if (textareaRef.current) textareaRef.current.focus();
    }
  }

  function toggleVoiceInput() {
    if (isListening) {
      recognitionRef.current?.stop();
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStreamError("Voice dictation is not supported in this browser. Try Chrome or Edge.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => {
      setStreamError("");
      setIsListening(true);
    };
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results || [])
        .map((result) => result[0]?.transcript || "")
        .join(" ")
        .trim();
      if (!transcript) return;
      setInput((current) => `${current}${current && !/\s$/.test(current) ? " " : ""}${transcript}`);
      window.requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.style.height = "auto";
        textarea.style.height = Math.min(textarea.scrollHeight, 180) + "px";
      });
    };
    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setStreamError("Microphone access was blocked. Allow microphone access for this site in your browser settings.");
      } else if (event.error === "no-speech") {
        setStreamError("No speech was heard. Tap the microphone and try again.");
      } else {
        setStreamError("Voice input could not start. Please try again.");
      }
    };
    recognition.onend = () => {
      setIsListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setStreamError("Voice input could not start. Please try again.");
    }
  }

  function handleInputChange(event) {
    const textarea = event.target;
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, 180) + "px";
    setInput(textarea.value);
  }

  function handleComposerKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  }

  function selectConversation(id) {
    if (isStreaming) return;
    setActiveSection("new");
    setLoadError("");
    setStreamError("");
    setActiveConversationId(id);
    setSidebarOpen(false);
  }

  function startPrompt(prompt) {
    startNewChat();
    setInput(prompt);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  }

  function togglePin(id) {
    setPinnedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [id, ...current]);
  }

  async function clearAllConversations() {
    if (!window.confirm("Delete all conversations? This cannot be undone.")) return;
    try {
      await Promise.all(conversations.map((item) => api("/conversations/" + item.id, { method: "DELETE" })));
      setConversations([]);
      setPinnedIds([]);
      setActiveConversationId(null);
      setMessages([]);
      setSettingsOpen(false);
      setLoadError("");
    } catch (error) {
      setLoadError(error.message);
    }
  }

  async function exportConversations() {
    try {
      const data = await Promise.all(conversations.map(async (item) => ({
        ...item,
        messages: await api("/conversations/" + item.id + "/messages"),
      })));
      const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "max-power-ai-conversations.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setLoadError(error.message);
      setSettingsOpen(false);
    }
  }

  const activeConversation = conversations.find((item) => item.id === activeConversationId);
  const pinnedConversations = conversations.filter((item) => pinnedIds.includes(item.id));
  const recentConversations = conversations.filter((item) => !pinnedIds.includes(item.id));
  const activeSectionTitle = NAV_ITEMS.find((item) => item.id === activeSection)?.label || "New";

  return (
    <div className={"app-shell claude-shell theme-" + theme}>
      <button
        className={"mobile-backdrop " + (sidebarOpen ? "visible" : "")}
        aria-label="Close navigation"
        onClick={() => setSidebarOpen(false)}
      />
      <aside className={"sidebar claude-sidebar " + (sidebarOpen ? "open " : "") + (sidebarCollapsed ? "collapsed" : "")}>
        <div className="brand-row">
          <div className="brand-mark"><Zap size={19} fill="currentColor" /></div>
          <div className="brand-copy">
            <div className="brand-name">Max Power AI</div>
            <div className="brand-caption">Your local AI workspace</div>
          </div>
          <button className="icon-button sidebar-collapse-button" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} title="Collapse sidebar">
            <PanelLeft size={17} />
          </button>
          <button className="icon-button sidebar-close-button" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar"><X size={17} /></button>
        </div>

        <button className={"new-chat-button " + (activeSection === "new" ? "selected" : "")} onClick={startNewChat}>
          <Plus size={17} />
          <span>New</span>
          <span className="shortcut">Ctrl K</span>
        </button>

        <nav className="workspace-nav" aria-label="Workspace">
          {NAV_ITEMS.map(({ id, label, icon: Icon, badge }) => (
            <button
              key={id}
              className={"workspace-nav-item " + (activeSection === id ? "selected" : "")}
              onClick={() => { setActiveSection(id); setSidebarOpen(false); setProfileOpen(false); }}
              title={label}
            >
              <Icon size={17} />
              <span>{label}</span>
              {badge && <small>{badge}</small>}
            </button>
          ))}
        </nav>

        <div className="sidebar-section-label">Pinned</div>
        <div className="sidebar-mini-list">
          {pinnedConversations.length ? pinnedConversations.map((conversation) => (
            <div className="sidebar-mini-row" key={conversation.id}>
              <button onClick={() => selectConversation(conversation.id)} title={conversation.title}>
                <MessageSquare size={15} /><span>{conversation.title}</span>
              </button>
              <button className="mini-pin-button" onClick={() => togglePin(conversation.id)} aria-label="Unpin conversation" title="Unpin"><Pin size={13} /></button>
            </div>
          )) : <div className="sidebar-hint">Pin a chat to keep it here.</div>}
        </div>

        <div className="sidebar-section-label recent-label">Recents</div>
        <div className="conversation-list">
          {recentConversations.length === 0 ? (
            <div className="empty-history">Your conversations will appear here.</div>
          ) : recentConversations.map((conversation) => (
            <div className={"conversation-row " + (activeConversationId === conversation.id ? "active" : "")} key={conversation.id}>
              <button className="conversation-select" onClick={() => selectConversation(conversation.id)} title={conversation.title} disabled={isStreaming}>
                <MessageSquare size={15} />
                <span>{conversation.title}</span>
              </button>
              <button
                className="pin-conversation"
                onClick={() => togglePin(conversation.id)}
                aria-label="Pin conversation"
                title="Pin"
              ><Pin size={13} /></button>
              <button className="delete-conversation" onClick={() => removeConversation(conversation.id)} aria-label={"Delete " + conversation.title} title="Delete conversation" disabled={isStreaming}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          {profileOpen && (
            <div className="profile-menu">
              <div className="profile-menu-heading"><strong>{displayName || "Local user"}</strong><small>Private local workspace</small></div>
              <button onClick={() => { setSettingsOpen(true); setProfileOpen(false); }}>Settings</button>
              <button onClick={() => { setSettingsOpen(true); setProfileOpen(false); }}>Model and data controls</button>
              <div className="profile-menu-note">Powered by your local model</div>
            </div>
          )}
          <button className="profile-button" onClick={() => setProfileOpen((value) => !value)} aria-expanded={profileOpen}>
            <span className="profile-avatar">{(displayName || "M").trim().slice(0, 1).toUpperCase()}</span>
            <span className="profile-copy"><strong>{displayName || "Local user"}</strong><small>Local workspace</small></span>
            <ChevronDown size={15} />
          </button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button" onClick={() => { if (window.matchMedia("(max-width: 760px)").matches) setSidebarOpen(true); else setSidebarCollapsed((value) => !value); }} aria-label="Toggle navigation">
              <PanelLeft size={18} />
            </button>
            <span className="top-title">{activeConversation?.title || (activeSection === "new" ? "New conversation" : activeSectionTitle)}</span>
          </div>
          <div className="topbar-right">
            <div className="model-pill"><span className="status-dot" />Qwen2.5 <span className="hidden sm:inline">? {usingLocalApi ? "This PC" : "Remote"}</span></div>
          </div>
        </header>

{activeSection === "new" ? (
        <div className="content-scroll" ref={scrollRef}>
          <div className="conversation-content">
            {isLoadingHistory ? (
              <div className="loading-history"><LoaderCircle size={16} className="mr-2 animate-spin" />Loading conversation…</div>
            ) : messages.length === 0 ? (
              <section className="welcome">
                <div className="welcome-orb"><Sparkles size={28} /></div>
                <h1>What can I help you <span>power through?</span></h1>
                <p className="welcome-description">
                  Ask a question, explore an idea, or get a hand with your next big thing.
                </p>
                <div className="suggestion-grid">
                  {suggestions.map(({ icon: Icon, label, prompt }) => (
                    <button
                      className="suggestion-card"
                      key={label}
                      onClick={() => sendMessage(prompt)}
                      disabled={!apiReady || isStreaming}
                    >
                      <Icon size={16} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              <div className="message-list">
                {messages.map((message) => (
                  <article className="message-row" key={message.id}>
                    <div className={"message-avatar " + (message.role === "user" ? "user" : "")}>
                      {message.role === "user" ? <UserRound size={15} /> : <Sparkles size={15} />}
                    </div>
                    <div className="message-body">
                      <div className="message-author">{message.role === "user" ? "You" : "Max Power AI"}</div>
                      {message.pending && !message.content ? (
                        <div className="thinking-indicator"><LoaderCircle size={15} />{isGeneratingImage ? "Creating your image..." : "Thinking through it..."}</div>
                      ) : (
                        <div className="message-text">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                          {message.image_data && (
                            <div className="generated-image">
                              <img src={`data:${message.image_mime_type || "image/jpeg"};base64,${message.image_data}`} alt="AI-generated image" />
                              <a href={`data:${message.image_mime_type || "image/jpeg"};base64,${message.image_data}`} download={`max-power-ai-image-${message.id}.jpg`}>Download image</a>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}

            {streamError && <div className="error-banner">{streamError}</div>}
            {loadError && <div className="error-banner">{loadError}</div>}

            <div className="composer-wrap">
              <div className="composer">
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={handleInputChange}
                  onKeyDown={handleComposerKeyDown}
                  placeholder={imageMode ? "Describe the image to create..." : "Message Max Power AI."}
                  rows={1}
                  aria-label="Message"
                />
                <button
                  type="button"
                  className={`image-mode-button${imageMode ? " active" : ""}`}
                  onClick={() => setImageMode((value) => !value)}
                  disabled={isStreaming || isLoadingHistory}
                  aria-label={imageMode ? "Turn off image generation mode" : "Turn on image generation mode"}
                  aria-pressed={imageMode}
                  title={imageMode ? "Image generation mode is on" : "Generate an image"}
                >
                  <ImagePlus size={18} />
                </button>
                <button
                  type="button"
                  className={`mic-button${isListening ? " listening" : ""}`}
                  onClick={toggleVoiceInput}
                  disabled={isStreaming || isLoadingHistory}
                  aria-label={isListening ? "Stop voice input" : "Start voice input"}
                  aria-pressed={isListening}
                  title={isListening ? "Stop voice input" : "Voice input uses browser speech recognition"}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <button
                  className="send-button"
                  onClick={() => sendMessage()}
                  disabled={!apiReady || !input.trim() || isStreaming || isLoadingHistory}
                  aria-label={isStreaming ? "Generating response" : "Send message"}
                  title="Send message"
                >
                  {isStreaming ? <LoaderCircle size={17} className="animate-spin" /> : <ArrowUp size={18} />}
                </button>
              </div>
              <div className="composer-caption">AI can make mistakes. Dictation uses browser speech recognition.</div>
            </div>
          </div>
        </div>
        ) : (
          <WorkspacePanel
            section={activeSection}
            conversations={conversations}
            messages={messages}
            onSelectConversation={selectConversation}
            onStartPrompt={startPrompt}
          />
        )}
      </main>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        displayName={displayName}
        setDisplayName={setDisplayName}
        theme={theme}
        setTheme={setTheme}
        onClearHistory={clearAllConversations}
        onExportData={exportConversations}
      />
    </div>
  );
}

export default App;


