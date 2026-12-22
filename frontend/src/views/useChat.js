import { useCallback, useRef, useState } from "react";
import { askGuide } from "../lib/api.js";

const toIds = (ids) => ids.map(Number).filter(Number.isInteger);

// Conversation lives in App (not in the view) so switching tabs never loses it.
// `currentStopIds` = étapes de l'onglet Itinéraire. Le guide s'en sert pour les demandes du type
// « ajoute un restaurant », sauf si un parcours a déjà été proposé dans la conversation : c'est alors lui qui sert.
export function useChat(currentStopIds = []) {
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
        const lastRoute = [...history].reverse().find((m) => m.route)?.route;
        const context = toIds(lastRoute ? lastRoute.stopIds : currentStopIds);
        const { answer, route } = await askGuide(question, history, c.signal, context);
        if (c.signal.aborted) return;
        setMessages((m) => [...m, { role: "assistant", content: answer, route }]);
        setStatus({ busy: false, error: "" });
      } catch (e) {
        if (c.signal.aborted) return;
        setStatus({ busy: false, error: e?.message || "Le guide ne répond pas." });
      }
    },
    [draft, messages, status.busy, currentStopIds],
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
