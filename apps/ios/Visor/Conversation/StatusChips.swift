import SwiftUI
import VisorKit

struct ProviderMark: View {
  let provider: String
  var size: CGFloat = 14

  var body: some View {
    if let image = ProviderMarkRule.image(for: provider) {
      Image(image).resizable().scaledToFit().frame(width: size, height: size).foregroundStyle(Palette.text)
    } else {
      Image(systemName: "cpu").font(.system(size: size * 0.85)).foregroundStyle(Palette.muted)
    }
  }
}

struct Ring: View {
  let percent: Double?
  let color: Color

  var body: some View {
    ZStack {
      Circle().stroke(Palette.border, lineWidth: 2.5)

      if let percent {
        Circle()
          .trim(from: 0, to: min(percent, 100) / 100)
          .stroke(color, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
    }
  }
}

struct RingChip: View {
  let percent: Double?
  let color: Color

  var body: some View {
    HStack(spacing: 5) {
      Ring(percent: percent, color: color).frame(width: 15, height: 15)

      Text(percent.map { "\(Int($0.rounded()))%" } ?? "n/a").font(.mono(12)).foregroundStyle(color)
    }
    .padding(.horizontal, 9)
    .frame(minHeight: 30)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }

  static func context(_ percent: Double?) -> Color { color(percent, .context) }

  static func usage(_ percent: Double?) -> Color { color(percent, .usage) }

  private static func color(_ percent: Double?, _ levels: FullnessLevels) -> Color {
    guard let percent else { return Palette.text }

    return percent > levels.near ? Palette.red : percent > levels.warn ? Palette.yellow : Palette.accent
  }
}

struct StatusChips: View {
  @Environment(ConversationModel.self) private var model
  let agent: AgentStatus
  @State private var sheet: Sheet?

  enum Sheet: String, Identifiable {
    case model, context, usage

    var id: String { rawValue }
  }

  var body: some View {
    ComposerChips {
      Button {
        sheet = .model
      } label: {
        ModelChipLabel(model: agent.model, thinking: agent.thinkingLevel)
      }
      .accessibilityLabel("Model \(agent.model.name), thinking \(agent.thinkingLevel.rawValue)")

      Button {
        sheet = .context
      } label: {
        RingChip(percent: agent.context?.percent, color: RingChip.context(agent.context?.percent))
      }
      .accessibilityLabel(agent.context?.percent.map { "Context \(Int($0))% used" } ?? "Context unknown")

      if let usage = agent.providerUsage, usage.available {
        let percent = usage.primary?.percentage

        Button {
          sheet = .usage
        } label: {
          RingChip(percent: percent, color: RingChip.usage(percent))
        }
        .accessibilityLabel(percent.map { "Usage \(Int($0))%" } ?? "Usage unavailable")
      }
    }
    .sheet(item: $sheet) { which in
      Group {
        switch which {
        case .model:
          ModelPickerSheet(current: agent.model, thinking: agent.thinkingLevel, fast: agent.fast) {
            model.choose(model: $0)
          } pickThinking: {
            model.choose(thinking: $0)
          } pickFast: {
            model.choose(fast: $0)
          }
        case .context: ContextSheet(agent: agent)
        case .usage: UsageSheet(usage: agent.providerUsage)
        }
      }
      .failureAlert()
    }
  }
}

struct ModelChipLabel: View {
  let model: (provider: String, name: String)?
  let thinking: String?

  init(model: ModelOption?, thinking: ThinkingLevel) {
    self.init(model: model.map { ($0.provider, $0.shortName) }, thinking: thinking.rawValue)
  }

  init(model: (provider: String, name: String)?, thinking: String?) {
    self.model = model
    self.thinking = thinking
  }

  var body: some View {
    HStack(spacing: 6) {
      if let model {
        ProviderMark(provider: model.provider, size: 13)
        Text(model.name).font(.mono(12)).foregroundStyle(Palette.muted)
      } else {
        Text("Model").font(.mono(12)).foregroundStyle(Palette.muted)
      }

      if let thinking, thinking != ThinkingLevel.off.rawValue {
        Text(thinking).font(.mono(12)).foregroundStyle(Palette.purple)
      }
    }
    .chip()
  }
}

struct ContextSheet: View {
  @Environment(ConversationModel.self) private var model
  let agent: AgentStatus
  @State private var burden: Resource<ContextBurden>

  init(agent: AgentStatus, burden: Resource<ContextBurden> = Resource()) {
    self.agent = agent
    _burden = State(initialValue: burden)
  }

  var body: some View {
    ContextUsageSheet(
      context: agent.context, compactFooter: "Summarizes the conversation so far, so it has room to keep going.",
      onCompact: { model.compact($0) }
    ) {
      if let burden = burden.value, burden.tokens > 0 {
        Section("What's using it") {
          BurdenBar(burden: burden).listRowInsets(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))

          ForEach(burden.parts) { part in BurdenPart(part: part, total: burden.tokens) }
        }
        .listRowBackground(Palette.panel)
      } else if let problem = burden.problem {
        Section { Text("Couldn't measure what's in it: \(problem)").foregroundStyle(Palette.dim) }
          .listRowBackground(Palette.panel)
      } else if burden.loading {
        Section { Text("Measuring what's in it…").foregroundStyle(Palette.dim) }.listRowBackground(Palette.panel)
      }
    }
    .task {
      await burden.load(model.client) { [key = model.key] in try await $0.contextBurden(key) }
    }
  }

  static func tone(_ label: String) -> Color { PaletteKeys.burden(label).map(Palette.named) ?? Palette.muted }
}

struct ContextUsageSheet<Burden: View>: View {
  @Environment(\.dismiss) private var dismiss
  let context: AgentStatus.Context?
  let compactFooter: String
  let onCompact: (String) -> Void
  @ViewBuilder let burden: Burden
  @State private var focus = ""

