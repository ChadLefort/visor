import SwiftUI
import VisorKit

struct ModelPopover: View {
  @Environment(AppModel.self) private var app
  var title = "Model"
  let current: ModelOption?
  var fast: Bool?
  let pick: (ModelOption) -> Void
  var pickFast: (Bool) -> Void = { _ in }
  var unset: ModelUnset?
  @State private var keyed: String?

  var body: some View {
    let groups = groups

    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading(title, note: groups.filter { $0.title != "Favorites" }.map(\.title).joined(separator: " · "))

      if let unset {
        PopoverRow(unset.name, detail: unset.detail, selected: unset.chosen, highlighted: keyed == "") {
          unset.pick()
        } lead: {
          Image(systemName: "sparkles").foregroundStyle(Palette.accent)
        }
        PopoverSeparator()
      }

      if app.catalog.models.isEmpty, app.catalog.loading {
        ForEach(0..<4, id: \.self) { index in
          PopoverRow(String(GhostSamples.line(index + 2).prefix(16)), detail: "Anthropic") {
          } lead: {
            Circle().fill(Palette.border).frame(width: 15, height: 15)
          }
          .ghostRow(index, label: "Loading models")
        }
      } else if app.catalog.models.isEmpty {
        PopoverNote(app.catalog.problem ?? "Visor didn't list any models.")
        PopoverRow("Try again") { Task { await app.catalog.load() } }
      }

      ForEach(Array(groups.enumerated()), id: \.element.title) { index, group in
        if index > 0 { PopoverSeparator() }

        ForEach(group.models) { option in row(option) }
      }

      if let fast, current?.fast == true {
        PopoverSeparator()
        PopoverRow("Fast mode", detail: "Quicker answers for about twice the usage", selected: fast) {
          pickFast(!fast)
        } lead: {
          Image(systemName: "hare").foregroundStyle(Palette.muted)
        }
      }
    }
    .popoverKeys((unset == nil ? [] : [""]) + groups.flatMap(\.models).map(\.reference), highlighted: $keyed) {
      reference in
      if reference.isEmpty { unset?.pick() }
      if let option = app.catalog.models.first(where: { $0.reference == reference }) { pick(option) }
    }
    .onAppear { keyed = current?.reference ?? (unset?.chosen == true ? "" : nil) }
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
  }

  private func row(_ option: ModelOption) -> some View {
    let starred = app.catalog.favorites.contains(ModelReference(option))

    return PopoverRow(
      option.name, detail: option.provider.capitalized, selected: option.reference == current?.reference,
      highlighted: option.reference == keyed
    ) {
      pick(option)
    } lead: {
      ProviderMark(provider: option.provider, size: 15)
    }
    .contextMenu {
      Button(starred ? "Unstar" : "Star", systemImage: starred ? "star.slash" : "star") {
        Task {
          _ = await app.attempt("Couldn't change your favorite models") { _ in
            try await app.catalog.star(option, !starred)
          }
        }
      }
    }
  }

  private var groups: [(title: String, models: [ModelOption])] {
    let favorites = app.catalog.models.filter { app.catalog.favorites.contains(ModelReference($0)) }
    let rest = app.catalog.models.filter { !app.catalog.favorites.contains(ModelReference($0)) }
    let providers = Dictionary(grouping: rest, by: \.provider).map { (title: $0.key.capitalized, models: $0.value) }
      .sorted { $0.title < $1.title }

    return (favorites.isEmpty ? [] : [(title: "Favorites", models: favorites)]) + providers
  }
}

struct ModelUnset {
  let name: String
  let detail: String?
  let chosen: Bool
  let pick: () -> Void
}

struct ContextPopover: View {
  @Environment(ConversationModel.self) private var model
  let agent: AgentStatus
  @State private var burden = Resource<ContextBurden>()
  @State private var focus = ""
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    let context = agent.context
    let percent = context?.percent

    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Context", note: size(context))
      PopoverMeter(
        label: context?.estimated == true ? "Used, estimated" : "Used",
        value: percent.map { "\(Int($0.rounded()))%" } ?? "Unknown", fraction: (percent ?? 0) / 100,
        tint: RingChip.context(percent))

