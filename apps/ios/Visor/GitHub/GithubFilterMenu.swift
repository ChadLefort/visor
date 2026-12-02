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
  let repositories: [GithubListFilter.Value]
  let labels: [GithubListFilter.Value]
  let workflows: [GithubListFilter.Value]

  var body: some View {
    Menu {
      Section("Show") {
        ForEach(choices) { choice in
          Toggle(choice.count.map { "\(choice.label) (\($0))" } ?? choice.label, isOn: picked(\.show, choice.id))
            .menuActionDismissBehavior(.disabled)
        }
      }

      values("Repositories", repositories, \.repositories)
      values("Labels", labels, \.labels)
      values("Workflows", workflows, \.workflows)

      if filter.narrows {
        Button("Clear filters", systemImage: "xmark") { filter = GithubListFilter() }
      }
    } label: {
      Label("Filter", systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(filter.narrows ? Palette.accent : Palette.text)
    }
    .accessibilityIdentifier("github-filters")
  }

  // oxlint-disable-next-line visor/comments
  // One value narrows nothing, so it's offered only while it's still chosen.
  @ViewBuilder
  private func values(
    _ title: String, _ values: [GithubListFilter.Value], _ field: WritableKeyPath<GithubListFilter, Set<String>>
  ) -> some View {
    if values.count > 1 || !filter[keyPath: field].isEmpty {
      Section(title) {
        ForEach(values) { value in
          Toggle("\(value.name) (\(value.count))", isOn: picked(field, value.name)).menuActionDismissBehavior(.disabled)
        }
      }
    }
  }

  private func picked(_ field: WritableKeyPath<GithubListFilter, Set<String>>, _ id: String) -> Binding<Bool> {
    Binding(
      get: { filter[keyPath: field].contains(id) },
      set: { on in
        if on { filter[keyPath: field].insert(id) } else { filter[keyPath: field].remove(id) }
      })
  }
}
