
## step 1: a housing I did not write. 'Make the wall 1 mm thicker'. First: what is it?

```python
from ag import *
s = conn(st); p = s.part(st.enc)
t = p.tree().model_dump_json(); print(len(t), "chars of tree JSON"); print(len(overlay(p).model_dump_json()), "chars of overlay JSON")
for f in p.features():
    d = f.feature.params.model_dump(exclude_none=True); 
    print(f.name, {k: v for k, v in d.items() if k not in ("entities","constraints")} if len(str(d))<4000 else {k: str(v)[:200] for k, v in d.items() if k not in ("entities","constraints")})
print(p.parameters()); print(p.mass_properties())
```

ok, 0.6s, 6 calls, 2609 chars back

```
7287 chars of tree JSON
151277 chars of overlay JSON
Sketch1 {'plane': {'kind': 'datum_plane', 'plane': 'XY'}}
Extrude1 {'profile': {'kind': 'feature', 'feature_id': UUID('ad1921db-b7f4-4062-be27-2f8c42f2fbb7')}, 'distance_mm': 35.0, 'operation': 'add', 'direction': 'normal', 'merge': True}
Shell1 {'thickness_mm': 2.0, 'faces': {'kind': 'faces', 'refs': [{'kind': 'subshape', 'feature_id': UUID('c43f7ad1-d301-47d4-a781-d2f8b4941c08'), 'subshape_type': 'face', 'selector': {'selector_version': 1, 'signature': {'subshape_type': 'face', 'surface': 'plane', 'normal': {'x': 0.0, 'y': 0.0, 'z': 1.0}, 'centroid': {'x': 60.0, 'y': 40.0, 'z': 35.0}, 'area_mm2': 9600.0, 'outer_area_mm2': 9600.0, 'outer_centroid': {'x': 60.0, 'y': 40.0, 'z': 35.0}, 'outer_perimeter_mm': 400.0, 'topo_name': 'c43f7ad1-d301-47d4-a781-d2f8b4941c08:end'}}}]}}
Datum1 {'kind': 'offset', 'base': 'XY', 'offset_mm': 2.0, 'flip': False}
Sketch2 {'plane': {'kind': 'feature', 'feature_id': UUID('adfec55d-876c-4217-989b-bc40c5b26f3d')}}
Extrude2 {'profile': {'kind': 'feature', 'feature_id': UUID('7ee0a424-c15a-408d-b9cf-422f64bdb634')}, 'distance_mm': 12.0, 'operation': 'add', 'direction': 'normal', 'merge': True}
Sketch3 {'plane': {'kind': 'feature', 'feature_id': UUID('adfec55d-876c-4217-989b-bc40c5b26f3d')}}
Extrude3 {'profile': {'kind': 'feature', 'feature_id': UUID('ab8cd400-8501-4a33-aa52-423b34d3c7af')}, 'distance_mm': 31.0, 'operation': 'add', 'direction': 'normal', 'merge': True}
Fillet1 {'edges': {'kind': 'between', 'a': {'features': [{'kind': 'feature', 'feature_id': UUID('c893a307-716c-4b60-9420-9218d689e42e')}], 'faces': []}, 'b': {'features': [], 'faces': [{'kind': 'subshape', 'feature_id': UUID('a31c84bc-2f4f-41db-bfdb-59a15aa1d0fe'), 'subshape_type': 'face', 'selector': {'selector_version': 1, 'signature': {'subshape_type': 'face', 'surface': 'plane', 'normal': {'x': 0.0, 'y': 0.0, 'z': 1.0}, 'centroid': {'x': 15.918767645684149, 'y': 40.0, 'z': 2.0}, 'area_mm2': 2005.4309799870503, 'outer_area_mm2': 2082.4, 'outer_centroid': {'x': 15.700000000000003, 'y': 40.0, 'z': 2.0}, 'outer_perimeter_mm': 206.8, 'topo_name': 'aab6ca9a-f6cb-4978-8823-cc1ff1d13d6e:offset:c43f7ad1-d301-47d4-a781-d2f8b4941c08:start/44ec3bba530070fed5a1467f615a037b'}}}]}, 'convexity': 'concave'}, 'radius_mm': 0.5}
[]
volume=54254.29871996648 surface_area=55648.3660993152 centroid=Vec3(x=60.000000000000064, y=39.99999999999998, z=11.36192123553214) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=0.0, y=0.0, z=0.0), max=Vec3(x=120.0, y=80.0, z=35.0)) topology=TopologyCounts(faces=43, edges=104, shells=1)
```

