---
name: architecture-map
description: Creates a clickable architecture map of a Microsoft solution (Copilot Studio, Power Platform, Microsoft 365, Foundry, Azure, Entra) as one offline HTML file, plus an editable draw.io file, PNG and PDF documentation, all from a single JSON file. Shows components, connections, who has which permissions, where data lives, cost, risks, environments, a decision tree of which question goes to which connector, and a presentation mode that follows one question through the solution. Use for any architecture overview, solution design, design document or handover that needs a diagram. Triggers on "architecture map", "architecture diagram", "solution design", "draw the architecture", "permission overview", "agent decision tree", "which question goes to which connector", "Copilot Studio architecture", "Power Platform architecture", "architectuurkaart", "architectuurplaat".
---

# Architecture map

One JSON file is the source. `scripts/build.py` turns it into HTML, draw.io, PNG and PDF, so they never contradict each other. Never edit the output, always the JSON.

Paths below are relative to this skill folder. Write maps and output to the user's own project folder, never into this skill folder.

## Steps

1. **Collect the facts.** Read the design, notes and exports the user has. If you may look at the tenant, only read, change nothing.
2. **Write the JSON.** Start from `examples/minimal-nl.json` (small), `examples/hr-assistant.json` (complete) or `examples/customer-service-multi-agent.json` (several agents). Remove all fictional content, including `"example": true`. All fields are in `references/data-model.md`.
3. **Check:** `python3 scripts/build.py <map.json> --check`. An ERROR blocks the build. Go through every WARNING.
4. **Build:** `python3 scripts/build.py <map.json> --out <folder> --png --pdf`
5. **Look at the result.** Open the PNG and check lines, labels and texts. Check each story step with `#view=story&step=3` behind the address.
6. **Finish** by telling the user what is confirmed, what is assumed and what is still missing.

## Content rules

- **Make nothing up.** If a permission, region or owner is unknown, leave the field out or write "To be filled in". Use status `unconfirmed` when you are not sure a component exists.
- **Source per component:** where it was seen and when, for example "Azure portal, 5 January 2027".
- **Permissions are facts.** Record the group or role that gives access. A wish belongs in `risks` as a mitigation.
- **Product facts** (preview status, licenses, role names) change. Check them on Microsoft Learn before the map goes to a customer. No prices without a source and date.
- **No secrets and no internal remarks.** The HTML contains the full JSON, so anyone who gets the file can read all of it. The script stops known secret patterns, not every secret.
- **Plain language, short sentences.** The map is also for managers.
- **Write in the language of the reader.** Set `language` to `en` or `nl` for the buttons and headings. For another language, copy `assets/i18n/en.json` and translate the values.

## Routes: which question goes where

If an agent chooses between sources, tools or flows, always fill in `routes`.

- **Take them from the agent itself:** instructions, tool descriptions and flow definitions, not from how it should work.
- **`decides` must be right.** `agent` is a choice of the model and can differ each time. Use `rule` only when a condition in a flow or topic enforces it, and `human` when a person decides. If only the instructions enforce something, say so in `text`.
- **Draw what goes wrong too:** nothing found, flow failed, rejected, something else. The check reports missing exits. If nobody knows what happens then, that is a question for the design.
- **At most 35 steps** and 3 to 6 example questions, in the user's own words.

## Layout

- Reading direction is left to right: people, Microsoft 365, Power Platform, Foundry and Azure, outside Microsoft. Identity on top, operations and security at the bottom.
- At most 30 components and 20 connections. For more, make one overview map and one map per solution.
- `name` at most 28 characters, `short` at most 34, no words longer than 16 letters.
- If lines overlap, give components in the same zone another `row`. Half rows work (`2.5`).
- A story has 3 to 8 steps with one thought per step.

## Branding and icons

- Default is neutral. Set `brand` in the JSON for a name, logo, accent colour and font.
- The included icons are neutral. For Microsoft's official product icons the user downloads the packages and accepts the terms, then runs `scripts/import_icons.py`. Do not accept those terms on the user's behalf. Do not crop, recolour or distort official icons, and keep the product name next to them.

## Presenting and sharing

- **Present** button: full screen, arrow keys or a clicker for the steps.
- The HTML works without internet. Some mail filters block HTML attachments: share it as a download, or send the PDF.
- Behind the address: `#view=routes`, `#theme=dark`, `#view=permissions&role=<id>`, `#select=<component>`, `#plate` for the drawing only.
