import SwiftUI

struct FrameSettingsCard<Content: View, Trailing: View>: View {
  let symbol: String
  let title: String
  var fills = false
  @ViewBuilder let content: Content
  @ViewBuilder let trailing: Trailing

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 10) {
        Image(systemName: symbol).font(.system(size: 17)).foregroundStyle(Palette.muted)
        Text(title)
          .font(.desk(.cardTitle, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: 0)
        trailing
      }

      content
    }
    .padding(.horizontal, 22)
    .padding(.vertical, 20)
    .frame(maxWidth: .infinity, maxHeight: fills ? .infinity : nil, alignment: .topLeading)
    .boardCard()
  }
}

extension FrameSettingsCard where Trailing == EmptyView {
  init(symbol: String, title: String, fills: Bool = false, @ViewBuilder content: () -> Content) {
    self.init(symbol: symbol, title: title, fills: fills, content: content) { EmptyView() }
  }
}
