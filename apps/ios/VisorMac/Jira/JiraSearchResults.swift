import SwiftUI
import VisorKit

struct JiraSearchResults: View {
  @Environment(AppModel.self) private var app
  let page: JiraBoardPage
  @Binding var cursor: String?
  let open: (String) -> Void
  @State private var statuses: Set<String> = []

  var body: some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      if let results = page.results, !results.isEmpty {
        FilterPill(title: statusTitle, active: !statuses.isEmpty, group: statusGroup(results))
          .padding(.horizontal, Space.lg)

        list(results.filter { statuses.isEmpty || statuses.contains($0.status) })
      } else {
        note.padding(.horizontal, Space.lg)
        Spacer(minLength: 0)
      }
    }
    .onChange(of: page.results) { statuses = [] }
  }

  @ViewBuilder
  private var note: some View {
    if page.searching {
      HStack(spacing: Space.xs) {
        LoadingRing(size: .small)
        Text("Searching…")
      }
      .emptyNote()
    } else if page.results != nil {
      Text("No issues match “\(page.narrowing.text)”.").emptyNote()
    } else {
      Text("Search \(Self.projects(page.board)) by words in a summary or description, or jump straight to a key.")
        .emptyNote()
    }
  }

  static func projects(_ board: JiraBoard?) -> String {
    let keys = board?.projectKeys ?? []

    return keys.isEmpty ? "Jira" : keys.formatted(.list(type: .or))
  }

  private var statusTitle: String {
    statuses.count == 1 ? statuses.first ?? "" : statuses.isEmpty ? "Status" : "\(statuses.count) statuses"
  }

  private func statusGroup(_ results: [JiraIssue]) -> FilterGroup {
    let names = results.map(\.status).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }

    return FilterGroup(
      title: nil,
      rows: names.map { name in
        FilterRow(
          id: "status:\(name)", title: name, count: results.count { $0.status == name },
          selected: statuses.contains(name)
        ) { if statuses.remove(name) == nil { statuses.insert(name) } }
      })
  }

  private func list(_ issues: [JiraIssue]) -> some View {
    let linked = app.dashboard?.linkedTicketKeys ?? []

    return List(selection: $cursor) {
      ForEach(Array(issues.enumerated()), id: \.element.id) { index, issue in
        JiraMoveAnchor(issue: issue, board: page.model, moved: { await page.load(app) }) { move in
          JiraSearchRow(
            issue: issue, stage: page.model.stage(issue.status, issue.statusCategory),
            linked: linked.contains(issue.key)
          )
          .onTapGesture { open(issue.key) }
          .accessibilityAddTraits(.isButton)
          .accessibilityAction(.default) { open(issue.key) }
          .itemActions { JiraIssueActions(issue: issue, open: { open(issue.key) }, move: move) }
        }
        .pageCardRow(chosen: cursor == issue.key, first: index == 0, last: index == issues.count - 1)
        .tag(issue.key)
      }
    }
    .cardList()
    .scrollIndicators(.never)
    .contentMargins(.bottom, DesktopPage.bottom, for: .scrollContent)
    .safeAreaPadding(.horizontal, Space.lg)
    .focusSection()
    .onKeyPress(.return) {
      guard let cursor else { return .ignored }

      open(cursor)

      return .handled
    }
  }
}

private struct JiraSearchRow: View {
  let issue: JiraIssue
  let stage: String
  let linked: Bool

  var body: some View {
    HStack(spacing: Space.sm) {
      Text(issue.key).font(.mono(12)).foregroundStyle(Palette.dim).frame(minWidth: 78, alignment: .leading)

      VStack(alignment: .leading, spacing: 2) {
        Text(issue.summary).font(.system(size: 16, weight: .medium)).foregroundStyle(Palette.text)

        HStack(spacing: Space.sm) {
          Text(issue.assignee?.name ?? "Unassigned")
          if !issue.priority.isEmpty { Text(issue.priority) }
          Text("updated \(issue.updatedDate.compactAgo)")
        }
        .font(.system(size: 12))
        .foregroundStyle(Palette.muted)
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      if linked { LinkedMark(tint: Palette.muted) }

      StagePill(label: issue.status, stage: stage).font(.system(size: 12, weight: .medium))
    }
    .padding(.horizontal, PageCard.side - CardLook.inset)
    .frame(minHeight: 70)
    .contentShape(.rect)
  }
}

extension View {
  fileprivate func emptyNote() -> some View {
    font(.system(size: 16))
      .foregroundStyle(Palette.muted)
      .multilineTextAlignment(.center)
      .padding(.vertical, Space.xxl)
      .padding(.horizontal, Space.md)
      .frame(maxWidth: .infinity)
      .overlay {
        RoundedRectangle(cornerRadius: 16).strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
      }
  }
}
