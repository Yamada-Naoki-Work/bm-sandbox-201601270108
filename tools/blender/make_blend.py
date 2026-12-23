"""今の機体を、Blender 標準のヒューマノイドリグ（Rigify の Basic Human）で扱える .blend / .glb にする。

    python3 tools/blender/make_blend.py export-rig.js の出力フォルダ 保存先フォルダ

pip の bpy（Blender 5.3）で動く。入っているもの・骨の対応・使い方は tools/blender/README.md。
座標: ゲーム (x, y, z)＝右・上・後ろ → Blender (-x, z, y)。機体は -Y（正面ビュー）を向き、左が .L（+X）。
"""
import json, math, os, sys
import bpy          # 先に読む（ほかの Blender の部品は bpy の中にある）
import addon_utils, bmesh
import numpy as np
from mathutils import Matrix, Quaternion, Vector as V

SRC, OUT = [os.path.abspath(p) for p in (sys.argv[1:3] if len(sys.argv) > 2 else ('.', '.'))]
C = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # ゲーム → Blender
CI = C.inverted()

# ゲームの骨 → 標準の骨。この骨だけがゲームの動きで回る（ほかの骨は、基準の姿勢のまま親に付いて動く）
DRIVE = {'pelvis': 'spine', 'spine_01': 'spine.001', 'head': 'spine.006',
         'thigh_l': 'thigh.L', 'thigh_r': 'thigh.R', 'calf_l': 'shin.L', 'calf_r': 'shin.R',
         'upperarm_l': 'upper_arm.L', 'upperarm_r': 'upper_arm.R', 'wing_l': 'wing.L', 'wing_r': 'wing.R'}

# 関節の位置（ゲームの座標。左右は右側＝+x）。回転の中心がゲームと同じになるよう、DRIVE の骨の根元は rest から取る
FIT = {
    'IRONCLAD': dict(neck=(1.42, -.04), elbow=(-.28, .03), wrist=(-.47, -.05), hand=(-.50, -.21), ankle=(.10, .05), ball=(.04, -.19), toe=(.04, -.44), heel=.22),
    'VANGUARD': dict(neck=(1.50, .01), elbow=(-.25, .03), wrist=(-.44, -.05), hand=(-.45, -.21), ankle=(.10, .09), ball=(.04, -.17), toe=(.04, -.33), heel=.19),
}
MATS = {'main': (.36, .45), 'sub': (.48, .68), 'accent': (.32, .52), 'frame': (.55, .78), 'visor': (.4, 0), 'blade': (.4, 0)}   # 粗さ・金属


def g2b(p):
    return (C @ V(p).to_4d()).to_3d()


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]


def mat4(a):
    return Matrix([[a[c * 4 + r] for c in range(4)] for r in range(4)])   # three.js は列優先


def joints(style, rest):
    """標準の骨の (根元, 先)。ゲームの座標"""
    f, o = FIT[style], {k: mat4(m).to_translation() for k, m in rest.items()}
    sp, hd = o['spine_01'], o['head']
    ny, nz = f['neck']
    j = {'spine': (o['pelvis'], sp), 'spine.001': (sp, V((0, sp.y + .15, 0))), 'spine.002': (V((0, sp.y + .15, 0)), V((0, sp.y + .30, 0))),
         'spine.003': (V((0, sp.y + .30, 0)), V((0, ny, nz)))}
    mid = (V((0, ny, nz)) + hd) / 2
    j.update({'spine.004': (V((0, ny, nz)), mid), 'spine.005': (mid, hd), 'spine.006': (hd, hd + V((0, .24, 0)))})
    for S, s, k in (('.L', -1, 'l'), ('.R', 1, 'r')):
        a, t, c = o[f'upperarm_{k}'], o[f'thigh_{k}'], o[f'calf_{k}']
        at = lambda q: V((a.x, a.y + q[0], a.z + q[1]))
        lg = lambda q: V((t.x, q[0], q[1]))
        j['shoulder' + S] = (V((s * .08, a.y - .02, -.03)), V((a.x - s * .06, a.y, 0)))
        j['upper_arm' + S] = (a, at(f['elbow']))
        j['forearm' + S] = (at(f['elbow']), at(f['wrist']))
        j['hand' + S] = (at(f['wrist']), at(f['hand']))
        j['pelvis' + S] = (o['pelvis'], V((s * .24, o['pelvis'].y + .10, -.08)))
        j['thigh' + S] = (t, c)
        j['shin' + S] = (c, lg(f['ankle']))
        j['foot' + S] = (lg(f['ankle']), lg(f['ball']))
        j['toe' + S] = (lg(f['ball']), lg(f['toe']))
        j['heel.02' + S] = (V((t.x + .07, 0, f['heel'])), V((t.x - .07, 0, f['heel'])))   # 内外の向きは左右とも +X（Blender）へ
        if f'wing_{k}' in o:
            w = mat4(rest[f'wing_{k}'])
            j['wing' + S] = (w.to_translation(), w @ V((s * .14, .9, .12)))
    return j


