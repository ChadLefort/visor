import SwiftUI
import VisorKit

/// All a chat's page keeps while the chat is open. The page's frame, its toolbar and drawer, stays from one chat to
/// the next and is handed the next chat's visit.
@Observable
final class ConversationVisit {
  let chat: OpenChat
  let draft: ConversationDraft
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
  var showsChecklist = false

  init(key: String, instance: LinkMember?, in session: QueryStore) {
    chat = RecentChats.shared.chat(key, on: instance, in: session)
    draft = ConversationDraft(key: key, instance: instance)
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

final class ConversationVisits {
  private var current: (key: String, instance: String?, session: QueryStore, visit: ConversationVisit)?

  func visit(_ key: String, on instance: LinkMember?, in session: QueryStore) -> ConversationVisit {
    if let current, current.key == key, current.instance == instance?.id, current.session === session {
      return current.visit
    }

    let visit = ConversationVisit(key: key, instance: instance, in: session)

    current = (key, instance?.id, session, visit)

    return visit
  }
}
