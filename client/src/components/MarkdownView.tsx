import type { ComponentPropsWithoutRef } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { makeSlugger, nodeText } from "../lib/slug";

type HeadingProps = ComponentPropsWithoutRef<"h1">;

export default function MarkdownView({ content }: { content: string }) {
  // WHY a fresh slugger per render: it counts duplicate headings to suffix
  // them, so it must start empty each time the document is rendered. Heading
  // components are invoked in document order during render, which is what
  // keeps these ids in step with the sidebar's independently-computed links.
  const slug = makeSlugger();

  const heading = (Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") =>
    function Heading({ children, ...props }: HeadingProps) {
      return (
        <Tag id={slug(nodeText(children))} {...props}>
          {children}
        </Tag>
      );
    };

  return (
    // WHY the arbitrary variants: journal entries embed wide code blocks
    // (pasted config, SQL, CLAUDE.md snippets). Default `prose` keeps <pre> on
    // one line, and since a grid/flex item's min-width is `auto`, that widens
    // the whole column and scrolls the PAGE sideways -- body text ends up cut
    // off, not just the code. Wrapping keeps everything inside the viewport;
    // overflow-x-auto stays as a fallback for content that can't wrap (wide
    // tables). min-w-0 is the other half of the fix and lives on the grid
    // item in JournalView.
    //
    // scroll-mt-4 on headings: without it an anchored heading lands flush
    // against the top edge of the viewport with no breathing room.
    <div
      className="prose prose-gray min-w-0 max-w-none
        [&_pre]:overflow-x-auto [&_pre]:whitespace-pre-wrap [&_pre]:break-words
        [&_code]:break-words
        [&_table]:block [&_table]:overflow-x-auto
        [&_h1]:scroll-mt-4 [&_h2]:scroll-mt-4 [&_h3]:scroll-mt-4
        [&_h4]:scroll-mt-4 [&_h5]:scroll-mt-4 [&_h6]:scroll-mt-4"
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: heading("h1"),
          h2: heading("h2"),
          h3: heading("h3"),
          h4: heading("h4"),
          h5: heading("h5"),
          h6: heading("h6"),
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
