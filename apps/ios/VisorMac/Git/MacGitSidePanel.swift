import SwiftUI
import VisorKit

struct MacGitSidePanel: View {
  enum Tab: String, CaseIterable {
    case changes
    case history

    var title: String {
      switch self {
      case .changes: "Changes"
      case .history: "History"
      }
    }
  }

  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient?
  @Binding var tab: Tab
  var activeCommitID: String?
  var onCompareCommit: ((GitGraphRow) -> Void)?
  let onOpenFile: (GitFileChange, Bool) -> Void
  let onOpenCommit: (GitGraphRow) -> Void

  @AppStorage("git.side.width") private var storedWidth: Double = Self.defaultWidth
  @State private var dragStart: Double?
  @State private var historyQuery = ""

  static let minWidth: Double = 260
  static let defaultWidth: Double = 320
  static let maxWidth: Double = 520

  private var width: Double {
    min(max(storedWidth, Self.minWidth), Self.maxWidth)
  }

  var body: some View {
    HStack(spacing: 0) {
      Rectangle()
        .fill(Palette.borderSubtle)
        .frame(width: 1)
        .overlay { resizeHandle }

      VStack(spacing: 0) {
        DeskSegments(
          label: "Git panel",
          selection: $tab,
          choices: Tab.allCases.map { ($0, tabTitle($0)) },
          tabs: true
        )
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Space.md)
        .padding(.top, Space.sm)
        .padding(.bottom, Space.sm)

        SidebarDivider()
          .padding(.horizontal, Space.md)

        switch tab {
        case .changes:
          VStack(spacing: 0) {
            GitChangesList(git: git, client: client) { file, staged in
              onOpenFile(file, staged)
            }
            .padding(.horizontal, Space.md)

            GitCommitBox(git: git, client: client)
              .padding(.horizontal, Space.md)
              .padding(.vertical, Space.md)
          }
        case .history:
          VStack(spacing: 0) {
            GitHistorySearch(git: git, client: client, text: $historyQuery)
              .padding(.horizontal, Space.md)

            GitHistoryList(
              git: git,
              client: client,
              compare: onCompareCommit,
              query: historyQuery
            ) { row in
              onOpenCommit(row)
            }
            .padding(.horizontal, Space.md)
          }
        }
      }
      .frame(width: width)
      .frame(maxHeight: .infinity, alignment: .top)
      .windowSurface(WindowLayer.sidebar, in: Rectangle())
      .focusSection()
    }
    .task { await git.refresh(client.map { app.queries(for: $0) }) }
  }

  private func tabTitle(_ tab: Tab) -> String {
    guard tab == .changes, let status = git.status.value else { return tab.title }

    let total = status.staged.count + status.unstaged.count

    return total > 0 ? "Changes \(total)" : "Changes"
  }

  private var resizeHandle: some View {
    Color.clear
      .frame(width: 12)
      .contentShape(.rect)
      .pointerStyle(.columnResize)
      .gesture(
        DragGesture(minimumDistance: 1, coordinateSpace: .global)
          .onChanged { value in
            let base = dragStart ?? width

            if dragStart == nil { dragStart = base }

            storedWidth = min(max(base - value.translation.width, Self.minWidth), Self.maxWidth)
          }
          .onEnded { _ in dragStart = nil }
      )
      .onTapGesture(count: 2) {
        DeskMotion.panel { storedWidth = Self.defaultWidth }
      }
      .accessibilityElement()
      .accessibilityLabel("Git panel width")
      .accessibilityValue("\(Int(width)) points")
      .accessibilityAdjustableAction { direction in
        storedWidth = min(max(width + (direction == .increment ? 20 : -20), Self.minWidth), Self.maxWidth)
      }
  }
}
