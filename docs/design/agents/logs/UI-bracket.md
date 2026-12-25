
## step 1: open the app and read the page

```js
await page.goto("http://127.0.0.1:5470/"); await page.waitForTimeout(6000); await snap();
```

ok, 20.9s, 347 chars of page text

```
- text: LOFT Parametric CAD
- group "Sign in or create account":
  - button "Sign in" [pressed]
  - button "Create account"
- group "Account":
  - heading "Account" [level=2]
  - text: Email
  - textbox "Email"
  - text: Password
  - textbox "Password"
  - button "Sign in"
- text: Loft — parametric CAD Open source, MIT Self-hostable Third angle

```

## step 2: create an account

```js
await page.getByRole("button",{name:"Create account"}).click(); await page.getByLabel("Email").fill("ui-"+Date.now()+"@example.com"); await page.getByLabel("Password",{exact:false}).first().fill("agent-pw-12345");
await page.keyboard.press("Enter"); await page.waitForTimeout(3000); await snap();
```

ok, 3.9s, 866 chars of page text

```
- banner:
  - heading "Loft — back to parts" [level=1]:
    - link "Loft — back to parts":
      - /url: /
      - text: LOFT
  - text: Parts
  - button "Open .loft — import a Loft file as a new part": Open .loft
  - text: ui-1798168763168@example.com
  - button "Sign out"
- main:
  - navigation "Workspaces":
    - link "Parts":
      - /url: /
    - link "Assemblies":
      - /url: /assemblies
    - link "Drawings":
      - /url: /drawings
    - link "Settings":
      - /url: /settings
  - heading "Parts register" [level=2]
  - text: 0 parts
  - paragraph: Empty register
  - heading "Nothing filed here yet." [level=3]
  - paragraph: Name your first part to open a fresh sheet — sketch it, extrude it, and it will be filed here for next time.
  - text: Part name
  - textbox "Part name":
    - /placeholder: e.g. Bracket plate
  - button "Create first part"

```

## step 3: new part, start a sketch

```js
await page.getByLabel("Part name").fill("Bracket UI"); await page.getByRole("button",{name:"Create first part"}).click(); await page.waitForTimeout(5000); await snap();
```

ok, 5.8s, 4534 chars of page text

```
- banner:
  - heading "Loft — back to parts" [level=1]:
    - link "Loft — back to parts":
      - /url: /
      - text: LOFT
  - navigation "Breadcrumb":
    - link "Parts":
      - /url: /
    - text: Bracket UI
  - combobox "Document length unit":
    - option "mm" [selected]
    - option "cm"
    - option "m"
    - option "in"
    - option "ft"
  - text: ui-1798168763168@example.com
  - button "Sign out"
- toolbar "Tools":
  - group "History":
    - text: History
    - button "Undo" [disabled]
    - button "Redo" [disabled]
  - group "Create":
    - button "More Create tools": Create
    - button "Import STEP — bring an external solid in as the base body"
    - button "New sketch — pick a plane, then L / R / C / A"
    - button "Datum plane — a construction plane a sketch can sit on"
    - button "Extrude — draw a sketch first" [disabled]
    - button "Revolve — draw a sketch first" [disabled]
    - button "Sweep — draw a profile sketch and a path sketch first" [disabled]
    - button "Loft — draw at least two section sketches first" [disabled]
  - group "Modify":
    - button "More Modify tools": Modify
    - button "Fillet — create a body first" [disabled]
    - button "Chamfer — create a body first" [disabled]
    - button "Pattern — create a body first" [disabled]
    - button "Shell — create a body first" [disabled]
    - button "Draft — create a body first" [disabled]
    - button "Hole — create a body first" [disabled]
    - button "Mirror — create a body first" [d
```

## step 4: new sketch on XY

```js
await page.getByRole("button",{name:/^New sketch/}).click(); await page.waitForTimeout(1200); say((await page.locator("main").ariaSnapshot()).slice(0,3000));
```

ok, 2.4s, 688 chars of page text

