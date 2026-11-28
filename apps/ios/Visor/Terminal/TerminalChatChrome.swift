import SwiftUI
import VisorKit

struct TerminalChatStatusChips: View {
  let snapshot: TerminalChatSnapshot
  let selectedSessionId: String?
  let onSelectModel: (String) -> Void
  let onOpenModelPicker: () -> Void
  /// Types `/thinking` with a level, or with none to open the agent's own picker.
  let onThinking: (String) -> Void
  let onSelectSession: (String) -> Void
  let onOpenResumePicker: () -> Void
  let onCompact: (String) -> Void
  @State private var sheet: Sheet?

  enum Sheet: String, Identifiable {
    case model, session, context, usage

    var id: String { rawValue }
  }

  var body: some View {
    ComposerChips {
      Button {
        sheet = .model
      } label: {
        HStack(spacing: 6) {
          ProviderMark(provider: snapshot.providerMarkId, size: 13)
          Text(snapshot.shortModelName).font(.mono(12)).foregroundStyle(Palette.muted).lineLimit(1)
        }
        .chip()
      }
      .accessibilityLabel("Switch model \(snapshot.shortModelName)")

      if let levels = TerminalChatSnapshot.thinkingLevels(harness: snapshot.harness) {
        thinkingChip(levels)
      }

      if snapshot.context != nil {
        Button {
          sheet = .context
        } label: {
          RingChip(percent: snapshot.contextPercent, color: RingChip.context(snapshot.contextPercent))
        }
        .accessibilityLabel(snapshot.contextPercent.map { "Context \(Int($0))% used" } ?? "Context unknown")
      }

      if let usage = snapshot.providerUsage, usage.available {
        let percent = usage.primary?.percentage

        Button {
          sheet = .usage
        } label: {
          RingChip(percent: percent, color: RingChip.usage(percent))
        }
        .accessibilityLabel(percent.map { "Usage \(Int($0))%" } ?? "Usage unavailable")
      }

      if !snapshot.candidates.isEmpty {
        let sessionLabel = snapshot.sessionChipLabel(selectedSessionId: selectedSessionId)

        Button {
          sheet = .session
        } label: {
          HStack(spacing: 5) {
            Image(systemName: "clock.arrow.circlepath")
              .font(.system(size: 11, weight: .medium))
              .foregroundStyle(Palette.muted)
            Text(sessionLabel).font(.mono(12)).foregroundStyle(Palette.muted).lineLimit(1)
          }
          .frame(maxWidth: 160)
          .chip()
        }
        .accessibilityLabel("Session \(sessionLabel)")
      }
    }
    .sheet(item: $sheet) { which in
      switch which {
      case .model:
        TerminalModelPickerSheet(
          snapshot: snapshot, onSelectModel: onSelectModel, onOpenModelPicker: onOpenModelPicker)
      case .session:
        TerminalSessionPickerSheet(
          snapshot: snapshot,
          selectedSessionId: selectedSessionId,
          onSelectSession: onSelectSession,
          onOpenResumePicker: onOpenResumePicker)
      case .context: TerminalContextSheet(snapshot: snapshot, onCompact: onCompact)
      case .usage: UsageSheet(usage: snapshot.providerUsage)
      }
    }
  }
}

extension TerminalChatStatusChips {
  // The agent's own levels where it takes one after its command, else a way into its own menu.
  @ViewBuilder
  fileprivate func thinkingChip(_ levels: [String]) -> some View {
    let label = HStack(spacing: 5) {
      Image(systemName: "brain").font(.system(size: 11, weight: .medium)).foregroundStyle(Palette.muted)
      Text(snapshot.thinkingLevel ?? "Thinking").font(.mono(12)).foregroundStyle(Palette.muted).lineLimit(1)
    }
    .chip()

    if levels.isEmpty {
      Button {
        onThinking("")
      } label: {
        label
      }
      .accessibilityLabel("Thinking level, in the terminal")
    } else {
      Menu {
        ForEach(levels, id: \.self) { level in
          Button {
            onThinking(level)
          } label: {
            if level == snapshot.thinkingLevel { Label(level, systemImage: "checkmark") } else { Text(level) }
          }
        }
      } label: {
        label
      }
      .accessibilityLabel("Thinking level \(snapshot.thinkingLevel ?? "unknown")")
    }
  }
}

