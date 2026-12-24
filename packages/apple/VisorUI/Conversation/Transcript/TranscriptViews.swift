import SwiftUI
import VisorKit

struct TimelineRow: View {
  @Environment(ConversationModel.self) private var model
  @Environment(ReplyVoice.self) private var voice: ReplyVoice?
  let item: TimelineItem

  var body: some View {
    row.environment(\.pictureMessageID, item.pictureMessageID)
  }

  @ViewBuilder
  private var row: some View {
    let ask: (String) -> Void = { model.send($0) }
    let comment = ReplyComment(conversation: model.key) { model.quote = Quote.kept($0) }
    let listen: (Message) -> ReplyListen? = {
      guard let voice, voice.speaking, model.voiceRoleIDs.contains($0.id) else { return nil }

      return voice.listening(to: $0.id, on: model.client)
    }
    let artifacts = item.claudeArtifacts(latest: model.latestClaudeArtifacts)

    switch item {
    case .batch(_, let calls):
      ToolBatchView(calls: calls, onAsk: ask)
    case .tool(let call):
      if let saved = SavedArtifact(call) {
        ArtifactCard(saved: saved).underAssistant()
      } else if !artifacts.isEmpty {
        VStack(alignment: .leading, spacing: 8) {
          StandaloneTool(call: call, onAsk: ask)
          ForEach(artifacts) { artifact in
            ClaudeArtifactCard(artifact: artifact).underAssistant()
          }
        }
      } else {
        StandaloneTool(call: call, onAsk: ask)
      }
    case .message(let message):
      switch message.role {
      case .user:
        if let note = message.council {
          CouncilReportView(message: message, note: note)
        } else if let shell = message.shell {
          ShellMessage(shell: model.shells[message.id] ?? shell)
        } else if message.isReport {
          #if os(macOS)
            ReportMessage(message: message)
          #else
            NoteMessage(message: message)
          #endif
        } else if message.isInstructions {
          let stage = message.workflowStage.map { id in
            model.stages.first { $0.id == id }?.name ?? Ticket.fallbackStageName(id)
          }

          InstructionsRow(message: message, stage: stage)
        } else {
          UserBubble(message: message)
        }
      case .assistant:
        if let thinking = message.thinking {
          ThinkingTrace(id: message.id, text: thinking)
        } else if model.liveStoredReplyIDs.contains(message.id), let reply = model.replies?.stored[message.id],
          !message.text.isEmpty
        {
          LiveTypingRow(typing: model.typing(reply), text: message.text, images: message.images ?? [], ended: true)
            .environment(\.replyComment, comment).environment(\.replyListen, listen(message))
        } else if !message.text.isEmpty || !(message.images ?? []).isEmpty {
          AssistantMessage(text: message.text, images: message.images ?? [])
            .environment(\.replyComment, comment).environment(\.replyListen, listen(message))
        }
      case .system: NoteMessage(message: message)
      case .tool:
        if let report = message.stageReport {
          StageReportCard(report: report, ticket: model.ticket)
        } else if !artifacts.isEmpty {
          ForEach(artifacts) { artifact in
            ClaudeArtifactCard(artifact: artifact).underAssistant()
          }
        } else if message.isToolCall {
          ToolBatchView(calls: [ToolCall(message: message, live: nil, result: nil)], onAsk: ask)
        }
      }
    }
  }
}

extension EnvironmentValues {
  @Entry var ownerMessageWidth: CGFloat?
}

struct MessageWithFiles: View {
  let text: String

  var body: some View {
    let read = UploadedFile.messageFiles(text)

    VStack(alignment: .leading, spacing: 10) {
      if !read.text.isEmpty { MarkdownText(text: read.text, images: .local, hugs: true) }

      if !read.files.isEmpty { AttachedFiles(files: read.files) }
    }
  }
}

struct OwnerMessageContent: View {
  let content: MessagePick.Split

