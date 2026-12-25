extends Node3D
# Web 版の比較用。画面の操作と計測は web/bench.js（Three.js 版と共通）が行い、ここは場面だけを受け持つ。
var boxes: Array[MeshInstance3D] = []
var mesh := BoxMesh.new()
var sun: DirectionalLight3D
var holder := Node3D.new()
var moving := true
var clock := 0.0
var js: JavaScriptObject
var callbacks: Array = []
var frames := 0
var script_us := 0
var cpu_ms := 0.0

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
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 120
	add_child(sun)
	var cam := Camera3D.new()
	cam.position = Vector3(0, 26, 48)
	cam.rotation_degrees = Vector3(-28, 0, 0)
	cam.fov = 75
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
	add_child(holder)
	RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	js = JavaScriptBridge.get_interface("bmGodot")
	if js:
		_bind("setCount", func(a): set_count(int(a[0])))
		_bind("setShadow", func(a): sun.shadow_enabled = bool(a[0]))
		_bind("setMoving", func(a): moving = bool(a[0]))
		js.engine = "Godot " + Engine.get_version_info().string
		js.gpu = RenderingServer.get_video_adapter_name()
		js.ready()

func _bind(n: String, f: Callable) -> void:
	var cb := JavaScriptBridge.create_callback(f)
	callbacks.append(cb)
	js[n] = cb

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
	place()

func place() -> void:
	for i in boxes.size():
		var a := i * 2.399963 + clock * 0.15
		var r := 0.2 * sqrt(float(i)) + 1.0
		var b := boxes[i]
		b.position = Vector3(cos(a) * r, 1.0 + float(i % 12) * 1.6 + sin(clock * 2.0 + i) * 0.8, sin(a) * r)
		b.rotation.y = clock + i

func _process(delta: float) -> void:
	var t0 := Time.get_ticks_usec()
	if moving:
		clock += delta
		place()
	script_us += Time.get_ticks_usec() - t0
	cpu_ms += RenderingServer.viewport_get_measured_render_time_cpu(get_viewport().get_viewport_rid())
	frames += 1
	# 橋渡しの負荷を抑えるため、5フレームごとにまとめて渡す
	if js and frames >= 5:
		js.report(frames, script_us / 1000.0 / frames, cpu_ms / frames, Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
		frames = 0
		script_us = 0
		cpu_ms = 0.0
