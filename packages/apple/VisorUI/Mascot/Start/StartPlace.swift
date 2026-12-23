import SwiftUI
import VisorKit

@Observable
final class StartPlace {
  private(set) var eye: CGRect?
  private(set) var flying = false
  @ObservationIgnored private var shown = 0

  private static let flight = Animation.timingCurve(0.3, 0, 0.1, 1, duration: 0.42)

  fileprivate func arrive(at frame: CGRect) {
    shown += 1
    flying = true
    eye = frame
  }

  fileprivate func stand(at frame: CGRect) { eye = frame }

  fileprivate func leave(still: Bool) {
    shown -= 1

    afterCommit {
      guard self.shown == 0 else { return }

      withAnimation(still ? nil : Self.flight) {
        self.eye = nil
      } completion: {
        if self.shown == 0 { self.flying = false }
      }
    }
  }
}

private struct StartStand: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var place = CGRect.zero
  @State private var seen = false

  private static let noticed = Duration.milliseconds(150)

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: {
        place = $0

        if seen { app.start.stand(at: $0) }
      }
      .task {
        do { try await Task.sleep(for: Self.noticed) } catch { return }

        seen = true
        app.start.arrive(at: place)
      }
      .onDisappear { if seen { app.start.leave(still: still) } }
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
