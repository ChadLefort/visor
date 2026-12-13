import SwiftUI

struct FilterLabel: View {
  let title: String
  let active: Bool

  var body: some View {
    Label(title, systemImage: active ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease")
      .foregroundStyle(active ? Palette.accent : Palette.text)
  }
}
