
## step 1: two plates with holes, using the Hole feature so the thread is carried

```python
from ag import *
s = conn(st)
def box(name, h):
    p = s.new_part(name); sk = p.sketch(on="XY"); sk.rect(60, 40, center=True); sk.solve(); e = p.extrude(sk, h); return p, e
plate, e1 = box("Plate", 10); block, e2 = box("Block", 20)
st.plate, st.block = str(plate.id), str(block.id)
def hole(p, e, top, dia, depth, thread=None):
    return p.create_feature("Holes", HoleFeature(type="hole", version=1, params=HoleParamsV1(face=face(p, e.id, n=(0,0,1), z=top), position=HolePoint(x=-20,y=0,z=top), extra_positions=[HolePoint(x=20,y=0,z=top)], diameter_mm=dia, depth=depth, thread=thread)))
hole(plate, e1, 10, 6.6, HoleThroughAll())
hole(block, e2, 20, 5.0, HoleBlindDepth(kind="blind", depth_mm=15), IsoMetricThread(standard="iso_metric", nominal_diameter_mm=6, pitch_mm=1))
print(plate.mass_properties().volume, 24000-2*math.pi*3.3**2*10); print(block.mass_properties().volume, 48000-2*math.pi*2.5**2*15)
```

FAILED, 0.6s, 10 calls, 61 chars back

```
EXC NameError name 'HolePoint' is not defined at line [9, 8]
```

## step 2: HolePoint lives in another module than HoleParamsV1's import; add the holes to the parts already made

```python
from ag import *
s = conn(st)
plate, block = s.part(st.plate), s.part(st.block)
def hole(p, top, dia, depth, thread=None):
    e = p.features()[-1]
    return p.create_feature("Holes", HoleFeature(type="hole", version=1, params=HoleParamsV1(face=face(p, e.id, n=(0,0,1), z=top), position=HolePoint(x=-20,y=0,z=top), extra_positions=[HolePoint(x=20,y=0,z=top)], diameter_mm=dia, depth=depth, thread=thread)))
hole(plate, 10, 6.6, HoleThroughAll())
hole(block, 20, 5.0, HoleBlindDepth(kind="blind", depth_mm=15), IsoMetricThread(standard="iso_metric", nominal_diameter_mm=6, pitch_mm=1))
print(plate.mass_properties().volume, 24000-2*math.pi*3.3**2*10); print(block.mass_properties().volume, 48000-2*math.pi*2.5**2*15)
```

ok, 1.1s, 10 calls, 75 chars back

```
23315.761120048148 23315.761120048144
47410.95137745193 47410.951377451915
```

## step 3: assembly: ground the block, seat the plate on it with face + hole-axis mates, evaluate

```python
from ag import *
from loft_wire.assemblies import *
s = conn(st); T = s.transport; plate, block = s.part(st.plate), s.part(st.block)
a = T.call(ops.POST_ASSEMBLIES, AssemblyResponse, body=AssemblyCreate(name="Bolted joint")); st.asm = str(a.id); v = a.doc_version
def inst(part, name, z, g):
    global v
    r = T.call(ops.POST_ASSEMBLIES_ASSEMBLY_ID_INSTANCES, InstanceMutationResponse, path_params={"assembly_id": a.id}, body=InstanceCreate(expected_version=v, ref_document_id=part.id, ref_document_kind="part", name=name, placement=Placement(position=Vec3(x=0,y=0,z=z)), grounded=g)); v = r.doc_version; return r.instance.id
ib = inst(block, "Block", 0, True); ip = inst(plate, "Plate", 35, False); st.ib, st.ip = str(ib), str(ip)
def sig_face(p, n, z): return next(f.signature for f in overlay(p).faces if f.planar and f.signature.normal.z == n and abs(f.signature.centroid.z-z) < 1e-6)
def rim(p, x, z, r): return next(e.signature for e in overlay(p).edges if e.kind=="circle" and abs(e.signature.midpoint.z-z)<1e-6 and abs(e.signature.end_a.z-z)<1e-6 and abs(e.signature.length_mm-2*math.pi*r)<1e-6 and abs(e.signature.midpoint.x-x)<r+1)
def mate(m):
    global v
    r = T.call(ops.POST_ASSEMBLIES_ASSEMBLY_ID_MATES, MateMutationResponse, path_params={"assembly_id": a.id}, body=MateCreate(expected_version=v, mate=m)); v = r.doc_version
mate(CoincidentMate(a=MateFaceRef(instance_id=ib, signature=sig_face(block, 1, 20)), b=MateFaceRef(instance_id=ip, signature=sig_face(plate, -1, 0))))
for x in (-20, 20):
    mate(ConcentricMate(a=MateAxisRef(instance_id=ib, signature=rim(block, x, 20, 2.5)), b=MateAxisRef(instance_id=ip, signature=rim(plate, x, 0, 3.3))))
st.v = v
req = T.call(ops.GET_ASSEMBLIES_ASSEMBLY_ID_EVALUATION_REQUEST, EvaluateAssemblyRequest, path_params={"assembly_id": a.id})
res = T.call(ops.POST_GEOMETRY_ASSEMBLY_EVALUATE, EvaluateAssemblyResult, body=req)
print(res.status, res.diagnosis, res.mate_errors); print([ (i.placement, i.error) for i in res.instances]); print(res.bounding_box)
```

