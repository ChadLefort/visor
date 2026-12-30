import SwiftUI
import VisorKit

struct JiraColumn: View {
  let place: Int
  let column: ShownJiraColumn
  let board: JiraBoard
  let drag: BoardDrag
  let linked: Set<String>
  let runs: [String: String]
  let chosen: String?
  let onOpen: (JiraIssue) -> Void
  let model: JiraBoardModel
  let onRefresh: @MainActor () async -> Void
  let onLift: (JiraIssue) -> Void
  let onDrop: ([String]) -> Void
  @Environment(\.paneModel) private var pane
  @State private var targeted = false
  @State private var filled = false

  private var refuses: Bool { drag.refuses(column.name, on: board) }

  var body: some View {
    VStack(spacing: 0) {
      JiraColumnHeader(column: column, board: board, drag: drag, look: Self.header)

      ScrollView {
        LazyVStack(spacing: Space.xs) {
          if let notice = drag.notices[column.name] {
            JiraNotice(text: notice) { drag.notices[column.name] = nil }
          }

          ForEach(filled ? column.issues : []) { issue in
            JiraBoardCard(
              issue: issue, column: column, board: board, linked: linked.contains(issue.key),
              visor: runs[issue.key], chosen: chosen == issue.key, lifted: drag.lifted?.key == issue.key,
              model: model, open: { onOpen(issue) }
            )
            .id(issue.key)
            .draggable(issue.key) {
              JiraCard(issue: issue, in: column, of: board, linked: false, look: .desk, visor: runs[issue.key])
                .frame(width: 300)
                .rotationEffect(.degrees(-2))
                .shadow(color: .black.opacity(0.35), radius: 18, y: 10)
                // oxlint-disable-next-line visor/comments -- macOS cuts a drag picture off at its layout size
                .padding(48)
                .contentShape(.dragPreview, .rect)
            }
            .onDragSessionUpdated { session in
              switch session.phase {
              case .initial, .active: if drag.carry(issue) { lift(issue) }
              case .ended, .dataTransferCompleted:
                drag.letGo(issue)
                PaneDrag.shared.lift(nil)
              default: break
              }
            }
          }

          if targeted, !refuses {
            RoundedRectangle(cornerRadius: JiraCard.Look.desk.radius)
              .fill(Palette.accent.opacity(0.06))
              .strokeBorder(Palette.accent.opacity(0.6), style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
              .frame(height: 120)
              .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .top)))
              .accessibilityHidden(true)
          }

          if column.issues.isEmpty, !targeted {
            Text("Nothing here").font(.desk(.caption)).foregroundStyle(Palette.dim).padding(.vertical, Space.xl)
          }
        }
        // oxlint-disable-next-line visor/comments -- SwiftUI never ends a repeating animation that leaves a lazy stack, so the ghosts stand over it
        .overlay(alignment: .top) { if !filled { ghosts } }
        .padding(.horizontal, Self.inset)
        .padding(.bottom, Self.inset)
        .frame(minHeight: 88, alignment: .top)
        .animation(DeskMotion.hover, value: targeted)
      }
      .scrollIndicators(.never)
      .scrollEdgeFades()
      .ringRefreshable { await onRefresh() }
      .clipShape(UnevenRoundedRectangle(bottomLeadingRadius: Self.radius, bottomTrailingRadius: Self.radius))
    }
    .jiraLane(targeted: targeted && !refuses)
    .background { if !filled { AfterFrames(count: place + 1) { filled = true } } }
    .opacity(refuses ? 0.55 : 1)
    .modifier(ColumnDrop(column: column.name, board: board, drag: drag, targeted: $targeted, onDrop: onDrop))
    .onChange(of: targeted) { if targeted, !refuses { Haptics.alignment() } }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("\(column.name), \(column.issues.count) issues")
  }

  private var ghosts: some View {
    VStack(spacing: Space.xs) {
      ForEach(Array(GhostSamples.jiraIssues.prefix(min(column.issues.count, Self.ghosts)).enumerated()), id: \.offset) {
        row, issue in
        JiraCard(issue: issue, in: column, of: board, linked: false, look: .desk)
          .ghostRow(row, label: "Loading \(column.name)")
          .followsGhost()
      }
    }
  }

  private func lift(_ issue: JiraIssue) {
    onLift(issue)
    PaneDrag.shared.lift(
      PaneDragItem(title: issue.key, pages: Place.jira.path + [.jiraIssue(issue.key)], home: pane?.id))
  }

  private static let ghosts = 3
  fileprivate static let radius: CGFloat = 16
  private static let inset = Space.xs
  static let header = JiraColumnHeader.Look(
    title: .desk(.row, weight: .semibold), dot: 7, countPill: true,
    padding: EdgeInsets(top: Space.md, leading: Space.md + 2, bottom: Space.sm, trailing: Space.md))
}