  var body: some View {
    if let note = VoiceNote(content.text) {
      VoiceNoteView(note: note)
    } else if !content.text.isEmpty {
      MessageWithFiles(text: content.text)
    }

    if !content.images.isEmpty { Pictures(pictures: content.images.map(Picture.attached)) }

    if !content.picks.isEmpty { PickCards(picks: content.picks) }
  }
}

struct AssistantRow<Avatar: View, Content: View>: View {
  let assistantName: String
  let avatar: Avatar
  @ViewBuilder let content: Content

  init(
    assistantName: String = "Visor", @ViewBuilder avatar: () -> Avatar, @ViewBuilder content: () -> Content
  ) {
    self.assistantName = assistantName
    self.avatar = avatar()
    self.content = content()
  }

  var body: some View {
    HStack(alignment: .top, spacing: AssistantMark.gap) {
      avatar
        .frame(width: AssistantMark.size)
        .padding(.top, 1)
        .accessibilityLabel(assistantName)

      content
    }
  }
}

extension AssistantRow where Avatar == AssistantAvatar {
  init(assistantName: String = "Visor", @ViewBuilder content: () -> Content) {
    self.init(assistantName: assistantName, avatar: { AssistantAvatar(size: AssistantMark.size) }, content: content)
  }
}

enum AssistantMark {
  static let size = ProseLook.avatar
  static let gap = ProseLook.avatarGap
}

extension View {
  func underAssistant() -> some View { padding(.leading, AssistantMark.size + AssistantMark.gap) }
}

struct AssistantMessage<Avatar: View>: View {
  let text: String
  var images: [ImageAttachment] = []
  let assistantName: String
  private let showsName: Bool
  let avatar: Avatar

  init(
    text: String, images: [ImageAttachment] = [], assistantName: String = "Visor", @ViewBuilder avatar: () -> Avatar
  ) {
    self.text = text
    self.images = images
    self.assistantName = assistantName
    showsName = !assistantName.isEmpty
    self.avatar = avatar()
  }

  init(
    text: String, images: [ImageAttachment], assistantName: String, showsName: Bool, @ViewBuilder avatar: () -> Avatar
  ) {
    self.text = text
    self.images = images
    self.assistantName = assistantName
    self.showsName = showsName
    self.avatar = avatar()
  }

  var body: some View {
    AssistantRow(assistantName: assistantName) {
      avatar
    } content: {
      VStack(alignment: .leading, spacing: 12) {
        if showsName { AssistantName(name: assistantName) }

        if !text.isEmpty { MarkdownText(text: text, images: .local) }

        if !images.isEmpty { Pictures(pictures: images.map(Picture.attached)) }

        if !text.isEmpty { ListenButton(text: text) }
      }
    }
  }
}

extension AssistantMessage where Avatar == AssistantAvatar {
  init(text: String, images: [ImageAttachment] = [], assistantName: String = "Visor") {
    self.init(
      text: text, images: images, assistantName: assistantName,
      showsName: ProseLook.namesVisor || assistantName != "Visor",
      avatar: { AssistantAvatar(size: AssistantMark.size) })
  }
}

struct AssistantName: View {
  let name: String

  var body: some View {
    Text(name).font(ProseLook.assistantName).foregroundStyle(ProseLook.assistantNameColor)
      .padding(.bottom, ProseLook.nameGap - 12)
  }
}

struct StandaloneTool: View {
  @Environment(TranscriptRowState.self) private var rows
  @Environment(ConversationModel.self) private var model: ConversationModel?
  let call: ToolCall
  var onAsk: ((String) -> Void)?

  var body: some View {
    if let result = call.result, let note = VoiceNote(ToolPresentation.readable(result.text)) {
      VoiceNoteView(note: note).underAssistant()
    } else if !ProseLook.toolLines, (call.result?.images ?? []).isEmpty {
      ToolCallRow(call: call)
        .onTapGesture { rows.show(call, in: model, onAsk: onAsk) }
        .background(Palette.panel, in: .rect(cornerRadius: ProseLook.toolRadius))
        .overlay(RoundedRectangle(cornerRadius: ProseLook.toolRadius).stroke(ProseLook.toolEdge))
        .underAssistant()
    } else {
      VStack(alignment: .leading, spacing: 4) {
        if let images = call.result?.images, !images.isEmpty {
          Pictures(pictures: images.map(Picture.attached)).underAssistant()
        }

        ToolBatchView(calls: [call], onAsk: onAsk)
      }
    }
  }
}

