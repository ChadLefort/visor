import Foundation

extension VisorClient {
  public func rename(owner name: String) async throws -> Owner {
    nonisolated struct Answer: Decodable { let owner: Owner }

    return try await post("/api/profile", ["name": name], as: Answer.self).owner
  }

  public func saveProfilePhoto(jpeg: Data) async throws {
    nonisolated struct Answer: Decodable { let photoVersion: String }

    _ = try await put(
      "/api/profile/photo", ["photo": "data:image/jpeg;base64,\(jpeg.base64EncodedString())"], as: Answer.self)
  }

  public func removeProfilePhoto() async throws {
    try await data(for: request("/api/profile/photo", method: "DELETE"))
  }
}