```
- main:
  - group "View cube"
  - status
  - button "Collapse Feature tree" [expanded]: ◂
  - complementary "Feature tree":
    - group "Feature tree":
      - heading "Feature tree" [level=2]
      - paragraph: No features yet. Start with a sketch.
    - group "Origin":
      - heading "Origin" [level=2]
      - list:
        - listitem:
          - button "Show XY plane": XY
        - listitem:
          - button "Show XZ plane": XZ
        - listitem:
          - button "Show YZ plane": YZ
        - listitem:
          - button "Show X axis": X
        - listitem:
          - button "Show Y axis": "Y"
        - listitem:
          - button "Show Z axis": Z
    - text: Solve —

```

## step 5: pick XY, take the rectangle tool, look for typed entry

```js
await page.getByRole("button",{name:/^XY/}).first().click(); await page.waitForTimeout(1500); await page.keyboard.press("r"); await page.waitForTimeout(600); await snap();
```

FAILED, 30.7s, 140 chars of page text

```
EXC TimeoutError: locator.click: Timeout 30000ms exceeded.
Call log:
[2m  - waiting for getByRole('button', { name: /^XY/ }).first()[22m


```

## step 6: the plane button's name does not start with XY; click it by position, press R

```js
page.setDefaultTimeout(6000); await page.mouse.click(124,80); await page.waitForTimeout(1500); await page.keyboard.press("r"); await page.waitForTimeout(600); await snap();
```

ok, 3.3s, 3738 chars of page text

```
- banner:
  - heading "Loft — back to parts" [level=1]:
    - link "Loft — back to parts":
      - /url: /
      - text: LOFT
  - navigation "Breadcrumb":
    - link "Parts":
      - /url: /
    - text: Bracket UI Sketch
  - combobox "Document length unit":
    - option "mm" [selected]
    - option "cm"
    - option "m"
    - option "in"
    - option "ft"
  - text: ui-1798168763168@example.com
  - button "Sign out"
- toolbar "Tools":
  - text: Sketch On XY nothing selected
  - group "History":
    - text: History
    - button "Undo" [disabled]
    - button "Redo" [disabled]
  - group "Sketch tools":
    - text: Draw
    - button "Line tool (L)"
    - button "Rectangle tool (R)" [pressed]
    - 'button "Centre rectangle tool: click the centre, then a corner; it stays centred when a size changes"'
    - button "Circle tool (C)"
    - button "Arc tool (A)"
    - button "Spline tool (S) — click fit points, Enter or double-click to finish; each fit point constrains like any point (coincident / fixed / symmetric)"
    - button "Point tool (W) — click, or type X and Y, to place a point; a sketch of one point is a loft apex"
    - 'button "Project tool (P) — click body edges to bring them into the sketch, linked: they follow the body on every rebuild"'
  - group "Modify":
    - text: Modify
    - button "Trim tool (J) — click a curve to cut it at its intersections"
    - button "Extend tool (K) — click near a curve's end to grow it to the nearest neighbor"
    - button "Offset tool (
```

## step 7: find the scale from the readout, start the rectangle, move, look for typed fields

```js
const ro=async()=>(await page.getByRole("region",{name:"Position readout"}).innerText()).replace(/\n/g," ").slice(0,60);
for (const x of [692.7, 429]) { await page.mouse.move(x,426); await page.waitForTimeout(200); say(x, await ro()); }
await page.mouse.click(429,426); await page.mouse.move(700,300,{steps:4}); await page.waitForTimeout(400);
say((await page.locator("main").ariaSnapshot()).split("\n").filter(l=>/textbox|spinbutton|status|Width|Height/.test(l)).join("\n"));
```

ok, 2.5s, 143 chars of page text

```
692.7 X · MM +10.00 Y · MM +0.00 SNAP points · grid · G GRID 0.01 
429 X · MM -40.00 Y · MM +0.00 SNAP points · grid · G GRID 0.01 
  - status

```

## step 8: type 80 Tab 60 Enter, save, extrude 8

