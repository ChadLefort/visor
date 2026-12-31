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
    FilterButton(
      active: filter.narrows,
      groups: [show] + group("Repositories", repositories, \.repositories) + group("Labels", labels, \.labels)
        + group("Workflows", workflows, \.workflows)
    ) { filter = GithubListFilter() }
    .accessibilityIdentifier("github-filters")
  }

  private var show: FilterGroup {
    FilterGroup(
      title: "State",
      rows: choices.map { choice in
        let on = $filter.show.contains(choice.id)

        return FilterRow(
          id: "show:\(choice.id)", title: choice.label, count: choice.count, selected: on.wrappedValue
        ) { on.wrappedValue.toggle() }
      })
  }

  private func group(
    _ title: String, _ values: [FilterOption], _ field: WritableKeyPath<GithubListFilter, Set<String>>
  ) -> [FilterGroup] {
    guard values.count > 1 || !filter[keyPath: field].isEmpty else { return [] }

    return [
      FilterGroup(
        title: title,
        rows: values.map { value in
          let on = $filter[dynamicMember: field].contains(value.name)

          return FilterRow(
            id: "\(title):\(value.name)", title: value.name, count: value.count, selected: on.wrappedValue
          ) { on.wrappedValue.toggle() }
        })
    ]
  }
}
