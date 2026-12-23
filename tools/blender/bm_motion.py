"""Blender で作った動きを、ゲーム用のファイル（JSON）に書き出す。

Blender の中で: 3D ビューの右の帯（N キー）→「BM」タブ。BM_<機体>.blend には最初から入っている。
    ほかのファイルで使うときは、このファイルをアドオンとしてインストールする（編集 → プリファレンス → アドオン → ディスクからインストール）。
コマンドで: python3 tools/blender/bm_motion.py ファイル.blend アクション名 出力.json（pip の bpy が要る）

標準の骨のリグ（BM_<機体>）でも、Rigify の操作用リグ（BM_<機体>_CTRL）でも書き出せる。
"""
bl_info = {"name": "BM motion export", "author": "BallisticMessiah", "version": (1, 0, 0), "blender": (4, 4, 0),
           "location": "3D View > Sidebar > BM", "category": "Animation"}
import json
import os
import re
import sys

import bpy
from mathutils import Matrix

C = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))   # ゲーム (右, 上, 後ろ) → Blender。逆は転置
# ゲームの骨 → (標準の骨, 親のゲームの骨, 回転の中心を持つ標準の骨)
BONES = {'pelvis': ('spine', None, 'spine'), 'spine_01': ('spine.003', 'pelvis', 'spine.001'), 'head': ('spine.006', 'spine_01', 'spine.006')}
for _s, _S in (('l', '.L'), ('r', '.R')):
    BONES.update({f'upperarm_{_s}': ('upper_arm' + _S, 'spine_01', 'upper_arm' + _S), f'lowerarm_{_s}': ('forearm' + _S, f'upperarm_{_s}', 'forearm' + _S),
                  f'hand_{_s}': ('hand' + _S, f'lowerarm_{_s}', 'hand' + _S), f'thigh_{_s}': ('thigh' + _S, 'pelvis', 'thigh' + _S),
                  f'calf_{_s}': ('shin' + _S, f'thigh_{_s}', 'shin' + _S), f'foot_{_s}': ('foot' + _S, f'calf_{_s}', 'foot' + _S),
                  f'ball_{_s}': ('toe' + _S, f'foot_{_s}', 'toe' + _S), f'wing_{_s}': ('wing' + _S, 'spine_01', 'wing' + _S)})
MAX_FRAMES = 1800


class ExportError(Exception):
    pass


def bone_name(arm, n):
    """Rigify の操作用リグでは、機体を動かしているのは変形用の骨（DEF-）"""
    return 'DEF-' + n if 'DEF-' + n in arm.data.bones else n


