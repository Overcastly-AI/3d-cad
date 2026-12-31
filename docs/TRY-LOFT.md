# Try Loft

## The invitation (paste into an email)

> I am helping to build Loft, a free, open-source CAD program that runs in your
> web browser. It is unfinished, and some things in it will not work. Would you
> give it 30 minutes: a short look around, one small bracket, and then a part of
> your own? The faults you hit, and the places where you get stuck, are what we
> most want to hear about. Please keep using your normal CAD for real work.

## Getting in

1. The founder runs Loft by [Quickstart, Option A](./QUICKSTART.md#option-a--docker-compose-self-hosting).
   There is no public Loft site. On that computer the address is
   `http://localhost:8080`; to let others in from elsewhere, read
   [Operations, section 7](./OPERATIONS.md) first.
2. The founder gives the tester that address, this page, and someone to ask.
3. The tester opens the address, clicks **Create account**, and types an email and
   a password. Loft sends no email to check it, so a made-up address is fine.

## The session

**5 minutes: look around.** Type a name and click **Create first part**. Drag to
turn the view, scroll to zoom, right-drag to slide. Click anything.

**15 minutes: this bracket, in mm.** Hover over a button to see its name.

<!-- #region step-1 -->

1. **Sketch** on **XY**: a rectangle 90 (X) x 60 (Y), centered on the origin
   (**Center rectangle**), and four Ø7 holes, each 10 from its two nearest edges.
   **Finish sketch**, then **Extrude** 10 up.

<!-- #endregion step-1 -->

<!-- #region step-2 -->

2. On the plate's top face, sketch a Ø30 circle at the center. **Extrude** it 20.

<!-- #endregion step-2 -->

<!-- #region step-3 -->

3. On top of that boss, sketch a Ø16 circle at the center. **Extrude** with
   **Cut** and the extent **Through All**, down through the plate.

<!-- #endregion step-3 -->

<!-- #region step-4 -->

4. Click **Isometric view**. **Fillet** the plate's two upright corner edges on
   the FRONT side at 8. Leave the back corners square.

<!-- #endregion step-4 -->

<!-- #region step-5 -->

5. Read the volume at the right, on the **Whole part** line: **60,291.24 mm³**.

<!-- #endregion step-5 -->

<!-- #region step-6 -->

6. Now the plate must be 12 thick. Click **Extrude1** in the list at the left,
   then **Edit**, and change 10 to 12. The boss should ride up, still 20 tall,
   and the volume should be **70,326.3 mm³**.

<!-- #endregion step-6 -->

If either volume is different, write down what you see.

**10 minutes: a part of your own.** Pick something simple from your bench or your
last job. It need not be finished. Stop when the time is up.
To keep it, click its name at the top, then **Save a .loft copy**.

## Eight questions

1. Where did you get stuck?
2. What did you look for and not find?
3. Did Loft ever show you something wrong, or lose your work?
4. Did both bracket volumes match? If not, what did you get?
5. What was slower than in the CAD you use now? What was faster?
6. How far did you get with your own part, and what stopped you?
7. Would you use Loft for a real job tomorrow? If not, what is the one reason?
8. Would you come back for a second part?

## What the founder sends back

Copy this form once per tester. **No personal data goes in the repository:** no
names, emails, employers, or drawings that belong to someone else.

```text
Tester (a letter only), trade, usual CAD:
Bracket: finished? minutes? volumes before and after:
Own part: what kind? finished? minutes?
Stuck at (their words, worst first):
Wrong shape, lost work or crash (what they did just before):
Use it tomorrow? Come back? The one reason:
```
