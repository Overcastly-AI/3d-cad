
## step 1: a bar I did not write: 'move the holes 5 mm toward the edge'. What is there?

```python
from ag import *
s = conn(st); p = s.part(st.plate3)
for f in p.features():
    d = f.feature.params.model_dump(exclude_none=True)
    if f.feature.type == "hole": print(f.name, d["position"], d.get("extra_positions"), d["diameter_mm"], d["depth"], d.get("face_x_mm"), "face n", d["face"]["selector"]["signature"]["normal"], "anchor", d["face"]["feature_id"])
    elif f.feature.type == "sketch": print(f.name, [(e.id, e.kind, [(v.x, v.y) for k, v in e if hasattr(v, "x")], getattr(e, "radius", None)) for e in f.feature.params.entities])
    else: print(f.name, d)
print(p.mass_properties())
```

ok, 0.3s, 2 calls, 1208 chars back

```
Sketch1 [('e1', 'line', [(0.0, 0.0), (100.0, 0.0)], None), ('e2', 'line', [(100.0, 0.0), (100.0, 40.0)], None), ('e3', 'line', [(100.0, 40.0), (0.0, 40.0)], None), ('e4', 'line', [(0.0, 40.0), (0.0, 0.0)], None)]
Extrude1 {'profile': {'kind': 'feature', 'feature_id': UUID('e9a3e7e7-01ca-418f-af1a-02997225edc7')}, 'distance_mm': 14.0, 'operation': 'add', 'direction': 'normal', 'merge': True}
Hole1 {'x': 50.0, 'y': 20.0, 'z': 10.0, 'id': 'p0'} None 30.0 {'kind': 'through_all'} None face n {'x': 0.0, 'y': 0.0, 'z': 1.0} anchor 870b4746-8b2a-4287-a98e-1cfc084e81c4
Hole2 {'x': 18.0, 'y': 20.0, 'z': 10.0, 'id': 'p0'} None 7.0 {'kind': 'through_all'} None face n {'x': 0.0, 'y': 0.0, 'z': 1.0} anchor 870b4746-8b2a-4287-a98e-1cfc084e81c4
Hole3 {'x': 82.0, 'y': 20.0, 'z': 10.0, 'id': 'p0'} None 6.6 {'kind': 'through_all'} None face n {'x': 0.0, 'y': 0.0, 'z': 1.0} anchor 870b4746-8b2a-4287-a98e-1cfc084e81c4
volume=45086.23278513521 surface_area=12278.518553627668 centroid=Vec3(x=50.04245441354795, y=20.0, z=7.000000000000001) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=0.0, y=0.0, z=0.0), max=Vec3(x=100.0, y=40.0, z=14.0)) topology=TopologyCounts(faces=9, edges=18, shells=1)
```

## step 2: reading: the two small holes move outward along X (18 -> 13, 82 -> 87), the center bore is equidistant and stays. Nothing says which holes the user meant, so this is a guess to state

```python
from ag import *
s = conn(st); p = s.part(st.plate3); b = p.mass_properties()
for n, x in (("Hole2", 13), ("Hole3", 87)):
    f = next(f for f in p.features() if f.name == n); q = f.feature.params.position; upd(p, n, position=q.model_copy(update={"x": x}))
ev = look(p, "after"); a = ev.properties
print("volume same?", b.volume, a.volume, "| wall left to the end: ", 13-3.5, 100-87-3.3)
print(sorted((round(f.cylinder.radius_mm, 2), f.cylinder.axis_origin.x, f.cylinder.axis_origin.y) for f in overlay(p).faces if f.cylinder))
```

ok, 0.5s, 10 calls, 205 chars back

```
after 45086.233 faces 9 [] [] ['durable', 'durable', 'durable']
volume same? 45086.23278513521 45086.23278513521 | wall left to the end:  9.5 9.7
[(3.3, 87.0, 20.0), (3.5, 13.0, 20.0), (15.0, 50.0, 20.0)]
```

## step 3: how far can it go before it breaks, and does the app say so? 5 mm more, then 12 mm more

```python
from ag import *
s = conn(st); p = s.part(st.plate3)
for x in (8, 5, 3, 1, -5):
    q = next(f for f in p.features() if f.name == "Hole2").feature.params.position; upd(p, "Hole2", position=q.model_copy(update={"x": x}))
    ev = look(p, f"x={x} edge wall {x-3.5}"); print("   ", [x.error.message for x in ev.result.features if x.error])
q = next(f for f in p.features() if f.name == "Hole2").feature.params.position; upd(p, "Hole2", position=q.model_copy(update={"x": 13})); look(p, "restored")
```

ok, 1.4s, 24 calls, 817 chars back

```
x=8 edge wall 4.5 45086.233 faces 9 [] [] ['durable', 'durable', 'durable']
    []
x=5 edge wall 1.5 45086.233 faces 9 [] [] ['durable', 'durable', 'durable']
    []
x=3 edge wall -0.5 45103.315 faces 10 [] [] ['durable', 'durable', 'durable']
    []
x=1 edge wall -2.5 45258.975 faces 10 [] [] ['durable', 'durable', 'durable']
    []
x=-5 edge wall -8.5 46103.983 faces 7 [] ['hole_off_body', 'waiting_for_feature'] ['durable']
    ['The hole misses the body, so it removes no material: its point may be off the face, or it may drill into empty space. Move the point onto solid material.', 'This feature was not built: a feature before it failed, and without it Loft cannot tell for certain which face or edge was picked. Fix that feature first.']
restored 45086.233 faces 9 [] [] ['durable', 'durable', 'durable']
```
