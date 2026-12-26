extends Node3D
# 画素の重さの計測。web/pixel-scene.js（Three.js 版）と同じ配置・同じ画素数。
# 画素数の基準 = iPhone の Safari の 1179x2085。端末の画面の大きさに関係なく、倍率 s のとき 基準 x s x s 画素で描く。
const BASE_PIXELS := 1179.0 * 2085.0
const SCALES := [0.5, 0.75, 1.0, 1.5, 2.0]
# 名前, 模様, 影, 煙
const CASES := [["単純な材質", false, false, false], ["質感", true, false, false], ["質感＋影", true, true, false], ["質感＋影＋煙24枚", true, true, true]]
const WARMUP := 1.2
const MEASURE := 4.0
var step_time := MEASURE
var warm_time := WARMUP
var cam := Camera3D.new()
var sun := DirectionalLight3D.new()
var smoke := Node3D.new()
var surfaces: Array = []   # [MeshInstance3D, 質感の材質, 単純な材質]
var info: Label
var result: RichTextLabel
var buttons: Array[Button] = []
var mode := ""
var case_i := 0
var step := 0
var t := 0.0
var clock := 0.0
var last_us := 0
var live: Array[float] = []
var frames: Array[float] = []
var cpu_sum := 0.0
var gpu_sum := 0.0
var next_report := 0.0
var log_text := ""
var scale_now := 1.0

func tex(n: String) -> ImageTexture:
	var img: Image = (load("res://pixel/%s.png" % n) as Texture2D).get_image()
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func material(n: String) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_texture = tex(n + "_albedo")
	m.normal_enabled = true
	m.normal_texture = tex(n + "_normal")
	var orm := tex(n + "_orm")
	m.roughness_texture = orm
	m.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_GREEN
	m.metallic = 1.0
	m.metallic_texture = orm
	m.metallic_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_BLUE
	return m

