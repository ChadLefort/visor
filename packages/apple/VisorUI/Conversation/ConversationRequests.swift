import VisorKit

extension ConversationModel {
  func stopTurn() { perform("Couldn't stop") { [key] in try await $0.stop(key) } }

  func setMode(_ mode: WorkflowMode) {
    perform("Couldn't change the mode") { [key] in
      try await $0.setMode(mode, of: key)
    }
  }

  func setRuntime(_ runtime: WorkspaceRuntime, vm: String? = nil) {
    perform("Couldn't change the runtime") { [key] in
      try await $0.setWorkspaceRuntime(runtime, vm: vm, of: key)
    }
  }

  func choose(model: ModelOption? = nil, thinking: ThinkingLevel? = nil, fast: Bool? = nil) {
    guard let agent else { return }

    let model = model ?? agent.model

    guard
      let body = model.settings(
        thinking: thinking ?? agent.thinkingLevel, fast: fast ?? (model.fast == true ? agent.fast : nil))
    else { return }

    perform("Couldn't change the model") { [key] in
      try await $0.choose(body, for: key)
    }
  }

  func compact(_ instructions: String) {
    perform("Couldn't compact") { [key] in
      try await $0.compact(key, instructions: instructions)
    }
  }

  func sendNow(_ pending: PendingMessage) {
    perform("Couldn't send it now") { [key] in
      try await $0.sendNow(pending.id, in: key)
    }
  }

  func withdraw(_ pending: PendingMessage, restore: @escaping (WithdrawnMessage) -> Void) {
    perform("Couldn't take it back") { [key] in restore(try await $0.withdraw(pending.id, from: key)) }
  }

  func addTodo(_ subject: String) {
    perform("Couldn't add the todo") { [key] in
      try await $0.addTodo(subject, in: key)
    }
  }

  func stopShell(_ requestId: String) {
    perform("Couldn't stop the command") { [key] in try await $0.stopShell(requestId, in: key) }
  }
}
