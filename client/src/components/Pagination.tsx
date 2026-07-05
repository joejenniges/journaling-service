interface Props {
  page: number;
  hasMore: boolean;
  total: number;
  onPageChange: (page: number) => void;
}

export default function Pagination({ page, hasMore, total, onPageChange }: Props) {
  if (total === 0) return null;

  return (
    <div className="flex items-center justify-between pt-4">
      <span className="text-sm text-gray-500">{total} result{total !== 1 ? "s" : ""}</span>
      <div className="flex gap-2">
        <button
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded-md border border-gray-300 px-3 py-1 text-sm disabled:opacity-40"
        >
          Previous
        </button>
        <span className="px-2 py-1 text-sm text-gray-600">Page {page}</span>
        <button
          disabled={!hasMore}
          onClick={() => onPageChange(page + 1)}
          className="rounded-md border border-gray-300 px-3 py-1 text-sm disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
