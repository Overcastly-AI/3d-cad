
## step 1: the lightened plate: 'it's too heavy, take out 20%'. What is there, and what does it weigh?

```python
from ag import *
s = conn(st); p = s.part(st.plate2)
for f in p.features():
    d = f.feature.params.model_dump(exclude_none=True)
    if f.feature.type == "sketch": print(f.name, d["plane"], [(e.id, e.kind, [(round(v.x,3), round(v.y,3)) for k, v in e if hasattr(v, "x")], getattr(e, "radius", None)) for e in f.feature.params.entities], len(d["constraints"]))
    elif f.feature.type == "hole": print(f.name, d["position"], d["diameter_mm"], d["depth"])
    else: print(f.name, d)
m = p.mass_properties(); print(m); print("target volume", m.volume*.8)
for f in overlay(p).faces:
    if f.cylinder: print("r", round(f.cylinder.radius_mm,3), "at", f.cylinder.axis_origin.x, f.cylinder.axis_origin.y, f.cylinder.concave)
    elif f.planar: print("n", tuple(round(c,2) for c in (f.signature.normal.x,f.signature.normal.y,f.signature.normal.z)), "area", round(f.signature.area_mm2,1), "at", tuple(round(c,1) for c in (f.signature.centroid.x,f.signature.centroid.y,f.signature.centroid.z)))
```

ok, 0.5s, 4 calls, 1697 chars back

```
Sketch1 {'kind': 'datum_plane', 'plane': 'XY'} [('e1', 'line', [(0.0, 0.0), (100.0, 0.0)], None), ('e2', 'line', [(100.0, 0.0), (100.0, 100.0)], None), ('e3', 'line', [(100.0, 100.0), (0.0, 100.0)], None), ('e4', 'line', [(0.0, 100.0), (0.0, 0.0)], None)] 0
Extrude1 {'profile': {'kind': 'feature', 'feature_id': UUID('45fe7d2f-a3cd-4d7b-85af-87983d994c91')}, 'distance_mm': 14.0, 'operation': 'add', 'direction': 'normal', 'merge': True}
Sketch2 {'kind': 'datum_plane', 'plane': 'XY'} [('v1', 'circle', [(25.0, 25.0)], 20.0), ('v2', 'circle', [(75.0, 25.0)], 20.0), ('v3', 'circle', [(25.0, 75.0)], 20.0), ('v4', 'circle', [(75.0, 75.0)], 20.0)] 0
Extrude2 {'profile': {'kind': 'feature', 'feature_id': UUID('dcc8f27e-4d58-49e9-a2b4-905a98a98220')}, 'distance_mm': 14.0, 'operation': 'cut', 'direction': 'normal', 'merge': True}
Hole1 {'x': 50.0, 'y': 25.0, 'z': 10.0, 'id': 'p0'} 6.0 {'kind': 'through_all'}
volume=69232.48388523635 surface_area=22791.416167690728 centroid=Vec3(x=50.00000000000001, y=50.14293892553693, z=7.000000000000002) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=0.0, y=0.0, z=0.0), max=Vec3(x=100.0, y=100.0, z=14.0)) topology=TopologyCounts(faces=11, edges=22, shells=1)
target volume 55385.98710818908
n (0.0, -1.0, -0.0) area 1400.0 at (50.0, 0.0, 7.0)
n (1.0, -0.0, -0.0) area 1400.0 at (100.0, 50.0, 7.0)
n (-0.0, 1.0, -0.0) area 1400.0 at (50.0, 100.0, 7.0)
n (-1.0, -0.0, -0.0) area 1400.0 at (0.0, 50.0, 7.0)
n (-0.0, -0.0, -1.0) area 4945.2 at (50.0, 50.1, 0.0)
n (0.0, 0.0, 1.0) area 4945.2 at (50.0, 50.1, 14.0)
r 20.0 at 25.0 25.0 True
r 20.0 at 25.0 75.0 True
r 20.0 at 75.0 25.0 True
r 20.0 at 75.0 75.0 True
r 3.0 at 50.0 25.0 True
```

## step 2: obvious route: open up the four lightening holes. Solve for the radius that gives exactly -20% by hand, apply it

```python
from ag import *
s = conn(st); p = s.part(st.plate2); m0 = p.mass_properties().volume; st.m0 = m0
r = math.sqrt((10000 - math.pi*9 - .8*m0/14) / (4*math.pi)); print("radius", r)
f = next(f for f in p.features() if f.name == "Sketch2"); st.sk2 = f.feature.model_dump_json()
upd(p, "Sketch2", entities=[e.model_copy(update={"radius": r}) for e in f.feature.params.entities])
ev = look(p, "bigger holes"); print("ratio", ev.properties.volume/m0)
```

ok, 0.4s, 5 calls, 101 chars back

```
radius 21.879326842750334
bigger holes 55385.987 faces 11 [] [] ['durable']
ratio 0.8000000000000007
```

## step 3: right mass, every feature ok, no warning. Check thin spots by hand: big hole to big hole, big hole to Hole1, big hole to the outside

```python
from ag import *
s = conn(st); p = s.part(st.plate2)
c = [(f.cylinder.axis_origin.x, f.cylinder.axis_origin.y, f.cylinder.radius_mm) for f in overlay(p).faces if f.cylinder]
print("thinnest between holes", min((math.dist(a[:2], b[:2])-a[2]-b[2], a, b) for i, a in enumerate(c) for b in c[:i])); print("to outside", min(min(x, y, 100-x, 100-y)-r for x, y, r in c))
```

ok, 0.2s, 2 calls, 128 chars back

```
thinnest between holes (0.12067315724966576, (50.0, 25.0, 3.0), (25.0, 25.0, 21.879326842750334))
to outside 3.1206731572496658
```

## step 4: 0.12 mm of metal beside Hole1: useless. Undo that; take it from the thickness instead (14 -> 11.2, both extrudes)

```python
from ag import *
from loft_wire.features import SketchFeature
s = conn(st); p = s.part(st.plate2)
p.update_feature(next(f for f in p.features() if f.name == "Sketch2").id, feature=SketchFeature.model_validate_json(st.sk2))
upd(p, "Extrude1", distance_mm=11.2); look(p, "only Extrude1 changed"); upd(p, "Extrude2", distance_mm=11.2)
ev = look(p, "both"); print("ratio", ev.properties.volume/st.m0, "bending stiffness ratio", .8**3)
print("mass", ev.properties.mass_g, "(no material set, so 'too heavy' cannot be answered in grams)")
```

ok, 0.6s, 8 calls, 241 chars back

```
only Extrude1 changed 55385.987 faces 11 [] [] ['durable']
both 55385.987 faces 11 [] [] ['durable']
ratio 0.7999999999999998 bending stiffness ratio 0.5120000000000001
mass None (no material set, so 'too heavy' cannot be answered in grams)
```