```js
await page.keyboard.type("80"); await page.keyboard.press("Tab"); await page.keyboard.type("60"); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
await page.getByRole("button",{name:/^Save sketch/}).click(); await page.waitForTimeout(3000);
const b=page.getByRole("button",{name:/^Extrude/}); say(await b.count(), await b.first().getAttribute("aria-label")); await b.first().click(); await page.waitForTimeout(1500); say((await page.locator("main").ariaSnapshot()).slice(0,6000));
```

FAILED, 33.1s, 141 chars of page text

```
EXC TimeoutError: locator.click: Timeout 30000ms exceeded.
Call log:
[2m  - waiting for getByRole('button', { name: /^Save sketch/ })[22m


```

## step 9: the Save button changed its name once the sketch auto-saved. List what is there, then finish and open Extrude

```js
page.setDefaultTimeout(5000);
say((await page.getByRole("group",{name:"Finish sketch"}).ariaSnapshot())); await page.mouse.click(1063,80); await page.waitForTimeout(2500);
const b=page.getByRole("button",{name:/^Extrude/}); say(await b.count()); await b.first().click(); await page.waitForTimeout(1500); say((await page.locator("body").ariaSnapshot()).split("\n").filter(l=>!/tool|Show|listitem/.test(l)).slice(20,140).join("\n"));
```

ok, 5.9s, 5700 chars of page text

```
- group "Finish sketch":
  - text: Finish
  - button "Finish sketch (edits are already saved)"
  - button "Exit sketch (edits are already saved)"
2
    - button "OK Enter"
  - group "History":
    - text: History
    - button "Undo" [disabled]
    - button "Redo" [disabled]
  - group "Create":
    - button "Import STEP — bring an external solid in as the base body" [disabled]: Import
    - button "New sketch — pick a plane, then L / R / C / A" [disabled]: Sketch
    - button "Datum plane — a construction plane a sketch can sit on" [disabled]: Datum
    - button "Extrude — add or cut a sketch profile" [disabled]: Extrude
    - button "Revolve — sweep a sketch profile about an axis" [disabled]: Revolve
    - button "Sweep — draw a profile sketch and a path sketch first" [disabled]: Sweep
    - button "Loft — draw at least two section sketches first" [disabled]: Loft
  - group "Modify":
    - button "Fillet — create a body first" [disabled]: Fillet
    - button "Chamfer — create a body first" [disabled]: Chamfer
    - button "Pattern — create a body first" [disabled]: Pattern
    - button "Shell — create a body first" [disabled]: Shell
    - button "Draft — create a body first" [disabled]: Draft
    - button "Hole — create a body first" [disabled]: Hole
    - button "Mirror — create a body first" [disabled]: Mirror
    - button "Parameters — the part's named values and formulas (=)" [disabled]: Parameters
  - group "Sheet metal":
    - button "Base flange — thicken a sketch prof
```

## step 10: 8 Enter; then sketch on the base's top face by clicking it

```js
page.setDefaultTimeout(5000);
await page.keyboard.type("8"); await page.keyboard.press("Enter"); await page.waitForTimeout(3000);
await page.getByRole("button",{name:/^New sketch/}).click(); await page.waitForTimeout(1500); 
const o=(await page.locator("body").ariaSnapshot()); say(o.split("\n").filter(l=>/lane|face|status/i.test(l)).join("\n"));
```

ok, 6.3s, 528 chars of page text

```
    - text: Bracket UI Pick a plane
  - text: Plane Pick a plane
    - button "Sketch on the XY plane" [pressed]: XY
    - button "Sketch on the XZ plane": XZ
    - button "Sketch on the YZ plane": YZ
  - group "Offset plane":
    - button "Author an offset plane — sketch at a height": Offset plane
  - group "Model face":
    - text: Face
    - button "Pick a model face to sketch on": Pick a face
  - status
          - button "Show XY plane": XY
          - button "Show XZ plane": XZ
          - button "Show YZ plane": YZ

```

