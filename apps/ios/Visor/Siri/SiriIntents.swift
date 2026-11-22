import AppIntents
import SwiftUI
import VisorKit

// These run in the app, where the session is. The widget extension doesn't build them, and
// `allowedExecutionTargets` keeps it that way if one moves to Shared.

/// "What needs me in Visor?": Needs you in words, as the server lists it, and its first rows in a
/// snippet with their main action and Open.
struct NeedsYouIntent: AppIntent {
  static let title: LocalizedStringResource = "What Needs You"
  static let description = IntentDescription("Says what's waiting on you in Visor, with Approve and Open.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background

  func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetIntent {
    let said = try await SiriData.needs().spoken

    return .result(
      dialog: IntentDialog(full: "\(said.full)", supporting: "\(said.short)"), snippetIntent: NeedsSnippetIntent())
  }
}

/// Draws Needs you for Siri. The system runs it again after each of its buttons, so it reads afresh
/// and changes nothing.
struct NeedsSnippetIntent: SnippetIntent {
  static let title: LocalizedStringResource = "Needs You"
  static let isDiscoverable = false
  static let allowedExecutionTargets: IntentExecutionTargets = .main

  func perform() async throws -> some IntentResult & ShowsSnippetView {
    let needs = try await SiriData.needs()

    return .result(view: NeedsSnippet(rows: Array(needs.rows.prefix(4)), total: needs.rows.count))
  }
}

/// "Start a Visor chat": asks what about, then starts it as Home's composer does.
struct StartChatIntent: AppIntent {
  static let title: LocalizedStringResource = "Start a Visor Chat"
  static let description = IntentDescription("Starts a chat in Visor about what you say.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background

  @Parameter(
    title: "About", description: "What Visor should look into",
    requestValueDialog: IntentDialog("What should the chat be about?"))
  var topic: String

  @MainActor
  func perform() async throws -> some IntentResult & ProvidesDialog {
    let started: StartedChat = try await SiriData.client().post("/api/chats", NewChat(content: topic))

    AppModel.shared.live.refreshNeeds()

    return .result(
      dialog: IntentDialog(
        full: "Started a chat in Visor. It's working on it.", supporting: "\(started.summary)"))
  }
}

/// "How's TEST-428 doing?": its stage, what it's doing and what it waits on.
struct ConversationStatusIntent: AppIntent {
  static let title: LocalizedStringResource = "Check a Visor Conversation"
  static let description = IntentDescription("Says a ticket's or chat's stage, what it's doing and what it waits on.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background

  @Parameter(title: "Conversation", requestValueDialog: IntentDialog("Which one?"))
  var target: ConversationEntity

  func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
    let ticket = try await SiriData.conversation(target.id)

    return .result(dialog: "\(ticket.spokenStatus)", view: ConversationSnippet(ticket: ticket))
  }
}

/// "Approve TEST-428": starts the stage Needs you offers to start, after Face ID and a yes.
struct ApproveConversationIntent: AppIntent {
  static let title: LocalizedStringResource = "Approve in Visor"
  static let description = IntentDescription("Approves the stage a ticket waits on, as Needs you's Approve does.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background
  // Approving starts work that changes code, so the phone unlocks first.
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation", requestValueDialog: IntentDialog("Which one should I approve?"))
  var target: ConversationEntity

  @MainActor
  func perform() async throws -> some IntentResult & ProvidesDialog {
    let name = target.name

    guard let action = try await SiriData.needs().approval(for: target.id) else {
      let ticket = try await SiriData.conversation(target.id)

      return .result(dialog: "\(name) has nothing to approve. \(ticket.spokenStatus)")
    }

    try await requestConfirmation(actionName: .continue, dialog: "\(action.label) for \(name)?")
    try await SiriData.client().send(AppModel.path(target.id, "approve"))
    AppModel.shared.live.refreshNeeds()

    return .result(dialog: "Approved. \(name) carries on.")
  }
}

/// Opens a conversation Spotlight or Siri found.
struct OpenConversationIntent: OpenIntent {
  static let title: LocalizedStringResource = "Open Visor Conversation"
  static let allowedExecutionTargets: IntentExecutionTargets = .main

  @Parameter(title: "Conversation") var target: ConversationEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    AppModel.shared.openFound(target.item.link)

    return .result()
  }
}

/// Opens a pull request Spotlight found on GitHub's screen.
struct OpenPullRequestIntent: OpenIntent {
  static let title: LocalizedStringResource = "Open Visor Pull Request"
  static let allowedExecutionTargets: IntentExecutionTargets = .main

  @Parameter(title: "Pull request") var target: PullRequestEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    AppModel.shared.openFound(target.item.link)

    return .result()
  }
}

/// Opens Todos for a todo Spotlight found.
struct OpenTodoIntent: OpenIntent {
  static let title: LocalizedStringResource = "Open Visor Todo"
  static let allowedExecutionTargets: IntentExecutionTargets = .main

  @Parameter(title: "Todo") var target: TodoEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    AppModel.shared.openFound(target.item.link)

    return .result()
  }
}