def export_motion(context, arm, action, slot=''):
    """アクションを1コマずつ動かして、ゲームの骨の回転と位置にする"""
    missing = [s for g, (s, _, _) in BONES.items() if not g.startswith('wing') and bone_name(arm, s) not in arm.data.bones]
    if missing:
        raise ExportError('標準のヒューマノイドの骨がありません: ' + ', '.join(missing[:5]))
    if arm.hide_viewport or not arm.visible_get():
        raise ExportError(f'{arm.name} が隠れています（CONTROL_RIG の切り替えを確かめてください）')
    sc = context.scene
    f0, f1 = (int(round(v)) for v in action.frame_range)
    n = f1 - f0 + 1
    if n > MAX_FRAMES:
        raise ExportError(f'長すぎます（{n}コマ。上限は {MAX_FRAMES}）')
    game = [g for g, (s, _, _) in BONES.items() if bone_name(arm, s) in arm.data.bones]
    rest = {g: arm.data.bones[bone_name(arm, BONES[g][2])].head_local.copy() for g in game}
    rb = {g: arm.data.bones[bone_name(arm, BONES[g][0])] for g in game}
    stretch = 0
    ctrl_root = 'root' if bone_name(arm, 'spine') != 'spine' and 'root' in arm.data.bones else None
    r_inv = arm.data.bones[ctrl_root].matrix_local.inverted() if ctrl_root else None
    tr = {g: ([], []) for g in ['root'] + game}

    def put(g, m):
        q = (C.transposed() @ m.to_3x3().normalized() @ C).to_quaternion()
        r, p = tr[g]
        if r and sum(a * b for a, b in zip(r[-1], (q.x, q.y, q.z, q.w))) < 0:
            q.negate()
        r.append((q.x, q.y, q.z, q.w))
        p.append(tuple(C.transposed() @ m.to_translation()))
    keep, keep_act = sc.frame_current, arm.animation_data.action if arm.animation_data else None
    if not arm.animation_data:
        arm.animation_data_create()
    try:
        arm.animation_data.action = action
        for f in range(f0, f1 + 1):
            sc.frame_set(f)
            ob = arm.evaluated_get(context.evaluated_depsgraph_get())
            pb = ob.pose.bones
            R = ob.matrix_world.copy()
            base = Matrix()
            if ctrl_root:
                d = pb[ctrl_root].matrix @ r_inv
                R, base = R @ d, d.inverted()
            put('root', R)
            D = {}   # 基準の姿勢からの動き。機体は硬いので、骨の伸び縮みは捨てて、関節の位置と向きだけを使う
            for g in game:
                m = pb[rb[g].name].matrix
                stretch = max(stretch, *(abs(v - 1) for v in m.to_scale()))
                q = m.to_quaternion() @ rb[g].matrix_local.to_quaternion().inverted()
                D[g] = base @ Matrix.Translation(m.to_translation()) @ q.to_matrix().to_4x4() @ Matrix.Translation(-rb[g].head_local)
            for g in game:
                par = BONES[g][1]
                L = D[par].inverted() @ D[g] if par else D[g]
                put(g, Matrix.Translation(L @ rest[g] - rest[g]) @ L.to_quaternion().to_matrix().to_4x4())
    finally:
        arm.animation_data.action = keep_act
        sc.frame_set(keep)
    # 出発点（最初のコマの水平の位置）を原点にする
    ox, _, oz = tr['root'][1][0]
    tr['root'] = (tr['root'][0], [(x - ox, y, z - oz) for x, y, z in tr['root'][1]])

    def pack(rows, digits, tol, zero):
        same = all(max(abs(a - b) for a, b in zip(r, rows[0])) < tol for r in rows)
        rows = rows[:1] if same else rows
        if same and max(abs(a - b) for a, b in zip(rows[0], zero)) < tol:
            return None
        return [round(v, digits) + 0.0 for r in rows for v in r]

    def track(g):
        r, p = pack(tr[g][0], 5, 2e-5, (0, 0, 0, 1)), pack(tr[g][1], 4, 1e-4, (0, 0, 0))
        return {k: v for k, v in (('r', r), ('p', p)) if v}
    out = {'format': 'bm-motion', 'v': 1, 'name': action.name, 'fps': round(sc.render.fps / sc.render.fps_base, 3), 'frames': n, 'loop': bool(action.use_cyclic)}
    if slot:
        out['slot'] = slot
    out['root'] = track('root')
    out['bones'] = {g: track(g) for g in game}
    export_motion.stretch = stretch
    return out


