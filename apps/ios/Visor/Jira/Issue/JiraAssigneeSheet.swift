import SwiftUI
import VisorKit

struct JiraAssigneeSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let detail: JiraIssueDetail
  let onAssigned: () async -> Void
  @State private var query = ""
  @State private var search = Resource<[JiraPerson]>()
  @State private var saving = false

  private var key: String { detail.issue.key }
  private var people: [JiraPerson]? { search.value }

  var body: some View {
    NavigationStack {
      List {
        if query.isEmpty {
          Section {
            if detail.issue.assignee?.accountId != detail.viewer {
              Button("Assign to me", systemImage: "person.crop.circle.badge.checkmark") {
                Task { await assign(detail.viewer) }
              }
            }

            if detail.issue.assignee != nil {
              Button("Unassign", systemImage: "person.crop.circle.badge.minus") { Task { await assign(nil) } }
            }
          }
          .listRowBackground(Palette.panel)
        }

        Section {
          ForEach((people ?? []).filter { $0.accountId != detail.issue.assignee?.accountId }) { person in
            Button {
              Task { await assign(person.accountId) }
            } label: {
              HStack(spacing: 10) {
                PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: 28)
                Text(person.name).foregroundStyle(Palette.text)
              }
            }
          }
        }
        .listRowBackground(Palette.panel)
      }
      .disabled(saving)
      .scrollContentBackground(.hidden)
      .navigationTitle("Assign \(key)")
      .inlineBarTitle()
      .searchBar { SearchField("Search people", text: $query) }
      .barItems { ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay {
        if people?.isEmpty == true, !query.isEmpty {
          ContentUnavailableView.search(text: query)
        } else {
          ResourceStatus(resource: search, failure: "Can't search people")
        }
      }
      .task(id: query) {
        await search.load(after: query.isEmpty ? .zero : LinkSearch.pause, app.client) {
          _ in try await app.queries.fetch(JiraService.assignees(of: key, matching: query))
        }
      }
    }
    .drawer()
    .failureAlert()
  }

  private func assign(_ account: String?) async {
    saving = true

    defer { saving = false }

    let assigned: Void? = await app.attempt("Couldn't assign \(key)", JiraService.assign(key, to: account))

    guard assigned != nil else { return }

    await onAssigned()
    dismiss()
  }
}
