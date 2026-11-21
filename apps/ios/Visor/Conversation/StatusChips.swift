import SwiftUI
import VisorKit

/// A model provider's mark, as the web draws it, or a chip for one without a mark.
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

/// How full something is, as a ring filling clockwise from the top over the border's track.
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

/// A ring with its number inside, for a toolbar button, like Home's usage.
struct RingBadge: View {
  let percent: Double
  let color: Color

  var body: some View {
    Ring(percent: percent, color: color)
      .overlay {
        Text("\(Int(percent.rounded()))").font(.system(size: 11, weight: .bold, design: .rounded)).foregroundStyle(
          Palette.text)
      }
      .frame(width: 28, height: 28)
  }
}

/// How full something is, as a ring with its percent, in the status line's colors.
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

  static func context(_ percent: Double?) -> Color {
    guard let percent else { return Palette.text }

    return percent > 85 ? Palette.red : percent > 65 ? Palette.yellow : Palette.accent
  }

  static func usage(_ percent: Double?) -> Color {
    guard let percent else { return Palette.text }

    return percent > 75 ? Palette.red : percent > 50 ? Palette.yellow : Palette.accent
  }
}

/// The conversation's chips above the composer: the model with its mark, thinking, and the
/// context and usage rings, each opening its sheet.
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
        RingChip(percent: agent.contextPercent, color: RingChip.context(agent.contextPercent))
      }
      .accessibilityLabel(agent.contextPercent.map { "Context \(Int($0))% used" } ?? "Context unknown")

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

/// A model as a chip: its provider's mark, its short name and, when it thinks, how hard.
struct ModelChipLabel: View {
  let model: ModelOption?
  let thinking: ThinkingLevel

  var body: some View {
    HStack(spacing: 6) {
      if let model {
        ProviderMark(provider: model.provider, size: 13)
        Text(model.shortName).font(.mono(12)).foregroundStyle(Palette.muted)
      } else {
        Text("Model").font(.mono(12)).foregroundStyle(Palette.muted)
      }

      if thinking != .off { Text(thinking.rawValue).font(.mono(12)).foregroundStyle(Palette.purple) }
    }
    .padding(.horizontal, 10)
    .frame(minHeight: 30)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }
}

