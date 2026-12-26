extends Node3D
# BM Bench: 描画負荷の計測。箱1個 = 個別マテリアルのメッシュ1個で、まとめ描きされないようにしている。
const STEPS := [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000, 12000]
# Safari の比較ページ（web/bench.js）と同じ条件・同じ順番
const CASES := [["影なし・動きあり", false, true], ["影あり・動きあり", true, true], ["影なし・動きなし", false, false]]
const WARMUP := 1.2
const MEASURE := 4.0
const LONG_COUNT := 1000
const LONG_TIME := 600.0

var boxes: Array[MeshInstance3D] = []
var mesh := BoxMesh.new()
var sun: DirectionalLight3D
var holder: Node3D
var info: Label
var result: RichTextLabel
var buttons: Array[Button] = []
var mode := ""            # "", "ramp", "long"
var step := 0
var case_i := 0
var placed := 0
var moving := true
var script_sum := 0.0
var t := 0.0
var clock := 0.0
var last_us := 0
var live: Array[float] = []
var frames: Array[float] = []   # ms
var cpu_sum := 0.0
var gpu_sum := 0.0
var log_text := ""
var step_time := MEASURE
var warm_time := WARMUP
var next_report := 0.0

func _ready() -> void:
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color("#1a1d24")
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color("#6c7a90")
	env.environment.ambient_light_energy = 0.8
	add_child(env)
	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, 35, 0)
	sun.shadow_enabled = false
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 120
	add_child(sun)
	var cam := Camera3D.new()
	cam.position = Vector3(0, 26, 48)
	cam.rotation_degrees = Vector3(-28, 0, 0)
	cam.far = 400
	add_child(cam)
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(200, 200)
	ground.mesh = pm
	var gm := StandardMaterial3D.new()
	gm.albedo_color = Color("#3a3f48")
	ground.material_override = gm
	add_child(ground)
	holder = Node3D.new()
	add_child(holder)
	_build_ui()
	RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	Engine.max_fps = 0
	set_count(250)
	log_text = header()
	result.text = "「段階テスト」を押すと約2〜3分で自動計測します。\n低電力モードはオフにしてください。"
	for a in OS.get_cmdline_user_args():
		if a == "--quick":
			step_time = 0.4
			warm_time = 0.2
			start_ramp()

func header() -> String:
	return "BM Bench 0.2 / Godot %s\n%s / %s %s\nrenderer=%s driver=%s gpu=%s\nscreen=%s refresh=%.0fHz\n" % [
		Engine.get_version_info().string, OS.get_model_name(), OS.get_name(), OS.get_version(),
		RenderingServer.get_current_rendering_method(), RenderingServer.get_current_rendering_driver_name(),
		RenderingServer.get_video_adapter_name(), str(DisplayServer.window_get_size()), DisplayServer.screen_get_refresh_rate()]

func _build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var root := MarginContainer.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.add_theme_constant_override("margin_top", 60)
	root.add_theme_constant_override("margin_left", 14)
	root.add_theme_constant_override("margin_right", 14)
	root.add_theme_constant_override("margin_bottom", 40)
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
	result.add_theme_font_size_override("normal_font_size", 10)
	result.add_theme_color_override("font_outline_color", Color.BLACK)
	result.add_theme_constant_override("outline_size", 5)
	col.add_child(result)
	var grid := GridContainer.new()
	grid.columns = 2
	col.add_child(grid)
	_button(grid, "段階テスト", start_ramp)
	_button(grid, "10分テスト", start_long)
	_button(grid, "影: OFF", toggle_shadow)
	_button(grid, "結果をコピー", copy_log)

func _button(parent: Control, text: String, cb: Callable) -> void:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(0, 52)
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b.add_theme_font_size_override("font_size", 18)
	b.pressed.connect(cb)
	parent.add_child(b)
	buttons.append(b)

func toggle_shadow() -> void:
	if mode != "":
		return
	sun.shadow_enabled = not sun.shadow_enabled
	buttons[2].text = "影: ON" if sun.shadow_enabled else "影: OFF"

func copy_log() -> void:
	DisplayServer.clipboard_set(log_text)
	buttons[3].text = "コピーしました"
	await get_tree().create_timer(1.5).timeout
	buttons[3].text = "結果をコピー"

func set_count(n: int) -> void:
	while boxes.size() < n:
		var b := MeshInstance3D.new()
		b.mesh = mesh
		var m := StandardMaterial3D.new()
		m.albedo_color = Color.from_hsv(fmod(boxes.size() * 0.618034, 1.0), 0.45, 0.85)
		m.roughness = 0.6
		b.material_override = m
		holder.add_child(b)
		boxes.append(b)
	while boxes.size() > n:
		boxes.pop_back().queue_free()

