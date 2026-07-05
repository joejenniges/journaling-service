import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { api } from "../api";
import type { ListResponse } from "../types";
import JournalCard from "../components/JournalCard";
import Pagination from "../components/Pagination";

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState<ListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    api<ListResponse>(`/api/v1/journals?userId=${user.userId}&page=${page}&limit=20`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [user, page]);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!data) return <p className="text-gray-500">Loading journals...</p>;

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">My Journals</h1>
      {data.results.length === 0 ? (
        <p className="text-gray-500">No journals yet. Create your first one.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {data.results.map((j) => (
            <JournalCard key={j.id} journal={j} />
          ))}
        </div>
      )}
      <Pagination page={page} hasMore={data.hasMore} total={data.total} onPageChange={setPage} />
    </div>
  );
}
