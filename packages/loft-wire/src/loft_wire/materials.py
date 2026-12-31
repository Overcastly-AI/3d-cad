"""Material + density vocabulary — the single home of "what a body is made of".

docs/design/materials.md is the decision record. Two rules carry this module:

1. **Mass is DERIVED, never stored.** ``mass = volume x density`` is computed
   exactly where the other mass properties are computed
   (``geometry.kernel.properties``), from the same measured volume, so the two
   can never drift. Nothing persists a mass.
2. **A body with no material has NO mass — absent, not zero.** Every mass field
   on the wire is ``float | None`` and ``None`` means "unknown, because nothing
   has said what this is made of". ``0.0`` would be a claim about a real body
   (a massless one), which is a lie; a default steel would be a different lie.
   Consumers must render absence as absence.

Canonical units mirror the length convention (docs/design/units.md): storage and
the kernel speak canonical **millimetres**, so the canonical mass unit is the
one that falls out of ``mm^3 x kg/m^3`` — **grams**. Display units (g / kg / lb)
are a presentation concern owned by ``packages/design``, exactly like the
mm-per-unit length factors; py-kit never converts for display.
"""

import uuid
from collections.abc import Mapping
from typing import Literal, cast, get_args

from pydantic import BaseModel, ConfigDict, Field, model_validator

from loft_wire.casework import CaseworkItem
from loft_wire.custom_materials import (
    MAX_USER_MATERIALS,
    CustomMaterial,
    CustomMaterialKey,
    custom_key,
)
from loft_wire.foundation import FoundationItem
from loft_wire.lumber import LumberProfile
from loft_wire.opening_units import OpeningUnitSize
from loft_wire.roofing import RoofingItem
from loft_wire.sheet_goods import SheetGood, SheetSize
from loft_wire.siding import SidingProduct

#: The built-in material library keys (v1). A closed literal, so an unknown
#: material is a parse error at the boundary rather than a silent "no mass"
#: three services later. A material of a person's own is the other branch of
#: :data:`MaterialRef`.
MaterialKey = Literal[
    "steel_1018",
    "stainless_304",
    "aluminium_6061",
    "brass_c360",
    "abs",
    "pla",
    "nylon_6",
    "spf_lumber",
    "dfl_lumber",
    "southern_pine_pt",
    "white_oak",
    "lvl",
    "glulam_dfl",
    "osb",
    "plywood",
    "steel_a992",
    "concrete",
    "pvc",
    "glass",
    "steel_a615",
    "steel_f1554",
    "gypsum",
    "melamine",
    "xps_foam",
    "fibre_cement",
    "western_red_cedar",
    "asphalt_shingle",
    "polypropylene",
    "aluminium_3105",
    "steel_fastener",
    "aluminium_2024",
    "aluminium_5052",
    "aluminium_7075",
    "aluminium_a356",
    "steel_1045",
    "steel_a36",
    "steel_4130",
    "steel_4140",
    "stainless_303",
    "stainless_316",
    "stainless_17_4",
    "tool_steel_a2",
    "tool_steel_d2",
    "tool_steel_o1",
    "tool_steel_h13",
    "iron_gray",
    "iron_ductile",
    "bronze_c932",
    "bronze_c954",
    "bronze_c510",
    "copper_c110",
    "titanium_grade_2",
    "titanium_6al_4v",
    "zinc_zamak_3",
    "magnesium_az31b",
    "acetal",
    "polycarbonate",
    "acrylic",
    "peek",
    "ptfe",
    "hdpe",
    "uhmw_pe",
    "petg",
    "tpu",
    "rubber_neoprene",
]

#: What a body can be made of: a library material, or one of the document's own
#: copies (:attr:`MaterialAssignment.custom`).
MaterialRef = MaterialKey | CustomMaterialKey

#: The groups a picker lists materials under, in its order.
MaterialGroup = Literal[
    "Aluminum",
    "Carbon and alloy steel",
    "Stainless steel",
    "Tool steel",
    "Cast iron",
    "Copper alloys",
    "Titanium",
    "Zinc and magnesium",
    "Plastics",
    "Rubber",
    "Wood",
    "Glass",
    "Building products",
]


class Material(BaseModel):
    """One library material: its key, display name, and density.

    Density is the ONLY physical property v1 models, because mass is the only
    thing we claim to report. Thermal/elastic properties would be an unbacked
    promise until something computes with them (design §1).
    """

    key: MaterialKey
    name: str = Field(description="Display name, e.g. 'Aluminum 6061'")
    group: MaterialGroup = Field(description="The group a picker lists it under")
    also: list[str] = Field(
        default_factory=list[str],
        description="Other names it is searched by, e.g. 'Ti64', 'chromoly'",
    )
    construction: bool = Field(
        default=False,
        description="A building product: a picker offers it only with the "
        "Construction add-on on, or where it is in use already",
    )
    density_kg_m3: float = Field(
        gt=0,
        description="Density (kg/m^3). Handbook NOMINAL value — a production "
        "part uses its supplier's certificate, not this table.",
    )
    source: str = Field(
        description="Where the density comes from (standard, table, and the "
        "moisture content for wood), so a user can check it."
    )


