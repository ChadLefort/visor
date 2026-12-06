import SwiftUI
import VisorKit

struct TimelineRow: View {
  @Environment(ConversationModel.self) private var model
  @Environment(ReplyVoice.self) private var voice: ReplyVoice?
  let item: TimelineItem
  let lastBatch: Bool

  var body: some View {
    let ask: (String) -> Void = { model.send($0) }
    let comment = ReplyComment(conversation: model.key) { model.quote = Quote.kept($0) }
    let listen = { (message: Message) in
      model.voiceRoles[message.id] == nil ? nil : voice?.listening(to: message.id, on: model.client)
    }

    let artifacts = item.claudeArtifacts(latest: model.snapshot?.latestClaudeArtifacts ?? [:])

    switch item {
    case .batch(_, let calls):
      ToolBatchView(calls: calls, working: lastBatch && model.working, onAsk: ask)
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
          ShellMessage(shell: shell)
        } else if message.isReport {
          NoteMessage(message: message)
        } else if message.isInstructions {
          InstructionsRow(message: message, stage: message.workflowStage.map { model.ticket?.stageName($0) ?? $0 })
        } else {
          UserBubble(message: message)
        }
      case .assistant:
        if let thinking = message.thinking {
          ThinkingTrace(text: thinking)
        } else if let reply = model.replies?.stored[message.id], !message.text.isEmpty {
          TypingReply(typing: model.typing(reply), text: message.text, images: message.images ?? [], ended: true)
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
          ToolBatchView(calls: [ToolCall(message: message, live: nil, result: nil)], working: false, onAsk: ask)
        }
      }
    }
  }
}

struct UserBubble: View {
  @Environment(AppModel.self) private var app
  let message: Message

  var body: some View {
    let split = MessagePick.split(text: message.text, images: message.images ?? [])

    HStack(alignment: .top, spacing: 10) {
      Spacer(minLength: 40)

      VStack(alignment: .leading, spacing: 10) {
        if let note = VoiceNote(split.text) {
          VoiceNoteView(note: note)
        } else if !split.text.isEmpty {
          MessageWithFiles(text: split.text)
        }

        if !split.images.isEmpty { Pictures(pictures: split.images.map(Picture.attached)) }

        if !split.picks.isEmpty { PickCards(picks: split.picks) }
      }
      .padding(.horizontal, 14)
      .padding(.vertical, 10)
      .background(Palette.panelLight, in: .rect(cornerRadius: 18))

      if app.ownerPhoto != nil { AccountAvatar(owner: app.owner, size: 26).padding(.top, 2) }
    }
  }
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

extension AssistantRow where Avatar == MascotMark {
  init(assistantName: String = "Visor", @ViewBuilder content: () -> Content) {
    self.init(assistantName: assistantName, avatar: { MascotMark() }, content: content)
  }
}

private enum AssistantMark {
  static let size: CGFloat = 26
  static let gap: CGFloat = 12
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

  fileprivate init(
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
        if showsName {
          Text(assistantName)
            .font(.caption.weight(.semibold))
            .foregroundStyle(Palette.muted)
        }

        if !text.isEmpty { MarkdownText(text: text, images: .local) }

        if !images.isEmpty { Pictures(pictures: images.map(Picture.attached)) }

        if !text.isEmpty { ListenButton(text: text) }
      }
    }
  }
}

extension AssistantMessage where Avatar == MascotMark {
  init(text: String, images: [ImageAttachment] = [], assistantName: String = "Visor") {
    self.init(
      text: text, images: images, assistantName: assistantName, showsName: assistantName != "Visor",
      avatar: { MascotMark() })
  }
}

struct StandaloneTool: View {
  let call: ToolCall
  var onAsk: ((String) -> Void)?
  @State private var shown = false

  var body: some View {
    if let result = call.result, let note = VoiceNote(ToolPresentation.readable(result.text)) {
      VoiceNoteView(note: note).underAssistant()
    } else if (call.result?.images ?? []).isEmpty {
      ToolCallRow(call: call)
        .onTapGesture { shown = true }
        .background(Palette.panel, in: .rect(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.borderSubtle))
        .underAssistant()
        .sheet(isPresented: $shown) { ToolSheet(call: call, onAsk: onAsk) }
    } else {
      VStack(alignment: .leading, spacing: 4) {
        if let images = call.result?.images, !images.isEmpty {
          Pictures(pictures: images.map(Picture.attached)).underAssistant()
        }

        ToolBatchView(calls: [call], working: false, onAsk: onAsk)
      }
    }
  }
}

struct NoteMessage: View {
  let message: Message

