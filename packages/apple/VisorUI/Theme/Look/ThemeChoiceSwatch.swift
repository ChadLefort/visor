import SwiftUI
import VisorKit

struct ThemeChoiceSwatch<Swatch: View>: View {
  let choice: ThemeChoice
  @ViewBuilder let swatch: (VisorTheme) -> Swatch

  var body: some View {
    switch choice {
    case .auto: swatch(choice.theme(light: false)).overlay { swatch(choice.theme(light: true)).clipShape(Slant()) }
    case .picked(let theme): swatch(theme)
    }
  }
}

private nonisolated struct Slant: Shape {
  func path(in rect: CGRect) -> Path {
    Path { path in
      path.move(to: CGPoint(x: rect.minX + rect.width * 0.6, y: rect.minY))
      path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
      path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
      path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.4, y: rect.maxY))
      path.closeSubpath()
    }
  }
}