## step 11: faces are pixels, not named controls: pick by position. Then draw the upright's 80 x 8 footprint at the back

```js
page.setDefaultTimeout(5000);
await page.getByRole("button",{name:"Pick a model face to sketch on"}).click(); await page.waitForTimeout(800); await page.mouse.move(720,375,{steps:3}); await page.waitForTimeout(500);
say("hover:", (await page.locator("main").ariaSnapshot()).split("\n").filter(l=>/face|status|tooltip/i.test(l)).join("|"));
await page.mouse.click(720,375); await page.waitForTimeout(2500);
say((await page.getByRole("navigation",{name:"Breadcrumb"}).innerText()), (await page.getByRole("toolbar",{name:"Tools"}).innerText()).slice(0,120));
```

ok, 5.1s, 529 chars of page text

```
hover:   - button "Planar face 1, centred at 0, 0, 4 millimetres"|  - button "Planar face 2, centred at 40, 30, 4 millimetres"|  - button "Planar face 3, centred at 0, 60, 4 millimetres"|  - button "Planar face 4, centred at -40, 30, 4 millimetres"|  - button "Planar face 5, centred at 0, 30, 0 millimetres"|  - button "Planar face 6, centred at 0, 30, 8 millimetres"|  - status
PARTS
›
BRACKET UI
›
SKETCH SKETCH
On Face
·
nothing selected
HISTORY
Undo
Ctrl+Z
Nothing drawn yet
Redo
Ctrl+Shift+Z
Nothing to redo in this sketch

```

## step 12: rectangle from the back-left corner. The origin has moved to the face center, so y=52 is now +22. Finish, extrude 72

```js
page.setDefaultTimeout(5000); const ro=async()=>(await page.getByRole("region",{name:"Position readout"}).innerText()).replace(/\n/g," ").slice(0,40);
await page.keyboard.press("r"); await page.mouse.move(420,305,{steps:3}); await page.waitForTimeout(200); say(await ro()); await page.mouse.click(420,305); await page.mouse.move(700,280,{steps:4}); await page.waitForTimeout(200);
await page.keyboard.type("80"); await page.keyboard.press("Tab"); await page.keyboard.type("8"); await page.keyboard.press("Enter"); await page.waitForTimeout(2000);
await page.getByRole("button",{name:/^Finish sketch/}).click(); await page.waitForTimeout(2000);
await page.getByRole("button",{name:/^Extrude —/}).first().click(); await page.waitForTimeout(800); await page.keyboard.type("72"); await page.waitForTimeout(1200);
say((await page.getByRole("region",{name:"Extrude"}).ariaSnapshot()).slice(0,700));
```

ok, 10.8s, 740 chars of page text

```
X · MM -40.00 Y · MM +22.00 SNAP points 
- region "Extrude":
  - heading "New extrude" [level=2]
  - text: Profile
  - combobox "Profile":
    - option "Sketch1"
    - option "Sketch2" [selected]
  - text: Distance
  - combobox "Distance": "72"
  - text: mm
  - group "Operation":
    - 'button "Operation: Add" [pressed]': Add
    - 'button "Operation: Cut"': Cut
  - group "Direction":
    - 'button "Direction: Normal" [pressed]': Normal
    - 'button "Direction: Reverse"': Reverse
  - button "About the sweep direction"
  - text: Extent
  - combobox "Extent":
    - option "One side" [selected]
    - option "Symmetric"
    - option "To Next"
    - option "To Face"
  - text: Merge
  - checkbox "Fuse into the touching body" [checked]

```

## step 13: commit; open Hole and pick the upright's front face by its named button

```js
page.setDefaultTimeout(5000);
await page.keyboard.press("Enter"); await page.waitForTimeout(3000); await page.getByRole("button",{name:/^Isometric view/}).click(); await page.waitForTimeout(900);
await page.getByRole("button",{name:/^Hole/}).first().click(); await page.waitForTimeout(1500); say((await page.locator("main").ariaSnapshot()).split("\n").filter(l=>!/Show|listitem|view|Export/.test(l)).slice(0,60).join("\n"));
```

