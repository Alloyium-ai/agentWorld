"""Last Ledger, original agentWorld scenery, Apache-2.0.
Run in a fresh headless Blender process. See docs/assets.md for export settings.
"""
import math
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

if not bpy.app.background:
    raise RuntimeError("Use background mode in a fresh process")
out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
if out.exists() or out.suffix != ".glb":
    raise ValueError("Choose a new .glb file")
bpy.ops.wm.read_factory_settings(use_empty=True)

# Coordinates below are elevation drawing coordinates (X, height, depth).
# Blender uses Z up. The standard glTF exporter converts to +Y up.
def point(x, y, z):
    return Vector((x, -z, y))


palette = {}


def finish(name, rgb, roughness=.88, metal=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    linear = [((int(rgb[i:i+2], 16)/255 + .055)/1.055)**2.4 for i in (0, 2, 4)]
    shader.inputs["Base Color"].default_value = (*linear, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    palette[name] = mat


finish("Slate", "53647A")
finish("Ash", "7B889C")
finish("Salt", "9AABB0")
finish("Patina", "398683", .57, .25)
finish("Iron", "24364B", .46, .45)
finish("Copper", "DC9953", .39, .55)
finish("Jade", "67F4CD", .32)


class Part:
    def __init__(self, name, pivot=0):
        self.name = name
        self.pivot = pivot
        self.mesh = bmesh.new()

    def prism(self, key, profile, depth, z=0, bevel=0):
        # Extrude a closed elevation profile. Each stone has its own eased edges.
        block = bmesh.new()
        sides = [[block.verts.new(point(x-self.pivot, y, z+d)) for x, y in profile]
                 for d in (-depth/2, depth/2)]
        a, b = sides
        block.faces.new(a[::-1])
        block.faces.new(b)
        for i in range(len(a)):
            block.faces.new([a[i-1], a[i], b[i], b[i-1]])
        bmesh.ops.recalc_face_normals(block, faces=list(block.faces))
        if bevel:
            bmesh.ops.bevel(block, geom=list(block.edges), offset=bevel,
                            segments=1, affect="EDGES", clamp_overlap=True)
        vertices = {v: self.mesh.verts.new(v.co) for v in block.verts}
        for face in block.faces:
            new = self.mesh.faces.new([vertices[v] for v in face.verts])
            new.material_index = list(palette).index(key)
        block.free()

    def slab(self, key, x, y, width, height, depth, z=0, bevel=0):
        self.prism(key, [(x+i*width/2, y+j*height/2)
                         for i, j in [(-1,-1), (1,-1), (1,1), (-1,1)]], depth, z, bevel)

    def gem(self, key, x, y, w, h, depth, z=0):
        self.prism(key, [(x-w,y), (x,y-h), (x+w,y), (x,y+h)], depth, z)

    def save(self):
        data = bpy.data.meshes.new(self.name)
        for mat in palette.values():
            data.materials.append(mat)
        self.mesh.to_mesh(data)
        self.mesh.free()
        obj = bpy.data.objects.new(self.name, data)
        obj.location.x = self.pivot
        bpy.context.collection.objects.link(obj)


arch = Part("Vault")
for sign in (-1, 1):
    x = sign * 5
    arch.slab("Slate", x, .22, 1.5, .44, .90, bevel=.07)
    arch.slab("Salt", x, .50, 1.38, .14, .88, bevel=.03)
    for i in range(7):
        arch.slab(("Ash", "Slate", "Ash", "Salt")[i % 4], x, .84+i*.54,
                  1.18, .538, .79, bevel=.038)
    for offset in (-.41, .41):
        arch.slab("Patina", x, 2.36, .26, 3.52, .075, offset)
        arch.slab("Copper", x, 2.36, .055, 3.52, .095, offset)
    for height, width, color in [(1.26,1.3,"Slate"), (3.98,1.3,"Slate"),
                                 (4.37,1.49,"Salt"), (4.54,1.42,"Patina")]:
        arch.slab(color, x, height, width, .17, .89, bevel=.027)
    # Bell towers flanking the broken arch.
    arch.slab("Iron", x, 5.19, 1.17, 1.17, .82, bevel=.065)
    arch.slab("Jade", x, 5.23, .65, .83, .86)
    for ox in (-.28, 0, .28):
        arch.slab("Copper", x+ox, 5.21, .052, 1.12, .9)
    arch.slab("Salt", x, 5.81, 1.46, .2, .9, bevel=.045)
    arch.prism("Patina", [(x-.63,5.91),(x+.63,5.91),(x,7.02)], .76, bevel=.04)
    arch.gem("Copper", x, 7, .134, .41, .22)

# Voussoirs follow nested ellipses around a large, unobstructed opening.
def arch_point(a, r):
    return (math.cos(a)*(4.43+r), 4.51+math.sin(a)*(2.01+r))


for i in range(19):
    a, b = math.pi*(i+.014)/19, math.pi*(i+.986)/19
    rise = .80 if i == 9 else (.46 if i in (3, 13, 14) else .62)
    arch.prism(("Slate","Ash","Salt","Ash")[i % 4],
               [arch_point(a,0),arch_point(a,rise),arch_point(b,rise),arch_point(b,0)],
               .73, bevel=.03)
    arch.prism("Copper", [arch_point(a,-.085),arch_point(a,0),
                          arch_point(b,0),arch_point(b,-.085)], .78)

# Negative-space keyhole in a luminous lozenge, readable from either approach.
arch.gem("Copper", 0, 6.83, 1.04, 1.25, .88)
arch.gem("Iron", 0, 6.83, .93, 1.12, .92)
arch.gem("Jade", 0, 6.83, .72, .91, .96)
arch.gem("Iron", 0, 7.06, .30, .30, 1)
arch.prism("Iron", [(-.2,6.31),(.2,6.31),(0,7.04)], 1)
arch.save()

for sign, name in ((-1, "West"), (1, "East")):
    pivot = sign * 4.25
    door = Part(name, pivot)
    for y in (.37, .88, 2.72):
        door.slab("Iron", sign*2.14, y, 4.22, .16, .15)
        door.slab("Copper", sign*2.14, y, 4.22, .032, .174)
    for i in range(13):
        x = pivot - sign*(.09 + .331*i)
        top = 3.05 + 1.06*(i/12)**2
        door.slab("Iron", x, (top+.15)/2, .11 if i%3 == 0 else .065, top-.15, .115)
        door.gem("Copper" if i%3 == 0 else "Patina", x, top+.08, .124, .228, .146)
        if i%3 == 0:
            door.gem("Jade", x, .62, .11, .18, .17)
    for y in (.88, 2.72):
        door.slab("Copper", pivot, y, .38, .26, .23)
    door.gem("Copper", sign*1.02, 1.80, .81, .85, .16)
    door.gem("Iron", sign*1.02, 1.80, .71, .75, .18)
    door.gem("Jade", sign*1.02, 1.80, .41, .47, .20)
    door.gem("Iron", sign*1.02, 1.80, .23, .28, .22)
    door.save()

bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True,
                          export_texcoords=False, export_animations=False, export_normals=True)
