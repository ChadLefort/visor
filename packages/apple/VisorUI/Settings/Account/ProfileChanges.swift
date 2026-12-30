import SwiftUI
import VisorKit

extension AppModel {
  func saveProfilePhoto(_ data: Data?, busy: Binding<Bool>) async {
    guard let jpeg = data.flatMap(ProfilePhoto.square) else {
      failure = "Couldn't read that photo."

      return
    }

    await changeProfile("Couldn't save the photo", busy: busy) { try await $0.saveProfilePhoto(jpeg: jpeg) }
  }

  func changeProfile(_ what: String, busy: Binding<Bool>, _ action: (VisorClient) async throws -> Void) async {
    busy.wrappedValue = true
    defer { busy.wrappedValue = false }

    await attempt(what, action)
    await reloadProfile()
  }
}