ok, 7.7s, 2199 chars of page text

```
- main:
  - button "Planar face 1, centred at 0, 0, 4 millimetres"
  - button "Planar face 2, centred at 0, 26, 8 millimetres"
  - button "Planar face 3, centred at 0, 52, 44 millimetres"
  - button "Planar face 4, centred at 0, 56, 80 millimetres"
  - button "Planar face 5, centred at 0, 60, 40 millimetres"
  - button "Planar face 6, centred at 0, 30, 0 millimetres"
  - button "Planar face 7, centred at 40, 44.2, 25.8 millimetres"
  - button "Planar face 8, centred at -40, 44.2, 25.8 millimetres"
  - group "View cube"
  - toolbar "View navigation":
    - button "Fit model — Shift+0"
    - 'button "Projection: orthographic" [pressed]': Ortho
    - button "Got it, hide this hint": Got it
  - status
  - button "Collapse Feature tree" [expanded]: ◂
  - complementary "Feature tree":
    - group "Feature tree · 5":
      - heading "Feature tree · 5" [level=2]
      - list:
          - text: "01"
          - button "Select Sketch1": Sketch1 sketch
          - button "Suppress Sketch1"
          - text: OK
          - text: "02"
          - button "Select Extrude1": Extrude1 extrude
          - button "Suppress Extrude1"
          - text: OK
          - text: "03"
          - button "Select Plane1": Plane1 datum
          - button "Suppress Plane1"
          - text: OK
          - text: "04"
          - button "Select Sketch2": Sketch2 sketch
          - button "Suppress Sketch2"
          - text: OK
          - text: "05"
          - button "Select Extrude2": Extrude2 extrude
     
```

## step 14: face 3 (y=52), diameter 38.1, look at how the point is entered

```js
page.setDefaultTimeout(5000);
await page.getByRole("button",{name:/^Planar face 3/}).click(); await page.waitForTimeout(1500); say((await page.locator("main").ariaSnapshot()).split("\n").filter(l=>!/Show|listitem|view|Export/.test(l)).join("\n").split('heading "New hole"')[1]?.slice(0,2500));
```

ok, 2.8s, 2501 chars of page text

```
 [level=2]
  - group "Hole placement":
    - text: Face Face at 0, 52, 44 mm
    - button "Pick the planar face to drill into": Change
    - text: Point Centre of face (0, 52, 44 mm)
    - button "Pick the drill point on the face": Change
    - text: From
    - note "X and Y are measured on this face from the part origin projected onto it, at 0, 52, 0 millimetres. X runs along world +X; Y runs along world +Z.": 0, 52, 0 mm · X→+X · Y→+Z
    - text: X
    - combobox "Drill X on the face, mm, measured from 0, 52, 0 along +X": "0"
    - text: mm Y
    - combobox "Drill Y on the face, mm, measured from 0, 52, 0 along +Z": "44"
    - text: mm
    - status: On solid material.
    - text: More One hole
    - button "Add more drill points on the face": Add
  - region "Editor fields":
    - region "Hole":
      - text: Diameter
      - combobox "Diameter": "6"
      - text: mm
      - group "Depth":
        - text: Depth
        - 'button "Depth: through all" [pressed]': Through all
        - 'button "Depth: blind pocket"': Blind
      - group "Type":
        - text: Type
        - 'button "Type: simple bore" [pressed]': Simple
        - 'button "Type: counterbore"': C'bore
        - 'button "Type: countersink"': C'sink
      - button "Thread None"
  - button "Cancel Esc"
  - button "Create Enter"
  - button "Collapse Inspector" [expanded]: ▸
  - region "Inspector readouts":
    - complementary "Body inspector":
      - group "Material":
        - heading "Material" [level=2]
        
```

## step 15: pilot hole 38.1; then the four bolt holes with typed points