# Densities are handbook nominal values at room temperature, rounded to the
# 3 significant figures every MCAD system ships as its default (ASM Metals
# Reference Book / MatWeb typical values for the metals; resin/filament
# datasheet typicals for the polymers). They are DEFAULTS, not measurements:
# a real 6061 extrusion is 2.70 +/- a hair, and a printed part is lighter than
# solid PLA because it is not solid. Written kg/m^3 so the numbers are the ones
# an engineer recognises (2700 = 2.70 g/cm^3).
#
# Building materials (LUMBER-MATERIALS, RESEARCH §23). Sawn lumber is the
# species group's specific gravity G from the AWC NDS (2018) Table 12.3.3A
# (oven-dry weight and volume), taken to density at 12 % moisture content with
# the Wood Handbook (FPL-GTR-190, 2010) ch. 4 relations:
#   G_b = G_0 / (1 + 0.265 G_0)                      basic (green volume)
#   G_M = G_b / (1 - 0.265 a G_b),  a = (30 - M)/30  at M % moisture
#   rho = 1000 G_M (1 + M/100)  kg/m^3
# SPF G_0 0.42 -> 450.35, DF-L 0.50 -> 531.81, southern pine 0.55 -> 582.07,
# white oak 0.73 -> 758.88 (timber-frame pegs, TIMBER-FRAME).
# packages/loft-wire/tests/test_lumber.py re-derives each one. The engineered
# and structural entries are the design unit weights their industries publish
# (lb/ft^3 x 16.0185 = kg/m^3).
_PCF = "lb/ft^3"
_LIBRARY: tuple[Material, ...] = (
    Material(
        key="steel_1018",
        name="Steel (AISI 1018)",
        group="Carbon and alloy steel",
        also=["mild steel", "low-carbon", "cold-rolled", "CRS"],
        density_kg_m3=7870.0,
        source="ASM Metals Reference Book, typical",
    ),
    Material(
        key="stainless_304",
        name="Stainless steel (AISI 304)",
        group="Stainless steel",
        also=["18-8", "SS304", "1.4301"],
        density_kg_m3=8000.0,
        source="ASM Metals Reference Book, typical",
    ),
    Material(
        key="aluminium_6061",
        name="Aluminum 6061",
        group="Aluminum",
        also=["6061-T6", "AL6061"],
        density_kg_m3=2700.0,
        source="ASM Metals Reference Book, typical",
    ),
    Material(
        key="brass_c360",
        name="Brass (C360)",
        group="Copper alloys",
        also=["360 brass", "free-machining brass"],
        density_kg_m3=8500.0,
        source="ASM Metals Reference Book, typical",
    ),
    Material(
        key="abs",
        name="ABS",
        group="Plastics",
        also=["acrylonitrile butadiene styrene"],
        density_kg_m3=1040.0,
        source="Resin datasheet, typical",
    ),
    Material(
        key="pla",
        name="PLA",
        group="Plastics",
        also=["polylactic acid", "filament", "3D print"],
        density_kg_m3=1240.0,
        source="Resin datasheet, typical",
    ),
    Material(
        key="nylon_6",
        name="Nylon (PA6)",
        group="Plastics",
        also=["polyamide", "PA6", "nylon 6"],
        density_kg_m3=1140.0,
        source="Resin datasheet, typical",
    ),
    Material(
        key="spf_lumber",
        name="Spruce-pine-fir (SPF) lumber",
        group="Wood",
        also=["2x4", "stud"],
        construction=True,
        density_kg_m3=450.0,
        source="AWC NDS 2018 Table 12.3.3A G = 0.42; Wood Handbook ch. 4, "
        "at 12% moisture content",
    ),
    Material(
        key="dfl_lumber",
        name="Douglas fir-larch lumber",
        group="Wood",
        also=["doug fir"],
        construction=True,
        density_kg_m3=532.0,
        source="AWC NDS 2018 Table 12.3.3A G = 0.50; Wood Handbook ch. 4, "
        "at 12% moisture content",
    ),
    Material(
        key="southern_pine_pt",
        name="Southern pine, pressure-treated",
        group="Wood",
        also=["PT", "treated lumber", "yellow pine"],
        construction=True,
        density_kg_m3=582.0,
        source="AWC NDS 2018 Table 12.3.3A G = 0.55; Wood Handbook ch. 4, "
        "at 12% moisture content (kiln-dried after treatment; preservative "
        "retention, under 1%, not included)",
    ),
    Material(
        key="white_oak",
        name="White oak",
        group="Wood",
        also=["hardwood"],
        density_kg_m3=759.0,
        source="AWC NDS 2018 Table 12.3.3A G = 0.73; Wood Handbook ch. 4, "
        "at 12% moisture content",
    ),
    Material(
        key="lvl",
        name="LVL (laminated veneer lumber)",
        group="Wood",
        also=["microlam"],
        construction=True,
        density_kg_m3=673.0,
        source=f"Manufacturer design weight, 42 {_PCF} (1.9E-2.0E LVL)",
    ),
    Material(
        key="glulam_dfl",
        name="Glulam (Douglas fir)",
        group="Wood",
        also=["glued laminated"],
        construction=True,
        density_kg_m3=561.0,
        source=f"APA/AWC glulam design weight, 35 {_PCF}",
    ),
    # Sheet goods (SHEATHING): the panel weights APA publishes, typical for
    # the species and resin of US structural panels.
    Material(
        key="osb",
        name="OSB (oriented strand board)",
        group="Wood",
        construction=True,
        density_kg_m3=641.0,
        source=f"APA typical panel weight, 40 {_PCF}",
    ),
    Material(
        key="plywood",
        name="Plywood (softwood, structural)",
        group="Wood",
        also=["ply"],
        density_kg_m3=577.0,
        source=f"APA typical panel weight, 36 {_PCF}",
    ),
    Material(
        key="steel_a992",
        name="Structural steel (ASTM A992)",
        group="Carbon and alloy steel",
        also=["wide flange", "I-beam", "W-shape"],
        density_kg_m3=7850.0,
        source=f"AISC Steel Construction Manual, 490 {_PCF}",
    ),
    Material(
        key="concrete",
        name="Concrete (normal-weight, reinforced)",
        group="Building products",
        also=["cement"],
        construction=True,
        density_kg_m3=2400.0,
        source=f"ASCE 7-16 Table C3.1-2, reinforced stone concrete, 150 {_PCF}",
    ),
    # Window and door units (OPENING-UNITS, RESEARCH §23): a vinyl window's
    # frame and its glazing. The frame body is the frame's envelope, so it
    # weighs as solid PVC (an upper bound on a hollow extrusion).
    Material(
        key="pvc",
        name="Rigid PVC (vinyl)",
        group="Plastics",
        also=["polyvinyl chloride", "PVC-U"],
        density_kg_m3=1400.0,
        source="Rigid (unplasticized) PVC datasheet, typical (ISO 1183)",
    ),
    Material(
        key="glass",
        name="Glass (soda-lime)",
        group="Glass",
        also=["float glass", "window glass"],
        density_kg_m3=2500.0,
        source="ASTM C1036 float glass, typical 2500 kg/m^3",
    ),
    # Foundation items (SLAB): listed, not drawn (loft_wire.foundation), so
    # they carry no mass; the key is what a rebar stick or bolt is priced as.
    Material(
        key="steel_a615",
        name="Reinforcing steel (ASTM A615)",
        group="Building products",
        also=["rebar"],
        construction=True,
        density_kg_m3=7850.0,
        source=f"CRSI Manual of Standard Practice, 490 {_PCF}",
    ),
    Material(
        key="steel_f1554",
        name="Anchor-bolt steel (ASTM F1554)",
        group="Building products",
        also=["anchor bolt"],
        construction=True,
        density_kg_m3=7850.0,
        source=f"AISC Steel Construction Manual, 490 {_PCF}",
    ),
    # Gypsum board (INTERIOR-WALLS, RESEARCH §23): the dead load ASCE 7 tabulates,
    # 0.55 psf per 1/8 in of thickness, so 4.4 psf per inch: 52.8 lb/ft^3.
    Material(
        key="gypsum",
        name="Gypsum board",
        group="Building products",
        also=["drywall", "sheetrock"],
        construction=True,
        density_kg_m3=846.0,
        source=f"ASCE 7-16 Table C3.1-1a, gypsum board 0.55 psf per 1/8 in, "
        f"52.8 {_PCF}",
    ),
    # Casework (CASEWORK, RESEARCH §23): melamine-faced particleboard, the
    # carcass panel a frameless shop cuts beside cabinet plywood.
    Material(
        key="melamine",
        name="Melamine (faced particleboard)",
        group="Building products",
        also=["particleboard"],
        construction=True,
        density_kg_m3=721.0,
        source=f"ANSI A208.1 grade M-2 particleboard, typical 45 {_PCF}",
    ),
    # Rigid foam (OPENING-UPDATE, RESEARCH §23): the foam of an insulated
    # header ("Two plies, foam between"), extruded polystyrene at ASTM C578
    # Type IV's minimum density, the 25 psi board framers buy for it.
    Material(
        key="xps_foam",
        name="Rigid foam (XPS)",
        group="Building products",
        also=["extruded polystyrene", "insulation"],
        construction=True,
        density_kg_m3=23.2,
        source=f"ASTM C578 Type IV extruded polystyrene, minimum 1.45 {_PCF}",
    ),
    # Siding and trim (SIDING-TRIM, RESEARCH §23). Fibre cement: James
    # Hardie's HardiePlank 8.25 x 5/16 weighs 2.3 lb per ft² of wall at its
    # 7 in exposure, so a board's own face weighs 2.3 x 7 / 8.25 lb/ft² at
    # 5/16 in: 75 lb/ft^3. Western red cedar (siding, trim) is the Western
    # Cedars group by the wood relations above, G_0 0.36 -> 388.37.
    Material(
        key="fibre_cement",
        name="Fiber cement",
        group="Building products",
        also=["siding"],
        construction=True,
        density_kg_m3=1200.0,
        source=f"James Hardie HardiePlank 8.25 x 5/16, 2.3 lb/ft² of wall at "
        f"7 in exposure: 75 {_PCF}",
    ),
    Material(
        key="western_red_cedar",
        name="Western red cedar",
        group="Wood",
        also=["siding"],
        construction=True,
        density_kg_m3=388.0,
        source="AWC NDS 2018 Table 12.3.3A Western Cedars G = 0.36; Wood "
        "Handbook ch. 4, at 12% moisture content",
    ),
    # Roofing (ROOFING, RESEARCH §23): listed, not drawn (loft_wire.roofing),
    # so they carry no mass; the key is what a bundle, roll or stick is
    # priced as. Asphalt shingles by their binder, the asphaltum ASCE 7
    # tabulates; synthetic underlayment is woven polypropylene; drip edge
    # is roll-formed 3105 aluminium coil.
    Material(
        key="asphalt_shingle",
        name="Asphalt shingle",
        group="Building products",
        also=["roofing"],
        construction=True,
        density_kg_m3=1300.0,
        source=f"ASCE 7-16 Table C3.1-2, asphaltum, 81 {_PCF}",
    ),
    Material(
        key="polypropylene",
        name="Polypropylene",
        group="Plastics",
        also=["PP"],
        density_kg_m3=905.0,
        source="Polypropylene homopolymer datasheet, typical (ISO 1183)",
    ),
    Material(
        key="aluminium_3105",
        name="Aluminum 3105",
        group="Aluminum",
        also=["flashing", "drip edge"],
        construction=True,
        density_kg_m3=2720.0,
        source="Aluminum Association, Aluminum Standards and Data: 3105, 2.72 g/cm^3",
    ),
    # Library fasteners (FASTENER-LIBRARY, RESEARCH §36): carbon and alloy
    # steel of the ISO 898-1 and 898-2 property classes, at the 7.85 kg/dm^3
    # fastener weight tables are computed with.
    Material(
        key="steel_fastener",
        name="Fastener steel (ISO 898)",
        group="Carbon and alloy steel",
        also=["bolt", "screw", "nut", "grade 8.8"],
        density_kg_m3=7850.0,
        source=f"AISC Steel Construction Manual, 490 {_PCF}; the 7.85 kg/dm^3 "
        "of the published ISO 4762 weight tables",
    ),
    # What a machine shop cuts, casts, molds and prints (MATERIALS-MECHANICAL).
    # Each density was read from the source it names, 2026-12-31. A lb/in^3
    # value is times 27 679.9, to 3 significant figures.
    Material(
        key="aluminium_2024",
        name="Aluminum 2024",
        group="Aluminum",
        also=["2024-T3", "2024-T351", "AL2024"],
        density_kg_m3=2780.0,
        source="Aluminum Association Teal Sheets, nominal density of 2024, 2.78 g/cm^3",
    ),
    Material(
        key="aluminium_5052",
        name="Aluminum 5052",
        group="Aluminum",
        also=["5052-H32", "sheet", "AL5052"],
        density_kg_m3=2680.0,
        source="Aluminum Association Teal Sheets, nominal density of 5052, 2.68 g/cm^3",
    ),
    Material(
        key="aluminium_7075",
        name="Aluminum 7075",
        group="Aluminum",
        also=["7075-T6", "7075-T651", "AL7075"],
        density_kg_m3=2810.0,
        source="Aluminum Association Teal Sheets, nominal density of 7075, 2.81 g/cm^3",
    ),
    Material(
        key="aluminium_a356",
        name="Aluminum A356 (cast)",
        group="Aluminum",
        also=["A356-T6", "356", "casting"],
        density_kg_m3=2680.0,
        source="MIL-HDBK-5J Table 3.9.5.0(b), A356.0 casting, 0.097 lb/in^3",
    ),
    Material(
        key="steel_1045",
        name="Steel (AISI 1045)",
        group="Carbon and alloy steel",
        also=["medium-carbon", "C45"],
        density_kg_m3=7870.0,
        source="AZoM datasheet, AISI 1045, 7.87 g/cm^3",
    ),
    Material(
        key="steel_a36",
        name="Steel (ASTM A36)",
        group="Carbon and alloy steel",
        also=["mild steel", "hot-rolled", "HRS", "plate"],
        density_kg_m3=7850.0,
        source="AZoM datasheet, ASTM A36, 7.85 g/cm^3",
    ),
    Material(
        key="steel_4130",
        name="Steel (AISI 4130)",
        group="Carbon and alloy steel",
        also=["chromoly", "chrome-moly", "Cr-Mo"],
        density_kg_m3=7850.0,
        source="AZoM datasheet, AISI 4130 (UNS G41300), 7.85 g/cm^3",
    ),
    Material(
        key="steel_4140",
        name="Steel (AISI 4140)",
        group="Carbon and alloy steel",
        also=["chromoly", "chrome-moly", "Cr-Mo", "42CrMo4"],
        density_kg_m3=7850.0,
        source="AZoM datasheet, AISI 4140 (UNS G41400), 7.85 g/cm^3",
    ),
    Material(
        key="stainless_303",
        name="Stainless steel (AISI 303)",
        group="Stainless steel",
        also=["free-machining stainless", "SS303", "1.4305"],
        density_kg_m3=8030.0,
        source="AZoM datasheet, stainless steel grade 303 (UNS S30300), 8027 kg/m^3",
    ),
    Material(
        key="stainless_316",
        name="Stainless steel (AISI 316)",
        group="Stainless steel",
        also=["316L", "marine grade", "SS316", "1.4401"],
        density_kg_m3=8000.0,
        source="PNNL-15870 Rev. 2, Steel, Stainless 316, 8.00 g/cm^3",
    ),
    Material(
        key="stainless_17_4",
        name="Stainless steel (17-4 PH)",
        group="Stainless steel",
        also=["630", "SS630", "H900", "1.4542"],
        density_kg_m3=7810.0,
        source="ATI 17-4 technical data sheet, condition H 900, 7.81 g/cm^3",
    ),
    Material(
        key="tool_steel_a2",
        name="Tool steel A2",
        group="Tool steel",
        also=["AISI A2", "air-hardening"],
        density_kg_m3=7860.0,
        source="Hudson Tool Steel, A2 technical data, 7861 kg/m^3",
    ),
    Material(
        key="tool_steel_d2",
        name="Tool steel D2",
        group="Tool steel",
        also=["AISI D2", "die steel"],
        density_kg_m3=7700.0,
        source="Hudson Tool Steel, D2 technical data, 7695 kg/m^3",
    ),
    Material(
        key="tool_steel_o1",
        name="Tool steel O1",
        group="Tool steel",
        also=["AISI O1", "oil-hardening", "drill rod"],
        density_kg_m3=7830.0,
        source="Hudson Tool Steel, O1 technical data, 7833 kg/m^3",
    ),
    Material(
        key="tool_steel_h13",
        name="Tool steel H13",
        group="Tool steel",
        also=["AISI H13", "hot-work"],
        density_kg_m3=7800.0,
        source="AZoM datasheet, H13 tool steel, 7.80 g/cm^3",
    ),
    Material(
        key="iron_gray",
        name="Gray cast iron",
        group="Cast iron",
        also=["class 30", "class 40"],
        density_kg_m3=7150.0,
        source="PNNL-15870 Rev. 2, Iron, Cast (gray), 7.15 g/cm^3",
    ),
    Material(
        key="iron_ductile",
        name="Ductile iron",
        group="Cast iron",
        also=["nodular iron", "65-45-12", "SG iron"],
        density_kg_m3=7100.0,
        source="Ductile Iron Society, Ductile Iron Data, p. 3-59, 7.1 g/cm^3",
    ),
    Material(
        key="bronze_c932",
        name="Bronze (C932, bearing)",
        group="Copper alloys",
        also=["SAE 660", "bushing", "C93200"],
        density_kg_m3=8910.0,
        source="Copper Development Association, alloy C93200, specific gravity 8.91",
    ),
    Material(
        key="bronze_c954",
        name="Aluminum bronze (C954)",
        group="Copper alloys",
        also=["C95400"],
        density_kg_m3=7450.0,
        source="Copper Development Association, alloy C95400, specific gravity 7.45",
    ),
    Material(
        key="bronze_c510",
        name="Phosphor bronze (C510)",
        group="Copper alloys",
        also=["C51000", "spring"],
        density_kg_m3=8860.0,
        source="Copper Development Association, alloy C51000, specific gravity 8.86",
    ),
    Material(
        key="copper_c110",
        name="Copper (C110)",
        group="Copper alloys",
        also=["ETP", "C11000", "electrolytic"],
        density_kg_m3=8910.0,
        source="Copper Development Association, alloy C11000, specific gravity 8.91",
    ),
    Material(
        key="titanium_grade_2",
        name="Titanium (grade 2)",
        group="Titanium",
        also=["commercially pure", "CP titanium", "Ti"],
        density_kg_m3=4510.0,
        source="MIL-HDBK-5J Table 5.2.1.0(b), commercially pure Ti, 0.163 lb/in^3",
    ),
    Material(
        key="titanium_6al_4v",
        name="Titanium (Ti-6Al-4V)",
        group="Titanium",
        also=["Ti64", "Ti-64", "Ti-6-4", "grade 5"],
        density_kg_m3=4430.0,
        source="MIL-HDBK-5J Table 5.4.1.0(b), Ti-6Al-4V, 0.160 lb/in^3",
    ),
    Material(
        key="zinc_zamak_3",
        name="Zinc (Zamak 3)",
        group="Zinc and magnesium",
        also=["ZP3", "die-cast", "ZA"],
        density_kg_m3=6600.0,
        source="International Zinc Association, alloy ZP3, specific gravity 6.6",
    ),
    Material(
        key="magnesium_az31b",
        name="Magnesium AZ31B",
        group="Zinc and magnesium",
        also=["Mg"],
        density_kg_m3=1770.0,
        source="MIL-HDBK-5J Table 4.2.1.0(b), AZ31B, 0.0639 lb/in^3",
    ),
    Material(
        key="acetal",
        name="Acetal (Delrin)",
        group="Plastics",
        also=["POM", "polyoxymethylene", "Celcon"],
        density_kg_m3=1425.0,
        source="NIST STAR database, polyoxymethylene, 1.425 g/cm^3",
    ),
    Material(
        key="polycarbonate",
        name="Polycarbonate",
        group="Plastics",
        also=["PC", "Lexan", "Makrolon"],
        density_kg_m3=1200.0,
        source="NIST STAR database, polycarbonate, 1.20 g/cm^3",
    ),
    Material(
        key="acrylic",
        name="Acrylic",
        group="Plastics",
        also=["PMMA", "Plexiglas", "Lucite", "Perspex"],
        density_kg_m3=1190.0,
        source="NIST STAR database, polymethyl methacrylate, 1.19 g/cm^3",
    ),
    Material(
        key="peek",
        name="PEEK",
        group="Plastics",
        also=["polyetheretherketone"],
        density_kg_m3=1300.0,
        source="Victrex PEEK 450G datasheet, crystalline, 1.30 g/cm^3 (ISO 1183)",
    ),
    Material(
        key="ptfe",
        name="PTFE (Teflon)",
        group="Plastics",
        also=["polytetrafluoroethylene"],
        density_kg_m3=2200.0,
        source="NIST STAR database, polytetrafluoroethylene, 2.20 g/cm^3",
    ),
    Material(
        key="hdpe",
        name="HDPE",
        group="Plastics",
        also=["high-density polyethylene", "PE300", "PE"],
        density_kg_m3=947.0,
        source="Direct Plastics datasheet, HDPE natural (PE300), 0.947 g/cm^3",
    ),
    Material(
        key="uhmw_pe",
        name="UHMW polyethylene",
        group="Plastics",
        also=["UHMWPE", "PE1000", "Tivar"],
        density_kg_m3=930.0,
        source="Direct Plastics datasheet, UHMWPE, 0.930 g/cm^3",
    ),
    Material(
        key="petg",
        name="PETG",
        group="Plastics",
        also=["filament", "3D print", "copolyester"],
        density_kg_m3=1270.0,
        source="Prusament PETG technical data sheet, 1.27 g/cm^3 (ISO 1183)",
    ),
    Material(
        key="tpu",
        name="TPU (flexible)",
        group="Plastics",
        also=["thermoplastic polyurethane", "filament", "3D print"],
        density_kg_m3=1190.0,
        source="NinjaTek NinjaFlex 85A technical data sheet, 1.19 g/cm^3 (ASTM D792)",
    ),
    Material(
        key="rubber_neoprene",
        name="Neoprene rubber",
        group="Rubber",
        also=["chloroprene", "CR", "gasket", "O-ring"],
        density_kg_m3=1230.0,
        source="NIST STAR database, rubber, neoprene, 1.23 g/cm^3",
    ),
)

