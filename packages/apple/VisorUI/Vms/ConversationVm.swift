import VisorKit

struct ChatVm {
  var state: VmState?
  var stopped = false
  var starting = false
}

extension ConversationModel {
  var starting: Ticket.Starting? { loaded ? nil : ticket?.starting }

  var vmNotice: VmState? {
    guard starting == nil else { return nil }

    return vm.stopped ? vm.state ?? .stopped : loaded ? nil : vm.state
  }

  var opener: Ticket.Starting? { loaded ? nil : lastStarting }

  var opening: Bool { !loaded && opener == nil && vmNotice == nil }

  var trouble: StreamTrouble? { starting == nil && vmNotice == nil ? status.trouble : nil }

  var shownActivity: ResponseActivity? {
    opener == nil ? activity : ResponseActivity(id: "starting", since: ticket?.createdAt)
  }

  func attempt<T>(
    _ what: String, on client: VisorClient, in app: AppModel, _ action: (VisorClient) async throws -> T
  ) async -> T? {
    await app.attempt(what, on: client) {
      do {
        return try await action($0)
      } catch let error as VisorError where error.vmStopped {
        vm.stopped = true

        throw CancellationError()
      }
    }
  }

  func startVm() {
    guard !vm.starting, let client, let app else { return }

    vm.starting = true

    Task {
      defer { vm.starting = false }

      let started: Void? = await app.attempt(VmWords.shared.startFailed, on: client) { [key] in
        try await $0.startAgain(key)
      }

      guard started != nil else { return }

      vm.stopped = false
      reconnect()
    }
  }
}
