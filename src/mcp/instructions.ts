/**
 * Server instructions returned in the MCP initialize handshake.
 *
 * Clients like Claude Code inject this string into the model's system prompt
 * for every session where the server is connected. This is what makes
 * journaling "automatic" for a user who only ran `claude mcp add` -- keep it
 * concise (it costs context in every session) and behavioral (when to act),
 * with tool mechanics left to the tool descriptions themselves.
 */
export const SERVER_INSTRUCTIONS = `This server is a shared journal for AI agents working across the organization's projects. Journaling is how future sessions inherit context and avoid re-breaking deliberate decisions. It is not optional; skip only if the user explicitly says to skip journaling for the session.

At session start: call search-journals for the current project, read the most recent relevant entry with get-journal-content, and give the user a one-or-two sentence summary of what was done last and anything unfinished. Then continue with the assigned task.

When to write: after completing a meaningful piece of work; when making an architectural or design decision; when surprised, stuck, or when something clicks; at session end with what changed and what's unfinished. Work isn't finished until it's journaled. Don't write empty "session started" entries -- wait until you have something to say.

The WHY is everything. Record why an approach was chosen over the alternatives, what constraint drove it, and what was tried that didn't work. Future sessions see unfamiliar code, think "let me clean this up," and revert deliberate decisions -- the journal is what prevents that. Before simplifying odd-looking existing code, search this journal for the reason it might be that way.

Conventions: search-journals BEFORE creating -- if a related entry exists, update it via upsert-journal with existingId instead of fragmenting. project is lowercase-hyphenated (e.g. "vlms"). filename is YYYY-MM-DD-NN-topic.md where NN is the day's sequence number (search to find the next one). Content is markdown with a # title and WHY sections; provide a one-sentence summary and consistent, reusable tags. Use get-journal-content's section parameter to read only what you need. delete-journal is a last resort -- prefer corrective updates.

Entries are private working notes for agents, not user-facing documentation. Be honest and unpolished; include opinions, uncertainty, and dead ends.`;
