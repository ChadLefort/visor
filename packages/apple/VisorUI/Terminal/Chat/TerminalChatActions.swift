import Foundation
import VisorKit

struct TerminalChatActions {
  let app: AppModel
  let model: TerminalChatModel
  let session: TerminalSession
  let openTerminal: () -> Void

  private var harness: String? { model.snapshot?.harness }

  func commands(skills: [TerminalMenuItem]) -> [SlashCommand] {
    SlashCommands.terminal(harness: harness, skills: skills, app: app, type: type, show: openTerminal)
  }

  func switchModel(_ modelId: String) {
    guard let command = TerminalChatSnapshot.modelSwitchCommand(modelId, harness: harness) else {
      return openModelPicker()
    }

    Task { if await typed(command) { model.noteModelSwitch(modelId) } }
  }

  func openModelPicker() {
    type(TerminalChatSnapshot.modelPickerCommand(harness: harness))
    openTerminal()
  }

  // oxlint-disable-next-line visor/comments -- what the agents' own thinking command does without a level
  /// An empty level opens the agent's own thinking picker.
  func setThinking(_ level: String) {
    SlashCommands.terminalThinking(harness: harness, level, app: app, type: type, show: openTerminal)
  }

  func selectSession(_ sessionId: String) {
    let snapshot = model.snapshot

    guard snapshot?.sessionId != sessionId else { return }

    // oxlint-disable-next-line visor/comments -- an agent CLI reads typed keys as its input while it works
    guard snapshot?.status != .working else {
      app.failure = "\(snapshot?.agentName ?? "The agent") is working. Switch sessions once it's done."

      return
    }

    guard let command = TerminalChatSnapshot.resumeSessionCommand(harness: harness, sessionId: sessionId)
    else { return openResumePicker() }

    model.selectSession(sessionId)

    Task { if await !typed(command) { model.selectSession(snapshot?.sessionId) } }
  }

  func openResumePicker() {
    type(TerminalChatSnapshot.resumePickerCommand(harness: harness))
    openTerminal()
  }

  func compact(_ focus: String) {
    let trimmed = focus.trimmingCharacters(in: .whitespacesAndNewlines)
    let base = TerminalChatSnapshot.compactCommand

    type(trimmed.isEmpty ? base : "\(base) \(trimmed)")
  }

  func answerBlocked(_ action: RexRespondAction) async -> Bool {
    do {
      if try await model.respond(action) { return true }

      app.failure = "The terminal is asking something else now. Check it there."
    } catch {
      app.failure = "Couldn't answer the terminal: \(error.localizedDescription)"
    }

    return false
  }

  private func type(_ command: String) {
    Task { _ = await typed(command) }
  }

  private func typed(_ command: String) async -> Bool {
    await session.send(steps: [.paste(command), .key(.enter)])
  }
}
