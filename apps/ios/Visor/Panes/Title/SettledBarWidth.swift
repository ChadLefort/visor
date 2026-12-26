import SwiftUI

extension View {
  func onSettledBarWidth(_ settled: @escaping (CGFloat) -> Void) -> some View {
    modifier(SettledBarWidth(settled: settled))
  }
}

private struct SettledBarWidth: ViewModifier {
  private static let rest = Duration.milliseconds(150)

  let settled: (CGFloat) -> Void
  @State private var width: CGFloat?
  @State private var reported = false

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width + $0.safeAreaInsets.leading + $0.safeAreaInsets.trailing
      } action: {
        width = $0
      }
      .task(id: width) {
        guard let width else { return }

        if reported { try? await Task.sleep(for: Self.rest) }

        guard !Task.isCancelled else { return }

        reported = true
        settled(width)
      }
  }
}
