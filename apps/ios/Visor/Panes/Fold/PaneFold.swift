import SwiftUI
import VisorKit

extension GeometryProxy {
  func phoneFold(in size: CGSize) -> PhoneFold? {
    guard #available(iOS 27.1, *),
      let region = reservedRegions(kind: .division, options: .includeInactive).first
    else { return nil }

    let wide = size.width > size.height
    let frame = region.frame.offsetBy(dx: safeAreaInsets.leading, dy: safeAreaInsets.top)

    guard wide == (frame.height > frame.width) else { return nil }

    let fold = PhoneFold(
      middle: wide ? frame.midX : frame.midY, clearance: (wide ? frame.width : frame.height) / 2,
      bent: region.isActive)
    let length = wide ? size.width : size.height

    return fold.middle > fold.clearance && fold.middle < length - fold.clearance ? fold : nil
  }
}

extension EnvironmentValues {
  @Entry var paneBackdrop: Binding<Color?> = .constant(nil)
}

extension View {
  // oxlint-disable-next-line visor/comments -- a page inside a tab view can't draw past its own frame
  /// Paints the strip a pane keeps clear beside a bent fold or under the clock, for a page whose background isn't the app's.
  func paneBackdrop(_ color: Color) -> some View { modifier(PaneBackdrop(color: color)) }
}

private struct PaneBackdrop: ViewModifier {
  @Environment(\.paneBackdrop) private var backdrop
  let color: Color

  func body(content: Content) -> some View {
    content
      .onAppear { backdrop.wrappedValue = color }
      .onChange(of: color) { backdrop.wrappedValue = color }
      .onDisappear { backdrop.wrappedValue = nil }
  }
}
