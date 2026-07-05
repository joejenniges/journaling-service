import { Link } from "react-router-dom";
import type { SearchResult } from "../types";

export default function JournalCard({ journal, showCreator, linkState }: { journal: SearchResult; showCreator?: boolean; linkState?: Record<string, string> }) {
  const date = new Date(journal.updatedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return (
    <Link
      to={`/journals/${journal.id}`}
      state={linkState}
      className="block rounded-lg border border-gray-200 bg-white p-4 transition hover:border-gray-300 hover:shadow-sm"
    >
      <div className="mb-1 flex items-start justify-between gap-2">
        <h3 className="text-base font-medium text-gray-900">{journal.title}</h3>
        <span className="shrink-0 text-xs text-gray-400">{date}</span>
      </div>
      <p className="mb-2 line-clamp-2 text-sm text-gray-600">{journal.summary}</p>
      <div className="flex flex-wrap items-center gap-2">
        {showCreator && (
          <span className="text-xs text-gray-500">{journal.creator}</span>
        )}
        {journal.tags.map((tag) => (
          <span key={tag} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
            {tag}
          </span>
        ))}
        <span className="text-xs text-gray-400">{journal.path.split("/")[1]}</span>
      </div>
    </Link>
  );
}
