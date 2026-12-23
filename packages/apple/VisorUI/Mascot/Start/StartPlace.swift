import SwiftUI

@Observable
final class StartPlace {
  private(set) var eye: CGRect?
  private(set) var flying = false
  @ObservationIgnored private var shown = 0

  private static let flight = Animation.timingCurve(0.3, 0, 0.1, 1, duration: 0.42)

  fileprivate func arrive() {
    shown += 1
    flying = true
  }

  fileprivate func stand(at frame: CGRect) { eye = frame }

  fileprivate func leave(still: Bool) {
    shown -= 1

    guard shown == 0 else { return }

    withAnimation(still ? nil : Self.flight) {
      eye = nil
    } completion: {
      if self.shown == 0 { self.flying = false }
    }
  }
}

private struct StartStand: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var still

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: {
        app.start.stand(at: $0)
      }
      .onAppear { app.start.arrive() }
      .onDisappear { app.start.leave(still: still) }
  }
}

extension View {
  func startStand() -> some View { modifier(StartStand()) }

  func setsOff(from start: CGRect?) -> some View {
    visualEffect { content, room in
      let home = room.frame(in: .global)

      return
        content
        .scaleEffect(start.map { $0.width / home.width } ?? 1)
        .offset(x: start.map { $0.midX - home.midX } ?? 0, y: start.map { $0.midY - home.midY } ?? 0)
    }
  }
}
