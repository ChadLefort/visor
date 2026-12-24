import SwiftUI
import VisorKit

extension View {
  /// Connects the terminal again as soon as Visor may be back, rather than when its next try is due.
  func wakes(_ session: TerminalSession?) -> some View { modifier(TerminalWakes(session: session)) }
}

private struct TerminalWakes: ViewModifier {
  let session: TerminalSession?
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content
      .onChange(of: app.wakes) { session?.wake() }
      .onChange(of: app.live.status == .connected) { _, connected in if connected { session?.wake() } }
  }
}
