---
title: Loft compared with FreeCAD, Fusion 360, SolidWorks and Onshape
description: How Loft, an open-source CAD program that you host yourself, differs from FreeCAD, Fusion 360, SolidWorks and Onshape, and where each of them is the better choice.
---

# Loft compared with FreeCAD, Fusion 360, SolidWorks and Onshape

<!--@include: ../README.md#compare-->

## Side by side

|                   | Loft                         | FreeCAD                            | Onshape                                |
| ----------------- | ---------------------------- | ---------------------------------- | -------------------------------------- |
| License           | Open source, MIT             | Open source                        | Commercial, with a free plan           |
| Runs in           | A web browser                | A program on Windows, macOS, Linux | A web browser                          |
| Your files are on | Your own computer or server  | Your own computer                  | Onshape's servers                      |
| Private designs   | Yes                          | Yes                                | On paid plans; free designs are public |
| Several accounts  | Yes, on one server           | No accounts                        | Yes                                    |
| CAM               | No                           | Yes                                | Yes                                    |
| Simulation        | No                           | Yes, finite elements               | Yes                                    |
| Freeform surfaces | No                           | Yes                                | Yes                                    |
| Sheet metal       | Built in                     | With an add-on                     | Built in                               |
| Version history   | Named versions of parts      | Files that you manage              | Versions, branches and merging         |
| Scripting         | Python, from outside the app | Python, inside the app             | FeatureScript, and a web API           |

## Where each is better

**FreeCAD** does more. It opens many more kinds of file, IGES among them, and
has CAM and finite element analysis. It needs no server. Choose it if you want an
open-source program for more of the job, on one computer.

**Onshape** is the closest to Loft in how you use it, and is well ahead of it. Teams
can work on branches of a design and merge them. Choose it if the cloud and its
price, or public designs, suit you.

**Fusion 360 and SolidWorks** are the ones to use when your living depends on it
today, or when your customers send you their files.

**Loft** is the one to choose when CAD must run in a browser and the designs must
stay on your own machine, or when you want to read and change the code. It is
pre-release: see [what is missing](./index.md#what-is-missing).

## Moving parts between them

Loft reads and writes STEP, which carries the shape but not the steps that made it.
You can add features to an imported part, but you cannot change its old dimensions.
Loft does not open Fusion 360, SolidWorks, Onshape or FreeCAD files.