## step 2: obvious edit: Shell1 thickness 2 -> 3. Look at what comes back

```python
from ag import *
s = conn(st); p = s.part(st.enc); st.enc_v = p.tree_version
before = p.mass_properties()
f = next(f for f in p.features() if f.name == "Shell1")
r = p.update_feature(f.id, feature=f.feature.model_copy(update={"params": f.feature.params.model_copy(update={"thickness_mm": 3.0})}))
ev = p.evaluate(); a = ev.properties
print([(x.status, x.error and x.error.code, getattr(x, "warnings", None)) for x in ev.result.features])
print("volume", before.volume, "->", a.volume, "faces", before.topology.faces, "->", a.topology.faces, "bbox", a.bounding_box)
```

ok, 1.1s, 5 calls, 310 chars back

```
[('ok', None, None), ('ok', None, None), ('ok', None, None), ('ok', None, None), ('ok', None, None), ('ok', None, None), ('ok', None, None), ('ok', None, None), ('ok', None, None)]
volume 54254.29871996648 -> 74573.3412007769 faces 43 -> 35 bbox min=Vec3(x=0.0, y=0.0, z=0.0) max=Vec3(x=120.0, y=80.0, z=35.0)
```

## step 3: all green, but did the ribs and bosses keep their height above the floor? The floor moved from z=2 to z=3 and they are drawn on Datum1 at z=2. Read the sketches to work it out

```python
from ag import *
s = conn(st); p = s.part(st.enc)
for f in p.features():
    if f.feature.type == "sketch":
        print(f.name, [(e.kind, e.id, [ (k, v if not hasattr(v,'x') else (v.x, v.y)) for k, v in e if k not in ('kind','id','construction')]) for e in f.feature.params.entities], len(f.feature.params.constraints), "constraints")
for f in overlay(p).faces:
    if f.planar and f.signature.normal.z > 0.99: print("up-facing z=%.2f area %.1f at (%.1f, %.1f)" % (f.signature.centroid.z, f.signature.area_mm2, f.signature.centroid.x, f.signature.centroid.y))
```

ok, 0.5s, 3 calls, 2809 chars back

