#if os(macOS)
  import SwiftUI

  // oxlint-disable-next-line visor/comments -- `.plain`, like every ButtonStyle, doubles the time a List row takes to scroll in, so this is a PrimitiveButtonStyle
  struct RowButtonStyle: PrimitiveButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
      RowButton(configuration: configuration) { label, pressed in label.opacity(pressed ? 0.6 : 1) }
    }
  }

  struct RowButton<Face: View>: View {
    let configuration: PrimitiveButtonStyleConfiguration
    var before: () -> Void = {}
    @ViewBuilder let face: (PrimitiveButtonStyleConfiguration.Label, Bool) -> Face
    @Environment(\.isEnabled) private var enabled
    @State private var pressed = false

    var body: some View {
      face(configuration.label, pressed)
        .opacity(enabled ? 1 : 0.5)
        .contentShape(.rect)
        ._onButtonGesture {
          pressed = $0
        } perform: {
          before()
          configuration.trigger()
        }
    }
  }
#endif