_GROUPS: tuple[MaterialGroup, ...] = get_args(MaterialGroup)

#: The library in display order: by group, building products last in each.
#: A tuple, so no caller can mutate the shared table.
MATERIALS: tuple[Material, ...] = tuple(
    sorted(
        _LIBRARY,
        key=lambda material: (_GROUPS.index(material.group), material.construction),
    )
)

#: Key -> material, for O(1) density lookup. Immutable view of the same objects.
MATERIALS_BY_KEY: Mapping[MaterialKey, Material] = {m.key: m for m in _LIBRARY}


class MaterialLibraryResponse(BaseModel):
    """The built-in material library, served so no client hardcodes a density.

    The picker needs names + densities, and a second copy of the table in TS
    would be a DRY violation that silently drifts (CLAUDE.md). One table, in
    py-kit, served over the API.

    ``profiles`` is the section library members are cut from (US lumber,
    ``loft_wire.lumber``), served beside the materials as SolidWorks serves
    weldment profiles beside its material database.
    """

    materials: list[Material]
    profiles: list[LumberProfile] = Field(
        description="Lumber sections: nominal name and actual dressed size."
    )
    sheet_goods: list[SheetGood] = Field(
        description="Sheet products (SHEATHING): a material at a thickness, "
        "e.g. '7/16 OSB'."
    )
    sheet_sizes: list[SheetSize] = Field(
        description="The sheets they are sold in, shortest first: 4x8, 4x9, "
        "4x10, 4x12 (each product in its own: gypsum board in 4x8 and 4x12)."
    )
    opening_units: list[OpeningUnitSize] = Field(
        default_factory=list[OpeningUnitSize],
        description="Window and door units by call size (OPENING-UNITS): "
        "what a unit price is keyed by ('window_3040') and its frame material.",
    )
    foundation_items: list[FoundationItem] = Field(
        default_factory=list[FoundationItem],
        description="Foundation items (SLAB): ready-mix concrete per cubic "
        "yard, #4 rebar per 20 ft stick and 1/2 in anchor bolts Each, keyed "
        "as a price-book profile ('rebar_4').",
    )
    casework_items: list[CaseworkItem] = Field(
        default_factory=list[CaseworkItem],
        description="Edge banding and cabinet hardware (CASEWORK): what a "
        "casework price is keyed by ('hinge', 'slide_22'), its unit and the "
        "materials it is sold in.",
    )
    siding_products: list[SidingProduct] = Field(
        default_factory=list[SidingProduct],
        description="Siding products (SIDING-TRIM): what a siding price is "
        "keyed by ('vinyl_d4'), its material, how it is sold (a 12 ft board "
        "Each, or vinyl per square) and what one covers.",
    )
    roofing_items: list[RoofingItem] = Field(
        default_factory=list[RoofingItem],
        description="Roofing items (ROOFING): shingles by the bundle, "
        "underlayment by the roll, drip edge by the 10 ft stick, starter and "
        "ridge cap by the foot, keyed as a price-book profile ('drip_edge').",
    )


