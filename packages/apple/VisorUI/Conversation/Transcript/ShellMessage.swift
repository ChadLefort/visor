import SwiftUI
import VisorKit

struct ShellMessage: View {
  @Environment(ConversationModel.self) private var model
  let shell: Message.ShellCommand

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        if shell.running {
          LoadingRing(size: .mini)
        } else if shell.status == "done", shell.exitCode == nil {
          Image(systemName: "apple.terminal").foregroundStyle(Palette.dim)
        } else {
          Image(systemName: shell.exitCode == 0 ? "checkmark" : "xmark")
            .foregroundStyle(shell.exitCode == 0 ? Palette.green : Palette.red)
        }

        Text("$ " + shell.command).font(.mono(14, weight: .medium)).foregroundStyle(Palette.text).lineLimit(2)

        Spacer(minLength: 4)

        if shell.running, let requestId = shell.requestId {
          Button("Stop command") { model.stopShell(requestId) }
            .font(ChatFont.caption.weight(.medium))
            .foregroundStyle(Palette.purple)
            .buttonStyle(.plain)
        }
      }

      HStack(spacing: 8) {
        if shell.shared == false {
          Text("Not shared")
            .font(ChatFont.caption2.weight(.semibold))
            .foregroundStyle(Palette.purple)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Palette.purple.opacity(0.14), in: .capsule)
        }

        Text(statusLabel).font(ChatFont.caption).foregroundStyle(Palette.dim)

        if let duration = shell.durationMs {
          Text(String(format: "%.1fs", duration / 1000))
            .font(ChatFont.caption.monospacedDigit())
            .foregroundStyle(Palette.dim)
        }

        if shell.truncated == true {
          Text("(earlier output truncated)").font(ChatFont.caption).foregroundStyle(Palette.dim)
        }
      }

      if shell.running {
        RunningShellOutput(shell: shell)
      } else if !shell.output.isEmpty {
        Text(ToolPresentation.readable(shell.output))
          .font(.mono(12))
          .foregroundStyle(Palette.muted)
          .lineLimit(12)
          .textSelection(.enabled)
      }
    }
    .padding(12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.borderSubtle))
  }

  private var statusLabel: String {
    switch shell.status {
    case "running": "Running"
    case "stopped": "Stopped"
    case "failed": "Failed"
    default: shell.exitCode.map { "Exit \($0)" } ?? shell.status.capitalized
    }
  }
}

// oxlint-disable-next-line visor/comments -- the web app's ShellCommandEntry shows a running command this way
/// Closed until it's asked for, and then all of it in a box that scrolls and stays where it was read.
private struct RunningShellOutput: View {
  @Environment(TranscriptRowState.self) private var rows
  let shell: Message.ShellCommand

  private static let maxHeight: CGFloat = 360

  var body: some View {
    let key = "shell:\(shell.requestId ?? shell.command)"
    let open = rows.isOpen(key)

    VStack(alignment: .leading, spacing: 8) {
      Button {
        withAnimation(.snappy) { rows.toggle(key) }
      } label: {
        HStack(spacing: 6) {
          Image(systemName: "chevron.right")
            .font(ChatFont.caption.weight(.semibold))
            .rotationEffect(.degrees(open ? 90 : 0))
          Text("Output").font(ChatFont.caption)
          Spacer(minLength: 0)
        }
        .foregroundStyle(Palette.dim)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(open ? "Expanded" : "Collapsed")

      if open {
        ScrollView {
          Text(ToolPresentation.readable(shell.output))
            .font(.mono(12))
            .foregroundStyle(Palette.muted)
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: Self.maxHeight)
        .fixedSize(horizontal: false, vertical: true)
      }
    }
  }
}
