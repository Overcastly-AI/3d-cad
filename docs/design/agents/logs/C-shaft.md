
## step 1: revolve the stepped half profile (chamfers and groove drawn in) about X on XZ

```python
from ag import *
from loft_wire.revolve_axis import *
s = conn(st); p = s.new_part("Stepped shaft"); st.C = str(p.id)
pts = [(0,0),(0,9),(1,10),(20,10),(20,15),(60,15),(60,12.5),(90,12.5),(90,10),(108.7,10),(108.7,9.5),(110,9.5),(110,10),(114,10),(115,9),(115,0)]
sk = p.sketch(on="XZ"); ids = [sk.line(a, b) for a, b in zip(pts, pts[1:]+pts[:1])]
for a, b in zip(ids, ids[1:]+ids[:1]): sk.coincident((a,"end"),(b,"start"))
sk.solve()
p.create_feature("Revolve", RevolveFeature(type="revolve", version=1, params=RevolveParamsV1(profile=fref(sk.id), axis="X", angle_deg=360, operation="add")))
m = p.mass_properties(); hand = math.pi*(18187.5 - 1.3*9.75 - 2*(100-271/3)); print(m.volume, hand, m.bounding_box)
```

FAILED, 0.3s, 3 calls, 299 chars back

```
EXC ValidationError 1 validation error for RevolveParamsV1
axis
  Input should be a valid dictionary or object to extract fields from [type=model_attributes_type, input_value='X', input_type=str]
    For further information visit https://errors.pydantic.dev/2.13/v/model_attributes_type at line [8]
```

## step 2: axis is an object, not a name. The sketch from the failed step is still there: reuse it

```python
from ag import *
from loft_wire.revolve_axis import *
s = conn(st); p = s.part(st.C); sk = p.features()[-1]; print([f.name for f in p.features()])
p.create_feature("Revolve", RevolveFeature(type="revolve", version=1, params=RevolveParamsV1(profile=fref(sk.id), axis=OriginAxis(kind="origin_axis", axis="X"), angle_deg=360, operation="add")))
m = p.mass_properties(); hand = math.pi*(18187.5 - 1.3*9.75 - 2*(100-271/3)); print(m.volume, hand, m.bounding_box)
```

ok, 0.3s, 4 calls, 117 chars back

```
['Sketch']
57037.159242310714 57037.159242310714 min=Vec3(x=0.0, y=-15.0, z=-15.0) max=Vec3(x=115.0, y=15.0, z=15.0)
```

## step 3: keyway: slot sketch on a plane at z=11 (4 below the top of the Ø30), cut upward past the surface

```python
from ag import *
s = conn(st); p = s.part(st.C)
d = p.create_feature("Key floor", DatumFeature(type="datum", version=1, params=DatumOffsetParams(kind="offset", base="XY", offset_mm=11)))
sk = p.sketch(on=fref(d.feature.id)); a, b = 40-8.5, 40+8.5
l1 = sk.line((a,-4),(b,-4)); c1 = sk.arc((b,0),(b,-4),(b,4)); l2 = sk.line((b,4),(a,4)); c2 = sk.arc((a,0),(a,4),(a,-4))
for u, v in ((l1,c1),(c1,l2),(l2,c2),(c2,l1)): sk.coincident((u,"end"),(v,"start"))
sk.solve(); v0 = p.mass_properties().volume
p.extrude(sk, 10, operation="cut"); m = p.mass_properties()
import numpy as np
y = np.linspace(-4, 4, 400001); f = (np.sqrt(225-y*y)-11)*(17+2*np.sqrt(16-y*y)); hand = float(np.sum((f[1:]+f[:-1])/2)*(y[1]-y[0]))
print("removed", v0-m.volume, "hand", hand, "faces", m.topology.faces)
```

ok, 0.8s, 7 calls, 57 chars back

```
removed 713.856465069417 hand 713.8564643267417 faces 20
```
