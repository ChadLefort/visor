import Observation
import VisorKit

@Observable
final class JiraLoginForm {
  enum Work { case checking, disconnecting }

  var draft = JiraLoginDraft()
  private(set) var work: Work?
  private(set) var problem: String?
  private(set) var saved: JiraConnection?

  var canSave: Bool { work == nil && draft.canSave(over: saved) }

  func show(_ connection: JiraConnection) {
    if draft == JiraLoginDraft(saved?.login) { draft = JiraLoginDraft(connection.login) }

    saved = connection
  }

  func reset() {
    draft = JiraLoginDraft(saved?.login)
    problem = nil
  }

  func save(_ app: AppModel) async -> Bool {
    guard canSave else { return false }

    return await send(draft.update, .checking, app)
  }

  func disconnect(_ app: AppModel) async { _ = await send(.disconnect, .disconnecting, app) }

  private func send(_ update: JiraLoginUpdate, _ work: Work, _ app: AppModel) async -> Bool {
    let queries = app.queries

    self.work = work
    problem = nil
    defer { self.work = nil }

    do {
      let answer = try await queries.mutate(JiraService.save(update))

      await queries[SettingsService.snapshot].refresh()

      saved = answer
      draft = JiraLoginDraft(answer.login)
      Task {
        if answer.connected { await queries[JiraService.boardList].load() }
      }
      Task {
        await app.live.refresh()
      }

      return true
    } catch {
      problem = VisorError.reaching(queries.client?.host ?? "Visor", failed: error)?.message

      return false
    }
  }
}
