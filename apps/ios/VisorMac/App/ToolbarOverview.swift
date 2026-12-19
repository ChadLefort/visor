import SwiftUI
import VisorKit

struct ToolbarOverview: View {
  @Environment(AppModel.self) private var app
  let place: String?

  var body: some View {
    let running = app.dashboard?.running ?? []
    let needs = app.live.needs.rows

    HStack(spacing: Space.xs) {
      if let place {
        Text(place).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text)
          .padding(.trailing, Space.xs)
      }

      chip(running.count, one: "active run", many: "active runs", symbol: "waveform.path.ecg") {
        ForEach(running) { ticket in
          Button(ticket.summary) { app.showConversation(ticket.key) }
        }
      }

      chip(needs.count, one: "need you", many: "need you", symbol: "checkmark.shield") {
        ForEach(needs) { need in
          Button(need.title) { app.showNeed(need) }
        }
      }
    }
    .padding(.leading, Space.xs)
  }

  @ViewBuilder
  private func chip(
    _ count: Int, one: String, many: String, symbol: String, @ViewBuilder items: () -> some View
  ) -> some View {
    let label = HStack(spacing: 6) {
      Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.accent)
      Text(count, format: .number).font(.mono(14)).foregroundStyle(Palette.text)
      Text(count == 1 ? one : many).font(.system(size: 14)).foregroundStyle(Palette.muted)
    }
    .boardChip()

    if count == 0 {
      label.accessibilityElement(children: .combine)
    } else {
      Menu {
        items()
      } label: {
        label
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
      .fixedSize()
    }
  }
}
