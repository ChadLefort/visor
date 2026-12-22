import SwiftUI
import VisorKit

enum TerminalChatChip {
  case model, thinking, context, usage, session
}

struct TerminalChatChips: View {
  let snapshot: TerminalChatSnapshot
  let selectedSessionId: String?
  let actions: TerminalChatActions
  @Binding var open: TerminalChatChip?

  var body: some View {
    ComposerChips {
      Button {
        open = .model
      } label: {
        ModelChipLabel(
          model: (snapshot.providerMarkId, snapshot.shortModelName), thinking: nil, open: open == .model)
      }
      .accessibilityLabel("Model \(snapshot.shortModelName)")
      .chipPopover(isPresented: shows(.model)) {
        TerminalModelPopover(snapshot: snapshot, actions: actions) { open = nil }
      }

      if let levels = TerminalChatSnapshot.thinkingLevels(harness: snapshot.harness) { thinking(levels) }

      if let context = snapshot.context {
        Button {
          open = .context
        } label: {
          FullnessChip(percent: context.percent, color: RingChip.context(context.percent), open: open == .context)
        }
        .accessibilityLabel(context.percent.map { "Context \(Int($0))% used" } ?? "Context unknown")
        .help("How much of the model's context the session uses")
        .chipPopover(isPresented: shows(.context)) {
          TerminalContextPopover(context: context, actions: actions) { open = nil }
        }
      }

      if let usage = snapshot.providerUsage {
        Button {
          open = .usage
        } label: {
          UsageChipLabel(usage: usage, open: open == .usage)
        }
        .accessibilityLabel(usage.spoken)
        .help("How much of the account's limits is used")
        .chipPopover(isPresented: shows(.usage)) { UsageSheet(usage: usage) }
      }

      if !snapshot.candidates.isEmpty {
        let label = snapshot.sessionChipLabel(selectedSessionId: selectedSessionId)

        Button {
          open = .session
        } label: {
          HStack(spacing: 6) {
            Image(systemName: "clock.arrow.circlepath").font(ChatFont.caption)
            Text(label).font(ChatFont.chipName).lineLimit(1).frame(maxWidth: 160).fixedSize()
            ChipChevron()
          }
          .foregroundStyle(Palette.muted)
          .chip(open: open == .session)
        }
        .accessibilityLabel("Session \(label)")
        .chipPopover(isPresented: shows(.session)) {
          TerminalSessionPopover(snapshot: snapshot, selectedSessionId: selectedSessionId, actions: actions) {
            open = nil
          }
        }
      }
    }
  }

  private func thinking(_ levels: [String]) -> some View {
    Button {
      if levels.isEmpty { actions.setThinking("") } else { open = .thinking }
    } label: {
      HStack(spacing: 6) {
        Image(systemName: "brain").font(ChatFont.caption)
        Text(snapshot.thinkingLevel ?? "unknown").font(ChatFont.chipName)
        if !levels.isEmpty { ChipChevron() }
      }
      .foregroundStyle(
        [nil, ThinkingLevel.off.rawValue].contains(snapshot.thinkingLevel) ? Palette.muted : Palette.purple
      )
      .chip(open: open == .thinking)
    }
    .accessibilityLabel("Thinking level \(snapshot.thinkingLevel ?? "unknown")")
    .help(
      levels.isEmpty ? "Opens the agent's own picker in the terminal" : "How hard the model thinks before it answers"
    )
    .chipPopover(isPresented: shows(.thinking)) {
      TerminalThinkingPopover(levels: levels, current: snapshot.thinkingLevel) {
        open = nil
        actions.setThinking($0)
      }
    }
  }

  private func shows(_ chip: TerminalChatChip) -> Binding<Bool> {
    Binding {
      open == chip
    } set: {
      if $0 { open = chip } else if open == chip { open = nil }
    }
  }
}

private struct TerminalThinkingPopover: View {
  let levels: [String]
  let current: String?
  let pick: (String) -> Void
  @State private var keyed: String?

  var body: some View {
    PopoverPanel {
      PopoverHeading("Thinking")

      ForEach(levels, id: \.self) { level in
        PopoverRow(level.capitalized, selected: level == current, highlighted: level == keyed) { pick(level) }
      }
    }
    .popoverKeys(levels, highlighted: $keyed, choose: pick)
    .onAppear { keyed = current }
  }
}

private struct TerminalModelPopover: View {
  let snapshot: TerminalChatSnapshot
  let actions: TerminalChatActions
  let close: () -> Void
  @State private var query = ""
  @State private var keyed: String?

