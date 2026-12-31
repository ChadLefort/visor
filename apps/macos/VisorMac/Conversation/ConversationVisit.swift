import SwiftUI
import VisorKit

@Observable
final class ConversationVisit {
  let chat: OpenChat
  let draft: ComposerDraft
  let git: GitModel
  let review: ReviewDiff
  var prompt: ConversationPrompt?
  var reviewing: DiffReview?
  var diff: EditorBridge?
  var comparing = false
  var pickingReviewCommit = false
  var readingTranscript = false
  var forking = false
  var linking = false
  var agent: StageAgent?
  var commit: GitCommitRef?
  var showsChecklist = false

  init(key: String, instance: LinkMember?, in session: QueryStore) {
    chat = RecentChats.shared.chat(key, on: instance, in: session)
    draft = ComposerDraft(key: DraftStore.chatKey(key, instance: instance?.id))
    git = GitModel(target: .conversation(key))
    review = ReviewDiff(key: key)
  }

  var id: ObjectIdentifier { ObjectIdentifier(self) }

  var model: ConversationModel { chat.model }

  var reviewAwaited: Bool { model.ticket?.awaitsReview == true && model.ticket?.status != .blocked }

  var showsReview: Bool {
    guard model.instance == nil, model.ticket?.checkout != nil, !readingTranscript, reviewing == nil else {
      return false
    }

    return reviewAwaited
  }

  var showsDiff: Bool { showsReview || reviewing != nil }

  func closeChecklist() {
    DeskMotion.panel { showsChecklist = false }
  }

  func dismissChecklist() -> Bool {
    guard showsChecklist else { return false }

    closeChecklist()

    return true
  }

  func addRun() { draft.text = Split.addingRun(to: draft.text) }
}

// oxlint-disable-next-line visor/comments -- SwiftUI drops a page's @State when its pane moves between the split view and the canvas, so a pane's chats live here
final class PaneConversations {
  private var visits: [Route: (session: QueryStore, visit: ConversationVisit)] = [:]

  func visit(_ key: String, on instance: LinkMember?, in session: QueryStore) -> ConversationVisit {
    let route = instance.map { Route.linked(key, $0) } ?? .conversation(key)

    if let kept = visits[route], kept.session === session { return kept.visit }

    let visit = ConversationVisit(key: key, instance: instance, in: session)

    visits[route] = (session, visit)

    return visit
  }

  func opens(_ route: Route) -> Bool {
    switch route {
    case .conversation, .linked: visits[route] == nil
    default: false
    }
  }

  func leave(for path: [Route]) { visits = visits.filter { path.contains($0.key) } }
}

final class ConversationVisits {
  private var current: (key: String, instance: String?, session: QueryStore, visit: ConversationVisit)?

  func visit(
    _ key: String, on instance: LinkMember?, in session: QueryStore, of pane: @autoclosure () -> PaneModel
  ) -> ConversationVisit {
    if let current, current.key == key, current.instance == instance?.id, current.session === session {
      return current.visit
    }

    let visit = pane().conversations.visit(key, on: instance, in: session)

    current = (key, instance?.id, session, visit)

    return visit
  }
}
