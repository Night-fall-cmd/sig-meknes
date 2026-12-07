import { useCallback, useRef, useState } from "react";
import { askGuide } from "../lib/api.js";

// Conversation lives in App (not in the view) so switching tabs never loses it.
export function useChat() {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState({ busy: false, error: "" });
  const controller = useRef(null);

  const send = useCallback(
    async (text, { retry = false } = {}) => {
      const question = (text ?? draft).trim();
      if (!question || status.busy) return;
      const history = retry ? messages.slice(0, -1) : messages;
      if (!retry) setMessages((m) => [...m, { role: "user", content: question }]);
      setDraft("");
      setStatus({ busy: true, error: "" });
      const c = new AbortController();
      controller.current = c;
      try {
        const answer = await askGuide(question, history, c.signal);
        if (c.signal.aborted) return;
        setMessages((m) => [...m, { role: "assistant", content: answer }]);
        setStatus({ busy: false, error: "" });
      } catch (e) {
        if (c.signal.aborted) return;
        setStatus({ busy: false, error: e?.message || "Le guide ne répond pas." });
      }
    },
    [draft, messages, status.busy],
  );

  const retry = useCallback(() => {
    const last = [...messages].reverse().find((m) => m.role === "user");
    if (last) send(last.content, { retry: true });
  }, [messages, send]);

  const reset = useCallback(() => {
    controller.current?.abort();
    setMessages([]);
    setDraft("");
    setStatus({ busy: false, error: "" });
  }, []);

  return { messages, draft, setDraft, busy: status.busy, error: status.error, send, retry, reset };
}