  var body: some View {
    let isError = message.error == true

    VStack(alignment: .leading, spacing: 6) {
      Label(
        isError ? "Error" : (message.agent.map { "\($0.capitalized) reported" } ?? "Visor"),
        systemImage: isError ? "exclamationmark.triangle.fill" : (message.isReport ? "person.2" : "info.circle")
      )
      .font(.footnote.weight(.semibold))
      .foregroundStyle(isError ? Palette.red : Palette.muted)

      if isError {
        Text(message.text)
          .font(.subheadline)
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

struct ToolBatchView: View {
  let calls: [ToolCall]
  let working: Bool
  var onAsk: ((String) -> Void)?
  @State private var open: Bool?
  @State private var shown: ToolCall?

  var body: some View {
    let expanded = open ?? working

    VStack(alignment: .leading, spacing: 0) {
      Button {
        withAnimation(.snappy) { open = !expanded }
      } label: {
        HStack(spacing: 10) {
          if calls.contains(where: \.running) {
            ProgressView().controlSize(.small).tint(Palette.accent)
          } else if calls.contains(where: \.failed) {
            Image(systemName: "xmark").foregroundStyle(Palette.red)
          } else {
            Image(systemName: "checkmark").foregroundStyle(Palette.green)
          }

          Text(calls.contains(where: \.running) ? Timeline.workingSummary(calls) : Timeline.summary(calls))
            .font(.subheadline.weight(.medium))
            .foregroundStyle(expanded ? Palette.text : Palette.muted)
            .lineLimit(1)

          Spacer(minLength: 0)

          Image(systemName: expanded ? "chevron.down" : "chevron.right")
            .font(.caption.weight(.semibold))
            .foregroundStyle(Palette.dim)
        }
        .padding(.horizontal, expanded ? 14 : 0)
        .padding(.vertical, 12)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      if expanded {
        ForEach(calls) { call in
          Divider().overlay(Palette.borderSubtle)
          ToolCallRow(call: call).onTapGesture { shown = call }
        }
      }
    }
    .background(expanded ? Palette.panel : .clear, in: .rect(cornerRadius: 14))
    .overlay { if expanded { RoundedRectangle(cornerRadius: 14).stroke(Palette.borderSubtle) } }
    .underAssistant()
    .sheet(item: $shown) { call in ToolSheet(call: call, onAsk: onAsk) }
  }
}

struct ToolCallRow: View {
  let call: ToolCall

  var body: some View {
    let shown = ToolPresentation(call)

    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 10) {
        Group {
          if call.running {
            ProgressView().controlSize(.mini).tint(Palette.accent)
          } else if call.failed {
            Image(systemName: "xmark").foregroundStyle(Palette.red)
          } else if shown.command != nil {
            Image(systemName: "checkmark").foregroundStyle(Palette.green)
          } else {
            Image(systemName: shown.icon).foregroundStyle(Palette.dim)
          }
        }
        .font(.footnote.weight(.semibold))
        .frame(width: 16)

        if let command = shown.command {
          Text(command).font(.mono(14)).foregroundStyle(Palette.text).lineLimit(1)
        } else {
          Text(shown.label).font(.subheadline).foregroundStyle(Palette.muted)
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
        Text(shown.note).font(.footnote).foregroundStyle(Palette.red).lineLimit(2)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 11)
    .contentShape(.rect)
  }
}

struct DiffLines: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let lines: [ToolPresentation.DiffLine]
  var path: String?
  @State private var highlight: CodeHighlight?

  var body: some View {
    let source = lines.map(\.text).joined(separator: "\n")
    let targetClient = mediaClient.client(or: app.client)
    let taskKey =
      "\(targetClient?.server.origin.absoluteString ?? ""):\(path ?? ""):\(ThemeStore.shared.theme.id):\(source.hashValue)"

    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
        let marker = line.kind == .added ? "+ " : line.kind == .removed ? "- " : "  "
        let tone = line.kind == .added ? Palette.green : line.kind == .removed ? Palette.red : Palette.muted

        HStack(alignment: .top, spacing: 0) {
          Text(marker).foregroundStyle(tone)

          if let colored = highlight?.attributed(line: index, text: line.text, fontSize: 13) {
            Text(colored)
          } else {
            Text(line.text).foregroundStyle(tone)
          }
        }
        .font(.mono(13))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 8)
        .padding(.vertical, 2)
        .background(
          line.kind == .added ? Palette.green.opacity(0.1) : line.kind == .removed ? Palette.red.opacity(0.1) : .clear
        )
      }
    }
    .clipShape(.rect(cornerRadius: 8))
    .task(id: taskKey) {
      guard let path, !source.isEmpty else {
        highlight = nil

        return
      }

      highlight = await Highlighter.highlight(.init(text: source, path: path), client: targetClient)
    }
  }
}

struct StageReportCard: View {
  let report: StageReport
  let ticket: Ticket?

  var body: some View {
    let stage = report.stage.map { ticket?.stageName($0) ?? $0 } ?? "Stage"

    VStack(alignment: .leading, spacing: 8) {
      Label("\(stage) \(report.outcome)", systemImage: report.blocked ? "exclamationmark.circle" : "flag")
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(report.blocked ? Palette.red : Palette.accent)

      if let summary = report.summary {
        MarkdownText(text: summary)
      }
    }
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .panel(radius: 14)
    .underAssistant()
  }
}

struct ToolSheet: View {
  let call: ToolCall
  var onAsk: ((String) -> Void)?
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    let shown = ToolPresentation(call)
    let output = shown.output

    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          if let command = shown.command {
            HStack(alignment: .firstTextBaseline, spacing: 0) {
              Text("$ ").font(.mono(17, weight: .semibold)).foregroundStyle(Palette.dim)
              ShikiCodeText(text: command, language: "bash", fontSize: 17, weight: .semibold)
            }
            .textSelection(.enabled)
          } else {
            Text(shown.subject).font(.mono(15, weight: .medium)).foregroundStyle(Palette.cyan).textSelection(.enabled)
          }