func plain(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = 0.8
	return m

# 5面の箱（底なし）。模様は 1m あたり 1/uv 枚
func box(w: float, h: float, d: float, uv: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var hw := w / 2
	var hd := d / 2
	# 左下・右下・右上・左上（外から見て）
	var quads := [
		[Vector3(-hw, 0, hd), Vector3(hw, 0, hd), Vector3(hw, h, hd), Vector3(-hw, h, hd), Vector3(0, 0, 1), w, h],
		[Vector3(hw, 0, -hd), Vector3(-hw, 0, -hd), Vector3(-hw, h, -hd), Vector3(hw, h, -hd), Vector3(0, 0, -1), w, h],
		[Vector3(hw, 0, hd), Vector3(hw, 0, -hd), Vector3(hw, h, -hd), Vector3(hw, h, hd), Vector3(1, 0, 0), d, h],
		[Vector3(-hw, 0, -hd), Vector3(-hw, 0, hd), Vector3(-hw, h, hd), Vector3(-hw, h, -hd), Vector3(-1, 0, 0), d, h],
		[Vector3(-hw, h, hd), Vector3(hw, h, hd), Vector3(hw, h, -hd), Vector3(-hw, h, -hd), Vector3(0, 1, 0), w, d]]
	for q in quads:
		var uvs := [Vector2(0, q[6] / uv), Vector2(q[5] / uv, q[6] / uv), Vector2(q[5] / uv, 0), Vector2(0, 0)]
		for i in [0, 2, 1, 0, 3, 2]:   # Godot は時計回りが表
			st.set_normal(q[4])
			st.set_uv(uvs[i])
			st.add_vertex(q[i])
	st.generate_tangents()
	return st.commit()

func add(mesh: Mesh, pos: Vector3, yaw: float, rich: Material, simple: Material) -> void:
	var m := MeshInstance3D.new()
	m.mesh = mesh
	m.position = pos
	m.rotation.y = yaw
	add_child(m)
	surfaces.append([m, rich, simple])

func _ready() -> void:
	var env := Environment.new()
	var sky := Sky.new()
	var pano := PanoramaSkyMaterial.new()
	pano.panorama = tex("sky")
	sky.sky_material = pano
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.fog_enabled = true
	env.fog_light_color = Color(0.6, 0.64, 0.68)
	env.fog_density = 0.006
	env.fog_sky_affect = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	sun.rotation_degrees = Vector3(-50, 35, 0)
	sun.light_energy = 1.2
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 100
	add_child(sun)
	cam.fov = 75
	cam.far = 400
	add_child(cam)
	cam.add_child(smoke)
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://pixel/layout.json"))
	var wall := material("wall")
	var road := material("road")
	var wall0 := plain(Color(0.6, 0.57, 0.52))
	var road0 := plain(Color(0.3, 0.3, 0.3))
	add(box(120, 0.01, 260, 6), Vector3(0, -0.01, -100), 0, road, road0)
	for b in data.buildings:
		add(box(b[2], b[4], b[3], 12), Vector3(b[0], 0, b[1]), 0, wall, wall0)
	for p in data.props:
		add(box(p[2], p[4], p[3], 3), Vector3(p[0], 0, p[1]), p[5], road, road0)
	var sm := StandardMaterial3D.new()
	sm.albedo_texture = tex("smoke")
	sm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	sm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	sm.disable_fog = true
	for q in data.smoke:
		var m := MeshInstance3D.new()
		var quad := QuadMesh.new()
		quad.size = Vector2(q[3], q[3])
		m.mesh = quad
		m.material_override = sm
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		m.position = Vector3(q[0], q[1], q[2])
		smoke.add_child(m)
	build_ui()
	RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	Engine.max_fps = 0
	apply_case(3)
	set_scale3d(1.0)
	log_text = header()
	result.text = "「画素テスト」を押すと約2分で自動計測します。\n低電力モードはオフ、ケーブルは抜いてください。"
	for a in OS.get_cmdline_user_args():
		if a == "--quick":
			step_time = 0.3
			warm_time = 0.2
			await get_tree().create_timer(1.0).timeout
			get_viewport().get_texture().get_image().save_png("/tmp/pixel-godot.png")
			start_test()

func header() -> String:
	return "BM Pixel 0.3 / Godot %s\n%s / %s %s\nrenderer=%s driver=%s gpu=%s\nscreen=%s refresh=%.0fHz 基準=%d画素\n" % [
		Engine.get_version_info().string, OS.get_model_name(), OS.get_name(), OS.get_version(),
		RenderingServer.get_current_rendering_method(), RenderingServer.get_current_rendering_driver_name(),
		RenderingServer.get_video_adapter_name(), str(DisplayServer.window_get_size()), DisplayServer.screen_get_refresh_rate(), BASE_PIXELS]

func set_scale3d(s: float) -> void:
	scale_now = s
	var v := DisplayServer.window_get_size()
	get_viewport().scaling_3d_scale = clampf(s * sqrt(BASE_PIXELS / (float(v.x) * v.y)), 0.1, 2.0)

func apply_case(i: int) -> void:
	var c: Array = CASES[i]
	for s in surfaces:
		s[0].material_override = s[1] if c[1] else s[2]
	sun.shadow_enabled = c[2]
	smoke.visible = c[3]

func build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var root := MarginContainer.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	for k in [["margin_top", 60], ["margin_left", 14], ["margin_right", 14], ["margin_bottom", 40]]:
		root.add_theme_constant_override(k[0], k[1])
	layer.add_child(root)
	var col := VBoxContainer.new()
	root.add_child(col)
	info = Label.new()
	info.add_theme_font_size_override("font_size", 20)
	info.add_theme_color_override("font_outline_color", Color.BLACK)
	info.add_theme_constant_override("outline_size", 6)
	col.add_child(info)
	var gap := Control.new()
	gap.size_flags_vertical = Control.SIZE_EXPAND_FILL
	gap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	col.add_child(gap)
	result = RichTextLabel.new()
	result.fit_content = true
	result.add_theme_font_size_override("normal_font_size", 11)
	result.add_theme_color_override("font_outline_color", Color.BLACK)
	result.add_theme_constant_override("outline_size", 5)
	col.add_child(result)
	var grid := GridContainer.new()
	grid.columns = 2
	col.add_child(grid)
	for b in [["画素テスト", start_test], ["10分テスト", start_long], ["箱テストへ", func(): get_tree().change_scene_to_file("res://main.tscn")], ["結果をコピー", copy_log]]:
		var n := Button.new()
		n.text = b[0]
		n.custom_minimum_size = Vector2(0, 52)
		n.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		n.add_theme_font_size_override("font_size", 18)
		n.pressed.connect(b[1])
		grid.add_child(n)
		buttons.append(n)

func copy_log() -> void:
	DisplayServer.clipboard_set(log_text)
	buttons[3].text = "コピーしました"
	await get_tree().create_timer(1.5).timeout
	buttons[3].text = "結果をコピー"

func start_test() -> void:
	mode = "test"
	case_i = 0
	log_text = header()
	begin_case()

func begin_case() -> void:
	step = 0
	apply_case(case_i)
	log_text += "■%s\n倍率%%/fps/下位1%%/CPUms/GPUms/描画回数\n" % CASES[case_i][0]
	begin()

func begin() -> void:
	set_scale3d(SCALES[step])
	t = 0.0
	reset_stats()

# 10分テスト: 質感＋影 を 100% で続け、熱で遅くなるかを見る
func start_long() -> void:
	mode = "long"
	apply_case(2)
	set_scale3d(1.0)
	t = 0.0
	next_report = warm_time + 60.0
	log_text = header() + "[10分テスト] 質感＋影 100%\n経過/fps/下位1%/CPUms/GPUms\n"
	reset_stats()

func reset_stats() -> void:
	frames.clear()
	cpu_sum = 0.0
	gpu_sum = 0.0

func stats() -> Array:
	var s := frames.duplicate()
	s.sort()
	var total := 0.0
	for f in s:
		total += f
	var n := maxi(1, s.size())
	var k := maxi(1, int(n * 0.01))
	var worst := 0.0
	for i in k:
		worst += s[s.size() - 1 - i]
	return [1000.0 * n / maxf(total, 0.001), 1000.0 * k / maxf(worst, 0.001), cpu_sum / n, gpu_sum / n]

func _process(_d: float) -> void:
	var now := Time.get_ticks_usec()
	if last_us == 0:
		last_us = now
		return
	var ms := (now - last_us) / 1000.0
	last_us = now
	clock += ms / 1000.0
	cam.position = Vector3(sin(clock * 0.4) * 2.0, 4.5, 6.0 + sin(clock * 0.3) * 4.0)
	cam.rotation = Vector3(0.05, sin(clock * 0.5) * 0.35, 0)
	var rid := get_viewport().get_viewport_rid()
	var cpu := RenderingServer.viewport_get_measured_render_time_cpu(rid) + RenderingServer.get_frame_setup_time_cpu()
	var gpu := RenderingServer.viewport_get_measured_render_time_gpu(rid)
	live.append(ms)
	if live.size() > 30:
		live.pop_front()
	var sum := 0.0
	for f in live:
		sum += f
	info.text = "%.1f fps  (%.1f ms)\n倍率 %d%%  CPU %.1f  GPU %.1f ms" % [1000.0 * live.size() / maxf(sum, 0.001), sum / live.size(), roundi(scale_now * 100), cpu, gpu]
	if mode == "":
		return
	t += ms / 1000.0
	if t < warm_time:
		return
	frames.append(ms)
	cpu_sum += cpu
	gpu_sum += gpu
	if mode == "test" and t >= warm_time + step_time:
		var s := stats()
		log_text += "%d/%.1f/%.1f/%.1f/%.1f/%d\n" % [roundi(SCALES[step] * 100), s[0], s[1], s[2], s[3], Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)]
		step += 1
		if step < SCALES.size() and (s[0] >= 15.0 or step_time < 1.0):
			begin()
		else:
			case_i += 1
			if case_i < CASES.size():
				begin_case()
			else:
				finish()
		result.text = log_text
	elif mode == "long" and t >= next_report:
		var s := stats()
		log_text += "%d分/%.1f/%.1f/%.1f/%.1f\n" % [roundi((next_report - warm_time) / 60.0), s[0], s[1], s[2], s[3]]
		next_report += 60.0
		reset_stats()
		if t >= 600.0:
			finish()
		result.text = log_text

func finish() -> void:
	mode = ""
	log_text += "完了\n"
	apply_case(3)
	set_scale3d(1.0)
	print(log_text)
	if "--quick" in OS.get_cmdline_user_args():
		get_tree().quit()
