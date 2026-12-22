import Observation
import ServiceManagement

@Observable
final class LaunchAtLogin {
  static let shared = LaunchAtLogin()

  private(set) var status: SMAppService.Status = SMAppService.mainApp.status
  var failure: String?

  var isEnabled: Bool { status == .enabled }
  var requiresApproval: Bool { status == .requiresApproval }

  func refresh() {
    status = SMAppService.mainApp.status
  }

  func setEnabled(_ on: Bool) {
    failure = nil

    do {
      if on {
        try SMAppService.mainApp.register()
      } else {
        try SMAppService.mainApp.unregister()
      }
    } catch {
      failure = "Couldn't change Launch Visor at login: \(error.localizedDescription)"
    }

    refresh()
  }

  func openSystemSettings() {
    SMAppService.openSystemSettingsLoginItems()
  }
}
