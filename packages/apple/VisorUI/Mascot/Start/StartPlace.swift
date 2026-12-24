import SwiftUI
import VisorKit

@Observable
final class StartPlace {
  private(set) var eye: CGRect?
  private(set) var flying = false
  @ObservationIgnored private var frames: [UUID: CGRect] = [:]
  @ObservationIgnored private var waits: [UUID: Task<Void, Never>] = [:]
  @ObservationIgnored private var seen: Set<UUID> = []

  private static let flight = Animation.timingCurve(0.3, 0, 0.1, 1, duration: 0.42)
  private static let noticed = Duration.milliseconds(150)

  fileprivate func arrive(_ id: UUID) {
    waits[id] = Task {
      try? await Task.sleep(for: Self.noticed)

      guard !Task.isCancelled else { return }

      seen.insert(id)
      flying = true
      eye = frames[id]
    }
  }

  fileprivate func stand(_ id: UUID, at frame: CGRect) {
    frames[id] = frame

    if seen.contains(id) { eye = frame }
  }

  fileprivate func leave(_ id: UUID, still: Bool) {
    waits.removeValue(forKey: id)?.cancel()
    frames[id] = nil

    guard seen.remove(id) != nil else { return }

    // oxlint-disable-next-line visor/comments -- SwiftUI animates every change in the update that starts an animation
    // Home is first laid out in this same update, and an animation started here would take its layout along.
    Task {
      guard seen.isEmpty else { return }

      withAnimation(still ? nil : Self.flight) {
        eye = nil
      } completion: {
        if self.seen.isEmpty { self.flying = false }
      }
    }
  }
}

private struct StartStand: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var id = UUID()

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: {
        app.start.stand(id, at: $0)
      }
      .onAppear { app.start.arrive(id) }
      .onDisappear { app.start.leave(id, still: still) }
  }
}

extension View {
  func startStand() -> some View { modifier(StartStand()) }

  func setsOff(from start: CGRect?) -> some View {
    visualEffect { content, room in
      let flight = StartFlight(from: start, to: room.frame(in: .global))

      return content.scaleEffect(flight.scale).offset(flight.offset)
    }
  }
}
