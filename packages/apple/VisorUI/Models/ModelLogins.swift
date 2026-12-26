import Foundation
import Observation
import VisorKit

@Observable
final class ModelLogins {
  let status = Resource<ModelLoginStatus>()
  private(set) var login: ModelLoginState?
  var chosen: ModelLoginProvider?
  private(set) var starting = false
  private(set) var confirmation: String?
  @ObservationIgnored private var started: String?

  var chosenLogin: ModelLoginState? { login?.provider == chosen?.id ? login : nil }

  func load(_ app: AppModel) async {
    let before = login?.status

    await status.load(app.client) { try await $0.modelLogins() }

    guard status.problem == nil, let value = status.value else { return }

    login = value.login

    guard before == .waiting, let login, login.status == .done else { return }

    if login.provider == chosen?.id, let chosen {
      confirmation = login.method == .apiKey ? "Saved your \(chosen.name) key." : "Signed in to \(chosen.name)."
      self.chosen = nil
    }

    await reloadModels(app)
  }

  func start(_ provider: ModelLoginProvider, _ method: LoginMethod, _ app: AppModel) async {
    chosen = provider
    login = nil
    confirmation = nil

    guard !provider.signsItselfIn else { return }

    starting = true

    defer { starting = false }

    guard
      let state = await app.attempt(
        "Couldn't start signing in to \(provider.name)", { try await $0.startModelLogin(provider.id, method) })
    else {
      chosen = nil

      return
    }

    started = provider.id
    login = state

    if chosen?.id != provider.id { await dismissed(app) }
  }

  func checkAgain(_ app: AppModel) async -> Bool {
    await load(app)

    guard let chosen, status.problem == nil, status.value?.connected.contains(where: { $0.id == chosen.id }) == true
    else { return false }

    confirmation = "Signed in to \(chosen.name)."
    self.chosen = nil
    await reloadModels(app)

    return true
  }

  func answer(_ value: String, _ app: AppModel) async {
    await app.attempt("Visor didn't take that answer") { try await $0.answerModelLogin(value) }
    await load(app)
  }

  func dismissed(_ app: AppModel) async {
    guard let login, login.status == .waiting, login.provider == started else { return }

    await app.attempt("Couldn't cancel the sign-in") { try await $0.cancelModelLogin() }
    await load(app)
  }

  func signOut(_ provider: ModelLoginProvider, _ app: AppModel) async {
    guard
      await app.attempt("Couldn't sign out of \(provider.name)", { try await $0.signOutModelLogin(provider.id) }) != nil
    else { return }

    confirmation = "Signed out of \(provider.name)."
    await load(app)
    await reloadModels(app)
  }

  func poll(_ app: AppModel) async {
    while login?.status == .waiting {
      do { try await Task.sleep(for: ModelLoginRules.poll) } catch { return }

      await load(app)
    }
  }

  private func reloadModels(_ app: AppModel) async {
    await app.catalog.load()
    await app.catalog.loadUsage()
  }
}
