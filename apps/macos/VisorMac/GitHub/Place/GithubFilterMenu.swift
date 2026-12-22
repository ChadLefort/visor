import SwiftUI
import VisorKit

struct GithubFilterMenu: View {
  struct Choice: Identifiable {
    let id: String
    let label: String
    let count: Int?
  }

  @Binding var filter: GithubListFilter
  let choices: [Choice]
  let repositories: [FilterOption]
  let labels: [FilterOption]
  let workflows: [FilterOption]

  var body: some View {
    WrappingRow(spacing: Space.sm) {
      FilterPill(title: showTitle, active: !filter.show.isEmpty, group: show)

      pill("repositories", repositories, \.repositories)
      pill("labels", labels, \.labels)
      pill("workflows", workflows, \.workflows)

      if filter.narrows {
        Button("Clear", systemImage: "xmark") { filter = GithubListFilter() }
          .labelStyle(.titleAndIcon)
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
          .buttonStyle(.plain)
          .padding(.horizontal, Space.xs)
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("GitHub filters")
    .accessibilityIdentifier("github-filters")
  }

  private var showTitle: String {
    let picked = choices.filter { filter.show.contains($0.id) }

    let runs = Set(GithubFilters.runs.map(\.id))
    let noun = choices.allSatisfy { runs.contains($0.id) } ? "Run state" : "Pull request state"

    return picked.count == 1 ? picked[0].label : picked.isEmpty ? noun : "\(picked.count) states"
  }

  private var show: FilterGroup {
    FilterGroup(
      title: nil,
      rows: choices.map { choice in
        let on = $filter.show.contains(choice.id)

        return FilterRow(
          id: "show:\(choice.id)", title: choice.label, count: choice.count, selected: on.wrappedValue
        ) { on.wrappedValue.toggle() }
      })
  }

  @ViewBuilder
  private func pill(
    _ noun: String, _ values: [FilterOption], _ field: WritableKeyPath<GithubListFilter, Set<String>>
  ) -> some View {
    let chosen = filter[keyPath: field]

    if values.count > 1 || !chosen.isEmpty {
      let title = chosen.count == 1 ? chosen.first ?? "" : chosen.isEmpty ? "All \(noun)" : "\(chosen.count) \(noun)"
      let group = FilterGroup(
        title: nil,
        rows: values.map { value in
          let on = $filter[dynamicMember: field].contains(value.name)

          return FilterRow(
            id: "\(noun):\(value.name)", title: value.name, count: value.count, selected: on.wrappedValue
          ) { on.wrappedValue.toggle() }
        })

      FilterPill(title: title, active: !chosen.isEmpty, group: group)
    }
  }
}
