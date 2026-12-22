import AppKit
import SwiftUI
import VisorKit

struct JiraSearchResults<Top: View>: View {
  @Environment(AppModel.self) private var app
  let page: JiraBoardPage
  @Binding var cursor: String?
  let open: (String) -> Void
  @ViewBuilder let top: Top
  @State private var statuses: Set<String> = []

  var body: some View {
    let results = page.results ?? []
    let linked = app.dashboard?.linkedTicketKeys ?? []

    List(selection: $cursor) {
      Section {
        VStack(alignment: .leading, spacing: DesktopPage.gap) {
          top

          if results.isEmpty {
            note
          } else {
            FilterPill(title: statusTitle, active: !statuses.isEmpty, group: statusGroup(results))
              .padding(.leading, -Space.md)
          }
        }
        .placeHeaderRow()
      }

      if !results.isEmpty {
        Section { rows(results.filter { statuses.isEmpty || statuses.contains($0.status) }, linked: linked) }
      }
    }
    .cardList()
    .pageListColumn(width: .infinity, side: Space.lg)
    .contentMargins(.bottom, DesktopPage.bottom, for: .scrollContent)
    .ringRefreshable {
      if page.narrowing.text.isEmpty {
        await page.refresh(app)
      } else {
        await page.search(app)
      }
    }
    .focusSection()
    .onKeyPress(.return) {
      guard let cursor, !(NSApp.keyWindow?.firstResponder is NSText) else { return .ignored }

      open(cursor)

      return .handled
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
      Text("Search \(page.searchScope(app)) by words in a summary or description, or jump straight to a key.")
        .emptyNote()
    }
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

  private func rows(_ issues: [JiraIssue], linked: Set<String>) -> some View {
    ForEach(Array(issues.enumerated()), id: \.element.id) { index, issue in
      JiraMoveAnchor(issue: issue, board: page.model, moved: {}) { move in
        JiraSearchRow(
          issue: issue, stage: page.model.stage(issue.status, issue.statusCategory, app.queries),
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
}

extension JiraBoardPage {
  func searchScope(_ app: AppModel) -> String {
    let keys = board(app)?.projectKeys ?? []

    return keys.isEmpty ? "Jira" : keys.formatted(.list(type: .or))
  }
}

private struct JiraSearchRow: View {
  let issue: JiraIssue
  let stage: String
  let linked: Bool

  var body: some View {
    HStack(spacing: Space.sm) {
      Text(issue.key).font(.mono(12)).foregroundStyle(Palette.dim).frame(minWidth: 78, alignment: .leading)

      VStack(alignment: .leading, spacing: 1) {
        Text(issue.summary).font(.system(size: 16, weight: .medium)).foregroundStyle(Palette.text)
          .frame(minHeight: 25)

        HStack(spacing: Space.sm) {
          Text(issue.assignee?.name ?? "Unassigned")
          if !issue.priority.isEmpty { Text(issue.priority) }
          Text("updated \(issue.updatedDate.compactAgo)")
        }
        .font(.system(size: 12))
        .foregroundStyle(Palette.muted)
        .frame(minHeight: 19)
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      if linked { LinkedMark(tint: Palette.muted) }

      StagePill(label: issue.status, stage: stage)
    }
    .padding(.horizontal, PageCard.side)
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
