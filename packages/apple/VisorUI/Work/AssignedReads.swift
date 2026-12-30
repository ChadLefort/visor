import VisorKit

extension AppModel {
  var assignedTickets: Cached<[Dashboard.JiraState.Candidate]> { queries[JiraService.assigned] }

  func refreshAssigned(panel: Bool?) async {
    if panel == true { await assignedTickets.refresh() }
  }

  func watchAssigned(panel: Bool?, seen: @MainActor () async -> Void = {}) async {
    guard panel == true else { return }

    async let shape: Void = queries[SettingsService.snapshot].watch()

    await assignedTickets.watch(seen: seen)
    await shape
  }
}