```
Sketch1 [('line', 'o0', [('projection', None), ('start', (0.0, 0.0)), ('end', (120.0, 0.0))]), ('line', 'o1', [('projection', None), ('start', (120.0, 0.0)), ('end', (120.0, 80.0))]), ('line', 'o2', [('projection', None), ('start', (120.0, 80.0)), ('end', (0.0, 80.0))]), ('line', 'o3', [('projection', None), ('start', (0.0, 80.0)), ('end', (0.0, 0.0))])] 0 constraints
Sketch2 [('line', 'r0_0', [('projection', None), ('start', (29.4, 1.0)), ('end', (30.6, 1.0))]), ('line', 'r0_1', [('projection', None), ('start', (30.6, 1.0)), ('end', (30.6, 79.0))]), ('line', 'r0_2', [('projection', None), ('start', (30.6, 79.0)), ('end', (29.4, 79.0))]), ('line', 'r0_3', [('projection', None), ('start', (29.4, 79.0)), ('end', (29.4, 1.0))]), ('line', 'r1_0', [('projection', None), ('start', (49.4, 1.0)), ('end', (50.6, 1.0))]), ('line', 'r1_1', [('projection', None), ('start', (50.6, 1.0)), ('end', (50.6, 79.0))]), ('line', 'r1_2', [('projection', None), ('start', (50.6, 79.0)), ('end', (49.4, 79.0))]), ('line', 'r1_3', [('projection', None), ('start', (49.4, 79.0)), ('end', (49.4, 1.0))]), ('line', 'r2_0', [('projection', None), ('start', (69.4, 1.0)), ('end', (70.6, 1.0))]), ('line', 'r2_1', [('projection', None), ('start', (70.6, 1.0)), ('end', (70.6, 79.0))]), ('line', 'r2_2', [('projection', None), ('start', (70.6, 79.0)), ('end', (69.4, 79.0))]), ('line', 'r2_3', [('projection', None), ('start', (69.4, 79.0)), ('end', (69.4, 1.0))]), ('line', 'r3_0', [('projection', None), ('start', (89.4, 1.0)), ('end', (90.6, 1.0))]), ('line', 'r3_1', [('projection', None), ('start', (90.6, 1.0)), ('end', (90.6, 79.0))]), ('line', 'r3_2', [('projection', None), ('start', (90.6, 79.0)), ('end', (89.4, 79.0))]), ('line', 'r3_3', [('projection', None), ('start', (89.4, 79.0)), ('end', (89.4, 1.0))])] 0 constraints
Sketch3 [('circle', 'b0', [('projection', None), ('center', (10.0, 10.0)), ('radius', 3.5)]), ('circle', 'b1', [('projection', None), ('center', (110.0, 10.0)), ('radius', 3.5)]), ('circle', 'b2', [('projection', None), ('center', (10.0, 70.0)), ('radius', 3.5)]), ('circle', 'b3', [('projection', None), ('center', (110.0, 70.0)), ('radius', 3.5)])] 0 constraints
up-facing z=35.00 area 1164.0 at (60.0, 40.0)
up-facing z=3.00 area 1876.6 at (16.5, 40.0)
up-facing z=3.00 area 1391.2 at (40.0, 40.0)
up-facing z=3.00 area 1876.6 at (103.5, 40.0)
up-facing z=3.00 area 1391.2 at (80.0, 40.0)
up-facing z=3.00 area 1391.2 at (60.0, 40.0)
up-facing z=14.00 area 88.8 at (30.0, 40.0)
up-facing z=14.00 area 88.8 at (50.0, 40.0)
up-facing z=14.00 area 88.8 at (70.0, 40.0)
up-facing z=14.00 area 88.8 at (90.0, 40.0)
up-facing z=33.00 area 38.5 at (10.0, 10.0)
up-facing z=33.00 area 38.5 at (110.0, 10.0)
up-facing z=33.00 area 38.5 at (10.0, 70.0)
up-facing z=33.00 area 38.5 at (110.0, 70.0)
```

## step 4: faces fell from 43 to 35 with every feature 'ok'. Print the whole feature results

```python
from ag import *
s = conn(st); p = s.part(st.enc)
for x in p.evaluate().result.features: print(x.model_dump_json(exclude_none=True)[:400])
from collections import Counter
print(Counter("plane" if f.planar else "cyl r%.2f" % f.cylinder.radius_mm if f.cylinder else "other" for f in overlay(p).faces))
```

ok, 0.4s, 3 calls, 1950 chars back

