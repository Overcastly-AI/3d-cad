---
title: Loft compared with FreeCAD, Fusion 360, SolidWorks and Onshape
description: How Loft, an open-source CAD program that you host yourself, differs from FreeCAD, Fusion 360, SolidWorks and Onshape, and where each of them is the better choice.
---

# Loft compared with FreeCAD, Fusion 360, SolidWorks and Onshape

<!--@include: ../README.md#compare-->

## Side by side

|                   | Loft                 | FreeCAD                    | Onshape                                         |
| ----------------- | -------------------- | -------------------------- | ----------------------------------------------- |
| License           | Open source, MIT     | Open source, LGPL          | Commercial                                      |
| Price             | Free                 | Free                       | Free for public work; from $1,500 a user a year |
| Runs in           | A web browser        | Windows, macOS and Linux   | A web browser                                   |
| CAM               | No                   | Yes                        | From the Professional plan up                   |
| Simulation        | No                   | Finite elements            | From the Professional plan up: static and modal |
| Freeform surfaces | No                   | Yes                        | Yes                                             |
| Sheet metal       | Built in             | With an add-on             | Built in                                        |
| Scripting         | Python, from outside | Python, inside the program | FeatureScript, and a REST API                   |

Read on December 31, 2026, from FreeCAD's [home](https://www.freecad.org/),
[features](https://www.freecad.org/features/),
[download](https://www.freecad.org/download/) and
[add-ons](https://www.freecad.org/download/addons/) pages, and Onshape's
[plans](https://www.onshape.com/en/pricing), [platform](https://www.onshape.com/en/platform)
and [CAM Studio](https://www.onshape.com/en/features/cam-studio) pages. The prices are
Onshape's own, in US dollars.

Fusion 360 and SolidWorks are not in the table, because we could not read enough of
their makers' pages that day to fill it.

## Where each is better

**FreeCAD** does more. It opens many more kinds of file, IGES among them, and has
CAM and finite element analysis. Choose it if you want an open-source program for
more of the job, on one computer.

**Onshape** is the closest to Loft in how you use it, and is well ahead of it. Teams
can [branch a design and merge the results](https://www.onshape.com/en/features/branch-merge-cad).
Your designs are kept on Onshape's servers, and on the free plan they are public.
Choose it if that, or the price, suits you.

**SolidWorks** has parts, assemblies, drawings, sheet metal and framing, and
[a family of products](https://www.solidworks.com/) around them for simulation, data
management and manufacturing. Choose it, or **Fusion 360**, when your living depends
on your CAD today.

**Loft** is the one to choose when CAD must run in a browser and the designs must
stay on your own machine, or when you want to read and change the code. It is
pre-release: see [what is missing](./index.md#what-is-missing).

## Moving parts between them

Loft reads and writes STEP, which carries the shape but not the steps that made it.
You can add features to an imported part, but you cannot change its old dimensions.
Loft does not open Fusion 360, SolidWorks, Onshape or FreeCAD files.