func start_ramp() -> void:
	mode = "ramp"
	step = 0
	log_text = header()
	case_i = 0
	begin_case()

func begin_case() -> void:
	var c: Array = CASES[case_i]
	step = 0
	sun.shadow_enabled = c[1]
	moving = c[2]
	log_text += "■%s\n箱/fps/下位1%%/動かすms/CPUms/GPUms/描画回数\n" % c[0]
	begin(STEPS[0])

func start_long() -> void:
	moving = true
	mode = "long"
	log_text = header() + "[10分テスト] 箱数=%d 影=%s\n経過 / 平均fps / 下位1%%fps / CPU ms / GPU ms\n" % [LONG_COUNT, "ON" if sun.shadow_enabled else "OFF"]
	next_report = warm_time + 60.0
	begin(LONG_COUNT)

func begin(n: int) -> void:
	set_count(n)
	t = 0.0
	reset_stats()

func reset_stats() -> void:
	frames.clear()
	cpu_sum = 0.0
	gpu_sum = 0.0
	script_sum = 0.0

func stats() -> Dictionary:
	var sorted := frames.duplicate()
	sorted.sort()
	var total := 0.0
	for f in sorted:
		total += f
	var n := maxi(1, sorted.size())
	# 遅いほうから1%のフレームの平均時間
	var k := maxi(1, int(n * 0.01))
	var worst := 0.0
	for i in k:
		worst += sorted[sorted.size() - 1 - i]
	return {avg = 1000.0 * n / maxf(total, 0.001), low = 1000.0 * k / maxf(worst, 0.001), cpu = cpu_sum / n, gpu = gpu_sum / n, script = script_sum / n}

func _process(_delta: float) -> void:
	# delta は平滑化されるので、実時間で測る
	var now := Time.get_ticks_usec()
	if last_us == 0:
		last_us = now
		return
	var ms := (now - last_us) / 1000.0
	last_us = now
	var dt := ms / 1000.0
	var s0 := Time.get_ticks_usec()
	if moving:
		clock += dt
	for i in (boxes.size() if moving or placed != boxes.size() else 0):
		var a := i * 2.399963 + clock * 0.15
		var r := 0.2 * sqrt(float(i)) + 1.0
		boxes[i].position = Vector3(cos(a) * r, 1.0 + float(i % 12) * 1.6 + sin(clock * 2.0 + i) * 0.8, sin(a) * r)
		boxes[i].rotation.y = clock + i
	placed = boxes.size()
	var script_ms := (Time.get_ticks_usec() - s0) / 1000.0
	var rid := get_viewport().get_viewport_rid()
	var cpu := RenderingServer.viewport_get_measured_render_time_cpu(rid) + RenderingServer.get_frame_setup_time_cpu()
	var gpu := RenderingServer.viewport_get_measured_render_time_gpu(rid)
	live.append(ms)
	if live.size() > 30:
		live.pop_front()
	var sum := 0.0
	for f in live:
		sum += f
	info.text = "%.1f fps  (%.1f ms)\n箱 %d  CPU %.1f  GPU %.1f ms" % [1000.0 * live.size() / maxf(sum, 0.001), sum / live.size(), boxes.size(), cpu, gpu]
	if mode == "":
		return
	t += dt
	if t < warm_time:
		return
	frames.append(ms)
	cpu_sum += cpu
	gpu_sum += gpu
	script_sum += script_ms
	if mode == "ramp" and t >= warm_time + step_time:
		var s := stats()
		log_text += "%d/%.1f/%.1f/%.1f/%.1f/%.1f/%d\n" % [boxes.size(), s.avg, s.low, s.script, s.cpu, s.gpu, Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)]
		step += 1
		if step >= STEPS.size() or s.avg < 20.0 and step_time > 1.0:
			case_i += 1
			if case_i >= CASES.size():
				finish()
			else:
				begin_case()
		else:
			begin(STEPS[step])
	elif mode == "long" and t >= next_report:
		var s := stats()
		log_text += "%d分 / %.1f / %.1f / %.2f / %.2f\n" % [roundi((next_report - warm_time) / 60.0), s.avg, s.low, s.cpu, s.gpu]
		next_report += 60.0
		reset_stats()
		if t >= LONG_TIME + warm_time - 0.5:
			finish()
	result.text = log_text

func finish() -> void:
	mode = ""
	moving = true
	sun.shadow_enabled = false
	buttons[2].text = "影: OFF"
	log_text += "完了\n"
	result.text = log_text
	print(log_text)
	set_count(250)
	if "--quick" in OS.get_cmdline_user_args():
		await get_tree().create_timer(0.5).timeout
		get_viewport().get_texture().get_image().save_png("/tmp/bench.png")
		get_tree().quit()
