#if DEBUG
  import AppKit
  import QuartzCore
  import VisorKit
  import notify

  // oxlint-disable-next-line visor/comments -- -paneMotionLog and Darwin notifications are used by headless motion measurement scripts
  /// Records CADisplayLink frame durations and drives real AppKit/pane motions in the background when launched with
  /// `-paneMotionLog <path>`.
  final class PaneMotionProbe: NSObject {
    static let shared = PaneMotionProbe()

    private static let markName = "com.visor.mac.pane-probe-mark"
    private static let driveName = "com.visor.mac.pane-probe-drive"

    private var logPath: String?
    private var markToken: Int32 = 0
    private var driveToken: Int32 = 0
    private var link: CADisplayLink?
    private var phase: String?
    private var timestamps: [Double] = []
    private var refreshes: [Double] = []
    private var marks: [(t: Double, tag: String)] = []
    private var nominalHz = 0
    private var counts: [String: Int] = [:]
    private var installed = false
    private var stepHandler: ((CFTimeInterval) -> Void)?
    private var heldDivider: (view: PaneDividerView, endPoint: CGPoint)?
    private var eventNumber = 1

    func install() {
      guard !installed, let path = UserDefaults.standard.string(forKey: "paneMotionLog"), !path.isEmpty else { return }

      installed = true
      logPath = path
      writeGeometry()

      notify_register_dispatch(Self.markName, &markToken, .main) { _ in
        MainActor.assumeIsolated { PaneMotionProbe.shared.mark() }
      }
      notify_register_dispatch(Self.driveName, &driveToken, .main) { _ in
        MainActor.assumeIsolated { PaneMotionProbe.shared.handleDrive() }
      }
    }

    func bump(_ name: String) {
      guard phase != nil else { return }

      counts[name, default: 0] += 1
    }

    func note(_ tag: String) {
      guard phase != nil else { return }

      marks.append((CACurrentMediaTime(), tag))
    }

    private func mark() {
      guard let logPath else { return }

      if let finished = phase {
        flush(phase: finished, to: logPath)
        phase = nil
        if stepHandler == nil { link?.isPaused = true }
      }

      writeGeometry()

      let next =
        (try? String(contentsOfFile: logPath + ".phase", encoding: .utf8))?
        .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

      guard !next.isEmpty, next != "stop" else { return }

      attachLinkIfNeeded()
      timestamps.removeAll(keepingCapacity: true)
      refreshes.removeAll(keepingCapacity: true)
      marks.removeAll(keepingCapacity: true)
      counts.removeAll(keepingCapacity: true)
      phase = next
      link?.isPaused = false
    }

    private func handleDrive() {
      guard let logPath else { return }

      let cmd =
        (try? String(contentsOfFile: logPath + ".cmd", encoding: .utf8))?
        .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      let doneURL = URL(filePath: logPath + ".done")

      try? FileManager.default.removeItem(at: doneURL)

      Task { @MainActor in
        await self.runCommand(cmd)
        self.writeGeometry()
        try? Data("done\n".utf8).write(to: doneURL)
      }
    }

    func runCommand(_ cmd: String) async {
      switch cmd {
      case "divider-row": await driveDivider(axis: .row, duration: 1.8)
      case "divider-column": await driveDivider(axis: .column, duration: 1.4)
      case "divider-pose": poseDivider(axis: .row)
      case "divider-release": releaseDivider()
      case "header-drag": await driveHeaderDrag(drop: true)
      case "header-pose": await driveHeaderDrag(drop: false)
      case "header-cancel": PaneDrag.shared.abort()
      case "maximize-restore": await driveMaximizeRestore()
      case "split-close": await driveSplitClose()
      case "pane-map": await drivePaneMap()
      case "pane-map-open": PaneMap.shared.show()
      case "pane-map-close": PaneMap.shared.close()
      case "float-dock": await driveFloatDock()
      case "float-drag-dock": await driveFloatDragDock()
      default: break
      }
    }
  }

  extension PaneMotionProbe {
    // MARK: Real-event motion drivers (synchronized to display link)

    private func driveDivider(axis: PaneAxis, duration: Double) async {
      guard let canvas = PaneStore.shared.canvas, let window = canvas.window,
        let bar = canvas.dividerViews.first(where: { $0.divider.axis == axis })
      else { return }

      let divider = bar.divider
      let span = divider.end - divider.start
      let startPoint = CGPoint(x: divider.frame.midX, y: divider.frame.midY)
      let amplitude = min(span * 0.24, 280)

      if let down = mouseEvent(.leftMouseDown, in: canvas, window: window, at: startPoint) {
        bar.mouseDown(with: down)
      }

      var lastPoint = startPoint

      await driveFrames(duration: duration) { part in
        let wave = sin(part * .pi * 4)
        let point =
          axis == .row
          ? CGPoint(x: startPoint.x + wave * amplitude, y: startPoint.y)
          : CGPoint(x: startPoint.x, y: startPoint.y + wave * amplitude)

        lastPoint = point

        if let drag = self.mouseEvent(.leftMouseDragged, in: canvas, window: window, at: point) {
          bar.mouseDragged(with: drag)
        }
      }

      if let up = mouseEvent(.leftMouseUp, in: canvas, window: window, at: lastPoint) {
        bar.mouseUp(with: up)
      }
    }

    private func poseDivider(axis: PaneAxis) {
      guard let canvas = PaneStore.shared.canvas, let window = canvas.window,
        let bar = canvas.dividerViews.first(where: { $0.divider.axis == axis })
      else { return }

      let divider = bar.divider
      let start = CGPoint(x: divider.frame.midX, y: divider.frame.midY)
      let shifted =
        axis == .row
        ? CGPoint(x: start.x - 140, y: start.y)
        : CGPoint(x: start.x, y: start.y - 100)

      if let down = mouseEvent(.leftMouseDown, in: canvas, window: window, at: start) {
        bar.mouseDown(with: down)
      }

      if let drag = mouseEvent(.leftMouseDragged, in: canvas, window: window, at: shifted) {
        bar.mouseDragged(with: drag)
      }

      heldDivider = (bar, shifted)
    }

    private func releaseDivider() {
      guard let held = heldDivider, let canvas = PaneStore.shared.canvas, let window = canvas.window else { return }

      heldDivider = nil

      if let up = mouseEvent(.leftMouseUp, in: canvas, window: window, at: held.endPoint) {
        held.view.mouseUp(with: up)
      }
    }

    private func driveHeaderDrag(drop: Bool) async {
      let store = PaneStore.shared
      let panes = store.shown.panes

      guard panes.count >= 2 else { return }

      let dragged = panes[1]
      let target = panes[0]
      let frames = store.shown.frames(in: store.bounds).panes

      guard let model = store.models[dragged], let fromFrame = frames[dragged], let toFrame = frames[target] else {
        return
      }

      let face = store.app.face(of: model)
      let item = PaneDragItem(pane: dragged, title: face.title, icon: face.icon)
      let origin = store.area.origin
      let toGlobal: (CGPoint) -> CGPoint = { CGPoint(x: origin.x + $0.x, y: origin.y + $0.y) }
      let start = toGlobal(CGPoint(x: fromFrame.midX, y: fromFrame.minY + PaneHeader.height / 2))

      let waypoints: [CGPoint] =
        drop
        ? [
          start,
          toGlobal(CGPoint(x: toFrame.maxX - 36, y: toFrame.midY)),
          toGlobal(CGPoint(x: toFrame.midX, y: toFrame.midY)),
          toGlobal(CGPoint(x: toFrame.minX + 36, y: toFrame.midY)),
          toGlobal(CGPoint(x: toFrame.midX, y: toFrame.maxY - 36)),
          toGlobal(CGPoint(x: store.bounds.maxX - 10, y: store.bounds.midY)),
          toGlobal(CGPoint(x: toFrame.minX + 42, y: toFrame.midY)),
        ]
        : [
          start,
          toGlobal(CGPoint(x: toFrame.midX, y: toFrame.maxY - 40)),
        ]

      let duration = drop ? 2.1 : 0.35
      var lastDrop: PaneDropTarget?

      note("drag-start")

      await driveFrames(duration: duration) { part in
        let p = Self.polyline(waypoints, at: part)

        PaneDrag.shared.track(item, at: p, from: start)

        if PaneDrag.shared.drop?.target != lastDrop {
          lastDrop = PaneDrag.shared.drop?.target
          self.note("drop-\(lastDrop.map { "\($0)" } ?? "nil")")
        }
      }

      if drop {
        note("drag-release")
        PaneDrag.shared.release()
        note("drag-released")
        try? await Task.sleep(for: .milliseconds(350))
      }
    }

    private func driveMaximizeRestore() async {
      let store = PaneStore.shared

      note("maximize")
      store.toggleMaximized(keys: false)
      try? await Task.sleep(for: .milliseconds(420))
      note("restore")
      store.toggleMaximized(keys: false)
      try? await Task.sleep(for: .milliseconds(420))
    }

    private func driveSplitClose() async {
      let store = PaneStore.shared

      note("split-right")

      if let right = openAny(.right, in: store) {
        try? await Task.sleep(for: .milliseconds(420))
        note("close-right")
        store.close(right)
        try? await Task.sleep(for: .milliseconds(420))
      }

      note("split-down")

      if let down = openAny(.down, in: store) {
        try? await Task.sleep(for: .milliseconds(420))
        note("close-down")
        store.close(down)
        try? await Task.sleep(for: .milliseconds(420))
      }
    }

    private func openAny(_ side: PaneSide, in store: PaneStore) -> PaneID? {
      if let opened = store.open(side, beside: store.shown.focused) { return opened }

      for pane in store.shown.panes where pane != store.shown.focused {
        if let opened = store.open(side, beside: pane) { return opened }
      }

      return nil
    }

    private func drivePaneMap() async {
      let map = PaneMap.shared

      note("map-show")
      map.show()
      try? await Task.sleep(for: .milliseconds(400))
      note("map-move-1")
      map.move(.right)
      try? await Task.sleep(for: .milliseconds(120))
      note("map-move-2")
      map.move(.down)
      try? await Task.sleep(for: .milliseconds(120))
      note("map-move-3")
      map.move(.left)
      try? await Task.sleep(for: .milliseconds(120))
      note("map-close")
      map.close()
      try? await Task.sleep(for: .milliseconds(350))
    }

    private func driveFloatDock() async {
      let store = PaneStore.shared

      guard let target = store.shown.panes.last else { return }

      note("float")
      PaneWindows.shared.float(target, keys: false)
      try? await Task.sleep(for: .milliseconds(450))
      note("dock")
      _ = await PaneWindows.shared.dock(target, to: nil, keys: false)
      try? await Task.sleep(for: .milliseconds(450))
    }

    private func driveFloatDragDock() async {
      let store = PaneStore.shared

      guard let target = store.shown.panes.last, let main = PaneWindows.main, let canvas = store.canvas else { return }

      note("float-open")
      PaneWindows.shared.float(target, keys: false)
      try? await Task.sleep(for: .milliseconds(400))

      guard let floating = PaneWindows.shared.floatingWindow(for: target) else { return }

      let bounds = store.bounds
      let toScreen: (CGPoint) -> CGPoint = { local in
        main.convertPoint(toScreen: canvas.convert(local, to: nil))
      }
      let waypoints: [CGPoint] = [
        toScreen(CGPoint(x: bounds.maxX - 40, y: bounds.midY)),
        toScreen(CGPoint(x: bounds.midX, y: bounds.midY)),
        toScreen(CGPoint(x: bounds.minX + 45, y: bounds.midY)),
        toScreen(CGPoint(x: bounds.midX, y: bounds.maxY - 45)),
        toScreen(CGPoint(x: bounds.maxX - 45, y: bounds.midY)),
      ]

      note("float-drag-start")

      await driveFrames(duration: 1.5) { part in
        let p = Self.polyline(waypoints, at: part)

        let origin = CGPoint(
          x: (p.x - floating.frame.width / 2).rounded(), y: (p.y - floating.frame.height + 24).rounded())

        floating.setFrameOrigin(origin)
        PaneWindows.shared.dragMoved(floating, at: p, manual: true)
      }

      note("float-drag-finish")
      PaneWindows.shared.finishDrag()
      try? await Task.sleep(for: .milliseconds(450))
    }

    private func driveFrames(duration: Double, step: @escaping (Double) -> Void) async {
      attachLinkIfNeeded()
      let start = CACurrentMediaTime()

      await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
        stepHandler = { [weak self] now in
          let part = min(max((now - start) / duration, 0), 1)

          step(part)

          if part >= 1 {
            self?.stepHandler = nil

            if self?.phase == nil { self?.link?.isPaused = true }

            done.resume()
          }
        }
        link?.isPaused = false
      }
    }

    private func mouseEvent(
      _ type: NSEvent.EventType, in canvas: PaneCanvasView, window: NSWindow, at canvasPoint: CGPoint
    ) -> NSEvent? {
      let location = canvas.convert(canvasPoint, to: nil)

      eventNumber += 1

      return NSEvent.mouseEvent(
        with: type, location: location, modifierFlags: [], timestamp: CACurrentMediaTime(),
        windowNumber: window.windowNumber, context: nil, eventNumber: eventNumber, clickCount: 1, pressure: 1)
    }

    private static func polyline(_ points: [CGPoint], at part: Double) -> CGPoint {
      guard points.count >= 2 else { return points.first ?? .zero }

      let scaled = min(max(part, 0), 1) * Double(points.count - 1)
      let index = min(Int(scaled), points.count - 2)
      let local = scaled - Double(index)
      let a = points[index]
      let b = points[index + 1]

      return CGPoint(x: a.x + (b.x - a.x) * local, y: a.y + (b.y - a.y) * local)
    }

    // MARK: Display link & logging

    private func attachLinkIfNeeded() {
      guard link == nil, let window = PaneWindows.main, let view = window.contentView else { return }

      nominalHz = window.screen?.maximumFramesPerSecond ?? 0

      let displayLink = view.displayLink(target: self, selector: #selector(tick))

      displayLink.isPaused = true
      displayLink.add(to: .main, forMode: .common)
      link = displayLink
    }

    @objc private func tick(_ displayLink: CADisplayLink) {
      if phase != nil {
        timestamps.append(displayLink.timestamp)
        refreshes.append((displayLink.targetTimestamp - displayLink.timestamp) * 1000)
      }

      stepHandler?(displayLink.timestamp)
    }

    private func flush(phase: String, to path: String) {
      let dts: [Double] =
        timestamps.count >= 2
        ? zip(timestamps, timestamps.dropFirst()).map { ($1 - $0) * 1000 }
        : []
      let durationMs: Double =
        if let first = timestamps.first, let last = timestamps.last, timestamps.count >= 2 {
          (last - first) * 1000
        } else {
          0
        }
      let sorted = dts.sorted()
      let sortedRefresh = refreshes.sorted()
      let fallbackRefresh = nominalHz > 0 ? 1000.0 / Double(nominalHz) : 1000.0 / 60.0
      let refreshMs = sortedRefresh.isEmpty ? fallbackRefresh : sortedRefresh[sortedRefresh.count / 2]
      let hitchCutoff = refreshMs * 1.5
      var dropped = 0
      var hitchMs = 0.0

      for dt in dts where dt >= hitchCutoff {
        dropped += max(1, Int((dt / refreshMs).rounded()) - 1)
        hitchMs += max(0, dt - refreshMs)
      }

      let t0 = timestamps.first ?? 0
      var spikes: [[String: Any]] = []

      for i in 1..<timestamps.count {
        let dt = (timestamps[i] - timestamps[i - 1]) * 1000

        if dt >= hitchCutoff {
          let t = timestamps[i]
          let nearest = marks.last { $0.t <= t }?.tag ?? "-"

          spikes.append(["tMs": Self.round2((t - t0) * 1000), "dtMs": Self.round2(dt), "near": nearest])
        }
      }

      spikes.sort { ($0["dtMs"] as? Double ?? 0) > ($1["dtMs"] as? Double ?? 0) }

      let seconds = max(durationMs / 1000, 0.001)
      let record: [String: Any] = [
        "phase": phase,
        "nominalHz": nominalHz,
        "refreshMs": Self.round2(refreshMs),
        "frames": dts.count,
        "durationMs": Self.round2(durationMs),
        "fps": Self.round2(Double(dts.count) / seconds),
        "p50Ms": Self.round2(Self.percentile(sorted, 0.50)),
        "p95Ms": Self.round2(Self.percentile(sorted, 0.95)),
        "p99Ms": Self.round2(Self.percentile(sorted, 0.99)),
        "maxMs": Self.round2(sorted.last ?? 0),
        "worstMs": sorted.suffix(5).reversed().map(Self.round2),
        "topSpikes": Array(spikes.prefix(6)),
        "dropped": dropped,
        "hitchMsPerSec": Self.round2(hitchMs / seconds),
        "counts": counts,
      ]

      guard let data = try? JSONSerialization.data(withJSONObject: record),
        var line = String(data: data, encoding: .utf8)
      else { return }

      line.append("\n")

      let url = URL(filePath: path)

      if let handle = try? FileHandle(forWritingTo: url) {
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: Data(line.utf8))
        try? handle.close()
      } else {
        try? Data(line.utf8).write(to: url)
      }
    }

    private func writeGeometry() {
      guard let logPath, let window = PaneWindows.main else { return }

      let store = PaneStore.shared
      let workspace = store.shown
      let payload: [String: Any] = [
        "window": ["w": Self.round2(window.frame.width), "h": Self.round2(window.frame.height)],
        "area": [
          "x": Self.round2(store.area.minX), "y": Self.round2(store.area.minY),
          "w": Self.round2(store.area.width), "h": Self.round2(store.area.height),
        ],
        "bounds": ["w": Self.round2(store.bounds.width), "h": Self.round2(store.bounds.height)],
        "panes": workspace.panes.count,
        "floating": store.floating.count,
      ]

      if let data = try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted]) {
        try? data.write(to: URL(filePath: logPath + ".geom.json"))
      }
    }

    private static func percentile(_ sorted: [Double], _ p: Double) -> Double {
      guard !sorted.isEmpty else { return 0 }

      let index = min(sorted.count - 1, max(0, Int((Double(sorted.count - 1) * p).rounded())))

      return sorted[index]
    }

    private static func round2(_ value: Double) -> Double { (value * 100).rounded() / 100 }
  }
#endif
