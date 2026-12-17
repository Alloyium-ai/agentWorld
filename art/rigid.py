"""Shared rigid prop authoring tools for agentWorld, Apache-2.0."""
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


def export():
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True,
                              export_texcoords=False, export_animations=False, export_normals=True)
