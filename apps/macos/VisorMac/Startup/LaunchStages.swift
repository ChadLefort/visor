import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI builds everything an update adds within one main-thread pass
/// The workspace mounts a piece per frame, page first, so no single pass builds all of it. Home's cards take a
/// frame each after `cards`, and `overlays` follows the last one it shows.
enum LaunchStage {
  case page
  case toolbar
  case sidebar
  case sidebarList
  case cards
  case overlays

  var frame: Int {
    switch self {
    case .page: 0
    case .toolbar: 1
    case .sidebar: 2
    case .sidebarList: 3
    case .cards: 4
    case .overlays: Self.cards.frame + 1 + HomeGrid.most
    }
  }
}

@Observable
final class LaunchGate {
  fileprivate(set) var open: Bool

  init(open: Bool) { self.open = open }
}

@Observable
final class LaunchFrames {
  fileprivate(set) var reached: Int
  @ObservationIgnored private let gates: [LaunchGate]

  static let settled = LaunchFrames()

  init(reached: Int = LaunchStage.overlays.frame) {
    self.reached = reached
    gates = (0...LaunchStage.overlays.frame).map { LaunchGate(open: $0 <= reached) }
  }

  func gate(at frame: Int) -> LaunchGate {
    gates[min(max(frame, 0), gates.count - 1)]
  }

  func opened(_ stage: LaunchStage) -> Bool { gate(at: stage.frame).open }

  func advance(cards: Int) {
    let next = reached + 1

    reached = next > LaunchStage.cards.frame + cards ? max(next, LaunchStage.overlays.frame) : next

    for gate in gates.prefix(reached + 1) where !gate.open { gate.open = true }
  }
}

extension EnvironmentValues {
  @Entry var launchFrames = LaunchFrames.settled
}

extension View {
  func mounted(at stage: LaunchStage, after frames: Int = 0) -> some View {
    modifier(MountedAt(frame: stage.frame + frames))
  }

  func stagesLaunch() -> some View {
    modifier(LaunchStages())
  }
}

private struct MountedAt: ViewModifier {
  let frame: Int
  @Environment(\.launchFrames) private var frames

  func body(content: Content) -> some View {
    if frames.gate(at: frame).open { content }
  }
}

private struct LaunchStages: ViewModifier {
  @State private var frames = LaunchFrames(reached: LaunchStage.page.frame)

  func body(content: Content) -> some View {
    content
      .environment(\.launchFrames, frames)
      .background { NextFrame(frames: frames) }
  }
}

private struct NextFrame: View {
  let frames: LaunchFrames
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore

  private var cards: Int {
    paneStore.chrome || app.shownTab != .home || !app.path.isEmpty ? 0 : app.homeCards.count
  }

  var body: some View {
    if frames.reached <= LaunchStage.overlays.frame {
      Color.clear.afterFirstFrame {
        committed()
        frames.advance(cards: cards)
      }
      .id(frames.reached)
    }
  }

  private func committed() {
    switch frames.reached {
    case LaunchStage.page.frame: StartupTimeline.showedContent()
    case LaunchStage.sidebarList.frame: StartupTimeline.mark("sidebar")
    case LaunchStage.cards.frame: StartupTimeline.mark("composer")
    case LaunchStage.overlays.frame: StartupTimeline.mountedAll()
    default: break
    }
  }
}