def make_armature(style, J):
    """Rigify の Basic Human を呼び出し、骨の位置だけを機体に合わせる（名前・親子・Rigify の種類は標準のまま）"""
    bpy.ops.object.armature_basic_human_metarig_add()
    ob = bpy.context.object
    ob.name = ob.data.name = f'BM_{style}'
    bpy.ops.object.mode_set(mode='EDIT')
    eb = ob.data.edit_bones
    for n in ('breast.L', 'breast.R'):
        eb.remove(eb[n])
    old = {b.name: ((b.tail - b.head).normalized(), b.z_axis.copy()) for b in eb}
    conn = {b.name: b.use_connect for b in eb}
    for b in eb:
        b.use_connect = False
    for n, (h, t) in J.items():
        if n.startswith('wing'):
            b = eb.new(n)
            b.parent = eb['spine.003']
        b = eb[n]
        b.head, b.tail = g2b(h), g2b(t)
        if n in old:   # ひねりの向きは、標準の骨を今の向きまで回したときのもの
            d, z = old[n]
            b.align_roll(d.rotation_difference((b.tail - b.head).normalized()) @ z)
    for n, c in conn.items():
        eb[n].use_connect = c
    bpy.ops.object.mode_set(mode='OBJECT')
    ob.show_in_front = True
    ob.data.display_type = 'OCTAHEDRAL'
    for p in ob.pose.bones:
        p.rotation_mode = 'QUATERNION'
        if p.name.startswith('wing'):
            p.rigify_type = 'basic.super_copy'
        if p.rigify_type in ('limbs.arm', 'limbs.leg'):
            p.rigify_parameters.segments = p.rigify_parameters.bbones = 1   # 硬い部品なので、手足の骨を細かく分けない
    return ob


def bone_for(part, c, J):
    """部品を付ける標準の骨。c: 部品の中心（ゲームの座標）"""
    g, S = part['bone'], '.L' if c.x < 0 else '.R'
    if g in ('root', 'pelvis'):
        return 'spine'
    if g == 'spine_01':
        return 'shoulder' + S if abs(c.x) > .5 else 'spine.003'
    if g.startswith('upperarm'):
        return 'hand' + S if part['kind'] != 'body' else 'upper_arm' + S if c.y > J['upper_arm' + S][1].y else 'forearm' + S
    if g.startswith('calf'):
        if c.y > .16:
            return 'shin' + S
        return 'toe' + S if c.z < J['toe' + S][0].z else 'foot' + S
    return DRIVE[g]


