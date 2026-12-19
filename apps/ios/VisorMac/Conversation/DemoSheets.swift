#if DEBUG
  import SwiftUI
  import VisorKit

  // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the VisorUITests screenshot walk
  /// `-VisorShow <name>` opens one of a conversation's sheets once it has loaded, so each can be captured: review,
  /// stagereview, pifork, subagent, commits, commit or discard.
  struct DemoSheets: ViewModifier {
    let model: ConversationModel
    let git: GitModel
    @Binding var forking: Bool
    @Binding var reviewing: DiffReview?
    @Binding var stageReview: Bool
    @Binding var agent: StageAgent?

    func body(content: Content) -> some View {
      content
        .task(id: [model.ticket?.key, model.ticket?.checkout, model.snapshot.map { _ in "loaded" }]) { await open() }
        .environment(model)
    }

    private func open() async {
      guard model.ticket != nil, model.snapshot != nil else { return }

      switch DemoMode.panel {
      case "review", "commits": if model.ticket?.checkout != nil, reviewing == nil { reviewing = DiffReview() }
      case "stagereview": stageReview = true
      case "pifork": forking = true
      case "subagent": agent = model.snapshot?.agents?.first
      case "commit": git.composingCommit = true
      case "discard":
        await git.refresh(model.client)
        if let path = git.status.value?.unstaged.first?.path { await git.ask(.discard([path]), model.client) }
      default: break
      }
    }
  }
#endif
