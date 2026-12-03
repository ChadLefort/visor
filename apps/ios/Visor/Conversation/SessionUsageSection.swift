import SwiftUI
import VisorKit

struct SessionUsageSection: View {
  let usage: SessionUsage

  var body: some View {
    Section {
      if let cost = usage.costLabel { LabeledContent("Cost") { value(cost) } }

      if let hits = usage.cacheHitPercent { LabeledContent("Cache hits") { value("\(Int(hits))%") } }

      tokens("Input", usage.input)
      tokens("Output", usage.output)

      if let reasoning = usage.reasoning { tokens("Thinking", reasoning) }

      tokens("Cache read", usage.cacheRead)
      tokens("Cache write", usage.cacheWrite)

      if usage.models.count > 1 {
        ForEach(usage.models) { model in
          HStack(spacing: 8) {
            ProviderMark(provider: model.provider, size: 13)
            Text(model.modelId).foregroundStyle(Palette.text).lineLimit(1)
            Spacer()
            value([SessionUsage.tokens(model.tokens), model.costLabel].compactMap(\.self).joined(separator: " · "))
          }
        }
      }
    } header: {
      Text("Session")
    } footer: {
      Text("Cost is at API prices, even on a subscription.")
    }
    .listRowBackground(Palette.panel)
  }

  private func tokens(_ label: String, _ count: Double) -> some View {
    LabeledContent(label) { value(SessionUsage.tokens(count)) }
  }

  private func value(_ text: String) -> some View {
    Text(text).font(.mono(14)).foregroundStyle(Palette.text)
  }
}
