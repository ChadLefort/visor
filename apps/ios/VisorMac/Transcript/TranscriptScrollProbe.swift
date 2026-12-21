#if DEBUG
  import AppKit
  import QuartzCore
  import VisorKit
  import notify

  protocol TranscriptProbing: AnyObject {
    var probeScrollView: NSScrollView { get }
    var probeState: [String: Any] { get }
    func probeBeginLiveScroll()
    func probeEndLiveScroll()
    func probeJumpToLatest()
    func probeScroll(to y: CGFloat)
    func probeAnchor() -> (id: String, y: CGFloat)?
    func probeAnchorY(for id: String) -> CGFloat?
  }

  // oxlint-disable-next-line visor/comments -- -transcriptScrollLog and Darwin notifications drive headless scroll measurements
  final class TranscriptScrollProbe: NSObject {
    static let shared = TranscriptScrollProbe()

    private static let markName = "com.visor.mac.transcript-probe-mark"
    private static let driveName = "com.visor.mac.transcript-probe-drive"

    private weak var target: (any TranscriptProbing)?
    private var logPath: String?
    private var markToken: Int32 = 0
    private var driveToken: Int32 = 0
    private var link: CADisplayLink?
    private var phase: String?
    private var timestamps: [Double] = []
    private var refreshes: [Double] = []
    private var counts: [String: Int] = [:]
    private var measureMsTotal = 0.0
    private var measureMsMax = 0.0
    private var measureCalls = 0
    private var nominalHz = 0
    private var installed = false
    private var stepHandler: ((CFTimeInterval) -> Void)?

    func attach(_ controller: any TranscriptProbing) {
      target = controller
      installIfNeeded()
    }

    func bump(_ name: String) {
      guard phase != nil else { return }

      counts[name, default: 0] += 1
    }

    func recordMeasure(_ seconds: Double) {
      guard phase != nil else { return }

      let ms = seconds * 1000

      measureCalls += 1
      measureMsTotal += ms
      measureMsMax = max(measureMsMax, ms)
    }

    private func installIfNeeded() {
      guard !installed, let path = UserDefaults.standard.string(forKey: "transcriptScrollLog"), !path.isEmpty else {
        return
      }

      installed = true
      logPath = path

      notify_register_dispatch(Self.markName, &markToken, .main) { _ in
        MainActor.assumeIsolated { TranscriptScrollProbe.shared.mark() }
      }
      notify_register_dispatch(Self.driveName, &driveToken, .main) { _ in
        MainActor.assumeIsolated { TranscriptScrollProbe.shared.handleDrive() }
      }
    }

    private func mark() {
      guard let logPath else { return }

      if let finished = phase {
        flush(phase: finished, to: logPath)
        phase = nil

        if stepHandler == nil { link?.isPaused = true }
      }

      writeState()

      let next =
        (try? String(contentsOfFile: logPath + ".phase", encoding: .utf8))?
        .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

      guard !next.isEmpty, next != "stop" else { return }

      attachLinkIfNeeded()
      timestamps.removeAll(keepingCapacity: true)
      refreshes.removeAll(keepingCapacity: true)
      counts.removeAll(keepingCapacity: true)
      measureMsTotal = 0
      measureMsMax = 0
      measureCalls = 0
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
        let extra = await self.runCommand(cmd)

        self.writeState(extra: extra)
        try? Data("done\n".utf8).write(to: doneURL)
      }
    }

    private func runCommand(_ raw: String) async -> [String: Any] {
      let parts = raw.split(separator: " ").map(String.init)

      switch parts.first {
      case "scroll-up":
        let duration = parts.count > 1 ? (Double(parts[1]) ?? 3.0) : 3.0
        let speed = parts.count > 2 ? (Double(parts[2]) ?? 2400.0) : 2400.0

        await driveScroll(direction: -1, duration: duration, speed: speed, live: true)
      case "scroll-down":
        let duration = parts.count > 1 ? (Double(parts[1]) ?? 3.0) : 3.0
        let speed = parts.count > 2 ? (Double(parts[2]) ?? 2400.0) : 2400.0

        await driveScroll(direction: 1, duration: duration, speed: speed, live: true)
      case "scroll-to":
        if parts.count > 1, let y = Double(parts[1]) { target?.probeScroll(to: CGFloat(y)) }
      case "jump-latest":
        target?.probeJumpToLatest()
        try? await Task.sleep(for: .milliseconds(550))
      case "earlier-check":
        return await runEarlierCheck()
      default:
        break
      }

      return [:]
    }

    private func driveScroll(direction: Double, duration: Double, speed: Double, live: Bool) async {
      guard let target else { return }

      let list = target.probeScrollView
      let clip = list.contentView

      if live { target.probeBeginLiveScroll() }

      var before: CFTimeInterval?

      await driveFrames(duration: duration) { now in
        let dt = before.map { now - $0 } ?? 0

        before = now

        guard dt > 0, let doc = list.documentView else { return true }

        let lowest = max(0, doc.frame.height - clip.bounds.height)
        let nextY = min(max(clip.bounds.minY + CGFloat(direction * speed * dt), 0), lowest)

        clip.setBoundsOrigin(CGPoint(x: 0, y: nextY))
        list.reflectScrolledClipView(clip)

        return true
      }

      if live { target.probeEndLiveScroll() }
    }

    private func runEarlierCheck() async -> [String: Any] {
      guard let target else { return ["error": "no target"] }

      let initialCount = target.probeState["rowCount"] as? Int ?? 0
      let list = target.probeScrollView
      var anchor: (id: String, y: CGFloat)?

      target.probeBeginLiveScroll()
      await driveFrames(duration: 8) { _ in
        if target.probeState["loadingEarlier"] as? Bool == true {
          anchor = target.probeAnchor()

          return false
        }

        let clip = list.contentView

        clip.setBoundsOrigin(CGPoint(x: 0, y: max(clip.bounds.minY - 20, 0)))
        list.reflectScrolledClipView(clip)

        return true
      }
      target.probeEndLiveScroll()

      var loaded = false
      let deadline = ContinuousClock.now + .seconds(8)

      while ContinuousClock.now < deadline {
        let state = target.probeState

        if (state["rowCount"] as? Int ?? 0) > initialCount, state["loadingEarlier"] as? Bool != true {
          loaded = true

          break
        }

        try? await Task.sleep(for: .milliseconds(40))
      }

      try? await Task.sleep(for: .milliseconds(300))

      let afterY = anchor.flatMap { target.probeAnchorY(for: $0.id) }

      return [
        "initialCount": initialCount,
        "afterCount": target.probeState["rowCount"] as? Int ?? 0,
        "loaded": loaded,
        "anchorId": anchor?.id ?? "",
        "anchorBeforeY": Self.round2(Double(anchor?.y ?? -1)),
        "anchorAfterY": Self.round2(Double(afterY ?? -1)),
        "anchorDriftPt": Self.round2(Double(abs((afterY ?? 0) - (anchor?.y ?? 0)))),
      ]
    }

    private func driveFrames(duration: Double, step: @escaping (CFTimeInterval) -> Bool) async {
      attachLinkIfNeeded()
      let start = CACurrentMediaTime()

      await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
        stepHandler = { [weak self] now in
          if !step(now) || now - start >= duration {
            self?.stepHandler = nil

            if self?.phase == nil { self?.link?.isPaused = true }

            done.resume()
          }
        }
        link?.isPaused = false
      }
    }

    private func attachLinkIfNeeded() {
      guard link == nil, let window = target?.probeScrollView.window ?? NSApp.windows.first(where: \.isVisible),
        let view = window.contentView
      else { return }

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
        timestamps.count >= 2 ? zip(timestamps, timestamps.dropFirst()).map { ($1 - $0) * 1000 } : []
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
        "dropped": dropped,
        "hitchMsPerSec": Self.round2(hitchMs / seconds),
        "measureCalls": measureCalls,
        "measureMsTotal": Self.round2(measureMsTotal),
        "measureMsMax": Self.round2(measureMsMax),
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

    private func writeState(extra: [String: Any] = [:]) {
      guard let logPath else { return }

      var payload = target?.probeState ?? [:]

      for (key, value) in extra { payload[key] = value }

      if let data = try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted]) {
        try? data.write(to: URL(filePath: logPath + ".state.json"))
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
