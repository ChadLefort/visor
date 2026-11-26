import SwiftUI
import VisorKit

struct TerminalChatStatusChips: View {
  let snapshot: TerminalChatSnapshot
  let onSelectModel: (String) -> Void
  let onOpenModelPicker: () -> Void
  let onCompact: (String) -> Void
  @State private var sheet: Sheet?

  enum Sheet: String, Identifiable {
    case context, usage

    var id: String { rawValue }
  }

  var body: some View {
    ComposerChips {
      Menu {
        ForEach(snapshot.models) { choice in
          Button {
            onSelectModel(choice.id)
          } label: {
            if isActiveModel(choice) {
              Label(Self.modelTitle(choice), systemImage: "checkmark")
            } else {
              Text(Self.modelTitle(choice))
            }
          }
        }

        if !snapshot.models.isEmpty { Divider() }

        Button("Open /model in terminal", action: onOpenModelPicker)
      } label: {
        HStack(spacing: 6) {
          ProviderMark(provider: snapshot.providerMarkId, size: 13)
          Text(snapshot.shortModelName).font(.mono(12)).foregroundStyle(Palette.muted).lineLimit(1)
        }
        .chip()
      }
      .accessibilityLabel("Switch model \(snapshot.shortModelName)")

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
    }
    .sheet(item: $sheet) { which in
      switch which {
      case .context: TerminalContextSheet(snapshot: snapshot, onCompact: onCompact)
      case .usage: UsageSheet(usage: snapshot.providerUsage)
      }
    }
  }

  private func isActiveModel(_ choice: VisorKit.TerminalChatModel) -> Bool {
    snapshot.model == choice.id || snapshot.model == choice.label
  }

  private static func modelTitle(_ choice: VisorKit.TerminalChatModel) -> String {
    choice.label.isEmpty ? choice.id : choice.label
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
          Text("Sends /compact to the running terminal session.")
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

    return "\(ContextSheet.short(tokens)) of \(ContextSheet.short(window)) · \(Int(percent.rounded()))%"
  }
}

struct TerminalChatEmpty: View {
  let snapshot: TerminalChatSnapshot
  let program: String?
  let onOpenTerminal: () -> Void

  var body: some View {
    let name = snapshot.name.isEmpty ? (program ?? "agent") : snapshot.name

    VStack(spacing: 12) {
      RexProgramMark(program: program, size: 28)

      switch snapshot.state {
      case .waiting:
        Text("Waiting for \(name)...")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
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
  let toolName: String?
  let onCancel: () -> Void
  let onOpenTerminal: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Image(systemName: "hand.raised.fill")
          .foregroundStyle(Palette.yellow)

        Text(message)
          .font(.subheadline.weight(.medium))
          .foregroundStyle(Palette.text)
          .frame(maxWidth: .infinity, alignment: .leading)
      }

      HStack(spacing: 8) {
        Button("Cancel", action: onCancel)
          .font(.subheadline.weight(.medium))
          .buttonStyle(.glass)

        Spacer(minLength: 0)

        Button("Open Terminal", action: onOpenTerminal)
          .font(.subheadline.weight(.semibold))
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
  }

  private var message: String {
    if let toolName, !toolName.isEmpty { return "\(toolName) waiting for approval" }

    return "Waiting for input in terminal"
  }
}
