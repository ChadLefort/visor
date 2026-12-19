import SwiftUI

struct SettingsField<Field: View>: View {
  static var width: CGFloat { 640 }
  let title: String
  @ViewBuilder let field: Field

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(title).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text)
      field.labelsHidden().boardField().frame(maxWidth: Self.width)
    }
  }
}
