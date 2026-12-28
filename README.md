# Copilot architecture map

A [Claude Code](https://code.claude.com/docs) skill that turns one JSON file into a clickable architecture map of a Microsoft solution: Copilot Studio, Power Platform, Microsoft 365, Foundry, Azure and Entra.

![Architecture map of a fictional HR assistant](docs/map.png)

Made for people who build agents for customers and have to explain what is running where, and who can touch it.

## What you get

| File | For |
|---|---|
| **HTML** | One offline file to click through or present. No server, no internet |
| **draw.io** | An editable version for the customer |
| **PNG** | For your slides, light and dark |
| **PDF** | The map plus full documentation |

The HTML has a tab for each question a customer asks:

- **Follow the question:** one user question, step by step through the solution. Works with a presenter.
- **Routes:** which question goes to which connector, who decides, and what happens when it fails.
- **Permissions, Data, Cost, Risks, Environments** and generated **Documentation**.

![Decision tree of the agent](docs/routes.png)

Download [`examples/hr-assistant.html`](skills/architecture-map/examples/hr-assistant.html) and open it in your browser to try it. All data in it is fictional.

For something more complex, open [`examples/customer-service-multi-agent.html`](skills/architecture-map/examples/customer-service-multi-agent.html): one main agent, four specialists, a Foundry agent and a person who approves large refunds.

![Architecture map of a fictional customer service solution with several agents](docs/multi-agent.png)

## Install

In Claude Code:

```
/plugin marketplace add Dennisvw85/copilot-architecture-map
/plugin install copilot-architecture-map@copilot-architecture-map
```

Or copy `skills/architecture-map` to `.claude/skills/` in your project.

Then ask, for example: *"Make an architecture map of our HR agent. The design is in design.md."*

You need Python 3.9 or later. PNG and PDF also need Chrome, Edge or Chromium.

## Use it without Claude

```
cd skills/architecture-map
python3 scripts/build.py examples/hr-assistant.json --out ~/my-map --png --pdf
```

Copy an example, change the JSON and build again. All fields are in the [data model](skills/architecture-map/references/data-model.md). The script checks the file first and tells you what is wrong.

## Your own style

```json
"language": "nl",
"brand": { "name": "Contoso", "logo": "logo.svg", "accent": "#0f5c8c", "font": "Aptos" }
```

Buttons and headings are available in English and Dutch. For another language, translate `assets/i18n/en.json`.

## Icons

The included icons are neutral. Microsoft allows its product icons in architecture diagrams, but only under its own terms, so this repository does not contain them. To use them:

1. Read the terms and download the packages for [Power Platform](https://learn.microsoft.com/power-platform/guidance/icons), [Azure](https://learn.microsoft.com/azure/architecture/icons/) and [Entra](https://learn.microsoft.com/entra/architecture/architecture-icons).
2. Run `python3 scripts/import_icons.py <download.zip> ...` in the skill folder.

The next build uses them automatically.

## Before you share a map

- **The HTML contains everything you put in the JSON**, including fields that are not on screen. Leave out secrets and internal remarks.
- **Keep customer maps out of public repositories.** They show names, groups, resources and weak spots.
- The script stops some known key and token patterns. That is a safety net, not a guarantee.
- Check product facts such as licenses and preview status yourself. They change often.

## License

[MIT](LICENSE). The neutral icons come from [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons), also MIT.

This is a personal project. It is not affiliated with or endorsed by Microsoft or Anthropic.