def part_meshes(part, style, J):
    """部品 → [(骨, bmesh)]。1つの箱が関節をまたぐ所（VANGUARD の腕と足）は、関節で切り分ける"""
    m = C @ mat4(part['matrix'])
    bm = bmesh.new()
    pos = np.array(part['pos']).reshape(-1, 3)
    vs = [bm.verts.new(m @ V(p)) for p in pos]
    for i in range(0, len(part['idx']), 3):
        try:
            bm.faces.new([vs[k] for k in part['idx'][i:i + 3]])
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    bmesh.ops.dissolve_limit(bm, angle_limit=.01, verts=bm.verts, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c = CI @ (sum((v.co for v in bm.verts), V()) / len(bm.verts))
    S, cut = '.L' if c.x < 0 else '.R', None
    if style == 'VANGUARD' and part['kind'] == 'body':
        if part['bone'].startswith('upperarm'):
            cut = ('forearm' + S, 'upper_arm' + S, V((0, 0, 1)))
        elif part['bone'].startswith('calf') and c.y < .1:
            cut = ('toe' + S, 'foot' + S, V((0, 1, 0)))
    if not cut:
        return [(bone_for(part, c, J), bm)]
    a, b, no = cut                                    # a: 先の側、b: 根元の側（no の向き）
    co, res = g2b(J[a][0]), []
    for name, keep in ((a, 'clear_outer'), (b, 'clear_inner')):
        x = bm.copy()
        bmesh.ops.bisect_plane(x, geom=x.verts[:] + x.edges[:] + x.faces[:], plane_co=co, plane_no=no, **{keep: True})
        bmesh.ops.holes_fill(x, edges=[e for e in x.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(x, faces=x.faces)
        res.append((name, x))
    bm.free()
    return res


def make_materials(style, colors):
    r = {}
    for n, (rough, metal) in MATS.items():
        m = bpy.data.materials.new(f'{style}_{n}')
        col = lin(colors.get(n, 0xf97316))
        m.use_nodes = True
        p = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
        p.inputs['Base Color'].default_value = col
        p.inputs['Roughness'].default_value, p.inputs['Metallic'].default_value = rough, metal
        if n in ('visor', 'blade'):
            p.inputs['Emission Color'].default_value = col
            p.inputs['Emission Strength'].default_value = 2
        m.diffuse_color, m.roughness, m.metallic = col, rough, metal
        r[n] = m
    return r


def make_meshes(d, J, mats, arm, col):
    groups = {}
    for part in d['parts']:
        for bone, bm in part_meshes(part, d['style'], J):
            groups.setdefault(part['kind'], []).append((bone, part['slot'], bm))
    objs = []
    for kind, items in groups.items():
        me = bpy.data.meshes.new(f"{d['style']}_{kind}")
        ob = bpy.data.objects.new(me.name, me)
        col.objects.link(ob)
        verts, faces, slots, owner = [], [], [], []
        for bone, slot, bm in items:
            bm.verts.index_update()
            base = len(verts)
            verts += [v.co[:] for v in bm.verts]
            owner += [bone] * len(bm.verts)
            faces += [[base + v.index for v in f.verts] for f in bm.faces]
            slots += [slot] * len(bm.faces)
            bm.free()
        me.from_pydata(verts, [], faces)
        used = [s for s in MATS if s in slots]
        for s in used:
            me.materials.append(mats[s])
        me.polygons.foreach_set('material_index', [used.index(s) for s in slots])
        # 同じ頂点を、標準の骨と、Rigify が作る変形用の骨（DEF-）の両方に付ける。どちらのリグでもそのまま動く
        for bone in dict.fromkeys(owner):
            ids = [i for i, o in enumerate(owner) if o == bone]
            for n in (bone, 'DEF-' + bone):
                ob.vertex_groups.new(name=n).add(ids, 1, 'REPLACE')
        ob.parent = arm
        mod = ob.modifiers.new('STANDARD', 'ARMATURE')
        mod.object = arm
        if kind.startswith('blade'):
            ob.hide_viewport = ob.hide_render = True   # ブレード装備のときだけ表示する
        objs.append(ob)
    return objs


def make_sockets(d, J, arm, col):
    for n, s in d['sockets'].items():
        e = bpy.data.objects.new(f"{n}", None)
        e.empty_display_type, e.empty_display_size = 'SPHERE', .04
        col.objects.link(e)
        g, S = s['bone'], '.L' if s['pos'][0] < 0 else '.R'
        bone = ('hand' + S if g.startswith('upperarm') else 'shoulder' + S if n.startswith('thruster_shoulder') else 'spine.003' if g == 'spine_01' else DRIVE.get(g))
        e.parent = arm
        if bone:
            e.parent_type, e.parent_bone = 'BONE', bone
        bpy.context.view_layer.update()
        e.matrix_world = Matrix.Translation(g2b(s['pos']))


def bone_poses(d, arm, fr):
    """1コマ分: 機体の置き場所（オブジェクト）の行列と、骨ごとの matrix_basis"""
    conv = lambda k: C @ mat4(fr[k]) @ CI
    root = conv('root')
    ri, B, P, basis = root.inverted(), arm.data.bones, {}, {}
    back = {v: k for k, v in DRIVE.items() if k in fr}
    for b in B:   # 親が先に並ぶ
        rel = b.parent.matrix_local.inverted() @ b.matrix_local if b.parent else b.matrix_local
        base = P[b.parent.name] @ rel if b.parent else rel
        if b.name in back:
            k = back[b.name]
            P[b.name] = ri @ conv(k) @ (C @ mat4(d['rest'][k]) @ CI).inverted() @ b.matrix_local
            basis[b.name] = base.inverted() @ P[b.name]
        else:
            P[b.name] = base
    return root, basis


def make_actions(d, arm):
    arm.rotation_mode = 'QUATERNION'
    arm.animation_data_create()
    acts = []
    for mo in d['motions']:
        a = bpy.data.actions.new(mo['key'])
        a.use_fake_user = True
        a.asset_mark()
        a.asset_data.description = mo['label']
        arm.animation_data.action = a
        tracks = {}
        for fr in mo['frames']:
            root, basis = bone_poses(d, arm, fr)
            for path, m in [('', root)] + [(f'pose.bones["{n}"].', m) for n, m in basis.items()]:
                loc, q, _ = m.decompose()
                qs = tracks.setdefault(path + 'rotation_quaternion', [])
                if qs and Quaternion(qs[-1]).dot(q) < 0:
                    q = -q
                qs.append(q[:])
                tracks.setdefault(path + 'location', []).append(loc[:])
        n = len(mo['frames'])
        for path, vals in tracks.items():
            arr = np.array(vals)
            zero = np.array([1, 0, 0, 0] if path.endswith('quaternion') else [0, 0, 0])
            if path.startswith('pose') and path.endswith('location') and np.abs(arr).max() < 1e-4:
                continue
            for i in range(arr.shape[1]):
                fc = a.fcurve_ensure_for_datablock(arm, path, index=i)
                y = arr[:, i]
                ks = np.arange(n) if np.ptp(y) > 1e-5 else np.array([0])
                fc.keyframe_points.add(len(ks))
                co = np.empty(len(ks) * 2)
                co[0::2], co[1::2] = ks + 1, y[ks]
                fc.keyframe_points.foreach_set('co', co)
                fc.keyframe_points.foreach_set('interpolation', [1] * len(ks))   # LINEAR
                fc.update()
        a.use_frame_range = True
        a.frame_start, a.frame_end = 1, n
        acts.append((a, mo))
    return acts


def check(d, arm, acts):
    """書き出した動きが、ゲームの骨の行列と同じになっているか（部品の動きの差の最大, m）"""
    worst, sc = 0, bpy.context.scene
    pts = [V((0, 0, 0)), V((.3, .3, .3)), V((-.3, .8, -.3))]
    for a, mo in acts:
        arm.animation_data.action = a
        n = len(mo['frames'])
        for f in {0, n // 4, n // 2, 3 * n // 4, n - 1}:
            sc.frame_set(f + 1)
            fr = mo['frames'][f]
            for k, b in DRIVE.items():
                if k not in fr:
                    continue
                got = arm.matrix_world @ arm.pose.bones[b].matrix @ arm.data.bones[b].matrix_local.inverted()
                want = C @ mat4(fr[k]) @ mat4(d['rest'][k]).inverted() @ CI
                worst = max(worst, *((got @ p - want @ p).length for p in pts))
    return worst


def add_control_rig(style, arm, meshes, col):
    """Rigify の操作用リグ（IK の手足・腰・胸・頭）を作り、シーンの CONTROL_RIG で切り替えられるようにする"""
    vl = bpy.context.view_layer
    act, arm.animation_data.action = arm.animation_data.action, None
    arm.matrix_world = Matrix()
    for p in arm.pose.bones:
        p.matrix_basis = Matrix()
    bpy.ops.object.select_all(action='DESELECT')
    vl.objects.active = arm
    arm.select_set(True)
    before = set(bpy.data.objects)
    bpy.ops.pose.rigify_generate()
    ctrl = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o not in before)
    ctrl.name = ctrl.data.name = f'BM_{style}_CTRL'
    for c in list(ctrl.users_collection):
        c.objects.unlink(ctrl)
    col.objects.link(ctrl)
    ctrl.show_in_front = True
    sc = bpy.context.scene
    sc['CONTROL_RIG'] = False
    sc.id_properties_ui('CONTROL_RIG').update(description='オンにすると、機体が Rigify の操作用リグ（IK）で動く。オフはゲームの動き（標準の骨）')

    def drive(o, path, expr):
        dr = o.driver_add(path).driver
        dr.type = 'SCRIPTED'
        v = dr.variables.new()
        v.name = 'c'
        v.type = 'SINGLE_PROP'
        v.targets[0].id_type = 'SCENE'
        v.targets[0].id = sc
        v.targets[0].data_path = '["CONTROL_RIG"]'
        dr.expression = expr
    for o in meshes:
        m = o.modifiers.new('CONTROL', 'ARMATURE')
        m.object = ctrl
        for q in ('show_viewport', 'show_render'):
            drive(o, f'modifiers["STANDARD"].{q}', 'not c')
            drive(o, f'modifiers["CONTROL"].{q}', 'c')
        # 親を外す（標準の骨の置き場所が、操作用リグのときに二重に掛からないように）
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    drive(ctrl, 'hide_viewport', 'not c')
    drive(arm, 'hide_viewport', 'c')
    arm.animation_data.action = act
    return ctrl


def build(style):
    d = json.load(open(os.path.join(SRC, f'rig_{style}.json'), encoding='utf8'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.addons.new().module = 'rigify'
    addon_utils.enable('rigify')
    sc = bpy.context.scene
    sc.name = style
    sc.render.fps = d['fps']
    sc.unit_settings.system = 'METRIC'
    J = joints(style, d['rest'])
    arm = make_armature(style, J)
    cols = {}
    for n in ('MODEL', 'RIG', 'SOCKETS'):
        cols[n] = bpy.data.collections.new(n)
        sc.collection.children.link(cols[n])
    for c in list(arm.users_collection):
        c.objects.unlink(arm)
    cols['RIG'].objects.link(arm)
    meshes = make_meshes(d, J, make_materials(style, d['colors']), arm, cols['MODEL'])
    make_sockets(d, J, arm, cols['SOCKETS'])
    arm['game_version'] = d['version']
    acts = make_actions(d, arm)
    err = check(d, arm, acts)
    assert err < 2e-3, f'{style}: ゲームの動きと {err * 1000:.2f}mm ずれている'
    # ほかのソフト・古い Blender 用（標準の骨だけ。操作用リグは入らない）
    glb = os.path.join(OUT, f'BM_{style}.glb')
    arm.animation_data.action = acts[0][0]
    sc.frame_set(1)
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', export_animation_mode='ACTIONS', export_yup=True, export_force_sampling=True, export_extras=True)
    ctrl = add_control_rig(style, arm, meshes, cols['RIG'])
    sc.frame_start, sc.frame_end = 1, len(acts[0][1]['frames'])
    sc.frame_set(1)
    for m in list(bpy.data.actions):
        m.use_fake_user = True
    f = os.path.join(OUT, f'BM_{style}.blend')
    bpy.ops.wm.save_as_mainfile(filepath=f, compress=True)
    print(f"{style}: 骨 {len(arm.data.bones)}・操作用 {len(ctrl.data.bones)}・動き {len(acts)}・頂点 {sum(len(o.data.vertices) for o in meshes)}・ゲームとの差 {err * 1000:.3f}mm"
          f"・.blend {os.path.getsize(f) >> 10}KB・.glb {os.path.getsize(glb) >> 10}KB")


if __name__ == '__main__':
    for s in FIT:
        build(s)