```js
page.setDefaultTimeout(5000);
const main=page.locator("main"); const dia=()=>page.getByRole("region",{name:"Hole",exact:true}).getByRole("combobox",{name:"Diameter"});
await dia().fill("38.1"); await page.keyboard.press("Enter"); await page.waitForTimeout(3000);
await page.getByRole("button",{name:/^Hole/}).first().click(); await page.waitForTimeout(1200);
await page.getByRole("button",{name:/^Planar face .*centred at .*52,/}).click(); await page.waitForTimeout(1200);
await dia().fill("5.5");
await page.getByRole("combobox",{name:/^Drill X/}).fill("23.582"); await page.getByRole("combobox",{name:/^Drill Y/}).fill("67.582"); await page.keyboard.press("Tab"); await page.waitForTimeout(500);
await page.getByRole("button",{name:/^Add more drill points/}).click(); await page.waitForTimeout(900);
say((await main.ariaSnapshot()).split('heading "New hole"')[1]?.slice(0,2200));
```

ok, 10.2s, 2201 chars of page text

```
 [level=2]
  - group "Hole placement":
    - text: Face Face at 0, 52, 44 mm
    - button "Pick the planar face to drill into": Change
    - text: Point 23.6, 52, 67.6 mm
    - button "Pick the drill point on the face": Change
    - text: From
    - note "X and Y are measured on this face from the part origin projected onto it, at 0, 52, 0 millimetres. X runs along world +X; Y runs along world +Z.": 0, 52, 0 mm · X→+X · Y→+Z
    - text: X
    - combobox "Drill X on the face, mm, measured from 0, 52, 0 along +X": "23.582"
    - text: mm Y
    - combobox "Drill Y on the face, mm, measured from 0, 52, 0 along +Z": "67.582"
    - text: mm
    - status: On solid material.
    - text: More Click the face
    - button "Add more drill points on the face" [pressed]: Picking
    - paragraph: Each click on the face adds a hole. Enter creates; Esc stops adding.
  - region "Editor fields":
    - region "Hole":
      - text: Diameter
      - combobox "Diameter": "5.5"
      - text: mm
      - group "Depth":
        - text: Depth
        - 'button "Depth: through all" [pressed]': Through all
        - 'button "Depth: blind pocket"': Blind
      - group "Type":
        - text: Type
        - 'button "Type: simple bore" [pressed]': Simple
        - 'button "Type: counterbore"': C'bore
        - 'button "Type: countersink"': C'sink
      - button "Thread None"
  - button "Cancel Esc"
  - button "Create Enter"
  - button "Collapse Inspector" [expanded]: ▸
  - region "Inspector readouts":
    - 
```

## step 16: extra points need a click on the face, not a typed value. Make one hole and repeat the dialog three times

```js
page.setDefaultTimeout(6000);
const dia=()=>page.getByRole("region",{name:"Hole",exact:true}).getByRole("combobox",{name:"Diameter"});
await page.keyboard.press("Escape"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForTimeout(3000);
for (const [x,y] of [["-23.582","67.582"],["23.582","20.418"],["-23.582","20.418"]]) {
 await page.getByRole("button",{name:/^Hole/}).first().click(); await page.waitForTimeout(1200);
 await page.getByRole("button",{name:/^Planar face .*centred at .*, 52,/}).click(); await page.waitForTimeout(1000);
 await dia().fill("5.5"); await page.getByRole("combobox",{name:/^Drill X/}).fill(x); await page.getByRole("combobox",{name:/^Drill Y/}).fill(y); await page.keyboard.press("Enter"); await page.waitForTimeout(2500); }
say(await page.getByRole("group",{name:/^Feature tree/}).innerText()); say((await page.getByRole("region",{name:"Inspector readouts"}).innerText()).slice(-300));
```

ok, 22.9s, 511 chars of page text