/// Every model the pickers offer, by provider, with thinking and fast mode for the one in use.
struct ModelPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let current: ModelOption?
  let thinking: ThinkingLevel
  /// Fast mode as it stands, or nil where there's no switch for it, like a new chat.
  var fast: Bool?
  let pickModel: (ModelOption) -> Void
  let pickThinking: (ThinkingLevel) -> Void
  var pickFast: (Bool) -> Void = { _ in }

  var body: some View {
    NavigationStack {
      List {
        if let levels = current?.thinkingLevels, levels.count > 1 {
          Section("Thinking") {
            Picker("Thinking", selection: Binding(get: { thinking }, set: pickThinking)) {
              ForEach(levels, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
          }
        }

        if let fast, current?.fast == true {
          Section {
            Toggle("Fast mode", isOn: Binding(get: { fast }, set: pickFast))
          } footer: {
            Text("Quicker answers for about twice the usage.")
          }
          .listRowBackground(Palette.panel)
        }

        if app.models.isEmpty { unavailable }

        ForEach(groups, id: \.provider) { group in
          Section {
            ForEach(group.models) { option in
              Button {
                pickModel(option)
                dismiss()
              } label: {
                HStack(spacing: 12) {
                  ProviderMark(provider: option.provider, size: 18)
                  Text(option.name).foregroundStyle(Palette.text)
                  Spacer()
                  if option.id == current?.id && option.provider == current?.provider {
                    Image(systemName: "checkmark").foregroundStyle(Palette.accent)
                  }
                }
              }
            }
          } header: {
            Text(group.provider.capitalized)
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Model")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
    .task { if app.models.isEmpty { await app.loadModels() } }
  }

  // Visor didn't list its models: say why, with a way to ask again.
  private var unavailable: some View {
    Section {
      if app.loadingModels {
        ProgressView().frame(maxWidth: .infinity)
      } else {
        Text(app.modelsProblem ?? "Visor didn't list any models.").foregroundStyle(Palette.muted)
        Button("Try again") { Task { await app.loadModels() } }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private var groups: [(provider: String, models: [ModelOption])] {
    Dictionary(grouping: app.models, by: \.provider).map { ($0.key, $0.value) }.sorted { $0.provider < $1.provider }
  }
}

/// How full the context window is, what's filling it, and Compact to free it, as the web's context
/// ring shows it.
struct ContextSheet: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let agent: AgentStatus
  @State private var focus = ""
  @State private var burden: ContextBurden?
  @State private var measured = false
  @State private var unmeasured: String?

  var body: some View {
    NavigationStack {
      List {
        Section {
          VStack(alignment: .leading, spacing: 8) {
            HStack {
              Label("Used", systemImage: "gauge.with.dots.needle.50percent").foregroundStyle(Palette.muted)
              Spacer()
              Text(used).font(.mono(14, weight: .medium)).foregroundStyle(RingChip.context(agent.contextPercent))
            }

            if let percent = agent.contextPercent {
              ProgressView(value: percent, total: 100).tint(RingChip.context(percent))
            }
          }

          LabeledContent(agent.context?.estimated == true ? "Tokens, estimated" : "Tokens") {
            Text(agent.context?.tokens.map { Int($0).formatted() } ?? "Unavailable").font(.mono(14))
          }
          LabeledContent("Window size") {
            Text(agent.context?.window.map { "\(Int($0).formatted()) tokens" } ?? "Unavailable").font(.mono(14))
          }
        } footer: {
          if let reason = agent.context?.reason { Text(reason) }
        }
        .listRowBackground(Palette.panel)

        if let burden, burden.tokens > 0 {
          Section("What's using it") {
            BurdenBar(burden: burden).listRowInsets(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))

            ForEach(burden.parts) { part in BurdenPart(part: part, total: burden.tokens) }
          }
          .listRowBackground(Palette.panel)
        } else if let unmeasured {
          Section { Text("Couldn't measure what's in it: \(unmeasured)").foregroundStyle(Palette.dim) }
            .listRowBackground(Palette.panel)
        } else if !measured {
          Section { Text("Measuring what's in it…").foregroundStyle(Palette.dim) }.listRowBackground(Palette.panel)
        }

        Section {
          TextField("What to keep in mind (optional)", text: $focus, axis: .vertical)
          Button("Compact now") {
            model.compact(focus)
            dismiss()
          }
          .fontWeight(.semibold)
        } footer: {
          Text("Summarizes the conversation so far, so it has room to keep going.")
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Context")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .task {
        do {
          burden = try await model.client?.get(AppModel.path(model.key, "context-burden"), as: ContextBurden.self)
        } catch {
          unmeasured = error.localizedDescription
        }

        measured = true
      }
    }
    .presentationDetents([.medium, .large])
  }

  private var used: String {
    guard let tokens = agent.context?.tokens, let window = agent.context?.window, let percent = agent.contextPercent
    else { return "Unknown" }

    return "\(Self.short(tokens)) of \(Self.short(window)) · \(Int(percent.rounded()))%"
  }

  static func short(_ value: Double) -> String {
    value >= 1000 ? "\((value / 1000).formatted(.number.precision(.fractionLength(0...1))))k" : "\(Int(value))"
  }

  /// Each kind keeps its colour in the bar and beside its name, as on the web.
  static func tone(_ label: String) -> Color {
    switch label {
    case "Instructions": Palette.blue
    case "Tools": Palette.purple
    case "Conversation": Palette.accent
    default: Palette.muted
    }
  }

}

/// The context's share of each kind, side by side.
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

/// A kind of what's in the context, opening to its largest few sections.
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
          Text(ContextSheet.short(item.tokens)).font(.mono(13)).foregroundStyle(Palette.muted)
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
        Text("\(ContextSheet.short(part.tokens)) · \(Int((part.tokens / total * 100).rounded()))%")
          .font(.mono(13)).foregroundStyle(Palette.muted)
      }
    }
    .tint(Palette.dim)
  }
}

/// Account limits, each window with how much is used and when it resets: one provider's, or every
/// provider's from Home.
struct UsageSheet: View {
  @Environment(\.dismiss) private var dismiss
  let accounts: [ProviderUsage]

  init(usage: ProviderUsage?) {
    accounts = usage.map { [$0] } ?? []
  }

  init(all: [ProviderUsage]) {
    accounts = all.filter(\.answered)
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(Array(accounts.enumerated()), id: \.offset) { _, usage in
          if let limits = usage.account?.limits, !limits.isEmpty {
            section(usage, limits)
          }
        }

        if accounts.allSatisfy({ ($0.account?.limits ?? []).isEmpty }) {
          Text("Visor can't read this account's limits right now.").foregroundStyle(Palette.muted)
            .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Account limits")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
  }

  private func section(_ usage: ProviderUsage, _ limits: [ProviderUsage.Limit]) -> some View {
    Section {
      ForEach(limits) { limit in
        VStack(alignment: .leading, spacing: 6) {
          HStack {
            Text(limit.label)
            Spacer()
            Text(limit.percentage.map { "\(Int($0.rounded()))% used" } ?? "–")
              .font(.mono(13)).foregroundStyle(RingChip.usage(limit.percentage))
          }

          if let percentage = limit.percentage {
            ProgressView(value: min(percentage, 100), total: 100).tint(RingChip.usage(percentage))
          }

          if let reset = limit.resetLabel {
            Text("Resets \(reset)").font(.caption).foregroundStyle(Palette.dim)
          }
        }
        .padding(.vertical, 4)
      }
    } header: {
      HStack(spacing: 6) {
        if let provider = usage.providerId { ProviderMark(provider: provider, size: 13) }
        Text(usage.account?.label ?? usage.providerId?.capitalized ?? "Account")
      }
    }
    .listRowBackground(Palette.panel)
  }
}