extension View {
  func jiraLane(targeted: Bool = false) -> some View {
    background(Palette.text.opacity(targeted ? 0.06 : 0.035), in: .rect(cornerRadius: JiraColumn.radius))
      .overlay {
        RoundedRectangle(cornerRadius: JiraColumn.radius)
          .strokeBorder(targeted ? Palette.accent : Palette.text.opacity(0.06), lineWidth: targeted ? 1.5 : 1)
      }
  }
}

struct JiraIssueActions: View {
  @Environment(\.openURL) private var openURL
  let issue: JiraIssue
  let open: () -> Void
  let move: () -> Void

  var body: some View {
    Button("Open", systemImage: "arrow.up.left.and.arrow.down.right", action: open)
    Button("Move to…", systemImage: "arrow.right.circle", action: move)

    Divider()

    if let link = issue.url.flatMap(URL.init(string:)) {
      Button("Open in Jira", systemImage: "arrow.up.right.square") { openURL(link) }
      Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
    }

    Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(issue.key) }
  }
}

private struct JiraBoardCard: View {
  let issue: JiraIssue
  let column: ShownJiraColumn
  let board: JiraBoard
  let linked: Bool
  let visor: String?
  let chosen: Bool
  let lifted: Bool
  let model: JiraBoardModel
  let open: () -> Void
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.vimArea) private var area
  @State private var hovered = false

  var body: some View {
    JiraMoveAnchor(issue: issue, board: model) { move in card(move: move) }
  }

  private func card(move: @escaping () -> Void) -> some View {
    // oxlint-disable-next-line visor/comments -- a SwiftUI Button swallows the mouse-down a drag starts with, so the card takes its click itself
    JiraCard(issue: issue, in: column, of: board, linked: linked, look: .desk, visor: visor)
      .onTapGesture {
        guard !PressMonitor.shared.consumeOpened() else { return }

        open()
      }
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, open)
      .overlay(alignment: .topTrailing) {
        if hovered {
          Button("Move to…", systemImage: "arrow.right.circle", action: move)
            .labelStyle(QuietIconLabel())
            .buttonStyle(QuietButtonStyle())
            .background(Palette.panel, in: .rect(cornerRadius: Space.xs))
            .padding(Space.xs)
            .hint("Move \(issue.key)")
        }
      }
      .overlay {
        if chosen {
          let vimRing = area.map { vimFocus.showsRing(in: $0) } ?? vimFocus.showsRing

          RoundedRectangle(cornerRadius: JiraCard.Look.desk.radius)
            .strokeBorder(vimRing ? Palette.blue : Palette.accent, lineWidth: VimFocusRing.shared.width)
        }
      }
      .opacity(lifted ? 0.4 : 1)
      .onRestingHover { hovered = $0 }
      .itemActions {
        JiraIssueActions(issue: issue, open: open, move: move)
      } preview: {
        JiraCard(issue: issue, in: column, of: board, linked: linked, look: .desk, visor: visor)
      }
      .accessibilityAction(named: "Move to…", move)
  }
}

extension JiraCard.Look {
  static var desk: JiraCard.Look {
    JiraCard.Look(
      spacing: Space.xs, key: .mono(.caption), chip: .mono(.caption, weight: .medium),
      summary: .desk(.title, weight: .medium), summaryLineSpacing: 3.3, summaryTracking: -0.2, keyHeight: 19,
      detail: .desk(.caption), avatar: 22,
      unassigned: 15, unassignedSymbol: "person",
      // oxlint-disable-next-line visor/comments -- half a point per mascot cell is whole pixels on Retina
      mark: MascotLayer.canvas(showing: 25), markBox: 22,
      padding: EdgeInsets(top: 13, leading: 13, bottom: 13, trailing: 13),
      radius: Space.sm,
      border: Palette.borderSubtle, showsType: false, parentSummary: true, subtasksBesideKey: false,
      priorityMark: false,
      outlinesMine: true, checksApproved: true, linkAccent: true)
  }
}