struct NoteMessage: View {
  let message: Message
  var sender = "Visor"

  var body: some View {
    let isError = message.error == true

    VStack(alignment: .leading, spacing: 6) {
      Label(
        isError ? "Error" : (message.agent.map { "\($0.prefix(1).uppercased())\($0.dropFirst()) reported" } ?? sender),
        systemImage: isError ? "exclamationmark.triangle.fill" : (message.isReport ? "person.2" : "info.circle")
      )
      .font(ChatFont.footnote.weight(.semibold))
      .foregroundStyle(isError ? Palette.red : Palette.muted)

      if isError {
        Text(message.text)
          .font(ChatFont.subheadline)
          .foregroundStyle(Palette.red)
          .textSelection(.enabled)
          .fixedSize(horizontal: false, vertical: true)
      } else {
        MarkdownText(text: message.text, images: .local)
      }

      if let images = message.images, !images.isEmpty { Pictures(pictures: images.map(Picture.attached)) }
    }
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .panel(radius: 14)
  }
}

struct ToolCallRow: View {
  let call: ToolCall

  var body: some View {
    let shown = ToolPresentationCache.of(call)

    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 10) {
        Group {
          if call.running {
            LoadingRing(size: .mini)
          } else if call.failed {
            Image(systemName: "xmark").foregroundStyle(Palette.red)
          } else if shown.command != nil {
            Image(systemName: "checkmark").foregroundStyle(Palette.green)
          } else {
            Image(systemName: shown.icon).foregroundStyle(Palette.dim)
          }
        }
        .font(ChatFont.footnote.weight(.semibold))
        .frame(width: 16)

        if let command = shown.command {
          Text(command).font(.mono(14)).foregroundStyle(Palette.text).lineLimit(1)
        } else {
          Text(shown.label).font(ChatFont.subheadline).foregroundStyle(Palette.muted)
          Text(shown.subject).font(.mono(14)).foregroundStyle(shown.path == nil ? Palette.text : Palette.cyan)
            .lineLimit(1)
        }

        Spacer(minLength: 0)

        if shown.added + shown.removed > 0 {
          Text("+\(shown.added)").font(.mono(13)).foregroundStyle(Palette.green)
          Text("-\(shown.removed)").font(.mono(13)).foregroundStyle(Palette.red)
        }
      }

      if !shown.diff.isEmpty {
        DiffLines(lines: Array(shown.diff.prefix(8)), path: shown.path)
      }

      if !shown.note.isEmpty {
        Text(shown.note).font(ChatFont.footnote).foregroundStyle(Palette.red).lineLimit(2)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 11)
    .contentShape(.rect)
  }
}

struct StageReportCard: View {
  let report: StageReport
  let ticket: Ticket?

  var body: some View {
    if ProseLook.toolLines { StageReportLine(report: report, ticket: ticket) } else { card }
  }

  private var card: some View {
    let stage = report.stage.map { ticket?.stageName($0) ?? $0 } ?? "Stage"

    return VStack(alignment: .leading, spacing: 8) {
      Label("\(stage) \(report.outcome)", systemImage: report.blocked ? "exclamationmark.circle" : "flag")
        .font(ChatFont.subheadline.weight(.semibold))
        .foregroundStyle(report.blocked ? Palette.red : Palette.accent)

      if let summary = report.summary {
        MarkdownText(text: summary)
      }
    }
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .panel(radius: 14)
    .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(ProseLook.cardEdge))
    .underAssistant()
  }
}