  var body: some View {
    NavigationStack {
      List {
        Section {
          VStack(alignment: .leading, spacing: 8) {
            HStack {
              Label("Used", systemImage: "gauge.with.dots.needle.50percent").foregroundStyle(Palette.muted)
              Spacer()
              Text(used).font(.mono(14, weight: .medium)).foregroundStyle(RingChip.context(context?.percent))
            }

            if let percent = context?.percent {
              ProgressView(value: percent, total: 100).tint(RingChip.context(percent))
            }
          }

          LabeledContent(context?.estimated == true ? "Tokens, estimated" : "Tokens") {
            Text(context?.tokens.map { Int($0).formatted() } ?? "Unavailable").font(.mono(14))
          }
          LabeledContent("Window size") {
            Text(context?.window.map { "\(Int($0).formatted()) tokens" } ?? "Unavailable").font(.mono(14))
          }
        } footer: {
          if let reason = context?.reason { Text(reason) }
        }
        .listRowBackground(Palette.panel)

        burden

        Section {
          TextField("What to keep in mind (optional)", text: $focus, axis: .vertical)
          Button("Compact now") {
            onCompact(focus)
            dismiss()
          }
          .fontWeight(.semibold)
        } footer: {
          Text(compactFooter)
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Context")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
  }

  private var used: String {
    guard let tokens = context?.tokens, let window = context?.window, let percent = context?.percent
    else { return "Unknown" }

    return
      "\(UsageLabels.tokens(tokens)) of \(UsageLabels.tokens(window)) · \(Int(percent.rounded()))%"
  }
}

private struct BurdenBar: View {
  let burden: ContextBurden

  var body: some View {
    GeometryReader { geometry in
      HStack(spacing: 2) {
        ForEach(burden.parts) { part in
          ContextSheet.tone(part.label)
            .frame(width: max(2, geometry.size.width * part.tokens / burden.tokens - 2))
        }
      }
    }
    .frame(height: 10)
    .clipShape(.capsule)
  }
}

private struct BurdenPart: View {
  let part: ContextBurden.Part
  let total: Double
  @State private var all = false

  private static let shown = 8

  var body: some View {
    DisclosureGroup {
      ForEach(Array((all ? part.items : Array(part.items.prefix(Self.shown))).enumerated()), id: \.offset) { _, item in
        HStack {
          Text(item.label).font(.subheadline).foregroundStyle(Palette.text).lineLimit(1)
          Spacer()
          Text(UsageLabels.tokens(item.tokens)).font(.mono(13)).foregroundStyle(Palette.muted)
        }
      }

      if part.items.count > Self.shown {
        Button(all ? "Show fewer" : "\(part.items.count - Self.shown) more") { withAnimation { all.toggle() } }
          .font(.subheadline)
      }
    } label: {
      HStack(spacing: 10) {
        RoundedRectangle(cornerRadius: 3).fill(ContextSheet.tone(part.label)).frame(width: 12, height: 12)
        Text(part.label).foregroundStyle(Palette.text)
        Spacer()
        Text("\(UsageLabels.tokens(part.tokens)) · \(Int((part.tokens / total * 100).rounded()))%")
          .font(.mono(13)).foregroundStyle(Palette.muted)
      }
    }
    .tint(Palette.dim)
  }
}
