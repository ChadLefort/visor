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

  /// Evaluates `.deviceOwnerAuthentication` and throws unless verified.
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

    do {
      let verified = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)

      guard verified else { throw Cancelled() }
    } catch {
      throw Cancelled()
    }
  }
}