#if !os(macOS)
  struct ToolCallLine: View {
    let call: ToolCall

    var body: some View {
      let shown = ToolPresentationCache.of(call)

      HStack(spacing: 10) {
        Group {
          if call.running {
            LoadingRing(size: .mini)
          } else if shown.command != nil {
            Text(">_").font(.mono(13, weight: .semibold)).tracking(-1)
              .foregroundStyle(call.failed ? Palette.red : Palette.cyan)
          } else {
            Image(systemName: shown.icon).foregroundStyle(call.failed ? Palette.red : Palette.dim)
          }
        }
        .font(ChatFont.footnote)
        .frame(width: 16)

        if let command = shown.command {
          Text(command).font(.mono(14)).foregroundStyle(Palette.text).lineLimit(1).truncationMode(.tail)
        } else {
          Text(shown.label).font(ProseLook.tool).foregroundStyle(Palette.muted).lineLimit(1).fixedSize()
          Text(shown.subject).font(.mono(14)).foregroundStyle(shown.path == nil ? Palette.text : Palette.cyan)
            .lineLimit(1).truncationMode(shown.path == nil ? .tail : .middle)
        }

        if call.failed {
          Text("Failed").font(ChatFont.footnote).foregroundStyle(Palette.red).fixedSize().help(shown.note)
        } else if !shown.note.isEmpty {
          Text(shown.note).font(ChatFont.footnote).foregroundStyle(Palette.red).lineLimit(1)
        }

        Spacer(minLength: 0)

        if shown.added + shown.removed > 0 {
          HStack(spacing: 6) {
            if shown.added > 0 { Text("+\(shown.added)").foregroundStyle(Palette.green) }
            if shown.removed > 0 { Text("−\(shown.removed)").foregroundStyle(Palette.red) }
          }
          .font(.mono(13))
        }
      }
    }
  }
#endif

private struct StageReportLine: View {
  @Environment(TranscriptRowState.self) private var rows
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.rowChange) private var change
  let report: StageReport
  let ticket: Ticket?

  var body: some View {
    let open = rows.isOpen(key)
    let stage = report.stage.map { ticket?.stageName($0) ?? $0 } ?? ""
    let summary = report.summary.map { " · " + $0.replacingOccurrences(of: "`", with: "") } ?? ""

    VStack(alignment: .leading, spacing: 8) {
      Button {
        if let change, !still {
          change { rows.toggle(key) }
        } else {
          withAnimation(Motion.unfold(still: still)) { rows.toggle(key) }
        }
      } label: {
        HStack(spacing: 10) {
          Image(systemName: report.blocked ? "exclamationmark.circle" : "flag")
            .font(ChatFont.footnote)
            .foregroundStyle(report.blocked ? Palette.red : Palette.dim)
            .frame(width: 16)

          Text(ToolCatalog.label("stage", action: "finish") ?? "").font(ProseLook.tool).foregroundStyle(Palette.muted)
            .fixedSize()
          Text(stage).font(.mono(13.5, weight: .medium)).foregroundStyle(Palette.text).fixedSize()
          Text("Reported outcome: " + report.outcome + summary).font(.mono(12.5)).foregroundStyle(Palette.dim)
            .lineLimit(1)

          Spacer(minLength: 0)

          Image(systemName: "chevron.right")
            .font(ChatFont.caption.weight(.semibold))
            .foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(open ? 90 : 0))
        }
        .padding(.trailing, 14)
        .frame(minHeight: ProseLook.toolHeight)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(open ? "Expanded" : "Collapsed")

      if open, let text = report.summary { MarkdownText(text: text).padding(.leading, 26) }
    }
    .underAssistant()
  }

  private var key: String { "report:\(report.stage ?? ""):\(report.summary ?? "")" }
}

struct ToolSheet: View {
  let call: ToolCall
  var onAsk: ((String) -> Void)?
  private let dismiss = DetailDismiss()

