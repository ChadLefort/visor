import SwiftUI
import VisorKit

struct JiraAssigneePicker: View {
  @Environment(AppModel.self) private var app
  let detail: JiraIssueDetail
  let assigned: () async -> Void
  @State private var query = ""
  @State private var search = Resource<[JiraPerson]>()
  @State private var saving = false
  @State private var keyed: String?

  private var key: String { detail.issue.key }
  private var assignee: String? { detail.issue.assignee?.accountId }
  private var people: [JiraPerson] { (search.value ?? []).filter { $0.accountId != assignee } }

  private static let me = "me"
  private static let nobody = "nobody"

  var body: some View {
    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Search people", text: $query, width: PopoverWidth.rich)
        .onSubmit {
          if let first = rows.first { pick(first) }
        }

      PopoverPanel(width: PopoverWidth.rich) {
        if !quick.isEmpty {
          if quick.contains(Self.me) {
            PopoverRow("Assign to me", highlighted: keyed == Self.me) {
              pick(Self.me)
            } lead: {
              AccountAvatar(owner: app.owner, size: 20)
            }
          }

          if quick.contains(Self.nobody) {
            PopoverRow("Unassign", highlighted: keyed == Self.nobody) {
              pick(Self.nobody)
            } lead: {
              Image(systemName: "person.crop.circle.badge.minus").font(.system(size: 14)).foregroundStyle(Palette.muted)
            }
          }

          PopoverSeparator()
        }

        PopoverHeading("People")

        if people.isEmpty {
          PopoverNote(search.problem ?? (search.loading ? "Searching…" : "Nobody matches “\(query)”."))
        }

        ForEach(people) { person in
          PopoverRow(person.name, highlighted: keyed == person.accountId) {
            pick(person.accountId)
          } lead: {
            PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: 20)
          }
        }
      }
    }
    .disabled(saving)
    .popoverKeys(rows, highlighted: $keyed, choose: pick)
    .task(id: query) {
      await search.load(after: query.isEmpty ? .zero : LinkSearch.pause, app.client) {
        _ in try await app.queries.fetch(JiraService.assignees(of: key, matching: query))
      }
    }
  }

  private var quick: [String] {
    guard query.isEmpty else { return [] }

    return (assignee != detail.viewer ? [Self.me] : []) + (assignee != nil ? [Self.nobody] : [])
  }

  private var rows: [String] { quick + people.map(\.accountId) }

  private func pick(_ row: String) {
    let account: String? =
      switch row {
      case Self.me: detail.viewer
      case Self.nobody: nil
      default: row
      }

    Task { await assign(account) }
  }

  private func assign(_ account: String?) async {
    saving = true

    defer { saving = false }

    let done: Void? = await app.attempt("Couldn't assign \(key)", JiraService.assign(key, to: account))

    if done != nil { await assigned() }
  }
}
