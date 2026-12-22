import SwiftUI
import VisorKit

struct LinkPopover: View {
  let prompt: String
  @Binding var query: String
  let groups: [LinkGroup]
  let rules: LinkRules
  let searching: Bool
  let problem: String?
  let tap: (LinkChoice) -> Void
  @State private var keyed: String?

  var body: some View {
    let choices = groups.flatMap(\.items).filter { !rules.isDisabled($0) }

    VStack(spacing: 0) {
      PopoverSearchField(prompt: prompt, text: $query)

      PopoverPanel(width: PopoverWidth.rich) {
        if groups.isEmpty { empty }

        ForEach(groups) { group in
          PopoverHeading(group.name)

          ForEach(group.items) { row($0) }
        }
      }
    }
    .popoverKeys(choices.map(\.id), highlighted: $keyed) { id in
      if let choice = choices.first(where: { $0.id == id }) { tap(choice) }
    }
  }

  @ViewBuilder private var empty: some View {
    if searching {
      LoadingRing(tint: Palette.dim).frame(maxWidth: .infinity).padding(.vertical, Space.md)
    } else if let problem {
      PopoverNote("Can't search: \(problem)")
    } else {
      PopoverNote("Nothing matches.")
    }
  }

  private func row(_ choice: LinkChoice) -> some View {
    let named = !choice.title.isEmpty
    let detail = [named ? choice.code : nil, choice.detail].compactMap(\.self).filter { !$0.isEmpty }
      .joined(separator: " · ")

    return PopoverRow(
      named ? choice.title : choice.code ?? choice.name, detail: detail.isEmpty ? nil : detail,
      selected: rules.isLinked(choice), highlighted: keyed == choice.id
    ) {
      tap(choice)
    } lead: {
      Group {
        if let mark = choice.kind.mark {
          mark.image.resizable().scaledToFit().frame(width: 15, height: 15)
        } else {
          Image(systemName: choice.kind.symbol)
        }
      }
      .foregroundStyle(Palette.muted)
    } trailing: {
      if let status = choice.status { StagePill(label: status.label, stage: status.stage) }
    }
    .disabled(rules.isDisabled(choice))
  }
}
