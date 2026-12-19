import SwiftUI

struct ProgressSection<Title: View, Content: View>: View {
  let label: String
  let active: [String]
  @ViewBuilder let title: Title
  @ViewBuilder let content: Content
  @State private var open = false
  @State private var closedOver: Set<String>?

  var body: some View {
    if closedOver.map({ !Set(active).isSubset(of: $0) }) ?? true {
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: Space.xs) {
          Button {
            DeskMotion.panel { open.toggle() }
          } label: {
            HStack(spacing: Space.xs) {
              Image(systemName: "chevron.right")
                .font(.system(size: 10, weight: .semibold))
                .rotationEffect(.degrees(open ? 90 : 0))
                .foregroundStyle(Palette.accent)
              title
              Spacer(minLength: 0)
            }
            .font(.system(size: 14))
            .frame(minHeight: 36)
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityLabel(label)
          .accessibilityValue(open ? "Shown" : "Folded")

          Button("Close \(label)", systemImage: "xmark") { DeskMotion.panel { closedOver = Set(active) } }
            .labelStyle(.iconOnly)
            .font(.system(size: 11, weight: .semibold))
            .buttonStyle(DrawerToolStyle())
            .help("Close \(label)")
        }

        if open { content }
      }
      .padding(.horizontal, Space.xxs)
      .cardHairline()
    }
  }
}