```
{"feature_id":"ad1921db-b7f4-4062-be27-2f8c42f2fbb7","status":"ok","data":{"status":"underconstrained","entities":[{"id":"o0","construction":false,"kind":"line","start":{"x":0.0,"y":0.0},"end":{"x":120.0,"y":0.0}},{"id":"o1","construction":false,"kind":"line","start":{"x":120.0,"y":0.0},"end":{"x":120.0,"y":80.0}},{"id":"o2","construction":false,"kind":"line","start":{"x":120.0,"y":80.0},"end":{"x
{"feature_id":"c43f7ad1-d301-47d4-a781-d2f8b4941c08","status":"ok"}
{"feature_id":"aab6ca9a-f6cb-4978-8823-cc1ff1d13d6e","status":"ok","subshape_resolution":{"worst_tier":"exact","exact":1,"durable":0,"adjacent":0,"named":0}}
{"feature_id":"adfec55d-876c-4217-989b-bc40c5b26f3d","status":"ok"}
{"feature_id":"7ee0a424-c15a-408d-b9cf-422f64bdb634","status":"ok","data":{"status":"underconstrained","entities":[{"id":"r0_0","construction":false,"kind":"line","start":{"x":29.4,"y":1.0},"end":{"x":30.6,"y":1.0}},{"id":"r0_1","construction":false,"kind":"line","start":{"x":30.6,"y":1.0},"end":{"x":30.6,"y":79.0}},{"id":"r0_2","construction":false,"kind":"line","start":{"x":30.6,"y":79.0},"end":
{"feature_id":"c893a307-716c-4b60-9420-9218d689e42e","status":"ok"}
{"feature_id":"ab8cd400-8501-4a33-aa52-423b34d3c7af","status":"ok","data":{"status":"underconstrained","entities":[{"id":"b0","construction":false,"kind":"circle","center":{"x":10.0,"y":10.0},"radius":3.5},{"id":"b1","construction":false,"kind":"circle","center":{"x":110.0,"y":10.0},"radius":3.5},{"id":"b2","construction":false,"kind":"circle","center":{"x":10.0,"y":70.0},"radius":3.5},{"id":"b3",
{"feature_id":"a31c84bc-2f4f-41db-bfdb-59a15aa1d0fe","status":"ok"}
{"feature_id":"1f70d19f-d2cc-4bcc-8901-e94e13759089","status":"ok","warning":{"code":"rule_no_edges","message":"This rule found no edge to round, so the body is unchanged. The features or faces it names may have been removed, or no longer meet. Edit the rule, or pick edges."}}
Counter({'plane': 31, 'cyl r3.50': 4})
```

## step 5: look for the drop: same census at 2 mm on a duplicate

```python
from ag import *
from collections import Counter
s = conn(st); p = s.part(st.enc)
f = next(f for f in p.features() if f.name == "Shell1")
for t in (2.0, 2.5, 3.0):
    p.update_feature(f.id, feature=f.feature.model_copy(update={"params": f.feature.params.model_copy(update={"thickness_mm": t})}))
    print(t, p.mass_properties().volume, Counter("plane" if f.planar else "cyl r%.2f" % f.cylinder.radius_mm if f.cylinder else "other" for f in overlay(p).faces), [ (x.feature_id, x.warning) for x in p.evaluate().result.features if getattr(x,'warning',None)])
```

ok, 2.4s, 16 calls, 723 chars back

```
2.0 54254.29871996648 Counter({'plane': 31, 'cyl r0.50': 8, 'cyl r3.50': 4}) []
2.5 64522.61022078986 Counter({'plane': 31, 'cyl r3.50': 4}) [(UUID('1f70d19f-d2cc-4bcc-8901-e94e13759089'), FeatureWarning(code='rule_no_edges', message='This rule found no edge to round, so the body is unchanged. The features or faces it names may have been removed, or no longer meet. Edit the rule, or pick edges.'))]
3.0 74573.3412007769 Counter({'plane': 31, 'cyl r3.50': 4}) [(UUID('1f70d19f-d2cc-4bcc-8901-e94e13759089'), FeatureWarning(code='rule_no_edges', message='This rule found no edge to round, so the body is unchanged. The features or faces it names may have been removed, or no longer meet. Edit the rule, or pick edges.'))]
```

## step 6: which name does the floor carry now, against the one the fillet stored?

