import { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import type { JournalDetail } from "../types";
import MarkdownView from "../components/MarkdownView";

export default function JournalView() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const cameFromAdmin = location.state?.from === "admin";
  const [journal, setJournal] = useState<JournalDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<JournalDetail>(`/api/v1/journals/${id}`)
      .then(setJournal)
      .catch((err) => setError(err.message));
  }, [id]);

  async function handleDelete() {
    if (!confirm("Delete this journal entry?")) return;
    try {
      await api(`/api/v1/journals/${id}`, { method: "DELETE" });
      navigate(cameFromAdmin ? "/admin" : "/");
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    }
  }

  if (error) return <p className="text-red-600">{error}</p>;
  if (!journal) return <p className="text-gray-500">Loading...</p>;

  const isOwner = user?.userId === journal.path.split("/")[0];
  const canEdit = isOwner || user?.isAdmin;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
      {/* WHY min-w-0: a grid item defaults to min-width:auto, so a wide code
          block refuses to shrink below its intrinsic width and stretches this
          column -- taking the page's horizontal scrollbar with it. */}
      <div className="min-w-0">
        <MarkdownView content={journal.content} />
      </div>

      <aside className="space-y-4">
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-gray-900">Details</h2>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-gray-500">Project</dt>
              <dd className="font-medium">{journal.path.split("/")[1]}</dd>
            </div>
            <div>
              <dt className="text-gray-500">Author</dt>
              <dd>{journal.creator}</dd>
            </div>
            <div>
              <dt className="text-gray-500">Version</dt>
              <dd>{journal.version}</dd>
            </div>
            <div>
              <dt className="text-gray-500">Created</dt>
              <dd>{new Date(journal.createdAt).toLocaleDateString()}</dd>
            </div>
            <div>
              <dt className="text-gray-500">Updated</dt>
              <dd>{new Date(journal.updatedAt).toLocaleDateString()}</dd>
            </div>
            {journal.tags.length > 0 && (
              <div>
                <dt className="text-gray-500">Tags</dt>
                <dd className="flex flex-wrap gap-1 pt-1">
                  {journal.tags.map((t) => (
                    <span key={t} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs">{t}</span>
                  ))}
                </dd>
              </div>
            )}
            {journal.sections.length > 1 && (
              <div>
                <dt className="text-gray-500">Sections</dt>
                <dd>
                  <ul className="mt-1 space-y-0.5">
                    {journal.sections.map((s) => (
                      <li key={s.index} className="text-xs text-gray-600" style={{ paddingLeft: `${(s.level - 1) * 0.75}rem` }}>
                        {s.heading}
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        </div>

        {canEdit && (
          <div className="flex gap-2">
            <Link
              to={`/journals/${journal.id}/edit`}
              className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-center text-sm hover:bg-gray-50"
            >
              Edit
            </Link>
            <button
              onClick={handleDelete}
              className="flex-1 rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50"
            >
              Delete
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
