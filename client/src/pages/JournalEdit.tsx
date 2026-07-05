import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import type { JournalDetail, JournalInput } from "../types";

const FILENAME_RE = /^\d{4}-\d{2}-\d{2}-\d{2}-.+\.md$/;
const PROJECT_RE = /^[a-z0-9][a-z0-9-]*$/;

export default function JournalEdit() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = Boolean(id);

  const [form, setForm] = useState<JournalInput>({
    project: "",
    filename: "",
    content: "",
    summary: "",
    tags: [],
    title: "",
  });
  const [tagsInput, setTagsInput] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Load existing journal for editing
  useEffect(() => {
    if (!id) return;
    api<JournalDetail>(`/api/v1/journals/${id}`)
      .then((j) => {
        setForm({
          project: j.path.split("/")[1],
          filename: j.path.split("/")[2],
          content: j.content,
          summary: j.summary,
          tags: j.tags,
          title: j.title,
        });
        setTagsInput(j.tags.join(", "));
      })
      .catch((err) => setError(err.message));
  }, [id]);

  function update(field: keyof JournalInput, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!PROJECT_RE.test(form.project)) {
      setError("Project must be lowercase alphanumeric with hyphens");
      return;
    }
    if (!FILENAME_RE.test(form.filename)) {
      setError("Filename must match YYYY-MM-DD-NN-topic.md format");
      return;
    }

    const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
    const body: JournalInput = { ...form, tags };
    if (!body.title) delete body.title;

    setSaving(true);
    try {
      let result: JournalDetail;
      if (isEdit) {
        result = await api<JournalDetail>(`/api/v1/journals/${id}`, { method: "PUT", body });
      } else {
        result = await api<JournalDetail>("/api/v1/journals", { body });
      }
      navigate(`/journals/${result.id}`);
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError("An error occurred");
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-4 text-xl font-semibold">{isEdit ? "Edit Journal" : "New Journal"}</h1>

      {error && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</p>}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Project</label>
            <input
              type="text"
              value={form.project}
              onChange={(e) => update("project", e.target.value)}
              placeholder="my-project"
              required
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Filename</label>
            <input
              type="text"
              value={form.filename}
              onChange={(e) => update("filename", e.target.value)}
              placeholder="2026-02-11-01-topic.md"
              required
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Title (optional)</label>
          <input
            type="text"
            value={form.title || ""}
            onChange={(e) => update("title", e.target.value)}
            placeholder="Auto-extracted from first heading if blank"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Summary</label>
          <input
            type="text"
            value={form.summary}
            onChange={(e) => update("summary", e.target.value)}
            placeholder="One-sentence summary"
            required
            maxLength={500}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Tags (comma-separated)</label>
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="design, auth, architecture"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Content (Markdown)</label>
          <textarea
            value={form.content}
            onChange={(e) => update("content", e.target.value)}
            required
            rows={20}
            className="w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : isEdit ? "Update" : "Create"}
          </button>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
