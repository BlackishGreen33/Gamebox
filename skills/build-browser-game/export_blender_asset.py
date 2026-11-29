import json
import math
import sys
from pathlib import Path

import bpy
import bmesh

TRIANGLE_LIMIT = 100_000


def create_part(part):
    match part["shape"]:
        case "box":
            bpy.ops.mesh.primitive_cube_add()
        case "sphere":
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2)
        case "cylinder":
            bpy.ops.mesh.primitive_cylinder_add(vertices=16)
        case "cone":
            bpy.ops.mesh.primitive_cone_add(vertices=16)

    obj = bpy.context.object
    width, height, depth = part["size"]
    x, y, z = part["position"]
    obj.dimensions = (width, depth, height)
    obj.location = (x, -z, y)
    obj.rotation_euler.z = math.radians(part.get("yaw", 0))

    color = part["color"].lstrip("#")
    srgb = [int(color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = tuple(value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in srgb)
    material = bpy.data.materials.new("Paint")
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*linear, 1)
    shader.inputs["Roughness"].default_value = 1
    obj.data.materials.append(material)
    return obj


def check_geometry(mesh, weld=False):
    editable = bmesh.new()
    try:
        editable.from_mesh(mesh)
        if weld:
            # glTF splits vertices at normal and UV seams.
            bmesh.ops.remove_doubles(editable, verts=list(editable.verts), dist=1e-6)
        if any(not edge.is_manifold for edge in editable.edges):
            raise ValueError("Mesh has open or non-manifold edges")
        if any(face.calc_area() < 1e-9 for face in editable.faces):
            raise ValueError("Mesh has degenerate faces")
    finally:
        editable.free()
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def unwrap(model):
    uv = model.data.uv_layers.new(name="GameboxBake")
    model.data.uv_layers.active = uv
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")
    check_uvs(model.data, atlas=True)
    return model.data.uv_layers.active.name


def check_uvs(mesh, atlas=False):
    uv = mesh.uv_layers.active
    if uv is None or len(uv.data) != len(mesh.loops):
        raise ValueError("Missing UV coordinates")
    if any(not math.isfinite(axis) for point in uv.data for axis in point.uv):
        raise ValueError("Non-finite UV coordinates")
    if atlas and any(not -0.001 <= axis <= 1.001 for point in uv.data for axis in point.uv):
        raise ValueError("UV coordinates are outside the texture")
    for triangle in mesh.loop_triangles:
        a, b, c = (uv.data[loop].uv for loop in triangle.loops)
        area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
        if abs(area) < 1e-10:
            raise ValueError("Mesh has degenerate UV triangles")


def bake_lighting(model, uv_name):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 2
    scene.cycles.samples = 12

    world = bpy.data.worlds.new("Ambient")
    world.use_nodes = True
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.45
    scene.world = world
    sun = bpy.data.lights.new("Key", "SUN")
    sun.energy = 2
    light = bpy.data.objects.new("Key", sun)
    scene.collection.objects.link(light)
    light.rotation_euler = (0.55, -0.45, -0.35)

    image = bpy.data.images.new("Baked lighting", width=256, height=256, alpha=False)
    for material in model.data.materials:
        tree = material.node_tree
        shader = next((node for node in tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
        if shader is None:
            raise ValueError("Lighting bake requires opaque materials with a lit base color")
        alpha = shader.inputs["Alpha"]
        transmission = shader.inputs["Transmission Weight"]
        if alpha.is_linked or alpha.default_value < 1 or transmission.is_linked or transmission.default_value > 0:
            raise ValueError("Lighting bake requires opaque materials with a lit base color")
        metallic = shader.inputs["Metallic"]
        for link in list(metallic.links):
            tree.links.remove(link)
        metallic.default_value = 0
        nodes = tree.nodes
        nodes.active = nodes.new("ShaderNodeTexImage")
        nodes.active.image = image

    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR", "DIRECT", "INDIRECT"}, margin=3, uv_layer=uv_name)
    image.pack()
    for uv in list(model.data.uv_layers):
        if uv.name != uv_name:
            model.data.uv_layers.remove(uv)
    model.data.uv_layers[uv_name].active_render = True

    baked = bpy.data.materials.new("Baked lighting")
    baked.use_nodes = True
    nodes = baked.node_tree.nodes
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    shader = nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (0, 0, 0, 1)
    shader.inputs["Roughness"].default_value = 1
    shader.inputs["Specular IOR Level"].default_value = 0
    shader.inputs["Emission Strength"].default_value = 1
    baked.node_tree.links.new(texture.outputs["Color"], shader.inputs["Emission Color"])
    for polygon in model.data.polygons:
        polygon.material_index = 0
    model.data.materials.clear()
    model.data.materials.append(baked)


def export_static_model(parts, name, output, weld=False):
    if not parts:
        raise ValueError("Model has no meshes")
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True, isolate_users=True)
    if len(parts) > 1:
        bpy.ops.object.join()

    model = bpy.context.object
    model.name = name
    triangles = check_geometry(model.data, weld=weld)
    if not 0 < triangles <= TRIANGLE_LIMIT:
        raise ValueError(f"Model has {triangles} triangles")
    points = model.data.vertices
    feet = min(point.co.z for point in points)
    center_x = (min(point.co.x for point in points) + max(point.co.x for point in points)) / 2
    center_y = (min(point.co.y for point in points) + max(point.co.y for point in points)) / 2
    for point in points:
        point.co.x -= center_x
        point.co.y -= center_y
        point.co.z -= feet
    model.data.update()

    if model.location.length > 1e-6 or abs(min(point.co.z for point in points)) > 1e-6:
        raise ValueError("Model origin is off the ground")
    bake_lighting(model, unwrap(model))
    bpy.ops.export_scene.gltf(
        filepath=str(output),
        export_format="GLB",
        export_image_format="WEBP",
        export_draco_mesh_compression_enable=True,
        export_yup=True,
        use_selection=True,
    )
    with output.open("rb") as stream:
        stream.seek(12)
        json_size = int.from_bytes(stream.read(4), "little")
        stream.read(4)
        exported = json.loads(stream.read(json_size))
    extensions = exported.get("extensionsUsed", [])
    if not {"KHR_draco_mesh_compression", "EXT_texture_webp"} <= set(extensions):
        raise ValueError("Export is missing Draco or WebP")
    print(f"GAMEBOX_TRIANGLES={triangles}")


def import_model(source):
    bpy.ops.import_scene.gltf(filepath=str(source), merge_vertices=True)
    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]


def optimize_asset(source, output):
    meshes = import_model(source)
    scene = bpy.context.scene
    if bpy.data.actions or any(obj.type == "ARMATURE" for obj in scene.objects) or any(
        obj.data.shape_keys for obj in meshes
    ):
        raise ValueError("Lighting bake requires a static model without animation, a rig, or morph targets")
    for obj in scene.objects:
        if obj.type == "LIGHT":
            obj.hide_render = True
    default_material = None
    for obj in meshes:
        materials = obj.data.materials
        if not materials:
            materials.append(None)
        for index, material in enumerate(materials):
            if material is None:
                if default_material is None:
                    default_material = bpy.data.materials.new("Default glTF material")
                    default_material.use_nodes = True
                    shader = default_material.node_tree.nodes.get("Principled BSDF")
                    shader.inputs["Base Color"].default_value = (1, 1, 1, 1)
                materials[index] = default_material
    export_static_model(meshes, "Baked model", output, weld=True)


def inspect_asset(source):
    meshes = import_model(source)
    issues = set()
    triangles = 0
    minimum = [math.inf] * 3
    maximum = [-math.inf] * 3
    roots = set()
    for obj in meshes:
        mesh = obj.data
        mesh.calc_loop_triangles()
        triangles += len(mesh.loop_triangles)
        try:
            check_geometry(mesh, weld=True)
        except ValueError as error:
            issues.add(str(error))
        try:
            check_uvs(mesh)
        except ValueError as error:
            issues.add(str(error))

        root = obj
        while root.parent:
            root = root.parent
        roots.add(root)
        for vertex in mesh.vertices:
            position = obj.matrix_world @ vertex.co
            for axis, value in enumerate(position):
                minimum[axis] = min(minimum[axis], value)
                maximum[axis] = max(maximum[axis], value)

    if not 0 < triangles <= TRIANGLE_LIMIT:
        issues.add("Model is empty or exceeds the triangle budget")
    if triangles:
        origin = next(iter(roots)).matrix_world.translation if len(roots) == 1 else (0, 0, 0)
        for axis, pivot in enumerate(origin):
            center = minimum[axis] if axis == 2 else (minimum[axis] + maximum[axis]) / 2
            tolerance = max(0.005, (maximum[axis] - minimum[axis]) * (0.02 if axis == 2 else 0.15))
            if abs(pivot - center) > tolerance:
                issues.add("Model origin is away from the ground center")
                break

    print("GAMEBOX_INSPECTION=" + json.dumps({"triangles": triangles, "issues": sorted(issues)}))


if __name__ == "__main__":
    operation, source, *arguments = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        match operation:
            case "inspect":
                inspect_asset(Path(source))
            case "optimize":
                optimize_asset(Path(source), Path(arguments[0]))
            case "export":
                spec = json.loads(Path(source).read_text())
                parts = [create_part(part) for part in spec["parts"]]
                export_static_model(parts, spec["name"], Path(arguments[0]))
    except ValueError as error:
        print(f"GAMEBOX_ASSET_ERROR={error}", flush=True)
        raise
