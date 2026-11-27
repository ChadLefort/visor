import Foundation
import LocalAuthentication

/// Confirms widget-initiated approvals with Face ID or the device passcode.
enum BiometricConfirmation {
  struct Cancelled: LocalizedError {
    var errorDescription: String? { "Approval wasn't confirmed." }
  }

  struct Unavailable: LocalizedError {
    var errorDescription: String? { "Set a passcode or Face ID on this iPhone to approve from widgets." }
  }

  struct Failed: LocalizedError {
    let reason: String
    var errorDescription: String? { reason }
  }

  nonisolated static func confirm(reason: String) async throws {
    let context = LAContext()
    var error: NSError?

    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
      #if targetEnvironment(simulator)
        // Simulators have no passcode enrolled; never skip on physical hardware.
        if error?.code == LAError.passcodeNotSet.rawValue { return }
      #endif

      throw Unavailable()
    }

    let verified: Bool

    do {
      verified = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
    } catch let laError as LAError {
      switch laError.code {
      case .userCancel, .appCancel, .systemCancel, .userFallback:
        throw Cancelled()
      case .biometryNotAvailable, .biometryNotEnrolled, .passcodeNotSet:
        throw Unavailable()
      default:
        throw Failed(reason: laError.localizedDescription)
      }
    } catch {
      throw Failed(reason: error.localizedDescription)
    }

    guard verified else { throw Cancelled() }
  }
}
