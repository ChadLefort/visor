import VisorKit

extension AppModel {
  func paneClient(_ member: LinkMember?) async throws -> VisorClient {
    guard let member else {
      guard let client else { throw NotSignedIn() }

      return client
    }

    do {
      return try await linkedClient(member)
    } catch {
      if (error as? VisorError)?.signedOut == true { forgetLinked(member) }

      throw error
    }
  }
}