```python
from ag import *
s = conn(st); p = s.part(st.enc)
fl = next(f for f in p.features() if f.name=="Fillet1"); 
print("stored ", fl.feature.params.edges.b.faces[0].selector.signature.topo_name[-60:], fl.feature.params.edges.b.faces[0].selector.signature.centroid)
sh = next(f for f in p.features() if f.name == "Shell1")
for t in (2.0, 3.0):
    p.update_feature(sh.id, feature=sh.feature.model_copy(update={"params": sh.feature.params.model_copy(update={"thickness_mm": t})}))
    for f in overlay(p).faces:
        if f.planar and f.signature.normal.z>0.99 and f.signature.centroid.z==t: print(t, (f.signature.topo_name or "NO NAME")[-60:], round(f.signature.area_mm2,1))
```

ok, 1.0s, 8 calls, 751 chars back

```
stored  7d4-a781-d2f8b4941c08:start/44ec3bba530070fed5a1467f615a037b x=15.918767645684149 y=40.0 z=2.0
2.0 7d4-a781-d2f8b4941c08:start/29b0275a7e4a0ca33ee3dbc4799f9042 1967.4
2.0 7d4-a781-d2f8b4941c08:start/873366f860d336ed7765368df98f4e72 1967.4
2.0 7d4-a781-d2f8b4941c08:start/2f0f9370d8d129e72b5865b5b1bceba3 1352.8
2.0 7d4-a781-d2f8b4941c08:start/d49b360a53490d206d05c2bb2140fd5e 1352.8
2.0 7d4-a781-d2f8b4941c08:start/e69659d3dbb26ec42e7404f21073e3ad 1352.8
3.0 7d4-a781-d2f8b4941c08:start/393abfaacb26798e32b5eec41131e9a6 1876.6
3.0 7d4-a781-d2f8b4941c08:start/99b2e7d053e50b57db883b2e02b7ff84 1391.2
3.0 7d4-a781-d2f8b4941c08:start/225e207d0a73cd90c7944944c5e4253b 1876.6
3.0 7d4-a781-d2f8b4941c08:start/4f9363b473ac8640ba3bf6765e47162d 1391.2
```

## step 7: repair: move Datum1 up with the floor and re-point the fillet's floor face; ribs then keep 12 above the floor, bosses must lose 1 mm to stay 2 below the rim

```python
from ag import *
s = conn(st); p = s.part(st.enc); F = {f.name: f for f in p.features()}
def upd(n, **k): f = F[n]; p.update_feature(f.id, feature=f.feature.model_copy(update={"params": f.feature.params.model_copy(update=k)}))
upd("Datum1", offset_mm=3.0); upd("Extrude3", distance_mm=30.0)
floor = max((f for f in overlay(p).faces if f.planar and f.signature.normal.z>0.99 and abs(f.signature.centroid.z-3)<1e-6), key=lambda f: f.signature.area_mm2)
sel = F["Fillet1"].feature.params.edges.model_copy(deep=True); sel.b.faces = [SubshapeRef(kind="subshape", feature_id=F["Extrude3"].id, subshape_type="face", selector=SelectorV1(signature=floor.signature))]
upd("Fillet1", edges=sel)
from collections import Counter
ev = p.evaluate(); print([(x.status, x.warning and x.warning.code) for x in ev.result.features]); print(ev.properties.volume, Counter("plane" if f.planar else "cyl r%.2f" % f.cylinder.radius_mm if f.cylinder else "other" for f in overlay(p).faces))
# by hand: shell 3 mm + 4 ribs (12 high) + 4 bosses (30 high) + 8 root rounds. Ribs span y=3..77 inside the wall
shell = 120*80*35 - 114*74*32; ribs = 4*1.2*74*12; boss = 4*math.pi*3.5**2*30; r = 8*74*(1-math.pi/4)*0.25
print("hand", shell+ribs+boss+r)
```

ok, 1.7s, 9 calls, 223 chars back

```
[('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None)]
74960.30227259417 Counter({'plane': 31, 'cyl r0.50': 8, 'cyl r3.50': 4})
hand 74960.30227259417
```

## step 8: is the lost fillet caused by how the part was seeded (new feature ids make the stored name stale)? On a copy: go back to 2 mm, pick the floor afresh, then only change the shell

