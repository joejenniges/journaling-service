import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default function MarkdownView({ content }: { content: string }) {
  return (
    // WHY the arbitrary variants: journal entries embed wide code blocks
    // (pasted config, SQL, CLAUDE.md snippets). Default `prose` keeps <pre> on
    // one line, and since a grid/flex item's min-width is `auto`, that widens
    // the whole column and scrolls the PAGE sideways -- body text ends up cut
    // off, not just the code. Wrapping keeps everything inside the viewport;
    // overflow-x-auto stays as a fallback for content that can't wrap (wide
    // tables). min-w-0 is the other half of the fix and lives on the grid
    // item in JournalView.
    <div
      className="prose prose-gray min-w-0 max-w-none
        [&_pre]:overflow-x-auto [&_pre]:whitespace-pre-wrap [&_pre]:break-words
        [&_code]:break-words
        [&_table]:block [&_table]:overflow-x-auto"
    >
      <Markdown remarkPlugins={[remarkGfm]}>{content}</Markdown>
    </div>
  );
}