      if let burden = burden.value, burden.tokens > 0 {
        shares(burden).padding(.horizontal, Space.sm).padding(.bottom, Space.xs)

        ForEach(burden.parts) { part in
          PopoverRow(part.label) {
          } lead: {
            RoundedRectangle(cornerRadius: 3).fill(ContextSheet.tone(part.label)).frame(width: 10, height: 10)
          } trailing: {
            Text("\(UsageLabels.tokens(part.tokens)) · \(Int((part.tokens / burden.tokens * 100).rounded()))%")
              .font(.mono(12.5))
              .foregroundStyle(Palette.muted)
          }
          .allowsHitTesting(false)
        }
      } else if let problem = burden.problem {
        PopoverNote("Couldn't measure what's in it: \(problem)")
      } else if burden.loading {
        ForEach(0..<3, id: \.self) { index in
          PopoverRow(String(GhostSamples.line(index).prefix(14))) {
          } lead: {
            RoundedRectangle(cornerRadius: 3).fill(Palette.border).frame(width: 10, height: 10)
          } trailing: {
            Text("12k · 30%").font(.mono(12.5))
          }
          .ghostRow(index, label: "Measuring what's in it")
        }
      }

      PopoverNote(
        context?.reason ?? "The provider's count from the latest reply, plus an estimate of what came after it.")

      PopoverSeparator()

      TextField("What to keep in mind (optional)", text: $focus, axis: .vertical)
        .textFieldStyle(.plain)
        .font(.system(size: 13.5))
        .lineLimit(1...4)
        .padding(.horizontal, Space.sm)
        .padding(.vertical, 10)
        .background(Palette.text.opacity(0.05), in: .rect(cornerRadius: Space.rowRadius))
        .padding(.horizontal, Space.xxs)
        .padding(.vertical, Space.xxs)

      PopoverRow("Compact now") {
        model.compact(focus)
        dismiss()
      } lead: {
        Image(systemName: "arrow.down.right.and.arrow.up.left").foregroundStyle(Palette.accent)
      }

      PopoverNote("Summarizes the conversation so far, so it has room to keep going.")
    }
    .task { await burden.load(model.client) { [key = model.key] in try await $0.contextBurden(key) } }
  }

  private func size(_ context: AgentStatus.Context?) -> String? {
    guard let tokens = context?.tokens, let window = context?.window else { return nil }

    return "\(UsageLabels.tokens(tokens)) of \(UsageLabels.tokens(window))"
  }

  private func shares(_ burden: ContextBurden) -> some View {
    GeometryReader { bar in
      HStack(spacing: 3) {
        ForEach(burden.parts) { part in
          Capsule()
            .fill(ContextSheet.tone(part.label))
            .frame(width: max(3, bar.size.width * part.tokens / burden.tokens - 3))
        }
      }
    }
    .frame(height: 6)
    .accessibilityHidden(true)
  }
}

extension View {
  func modelPopover(
    isPresented: Binding<Bool>, current: ModelOption?, thinking: ThinkingLevel, fast: Bool? = nil,
    pick: @escaping (ModelOption) -> Void, pickThinking: @escaping (ThinkingLevel) -> Void,
    pickFast: @escaping (Bool) -> Void = { _ in }
  ) -> some View {
    chipPopover(isPresented: isPresented) {
      ModelPopover(
        current: current, fast: fast,
        pick: {
          pick($0)
          isPresented.wrappedValue = false
        }, pickFast: pickFast
      )
    }
  }

  func contextPopover(isPresented: Binding<Bool>, agent: AgentStatus) -> some View {
    chipPopover(isPresented: isPresented) { ContextPopover(agent: agent) }
  }
}
