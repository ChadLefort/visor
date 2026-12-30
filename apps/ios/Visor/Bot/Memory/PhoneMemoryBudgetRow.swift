import SwiftUI
import VisorKit

struct PhoneMemoryBudgetRow: View {
  let budget: MemoryBudget
  let saved: Int?
  let reset: String
  let fallbackName: String
  let caption: (Int) -> String
  let onCommit: (Int?) -> Void
  @State private var dragged: Int?

  var body: some View {
    let shown = dragged ?? saved ?? budget.fallback

    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text(budget.label).foregroundStyle(Palette.text)
        Spacer()
        if saved != nil {
          Button(reset) {
            dragged = nil
            onCommit(nil)
          }
          .font(.footnote)
          .buttonStyle(.borderless)
        } else {
          Text(fallbackName).font(.footnote).foregroundStyle(Palette.dim)
        }
      }

      Slider(
        value: Binding(
          get: { Double(shown) },
          set: { dragged = budget.snapped($0) }
        ),
        in: Double(budget.bounds.lowerBound)...Double(budget.bounds.upperBound),
        step: Double(budget.step)
      ) { editing in
        if !editing, let value = dragged {
          dragged = nil
          onCommit(value)
        }
      }

      Text(caption(shown))
        .font(.caption)
        .foregroundStyle(Palette.muted)
    }
    .padding(.vertical, 4)
  }
}
