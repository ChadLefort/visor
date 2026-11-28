import SwiftUI

/// The mascot scanning, for a wait with no layout to ghost: the app connecting, a sheet starting up, a
/// picture on its way, with an optional caption under it.
struct MascotLoading: View {
  var caption: String?
  var size: CGFloat = 96
  @State private var waited = false

  var body: some View {
    // The caption waits a beat, so a quick load shows only the mascot, and the space above it matches
    // the caption's, so the mark keeps the centre.
    VStack(spacing: 20) {
      if caption != nil { Color.clear.frame(height: 20) }

      ScanningMascot().frame(width: size)

      if let caption {
        Text(caption)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .frame(height: 20)
          .opacity(waited ? 1 : 0)
          .animation(.easeOut(duration: 0.26).delay(0.6), value: waited)
      }
    }
    .onAppear { waited = true }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(caption ?? "Loading")
  }
}

/// The mascot's mark with its eye scanning side to side while `scanning`, as it does while it thinks;
/// still with Reduce Motion.
struct ScanningMascot: View {
  var scanning = true
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var eye = MascotEye()

  var body: some View {
    MascotMark(look: eye.look)
      .task(id: scanning && !still) {
        if scanning && !still { await eye.wander(scanning: true) } else { eye.look(0, 0) }
      }
  }
}

/// The mascot's dashes while it thinks, breathing in a wave, for a button that's working.
struct MascotDashes: View {
  var color: Color = Palette.onAccent
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var bright = false

  var body: some View {
    HStack(spacing: 4) {
      ForEach(0..<5, id: \.self) { index in
        RoundedRectangle(cornerRadius: 1)
          .fill(color)
          .frame(width: 6, height: 3)
          .opacity(still || bright ? 1 : 0.35)
          .animation(
            still ? nil : .easeInOut(duration: 0.5).repeatForever().delay(Double(index) * 0.11), value: bright)
      }
    }
    .onAppear { bright = true }
    .accessibilityLabel("Working")
  }
}
