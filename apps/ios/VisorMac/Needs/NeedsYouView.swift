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
      if !app.live.needsLoaded, app.live.needsProblem == nil {
        Section {
          NeedsHeading(title: NeedGroups.all[0].title, count: nil).headingRow()

          ForEach(Array(GhostSamples.needs.enumerated()), id: \.offset) { index, row in
            NeedPageRow(row: row).ghostRow(index, label: "Loading what needs you")
              .sectionCardRow(first: index == 0, last: index == GhostSamples.needs.count - 1)
              .selectionDisabled()
          }
        }
      }

      ForEach(NeedGroups.all, id: \.title) { group in
        let shown = rows.filter { group.kinds.contains($0.need) }

        if !shown.isEmpty {
          Section {
            NeedsHeading(title: group.title, count: shown.count).headingRow()

            ForEach(shown) { row in
              NeedPageRow(row: row, chosen: cursor == .need(row.id))
                .opens {
                  cursor = .need(row.id)
                  app.openNeed(row)
                }
                .sectionCardRow(first: row.id == shown.first?.id, last: row.id == shown.last?.id)
                .tag(Cursor.need(row.id))
            }
          }
        }
      }

      if !running.isEmpty {
        Section {
          NeedsHeading(title: "Running", count: running.count).headingRow()

          ForEach(running) { item in
            RunningRow(item: item, chosen: cursor == .running(item.key))
              .opens {
                cursor = .running(item.key)
                app.show([.conversation(item.key)])
              }
              .sectionCardRow(first: item.key == running.first?.key, last: item.key == running.last?.key)
              .tag(Cursor.running(item.key))
          }
        }
      }

      if !dismissed.isEmpty {
        Section {
          Button {
            DeskMotion.panel { showsDismissed.toggle() }
          } label: {
            HStack(spacing: Space.xs) {
              Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
                .rotationEffect(.degrees(showsDismissed ? 90 : 0))
                .padding(.top, Space.xl)
              NeedsHeading(title: "Dismissed", count: dismissed.count)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .foregroundStyle(Palette.muted)
          .accessibilityAddTraits(showsDismissed ? .isSelected : [])
          .headingRow()

          if showsDismissed {
            ForEach(dismissed) { dismissal in
              DismissedRow(dismissal: dismissal)
                .sectionCardRow(first: dismissal.id == dismissed.first?.id, last: dismissal.id == dismissed.last?.id)
                .selectionDisabled()
            }

            Text("Restore one to show it in Needs you again.").font(.system(size: 12)).foregroundStyle(Palette.dim)
              .listRowSeparator(.hidden)
              .selectionDisabled()
          }
        }
      }
    }
    .listPage()
    .desktopPageWidth()
    .onKeyPress(.return) {
      switch cursor {
      case .need(let id):
        guard let row = rows.first(where: { $0.id == id }) else { return .ignored }

        app.openNeed(row)
      case .running(let key): app.show([.conversation(key)])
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

extension View {
  fileprivate func headingRow() -> some View {
    listRowInsets(EdgeInsets())
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
      .selectionDisabled()
  }
}

private struct NeedsHeading: View {
  let title: String
  let count: Int?

  var body: some View {
    HStack(spacing: Space.xs) {
      Text(title).sectionLabel()
      if let count { Text("\(count)").font(.system(size: 12)).monospacedDigit().foregroundStyle(Palette.dim) }
    }
    .padding(.horizontal, Space.rowX)
    .padding(.top, Space.xl)
    .padding(.bottom, Space.xs)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

private struct NeedPageRow: View {
  static let inset = Space.rowX + 20 + Space.rowGap

  @Environment(AppModel.self) private var app
  let row: NeedRow
  // oxlint-disable-next-line visor/comments -- a row background hides SwiftUI List selection
  /// The keyboard's row, which the card's fill would hide from the List's own selection.
  var chosen = false
  @State private var hovering = false

  var body: some View {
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

      HStack(spacing: Space.xs) {
        ForEach(row.quickReplies, id: \.id) { reply in
          Button(reply.label) { app.act(reply, on: row) }.buttonStyle(BoardButtonStyle())
        }

        if let primary = row.shownPrimary {
          Button(primary.label) { app.act(primary, on: row) }.buttonStyle(BoardButtonStyle(prominent: true))
        } else if row.quickReplies.isEmpty, row.link != nil {
          Button(row.conversation == nil ? "Open" : "Reply") { app.openNeed(row) }.buttonStyle(BoardButtonStyle())
        }

        quiet(NeedRow.Action.snooze, symbol: "alarm")
        quiet(NeedRow.Action.dismiss, symbol: "eye.slash")
      }
      .fixedSize()
    }
    .needsRow(chosen: chosen)
    .onHover { hovering = $0 }
    .needMenu(row)
    .accessibilityElement(children: .contain)
  }

  @ViewBuilder private func quiet(_ id: String, symbol: String) -> some View {
    if let action = row.action(id) {
      Button(action.label, systemImage: symbol) { app.act(action, on: row) }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(hovering ? Palette.text : Palette.muted)
        .frame(width: 32, height: 32)
        .controlGlass(in: .circle)
        .contentShape(.circle)
        .help(action.label)
    }
  }
}

private struct RunningRow: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  var chosen = false

  var body: some View {
    HStack(spacing: Space.rowGap) {
      LoadingRing(size: .small).frame(width: 20)
      Text(item.summary).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: Space.xs)
      Text(item.statusLine).font(.system(size: 12)).foregroundStyle(Palette.accent).lineLimit(1)
    }
    .needsRow(chosen: chosen)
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

      Button("Restore") { app.restoreNeed(dismissal.key) }.buttonStyle(BoardButtonStyle())
    }
    .needsRow()
    .itemActions {
      Button("Restore", systemImage: "arrow.uturn.backward") { app.restoreNeed(dismissal.key) }
    }
  }
}

struct RunningActions: View {
  @Environment(AppModel.self) private var app
  let item: Ticket

  var body: some View {
    Button("Open", systemImage: "arrow.up.forward.app") { app.show([.conversation(item.key)]) }
    Divider()
    Button("Stop", systemImage: "stop.circle", role: .destructive) { app.stop(item.key) }
  }
}

extension View {
  fileprivate func needsRow(chosen: Bool = false) -> some View {
    listRowSurface().rowHighlight(chosen: chosen)
  }

  fileprivate func opens(_ open: @escaping () -> Void) -> some View {
    onTapGesture(perform: open).accessibilityAddTraits(.isButton).accessibilityAction(.default, open)
  }
}
