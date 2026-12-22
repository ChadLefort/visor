import SwiftUI
import VisorKit

@MainActor @Observable
final class ProposalEditing<Edit: ProposalEdit> {
  private(set) var starting = false
  private(set) var problem: String?
  private var draft = ProposalDraft<Edit>()
  private var unsaved: Edit?
  @ObservationIgnored private var pause: Task<Void, Never>?
  @ObservationIgnored private var sending: Task<Void, any Error>?

  func edit(over proposed: Edit) -> Edit { draft.edit(over: proposed) }

  func change(to edit: Edit, over proposed: Edit, in model: ConversationModel) {
    draft.change(to: edit, over: proposed)
    problem = nil
    pause?.cancel()
    unsaved = edit.problem == nil ? edit : nil
    pause = Task {
      try? await Task.sleep(for: .milliseconds(700))

      if !Task.isCancelled { await saveNow(in: model) }
    }
  }

  func saveNow(in model: ConversationModel) async {
    do { try await save(in: model) } catch { problem = error.localizedDescription }
  }

  func discard() {
    pause?.cancel()
    unsaved = nil
  }

  func start(_ edit: Edit, in model: ConversationModel) async -> Bool {
    guard let client = model.client else { return false }

    starting = true
    problem = nil
    defer { starting = false }

    do {
      try await save(in: model)
      try await client.start(edit, in: model.key)

      return true
    } catch {
      problem = error.localizedDescription

      return false
    }
  }

  private func save(in model: ConversationModel) async throws {
    pause?.cancel()

    guard let edit = unsaved, let client = model.client else { return }

    let before = sending
    let key = model.key

    unsaved = nil

    if let proposed = model.snapshot.flatMap(Edit.init(proposedIn:)) { draft.sends(edit, over: proposed) }

    let saving = Task {
      _ = await before?.result
      try await client.save(edit, in: key)
    }

    sending = saving

    do {
      try await saving.value
    } catch {
      unsaved = unsaved ?? edit
      throw error
    }
  }
}
