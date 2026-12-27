import SwiftUI
import VisorKit

extension View {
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
