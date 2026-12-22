import { useEffect, useMemo, useRef } from "react";
import { mentionedPlaces, metaOf } from "../lib/places.js";
import { parseBlocks } from "../lib/text.js";
import { useVoice } from "../hooks/useVoice.js";
import { useApp } from "../context.js";
import { Button, Icon, IconButton } from "../components/UI.jsx";
import "./views.css";

const STARTERS = [
  "Que voir près de Bab Mansour ?",
  "Compose-moi un parcours de 3 h dans la médina",
  "Une journée à Meknès avec déjeuner",
  "Une balade en famille ?",
  "Où découvrir l’artisanat local ?",
  "Comment aller à Volubilis ?",
];

const short = (name) => name.replace(/\s*\(.*\)/, "");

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

// Parcours proposé par le guide : liste des étapes dans l'ordre + bouton qui le charge dans l'onglet
// Itinéraire (étapes numérotées et tracé sur la carte, calculés par l'application comme pour un parcours manuel).
function RouteCard({ route, byId, onDraw, onOpen }) {
  const stops = route.stopIds.flatMap((id) => byId.get(id) ?? []);
  if (stops.length < 2) return null;
  return (
    <section className="route-card" aria-label={`Parcours proposé : ${route.title}`}>
      <header className="route-card__head">
        <Icon name="route" size={18} />
        <strong>{route.title}</strong>
        <small>{stops.length} étapes</small>
      </header>
      <ol className="route-card__stops">
        {stops.map((p, i) => (
          <li key={p.id}>
            <span className="route-card__num" aria-hidden="true">
              {i + 1}
            </span>
            <button type="button" className="link" onClick={() => onOpen(p)}>
              {short(p.name)}
            </button>
          </li>
        ))}
      </ol>
      <Button icon="route" onClick={() => onDraw(stops, route.title, route.mode)}>
        Tracer sur la carte
      </Button>
    </section>
  );
}

function Message({ message, places, byId, onOpen, onDraw }) {
  // Un parcours affiche déjà ses étapes : pas besoin des pastilles « lieux cités » en plus.
  const mentions = useMemo(
    () => (message.role === "assistant" && !message.route ? mentionedPlaces(message.content, places) : []),
    [message, places],
  );
  return (
    <div className={`msg msg--${message.role}`}>
      <div className="msg__bubble">
        {message.role === "assistant" ? <Markdown text={message.content} /> : <p>{message.content}</p>}
      </div>
      {message.route ? <RouteCard route={message.route} byId={byId} onDraw={onDraw} onOpen={onOpen} /> : null}
      {mentions.length ? (
        <ul className="msg__places" aria-label="Lieux cités">
          {mentions.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p)}>
                <Icon name={metaOf(p.category).icon} size={14} strokeWidth={2.2} />
                {short(p.name)}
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

  // Charge les étapes dans l'itinéraire puis ouvre l'onglet : le tracé apparaît sur la carte.
  const drawRoute = (stops, title, mode) => {
    a.loadPreset(stops, title, mode);
    a.navigate("route");
  };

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
          chat.messages.map((m, i) => (
            <Message key={i} message={m} places={a.places} byId={a.byId} onOpen={a.openPlace} onDraw={drawRoute} />
          ))
        ) : (
          <div className="chat__empty">
            <p>Idées de visites, contexte historique, où manger, ou un parcours sur mesure : posez votre question, ou partez d’une suggestion.</p>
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