  var body: some View {
    let groups = snapshot.modelGroups(matching: query)
    let ids = groups.flatMap { $0.models.map(\.id) }
    let command = TerminalChatSnapshot.modelPickerCommand(harness: snapshot.harness)

    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Search models", text: $query)
      PopoverSeparator()

      PopoverPanel(width: PopoverWidth.rich, maxHeight: 380) {
        if groups.isEmpty {
          PopoverNote(
            snapshot.models.isEmpty
              ? "No models reported for \(snapshot.agentName)." : "No model matches “\(query)”.")
        }

        ForEach(groups) { group in
          PopoverHeading(group.title)

          ForEach(group.models) { choice in
            PopoverRow(
              choice.title, detail: choice.detail, selected: snapshot.runs(choice), highlighted: choice.id == keyed
            ) {
              pick(choice.id)
            } lead: {
              ProviderMark(provider: group.providerMark, size: 16)
            }
          }
        }
      }

      PopoverSeparator()
      TerminalPickerRow(command: command) {
        close()
        actions.openModelPicker()
      }

      if !TerminalChatSnapshot.supportsDirectModelSwitch(harness: snapshot.harness) {
        PopoverNote("\(snapshot.agentName) switches models from its \(command) picker in the terminal.")
          .frame(width: PopoverWidth.rich, alignment: .leading)
      }
    }
    .popoverKeys(ids, highlighted: $keyed, close: close, choose: pick)
    .onAppear { keyed = snapshot.models.first(where: snapshot.runs)?.id }
    .onChange(of: query) { keyed = snapshot.modelGroups(matching: query).first?.models.first?.id }
  }

  private func pick(_ id: String) {
    close()
    actions.switchModel(id)
  }
}

private struct TerminalSessionPopover: View {
  let snapshot: TerminalChatSnapshot
  let selectedSessionId: String?
  let actions: TerminalChatActions
  let close: () -> Void
  @State private var query = ""
  @State private var keyed: String?

  var body: some View {
    let sessions = found
    let current = selectedSessionId ?? snapshot.sessionId

    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Search sessions", text: $query)
      PopoverSeparator()

      PopoverPanel(width: PopoverWidth.rich, maxHeight: 380) {
        PopoverHeading(
          "Sessions in this directory",
          note: query.isEmpty ? nil : "\(sessions.count) of \(snapshot.candidates.count)")

        if sessions.isEmpty { PopoverNote("No session matches “\(query)”.") }

        ForEach(sessions) { session in
          PopoverRow(
            session.label, detail: Self.age(session.updatedAt), selected: session.id == current,
            highlighted: session.id == keyed
          ) {
            pick(session.id)
          }
        }
      }

      PopoverSeparator()
      TerminalPickerRow(command: TerminalChatSnapshot.resumePickerCommand(harness: snapshot.harness)) {
        close()
        actions.openResumePicker()
      }
    }
    .popoverKeys(sessions.map(\.id), highlighted: $keyed, close: close, choose: pick)
    .onAppear { keyed = current }
    .onChange(of: query) { keyed = found.first?.id }
  }

  private var found: [TerminalChatSession] {
    let query = query.trimmingCharacters(in: .whitespaces)

    return query.isEmpty
      ? snapshot.candidates
      : snapshot.candidates.filter {
        $0.label.localizedStandardContains(query) || $0.id.localizedStandardContains(query)
      }
  }

  private func pick(_ id: String) {
    close()
    actions.selectSession(id)
  }

  private static func age(_ updated: String) -> String {
    ISO8601.date(updated)?.formatted(.relative(presentation: .named)) ?? updated
  }
}

private struct TerminalPickerRow: View {
  let command: String
  let open: () -> Void

  var body: some View {
    PopoverRow("Open \(command) in terminal", action: open) {
      Image(systemName: "apple.terminal").foregroundStyle(Palette.muted)
    }
    .frame(width: PopoverWidth.rich)
  }
}

private struct TerminalContextPopover: View {
  let context: AgentStatus.Context
  let actions: TerminalChatActions
  let close: () -> Void
  @State private var focus = ""

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Context", note: context.size)
      PopoverMeter(
        label: context.estimated == true ? "Used, estimated" : "Used",
        value: context.percent.map { "\(Int($0.rounded()))%" } ?? "Unknown", fraction: (context.percent ?? 0) / 100,
        tint: RingChip.context(context.percent))

      if let reason = context.reason { PopoverNote(reason) }

      PopoverSeparator()

      TextField("What to keep in mind (optional)", text: $focus, axis: .vertical)
        .lineLimit(1...4)
        .boardField(multiline: true)
        .padding(.horizontal, Space.sm)
        .padding(.vertical, Space.xxs)

      PopoverRow("Compact now") {
        close()
        actions.compact(focus)
      } lead: {
        Image(systemName: "arrow.down.right.and.arrow.up.left").foregroundStyle(Palette.accent)
      }

      PopoverNote("Sends \(TerminalChatSnapshot.compactCommand) to the running terminal session.")
    }
  }
}
