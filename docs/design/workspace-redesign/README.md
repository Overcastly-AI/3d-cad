# Workspace redesign

Mock-ups, not working software. The pictures are in `shots/`. Each `*-before-*` is the real app, untouched. Each `*-after-*` and every other picture is HTML over the real 3D view of the same document. In `2-face-selected` the face highlight is painted on. In `5c-menus` three menus are open at once to save pictures. The right-click menus are in `right-click.md` (`8a` to `8d`). `node build.mjs --shots` redraws and checks them (cut-off text, contrast, target size).

## Decisions

| Decision | Why |
| --- | --- |
| One browser: Origin (closed), Bodies, Features; Components and Joints in an assembly | Fusion's browser; Onshape puts features and parts in one pane |
| A sketch sits under the feature that uses it. A sketch used twice, or not at all, has its own row in build order; a mark gives the number of users | SolidWorks nests sketches. There is no Sketches group, because it would list them twice; the filter finds sketches |
| Icons for types. A row shows status only when something is wrong. A closed folder shows a mark if anything in it failed | Onshape's icons; SolidWorks marks folders with issues |
| An eye on hover and focus, and always while the item is hidden, with the row dimmed. A sketch or origin plane is normally off, so it shows an eye only while it is on | Onshape |
| No permanent row buttons: hover, right-click, keys | All three. Today's Edit, Ground and Remove cut names short |
| Identical components share a row with a count. Fasteners are grouped automatically. Sub-assemblies open in place | SolidWorks groups component instances |
| Number balloons show only with the parts list open | About 90 of them cover the test assembly |
| Select in the model or the browser and both highlight; the browser opens and scrolls to the row | Onshape |
| **The browser says what is in the part. The timeline says when.** The timeline alone rolls back. It shows names while they fit, then icons under folder names. Reordering works in both | Fusion splits them this way. SolidWorks and Onshape have one list with a bar in it |
| The right panel shows the selection: part, face, feature or component. The whole mass stays at the bottom | Fusion and Onshape show properties for the selection |
| One Export button, top right, in every document. Versions, .loft copy, rename and document settings are in the menu on the document's name | Fusion's File menu |

**Never hidden:** a failure (pinned above the browser, whatever is folded or scrolled), "Export partial" on the button, the unit, and mass. Mass says so when features are missing from it.

**Settings (yours, from the account menu):** unit for new documents, view controls, perspective or orthographic, display style, grouping, timeline on or off, shortcuts, add-ons, account. **Document settings (saved with the file, from its name or the unit):** length unit, mass unit, decimal places. **Details (closed):** center of mass, bounding-box corners, face, edge and shell counts. Mass unit, decimal places, the perspective default, grouping and the timeline switch do not exist yet.

**Keyboard and screen reader:** the browser is one Tab stop with the `tree` role. Up and Down move; Right and Left open and close; typing jumps to a name; Enter edits; F2 renames; V hides or shows; Delete deletes; Shift+F10 opens the menu. A focused row shows the same eye and menu as a hovered one. A row reads as "Pillow block, 2 of them, grounded" or "Breather boss, failed". Failures are announced. V works only in assemblies today, and F2 is new.

## Add-ons

They live in Settings, because you set them once, with a direct entry in the account menu so they are findable. With Building off, searching for "wall" should answer "Wall is in the Building add-on. Turn on".

| Follows the Building switch | Stays standard |
| --- | --- |
| Toolbar group, its commands in search, its shortcuts | Cut list and price book: pipe frames and furniture use them, and SolidWorks has cut lists for weldments |
| House set in drawings | Lumber, plywood and concrete: benches, jigs and machine bases |
| Building products in the material picker: OSB, gypsum, shingles, fiber cement, foam, rebar | Every building feature already in a part: tree row, editor, rebuild, export |

If a part already uses a building material or feature, its materials and house set show whatever the switch says.

**Sheet Metal stays standard**, as in Fusion and SolidWorks. Cabinets becomes its own add-on, because a cabinet shop does not frame houses. Installing your own Python plugin does not exist yet: plugins ship inside the server.

**Built** (2026-12-25), named Construction: the table is `user_addons` in documents (migration 0039), which turns an add-on on for every user who already owned a part with one of its features; the add-ons come from each plugin manifest's `addon`; the API is `/api/v1/addons`. The plan was:

**Smallest change:** a gateway table `user_addons (user_id, addon, enabled)` with `GET` and `PUT /api/v1/me/addons`, and a filter in `buildTools()` (`features/customFeature.ts`), which already feeds both the toolbar and search. `usePluginCatalog` stays unfiltered, so saved parts never depend on the switch. With no row stored, the gateway asks the documents service once whether the user owns a part with a building feature, and stores the answer. Splitting out Cabinets and Twisted prism widens `PluginManifest.group`, which is `build` for all of them today.

## Stored data

- **Part folders:** new table `feature_folders (id, part_id, name, parent_id)` and a nullable `features.folder_id`. A folder holds neighbors in build order; a reorder that would split one is refused or moves the feature out. Undo snapshots, versions, duplicate and `.loft` files must carry both.
- **Assembly folders:** `component_folders` and `instances.folder_id`, with no order rule.
- **Document settings:** mass unit and decimal places, two columns beside `length_unit` on parts and assemblies.
- **Your settings** are in the browser today. Move them to the account with the add-ons table, or they will not follow you to another computer.

## Build order

Each slice ships alone.

| # | Slice | Also touched by |
| --- | --- | --- |
| 1 | Header: one Export, document menu, unit button, account menu | Drawing work: `DrawingCommandBand` export buttons |
| 2 | Add-ons: table, page, filter, quiet line | Drawing work: House set. Material picker: which materials show |
| 3 | Assembly rows: actions off the row, eye, grouping, fasteners; balloons off. Rows built; balloons still on | Material picker: `AssemblyPage`, `AssemblyScene` |
| 4 | Part browser: nesting, icons, status only when wrong, pinned failure, search | Roll-back: `PartPage`, `useFeatureCatalog`, and its note about later features |
| 5 | Right panel by selection; Details; material and appearance together | Material picker owns this card: build on it. `PartSidePanels`, `AppearancePanel` |
| 6 | Select a face with no tool open, both ways between model and browser. Built | Roll-back: `usePickOverlays`, `ModelMesh`. Material picker: face looks |
| 7 | Timeline: one mark per feature, icons when crowded | Roll-back: `TimelineStrip` |
| 8 | Sub-assemblies open in place (backlog ASM-SUB-TREE) | None |
| 9 | Folders, parts then assemblies | None in the web; migrations share numbering with drawing work |
| 10 | Document settings, and your settings on the account | Material picker: `SettingsSheet`, `preferences.ts` |

## For the founder

1. **Keep the timeline?** Recommended: yes, for order and roll-back only, with a switch to hide it. The alternative is one list with a roll-back bar in it, as in SolidWorks and Onshape.
2. **Group identical components automatically?** Recommended: yes, on by default. Rows then follow first use, not strict insertion order.
3. **Cabinets as its own add-on, off by default?** Recommended: yes, and on for anyone who already has a part with cabinets.

Sources: Onshape's help on its feature and instance lists and SolidWorks' help on tree conventions were read. Autodesk's help would not load, so Fusion statements are from general knowledge, as are SolidWorks' nested sketches, component grouping and weldment cut lists.