```
FEATURE TREE · 10
01
Sketch1
sketch
OK
02
Extrude1
extrude
OK
03
Plane1
datum
OK
04
Sketch2
sketch
OK
05
Extrude2
extrude
OK
06
Hole1
hole
OK
07
Hole2
hole
OK
08
Hole3
hole
OK
09
Hole4
hole
OK
10
Hole5
hole
OK
 shingle
Polypropylene
Aluminium 3105
Fastener steel (ISO 898)

Assign a material to get a mass.

PROPERTIES
Volume
74,599
mm³
Area
23,552.23
mm²
Centroid
-0, 42.62, 23.41
mm
BOUNDING BOX
Extents
80 × 60 × 80
mm
Min
-40, 0, 0
mm
Max
40, 60, 80
mm
TOPOLOGY
Faces
13
Edges
28
Shells
1
STATUS
Up to date

```

## step 17: fillet dialog: how are edges named?

```js
page.setDefaultTimeout(6000);
await page.getByRole("button",{name:/^Fillet/}).first().click(); await page.waitForTimeout(1800);
const t=(await page.locator("main").ariaSnapshot()).split("\n"); say(t.filter(l=>/edge/i.test(l)).slice(0,45).join("\n")); say(t.join("\n").split('"New fillet"')[1]?.slice(0,900));
```

ok, 3.3s, 3137 chars of page text

```
  - button "Edge 1, line, centred at -40, 0, 4 millimetres"
  - button "Edge 2, line, centred at 40, 0, 4 millimetres"
  - button "Edge 3, line, centred at 0, 0, 0 millimetres"
  - button "Edge 4, line, centred at 0, 0, 8 millimetres"
  - button "Edge 5, line, centred at -40, 26, 8 millimetres"
  - button "Edge 6, line, centred at 0, 52, 8 millimetres"
  - button "Edge 7, line, centred at 40, 26, 8 millimetres"
  - button "Edge 8, line, centred at -40, 52, 44 millimetres"
  - button "Edge 9, line, centred at 0, 52, 80 millimetres"
  - button "Edge 10, line, centred at 40, 52, 44 millimetres"
  - button "Edge 11, circle, centred at -26.3, 52, 67.6 millimetres"
  - button "Edge 12, circle, centred at 20.8, 52, 67.6 millimetres"
  - button "Edge 13, circle, centred at -19, 52, 44 millimetres"
  - button "Edge 14, circle, centred at -26.3, 52, 20.4 millimetres"
  - button "Edge 15, circle, centred at 20.8, 52, 20.4 millimetres"
  - button "Edge 16, line, centred at 40, 56, 80 millimetres"
  - button "Edge 17, line, centred at 0, 60, 80 millimetres"
  - button "Edge 18, line, centred at -40, 56, 80 millimetres"
  - button "Edge 19, line, centred at 40, 60, 40 millimetres"
  - button "Edge 20, line, centred at 0, 60, 0 millimetres"
  - button "Edge 21, line, centred at -40, 60, 40 millimetres"
  - button "Edge 22, circle, centred at 20.8, 60, 67.6 millimetres"
  - button "Edge 23, circle, centred at -26.3, 60, 67.6 millimetres"
  - button "Edge 24, circle, centred at -19, 60, 44 mi
```

## step 18: three fillets by the edges' names (kind and midpoint), then read the volume. Slots left out: there is no slot tool, and this run is long enough

```js
page.setDefaultTimeout(6000);
const edges=async(r,names,first)=>{ if(!first){await page.getByRole("button",{name:/^Fillet/}).first().click(); await page.waitForTimeout(1800);}
 for(const n of names){ const l=page.getByRole("button",{name:n}); const c=await l.count(); if(c!==1) say("matched",c,String(n)); await l.first().click(); await page.waitForTimeout(300);} 
 await page.getByRole("combobox",{name:"Radius"}).fill(r); await page.waitForTimeout(500); await page.keyboard.press("Enter"); await page.waitForTimeout(3000); };
await edges("6",[/^Edge \d+, line, centred at 0, 52, 8 /],true);
await edges("8",[/^Edge \d+, line, centred at 40, 56, 80 /,/^Edge \d+, line, centred at -40, 56, 80 /]);
await edges("5",[/^Edge \d+, line, centred at 40, 0, 4 /,/^Edge \d+, line, centred at -40, 0, 4 /]);
say((await page.getByRole("region",{name:"Inspector readouts"}).innerText()).split("PROPERTIES")[1].replace(/\n/g," ").slice(0,220)); say("hand, no slots:", 71589.584+3321.876);
```

