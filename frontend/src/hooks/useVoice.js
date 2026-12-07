import { useCallback, useEffect, useRef, useState } from "react";

const Speech = typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition;

// Web Speech API (French). `supported` is false on Firefox: callers hide the mic instead of failing on click.
export function useVoice(onResult) {
  const [message, setMessage] = useState("");
  const [listening, setListening] = useState(false);
  const ref = useRef(null);
  const handler = useRef(onResult);
  useEffect(() => {
    handler.current = onResult;
  });
  useEffect(
    () => () => {
      const r = ref.current;
      if (r) {
        r.onend = r.onerror = r.onresult = null;
        r.abort();
      }
    },
    [],
  );
  const start = useCallback(() => {
    if (!Speech) return;
    if (ref.current && listening) {
      ref.current.stop();
      return;
    }
    const r = new Speech();
    ref.current = r;
    r.lang = "fr-FR";
    r.onstart = () => {
      setListening(true);
      setMessage("Je vous écoute…");
    };
    r.onresult = (e) => {
      handler.current(e.results?.[0]?.[0]?.transcript || "");
      setMessage("");
    };
    r.onerror = (e) =>
      setMessage(
        e.error === "not-allowed"
          ? "Autorisez le microphone dans votre navigateur, ou écrivez votre recherche."
          : "Je n’ai rien entendu. Réessayez ou écrivez votre recherche.",
      );
    r.onend = () => setListening(false);
    try {
      r.start();
    } catch {
      setMessage("Le microphone est indisponible.");
    }
  }, [listening]);
  return { start, message, listening, supported: Boolean(Speech) };
}
