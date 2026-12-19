import SwiftUI

struct ExpandButton: View {
  @Binding var expanded: Bool

  var body: some View {
    Button(
      expanded ? "Exit full view" : "Full view",
      systemImage: expanded ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right"
    ) {
      DeskMotion.panel { expanded.toggle() }
    }
    .buttonStyle(PageIconButtonStyle())
    .help(expanded ? "Exit full view" : "Full view")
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
    HStack(spacing: Space.xxs) {
      ForEach(choices, id: \.value) { choice in
        let chosen = choice.value == selection

        Button {
          withAnimation(DeskMotion.enter) { selection = choice.value }
        } label: {
          HStack(spacing: Space.xs) {
            Image(systemName: choice.symbol).font(.system(size: 14))
            Text(choice.title)

            if let count = choice.count { CountBubble(note: "\(count)") }
          }
          .font(.system(size: 14, weight: .medium))
          .foregroundStyle(chosen ? Palette.text : Palette.muted)
          .padding(.horizontal, Space.md)
          .padding(.vertical, Space.sm)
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

      Spacer(minLength: 0)
    }
    .background(alignment: .bottom) { Rectangle().fill(Palette.border).frame(height: 1) }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label)
  }
}
