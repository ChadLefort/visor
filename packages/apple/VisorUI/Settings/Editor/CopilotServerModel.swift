import Foundation
import Observation
import VisorKit

@MainActor
@Observable
final class CopilotServerModel {
  private(set) var status: CopilotServerStatus?
  private(set) var downloading = false
  private(set) var removing = false
  private(set) var removeError: String?

  var shownState: CopilotServerStatus.State? {
    if downloading, status?.state != .downloading { return .downloading }

    return status?.state
  }

  var polling: Bool { downloading || status?.state == .downloading }

  func visible(offerDownload: Bool) -> Bool {
    if shownState == .downloading { return true }
    if shownState == .ready, status?.downloaded == true { return true }

    return shownState == .missing && offerDownload
  }

  func load(client: VisorClient?) async {
    guard let client else { return }

    if let loaded = try? await client.copilotServerStatus() { status = loaded }
  }

  func poll(client: VisorClient?) async {
    while !Task.isCancelled, polling {
      try? await Task.sleep(for: .milliseconds(500))
      await load(client: client)
    }
  }

  func download(client: VisorClient?) {
    guard let client, !downloading else { return }

    downloading = true

    Task {
      defer { downloading = false }

      if let next = try? await client.downloadCopilotServer() { status = next }
    }
  }

  func remove(client: VisorClient?) {
    guard let client, !removing else { return }

    removing = true
    removeError = nil

    Task {
      defer { removing = false }

      do {
        status = try await client.removeCopilotServer()
      } catch {
        removeError = error.localizedDescription
      }
    }
  }
}
