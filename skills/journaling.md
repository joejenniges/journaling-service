# Journaling Skill

Use the journaling MCP tools to maintain and search journal entries for knowledge sharing across the organization.

## When to Journal

- After completing a meaningful piece of work
- When making architectural or design decisions (capture the WHY)
- When discovering something unexpected or noteworthy
- When finishing a session with unfinished work
- When a decision is made that future sessions might question

## How to Journal

### Before Creating a New Entry

1. **Search first**: Use `search-journals` to check if a related entry already exists
2. If one exists, **update it** using `upsert-journal` with the `existingId` parameter
3. Only create a new entry if the topic is genuinely distinct

### Creating/Updating Entries

Use `upsert-journal` with these conventions:

- **project**: Lowercase with hyphens (e.g., `vlms`, `ai-debug-tool`, `journaling-service`)
- **filename**: `YYYY-MM-DD-NN-topic.md` where NN is a sequence number for the day
  - Check existing entries with search to find the next sequence number
- **content**: Markdown with headings. Always include:
  - A top-level `#` heading as the title
  - `## WHY` sections explaining reasoning behind decisions
  - `## What Changed` or `## Observations` for factual content
  - `## Next Steps` if work is incomplete
- **summary**: One sentence describing the entry (max 500 chars)
- **tags**: Use consistent tags across the organization for discoverability

### Common Tags

Use these established tags where applicable:
- Project names: `vlms`, `bfs`, `cronrunner`, `ai-debug-tool`, `journaling-service`
- Technology: `react`, `typescript`, `postgres`, `docker`, `oauth`
- Work type: `architecture`, `bug-fix`, `refactor`, `feature`, `investigation`

### Reading Entries

- Use `search-journals` to find entries by content, tags, or project
- Use `get-journal-content` with `section` parameter to reduce context usage
  - Example: Only fetch the "WHY" section instead of the full document
- The search returns summaries - read full content only when needed

### Deleting Entries

**Use `delete-journal` as an absolute last resort.** Only delete when:
- The entry is completely factually wrong
- It's a duplicate of another entry
- It contains sensitive information that shouldn't have been recorded

Prefer updating entries with corrections rather than deleting them.

## Example Workflow

```
1. Search for existing entries on the topic
2. Read relevant sections for context
3. Do the work
4. Create or update a journal entry capturing what you did and WHY
5. Tag it appropriately for future discoverability
```
