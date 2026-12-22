import Observation
import SwiftUI
import VisorKit

@Observable
final class PanePulse {
  static let shared = PanePulse()

  private(set) var pane: PaneID?
  private(set) var beats = 0

  func beat(_ pane: PaneID) {
    self.pane = pane
    beats += 1
    PaneStore.shared.say("Visor changed a pane.")
  }
}

struct PanePulseEdge: View {
  private static let length = 0.6

  let pane: PaneID
  let radius: Double
  @State private var lit = false
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let pulse = PanePulse.shared

    RoundedRectangle(cornerRadius: radius, style: .continuous)
      .strokeBorder(Palette.accent, lineWidth: 2)
      .opacity(lit ? 1 : 0)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .onChange(of: pulse.beats) {
        guard pulse.pane == pane else { return }

        lit = true

        Task {
          if still { try? await Task.sleep(for: .seconds(Self.length)) }

          withAnimation(still ? nil : DeskMotion.easeOut(Self.length)) { lit = false }
        }
      }
  }
}
