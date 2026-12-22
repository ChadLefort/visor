import Foundation
import Observation
import VisorKit

@Observable
final class PermissionsModel {
  private(set) var states: [String: PermissionState] = [:]
  private(set) var checking = false
  private(set) var problem: String?
  private(set) var guided: String?
  @ObservationIgnored private let source: any PermissionSource
  @ObservationIgnored private var watch: Task<Void, Never>?

  init(source: any PermissionSource = PermissionSources.current) { self.source = source }

  func refresh(_ permissions: [Permission], client: VisorClient?) async {
    checking = true
    defer { checking = false }

    do {
      states = try await source.states(of: permissions, client: client)
      problem = nil
    } catch {
      problem = "Couldn't check this Mac's permissions: \(error.localizedDescription)"
    }
  }

  func turnOn(_ permission: Permission, of permissions: [Permission], client: VisorClient?) async {
    if states[permission.id] == .notAsked {
      await source.ask(permission)
      await refresh(permissions, client: client)

      return
    }

    watch?.cancel()
    guided = permission.id
    source.guide(permission, reopens: states[permission.id] == .off) { [weak self] in self?.stopGuiding() }
    watch = Task {
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(1))

        guard !Task.isCancelled else { return }

        await refresh(permissions, client: client)

        if states[permission.id] == .granted {
          source.endGuide()
          source.bringVisorBack()
          guided = nil

          return
        }
      }
    }
  }

  func endGuide() {
    source.endGuide()
    stopGuiding()
  }

  private func stopGuiding() {
    watch?.cancel()
    watch = nil
    guided = nil
  }
}
