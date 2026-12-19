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
        Text(place).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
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

  private func chip(
    _ count: Int, one: String, many: String, symbol: String, @ViewBuilder items: () -> some View
  ) -> some View {
    Menu {
      items()
    } label: {
      HStack(spacing: 6) {
        Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.accent)
        Text(count, format: .number).font(.system(size: 13, weight: .semibold)).monospacedDigit()
        Text(count == 1 ? one : many).font(.system(size: 13))
      }
      .foregroundStyle(Palette.text)
      .boardChip()
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .menuIndicator(.hidden)
    .disabled(count == 0)
    .fixedSize()
  }
}