class BodyMaterialAssignment(BaseModel):
    """A per-BODY material override, keyed by the body's §MB-0 identity.

    ``base_feature_id`` is the id of the feature that CREATED the body — the
    same key ``EvaluationState.bodies`` and
    :class:`~loft_wire.features.BodyLumpInfo` use — so an override survives
    edits to other features the way any body reference does. An override naming
    a body the tree no longer produces is inert (it matches nothing); it is not
    an error, because a rolled-back tree legitimately hides the body for a while.
    """

    base_feature_id: uuid.UUID = Field(
        description="Id of the feature that created the body (its MB-0 identity)"
    )
    material: MaterialRef = Field(
        description="Material for THIS body only: a library key, or 'custom:<id>' "
        "for one in the assignment's `custom`"
    )


class MaterialAssignment(BaseModel):
    """What a document is made of: one default + per-body overrides (design §2).

    A multi-body part legitimately mixes materials (a steel pin in an aluminum
    housing), so a single document-level material would be wrong for exactly the
    parts mass matters most on. The resolution rule is one line — an override
    wins over the default (:func:`resolve_body_material`) — and lives here so
    every consumer resolves identically.

    ``default_material: None`` with no overrides is the HONEST empty state a new
    document starts in: no material anywhere, therefore no mass anywhere.
    """

    model_config = ConfigDict(frozen=True)

    default_material: MaterialRef | None = Field(
        default=None,
        description="Material for every body without an override; null means "
        "the document has no material, so its mass is UNKNOWN (not zero).",
    )
    bodies: list[BodyMaterialAssignment] = Field(
        default_factory=list["BodyMaterialAssignment"],
        description="Per-body overrides; at most one entry per base_feature_id.",
    )

    custom: list[CustomMaterial] = Field(
        default_factory=list[CustomMaterial],
        max_length=MAX_USER_MATERIALS,
        exclude_if=lambda copies: not copies,
        description="A whole copy of every material of the user's own that is "
        "named above; left out while there is none. An edit of the original "
        "does not change it.",
    )

    @model_validator(mode="after")
    def _names_what_it_holds(self) -> "MaterialAssignment":
        """Every ``custom:`` name has its copy, once: without one the body would
        have no mass, and with two its mass would depend on their order."""
        held = {custom_key(copy.id) for copy in self.custom}
        if len(held) != len(self.custom):
            raise ValueError("Two custom materials have the same id.")
        named = {self.default_material, *(entry.material for entry in self.bodies)}
        missing = sorted(
            name for name in named if name and name not in MATERIALS_BY_KEY
        )
        for name in missing:
            if name not in held:
                raise ValueError(f"{name} is not among the custom materials.")
        return self

    def in_use(self) -> "MaterialAssignment":
        """Without the copies nothing names any more."""
        named = {self.default_material, *(entry.material for entry in self.bodies)}
        kept = [copy for copy in self.custom if custom_key(copy.id) in named]
        return self.model_copy(update={"custom": kept})

    @model_validator(mode="after")
    def _reject_duplicate_bodies(self) -> "MaterialAssignment":
        """One override per body — a duplicate is a malformed assignment.

        Silently letting "last wins" through would make the resolved mass depend
        on array order, which is exactly the class of nondeterminism RESEARCH §9
        forbids; rejecting it at the boundary keeps resolution order-free.
        """
        seen: set[uuid.UUID] = set()
        for entry in self.bodies:
            if entry.base_feature_id in seen:
                raise ValueError(
                    f"duplicate material override for body {entry.base_feature_id}"
                )
            seen.add(entry.base_feature_id)
        return self


