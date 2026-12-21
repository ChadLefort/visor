#if DEBUG
  import SwiftUI
  import VisorKit

  // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the VisorUITests screenshot walk
  /// `-VisorShow <name>` opens one of a conversation's sheets or drawers once it has loaded, so each can be captured:
  /// review, stagereview, pifork, subagent, commits, commit or discard here, and tool, toolinline, artifact, split or
  /// sidechat from the conversation's pane.
  struct DemoSheets: ViewModifier {
    @Environment(AppModel.self) private var app
    let model: ConversationModel
    let git: GitModel
    @Binding var forking: Bool
    @Binding var reviewing: DiffReview?
    @Binding var stageReview: Bool
    @Binding var agent: StageAgent?
    @Binding var showsChecklist: Bool

    func body(content: Content) -> some View {
      content
        .task(id: [model.ticket?.key, model.ticket?.checkout, model.snapshot.map { _ in "loaded" }]) { await open() }
    }

    private func open() async {
      guard model.ticket != nil, model.snapshot != nil else { return }

      switch DemoMode.panel {
      case "review", "commits": if model.ticket?.checkout != nil, reviewing == nil { reviewing = DiffReview() }
      case "stagereview": stageReview = true
      case "pifork": forking = true
      case "subagent": agent = model.snapshot?.agents?.first
      case "checklist": showsChecklist = true
      case "commit": git.composingCommit = true
      case "discard":
        await git.refresh(model.client.map { app.queries(for: $0) })
        if let path = git.status.value?.unstaged.first?.path { await git.ask(.discard([path]), model.client) }
      default: break
      }
    }
  }

  struct PaneDemos: ViewModifier {
    let model: ConversationModel
    @Binding var splitting: Bool
    @Binding var sideChat: String?
    @Environment(TranscriptRowState.self) private var rows
    @Environment(\.openArtifact) private var openArtifact
    @Environment(\.closeDrawer) private var inDrawer

    func body(content: Content) -> some View {
      content.task(id: [model.snapshot == nil ? "" : "loaded", model.snapshot?.artifacts?.first?.id ?? ""]) { open() }
    }

    private func open() {
      guard inDrawer == nil, let snapshot = model.snapshot else { return }

      switch DemoMode.panel {
      case "tool": if let call = tool(snapshot.messages, last: false) { rows.show(call) { model.send($0) } }
      case "toolinline":
        if let call = tool(snapshot.messages, last: true), !rows.isOpen(ToolBatchView.key([call])) {
          rows.toggle(ToolBatchView.key([call]))
        }
      case "artifact": if let id = snapshot.artifacts?.first?.id { openArtifact?.open(id) }
      case "split": splitting = true
      case "sidechat": sideChat = "Which breakpoints does the chamber board use?"
      default: break
      }
    }

    private func tool(_ messages: [Message], last: Bool) -> ToolCall? {
      let calls = messages.filter { $0.toolPhase == "call" }

      guard let call = last ? calls.last : calls.first else { return nil }

      return ToolCall(
        message: call, live: nil,
        result: messages.first { $0.role == .tool && $0.toolCallId == call.toolCallId && $0.id != call.id })
    }
  }
#endif
