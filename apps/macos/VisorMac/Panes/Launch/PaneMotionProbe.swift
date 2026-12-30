#if DEBUG
  import AppKit
  import QuartzCore
  import VisorKit

  final class PaneMotionProbe: NSObject {
    static let shared = PaneMotionProbe()

    private var link: CADisplayLink?
    private var stepHandler: ((CFTimeInterval) -> Void)?

    func runCommand(_ cmd: String) async {
      switch cmd {
      case "header-drag": await driveHeaderDrag()
      case "maximize-restore": await driveMaximizeRestore()
      default: break
      }
    }
  }

  extension PaneMotionProbe {
    // MARK: Real-event motion drivers (synchronized to display link)

    private func driveHeaderDrag() async {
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

      let waypoints = [
        start,
        toGlobal(CGPoint(x: toFrame.maxX - 36, y: toFrame.midY)),
        toGlobal(CGPoint(x: toFrame.midX, y: toFrame.midY)),
        toGlobal(CGPoint(x: toFrame.minX + 36, y: toFrame.midY)),
        toGlobal(CGPoint(x: toFrame.midX, y: toFrame.maxY - 36)),
        toGlobal(CGPoint(x: store.bounds.maxX - 10, y: store.bounds.midY)),
        toGlobal(CGPoint(x: toFrame.minX + 42, y: toFrame.midY)),
      ]

      await driveFrames(duration: 2.1) { part in
        PaneDrag.shared.track(item, at: BenchScript.along(waypoints, part), from: start)
      }

      PaneDrag.shared.release()
      try? await Task.sleep(for: .milliseconds(350))
    }

    private func driveMaximizeRestore() async {
      let store = PaneStore.shared

      store.toggleMaximized()
      try? await Task.sleep(for: .milliseconds(420))
      store.toggleMaximized()
      try? await Task.sleep(for: .milliseconds(420))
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
            self?.link?.isPaused = true
            done.resume()
          }
        }
        link?.isPaused = false
      }
    }

    // MARK: Display link & logging

    private func attachLinkIfNeeded() {
      guard link == nil, let window = PaneWindows.main, let view = window.contentView else { return }

      let displayLink = view.displayLink(target: self, selector: #selector(tick))

      displayLink.isPaused = true
      displayLink.add(to: .main, forMode: .common)
      link = displayLink
    }

    @objc private func tick(_ displayLink: CADisplayLink) {
      stepHandler?(displayLink.timestamp)
    }
  }
#endif