#: A document with nothing assigned — the honest default for every new part.
EMPTY_MATERIAL_ASSIGNMENT = MaterialAssignment()


def resolve_body_material(
    assignment: MaterialAssignment | None, base_feature_id: uuid.UUID
) -> MaterialRef | None:
    """THE resolution rule: a body's override, else the document default, else none.

    One implementation (CLAUDE.md DRY) — the kernel, the assembly roll-up and any
    future BOM all ask this, none of them re-derive it. ``None`` out means the
    body has no material, so it has no mass.
    """
    if assignment is None:
        return None
    for entry in assignment.bodies:
        if entry.base_feature_id == base_feature_id:
            return entry.material
    return assignment.default_material


def with_member_materials(
    assignment: MaterialAssignment | None,
    members: Mapping[uuid.UUID, MaterialKey | None],
) -> MaterialAssignment | None:
    """The assignment geometry evaluates with: *assignment* plus each plugin
    member's own material (RESEARCH §23, DECK).

    A generated member is cut from a material its plugin names (a joist of
    pressure-treated pine), as a SolidWorks weldment member carries its
    profile's material: so a member body takes that material over the
    document default, and the user's own per-body override still wins over
    both. *members* maps each member body's id (its creating feature) to its
    material, in tree order; ``None`` there leaves the body to the default.
    The stored assignment is never changed: this is derived per evaluation,
    so a regenerated member keeps following its plugin's input.
    """
    chosen = {
        entry.base_feature_id
        for entry in (assignment or EMPTY_MATERIAL_ASSIGNMENT).bodies
    }
    extra = [
        BodyMaterialAssignment(base_feature_id=body, material=material)
        for body, material in members.items()
        if material is not None and body not in chosen
    ]
    if not extra:
        return assignment
    base = assignment or EMPTY_MATERIAL_ASSIGNMENT
    return MaterialAssignment(
        default_material=base.default_material,
        bodies=[*base.bodies, *extra],
        custom=base.custom,
    )


