import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  Bot,
  ChevronDown,
  CircleHelp,
  Code2,
  Lightbulb,
  LoaderCircle,
  MessageSquare,
  PanelLeft,
  Plus,
  Sparkles,
  Trash2,
  UserRound,
  X,
  Zap,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api";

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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [streamError, setStreamError] = useState("");
  const textareaRef = useRef(null);
  const scrollRef = useRef(null);
  const skipNextLoadRef = useRef(null);
  const sendLockRef = useRef(false);

  useEffect(() => {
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
  }, []);

  useEffect(() => {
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
        if (!cancelled) setLoadError(error.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHistory(false);
      });
    return () => { cancelled = true; };
  }, [activeConversationId]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isLoadingHistory]);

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
    setActiveConversationId(null);
    setMessages([]);
    setInput("");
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
    if (!text || sendLockRef.current || isLoadingHistory) return;
    sendLockRef.current = true;
    setIsStreaming(true);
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

      const response = await fetch(API_BASE + "/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "1" },
        body: JSON.stringify({ conversation_id: conversationId, message: text }),
      });
      if (!response.ok) {
        let message = "The message could not be sent.";
        try {
          const body = await response.json();
          message = body.detail || message;
        } catch {
          // Use the fallback for a non-JSON error response.
        }
        throw new Error(message);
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
                content: item.content || "I couldn't complete that response. Please check that Ollama is running and try again.",
              }
            : item,
        ));
      }
    } finally {
      sendLockRef.current = false;
      setIsStreaming(false);
      if (textareaRef.current) textareaRef.current.focus();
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
    setLoadError("");
    setStreamError("");
    setActiveConversationId(id);
    setSidebarOpen(false);
  }

  const activeConversation = conversations.find((item) => item.id === activeConversationId);

  return (
    <div className="app-shell">
      <button
        className={"mobile-backdrop " + (sidebarOpen ? "visible" : "")}
        aria-label="Close navigation"
        onClick={() => setSidebarOpen(false)}
      />
      <aside className={"sidebar " + (sidebarOpen ? "open" : "")}>
        <div className="brand-row">
          <div className="brand-mark"><Zap size={19} fill="currentColor" /></div>
          <div className="flex-1">
            <div className="brand-name">Max Power AI</div>
            <div className="brand-caption">Your local AI workspace</div>
          </div>
          <button className="icon-button md:hidden" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar">
            <X size={17} />
          </button>
        </div>

        <button className="new-chat-button" onClick={startNewChat}>
          <Plus size={17} />
          <span>New chat</span>
          <span className="shortcut">⌘ K</span>
        </button>

        <div className="history-heading"><span>Your chats</span><ChevronDown size={13} /></div>
        <div className="conversation-list">
          {conversations.length === 0 ? (
            <div className="empty-history">Your conversations will appear here.</div>
          ) : conversations.map((conversation) => (
            <div
              className={"conversation-row " + (activeConversationId === conversation.id ? "active" : "")}
              key={conversation.id}
            >
              <button
                className="conversation-select"
                onClick={() => selectConversation(conversation.id)}
                title={conversation.title}
                disabled={isStreaming}
              >
                <MessageSquare size={15} />
                <span>{conversation.title}</span>
              </button>
              <button
                className="delete-conversation"
                onClick={() => removeConversation(conversation.id)}
                aria-label={"Delete " + conversation.title}
                title="Delete conversation"
                disabled={isStreaming}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <div className="local-badge"><Bot size={16} /></div>
          <div>
            <div className="footer-label">Private by design</div>
            <div className="footer-sub">Powered by your local model</div>
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button" onClick={() => setSidebarOpen(true)} aria-label="Open navigation">
              <PanelLeft size={18} />
            </button>
            <span className="top-title">{activeConversation?.title || "New conversation"}</span>
          </div>
          <div className="topbar-right">
            <div className="model-pill"><span className="status-dot" />Qwen2.5 <span className="hidden sm:inline">· Local</span></div>
          </div>
        </header>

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
                      disabled={isStreaming}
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
                        <div className="thinking-indicator"><LoaderCircle size={15} />Thinking through it…</div>
                      ) : (
                        <div className="message-text">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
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
                  placeholder="Message Max Power AI…"
                  rows={1}
                  aria-label="Message"
                />
                <button
                  className="send-button"
                  onClick={() => sendMessage()}
                  disabled={!input.trim() || isStreaming || isLoadingHistory}
                  aria-label={isStreaming ? "Generating response" : "Send message"}
                  title="Send message"
                >
                  {isStreaming ? <LoaderCircle size={17} className="animate-spin" /> : <ArrowUp size={18} />}
                </button>
              </div>
              <div className="composer-caption">AI can make mistakes. Your conversations are stored locally.</div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;


