import SwiftUI
import VisorKit

struct TerminalAgentMark: View {
  let mark: String
  let size: CGFloat

  var body: some View {
    if mark.isEmpty {
      Image(systemName: "apple.terminal")
        .font(.system(size: size * 0.8, weight: .medium))
        .foregroundStyle(Palette.muted)
        .frame(width: size, height: size)
    } else {
      ProviderMark(provider: mark, size: size)
    }
  }
}

struct TerminalChatQuestionPrompt: View {
  let question: TerminalChatQuestion
  let sending: Bool
  let answer: ([TerminalChatQuestionAnswer]) -> Void

  var body: some View {
    QuestionPrompt(
      items: question.questions.map { item in
        .init(
          question: item.question, header: item.header, multiSelect: item.multiSelect == true,
          options: item.options.map { .init(label: $0.label, description: $0.description) })
      },
      sending: sending
    ) { answers in
      answer(answers.map { TerminalChatQuestionAnswer(selectedIndices: $0.selected, customText: $0.custom) })
    }
    .id(question.id)
  }
}

struct TerminalChatEmpty: View {
  let snapshot: TerminalChatSnapshot
  let onOpenTerminal: () -> Void
  let onPickSession: () -> Void

  var body: some View {
    let name = snapshot.agentName

    VStack(spacing: 12) {
      TerminalAgentMark(mark: snapshot.mark, size: 28)

      switch snapshot.state {
      case .waiting:
        Text(
          snapshot.candidates.isEmpty
            ? "New \(name) session. Send a message below to start."
            : "New \(name) session. Send a message below, or resume an existing session."
        )
        .font(.subheadline)
        .foregroundStyle(Palette.muted)
        .multilineTextAlignment(.center)

        if !snapshot.candidates.isEmpty {
          Button("Resume session", action: onPickSession).chatButton()
        }
      case .unsupported:
        Text("Chat view isn't available for \(name).")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
        Button("Open terminal", action: onOpenTerminal).chatButton(prominent: true)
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
  let approval: TerminalChatApproval?
  let tool: LiveTool?
  let answer: (RexRespondAction) async -> Bool
  let onOpenTerminal: () -> Void
  @State private var answered = false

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
        #if os(macOS)
          .buttonStyle(HoverRowStyle(radius: 15))
        #else
          .glassButton()
          .buttonBorderShape(.circle)
        #endif
        .hint("Open terminal")
      }

      if let detail = approval?.detail {
        ScrollView {
          Text(detail)
            .font(.mono(13))
            .foregroundStyle(Palette.text)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: 160)
        .fixedSize(horizontal: false, vertical: true)
        .background(Palette.panelDark, in: .rect(cornerRadius: 12))
      } else if let shown {
        preview(shown)
      }

      HStack(spacing: 8) {
        Button("Deny") { send(.deny) }.chatButton().disabled(answered)

        Spacer(minLength: 0)

        Button("Allow") { send(.allow) }.chatButton(prominent: true).disabled(answered)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .controlGlass(in: .rect(cornerRadius: 22), interactive: false)
    .padding(.horizontal, ComposerLook.outer.leading)
  }

  private func send(_ action: RexRespondAction) {
    guard !answered else { return }

    answered = true

    Task { answered = await answer(action) }
  }

  private var presentation: ToolPresentation? {
    approval == nil ? tool.map(ToolPresentation.init(live:)) : nil
  }

  private func title(_ shown: ToolPresentation?) -> String {
    if let approval { return approval.title }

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
      .scrollBounceBehavior(.basedOnSize)
      .frame(maxHeight: 96)
      .fixedSize(horizontal: false, vertical: true)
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

extension View {
  fileprivate func chatButton(prominent: Bool = false) -> some View {
    #if os(macOS)
      buttonStyle(BoardButtonStyle(prominent: prominent))
    #else
      font(.subheadline.weight(prominent ? .semibold : .medium))
        .glassButton(prominent: prominent)
        .foregroundStyle(prominent ? Palette.onAccent : Palette.text)
    #endif
  }
}
