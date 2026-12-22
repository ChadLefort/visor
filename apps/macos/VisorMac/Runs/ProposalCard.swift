import SwiftUI
import VisorKit

struct ProposalCard<Head: View, Rows: View, Foot: View>: View {
  let title: String
  let symbol: String
  let hides: String
  let problem: String?
  let busy: Bool
  var follows: AnyHashable?
  let close: () -> Void
  @ViewBuilder let head: Head
  @ViewBuilder let rows: Rows
  @ViewBuilder let foot: Foot
  @State private var rowsHeight: CGFloat = 420

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        HStack(spacing: Space.xs) {
          Image(systemName: symbol).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.accent)
          Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
            .accessibilityAddTraits(.isHeader)
          Spacer(minLength: Space.sm)
          Button(hides, systemImage: "chevron.down", action: close)
            .labelStyle(QuietIconLabel())
            .buttonStyle(QuietButtonStyle())
            .hint(hides)
        }

        head
      }
      .padding(.horizontal, DrawerLook.side)
      .padding(.vertical, Space.sm)

      ScrollViewReader { scroll in
        ScrollView {
          VStack(alignment: .leading, spacing: 0) { rows }
            .padding(.horizontal, DrawerLook.side)
            .onGeometryChange(for: CGFloat.self) {
              $0.size.height
            } action: {
              rowsHeight = $0
              if let follows { scroll.scrollTo(follows) }
            }
        }
        .scrollBounceBehavior(.basedOnSize)
      }
      .frame(maxHeight: min(420, rowsHeight))
      .scrollEdgeFades()
      .disabled(busy)

      if let problem {
        Text(problem).font(.system(size: 13)).foregroundStyle(Palette.red)
          .padding(.horizontal, DrawerLook.side)
          .padding(.vertical, Space.xs)
      }

      DrawerFooter { foot }.layoutPriority(1)
    }
    .background { SheetKeys(reach: .card) }
    .boardCard()
  }
}

struct ProposalField<Field: Hashable>: View {
  let prompt: String
  @Binding var text: String
  let field: Field
  let focus: FocusState<Field?>.Binding
  let label: String
  var multiline = false

  var body: some View {
    TextField(label, text: $text, prompt: Text(prompt), axis: .vertical)
      .textFieldStyle(.plain)
      .font(.system(size: 15, weight: multiline ? .regular : .semibold))
      .lineLimit(1...(multiline ? 12 : 3))
      .labelsHidden()
      .focused(focus, equals: field)
      .openField(focused: focus.wrappedValue == field, multiline: multiline)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityLabel(label)
  }
}

struct FoldButton: View {
  let title: String
  @Binding var open: Bool

  var body: some View {
    Button {
      withAnimation(DeskMotion.enter) { open.toggle() }
    } label: {
      HStack(spacing: 6) {
        Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
          .rotationEffect(.degrees(open ? 90 : 0))
        Text(title).font(ChatFont.chip)
      }
      .frame(minHeight: 24)
      .padding(.trailing, Space.xs)
    }
    .buttonStyle(QuietButtonStyle())
    .accessibilityValue(open ? "Shown" : "Folded")
  }
}

struct AddRowButton: View {
  let title: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        Image(systemName: "plus").font(.system(size: 11, weight: .semibold))
        Text(title).font(ChatFont.chip)
      }
      .padding(.horizontal, Space.xs)
      .frame(minHeight: 28)
    }
    .buttonStyle(QuietButtonStyle())
    .padding(.horizontal, -Space.xs)
  }
}

extension View {
  func proposalNote(warns: Bool = false) -> some View {
    font(.system(size: 13))
      .foregroundStyle(warns ? Palette.yellow : Palette.muted)
  }
}