FAILED, 1.7s, 20 calls, 397 chars back

```
ERROR ContractMismatch {"code": "contract_mismatch", "message": "POST /api/v1/geometry/assembly/evaluate declares request body EvaluateAssemblyRequest-Input; got EvaluateAssemblyRequest", "status": null, "details": {"operation_id": "assembly_evaluate_api_v1_geometry_assembly_evaluate_post", "declared": "EvaluateAssemblyRequest-Input", "supplied": "EvaluateAssemblyRequest"}, "request_id": null}
```

## step 4: the library refuses its own operation (the contract calls the body EvaluateAssemblyRequest-Input). Bypass the check with a raw request

```python
from ag import *
s = conn(st); req = asm_req(s, st.asm)
res = asm_post(s, ops.POST_GEOMETRY_ASSEMBLY_EVALUATE, EvaluateAssemblyResult, req)
print(res.status, res.diagnosis, res.mate_errors); print([(i.placement.position, i.error) for i in res.instances]); print(res.bounding_box)
print(asm_post(s, ops.POST_GEOMETRY_ASSEMBLY_INTERFERENCE, InterferenceResult, req))
```

ok, 0.4s, 1 calls, 341 chars back

```
well_constrained None []
[(Vec3(x=0.0, y=0.0, z=0.0), None), (Vec3(x=0.0, y=0.0, z=20.000000000014982), None)]
min=Vec3(x=-30.0, y=-20.0, z=0.0) max=Vec3(x=30.0, y=20.0, z=30.000000000014982)
assembly_id=UUID('0a68e659-798a-4c6c-adb4-d9187d28f7cc') version=5 clashes=[] engagements=[] status='well_constrained' diagnosis=None mate_errors=[]
```

## step 5: insert two M6x25 socket screws with washers: 1.6 washer + 10 plate leaves 13.4 in a 15 deep hole

```python
from ag import *
from loft_wire.fastener_insert import *; from loft_wire.fasteners import FastenerSpec; from loft_wire.fastener_stack import FastenerStack; from loft_wire.joints import JointOrigin
s = conn(st); T = s.transport; plate = s.part(st.plate)
r = T.call(ops.POST_ASSEMBLIES_ASSEMBLY_ID_FASTENERS, FastenerInsertResponse, path_params={"assembly_id": st.asm}, body=FastenerInsert(expected_version=st.v, fastener=FastenerSpec(kind="socket_head_cap_screw", size="m6", length_mm=25), stack=FastenerStack(head_washer=True),
  holes=[FastenerHole(origin=JointOrigin(instance_id=uuid.UUID(st.ip), kind="circle_centre", signature=rim(plate, x, 10, 3.3))) for x in (-20, 20)]))
st.v = r.graph.doc_version; print(len(r.instance_ids), "instances", st.v)
req = asm_req(s, st.asm); names = {str(i.instance_id): i.name for i in req.instances}
res = asm_post(s, ops.POST_GEOMETRY_ASSEMBLY_EVALUATE, EvaluateAssemblyResult, req)
print(res.status, res.diagnosis, res.mate_errors)
for i in res.instances: print(names[str(i.instance_id)], i.placement.position, i.placement.orientation, i.error)
c = asm_post(s, ops.POST_GEOMETRY_ASSEMBLY_INTERFERENCE, InterferenceResult, req)
f = lambda l: [(names[str(x.instance_a)], names[str(x.instance_b)], round(x.overlap_volume_mm3, 2), x.unresolved) for x in l]
print("clashes", f(c.clashes), "engagements", f(c.engagements))
```

ok, 1.4s, 6 calls, 775 chars back

```
4 instances 6
well_constrained None []
Block x=0.0 y=0.0 z=0.0 x=0.0 y=0.0 z=0.0 w=1.0 None
Plate x=-1.3474729253867e-15 y=0.0 z=19.999999996147938 x=0.0 y=-7.971152378445211e-18 z=0.0 w=1.0 None
ISO 4762 M6 x 25 <1> x=-19.999999999980023 y=0.0 z=31.59999999534911 x=0.0 y=-7.98251779822741e-18 z=0.0 w=1.0 None
ISO 7089 M6 <1> x=-19.999999999980023 y=0.0 z=29.999999995350702 x=0.0 y=-7.982383158593098e-18 z=0.0 w=1.0 None
ISO 4762 M6 x 25 <2> x=19.99999999998002 y=0.0 z=31.59999999534911 x=0.0 y=-7.982542568184127e-18 z=0.0 w=1.0 None
ISO 7089 M6 <2> x=19.99999999998002 y=0.0 z=29.999999995350702 x=0.0 y=-7.982630852147373e-18 z=0.0 w=1.0 None
clashes [] engagements [('Block', 'ISO 4762 M6 x 25 <1>', 115.77, False), ('Block', 'ISO 4762 M6 x 25 <2>', 115.77, False)]
```

