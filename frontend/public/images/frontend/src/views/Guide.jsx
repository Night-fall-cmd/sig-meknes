import { useEffect, useMemo, useRef } from "react";
import { mentionedPlaces, metaOf } from "../lib/places.js";
import { parseBlocks } from "../lib/text.js";
import { useVoice } from "../hooks/useVoice.js";
import { useApp } from "../context.js";
import { Button, Icon, IconButton } from "../components/UI.jsx";
import "./views.css";

const STARTERS = [
  "Que voir près de Bab Mansour ?",
  "Où découvrir l’artisanat local ?",
  "Une balade en famille ?",
  "Où manger dans la médina ?",
  "Comment aller à Volubilis ?",
];

const Inline = ({ tokens }) =>
  tokens.map((t, i) =>
    t.t === "b" ? <strong key={i}>{t.v}</strong> : t.t === "i" ? <em key={i}>{t.v}</em> : t.t === "code" ? <code key={i}>{t.v}</code> : t.v,
  );

function Markdown({ text }) {
  return parseBlocks(text).map((b, i) => {
    if (b.type === "ul" || b.type === "ol") {
      const List = b.type;
      return (
        <List key={i}>
          {b.items.map((tokens, j) => (
            <li key={j}>
              <Inline tokens={tokens} />
            </li>
          ))}
        </List>
      );
    }
    if (b.type === "h")
      return (
        <p key={i}>
          <strong>
            <Inline tokens={b.items[0]} />
          </strong>
        </p>
      );
    return (
      <p key={i}>
        {b.items.map((tokens, j) => (
          <span key={j}>
            {j ? <br /> : null}
            <Inline tokens={tokens} />
          </span>
        ))}
      </p>
    );
  });
}

function Message({ message, places, onOpen }) {
  const mentions = useMemo(
    () => (message.role === "assistant" ? mentionedPlaces(message.content, places) : []),
    [message, places],
  );
  return (
    <div className={`msg msg--${message.role}`}>
      <div className="msg__bubble">
        {message.role === "assistant" ? <Markdown text={message.content} /> : <p>{message.content}</p>}
      </div>
      {mentions.length ? (
        <ul className="msg__places" aria-label="Lieux cités">
          {mentions.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p)}>
                <Icon name={metaOf(p.category).icon} size={14} strokeWidth={2.2} />
                {p.name.replace(/\s*\(.*\)/, "")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function Guide() {
  const a = useApp();
  const { chat } = a;
  const end = useRef(null);
  const input = useRef(null);
  const voice = useVoice((text) => chat.setDraft(text));

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    end.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [chat.messages.length, chat.busy, chat.error]);

  // Arriving from a place page with a prefilled question: put the cursor in the box.
  useEffect(() => {
    if (chat.draft) input.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="view view--chat">
      <header className="view__head">
        <div>
          <h1>Guide IA</h1>
          <p className="view__sub">Meknès, racontée pour vous.</p>
        </div>
        {chat.messages.length ? (
          <Button variant="ghost" icon="refresh" onClick={chat.reset}>
            Nouvelle conversation
          </Button>
        ) : null}
      </header>

      <div className="chat" role="log" aria-live="polite" aria-label="Conversation avec le guide">
        {chat.messages.length ? (
          chat.messages.map((m, i) => <Message key={i} message={m} places={a.places} onOpen={a.openPlace} />)
        ) : (
          <div className="chat__empty">
            <p>Idées de visites, contexte historique, où manger : posez votre question, ou partez d’une suggestion.</p>
            <ul className="starters">
              {STARTERS.map((q) => (
                <li key={q}>
                  <button type="button" onClick={() => chat.send(q)}>
                    {q}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {chat.busy ? (
          <div className="msg msg--assistant" role="status">
            <div className="msg__bubble typing" aria-label="Le guide prépare sa réponse">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : null}
        {chat.error ? (
          <div className="summary summary--error" role="alert">
            <p>{chat.error}</p>
            <Button variant="secondary" icon="refresh" onClick={chat.retry}>
              Réessayer
            </Button>
          </div>
        ) : null}
        <div ref={end} className="chat__end" />
      </div>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          chat.send();
        }}
      >
        <label className="sr-only" htmlFor="guide-question">
          Votre question au guide
        </label>
        <input
          id="guide-question"
          ref={input}
          name="question"
          autoComplete="off"
          placeholder="Posez votre question sur Meknès…"
          maxLength={1000}
          value={chat.draft}
          onChange={(e) => chat.setDraft(e.target.value)}
          onFocus={a.expandSheet}
        />
        {voice.supported ? (
          <IconButton name="mic" label={voice.listening ? "Arrêter la dictée" : "Dicter ma question"} active={voice.listening} aria-pressed={voice.listening} onClick={voice.start} />
        ) : null}
        <IconButton name="send" label="Envoyer la question" type="submit" disabled={chat.busy || !chat.draft.trim()} className="icon-btn--send" />
      </form>
      {voice.message ? (
        <p className="hint" role="status">
          {voice.message}
        </p>
      ) : null}
      <p className="disclaimer">Le guide peut se tromper : vérifiez horaires et tarifs sur place.</p>
    </div>
  );
}
