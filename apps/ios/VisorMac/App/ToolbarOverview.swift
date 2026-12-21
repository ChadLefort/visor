import SwiftUI
import VisorKit

struct ToolbarOverview: View {
  @Environment(AppModel.self) private var app
  let place: String?
  @Environment(\.toolbarNarrow) private var narrow
  @State private var needsOpen = false

  var body: some View {
    let running = app.dashboard?.running ?? []
    let needs = app.live.needs.rows

    HStack(spacing: Space.xs) {
      runningChip(running)
      needsChip(needs)
    }
    .padding(.leading, place == nil ? Space.lg : 0)
  }

  @ViewBuilder
  private func runningChip(_ running: [Ticket]) -> some View {
    let label = chipLabel(running.count, one: "active run", many: "active runs", symbol: "waveform.path.ecg")

    if running.isEmpty {
      label.accessibilityElement(children: .combine)
    } else {
      Menu {
        ForEach(running) { ticket in
          Button(ticket.summary) { app.showConversation(ticket.key) }
        }
      } label: {
        label
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
      .fixedSize()
    }
  }

  @ViewBuilder
  private func needsChip(_ needs: [NeedRow]) -> some View {
    let label = chipLabel(needs.count, one: "need you", many: "need you", symbol: "checkmark.shield", open: needsOpen)

    if needs.isEmpty {
      label.accessibilityElement(children: .combine)
    } else {
      Button {
        needsOpen.toggle()
      } label: {
        label
      }
      .buttonStyle(.plain)
      .fixedSize()
      .anchoredPopover(isPresented: $needsOpen, arrowEdge: .bottom) {
        NeedsPopover(rows: needs) { needsOpen = false }
      }
      #if DEBUG
        .showsForCapture("needs-menu", ready: !needs.isEmpty) { needsOpen = true }
      #endif
    }
  }

  private func chipLabel(_ count: Int, one: String, many: String, symbol: String, open: Bool = false) -> some View {
    HStack(spacing: 6) {
      Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.accent)
      Text(count, format: .number).font(.mono(14)).foregroundStyle(Palette.text)

      if !narrow { Text(count == 1 ? one : many).font(.system(size: 14)).foregroundStyle(Palette.muted) }
    }
    .boardChip(open: open)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(count) \(count == 1 ? one : many)")
  }
}

extension EnvironmentValues {
  // oxlint-disable-next-line visor/comments -- the web's page-columns breakpoint, carried in the contract
  /// The page column is narrower than the web's single-column breakpoint, so toolbar chips drop their words.
  @Entry var toolbarNarrow = false
}
