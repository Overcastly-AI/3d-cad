
## step 1: sign in, make the part, sketch and extrude the base plate

```python
import uuid
s = loft.register("http://127.0.0.1:8470", email=f"agent-{uuid.uuid4().hex[:6]}@example.com", password="agent-pw-12345")
st.token = s.token
p = s.new_part("Motor mount bracket"); st.A = str(p.id)
sk = p.sketch(on="XY", name="Base sketch")
sk.rect(80, 60, at=(-40, 0))
sk.solve()
p.extrude(sk, 8, name="Base")
m = p.mass_properties(); print(m)
```

ok, 2.0s, 6 calls, 278 chars back

```
volume=38400.0 surface_area=11839.999999999998 centroid=Vec3(x=-2.220446049250313e-16, y=30.0, z=4.0) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=-40.0, y=0.0, z=0.0), max=Vec3(x=40.0, y=60.0, z=8.0)) topology=TopologyCounts(faces=6, edges=12, shells=1)
```

## step 2: upright: sketch on XZ offset to the back face, extrude 8 toward the front, bolt circle and pilot drawn in the same profile. XZ's normal is not documented in the README, so guess +Y

```python
from loft_wire.features import DatumFeature, DatumOffsetParams, FeatureRef
import math
s = loft.connect("http://127.0.0.1:8470", token=st.token); p = s.part(st.A)
d = p.create_feature("Back plane", DatumFeature(type="datum", version=1, params=DatumOffsetParams(kind="offset", base="XZ", offset_mm=60)))
sk = p.sketch(on=FeatureRef(kind="feature", feature_id=d.feature.id), name="Upright sketch")
sk.rect(80, 80, at=(-40, 0))
sk.circle((0, 44), diameter=38.1)
r = 66.7/2
for a in (45, 135, 225, 315):
    sk.circle((r*math.cos(math.radians(a)), 44 + r*math.sin(math.radians(a))), diameter=5.5)
sk.solve()
e = p.extrude(sk, 8, direction="reverse", name="Upright")
st.A_up = str(e.id); st.A_upsk = str(sk.id); st.A_datum = str(d.feature.id)
ev = p.evaluate(); print([ (f.status, f.error) for f in ev.result.features]); print(ev.properties)
```

ok, 0.9s, 6 calls, 579 chars back

```
[('ok', None), ('ok', None), ('ok', None), ('ok', None), ('error', FeatureError(code='join_off_body', message='This feature does not touch the body, so Join would leave it floating as a separate piece. Move it onto the body, or make it a New Body.', upstream_feature_id=None, sketch_diagnosis=None))]
volume=38400.0 surface_area=11839.999999999998 centroid=Vec3(x=-2.220446049250313e-16, y=30.0, z=4.0) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=-40.0, y=0.0, z=0.0), max=Vec3(x=40.0, y=60.0, z=8.0)) topology=TopologyCounts(faces=6, edges=12, shells=1)
```

## step 3: the message says 'off the body' but not where the feature landed or that XZ faces -Y. Infer the normal is -Y: offset -60, direction normal

```python
from loft_wire.features import DatumFeature, DatumOffsetParams, ExtrudeFeature
import uuid
s = loft.connect("http://127.0.0.1:8470", token=st.token); p = s.part(st.A)
p.update_feature(uuid.UUID(st.A_datum), feature=DatumFeature(type="datum", version=1, params=DatumOffsetParams(kind="offset", base="XZ", offset_mm=-60)))
rec = p.feature(uuid.UUID(st.A_up)).feature
p.update_feature(uuid.UUID(st.A_up), feature=rec.model_copy(update={"params": rec.params.model_copy(update={"direction": "normal"})}))
ev = p.evaluate(); print([ (f.status, f.error and f.error.code) for f in ev.result.features]); print(ev.properties)
import math
print("expected so far", 80*60*8+80*80*8-80*8*8 - 8*math.pi*19.05**2-4*8*math.pi*2.75**2)
```

ok, 0.8s, 5 calls, 423 chars back

```
[('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None)]
volume=74598.99995407631 surface_area=23552.227736365046 centroid=Vec3(x=-7.802740110363473e-16, y=42.61644257142022, z=23.409911648338806) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=-40.0, y=0.0, z=0.0), max=Vec3(x=40.0, y=60.0, z=80.0)) topology=TopologyCounts(faces=13, edges=28, shells=1)
expected so far 74598.99995407631
```

