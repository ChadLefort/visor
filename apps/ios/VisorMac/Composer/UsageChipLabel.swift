import SwiftUI
import VisorKit

extension EnvironmentValues {
  @Entry var composerChipsNarrow = false
}

struct UsageChipLabel: View {
  let usage: ProviderUsage
  var open = false
  @Environment(\.composerChipsNarrow) private var narrow

  static func shows(_ usage: ProviderUsage) -> Bool { true }

  var body: some View {
    let shown = narrow ? usage.narrowMeter.map { [$0] } ?? [] : usage.meters ?? []

    HStack(spacing: 10) {
      if shown.isEmpty {
        HStack(spacing: 6) {
          Image(systemName: "calendar").font(ChatFont.caption)
          Text(usage.summary).font(ChatFont.chipName)
        }
        .foregroundStyle(Palette.muted)
      }

      ForEach(Array(shown.enumerated()), id: \.offset) { _, meter in
        HStack(spacing: 5) {
          Image(systemName: meter.window.symbol).font(ChatFont.caption)
          Text("\(Int(meter.percentage.rounded()))%").font(ChatFont.chipName).monospacedDigit()
        }
        .foregroundStyle(usage.isStale ? Palette.muted : RingChip.usage(meter.percentage))
      }

      ChipChevron()
    }
    .chip(open: open)
  }
}

struct NewChatUsageChip: View {
  @Environment(AppModel.self) private var app
  let model: ModelReference?
  @State private var open = false

  private var agent: Cached<ChatAgent>? { app.client.map { app.queries(for: $0)[ChatAgentService.agent(for: model)] } }

  var body: some View {
    Group {
      if let usage = agent?.value?.usage {
        Button {
          open = true
        } label: {
          UsageChipLabel(usage: usage, open: open)
        }
        .accessibilityLabel(usage.spoken)
        .help("How much of the account's limits is used")
        .chipPopover(isPresented: $open) { UsageSheet(usage: usage).failureAlert() }
      }
    }
    .task(id: "\(app.client?.server.origin.absoluteString ?? "") \(model?.rawValue ?? "")") { await agent?.watch() }
  }
}