struct TerminalSessionPickerSheet: View {
  @Environment(\.dismiss) private var dismiss
  let snapshot: TerminalChatSnapshot
  let selectedSessionId: String?
  let onSelectSession: (String) -> Void
  let onOpenResumePicker: () -> Void

  var body: some View {
    let activeId = selectedSessionId ?? snapshot.sessionId

    NavigationStack {
      List {
        if snapshot.candidates.isEmpty {
          Section {
            Text("No previous sessions found in this folder.").foregroundStyle(Palette.muted)
          }
          .listRowBackground(Palette.panel)
        } else {
          Section {
            ForEach(snapshot.candidates) { session in
              Button {
                onSelectSession(session.id)
                dismiss()
              } label: {
                HStack(spacing: 12) {
                  VStack(alignment: .leading, spacing: 2) {
                    Text(session.label).foregroundStyle(Palette.text).lineLimit(2)
                    Text(Self.shortDate(session.updatedAt))
                      .font(.mono(11))
                      .foregroundStyle(Palette.dim)
                      .lineLimit(1)
                  }
                  Spacer()
                  if session.id == activeId {
                    Image(systemName: "checkmark").foregroundStyle(Palette.accent)
                  }
                }
              }
            }
          } header: {
            Text("Sessions")
          }
          .listRowBackground(Palette.panel)
        }

        Section {
          Button {
            dismiss()
            onOpenResumePicker()
          } label: {
            Label(
              "Open \(TerminalChatSnapshot.resumePickerCommand(harness: snapshot.harness)) in terminal",
              systemImage: "apple.terminal"
            )
            .foregroundStyle(Palette.text)
          }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Resume Session")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
  }

  private static func shortDate(_ iso: String) -> String {
    guard let date = ISO8601.date(iso) else { return iso }

    return date.formatted(.relative(presentation: .named))
  }
}

private struct TerminalModelPickerSheet: View {
  @Environment(\.dismiss) private var dismiss
  let snapshot: TerminalChatSnapshot
  let onSelectModel: (String) -> Void
  let onOpenModelPicker: () -> Void

  var body: some View {
    NavigationStack {
      List {
        if groups.isEmpty {
          Section {
            Text("No models reported for \(harnessName).").foregroundStyle(Palette.muted)
          }
          .listRowBackground(Palette.panel)
        } else {
          ForEach(groups, id: \.header) { group in
            Section {
              ForEach(group.models) { choice in
                Button {
                  onSelectModel(choice.id)
                  dismiss()
                } label: {
                  HStack(spacing: 12) {
                    ProviderMark(provider: group.providerMark, size: 18)
                    VStack(alignment: .leading, spacing: 2) {
                      Text(Self.modelTitle(choice)).foregroundStyle(Palette.text)
                      if let detail = Self.modelDetail(choice) {
                        Text(detail).font(.mono(11)).foregroundStyle(Palette.dim).lineLimit(1)
                      }
                    }
                    Spacer()
                    if isActiveModel(choice) {
                      Image(systemName: "checkmark").foregroundStyle(Palette.accent)
                    }
                  }
                }
              }
            } header: {
              Text(group.header)
            }
            .listRowBackground(Palette.panel)
          }
        }

        Section {
          Button {
            dismiss()
            onOpenModelPicker()
          } label: {
            Label(
              "Open \(TerminalChatSnapshot.modelPickerCommand(harness: snapshot.harness)) in terminal",
              systemImage: "apple.terminal"
            )
            .foregroundStyle(Palette.text)
          }
        } footer: {
          if !TerminalChatSnapshot.supportsDirectModelSwitch(harness: snapshot.harness) {
            Text(
              "\(harnessName) switches models from its \(TerminalChatSnapshot.modelPickerCommand(harness: snapshot.harness)) picker in the terminal."
            )
          }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Model")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
  }

  private var harnessName: String {
    snapshot.name.isEmpty ? (snapshot.harness?.capitalized ?? "Agent") : snapshot.name
  }

  private struct ModelGroup {
    let header: String
    let providerMark: String
    let models: [VisorKit.TerminalChatModel]
  }

  private var groups: [ModelGroup] {
    guard !snapshot.models.isEmpty else { return [] }

    let hasProviderPrefix = snapshot.models.contains { ModelReference(rawValue: $0.id) != nil }

    if !hasProviderPrefix {
      return [ModelGroup(header: harnessName, providerMark: snapshot.providerMarkId, models: snapshot.models)]
    }

    var order: [String] = []
    var byProvider: [String: [VisorKit.TerminalChatModel]] = [:]

    for choice in snapshot.models {
      let provider = ModelReference(rawValue: choice.id)?.provider ?? snapshot.providerMarkId

      if byProvider[provider] == nil { order.append(provider) }

      byProvider[provider, default: []].append(choice)
    }

    return order.map { provider in
      ModelGroup(header: provider.capitalized, providerMark: provider, models: byProvider[provider] ?? [])
    }
  }

  private func isActiveModel(_ choice: VisorKit.TerminalChatModel) -> Bool {
    snapshot.model == choice.id || snapshot.model == choice.label
  }

  private static func modelTitle(_ choice: VisorKit.TerminalChatModel) -> String {
    choice.label.isEmpty ? choice.id : choice.label
  }

  private static func modelDetail(_ choice: VisorKit.TerminalChatModel) -> String? {
    guard !choice.label.isEmpty, choice.label != choice.id else { return nil }

    return choice.id
  }
}

private struct TerminalContextSheet: View {
  @Environment(\.dismiss) private var dismiss
  let snapshot: TerminalChatSnapshot
  let onCompact: (String) -> Void
  @State private var focus = ""

  var body: some View {
    NavigationStack {
      List {
        Section {
          VStack(alignment: .leading, spacing: 8) {
            HStack {
              Label("Used", systemImage: "gauge.with.dots.needle.50percent").foregroundStyle(Palette.muted)
              Spacer()
              Text(used).font(.mono(14, weight: .medium)).foregroundStyle(RingChip.context(snapshot.contextPercent))
            }

            if let percent = snapshot.contextPercent {
              ProgressView(value: percent, total: 100).tint(RingChip.context(percent))
            }
          }

          LabeledContent(snapshot.context?.estimated == true ? "Tokens, estimated" : "Tokens") {
            Text(snapshot.context?.tokens.map { Int($0).formatted() } ?? "Unavailable").font(.mono(14))
          }
          LabeledContent("Window size") {
            Text(snapshot.context?.window.map { "\(Int($0).formatted()) tokens" } ?? "Unavailable").font(.mono(14))
          }
        } footer: {
          if let reason = snapshot.context?.reason { Text(reason) }
        }
        .listRowBackground(Palette.panel)

        Section {
          TextField("What to keep in mind (optional)", text: $focus, axis: .vertical)
          Button("Compact now") {
            onCompact(focus)
            dismiss()
          }
          .fontWeight(.semibold)
        } footer: {
          Text("Sends \(TerminalChatSnapshot.compactCommand) to the running terminal session.")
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
    guard let tokens = snapshot.context?.tokens, let window = snapshot.context?.window,
      let percent = snapshot.contextPercent
    else { return "Unknown" }

    return
      "\(ToolPresentation.shortTokenCount(tokens)) of \(ToolPresentation.shortTokenCount(window)) · \(Int(percent.rounded()))%"
  }
}

struct TerminalChatEmpty: View {
  let snapshot: TerminalChatSnapshot
  let program: String?
  let onOpenTerminal: () -> Void
  let onPickSession: () -> Void

  var body: some View {
    let name = snapshot.name.isEmpty ? (program ?? "agent") : snapshot.name

    VStack(spacing: 12) {
      RexProgramMark(program: program, size: 28)

      switch snapshot.state {
      case .waiting:
        Text(
          snapshot.candidates.isEmpty
            ? "New \(name) session — send a message below to start."
            : "New \(name) session — send a message below, or resume an existing session."
        )
        .font(.subheadline)
        .foregroundStyle(Palette.muted)
        .multilineTextAlignment(.center)

        if !snapshot.candidates.isEmpty {
          Button("Resume session", action: onPickSession)
            .buttonStyle(.glass)
            .foregroundStyle(Palette.text)
        }
      case .unsupported:
        Text("Chat view isn't available for \(name).")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
        Button("Open Terminal", action: onOpenTerminal)
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
      case .ambiguous:
        Text("Waiting to match this \(name) pane.")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .multilineTextAlignment(.center)
      case .ready:
        Text("No messages yet.")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
      }
    }
    .frame(maxWidth: .infinity)
    .padding(.top, 56)
  }
}

struct TerminalChatBlockedBar: View {
  let tool: LiveTool?
  let revision: Int
  let onAllow: () -> Void
  let onCancel: () -> Void
  let onOpenTerminal: () -> Void
  @State private var acted = false

  var body: some View {
    let shown = presentation

    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Image(systemName: "hand.raised.fill")
          .foregroundStyle(Palette.yellow)

        Text(title(shown))
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.text)
          .frame(maxWidth: .infinity, alignment: .leading)

        Button(action: onOpenTerminal) {
          Image(systemName: "apple.terminal")
            .font(.subheadline.weight(.medium))
            .foregroundStyle(Palette.muted)
            .frame(width: 30, height: 30)
        }
        .buttonStyle(.glass)
        .buttonBorderShape(.circle)
        .accessibilityLabel("Open terminal")
      }

      if let shown {
        preview(shown)
      }

      HStack(spacing: 8) {
        Button("Deny") {
          guard !acted else { return }

          acted = true
          onCancel()
        }
        .font(.subheadline.weight(.medium))
        .buttonStyle(.glass)
        .disabled(acted)

        Spacer(minLength: 0)

        Button("Allow") {
          guard !acted else { return }

          acted = true
          onAllow()
        }
        .font(.subheadline.weight(.semibold))
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .disabled(acted)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
    .onAppear { acted = false }
    .onChange(of: revision) { _, _ in acted = false }
  }

  private var presentation: ToolPresentation? {
    tool.map(ToolPresentation.init(live:))
  }

  private func title(_ shown: ToolPresentation?) -> String {
    if let shown { return "\(shown.label) needs approval" }

    return "Waiting for approval"
  }

  @ViewBuilder
  private func preview(_ shown: ToolPresentation) -> some View {
    if let command = shown.command, !command.isEmpty {
      ScrollView {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
          Text("$ ").font(.mono(13, weight: .semibold)).foregroundStyle(Palette.dim)
          ShikiCodeText(text: command, language: "bash", fontSize: 13)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
      }
      .frame(maxHeight: 96)
      .background(Palette.panelDark, in: .rect(cornerRadius: 12))
    } else if !shown.diff.isEmpty {
      DiffLines(lines: Array(shown.diff.prefix(4)), path: shown.path)
    } else if !shown.subject.isEmpty {
      Text(shown.subject)
        .font(.mono(13))
        .foregroundStyle(shown.path == nil ? Palette.text : Palette.cyan)
        .lineLimit(3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(Palette.panelDark, in: .rect(cornerRadius: 12))
    }
  }
}
