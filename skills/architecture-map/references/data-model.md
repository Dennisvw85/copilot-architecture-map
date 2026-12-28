# Data model

Required: `title`, `customer`, `date`, `zones`, `components`, `connections`. The rest is optional: a tab only appears when there is data for it.

| Field | Content |
|---|---|
| `version`, `author`, `summary` | Heading, footer and first panel. Summary: at most three sentences |
| `language` | `en` (default) or `nl` |
| `example` | `true` shows "Example with fictional data" |
| `brand` | `name`, `logo` and `logoDark` (path to SVG, PNG or JPG, relative to the JSON), `accent` and `accentDark` (`#rrggbb`), `font` (a font name installed on the reader's computer) |

`logoDark` is for the dark theme and defaults to `logo`. `accentDark` defaults to a lighter version of `accent`. White text is placed on `accent`, so choose a dark colour.

## zones
`id`, `name`, `subtitle`, `position` (`middle`, `top`, `bottom`), `column` (middle only; two zones with the same column are stacked), `color` (optional). The ids `people`, `m365`, `powerplatform`, `foundry`, `azure`, `external`, `identity` and `operations` already have a colour.

## roles
`id`, `name`, `group`, `description`

## environments
`id`, `name`, `type`, `purpose`, `access`, `gate` (who approves the release to here). In release order.

## components
| Field | Content |
|---|---|
| `id`, `name`, `short`, `icon`, `zone` | `icon` is a file name from `assets/icons` without `.svg` |
| `col`, `row` | Place in the zone, from 1. Not needed for top and bottom |
| `status` | `existing`, `new`, `changing`, `unconfirmed` |
| `what` | What it does, in plain language |
| `where` | Free pairs, such as `{"Environment": "HR - Prod"}` |
| `permissions` | List with `role`, `level` (`use`, `read`, `edit`, `manage`) and `via` |
| `data` | `class` (`none`, `public`, `internal`, `confidential`, `sensitive`), `kind`, `region`, `retention` |
| `cost` | `type` (`usage`, `fixed`, `included`), `model` (short, shown on the card) and `note` |
| `security` | List of measures |
| `perEnvironment` | Per environment id: what is different there |
| `owner`, `source` | Who maintains it, and where and when was it seen |

## connections
`id`, `from`, `to`, `what` (the label, short), `identity` (under which account), `protocol`, `class` (same values as `data`). Leave `class` out if you do not know it: the map then says "Not filled in". `none` means you know that no data passes. Connections with a top or bottom zone only appear in the panel, without a line.

## story
`title`, `text`, `connections` (ids), `components` (ids). The number on a line is the first step that uses it.

## routes
For an agent that chooses between sources, tools or flows. `description`, `start` (id of the first step), `steps`, `examples`.

| Field of a step | Content |
|---|---|
| `id`, `title`, `text` | Title at most 40 characters. The text appears in the panel |
| `kind` | `question` (a split), `action` (something happens), `end` |
| `decides` | For a question only: `agent`, `rule`, `user`, `human` |
| `basedOn` | What the choice rests on, such as "Description of the tool" |
| `component`, `connections` | Ids from the map. They make "Show on the map" work |
| `connector`, `action` | What is used, such as "SharePoint" and "Get items" |
| `identity` | Only if it differs from the connections |
| `next` | List with `step`, `when` (text on the line, at most 34 characters) and `fallback: true` for the exit when nothing fits |

A step can be reached from several places, also in a loop. The tree draws it once and refers to it after that. `examples`: `question` and `route` (the ids from start to end).

## risks
`title`, `severity` (`high`, `medium`, `low`), `components`, `mitigation`, `owner`, `status` (`open`, `partly`, `covered`). Everything except `covered` counts as open.

## decisions
`decision`, `why`

## Icons
`admin`, `agent-365`, `ai-builder`, `ai-search`, `api-management`, `app-registration`, `app-service`, `application-insights`, `azure-openai`, `azure-policy`, `certificate`, `conditional-access`, `container-apps`, `copilot-studio`, `copilot`, `cosmos-db`, `cost`, `database`, `dataverse`, `defender`, `device`, `document-lock`, `document`, `entra-governance`, `entra-id`, `entra-workload-id`, `external-system`, `foundry-agent`, `foundry-iq`, `foundry-models`, `foundry-project`, `foundry`, `function-app`, `key-vault`, `log-analytics`, `logic-app`, `mail`, `maker`, `managed-identity`, `organization`, `power-apps`, `power-automate`, `power-pages`, `power-platform`, `private-endpoint`, `purview`, `resource-group`, `security`, `sentinel`, `sharepoint`, `sql-database`, `storage`, `subscription`, `teams`, `user`, `users`, `virtual-network`, `web`
