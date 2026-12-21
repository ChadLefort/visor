import SwiftUI
import VisorKit

struct BudgetRow: View {
  let budget: MemoryBudget
  let saved: Int?
  let fallbackName: String
  let reset: String
  let save: (Int?) async -> Void
  @State private var dragged: Int?

  var body: some View {
    LabeledContent {
      HStack(spacing: Space.sm) {
        BudgetReset(title: reset, saved: saved, save: save)
        BudgetSlider(budget: budget, saved: saved, dragged: $dragged, width: 220, save: save)
      }
    } label: {
      Text(budget.label).lineLimit(1)
      Text(BudgetSlider.caption(budget, shown: dragged ?? saved ?? budget.fallback, fallbackName: fallbackName))
        .lineLimit(1)
        .monospacedDigit()
    }
  }
}

struct BudgetReset: View {
  let title: String
  let saved: Int?
  let save: (Int?) async -> Void

  var body: some View {
    Button(title, systemImage: "arrow.counterclockwise") { Task { await save(nil) } }
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)
      .font(.system(size: 13, weight: .medium))
      .foregroundStyle(Palette.accent)
      .frame(width: 20, height: 20)
      .contentShape(.rect)
      .hint(title)
      .opacity(saved == nil ? 0 : 1)
      .disabled(saved == nil)
      .accessibilityHidden(saved == nil)
  }
}

struct BudgetSlider: View {
  let budget: MemoryBudget
  let saved: Int?
  @Binding var dragged: Int?
  var width: CGFloat = 260
  let save: (Int?) async -> Void
  private static let knob: CGFloat = 20

  static func caption(_ budget: MemoryBudget, shown: Int, fallbackName: String) -> String {
    "About \(MemoryBudget.tokens(shown).formatted()) tokens · \(fallbackName) \(budget.fallback.formatted())"
  }

  var body: some View {
    let range = Double(budget.bounds.lowerBound)...Double(budget.bounds.upperBound)
    let share = (Double(budget.fallback) - range.lowerBound) / (range.upperBound - range.lowerBound)

    HStack(spacing: Space.sm) {
      BoardSlider(
        value: Binding(get: { Double(shown) }, set: { dragged = budget.snapped($0) }), range: range, width: width
      )
      .overlay(alignment: .bottomLeading) {
        Capsule()
          .fill(Palette.text.opacity(0.45))
          .frame(width: 2, height: 5)
          .offset(x: (width - Self.knob) * share + Self.knob / 2 - 1, y: 8)
          .accessibilityHidden(true)
      }
      .simultaneousGesture(DragGesture(minimumDistance: 0).onEnded { _ in commit() })
      .onKeyPress(keys: [.leftArrow, .rightArrow], phases: .up) { _ in
        commit()

        return .ignored
      }
      .accessibilityLabel(budget.label)
      .accessibilityValue(Text(MemoryBudget.size(shown)))

      Text(shown, format: .number)
        .font(.mono(12))
        .foregroundStyle(Palette.text)
        .frame(width: 48, alignment: .trailing)
        .accessibilityHidden(true)
    }
  }

  private var shown: Int { dragged ?? saved ?? budget.fallback }

  private func commit() {
    guard let next = dragged else { return }

    guard next != (saved ?? budget.fallback) else {
      dragged = nil

      return
    }

    Task {
      await save(next == budget.fallback ? nil : next)
      dragged = nil
    }
  }
}
