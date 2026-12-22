import SwiftUI
import VisorKit

@MainActor @Observable
final class SplitEditing {
  private(set) var starting = false
  private(set) var problem: String?
  private var draft = SplitDraft()
  private var unsaved: [SplitLine]?
  @ObservationIgnored private var pause: Task<Void, Never>?
  @ObservationIgnored private var sending: Task<Void, any Error>?

  func lines(over proposed: [SplitLine]) -> [SplitLine] { draft.lines(over: proposed) }

  func change(to lines: [SplitLine], over proposed: [SplitLine], in model: ConversationModel) {
    draft.change(to: lines, over: proposed)
    unsaved = lines
    problem = nil
    pause?.cancel()
    pause = Task {
      try? await Task.sleep(for: .milliseconds(700))

      if !Task.isCancelled { await saveNow(in: model) }
    }
  }

  func saveNow(in model: ConversationModel) async {
    do { try await save(in: model) } catch { problem = error.localizedDescription }
  }

  func start(_ lines: [SplitLine], in model: ConversationModel) async -> Bool {
    guard let client = model.client else { return false }

    starting = true
    problem = nil
    defer { starting = false }

    do {
      try await save(in: model)
      try await client.startSplit(model.key, lines: lines)

      return true
    } catch {
      problem = error.localizedDescription

      return false
    }
  }

  private func save(in model: ConversationModel) async throws {
    pause?.cancel()

    guard let lines = unsaved, let client = model.client else { return }

    let before = sending
    let key = model.key

    unsaved = nil
    draft.sends(lines, over: model.snapshot?.split?.proposal?.lines ?? [])

    let saving = Task {
      _ = await before?.result
      try await client.editSplit(key, lines: lines)
    }

    sending = saving

    do {
      try await saving.value
    } catch {
      unsaved = unsaved ?? lines
      throw error
    }
  }
}
