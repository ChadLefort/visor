import SwiftUI
import VisorKit

struct UsageStrip: View {
  let usage: SessionUsage
  let context: AgentStatus.Context?
  let misses: CacheMisses?
  @AppStorage("details.usage.open") private var open = false

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      DeskDivider()

      Button {
        DeskMotion.panel { open.toggle() }
      } label: {
        summary.contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Session usage")
      .accessibilityValue(open ? "Expanded" : "Collapsed")

      if open {
        ScrollView { rows.padding(.bottom, Space.xs) }
          .scrollBounceBehavior(.basedOnSize)
          .scrollIndicators(.never)
          .frame(maxHeight: 260)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .font(.desk(.body))
  }

  private var summary: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        stat("Cost", usage.costLabel).help("At API prices")

        if let percent = context?.percent { stat("Context", "\(Int(percent.rounded()))%") }

        if let hits = usage.cacheHitPercent { stat("Cached", "\(Int(hits.rounded()))%").help("Of what was sent") }

        Image(systemName: open ? "chevron.down" : "chevron.up")
          .font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
      }

      if let percent = context?.percent {
        SegmentedBar(fraction: percent / 100, tint: RingChip.context(percent)).accessibilityLabel("Context used")
      }
    }
    .padding(.vertical, Space.sm)
  }

  private var rows: some View {
    VStack(spacing: 0) {
      if let tokens = context?.tokens {
        row(
          "Context",
          [UsageLabels.tokens(tokens), context?.window.map { "of \(UsageLabels.tokens($0))" }].compactMap(\.self)
            .joined(separator: " "))
      }

      row("Input", UsageLabels.tokens(usage.input))
      row("Output", UsageLabels.tokens(usage.output))

      if let reasoning = usage.reasoning { row("Thinking", UsageLabels.tokens(reasoning)) }

      row("Cache read", UsageLabels.tokens(usage.cacheRead))
      row("Cache write", UsageLabels.tokens(usage.cacheWrite))

      if let misses, usage.cacheRead > 0 {
        row("Cache misses", misses.count == 0 ? "0" : "\(misses.count) · \(misses.costLabel)")
          .help("Replies that sent most of the prompt again, and what they cost")
      }

      if usage.models.count > 1 {
        ForEach(usage.models) { model in
          HStack(spacing: Space.xs) {
            ProviderMark(provider: model.provider, size: 13)
            row(model.modelId, "\(UsageLabels.tokens(model.tokens)) · \(model.costLabel)")
          }
        }
      }
    }
  }

  private func stat(_ label: String, _ amount: String) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(label).font(.desk(.caption)).foregroundStyle(Palette.dim)
      Text(amount).font(.desk(.row, weight: .semibold)).monospacedDigit().foregroundStyle(Palette.text)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }

  private func row(_ label: String, _ amount: String) -> some View {
    HStack(spacing: Space.xs) {
      Text(label).foregroundStyle(Palette.muted).truncationMode(.middle)
      Spacer(minLength: Space.xs)
      Text(amount).font(.mono(.caption)).foregroundStyle(Palette.text)
    }
    .lineLimit(1)
    .frame(minHeight: 26)
    .accessibilityElement(children: .combine)
  }
}