## step 4: add the two slots: closed profile of 2 lines + 2 arcs, cut through all

```python
s = loft.connect("http://127.0.0.1:8470", token=st.token); p = s.part(st.A)
sk = p.sketch(on="XY", name="Slot sketch")
for x in (-25, 25):
    a = sk.line((x+4.5, 16), (x+4.5, 32)); top = sk.arc((x, 32), (x+4.5, 32), (x-4.5, 32))
    b = sk.line((x-4.5, 32), (x-4.5, 16)); bot = sk.arc((x, 16), (x-4.5, 16), (x+4.5, 16))
    for (p1, p2) in (((a,"end"),(top,"start")),((top,"end"),(b,"start")),((b,"end"),(bot,"start")),((bot,"end"),(a,"start"))): sk.coincident(p1, p2)
sk.solve()
e = p.extrude(sk, 8, operation="cut", extent="through_all", name="Slots")
ev = p.evaluate(); print([ (f.status, f.error and (f.error.code, f.error.message)) for f in ev.result.features]); print(ev.properties)
```

ok, 0.8s, 5 calls, 417 chars back

```
[('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None)]
volume=71277.12393431322 surface_area=23686.148073541208 centroid=Vec3(x=-5.749391952213238e-13, y=43.48406335545075, z=24.314512121693458) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=-40.0, y=0.0, z=0.0), max=Vec3(x=40.0, y=60.0, z=80.0)) topology=TopologyCounts(faces=21, edges=52, shells=1)
```

## step 5: root fillet by rule: edges between Base and Upright, concave

```python
from loft_wire.features import FilletFeature, FilletParamsV1, FeatureRef
from loft_wire.edge_selectors import BetweenEdgesSelector, EdgeRuleSide
s = loft.connect("http://127.0.0.1:8470", token=st.token); p = s.part(st.A)
ids = {f.name: f.id for f in p.features()}; print(ids)
R = lambda n: EdgeRuleSide(features=[FeatureRef(kind="feature", feature_id=ids[n])])
p.create_feature("Root fillet", FilletFeature(type="fillet", version=1, params=FilletParamsV1(edges=BetweenEdgesSelector(kind="between", a=R("Base"), b=R("Upright"), convexity="concave"), radius_mm=6)))
ev = p.evaluate(); print([ (f.status, f.error and (f.error.code, f.error.message)) for f in ev.result.features]); print(ev.properties.volume, "expected", 71277.12+618.05)
```

ok, 0.8s, 3 calls, 562 chars back

```
{'Base sketch': UUID('602387c4-32a8-496c-af3f-783648c4e07c'), 'Base': UUID('271dee72-2354-4c13-ba5d-f9a979207766'), 'Back plane': UUID('eee8fede-19b7-4012-85de-2a03af8be258'), 'Upright sketch': UUID('33de66f7-7050-4b19-ba04-f6349be621dc'), 'Upright': UUID('bd8256d3-be80-4a51-a7d5-4fbb71b8ab1d'), 'Slot sketch': UUID('7cba2120-687e-499a-92e5-5633c0a6c405'), 'Slots': UUID('536e4da1-2d19-4cbd-909a-9ebd602333e3')}
[('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None), ('ok', None)]
71895.17722372856 expected 71895.17
```

## step 6: corner fillets need picked edges: loft-script has no overlay verb, so call the generated operation and look at the size and shape of the reply

```python
from loft import _operations as ops
from loft_wire.overlay import OverlayRequest, OverlayResult
from loft_wire.features import EvaluateTreeRequest
s = loft.connect("http://127.0.0.1:8470", token=st.token); p = s.part(st.A)
tree = s.transport.call(ops.GET_PARTS_PART_ID_EVALUATION_REQUEST, EvaluateTreeRequest, path_params={"part_id": p.id})
ov = s.transport.call(ops.POST_GEOMETRY_OVERLAY, OverlayResult, body=OverlayRequest(tree=tree))
raw = ov.model_dump_json(); print(len(raw), "chars of overlay JSON;", len(ov.edges), "edges", len(ov.faces), "faces")
print(len(tree.model_dump_json()), "chars of tree JSON")
print(ov.edges[0].model_dump_json())
```

ok, 0.6s, 2 calls, 1363 chars back