def write_motion(path, data):
    with open(path, 'w', encoding='utf8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))


# ---------------------------------------------------------------- Blender の画面
SLOTS = [('IDLE', '待機'), ('FRONT_BOOST', '前ブースト'), ('RE_BOOST', '再加速'), ('SLIDE_R', '右スライド'), ('SLIDE_L', '左スライド'), ('JUMP', 'ジャンプ'),
         ('BACK_BOOST', '後退'), ('HARD_BRAKE', '急ブレーキ'), ('RETRO_BRAKE', '逆噴射ブレーキ'), ('STABLE_BURST', '安定射撃'), ('COVER', 'カバー'),
         ('LANDING', '高所から着地'), ('SHOT_R', '射撃（右腕）'), ('SHOT_L', '射撃（左腕）'), ('SLASH_R', 'ブレード（右腕）'), ('SLASH_L', 'ブレード（左腕）')]
_items = [('NONE', '名前で決める', 'アクション名が JUMP などなら、その動作で使う')] + [(k, f'{t}（{k}）', '') for k, t in SLOTS]


def _armature(context):
    o = context.object
    return o if o and o.type == 'ARMATURE' else None


class BM_OT_export_motion(bpy.types.Operator):
    bl_idname = 'bm.export_motion'
    bl_label = 'ゲーム用に書き出す'
    bl_description = '選んだリグの、今のアクションを、ゲームのモーションビューワーで読み込めるファイルにする'
    filepath: bpy.props.StringProperty(subtype='FILE_PATH')
    filter_glob: bpy.props.StringProperty(default='*.json', options={'HIDDEN'})

    @classmethod
    def poll(cls, context):
        a = _armature(context)
        return bool(a and a.animation_data and a.animation_data.action)

    def invoke(self, context, event):
        name = re.sub(r'[\\/:*?"<>|]', '_', _armature(context).animation_data.action.name)
        self.filepath = os.path.join(os.path.dirname(bpy.data.filepath), name + '.json')
        context.window_manager.fileselect_add(self)
        return {'RUNNING_MODAL'}

    def execute(self, context):
        a = _armature(context)
        slot = context.scene.bm_motion_slot
        try:
            d = export_motion(context, a, a.animation_data.action, '' if slot == 'NONE' else slot)
        except ExportError as e:
            self.report({'ERROR'}, str(e))
            return {'CANCELLED'}
        write_motion(bpy.path.ensure_ext(self.filepath, '.json'), d)
        self.report({'INFO'}, f"書き出しました: {d['name']}（{d['frames']}コマ）")
        if export_motion.stretch > .03:
            self.report({'WARNING'}, f'骨が最大 {export_motion.stretch * 100:.0f}% 伸び縮みしています。ゲームの機体は伸びないので、関節に隙間が出ます（IK_Stretch を 0 に）')
        return {'FINISHED'}


class BM_PT_motion(bpy.types.Panel):
    bl_label = 'BallisticMessiah'
    bl_space_type, bl_region_type, bl_category = 'VIEW_3D', 'UI', 'BM'

    def draw(self, context):
        c, sc, a = self.layout.column(), context.scene, _armature(context)
        if 'CONTROL_RIG' in sc:
            c.prop(sc, '["CONTROL_RIG"]', text='操作用リグ（IK）で動かす', toggle=True)
        if not a:
            c.label(text='リグを選んでください', icon='INFO')
            return
        c.label(text=a.name, icon='ARMATURE_DATA')
        if not a.animation_data:
            c.label(text='まだ動きがありません（キーを打つとできます）', icon='INFO')
            return
        c.template_ID(a.animation_data, 'action', new='action.new')
        act = a.animation_data.action
        if act:
            c.prop(act, 'use_cyclic', text='繰り返す（待機など）')
            c.prop(sc, 'bm_motion_slot', text='試合で使う動作')
            c.operator('bm.export_motion', icon='EXPORT')


def register():
    bpy.types.Scene.bm_motion_slot = bpy.props.EnumProperty(name='動作', items=_items, default='NONE')
    for k in (BM_OT_export_motion, BM_PT_motion):
        try:
            bpy.utils.register_class(k)
        except ValueError:   # もう一度実行したとき
            bpy.utils.unregister_class(getattr(bpy.types, k.__name__))
            bpy.utils.register_class(k)


def unregister():
    for k in (BM_PT_motion, BM_OT_export_motion):
        bpy.utils.unregister_class(k)
    del bpy.types.Scene.bm_motion_slot


def _cli(blend, action, out):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend))
    act = bpy.data.actions[action]
    ctrl = any('torso' in fc.data_path or '_ik' in fc.data_path or '_fk' in fc.data_path
               for l in act.layers for s in l.strips for b in s.channelbags for fc in b.fcurves)
    sc = bpy.context.scene
    if 'CONTROL_RIG' in sc:
        sc['CONTROL_RIG'] = ctrl
        sc.update_tag()
        sc.frame_set(sc.frame_current)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o.name.endswith('_CTRL') == ctrl)
    d = export_motion(bpy.context, arm, act)
    write_motion(out, d)
    print(f"{arm.name}: {d['name']} {d['frames']}コマ → {out}（{os.path.getsize(out) >> 10}KB）骨の伸び {export_motion.stretch * 100:.1f}%")


if __name__ == '__main__':
    if bpy.app.module and len(sys.argv) > 3:
        _cli(*sys.argv[1:4])
    else:
        register()