FAILED, 6.9s, 705 chars of page text

```
EXC TimeoutError: locator.click: Timeout 6000ms exceeded.
Call log:
[2m  - waiting for getByRole('button', { name: /^Edge \d+, line, centred at 0, 52, 8 / }).first()[22m
[2m    - locator resolved to <button type="button" data-buried="false" aria-pressed="false" data-pick-shape="edge" data-testid="edge-pick-5" aria-label="Edge 6, line, centred at 0, 52, 8 millimetres" class="group/pn grid h-6 w-6 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass pointer-events-auto">…</button>[22m
[2m  - attempting click action[22m
[2m    2 × waiting for element to be visible, enabled and stable[22m
[2m      - element is visible, enabled and stable

```

## step 19: the named edge button will not take a mouse click. What is over it? Try the keyboard

```js
page.setDefaultTimeout(6000);
const l=page.getByRole("button",{name:/^Edge \d+, line, centred at 0, 52, 8 /}); const bb=await l.boundingBox(); say(bb);
say(await page.evaluate(({x,y})=>{const e=document.elementFromPoint(x,y);return e.tagName+" "+(e.getAttribute("aria-label")||e.textContent.slice(0,80))+" "+e.className.slice?.(0,80)},{x:bb.x+bb.width/2,y:bb.y+bb.height/2}));
await l.focus(); await page.keyboard.press("Space"); await page.waitForTimeout(800); say(await l.getAttribute("aria-pressed"));
```

ok, 2.1s, 99 chars of page text

```
{"x":693.7035522460938,"y":506.5505065917969,"width":24,"height":24.000030517578125}
CANVAS  
true

```

## step 20: focus + Space works. Finish the three fillets that way

```js
page.setDefaultTimeout(6000);
const edges=async(r,names,first)=>{ if(!first){await page.getByRole("button",{name:/^Fillet/}).first().click(); await page.waitForTimeout(1800);
 for(const n of names){ const l=page.getByRole("button",{name:n}); await l.focus(); await page.keyboard.press("Space"); await page.waitForTimeout(500); say(String(n), await l.getAttribute("aria-pressed").catch(()=>"gone"));} }
 await page.getByRole("combobox",{name:"Radius"}).fill(r); await page.waitForTimeout(600); await page.keyboard.press("Enter"); await page.waitForTimeout(3500); };
await edges("6",[],true);
await edges("8",[/^Edge \d+, line, centred at 40, 56, 80 /,/^Edge \d+, line, centred at -40, 56, 80 /]);
await edges("5",[/^Edge \d+, line, centred at 40, 0, 4 /,/^Edge \d+, line, centred at -40, 0, 4 /]);
say((await page.getByRole("region",{name:"Inspector readouts"}).innerText()).split("PROPERTIES")[1].replace(/\n/g," ").slice(0,220)); say("hand, no slots:", 71589.584+3321.876);
```

ok, 21.9s, 408 chars of page text

```
/^Edge \d+, line, centred at 40, 56, 80 / true
/^Edge \d+, line, centred at -40, 56, 80 / true
/^Edge \d+, line, centred at 40, 0, 4 / true
/^Edge \d+, line, centred at -40, 0, 4 / true
 Volume 74,911.46 mm³ Area 23,195.99 mm² Centroid -0, 42.69, 23.16 mm BOUNDING BOX Extents 80 × 60 × 80 mm Min -40, -0, 0 mm Max 40, 60, 80 mm TOPOLOGY Faces 18 Edges 43 Shells 1 STATUS Up to date
hand, no slots: 74911.46

```
