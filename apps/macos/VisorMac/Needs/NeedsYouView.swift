import SwiftUI
import VisorKit

struct NeedsYouView: View {
  private enum Cursor: Hashable {
    case need(String)
    case running(String)
  }

  @Environment(AppModel.self) private var app
  @State private var showsDismissed = false
  @State private var cursor: Cursor?

  var body: some View {
    let rows = app.live.needs.rows
    let running = app.dashboard?.running ?? []
    let dismissed = app.live.needs.dismissed ?? []

    List(selection: $cursor) {
      if !app.live.needsLoaded, app.live.needsProblem == nil { NeedRowsGhost() }

      ForEach(NeedGroups.all, id: \.title) { group in
        let shown = rows.filter { group.kinds.contains($0.need) }

        if !shown.isEmpty {
          Section {
            SectionHeading(title: group.title, count: shown.count, counting: "items").headingRow()

            ForEach(shown) { row in
              NeedPageRow(row: row)
                .opens {
                  cursor = .need(row.id)
                  app.showNeed(row)
                }
                .pageCardRow(
                  chosen: cursor == .need(row.id), first: row.id == shown.first?.id, last: row.id == shown.last?.id
                )
                .tag(Cursor.need(row.id))
            }
          }
        }
      }

      if !running.isEmpty {
        Section {
          SectionHeading(title: "Running", count: running.count, counting: "chats").headingRow()

          ForEach(running) { item in
            RunningRow(item: item)
              .opens {
                cursor = .running(item.key)
                app.showConversation(item.key)
              }
              .pageCardRow(
                chosen: cursor == .running(item.key), first: item.key == running.first?.key,
                last: item.key == running.last?.key
              )
              .tag(Cursor.running(item.key))
          }
        }
      }

      if !dismissed.isEmpty {
        Section {
          Button {
            DeskMotion.panel { showsDismissed.toggle() }
          } label: {
            SectionHeading(title: "Dismissed", count: dismissed.count, counting: "items") {
              FoldChevron(open: showsDismissed)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityValue(showsDismissed ? "Open" : "Folded")
          .headingRow()

          if showsDismissed {
            ForEach(dismissed) { dismissal in
              DismissedRow(dismissal: dismissal)
                .pageCardRow(first: dismissal.id == dismissed.first?.id, last: dismissal.id == dismissed.last?.id)
                .selectionDisabled()
            }

            Text("Restore one to show it in Needs you again.").font(.system(size: 12)).foregroundStyle(Palette.dim)
              .pageListRowInset()
              .listRowSeparator(.hidden)
              .selectionDisabled()
          }
        }
      }
    }
    .listPage()
    .ringRefreshable { await app.refresh() }
    .onKeyPress(.return) {
      switch cursor {
      case .need(let id):
        guard let row = rows.first(where: { $0.id == id }) else { return .ignored }

        app.showNeed(row)
      case .running(let key): app.showConversation(key)
      case nil: return .ignored
      }

      return .handled
    }
    .pageTitle("Needs you", subtitle: app.live.needsLoaded ? Self.count(rows.count) : nil)
    .overlay {
      if let problem = app.live.needsProblem {
        ContentUnavailableView(
          "Can't read what needs you", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if app.live.needsLoaded && rows.isEmpty && !app.live.needs.loading && running.isEmpty
        && dismissed.isEmpty
      {
        MascotEmptyState(title: "Nothing needs you", message: "Approvals, blockers and questions land here.")
      }
    }
  }

  private static func count(_ count: Int) -> String { count == 0 ? "All clear" : "\(count) open" }
}

struct NeedsYouGhost: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let running = app.dashboard?.running ?? []

    List {
      NeedRowsGhost()

      if !running.isEmpty {
        Section {
          SectionHeading(title: "Running", count: running.count, counting: "chats").ghost().headingRow()

          ForEach(Array(running.enumerated()), id: \.offset) { index, item in
            RunningRow(item: item).ghost(index + 1)
              .pageCardRow(first: index == 0, last: index == running.count - 1)
          }
        }
      }
    }
    .listPage()
  }
}

private struct NeedRowsGhost: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let rows = app.live.needsLoaded ? app.live.needs.rows : GhostSamples.needs
    let groups = NeedGroups.all
      .map { group in (title: group.title, rows: rows.filter { group.kinds.contains($0.need) }) }
      .filter { !$0.rows.isEmpty }

    ForEach(Array(groups.enumerated()), id: \.offset) { place, group in
      Section {
        SectionHeading(title: group.title, count: group.rows.count, counting: "items")
          .ghost(place * 3, label: place == 0 ? "Loading what needs you" : nil)
          .headingRow()

        ForEach(Array(group.rows.enumerated()), id: \.offset) { index, row in
          NeedPageRow(row: row).ghost(place * 3 + index + 1)
            .pageCardRow(first: index == 0, last: index == group.rows.count - 1)
            .selectionDisabled()
        }
      }
    }
  }
}