```python
from ag import *
from loft_wire.parts import *
s = conn(st); p0 = s.part(st.enc)
p = s.open_copy(p0) if hasattr(s, "open_copy") else s.import_loft(p0.loft_bytes()); st.enc2 = str(p.id)
def upd(n, **k): f = {f.name: f for f in p.features()}[n]; p.update_feature(f.id, feature=f.feature.model_copy(update={"params": f.feature.params.model_copy(update=k)}))
def look(tag):
    ev = p.evaluate(); print(tag, round(ev.properties.volume, 3), "faces", ev.properties.topology.faces, [(x.warning.code) for x in ev.result.features if x.warning], [x.subshape_resolution.worst_tier for x in ev.result.features if x.subshape_resolution])
fid = {f.name: f for f in p.features()}
upd("Shell1", thickness_mm=2.0); upd("Datum1", offset_mm=2.0); upd("Extrude3", distance_mm=31.0)
p.session.transport.call(ops.DELETE_PARTS_PART_ID_FEATURES_FEATURE_ID, FeatureTreeResponse, path_params={"part_id": p.id, "feature_id": fid["Fillet1"].id}, query={"expected_tree_version": p.evaluate().tree_version})
p.refresh()
floor = max((f for f in overlay(p).faces if f.planar and f.signature.normal.z>0.99 and abs(f.signature.centroid.z-2)<1e-6), key=lambda f: f.signature.area_mm2)
fil = fid["Fillet1"].feature.params.edges.model_copy(deep=True); fil.b.faces = [SubshapeRef(kind="subshape", feature_id=fid["Extrude3"].id, subshape_type="face", selector=SelectorV1(signature=floor.signature))]
p.create_feature("Fillet1", FilletFeature(type="fillet", version=1, params=FilletParamsV1(edges=fil, radius_mm=0.5))); look("fresh pick, 2 mm")
upd("Shell1", thickness_mm=3.0); look("shell 3, nothing else")
upd("Datum1", offset_mm=3.0); look("datum 3 too")
```

ok, 5.1s, 22 calls, 173 chars back

```
fresh pick, 2 mm 54254.299 faces 43 [] ['exact', 'exact']
shell 3, nothing else 74605.102 faces 43 [] ['exact', 'named']
datum 3 too 75114.24 faces 43 [] ['exact', 'named']
```

## step 9: does the same loss happen on an ordinary duplicate or a .loft copy, where Loft itself rewrites the ids?

```python
from ag import *
from loft_wire.parts import *
s = conn(st); src = s.part(st.enc2)
upd(src, "Shell1", thickness_mm=2.0); upd(src, "Datum1", offset_mm=2.0); look(src, "source, 2 mm")
c1 = s.import_loft(src.loft_bytes())
r = s.transport._client.request("POST", s.transport.base_url + f"/api/v1/parts/{src.id}/duplicate", headers=s.transport._headers()); print(r.status_code)
c2 = s.part((r.json().get("part") or r.json())["id"])
for tag, p in (("source", src), (".loft copy", c1), ("duplicate", c2)):
    look(p, tag + " 2 mm"); upd(p, "Shell1", thickness_mm=3.0); look(p, tag + " 3 mm")
```

ok, 5.1s, 19 calls, 414 chars back

```
source, 2 mm 54254.299 faces 43 [] [] ['exact', 'exact']
201
source 2 mm 54254.299 faces 43 [] [] ['exact', 'exact']
source 3 mm 74605.102 faces 43 [] [] ['exact', 'named']
.loft copy 2 mm 54254.299 faces 43 [] [] ['exact', 'exact']
.loft copy 3 mm 74573.341 faces 35 ['rule_no_edges'] [] ['exact']
duplicate 2 mm 54254.299 faces 43 [] [] ['exact']
duplicate 3 mm 74573.341 faces 35 ['rule_no_edges'] [] ['exact']
```
