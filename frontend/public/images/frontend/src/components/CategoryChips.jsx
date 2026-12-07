import { ALL, categories, metaOf } from "../lib/places.js";
import { useApp } from "../context.js";
import { Chip } from "./UI.jsx";

export default function CategoryChips() {
  const a = useApp();
  return (
    <div className="chips" role="group" aria-label="Filtrer par catégorie">
      {categories.map((c) => (
        <Chip
          key={c}
          active={a.category === c}
          icon={c === ALL ? undefined : metaOf(c).icon}
          count={a.counts[c]}
          onClick={() => a.chooseCategory(c)}
        >
          {c === ALL ? "Tout" : c}
        </Chip>
      ))}
    </div>
  );
}
