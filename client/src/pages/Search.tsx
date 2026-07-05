import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import type { ListResponse } from "../types";
import JournalCard from "../components/JournalCard";
import Pagination from "../components/Pagination";

export default function Search() {
  const [searchParams] = useSearchParams();
  const q = searchParams.get("q") || "";
  const [data, setData] = useState<ListResponse | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!q) return;
    setPage(1);
  }, [q]);

  useEffect(() => {
    if (!q) return;
    setData(null);
    api<ListResponse>(`/api/v1/journals/search?q=${encodeURIComponent(q)}&page=${page}&limit=20`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [q, page]);

  if (!q) return <p className="text-gray-500">Enter a search query.</p>;
  if (error) return <p className="text-red-600">{error}</p>;
  if (!data) return <p className="text-gray-500">Searching...</p>;

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">
        Results for "{q}" <span className="text-sm font-normal text-gray-500">({data.total} found)</span>
      </h1>
      {data.results.length === 0 ? (
        <p className="text-gray-500">No results found.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {data.results.map((j) => (
            <JournalCard key={j.id} journal={j} showCreator />
          ))}
        </div>
      )}
      <Pagination page={page} hasMore={data.hasMore} total={data.total} onPageChange={setPage} />
    </div>
  );
}