extension View {
  fileprivate func headingRow() -> some View {
    padding(.top, Space.lg)
      .padding(.bottom, Space.xxs)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
      .selectionDisabled()
  }
}

private struct NeedPageRow: View {
  @Environment(AppModel.self) private var app
  let row: NeedRow
  @State private var hovering = false

  private static let words: CGFloat = 280

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.sm) {
        words.frame(idealWidth: Self.words, maxWidth: .infinity)
        actions
      }

      VStack(alignment: .trailing, spacing: Space.xs) {
        words
        actions
      }
    }
    .listRowSurface()
    .onHover { hovering = $0 }
    .needMenu(row)
    .accessibilityElement(children: .contain)
  }

  private var words: some View {
    HStack(spacing: Space.sm) {
      HStack(alignment: .firstTextBaseline, spacing: Space.rowGap) {
        NeedIcon(row: row).alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 5 }

        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(row.title).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Palette.text).lineLimit(2)
          Text(row.subtitle).font(.system(size: 12.5)).foregroundStyle(Palette.muted).lineLimit(2)
        }

        Spacer(minLength: 0)
      }
      .help(row.title)

      if let instance = row.instance { InstanceBadge(instance: instance, size: 20) }
    }
  }

  private var actions: some View {
    HStack(spacing: Space.xs) {
      ForEach(row.quickReplies, id: \.id) { reply in
        Button(reply.label) { app.act(reply, on: row) }.buttonStyle(BoardButtonStyle())
      }

      if let primary = row.shownPrimary {
        Button(primary.label) { app.act(primary, on: row) }.buttonStyle(BoardButtonStyle(prominent: true))
      } else if row.quickReplies.isEmpty, row.link != nil {
        Button(row.conversation == nil ? "Open" : "Reply") { app.showNeed(row) }.buttonStyle(BoardButtonStyle())
      }

      quiet(NeedRow.Action.snooze, symbol: "alarm")
      quiet(NeedRow.Action.dismiss, symbol: "eye.slash")
    }
    .fixedSize()
  }

  @ViewBuilder private func quiet(_ id: String, symbol: String) -> some View {
    if let action = row.action(id) {
      Button(action.label, systemImage: symbol) { app.act(action, on: row) }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(hovering ? Palette.text : Palette.muted)
        .frame(width: ControlHeight.regular, height: ControlHeight.regular)
        .controlGlass(in: .circle)
        .contentShape(.circle)
        .hint(action.label)
    }
  }
}

private struct RunningRow: View {
  let item: Ticket

  var body: some View {
    HStack(spacing: Space.rowGap) {
      LoadingRing(size: .small).frame(width: 20)
      Text(item.summary).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: Space.xs)
      Text(item.statusLine).font(.system(size: 12)).foregroundStyle(Palette.accent).lineLimit(1)
    }
    .listRowSurface()
    .itemActions { RunningActions(item: item) }
  }
}

private struct DismissedRow: View {
  @Environment(AppModel.self) private var app
  let dismissal: NeedDismissal

  var body: some View {
    HStack(spacing: Space.rowGap) {
      NeedIcon(dismissal: dismissal)

      VStack(alignment: .leading, spacing: Space.xxs) {
        Text("\(Text(dismissal.lead).fontWeight(.semibold)) \(dismissal.title)")
          .font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
        Text([dismissal.reference, dismissal.shownStatus()].compactMap { $0 }.joined(separator: " · "))
          .font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: Space.xs)

      Button("Restore") { app.restoreNeed(dismissal.key) }.buttonStyle(BoardButtonStyle(small: true))
    }
    .listRowSurface()
    .itemActions {
      Button("Restore", systemImage: "arrow.uturn.backward") { app.restoreNeed(dismissal.key) }
    }
  }
}

struct RunningActions: View {
  @Environment(AppModel.self) private var app
  let item: Ticket

  var body: some View {
    Button("Open", systemImage: "arrow.up.forward.app") { app.showConversation(item.key) }
    Divider()
    Button("Stop", systemImage: "stop.circle", role: .destructive) { app.stop(item.key) }
  }
}

extension View {
  fileprivate func opens(_ open: @escaping () -> Void) -> some View {
    onTapGesture(perform: open).accessibilityAddTraits(.isButton).accessibilityAction(.default, open)
  }
}
