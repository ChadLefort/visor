import AppKit
import OSLog
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- Instruments shows these as os_signpost subsystem com.visor.mac, category Startup
/// The app's start, from the kernel starting the process to the first frame, the first meaningful content (the
/// workspace with its dashboard, or sign-in) and the first moment the main thread waits for input. Signposts mark
/// each step for Instruments; `-VisorStartupOut <file>` also writes them, with every main-thread stretch over a
/// frame, as JSON.
enum StartupTimeline {
  nonisolated static let signposter = OSSignposter(subsystem: "com.visor.mac", category: "Startup")

  private static let out = UserDefaults.standard.string(forKey: "VisorStartupOut")
  private static let frame = 1000.0 / 60
  private static let settle = Duration.seconds(3)
  private static var marks: [String: Double] = [:]
  private static var stalls: [[String: Double]] = []
  private static var launch: OSSignpostIntervalState?
  private static var watcher: CFRunLoopObserver?
  private static var waiting: CFRunLoopObserver?

  // oxlint-disable-next-line visor/comments -- the kernel's process start time predates dyld
  /// Milliseconds since the kernel started the process, before dyld loaded anything.
  nonisolated static var sinceLaunch: Double {
    var now = timeval()

    gettimeofday(&now, nil)

    return milliseconds(now) - processStart
  }

  nonisolated private static let processStart: Double = {
    var process = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var name = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]

    sysctl(&name, UInt32(name.count), &process, &size, nil, 0)

    return milliseconds(process.kp_proc.p_un.__p_starttime)
  }()

  static func begin() {
    launch = signposter.beginInterval("Launch")
    mark("appInit")

    if out != nil { watchMainThread() }

    NotificationCenter.default.addObserver(
      forName: NSApplication.willFinishLaunchingNotification, object: nil, queue: .main
    ) { _ in
      MainActor.assumeIsolated { mark("willFinishLaunching") }
    }
    NotificationCenter.default.addObserver(
      forName: NSApplication.didFinishLaunchingNotification, object: nil, queue: .main
    ) { _ in
      MainActor.assumeIsolated { mark("didFinishLaunching") }
    }
  }

  static func mark(_ name: StaticString) {
    let key = "\(name)"

    guard marks[key] == nil else { return }

    signposter.emitEvent(name)
    marks[key] = sinceLaunch
  }

  static func marked(_ name: String) -> Double? { marks[name] }

  static func measure<T>(_ name: StaticString, _ work: () throws -> T) rethrows -> T {
    let state = signposter.beginInterval(name)

    defer {
      signposter.endInterval(name, state)
      marks["\(name)"] = marks["\(name)"] ?? sinceLaunch
    }

    return try work()
  }

  static func measure<T>(_ name: StaticString, _ work: () async throws -> T) async rethrows -> T {
    let state = signposter.beginInterval(name)

    defer {
      signposter.endInterval(name, state)
      marks["\(name)"] = marks["\(name)"] ?? sinceLaunch
    }

    return try await work()
  }

  fileprivate static var waitingForContent: Bool { marks["content"] == nil }

  fileprivate static func showedContent() {
    mark("content")

    let observer = CFRunLoopObserverCreateWithHandler(nil, CFRunLoopActivity.beforeWaiting.rawValue, false, 0) {
      _, _ in
      MainActor.assumeIsolated { becameInteractive() }
    }

    CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
    waiting = observer
  }

  private static func becameInteractive() {
    if let waiting { CFRunLoopObserverInvalidate(waiting) }

    waiting = nil
    mark("interactive")

    if let launch { signposter.endInterval("Launch", launch) }

    let summary = marks.sorted { $0.value < $1.value }.map { "\($0.key)=\(Int($0.value))ms" }.joined(separator: " ")

    Log.lifecycle.info("startup \(summary, privacy: .public)")

    guard let out else { return }

    Task {
      try? await Task.sleep(for: settle)

      if let watcher { CFRunLoopObserverInvalidate(watcher) }

      let report: [String: Any] = ["marks": marks, "stalls": stalls]

      try? JSONSerialization.data(withJSONObject: report).write(to: URL(filePath: out))
    }
  }

  // oxlint-disable-next-line visor/comments -- each main run loop pass starts at beforeTimers (or afterWaiting) and handles one batch of timers, sources and observers before the next
  /// Each pass of the main run loop runs to its end before input gets through, so a pass longer than a frame is a
  /// stall the owner can feel.
  private static func watchMainThread() {
    var started: Double?
    let activities =
      CFRunLoopActivity.beforeTimers.rawValue | CFRunLoopActivity.beforeWaiting.rawValue
      | CFRunLoopActivity.afterWaiting.rawValue

    let observer = CFRunLoopObserverCreateWithHandler(nil, activities, true, Int.max) { _, activity in
      let now = sinceLaunch

      if let started, now - started > frame {
        MainActor.assumeIsolated { stalls.append(["at": started, "ms": now - started]) }
      }

      started = activity == .beforeWaiting ? nil : now
    }

    CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
    watcher = observer
  }

  private nonisolated static func milliseconds(_ time: timeval) -> Double {
    Double(time.tv_sec) * 1000 + Double(time.tv_usec) / 1000
  }
}

extension View {
  func timesStartup(content shown: Bool) -> some View {
    background { StartupCommits(content: shown).allowsHitTesting(false).accessibilityHidden(true) }
  }

  func afterFirstFrame(_ action: @escaping () -> Void) -> some View {
    background { FirstFrame(action: action).allowsHitTesting(false).accessibilityHidden(true) }
  }
}

// oxlint-disable-next-line visor/comments -- a nested CATransaction's completion block runs once the outermost transaction has committed and has no animations left
/// Runs `step` once the Core Animation transaction now open has committed, which is when what it drew goes to the
/// render server.
@MainActor private func afterCommit(_ step: @escaping () -> Void) {
  CATransaction.begin()
  CATransaction.setCompletionBlock { MainActor.assumeIsolated { step() } }
  CATransaction.commit()
}

private struct FirstFrame: NSViewRepresentable {
  let action: () -> Void

  func makeNSView(context: Context) -> FirstFrameView { FirstFrameView(action: action) }

  func updateNSView(_ view: FirstFrameView, context: Context) {}
}

private final class FirstFrameView: NSView {
  private var action: (() -> Void)?

  init(action: @escaping () -> Void) {
    self.action = action
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    guard window != nil, let action else { return }

    self.action = nil
    afterCommit(action)
  }
}

private struct StartupCommits: NSViewRepresentable {
  let content: Bool

  func makeNSView(context: Context) -> StartupCommitsView { StartupCommitsView() }

  func updateNSView(_ view: StartupCommitsView, context: Context) { view.content = content }
}

private final class StartupCommitsView: NSView {
  var content = false {
    didSet { drewContent() }
  }

  private var waiting = true

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    guard window != nil, StartupTimeline.waitingForContent else { return }

    StartupTimeline.mark("windowAttached")
    afterCommit { StartupTimeline.mark("firstFrame") }
    drewContent()
  }

  private func drewContent() {
    guard content, window != nil, waiting, StartupTimeline.waitingForContent else { return }

    waiting = false
    afterCommit { StartupTimeline.showedContent() }
  }
}