## step 6: longest screw that fits: try 30 (needs 18.4 in a 15 deep hole) through the edit preview, which stores nothing

```python
from ag import *
from loft_wire.fastener_edit import *; from loft_wire.fasteners import FastenerSpec; from loft_wire.fastener_stack import FastenerStack
s = conn(st); T = s.transport
req = asm_req(s, st.asm); print([(i.name, str(i.instance_id)) for i in req.instances])
scr = [i.instance_id for i in req.instances if "4762" in i.name]
for L in (25, 30):
    pv = T.call(ops.POST_ASSEMBLIES_ASSEMBLY_ID_FASTENERS_EDIT_PREVIEW, FastenerEditPreview, path_params={"assembly_id": st.asm}, body=FastenerEdit(expected_version=st.v, fastener=FastenerSpec(kind="socket_head_cap_screw", size="m6", length_mm=L), stack=FastenerStack(head_washer=True), targets=[FastenerEditTarget(instance_id=i) for i in scr]))
    names = {str(i.instance_id): i.name for i in pv.request.instances}
    c = asm_post(s, ops.POST_GEOMETRY_ASSEMBLY_INTERFERENCE, InterferenceResult, pv.request)
    f = lambda l: [(names[str(x.instance_a)], names[str(x.instance_b)], round(x.overlap_volume_mm3, 2), x.unresolved) for x in l]
    print(L, c.status, "clashes", f(c.clashes), "engagements", f(c.engagements))
```

ok, 1.0s, 3 calls, 645 chars back

```
[('Block', '418b7b0c-217f-49fc-9e43-c0dc7b9d858f'), ('Plate', 'a229aa37-6d10-45a0-824f-f3e0f2378fcd'), ('ISO 4762 M6 x 25 <1>', 'c1acf6a1-09d5-4395-a1f8-be03cf8669a9'), ('ISO 7089 M6 <1>', '1c550f7a-d82f-42f0-81d1-837b87709951'), ('ISO 4762 M6 x 25 <2>', 'c523b38f-2cf9-451a-a9a1-4e5962500c07'), ('ISO 7089 M6 <2>', 'e74573c9-44fd-4844-8b73-d890d2d19169')]
25 well_constrained clashes [] engagements [('Block', 'ISO 4762 M6 x 25 <1>', 115.77, False), ('Block', 'ISO 4762 M6 x 25 <2>', 115.77, False)]
30 well_constrained clashes [('Block', 'ISO 4762 M6 x 30 <1>', 225.72, False), ('Block', 'ISO 4762 M6 x 30 <2>', 225.72, False)] engagements []
```

## step 7: negative control: is a misplaced screw reported? lift the plate 3 mm by its placement only, and make a plain M6 (no thread) hole clash

```python
from ag import *
s = conn(st); req = asm_req(s, st.asm)
names = {str(i.instance_id): i.name for i in req.instances}
req2 = req.model_copy(deep=True); req2.mates = []
for i in req2.instances:
    if "4762" in i.name: i.placement.position.x += 1; i.placement.position.z = 31.6
    if "7089" in i.name: i.placement.position.z = 30
    if i.name == "Plate": i.placement.position.z = 20
c = asm_post(s, ops.POST_GEOMETRY_ASSEMBLY_INTERFERENCE, InterferenceResult, req2)
print(c.status, [(names[str(x.instance_a)], names[str(x.instance_b)], round(x.overlap_volume_mm3, 2)) for x in c.clashes], len(c.engagements))
```

ok, 0.5s, 1 calls, 504 chars back

```
under_constrained [('Block', 'ISO 4762 M6 x 25 <1>', 378.88), ('Block', 'ISO 4762 M6 x 25 <2>', 378.88), ('Plate', 'ISO 4762 M6 x 25 <1>', 282.74), ('Plate', 'ISO 4762 M6 x 25 <2>', 282.74), ('ISO 4762 M6 x 25 <1>', 'ISO 7089 M6 <1>', 6.96), ('ISO 4762 M6 x 25 <1>', 'ISO 4762 M6 x 25 <2>', 1113.15), ('ISO 4762 M6 x 25 <1>', 'ISO 7089 M6 <2>', 6.96), ('ISO 7089 M6 <1>', 'ISO 4762 M6 x 25 <2>', 6.96), ('ISO 7089 M6 <1>', 'ISO 7089 M6 <2>', 129.48), ('ISO 4762 M6 x 25 <2>', 'ISO 7089 M6 <2>', 6.96)] 0
```
