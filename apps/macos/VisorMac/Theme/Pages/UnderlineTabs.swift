import SwiftUI

struct ExpandButton: View {
  @Binding var expanded: Bool

  var body: some View {
    Button(
      expanded ? "Exit full view" : "Full view",
      systemImage: expanded ? "arrow.up.right.and.arrow.down.left" : "arrow.down.left.and.arrow.up.right"
    ) {
      DeskMotion.panel { expanded.toggle() }
    }
    .buttonStyle(PageIconButtonStyle())
    .hint(expanded ? "Exit full view" : "Full view")
  }
}

struct UnderlineTabs<Value: Hashable>: View {
  struct Choice {
    let value: Value
    let title: String
    let symbol: String
    var count: Int?
  }

  let label: String
  @Binding var selection: Value
  let choices: [Choice]
  @Namespace private var line

  var body: some View {
    ViewThatFits(in: .horizontal) {
      strip(padding: Space.md, gap: Space.xs)
      strip(padding: Space.sm, gap: Space.xs)
      strip(padding: Space.xs, gap: Space.xxs)
      ScrollView(.horizontal) { strip(padding: Space.xs, gap: Space.xxs) }
        .scrollIndicators(.hidden)
        .scrollEdgeFades(.horizontal)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(alignment: .bottom) { Rectangle().fill(Palette.border).frame(height: 1) }
    .vimTabs($selection, among: choices.map(\.value))
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label)
  }

  private func strip(padding: CGFloat, gap: CGFloat) -> some View {
    HStack(spacing: Space.xxs) {
      ForEach(choices, id: \.value) { choice in
        let chosen = choice.value == selection

        Button {
          withAnimation(DeskMotion.enter) { selection = choice.value }
        } label: {
          HStack(spacing: gap) {
            Image(systemName: choice.symbol).font(.system(size: 14))
            Text(choice.title).lineLimit(1)

            if let count = choice.count { CountBubble(note: "\(count)") }
          }
          .fixedSize()
          .font(.system(size: 14, weight: .medium))
          .foregroundStyle(chosen ? Palette.text : Palette.muted)
          .padding(.horizontal, padding)
          .frame(height: 48)
          .overlay(alignment: .bottom) {
            if chosen {
              Rectangle().fill(Palette.accent).frame(height: 2).matchedGeometryEffect(id: "line", in: line)
            }
          }
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(chosen ? .isSelected : [])
      }
    }
  }
}