  var body: some View {
    let shown = ToolPresentation(call)
    let output = shown.output

    #if os(macOS)
      DrawerPage(call.running ? "Running" : shown.label, subtitle: shown.path) {
        Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(output) }
          .labelStyle(.iconOnly)
          .buttonStyle(DrawerToolStyle())
          .hint("Copy the output")
      } content: {
        details(shown, output: output)
      } footer: {
        if let onAsk {
          Button("Ask about this") { ask(shown, onAsk) }
            .help("Quote this call in your next message")
        }
      }
    #else
      NavigationStack {
        details(shown, output: output)
          .pinnedBar(.bottom, inset: false) {
            if let onAsk {
              Button {
                ask(shown, onAsk)
              } label: {
                Text("Ask about this").fontWeight(.semibold).frame(maxWidth: .infinity, minHeight: 30)
              }
              .glassButton(prominent: true)
              .foregroundStyle(Palette.onAccent)
              .padding(.horizontal, 20)
            }
          }
          .navigationTitle(call.running ? "Running" : shown.label)
          .inlineBarTitle()
          .toolbar {
            ToolbarItem(placement: .barClose) {
              Button("Close", systemImage: "xmark") { dismiss() }
            }
            ToolbarItem(placement: .barTrailing) {
              Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(output) }
            }
          }
      }
      .drawer()
    #endif
  }

  private func ask(_ shown: ToolPresentation, _ onAsk: (String) -> Void) {
    onAsk("About the \(shown.label.lowercased()) call \(shown.command ?? shown.subject): ")
    dismiss()
  }

  private func details(_ shown: ToolPresentation, output: String) -> some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        if let command = shown.command {
          HStack(alignment: .firstTextBaseline, spacing: 0) {
            Text("$ ").font(.mono(ToolSheetLook.command, weight: .semibold)).foregroundStyle(Palette.dim)
            ShikiCodeText(text: command, language: "bash", fontSize: ToolSheetLook.command, weight: .semibold)
          }
          .textSelection(.enabled)
        } else if !ToolSheetLook.titled(shown) {
          Text(shown.subject).font(.mono(ToolSheetLook.subject, weight: .medium)).foregroundStyle(Palette.cyan)
            .textSelection(.enabled)
        }

        if !shown.diff.isEmpty { DiffLines(lines: shown.diff, path: shown.path) }

        if let images = call.result?.images, !images.isEmpty {
          Pictures(pictures: images.map(Picture.attached)).environment(
            \.pictureMessageID, call.result?.id ?? call.message.id)
        }

        if let input = shown.inputCode {
          Text(input.label).font(ChatFont.footnote.weight(.semibold)).foregroundStyle(Palette.muted)
          codePanel(input.code)
        }

        if !output.isEmpty {
          codePanel(shown.outputCode(output) ?? CodeHighlight.Request(text: output))
        }
      }
      .padding(ToolSheetLook.padding)
    }
    .scrollEdgeFades()
  }

  private func codePanel(_ code: CodeHighlight.Request) -> some View {
    ScrollView(.horizontal, showsIndicators: false) {
      ShikiCodeText(text: code.text, path: code.path, language: code.language, fontSize: 13)
        .textSelection(.enabled).padding(14).frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollEdgeFades(.horizontal)
    .background(Palette.panelDark, in: .rect(cornerRadius: ToolSheetLook.radius))
  }
}

private enum ToolSheetLook {
  #if os(macOS)
    static let command: CGFloat = 15
    static let subject: CGFloat = 14
    static let radius: CGFloat = 12
    static let padding = EdgeInsets(
      top: DrawerLook.side, leading: DrawerLook.side, bottom: 20, trailing: DrawerLook.side)

    static func titled(_ shown: ToolPresentation) -> Bool { shown.subject == shown.path }
  #else
    static let command: CGFloat = 17
    static let subject: CGFloat = 15
    static let radius: CGFloat = 14
    static let padding = EdgeInsets(top: 20, leading: 20, bottom: 20, trailing: 20)

    static func titled(_ shown: ToolPresentation) -> Bool { false }
  #endif
}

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

struct WorkingLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 8) {
      configuration.icon.font(.system(size: 6)).foregroundStyle(Palette.accent).symbolEffect(.pulse)
      configuration.title
    }
  }
}