          if !shown.diff.isEmpty { DiffLines(lines: shown.diff, path: shown.path) }

          if let images = call.result?.images, !images.isEmpty { Pictures(pictures: images.map(Picture.attached)) }

          if !output.isEmpty {
            let outputLanguage = Self.outputLanguage(output, path: shown.path)

            ScrollView(.horizontal, showsIndicators: false) {
              ShikiCodeText(
                text: output,
                path: outputLanguage == nil ? shown.path : nil,
                language: outputLanguage,
                fontSize: 13
              )
              .textSelection(.enabled)
              .padding(14)
              .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(Palette.panelDark, in: .rect(cornerRadius: 14))
          }
        }
        .padding(20)
      }
      .pinnedBar(.bottom, inset: false) {
        if let onAsk {
          Button {
            onAsk("About the \(shown.label.lowercased()) call \(shown.command ?? shown.subject): ")
            dismiss()
          } label: {
            Text("Ask about this").fontWeight(.semibold).frame(maxWidth: .infinity, minHeight: 30)
          }
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
          .padding(.horizontal, 20)
        }
      }
      .navigationTitle(call.running ? "Running" : shown.label)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = output }
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private static func outputLanguage(_ output: String, path: String?) -> String? {
    guard path == nil else { return nil }

    let trimmed = output.trimmingCharacters(in: .whitespacesAndNewlines)

    if (trimmed.hasPrefix("{") && trimmed.hasSuffix("}")) || (trimmed.hasPrefix("[") && trimmed.hasSuffix("]")) {
      return "json"
    }

    return nil
  }
}

struct ShellMessage: View {
  let shell: Message.ShellCommand

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        if shell.running {
          ProgressView().controlSize(.mini).tint(Palette.accent)
        } else {
          Image(systemName: shell.exitCode == 0 ? "checkmark" : "xmark")
            .foregroundStyle(shell.exitCode == 0 ? Palette.green : Palette.red)
        }

        Text("$ " + shell.command).font(.mono(14, weight: .medium)).foregroundStyle(Palette.text).lineLimit(2)
      }

      if !shell.output.isEmpty {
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
}

struct TranscriptGhost: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 18) {
      ForEach(0..<2, id: \.self) { turn in
        HStack {
          Spacer(minLength: 40)
          Text(GhostSamples.line(turn + 1))
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Palette.panelLight, in: .rect(cornerRadius: 18))
        }
        .ghost(turn * 2, label: turn == 0 ? "Loading the conversation" : nil)

        HStack(alignment: .top, spacing: 12) {
          Circle().fill(Palette.border).frame(width: 26, height: 26)
          Text(GhostSamples.line(turn) + ". " + GhostSamples.line(turn + 3) + ". " + GhostSamples.line(turn + 5))
        }
        .ghost(turn * 2 + 1)
      }
    }
  }
}

struct PendingText: View {
  let text: String

  var body: some View {
    MessageWithFiles(text: text)
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 14).padding(.vertical, 10)
      .background(Palette.panel.opacity(0.6), in: .rect(cornerRadius: 18))
  }
}

struct PendingBubble: View {
  let pending: PendingMessage
  let sendNow: () -> Void
  let withdraw: () -> Void

  var body: some View {
    VStack(alignment: .trailing, spacing: 6) {
      PendingText(text: pending.text)
        .contextMenu {
          Button("Send now", systemImage: "paperplane", action: sendNow)
          Button("Withdraw", systemImage: "arrow.uturn.backward", action: withdraw)
        }

      HStack(spacing: 14) {
        Text(pending.steers ? "Queued to steer" : "Queued for after this turn").foregroundStyle(Palette.dim)
        Button("Send now", action: sendNow).foregroundStyle(Palette.accent)
        Button("Withdraw", action: withdraw).foregroundStyle(Palette.muted)
      }
      .font(.caption)
      .buttonStyle(.plain)
    }
    .frame(maxWidth: .infinity, alignment: .trailing)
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

struct InstructionsRow: View {
  let message: Message
  let stage: String?
  @State private var open = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Button {
        withAnimation(.snappy) { open.toggle() }
      } label: {
        HStack(spacing: 8) {
          Image(systemName: "list.bullet.rectangle").foregroundStyle(Palette.dim)
          Text(stage.map { "\($0) instructions" } ?? "Instructions").font(.subheadline).foregroundStyle(Palette.muted)
          Image(systemName: open ? "chevron.down" : "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(
            Palette.dim)
        }
      }
      .buttonStyle(.plain)

      if open {
        MarkdownText(text: message.text)
          .padding(14)
          .background(Palette.panelDark, in: .rect(cornerRadius: 14))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
