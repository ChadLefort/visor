import SwiftUI
import VisorKit

struct CapabilityRow: View {
  let name: String
  let about: String
  var tokens: Double?
  var badge: String?
  let facts: [(label: String, value: String)]
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: Space.xs) {
          Text(name).font(.mono(13)).foregroundStyle(Palette.text)

          if let badge { Text(badge).font(.system(size: 11)).foregroundStyle(Palette.dim) }
          if let tokens {
            Text("\(Self.compact(tokens)) tokens").font(.system(size: 11)).foregroundStyle(Palette.dim)
          }
        }

        if !about.isEmpty {
          Text(Capabilities.summary(about)).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(2)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityHint("Shows what it does")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: 420) {
        VStack(alignment: .leading, spacing: Space.md) {
          Text(name).font(.mono(14, weight: .semibold)).foregroundStyle(Palette.text)

          if !about.isEmpty {
            Text(about).font(.system(size: 13)).foregroundStyle(Palette.muted)
              .fixedSize(horizontal: false, vertical: true)
          }

          ForEach(facts, id: \.label) { fact in
            VStack(alignment: .leading, spacing: 2) {
              Text(fact.label).font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.dim)
              Text(fact.value).font(.system(size: 13)).foregroundStyle(Palette.text)
                .fixedSize(horizontal: false, vertical: true)
            }
          }
        }
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Space.md)
      }
    }
  }

  static func compact(_ tokens: Double) -> String {
    tokens.formatted(.number.notation(.compactName).precision(.fractionLength(0...1)))
  }
}
