import Foundation
import LocalAuthentication

enum BiometricConfirmation {
  nonisolated struct Failure: LocalizedError {
    let errorDescription: String?

    static let cancelled = Failure(errorDescription: "Approval wasn't confirmed.")
    static let unavailable = Failure(
      errorDescription: "Set a passcode or Face ID on this iPhone to approve from widgets.")
  }

  nonisolated static func confirm(reason: String) async throws {
    let context = LAContext()
    var error: NSError?

    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
      #if targetEnvironment(simulator)
        // Simulators have no passcode enrolled; never skip on physical hardware.
        if error?.code == LAError.passcodeNotSet.rawValue { return }
      #endif

      throw Failure.unavailable
    }

    let verified: Bool

    do {
      verified = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
    } catch let laError as LAError {
      switch laError.code {
      case .userCancel, .appCancel, .systemCancel, .userFallback:
        throw Failure.cancelled
      case .biometryNotAvailable, .biometryNotEnrolled, .passcodeNotSet:
        throw Failure.unavailable
      default:
        throw Failure(errorDescription: laError.localizedDescription)
      }
    } catch {
      throw Failure(errorDescription: error.localizedDescription)
    }

    guard verified else { throw Failure.cancelled }
  }
}