def material_of(
    assignment: MaterialAssignment | None, material: MaterialRef | None
) -> Material | CustomMaterial | None:
    """The name and density of what *assignment* calls *material*: its own copy,
    else the library's. THE lookup: nothing else turns a name into a density."""
    if material is None:
        return None
    for copy in () if assignment is None else assignment.custom:
        if custom_key(copy.id) == material:
            return copy
    return MATERIALS_BY_KEY[cast(MaterialKey, material)]


def density_kg_m3(
    material: MaterialRef | None, assignment: MaterialAssignment | None = None
) -> float | None:
    """Density of a material; ``None`` in → ``None`` out (no material)."""
    found = material_of(assignment, material)
    return None if found is None else found.density_kg_m3


#: Grams per (mm^3 x kg/m^3): 1 kg/m^3 = 1e-6 g/mm^3. The ONE mass conversion
#: constant in the codebase — canonical mm^3 in, canonical grams out.
GRAMS_PER_MM3_KG_M3 = 1e-6


def mass_g(volume_mm3: float, density: float | None) -> float | None:
    """``volume x density`` → grams, or ``None`` when there is no density.

    The single mass computation (CLAUDE.md DRY): every mass on the wire comes
    through here, so a mass can never disagree with the volume it was derived
    from. Deterministic — two float multiplies, no accumulation order to vary.
    """
    if density is None:
        return None
    return volume_mm3 * density * GRAMS_PER_MM3_KG_M3
