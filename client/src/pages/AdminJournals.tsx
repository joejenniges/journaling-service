import { useEffect, useState } from "react";
import { api } from "../api";
import type { ListResponse } from "../types";
import JournalCard from "../components/JournalCard";
import Pagination from "../components/Pagination";

export default function AdminJournals() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    api<ListResponse>(`/api/v1/journals?page=${page}&limit=20`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [page]);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!data) return <p className="text-gray-500">Loading all journals...</p>;

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">
        All Journals <span className="text-sm font-normal text-gray-500">({data.total} total)</span>
      </h1>
      {data.results.length === 0 ? (
        <p className="text-gray-500">No journals found.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {data.results.map((j) => (
            <JournalCard key={j.id} journal={j} showCreator linkState={{ from: "admin" }} />
          ))}
        </div>
      )}
      <Pagination page={page} hasMore={data.hasMore} total={data.total} onPageChange={setPage} />
    </div>
  );
}
