import Foundation
import Observation
import VisorKit

@Observable
final class DeployDesk {
  struct Release: Identifiable, Hashable {
    let id: Int
    var tag: String
    var apps: Set<String> = []
  }

  struct Planned: Identifiable {
    let selection: DeploySelection
    let plan: DeployPlan

    var id: DeploySelection { selection }
  }

  struct Sending {
    let plan: DeployPlan
    var results: [DeployResult] = []
    var done: DeployDone?
    var error: String?
  }

  var envs: Set<String> = []
  var releases: [Release] = []
  private(set) var planned: Planned?
  private var problem: (selection: DeploySelection, message: String)?
  private(set) var sending: Sending?
  private(set) var running = false

  private static let lost =
    "Visor lost touch with the deploy before visor finished, so some workflows may have started. Recent deploys shows what did."

  var locked: Bool { sending != nil }

  func selection(_ options: DeployOptions) -> DeploySelection {
    DeploySelection(
      groups: releases.map { release in
        .init(
          tag: release.tag.trimmingCharacters(in: .whitespaces), apps: options.apps.filter(release.apps.contains))
      },
      envs: options.envs.filter(envs.contains))
  }

  func complete(_ options: DeployOptions) -> Bool {
    let chosen = selection(options)

    return !chosen.envs.isEmpty && chosen.groups.allSatisfy { !$0.tag.isEmpty && !$0.apps.isEmpty }
  }

  var shownPlan: DeployPlan? { sending?.plan ?? planned?.plan }

  func current(_ options: DeployOptions) -> Planned? {
    guard sending == nil, complete(options), let planned, planned.selection == selection(options) else { return nil }

    return planned
  }

  func planning(_ options: DeployOptions) -> Bool {
    sending == nil && complete(options) && current(options) == nil && planProblem(options) == nil
  }

  func planProblem(_ options: DeployOptions) -> String? {
    problem.flatMap { $0.selection == selection(options) ? $0.message : nil }
  }

  func ready(_ options: DeployOptions) -> Bool { current(options)?.plan.dispatches.isEmpty == false }

  func options(_ queries: QueryStore) -> Cached<DeployOptions> { queries[DeployService.options] }
  func runs(_ queries: QueryStore) -> Cached<[DeployRun]> { queries[DeployService.runs] }

  func watch(_ queries: QueryStore, in window: WindowVisibility) async {
    await options(queries).load()

    if releases.isEmpty, let options = options(queries).value {
      releases = [Release(id: 1, tag: options.tags.first ?? "")]
    }

    await runs(queries).watch(seen: window.seen)
  }

  func addRelease(_ options: DeployOptions) {
    releases.append(Release(id: (releases.map(\.id).max() ?? 0) + 1, tag: options.tags.first ?? ""))
  }

  func removeRelease(_ id: Int) {
    releases.removeAll { $0.id == id }
  }

  func taken(by others: Int) -> Set<String> {
    Set(releases.filter { $0.id != others }.flatMap(\.apps))
  }

  func replan(_ app: AppModel) async {
    guard sending == nil, let client = app.client, let options = options(app.queries).value, complete(options) else {
      return
    }

    let chosen = selection(options)

    do {
      let plan = try await client.deployPlan(chosen)

      if chosen == selection(options) { planned = Planned(selection: chosen, plan: plan) }
    } catch {
      if let failure = VisorError.reaching(client.host, failed: error) { problem = (chosen, failure.message) }
    }
  }

  func send(_ confirmed: Planned, _ app: AppModel) async {
    guard let client = app.client, sending == nil else { return }

    var finished = false

    sending = Sending(plan: confirmed.plan)
    running = true

    do {
      for try await event in client.dispatchDeploy(confirmed.selection) {
        switch event {
        case .result(let result): sending?.results.append(result)
        case .done(let done):
          finished = true
          sending?.done = done
        case .error(let message):
          finished = true
          sending?.error = message
        }
      }

      if !finished { sending?.error = Self.lost }
    } catch let error as VisorError where error.status != 0 {
      sending?.error = error.message
    } catch {
      sending?.error = finished ? VisorError.reaching(client.host, failed: error)?.message : Self.lost
    }

    running = false
    app.queries.invalidate(DeployService.runs.key)
  }

  func planAnother(_ queries: QueryStore) {
    guard !running else { return }

    sending = nil
    planned = nil
    problem = nil
    envs = []
    releases = [Release(id: 1, tag: options(queries).value?.tags.first ?? "")]
  }
}
