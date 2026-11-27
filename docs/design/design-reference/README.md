# How to read the design reference files

Each `*.dc.html` file is one screen exported from the design canvas. They are **reference markup, not production code**: rebuild them in the project's own stack and component system, matching layout, spacing, colours and copy.

## Format
- Plain HTML with inline styles. Every value you need (colours, sizes, radii, fonts) is written inline.
- `<x-dc>` wraps the screen. `<helmet>` holds fonts and CSS keyframes (animations for avatars, skeletons).
- `{{ name }}` is a placeholder filled from the `renderVals()` function in the `<script type="text/x-dc">` block at the bottom of each file. That script holds the **sample data** and the computed styles (for example per-status chip colours), so read it alongside the markup.
- `<sc-for list="{{items}}" as="item">` repeats its content for each item (a loop).
- `<sc-if value="{{cond}}">` renders its content only when the condition is true.
- `<dc-import name="Avatar" agent="ne" status="static" size="32">` embeds the `Avatar` component (`Avatar.dc.html`) with those props.
- `<script src="./support.js">` is the canvas runtime. It is not included and not needed; ignore it.
- `onClick="{{handler}}"` marks interactive elements; the handler logic is in `renderVals()` (e.g. quick reply, Mark all read, slot stepper).

## Files
| File | Screen |
|---|---|
| Monitor.dc.html | 01 Agents (home) |
| Main.dc.html | 02 Queue |
| Ticket-Gate1.dc.html | 03 Ticket detail, Gate 1 |
| Ticket-NeedsInfo.dc.html | 04 Ticket detail, Needs info |
| A-Session.dc.html | 05 Session |
| Settings.dc.html | 06 Projects & settings |
| States.dc.html | 07 States S1 to S10 |
| Avatars.dc.html | 08 Agent crew sheet |
| Avatar.dc.html | Avatar component: geometry for all 6 agents on a 96×96 grid, scaled by `size` |

The spec (`../HANDOFF.md`) wins on behaviour and data; these files win on layout and copy.
