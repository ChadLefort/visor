import SwiftUI

struct SettingsField<Field: View>: View {
  let title: String
  @ViewBuilder let field: Field

  #if canImport(UIKit)
    var body: some View {
      VStack(alignment: .leading, spacing: 6) {
        Text(title).font(.footnote.weight(.medium)).foregroundStyle(Palette.muted)
        field.labelsHidden()
      }
      .padding(.vertical, 4)
    }
  #else
    static var width: CGFloat { 640 }

    var body: some View {
      VStack(alignment: .leading, spacing: Space.xs) {
        Text(title).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text)
        field.labelsHidden().boardField().frame(maxWidth: Self.width)
      }
    }
  #endif
}
