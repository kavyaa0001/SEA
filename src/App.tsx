import React, { useState, useEffect, useRef, useCallback } from "react";
import { 
  Mic, MicOff, Send, Trash2, Plus, MessageSquare, 
  Volume2, VolumeX, ChevronLeft, ChevronRight, Waves,
  PhoneOff, Phone
} from "lucide-react";
import { getZoyaResponse, getZoyaAudio, resetZoyaSession } from "./services/geminiService";
import { processCommand } from "./services/commandService";
import { LiveSessionManager } from "./services/liveService";
import Visualizer from "./components/Visualizer";
import { playPCM } from "./utils/audioUtils";
import { motion, AnimatePresence } from "motion/react";

type AppState = "idle" | "listening" | "processing" | "speaking";

interface ChatMessage {
  id: string;
  sender: "user" | "zoya";
  text: string;
  timestamp: number;
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
}

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

export default function App() {
  const [appState, setAppState] = useState<AppState>("idle");
  
  // Chat sessions
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    const saved = localStorage.getItem("sea_sessions");
    if (saved) {
      try { return JSON.parse(saved); } catch { return []; }
    }
    return [];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const saved = localStorage.getItem("sea_active_session");
    return saved || "";
  });
  
  const [isMuted, setIsMuted] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isVoiceMode, setIsVoiceMode] = useState(false); // Full voice mode overlay
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [showPermissionError, setShowPermissionError] = useState(false);
  const [voiceElapsed, setVoiceElapsed] = useState(0);

  const liveSessionRef = useRef<LiveSessionManager | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Get current session messages
  const currentSession = sessions.find(s => s.id === activeSessionId);
  const messages = currentSession?.messages || [];

  // Save sessions to localStorage
  useEffect(() => {
    localStorage.setItem("sea_sessions", JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    localStorage.setItem("sea_active_session", activeSessionId);
  }, [activeSessionId]);

  useEffect(() => {
    if (liveSessionRef.current) {
      liveSessionRef.current.isMuted = isMuted;
    }
  }, [isMuted]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, appState]);

  // Voice timer
  useEffect(() => {
    if (isVoiceMode && isSessionActive) {
      setVoiceElapsed(0);
      voiceTimerRef.current = setInterval(() => {
        setVoiceElapsed(prev => prev + 1);
      }, 1000);
    } else {
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      setVoiceElapsed(0);
    }
    return () => { if (voiceTimerRef.current) clearInterval(voiceTimerRef.current); };
  }, [isVoiceMode, isSessionActive]);

  const formatElapsed = (seconds: number) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const createNewSession = useCallback(() => {
    const newSession: ChatSession = {
      id: Date.now().toString(),
      title: "New Chat",
      messages: [],
      createdAt: Date.now(),
    };
    setSessions(prev => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
    resetZoyaSession();
    return newSession.id;
  }, []);

  const ensureSession = useCallback(() => {
    let sessionId = activeSessionId;
    if (!sessionId || !sessions.find(s => s.id === sessionId)) {
      sessionId = createNewSession();
    }
    return sessionId;
  }, [activeSessionId, sessions, createNewSession]);

  const addMessageToSession = useCallback((sessionId: string, sender: "user" | "zoya", text: string, updateTitle = false) => {
    const msg: ChatMessage = {
      id: Date.now().toString() + "-" + sender + "-" + Math.random().toString(36).substring(7),
      sender,
      text,
      timestamp: Date.now(),
    };
    setSessions(prev => prev.map(s => {
      if (s.id === sessionId) {
        const updated = { ...s, messages: [...s.messages, msg] };
        if (updateTitle && s.messages.length === 0) {
          updated.title = text.length > 30 ? text.substring(0, 30) + "..." : text;
        }
        return updated;
      }
      return s;
    }));
  }, []);

  // --- TEXT CHAT (type + get voice reply) ---
  const handleTextCommand = useCallback(async (finalTranscript: string) => {
    if (!finalTranscript.trim()) return;

    const sessionId = ensureSession();
    addMessageToSession(sessionId, "user", finalTranscript, true);

    setAppState("processing");

    const commandResult = processCommand(finalTranscript);
    const currentMsgs = sessions.find(s => s.id === sessionId)?.messages || [];

    if (commandResult.isBrowserAction) {
      addMessageToSession(sessionId, "zoya", commandResult.action);
      if (!isMuted) {
        setAppState("speaking");
        const audioBase64 = await getZoyaAudio(commandResult.action);
        if (audioBase64) await playPCM(audioBase64);
      }
      setAppState("idle");
      setTimeout(() => { if (commandResult.url) window.open(commandResult.url, "_blank"); }, 1500);
    } else {
      const responseText = await getZoyaResponse(finalTranscript, currentMsgs);
      addMessageToSession(sessionId, "zoya", responseText);
      if (!isMuted) {
        setAppState("speaking");
        const audioBase64 = await getZoyaAudio(responseText);
        if (audioBase64) await playPCM(audioBase64);
      }
      setAppState("idle");
    }
  }, [isMuted, ensureSession, addMessageToSession, sessions]);

  // --- VOICE MODE (full voice-to-voice) ---
  const startVoiceSession = async () => {
    const sessionId = ensureSession();

    try {
      setIsVoiceMode(true);
      setIsSessionActive(true);
      resetZoyaSession();
      
      const session = new LiveSessionManager();
      session.isMuted = isMuted;
      liveSessionRef.current = session;
      
      session.onStateChange = (state) => setAppState(state);
      
      session.onMessage = (sender, text) => {
        addMessageToSession(sessionId, sender, text);
      };
      
      session.onCommand = (url) => {
        setTimeout(() => window.open(url, "_blank"), 1000);
      };

      await session.start();
    } catch (e) {
      console.error("Failed to start voice session", e);
      setShowPermissionError(true);
      setIsVoiceMode(false);
      setIsSessionActive(false);
      setAppState("idle");
    }
  };

  const stopVoiceSession = () => {
    setIsSessionActive(false);
    setIsVoiceMode(false);
    if (liveSessionRef.current) {
      liveSessionRef.current.stop();
      liveSessionRef.current = null;
    }
    setAppState("idle");
    resetZoyaSession();
  };

  useEffect(() => {
    return () => { if (liveSessionRef.current) liveSessionRef.current.stop(); };
  }, []);

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    handleTextCommand(textInput);
    setTextInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleTextSubmit(e);
    }
  };

  const deleteSession = (id: string) => {
    setSessions(prev => prev.filter(s => s.id !== id));
    if (activeSessionId === id) setActiveSessionId("");
  };

  const formatTime = (ts: number) => {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="h-[100dvh] w-screen flex bg-[#0a0e1a] overflow-hidden">
      
      {/* Permission Error Toast */}
      <AnimatePresence>
        {showPermissionError && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] bg-red-500/20 border border-red-500/50 text-red-300 px-6 py-3 rounded-xl backdrop-blur-md text-sm flex items-center gap-2"
          >
            <MicOff size={16} />
            Microphone blocked or API Key missing. Please check Vercel environment variables or browser mic access!
            <button onClick={() => setShowPermissionError(false)} className="ml-2 text-red-400 hover:text-red-300">✕</button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ============ VOICE MODE FULL-SCREEN OVERLAY ============ */}
      <AnimatePresence>
        {isVoiceMode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#060a14]"
          >
            {/* Ambient background glow */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <motion.div
                animate={{
                  scale: [1, 1.2, 1],
                  opacity: [0.1, 0.2, 0.1],
                }}
                transition={{ duration: 4, repeat: Infinity }}
                className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full"
                style={{
                  background: appState === "speaking" 
                    ? "radial-gradient(circle, rgba(20,184,166,0.3), transparent 70%)"
                    : appState === "listening"
                    ? "radial-gradient(circle, rgba(139,92,246,0.3), transparent 70%)"
                    : "radial-gradient(circle, rgba(13,148,136,0.2), transparent 70%)"
                }}
              />
            </div>

            {/* Timer */}
            <div className="absolute top-8 left-1/2 -translate-x-1/2 text-gray-500 text-sm font-mono tracking-widest">
              {formatElapsed(voiceElapsed)}
            </div>

            {/* Visualizer Orb */}
            <div className="relative z-10">
              <Visualizer state={appState} />
            </div>

            {/* End Call Button */}
            <motion.button
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              onClick={stopVoiceSession}
              className="mt-12 flex items-center gap-3 px-8 py-4 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 hover:bg-red-500/30 hover:text-red-300 transition-all text-sm font-medium"
            >
              <PhoneOff size={20} />
              End Voice Session
            </motion.button>

            {/* Mute toggle */}
            <button
              onClick={() => setIsMuted(!isMuted)}
              className="absolute bottom-8 right-8 p-3 rounded-full bg-white/5 border border-white/10 text-gray-400 hover:text-white hover:bg-white/10 transition-all"
            >
              {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ============ SIDEBAR ============ */}
      <AnimatePresence mode="wait">
        {sidebarOpen && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 280, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="h-full bg-[#111827] border-r border-[#1e293b] flex flex-col overflow-hidden shrink-0"
          >
            {/* Sidebar Header */}
            <div className="p-4 border-b border-[#1e293b]">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 to-cyan-600 flex items-center justify-center font-bold text-sm shadow-lg shadow-teal-500/20">
                  S
                </div>
                <div>
                  <h1 className="text-base font-semibold tracking-wide">SEA</h1>
                  <p className="text-[10px] text-[#64748b] uppercase tracking-widest">AI Assistant</p>
                </div>
              </div>
              <button
                onClick={() => { createNewSession(); }}
                className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500/10 border border-teal-500/20 text-teal-400 hover:bg-teal-500/20 transition-all text-sm font-medium"
              >
                <Plus size={16} />
                New Chat
              </button>
            </div>

            {/* Chat List */}
            <div className="flex-1 overflow-y-auto p-2">
              {sessions.length === 0 && (
                <div className="text-center text-[#64748b] text-xs py-8">No chats yet</div>
              )}
              {sessions.map(session => (
                <button
                  key={session.id}
                  onClick={() => { setActiveSessionId(session.id); resetZoyaSession(); }}
                  className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg mb-1 transition-all group text-sm ${
                    activeSessionId === session.id
                      ? "bg-[#1e293b] text-white"
                      : "text-[#94a3b8] hover:bg-[#1a2332] hover:text-white"
                  }`}
                >
                  <MessageSquare size={14} className="shrink-0 opacity-50" />
                  <span className="truncate flex-1">{session.title}</span>
                  <Trash2
                    size={14}
                    className="shrink-0 opacity-0 group-hover:opacity-50 hover:!opacity-100 hover:text-red-400 transition-all"
                    onClick={(e) => { e.stopPropagation(); deleteSession(session.id); }}
                  />
                </button>
              ))}
            </div>

            {/* Sidebar Footer */}
            <div className="p-3 border-t border-[#1e293b]">
              <button
                onClick={() => setIsMuted(!isMuted)}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#94a3b8] hover:bg-[#1a2332] hover:text-white transition-all text-sm"
              >
                {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                <span>{isMuted ? "Unmute Audio" : "Mute Audio"}</span>
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* ============ MAIN CONTENT ============ */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        
        {/* Top Bar */}
        <header className="h-14 shrink-0 flex items-center px-4 border-b border-[#1e293b] bg-[#0d1117]">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-lg hover:bg-[#1e293b] transition-colors text-[#94a3b8] mr-3"
          >
            {sidebarOpen ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
          </button>
          
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
            <span className="text-sm text-[#94a3b8] font-medium">Chat with SEA</span>
          </div>
        </header>

        {/* Chat Area */}
        <div className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            /* Empty State */
            <div className="h-full flex flex-col items-center justify-center px-4">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-center max-w-lg"
              >
                {/* SEA Logo */}
                <div className="relative mx-auto mb-8 w-24 h-24">
                  <div className="absolute inset-0 rounded-full bg-gradient-to-br from-teal-500/20 to-cyan-500/20 animate-pulse" />
                  <div className="absolute inset-2 rounded-full bg-gradient-to-br from-teal-500/30 to-cyan-600/30 backdrop-blur-sm border border-teal-500/30" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Waves size={36} className="text-teal-400" />
                  </div>
                </div>
                
                <h2 className="text-2xl font-semibold text-white mb-2">Hey, I'm SEA</h2>
                <p className="text-[#64748b] text-sm mb-8 leading-relaxed">
                  Type a message to chat, or start a voice session for real-time conversation.
                </p>

                {/* Two mode cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8 max-w-md mx-auto">
                  <div className="flex flex-col items-center gap-3 p-5 rounded-2xl bg-[#111827] border border-[#1e293b]">
                    <div className="w-12 h-12 rounded-full bg-teal-500/10 border border-teal-500/20 flex items-center justify-center">
                      <MessageSquare size={22} className="text-teal-400" />
                    </div>
                    <div className="text-center">
                      <p className="text-sm font-medium text-white">Chat Mode</p>
                      <p className="text-xs text-[#64748b] mt-1">Type message → get text + voice reply</p>
                    </div>
                  </div>
                  <button 
                    onClick={startVoiceSession}
                    className="flex flex-col items-center gap-3 p-5 rounded-2xl bg-violet-500/5 border border-violet-500/20 hover:bg-violet-500/10 hover:border-violet-500/40 transition-all group cursor-pointer"
                  >
                    <div className="w-12 h-12 rounded-full bg-violet-500/10 border border-violet-500/20 flex items-center justify-center group-hover:scale-110 transition-transform">
                      <Phone size={22} className="text-violet-400" />
                    </div>
                    <div className="text-center">
                      <p className="text-sm font-medium text-white">Voice Mode</p>
                      <p className="text-xs text-[#64748b] mt-1">Speak ↔ SEA speaks back live</p>
                    </div>
                  </button>
                </div>

                {/* Quick actions */}
                <div className="grid grid-cols-2 gap-3 max-w-md mx-auto">
                  {[
                    { icon: "💬", text: "Tell me about yourself" },
                    { icon: "🎵", text: "Play a song on YouTube" },
                    { icon: "🌐", text: "Open a website" },
                    { icon: "🤔", text: "Help me think" },
                  ].map((item, i) => (
                    <button
                      key={i}
                      onClick={() => setTextInput(item.text)}
                      className="flex items-center gap-2 px-4 py-3 rounded-xl bg-[#111827] border border-[#1e293b] hover:border-teal-500/30 hover:bg-[#1a2332] transition-all text-sm text-[#94a3b8] hover:text-white text-left"
                    >
                      <span>{item.icon}</span>
                      <span className="truncate">{item.text}</span>
                    </button>
                  ))}
                </div>
              </motion.div>
            </div>
          ) : (
            /* Messages */
            <div className="max-w-3xl mx-auto px-4 py-6 space-y-1">
              {messages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex gap-3 py-3 ${msg.sender === "user" ? "flex-row-reverse" : ""}`}
                >
                  {/* Avatar */}
                  <div className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold ${
                    msg.sender === "user"
                      ? "bg-violet-500/20 text-violet-300"
                      : "bg-gradient-to-br from-teal-500 to-cyan-600 text-white"
                  }`}>
                    {msg.sender === "user" ? "U" : "S"}
                  </div>

                  {/* Message */}
                  <div className={`max-w-[75%] min-w-0 ${msg.sender === "user" ? "text-right" : ""}`}>
                    <div className={`inline-block px-4 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.sender === "user"
                        ? "bg-teal-600 text-white rounded-tr-md"
                        : "bg-[#1e293b] text-[#e2e8f0] rounded-tl-md border border-[#334155]"
                    }`}>
                      {msg.text}
                    </div>
                    <div className={`text-[10px] text-[#475569] mt-1 ${msg.sender === "user" ? "text-right" : ""}`}>
                      {msg.sender === "user" ? "You" : "SEA"} · {formatTime(msg.timestamp)}
                    </div>
                  </div>
                </motion.div>
              ))}

              {/* Typing Indicator */}
              {appState === "processing" && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex gap-3 py-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-cyan-600 flex items-center justify-center text-xs font-bold text-white shrink-0">S</div>
                  <div className="bg-[#1e293b] border border-[#334155] rounded-2xl rounded-tl-md px-4 py-3 flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-teal-400 typing-dot" />
                    <div className="w-2 h-2 rounded-full bg-teal-400 typing-dot" />
                    <div className="w-2 h-2 rounded-full bg-teal-400 typing-dot" />
                  </div>
                </motion.div>
              )}

              {/* Speaking indicator in chat */}
              {appState === "speaking" && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex gap-3 py-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-cyan-600 flex items-center justify-center text-xs font-bold text-white shrink-0">S</div>
                  <div className="bg-[#1e293b] border border-teal-500/30 rounded-2xl rounded-tl-md px-4 py-3 flex items-center gap-2">
                    <div className="flex items-center gap-0.5">
                      {[...Array(4)].map((_, i) => (
                        <motion.div
                          key={i}
                          animate={{ height: [3, 12, 3] }}
                          transition={{ duration: 0.4, repeat: Infinity, delay: i * 0.08 }}
                          className="w-1 bg-teal-400 rounded-full"
                        />
                      ))}
                    </div>
                    <span className="text-xs text-teal-400">Speaking...</span>
                  </div>
                </motion.div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* ============ INPUT AREA ============ */}
        <div className="shrink-0 border-t border-[#1e293b] bg-[#0d1117] p-4">
          <form 
            onSubmit={handleTextSubmit}
            className="max-w-3xl mx-auto flex items-end gap-3"
          >
            {/* Text Input */}
            <div className="flex-1 relative">
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type a message..."
                rows={1}
                className="w-full px-4 py-3 bg-[#111827] border border-[#1e293b] rounded-xl text-white text-sm placeholder:text-[#475569] focus:outline-none focus:border-teal-500/50 focus:ring-1 focus:ring-teal-500/20 resize-none transition-all"
                style={{ maxHeight: '120px' }}
              />
            </div>

            {/* Voice Mode Button */}
            <button
              type="button"
              onClick={startVoiceSession}
              className="shrink-0 w-11 h-11 rounded-xl flex items-center justify-center bg-violet-500/15 text-violet-400 border border-violet-500/30 hover:bg-violet-500/25 hover:text-violet-300 transition-all"
              title="Start Voice Mode"
            >
              <Mic size={18} />
            </button>

            {/* Send Button */}
            <button
              type="submit"
              disabled={!textInput.trim() || appState === "processing"}
              className="shrink-0 w-11 h-11 rounded-xl bg-teal-600 text-white flex items-center justify-center hover:bg-teal-500 disabled:opacity-30 disabled:hover:bg-teal-600 transition-all"
            >
              <Send size={18} />
            </button>
          </form>
          <p className="text-center text-[10px] text-[#334155] mt-2 max-w-3xl mx-auto">
            🎤 Purple mic = Voice Mode (speak ↔ live reply) &nbsp;|&nbsp; ✉️ Green send = Chat Mode (type → text + voice reply)
          </p>
        </div>
      </div>
    </div>
  );
}
