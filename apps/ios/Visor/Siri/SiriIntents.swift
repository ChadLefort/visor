import AppIntents
import SwiftUI
import VisorKit

// These run in the app, where the session is. The widget extension doesn't build them.

struct NeedsYouIntent: AppIntent {
  static let title: LocalizedStringResource = "What Needs You"
  static let description: IntentDescription? = IntentDescription(
    "Says what's waiting on you in Visor, with Approve and Open.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background
  // It reads or acts on what the owner's agents do, so a locked phone has to unlock first.
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  func perform() async throws -> some IntentResult & ReturnsValue<[NeedEntity]> & ProvidesDialog & ShowsSnippetIntent {
    let needs = try await SiriData.needs()
    let dashboard = try? await SiriData.dashboard()
    let entities = needs.rows.map { row in
      let conversation = row.conversation.map { key in
        if let ticket = dashboard?.conversation(key) {
          return ConversationEntity(SearchItems.item(ticket))
        }

        return ConversationEntity(SearchItems.needConversation(row, key: key))
      }

      return NeedEntity(row, conversation: conversation)
    }
    let said = needs.spoken

    return .result(
      value: entities,
      dialog: IntentDialog(full: "\(said.full)", supporting: "\(said.short)"),
      snippetIntent: NeedsSnippetIntent())
  }
}

/// Draws Needs you for Siri. The system runs it again after each of its buttons, so it reads afresh
/// and changes nothing.
struct NeedsSnippetIntent: SnippetIntent {
  static let title: LocalizedStringResource = "Needs You"
  static let isDiscoverable = false
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  func perform() async throws -> some IntentResult & ShowsSnippetView {
    let needs = try await SiriData.needs()

    return .result(view: NeedsSnippet(rows: Array(needs.rows.prefix(4)), total: needs.rows.count))
  }
}

struct StartChatIntent: AppIntent {
  static let title: LocalizedStringResource = "Start a Visor Chat"
  static let description: IntentDescription? = IntentDescription("Starts a chat in Visor about what you say.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background
  // A chat runs commands on the owner's machine, so a locked phone has to unlock first.
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(
    title: "About", description: "What Visor should look into",
    requestValueDialog: IntentDialog("What should the chat be about?"))
  var topic: String

  nonisolated static var parameterSummary: some ParameterSummary {
    Summary("Start a Visor chat about \(\.$topic)")
  }

  @MainActor
  func perform() async throws -> some IntentResult & ReturnsValue<ConversationEntity> & ProvidesDialog {
    let started = try await SiriData.client().startChat(NewChat(content: topic))
    let entity = ConversationEntity(SearchItems.started(started))

    return .result(
      value: entity,
      dialog: IntentDialog(
        full: "Started a chat in Visor. It's working on it.", supporting: "\(started.summary)"))
  }
}

struct ConversationStatusIntent: AppIntent {
  static let title: LocalizedStringResource = "Check a Visor Conversation"
  static let description: IntentDescription? = IntentDescription(
    "Says a ticket's or chat's stage, what it's doing and what it waits on.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation", requestValueDialog: IntentDialog("Which one?"))
  var target: ConversationEntity

  nonisolated static var parameterSummary: some ParameterSummary {
    Summary("Check status of \(\.$target)")
  }

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog & ShowsSnippetView {
    let ticket = try await SiriData.conversation(target.id)
    let status = ticket.spokenStatus

    return .result(value: status, dialog: "\(status)", view: ConversationSnippet(ticket: ticket))
  }
}

struct ApproveConversationIntent: AppIntent {
  static let title: LocalizedStringResource = "Approve in Visor"
  static let description: IntentDescription? = IntentDescription(
    "Approves the stage a ticket waits on, as Needs you's Approve does.")
  static let allowedExecutionTargets: IntentExecutionTargets = .main
  static let supportedModes: IntentModes = .background
  // Approving starts work that changes code, so the phone unlocks first.
  static let authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

  @Parameter(title: "Conversation", requestValueDialog: IntentDialog("Which one should I approve?"))
  var target: ConversationEntity

  nonisolated static var parameterSummary: some ParameterSummary {
    Summary("Approve \(\.$target) in Visor")
  }

  @MainActor
  func perform() async throws -> some IntentResult & ReturnsValue<ConversationEntity?> & ProvidesDialog {
    let name = target.name

    guard let action = try await SiriData.needs().approval(for: target.id), let stage = action.stage else {
      let ticket = try await SiriData.conversation(target.id)

      return .result(value: nil, dialog: "\(name) has nothing to approve. \(ticket.spokenStatus)")
    }

    try await requestConfirmation(actionName: .continue, dialog: "\(action.label) for \(name)?")
    let client = try SiriData.client()

    try await AppModel.shared.approve(target.id, stage: stage, on: client)
    await Surfaces.refresh(on: client)

    return .result(value: target, dialog: "Approved. \(name) carries on.")
  }
}

struct OpenConversationIntent: OpenIntent {
  static let title: LocalizedStringResource = "Open Visor Conversation"
  static let allowedExecutionTargets: IntentExecutionTargets = .main

  @Parameter(title: "Conversation") var target: ConversationEntity

  nonisolated static var parameterSummary: some ParameterSummary {
    Summary("Open \(\.$target)")
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    AppModel.shared.openFound(target.item.link)

    return .result()
  }
}

struct OpenPullRequestIntent: OpenIntent {
  static let title: LocalizedStringResource = "Open Visor Pull Request"
  static let allowedExecutionTargets: IntentExecutionTargets = .main

  @Parameter(title: "Pull request") var target: PullRequestEntity

  nonisolated static var parameterSummary: some ParameterSummary {
    Summary("Open \(\.$target)")
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    AppModel.shared.openFound(target.item.link)

    return .result()
  }
}

struct OpenTodoIntent: OpenIntent {
  static let title: LocalizedStringResource = "Open Visor Todo"
  static let allowedExecutionTargets: IntentExecutionTargets = .main

  @Parameter(title: "Todo") var target: TodoEntity

  nonisolated static var parameterSummary: some ParameterSummary {
    Summary("Open \(\.$target)")
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    AppModel.shared.openFound(target.item.link)

    return .result()
  }
}