```
77079 chars of overlay JSON; 60 edges 22 faces
7153 chars of tree JSON
{"kind":"line","start":{"x":-40.0,"y":46.0,"z":8.0},"end":{"x":-40.0,"y":0.0,"z":8.0},"polyline":[{"x":-40.0,"y":46.0,"z":8.0},{"x":-40.0,"y":0.0,"z":8.0}],"signature":{"subshape_type":"edge","curve":"line","end_a":{"x":-40.0,"y":0.0,"z":8.0},"end_b":{"x":-40.0,"y":46.0,"z":8.0},"midpoint":{"x":-40.0,"y":23.0,"z":8.0},"length_mm":46.0,"adjacent_faces":[{"subshape_type":"face","surface":"plane","normal":{"x":-1.0,"y":-0.0,"z":-0.0},"centroid":{"x":-40.0,"y":44.22886665236152,"z":25.69850497771404},"area_mm2":1063.7256661176918,"outer_area_mm2":1063.7256661176918,"outer_centroid":{"x":-40.0,"y":44.22886665236152,"z":25.69850497771404},"outer_perimeter_mm":277.42477796076935,"topo_name":"bd8256d3-be80-4a51-a7d5-4fbb71b8ab1d:side:e4"},{"subshape_type":"face","surface":"plane","normal":{"x":0.0,"y":0.0,"z":1.0},"centroid":{"x":-1.114315502857557e-15,"y":22.872813375789292,"z":8.0},"area_mm2":3264.7654975296127,"outer_area_mm2":3679.9999999999995,"outer_centroid":{"x":-1.387778780781446e-16,"y":23.0,"z":8.0},"outer_perimeter_mm":252.0,"topo_name":"271dee72-2354-4c13-ba5d-f9a979207766:end"}],"topo_name":"[\"271dee72-2354-4c13-ba5d-f9a979207766:end\",\"bd8256d3-be80-4a51-a7d5-4fbb71b8ab1d:side:e4\"]","end_a_topo_name":"271dee72-2354-4c13-ba5d-f9a979207766:side:e1"},"seam":false}
```

## step 7: filter edges by coordinates I compute by hand, fillet the four corners, then check against the hand volume

```python
from loft import _operations as ops
from loft_wire.overlay import OverlayRequest, OverlayResult
from loft_wire.features import *
from loft_wire.edge_selectors import PickedEdgesSelector
from loft_wire.signatures import EdgeSubshapeRef, EdgeSelectorV1
s = loft.connect("http://127.0.0.1:8470", token=st.token); p = s.part(st.A)
def overlay():
    tree = s.transport.call(ops.GET_PARTS_PART_ID_EVALUATION_REQUEST, EvaluateTreeRequest, path_params={"part_id": p.id})
    return s.transport.call(ops.POST_GEOMETRY_OVERLAY, OverlayResult, body=OverlayRequest(tree=tree))
def fillet(name, r, match, n):
    edges = [e for e in overlay().edges if e.kind=="line" and match(e.signature.midpoint, e.signature.length_mm)]
    print(name, "matched", len(edges)); assert len(edges) == n
    last = p.features()[-1].id
    p.create_feature(name, FilletFeature(type="fillet", version=1, params=FilletParamsV1(radius_mm=r, edges=PickedEdgesSelector(kind="edges", refs=[EdgeSubshapeRef(kind="subshape", feature_id=last, subshape_type="edge", selector=EdgeSelectorV1(signature=e.signature)) for e in edges]))))
fillet("Top corners", 8, lambda m,l: abs(abs(m.x)-40)<1e-6 and abs(m.z-80)<1e-6 and abs(m.y-56)<1e-6, 2)
fillet("Front corners", 5, lambda m,l: abs(abs(m.x)-40)<1e-6 and abs(m.z-4)<1e-6 and abs(m.y)<1e-6, 2)
ev = p.evaluate(strict=True); print(ev.properties, "expected 71589.584")
p.export("/tmp/claude-0/s/117519320539/scratchpad/agentux/A.step")
```

ok, 2.4s, 10 calls, 400 chars back

```
Top corners matched 2
Front corners matched 2
volume=71589.58420840652 surface_area=23329.90902478097 centroid=Vec3(x=-5.610848833381631e-13, y=43.5583955499899, z=24.044145506701636) mass_g=None center_of_mass=None bounding_box=BoundingBox(min=Vec3(x=-40.0, y=-8.881784197001252e-16, z=0.0), max=Vec3(x=40.0, y=60.0, z=80.0)) topology=TopologyCounts(faces=26, edges=67, shells=1) expected 71589.584
```
